/**
 * Набор api, часть «groups» (tests/api.mjs грузит части по очереди в одном процессе,
 * на одном сервере и одной базе — порядок важен: части опираются на состояние от прежних).
 * Группы: вызов в чате, таблица «Лучший стрелок чата», недельный сундук, лимит сообщений.
 */
import { createServer } from 'node:http';
import { openDb } from '../../server/db.mjs';
import { createApp } from '../../server/index.mjs';
import { signInitData } from '../../server/lib/telegram.js';
import { check, tgCalls, tgMembers, fakeTg, BOT, clock, setClock, mediaDir, callAt } from './env.mjs';

// --- группы: вызов в чате принимает другой участник (не автор, не бот-игрок, не чужой),
// таблица «Лучший стрелок чата» с потолком пары, недельный сундук, лимит сообщений в группу ---
{
  const gdb = openDb(':memory:');
  const gapMs = 40;
  let rateShift = 0;                                 // часы лимита в группу: «прошла минута» — без ожидания
  const gapp = createApp({
    db: gdb, botToken: BOT, mediaDir, publicUrl: 'https://example.test/worms', appName: 'play',
    telegramApiBase: `http://127.0.0.1:${fakeTg.address().port}`, now: () => clock,
    log: { warn() {}, log() {}, error: console.error }, groupLimits: { gapMs, perMin: 18, clock: () => Date.now() + rateShift },
  });
  const gsrv = createServer(gapp);
  await new Promise((res) => gsrv.listen(0, '127.0.0.1', res));
  const at = `http://127.0.0.1:${gsrv.address().port}`;
  const call = (method, path, body, token, headers = {}) => callAt(method, path, body, token, headers, at);
  const hook = (update) => callAt('POST', '/api/bot/webhook', update, null, { 'x-telegram-bot-api-secret-token': gapp.webhookSecret }, at);
  const login = async (id, first_name) => (await call('POST', '/api/telegram', { initData: await signInitData({
    query_id: 'q', user: { id, first_name }, auth_date: String(Math.floor(clock / 1000)) }, BOT) })).data;
  const realNow = clock;
  setClock(Date.UTC(2026, 10, 24, 10, 0));            // вторник, 13:00 МСК
  await gapp.setupBot();
  const CHAT = -1001234500;
  const chat = { id: CHAT, type: 'supergroup', title: 'Стрелки' };
  const toChat = (c = CHAT) => tgCalls.filter((x) => x.params.chat_id === c);
  const settle = async () => { await gapp.groups.tick(); await new Promise((res) => setTimeout(res, 50)); };
  const turn = (n, extra = {}) => ({ turn: n, cmds: [{ k: 'shot', at: 900, cmd: { type: 'shot', turn: n, worm: 0, vx: 300, vy: -200 } }],
    state: { turn: n + 1, team: n % 2, worms: [{ x: 1, y: 2, hp: 100, alive: true }] }, hash: `h${n}`, ...extra });
  const [A, B, C, D] = [await login(7101, 'Автор'), await login(7102, 'Принял'), await login(7103, 'Чужой'), await login(7104, 'Третий')];

  // Бота добавили в группу — короткое приветствие с кнопками «Кто на дуэль?» и «Таблица чата»
  await hook({ update_id: 1, my_chat_member: { chat, from: { id: 7101, first_name: 'Автор', language_code: 'ru' }, date: 1,
    old_chat_member: { status: 'left', user: { id: 1 } }, new_chat_member: { status: 'member', user: { id: 1 } } } });
  const hello = toChat().at(-1)?.params;
  check('группа: бота добавили — приветствие с вызовом и таблицей, группа учтена',
    /вызов в чате/i.test(hello?.text ?? '') && /таблица чата/i.test(hello?.text ?? '')
      && hello.reply_markup.inline_keyboard.flat().some((b) => b.callback_data === 'g:duel')
      && gapp.groups.byId(CHAT)?.title === 'Стрелки', hello?.text);

  // /duel 1ч — карточка «кто на дуэль?» со ссылкой в игру; срок — как в инлайн-вызове
  await hook({ update_id: 2, message: { message_id: 10, chat, from: { id: 7101, first_name: 'Автор' }, text: '/duel@worms_test_bot 1ч' } });
  const card = toChat().at(-1);
  const url = card?.params.reply_markup?.inline_keyboard?.[0]?.[0]?.url ?? '';
  const code = /startapp=duel_([A-Z2-9]{6})$/.exec(url)?.[1];
  const row = gdb.prepare('select * from duel where code = ?').get(code ?? '');
  check('группа: /duel — карточка вызова в чате, дуэль помечена группой, срок 1 час',
    card?.method === 'sendMessage' && /кто примет/.test(card.params.text) && url.startsWith('https://t.me/worms_test_bot/play?startapp=duel_')
      && row?.chat_id === CHAT && row.turn_ms === 3600_000 && row.chat_msg != null, `${card?.params.text} ${url}`);
  // Повтор /duel — та же дуэль: в чат ответ «твой вызов уже здесь», вторая карточка не появляется
  await hook({ update_id: 3, message: { message_id: 11, chat, from: { id: 7101, first_name: 'Автор' }, text: '/duel 1ч' } });
  check('группа: свой вызов один — повтор не плодит дуэли',
    gdb.prepare('select count(*) as n from duel where chat_id = ?').get(CHAT).n === 1
      && toChat().at(-1)?.params.reply_parameters?.message_id === row?.chat_msg);

  // Принять: автор — нет (видит свой вызов), бот-игрок — нет, не участник чата — нет, участник — да
  const own = await call('POST', '/api/duels/join', { code }, A.token);
  gdb.prepare(`insert into player (id, name, rating, created_at, seen_at, sim) values ('usimx', 'Кеша', 1000, ?, ?, 'mid')`).run(clock, clock);
  const sim = gapp.duels.join(gapp.players.byId('usimx'), code);
  tgMembers.set(`${CHAT}:7103`, 'left');
  const stranger = await call('POST', '/api/duels/join', { code }, C.token);
  const editsBefore = toChat().filter((x) => x.method === 'editMessageText').length;
  const joined = await call('POST', '/api/duels/join', { code }, B.token);
  await new Promise((res) => setTimeout(res, 200));
  const edit = toChat().filter((x) => x.method === 'editMessageText').slice(editsBefore)[0];
  check('группа: принимает другой участник — не автор, не бот-игрок, не чужой; карточка правится «кто с кем»',
    own.status === 200 && own.data.duel.invite === true && sim.status === 403 && stranger.status === 403
      && joined.status === 200 && joined.data.duel.myTurn === true && joined.data.duel.group?.title === 'Стрелки'
      && edit?.params.message_id === row?.chat_msg && /Дуэль: Принял — Автор/.test(edit?.params.text ?? '')
      && /startapp=dl_\d+$/.test(edit?.params.reply_markup?.inline_keyboard?.[0]?.[0]?.url ?? ''),
    `${own.status} ${sim.status} ${stranger.status} ${joined.status} ${edit?.params.text}`);

  // Доиграть: принявший (p1) побеждает — итог одной строкой в чат и таблица чата
  // Конец партии: в снимке живы только бойцы победителя (команда бойца i — i % 2)
  const endState = (team) => ({ turn: 1, team: 0, over: true,
    worms: [0, 1, 2, 3].map((i) => ({ x: 10 * i, y: 2, hp: i % 2 === team ? 50 : 0, alive: i % 2 === team })) });
  const play = async (winTok, d, winnerTeam = 0) => call('POST', `/api/duels/${d}/turn`,
    turn(1, { state: endState(winnerTeam), over: true, winner: winnerTeam }), winTok);
  await play(B.token, joined.data.duel.id);
  await settle();
  const res1 = toChat().filter((x) => /итоги/.test(x.params.text ?? '')).at(-1);
  const board = toChat().filter((x) => /Лучший стрелок чата/.test(x.params.text ?? '')).at(-1);
  const viewB = (await call('GET', `/api/duels/${joined.data.duel.id}`, null, B.token)).data.duel;
  check('группа: итог «кто кого» в чат, карточка таблицы, место в таблице чата у дуэли',
    /Принял — Автор 1:0/.test(res1?.params.text ?? '') && /🥇 Принял — 1/.test(board?.params.text ?? '')
      && viewB.group?.rank === 1 && viewB.group.wins === 1, `${res1?.params.text} | ${board?.params.text} | ${JSON.stringify(viewB.group)}`);
  const boardMsg = gapp.groups.byId(CHAT).board_msg;

  // Ещё четыре победы той же пары (вызов кнопкой, итоги копятся) — в зачёт недели только PAIR_CAP = 3
  const sendsBefore = toChat().filter((x) => x.method === 'sendMessage').length;
  for (let i = 0; i < 4; i++) {
    await hook({ update_id: 10 + i, callback_query: { id: `cq${i}`, from: { id: 7101, first_name: 'Автор' }, data: 'g:duel',
      message: { message_id: 100 + i, chat } } });
    const c2 = gdb.prepare("select code from duel where chat_id = ? and status = 'open'").get(CHAT)?.code;
    const j = await call('POST', '/api/duels/join', { code: c2 }, B.token);
    await play(B.token, j.data.duel.id);
  }
  await new Promise((res) => setTimeout(res, 300));
  rateShift += 61_000;                              // итоги в чат — не чаще раза в минуту: минута прошла
  await settle();
  const sends = toChat().filter((x) => x.method === 'sendMessage').slice(sendsBefore);
  const merged = sends.filter((x) => /итоги/.test(x.params.text));
  const t1 = gapp.groups.table(CHAT);
  check('группа: одна пара — не больше 3 побед в неделю; итоги склеены, таблица правится, а не шлётся заново',
    t1.week[0]?.wins === 3 && t1.all[0]?.wins === 3 && sends.filter((x) => /кто примет/.test(x.params.text)).length === 4
      && merged.length === 1 && merged.flatMap((x) => x.params.text.split('\n')).filter((l) => /1:0/.test(l)).length === 4
      && gapp.groups.byId(CHAT).board_msg === boardMsg && !sends.some((x) => /Лучший стрелок/.test(x.params.text)),
    `${JSON.stringify(t1.week)} ${merged.length} ${sends.length}`);

  // Третий игрок дважды обыгрывает автора: побед в зачёте 5, играли трое — сундук 1-го уровня
  for (let i = 0; i < 2; i++) {
    await hook({ update_id: 20 + i, message: { message_id: 200 + i, chat, from: { id: 7101, first_name: 'Автор' }, text: '/duel' } });
    const c3 = gdb.prepare("select code from duel where chat_id = ? and status = 'open'").get(CHAT)?.code;
    const j = await call('POST', '/api/duels/join', { code: c3 }, D.token);
    await play(D.token, j.data.duel.id);
  }
  const t2 = gapp.groups.table(CHAT);
  check('группа: сундук недели — сумма побед в зачёте, сыгравшие люди',
    t2.chest.wins === 5 && t2.chest.level === 1 && t2.chest.players === 3 && t2.week.length === 2, JSON.stringify(t2.chest));
  // Неделя кончилась: каждому сыгравшему — монеты (bonus chat-chest), один раз; в чат — итог сундука
  setClock(Date.UTC(2026, 11, 1, 9, 0));              // следующий вторник
  rateShift += 61_000;                              // лимит 18 в минуту в этот чат уже выбран — минута прошла
  await settle();
  await settle();
  const gifts = gdb.prepare("select player_id, coins, boxes from bonus where reason = 'chat-chest'").all();
  const chestMsg = toChat().filter((x) => /Сундук чата за неделю/.test(x.params.text ?? ''));
  check('группа: сундук за неделю — по 40 монет троим сыгравшим, один раз, сообщение в чат',
    gifts.length === 3 && gifts.every((g) => g.coins === 40) && new Set(gifts.map((g) => g.player_id)).size === 3
      && chestMsg.length === 1 && /уровень 1/.test(chestMsg[0].params.text), `${JSON.stringify(gifts)} ${chestMsg.length}`);

  // Лимит в группу: 40 команд подряд в другой чат — не больше 18 сообщений за минуту и не чаще gapMs
  const SPAM = -1009990001;
  await hook({ update_id: 50, my_chat_member: { chat: { id: SPAM, type: 'group', title: 'Флуд' }, from: { id: 7102, first_name: 'Принял' }, date: 1,
    old_chat_member: { status: 'left', user: { id: 1 } }, new_chat_member: { status: 'member', user: { id: 1 } } } });
  await Promise.all(Array.from({ length: 40 }, (_, i) => hook({ update_id: 60 + i,
    message: { message_id: 300 + i, chat: { id: SPAM, type: 'group', title: 'Флуд' }, from: { id: 7102, first_name: 'Принял' }, text: i % 2 ? '/help' : '/top' } })));
  await new Promise((res) => setTimeout(res, 300));
  const spam = toChat(SPAM);
  const gaps = spam.slice(1).map((x, i) => x.at - spam[i].at);
  check('группа: лимит сообщений — не больше 18 в минуту в чат, между ними не меньше заданного зазора',
    spam.length > 1 && spam.length <= 18 && gaps.every((g) => g >= gapMs / 2), `${spam.length} ${Math.min(...gaps)}`);

  // Бота выгнали: группа помечена, открытый вызов отменён, в чат больше ничего
  await hook({ update_id: 90, message: { message_id: 400, chat, from: { id: 7101, first_name: 'Автор' }, text: '/duel' } });
  const openId = gdb.prepare("select id from duel where chat_id = ? and status = 'open'").get(CHAT)?.id;
  await hook({ update_id: 91, my_chat_member: { chat, from: { id: 7101 }, date: 2,
    old_chat_member: { status: 'member', user: { id: 1 } }, new_chat_member: { status: 'kicked', user: { id: 1 } } } });
  const before = toChat().length;
  await settle();
  check('группа: бота выгнали — тихо помечена, открытый вызов отменён',
    gapp.groups.byId(CHAT).left_at != null && openId && gdb.prepare('select status from duel where id = ?').get(openId)?.status === 'cancelled'
      && toChat().length === before);

  setClock(realNow);
  gsrv.close();
  gdb.close();
}
