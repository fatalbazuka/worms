/**
 * Набор api, часть «core» (tests/api.mjs грузит части по очереди в одном процессе,
 * на одном сервере и одной базе — порядок важен: части опираются на состояние от прежних).
 * Вход по подписи Telegram, дуэль на рейтинг, турнир от создания до чемпиона
 * (проход без игры, неявка), звёзды — оплата, взнос и возврат, команды бота.
 * Экспорты: игроки a, b, c, d (вошли здесь) и realId — их берут поздние части.
 */
import { check, ADMIN, clock, setClock, db, app, call, hook, calls, signed, login } from './env.mjs';

// ------------------------------------------------------------------- вход
const admin = await login(ADMIN, 'Админ', { photo_url: 'https://t.me/i/userpic/1.jpg' });
check('вход по подписи Telegram, аватар из Telegram', admin.status === 200 && admin.player.id === `tg${ADMIN}`
  && admin.player.photo?.startsWith('https://'), JSON.stringify(admin.player));
check('админ видит себя админом', admin.player.admin === true);
export const [a, b, c, d] = [await login(1, 'Аня'), await login(2, 'Боря'), await login(3, 'Вика'), await login(4, 'Гоша')];
check('обычный игрок — не админ', a.player.admin === undefined);
let r = await call('POST', '/api/telegram', { initData: (await signed({ id: 5, first_name: 'X' })).replace('%22id%22%3A5', '%22id%22%3A6') });
check('подделка подписи не проходит', r.status === 401, r.data?.error);
r = await call('POST', '/api/register', { name: 'Вася', password: '1234' });
check('регистрации по одному нику нет: нужна почта', r.status === 400);

// ----------------------------------------------------------------- дуэль
// Посторонний (Вика) узнал код стола и зерно и отчитался первым — запись настоящей пары
// он не занимает (ключ — room + seed + пара). Его отчёт — прямо в модуль: лимит записи
const outsider = app.matches.result(app.players.byId(c.player.id), { room: 'ROOM01', seed: 7, opponent: a.player.id, won: true });
await call('POST', '/api/result', { room: 'ROOM01', seed: 7, opponent: b.player.id, won: true }, a.token);
r = await call('POST', '/api/result', { room: 'ROOM01', seed: 7, opponent: a.player.id, won: false }, b.token);
check('дуэль на рейтинг засчитана обеими сторонами; проигравший не ниже 1000', r.data.status === 'confirmed' && r.data.player.rating === 1000);
{
  const rows = db.prepare("select p1, p2, status from match where room = 'ROOM01' and seed = 7 order by id").all().map((x) => ({ ...x }));
  const again = app.matches.result(app.players.byId(c.player.id), { room: 'ROOM01', seed: 7, opponent: a.player.id, won: true });
  check('чужой первый отчёт о рейтинговом бое не занимает запись пары; его запись так и висит без рейтинга',
    outsider.status === 'pending' && again.status === 'pending' && again.player.rating === 1000 && rows.length === 2
      && rows[0].p1 === c.player.id && rows[0].status === 'pending'
      && rows[1].p1 === a.player.id && rows[1].p2 === b.player.id && rows[1].status === 'confirmed',
    JSON.stringify([outsider.status, again.status, rows]));
}
r = await call('GET', '/api/me', null, a.token);
check('у победителя рейтинг (+10 за равного), серия и место', r.data.player.rating === 1010 && r.data.player.streak === 1
  && r.data.player.bestStreak === 1 && r.data.player.rank === 1, JSON.stringify(r.data.player));
r = await call('POST', '/api/result', { room: 'ZCASU1', seed: 1, opponent: b.player.id, won: true }, a.token);
check('бой без рейтинга не засчитывается', r.data.status === 'unrated' && r.data.player.rating === 1010);

// ----------------------------------------------------------------- турнир
r = await hook({ message: { from: { id: 1, first_name: 'Аня' }, chat: { id: 1, type: 'private' }, text: '/newtour 4' } });
check('не админ турнир создать не может', !app.tournaments.list(null).length
  && /не знаю/i.test(calls('sendMessage').at(-1)?.params.text ?? ''));
r = await hook({ message: { from: { id: 1 }, chat: { id: 1, type: 'private' }, text: '/newtour 4' } }, 'wrong');
check('вебхук без секрета отклоняется', r.status === 401);
await hook({ message: { from: { id: ADMIN, first_name: 'Админ' }, chat: { id: ADMIN, type: 'private' }, text: '/newtour 4 Кубок тестов' } });
let list = (await call('GET', '/api/tournaments', null, a.token)).data.items;
const tid = list[0]?.id;
check('админ создал турнир командой бота', list.length === 1 && list[0].name === 'Кубок тестов' && list[0].size === 4
  && list[0].fee === 0, JSON.stringify(list[0]));

for (const p of [a, b, c]) await call('POST', `/api/tournaments/${tid}/join`, {}, p.token);
r = await call('POST', `/api/tournaments/${tid}/join`, {}, a.token);
check('дважды записаться нельзя', r.status === 409);
await call('POST', `/api/tournaments/${tid}/join`, {}, d.token);
let t = (await call('GET', `/api/tournaments/${tid}`, null, a.token)).data.tournament;
check('набралось четверо — турнир начался сам, два матча в комнатах на T',
  t.status === 'running' && t.rounds[0].length === 2 && t.my?.room?.startsWith('T'), JSON.stringify(t.rounds[0].map((m) => m.status)));
// Сообщения бот шлёт, не задерживая ответ игроку, — дадим им дойти
await new Promise((res) => setTimeout(res, 300));
check('о начале турнира бот написал каждому', calls('sendMessage').filter((x) => /соперник/.test(x.params.text)).length === 4);

// Матч 1: оба отчитались согласно
// Чужие игроки в ответах — под публичным id (players.publicId), свой — под настоящим:
// токен ищем по обоим, а id сравниваем через resolve
const tok = Object.fromEntries([a, b, c, d].flatMap((p) => [[p.player.id, p.token], [p.player.publicId, p.token]]));
export const realId = (x) => app.players.resolve(x)?.id ?? null;
const m1 = t.rounds[0][0];
const room1 = (await call('GET', `/api/tournaments/${tid}`, null, tok[m1.p1.id])).data.tournament.my.room;
await call('POST', '/api/result', { room: room1, seed: 1, opponent: m1.p2.id, won: true }, tok[m1.p1.id]);
r = await call('POST', '/api/result', { room: room1, seed: 1, opponent: m1.p1.id, won: false }, tok[m1.p2.id]);
const loserView = (await call('GET', `/api/tournaments/${tid}`, null, tok[m1.p2.id])).data.tournament.my;
check('проигравший видит, что выбыл', loserView?.eliminated === true && loserView.round === 1, JSON.stringify(loserView));
check('матч турнира засчитан, рейтинг Эло он не трогает', r.data.status === 'tournament' && r.data.match === 'done'
  && realId(r.data.winner) === realId(m1.p1.id));

// Матч 2: отчитался только победитель — после окна матча он проходит
const m2 = t.rounds[0][1];
const room2 = (await call('GET', `/api/tournaments/${tid}`, null, tok[m2.p2.id])).data.tournament.my.room;
await call('POST', '/api/result', { room: room2, seed: 2, opponent: m2.p1.id, won: true }, tok[m2.p2.id]);
setClock(clock + 21 * 60_000);
app.tournaments.tick();
t = (await call('GET', `/api/tournaments/${tid}`, null, a.token)).data.tournament;
check('неявка: не отчитавшийся соперник выбывает по времени', t.rounds[0][1].winner === m2.p2.id
  && t.rounds[1]?.length === 1, JSON.stringify(t.rounds[1]));

// Финал
const fin = t.rounds[1][0];
const roomF = (await call('GET', `/api/tournaments/${tid}`, null, tok[fin.p1.id])).data.tournament.my.room;
const ratingBefore = app.players.resolve(fin.p1.id).rating;
await call('POST', '/api/result', { room: roomF, seed: 3, opponent: fin.p2.id, won: true }, tok[fin.p1.id]);
await call('POST', '/api/result', { room: roomF, seed: 3, opponent: fin.p1.id, won: false }, tok[fin.p2.id]);
t = (await call('GET', `/api/tournaments/${tid}`, null, a.token)).data.tournament;
const champ = (await call('GET', '/api/me', null, tok[fin.p1.id])).data.player;
check('финал сыгран — у турнира чемпион', t.status === 'finished' && t.winner?.id === fin.p1.id);
check('чемпиону титул, счётчик и +25 к рейтингу', champ.tourneyWins === 1 && /Чемпион «Кубок тестов»/.test(champ.titles[0]?.title)
  && champ.rating === ratingBefore + 25, JSON.stringify(champ.titles));
r = await call('GET', '/api/me/history', null, tok[fin.p1.id]);
check('в истории чемпиона его турнирные матчи', r.data.items.filter((i) => i.kind === 'tournament').length === 2);

// Сетка с проходом: трое в турнире на четверых, старт по команде админа
await hook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/newtour 4' } });
const tid2 = (await call('GET', '/api/tournaments', null, a.token)).data.items.find((x) => x.status === 'open').id;
for (const p of [a, b, c]) await call('POST', `/api/tournaments/${tid2}/join`, {}, p.token);
r = await call('POST', `/api/tournaments/${tid2}/start`, {}, a.token);
check('начать турнир из игры может только админ', r.status === 403);
await call('POST', `/api/tournaments/${tid2}/start`, {}, admin.token);
t = (await call('GET', `/api/tournaments/${tid2}`, null, a.token)).data.tournament;
check('трое в сетке на четверых: один проходит без игры', t.rounds[0].filter((m) => m.status === 'done' && !m.p2).length === 1
  && t.rounds[0].filter((m) => m.status === 'pending').length === 1);

// Спорный матч не держит турнир вечно: админу напоминание раз в 12 ч, через 48 ч — жребий
// от id матча, игрокам «решён по регламенту», дальше — финал с прошедшим без игры
{
  const pm = t.rounds[0].find((m) => m.status === 'pending');
  // Отчёты — прямо в модуль: лимит записи (120 POST в минуту с адреса) набор и так выбирает почти весь
  const pRoom = (await call('GET', `/api/tournaments/${tid2}`, null, tok[pm.p1.id])).data.tournament.my.room;
  app.tournaments.report(realId(pm.p1.id), pRoom, true);
  const disputed = app.tournaments.report(realId(pm.p2.id), pRoom, true)?.match === 'disputed';
  const realNow = clock;
  const toAdmin = () => calls('sendMessage').filter((x) => x.params.chat_id === ADMIN).map((x) => x.params.text);
  const admin0 = toAdmin().length;
  const status = () => db.prepare('select status, winner from tournament_match where id = ?').get(pm.id);
  setClock(realNow + 11 * 3600_000); app.tournaments.tick();
  setClock(realNow + 12 * 3600_000 + 1000); app.tournaments.tick(); app.tournaments.tick();
  setClock(realNow + 24 * 3600_000 + 2000); app.tournaments.tick();
  setClock(realNow + 47 * 3600_000); app.tournaments.tick();
  const mid = { ...status() };
  await new Promise((res) => setTimeout(res, 200));
  const reminders = toAdmin().slice(admin0).filter((x) => /⏰ Спор в турнире/.test(x)).length;
  const toPlayers = calls('sendMessage').length;
  setClock(realNow + 48 * 3600_000 + 1000); app.tournaments.tick(); app.tournaments.tick();
  await new Promise((res) => setTimeout(res, 200));
  const fin = { ...status() };
  const coin = (await import('../../server/tournaments.mjs')).disputeCoin(pm.id);
  setClock(realNow);
  const after = (await call('GET', `/api/tournaments/${tid2}`, null, a.token)).data.tournament;
  const sent = calls('sendMessage').slice(toPlayers).map((x) => x.params.text);
  check('спорный матч: напоминания админу раз в 12 ч, через 48 ч — жребий, обоим «по регламенту», турнир идёт дальше',
    disputed && mid.status === 'disputed' && reminders === 3
      && fin.status === 'done' && fin.winner === realId(coin === 1 ? pm.p1.id : pm.p2.id)
      && sent.filter((x) => /решён по регламенту/.test(x)).length === 2
      && sent.filter((x) => /решил жребий/.test(x)).length === 1
      && !sent.some((x) => /жреби/.test(x) && /регламенту/.test(x))
      && after.status === 'running' && after.rounds[1]?.[0]?.status === 'pending',
    `${disputed} ${JSON.stringify([mid, fin, coin, reminders])} ${sent.join(' | ')}`);
}

// ------------------------------------------------------------------ звёзды
r = await call('POST', '/api/stars/donate', { amount: 50 }, a.token);
const inv = calls('createInvoiceLink').at(-1)?.params;
check('поддержка звёздами: счёт в XTR на 50', Boolean(r.data.invoice) && inv.currency === 'XTR'
  && inv.prices[0].amount === 50 && !('provider_token' in inv));
await hook({ pre_checkout_query: { id: 'pc1', from: { id: 1 }, currency: 'XTR', total_amount: 50, invoice_payload: inv.payload } });
check('перед списанием бот подтверждает покупку', calls('answerPreCheckoutQuery').at(-1)?.params.ok === true);
await hook({ message: { from: { id: 1 }, chat: { id: 1, type: 'private' },
  successful_payment: { currency: 'XTR', total_amount: 50, invoice_payload: inv.payload, telegram_payment_charge_id: 'ch-1' } } });
check('оплата записана, игроку — спасибо', db.prepare("select amount from payment where charge_id = 'ch-1'").get()?.amount === 50
  && /Спасибо/.test(calls('sendMessage').at(-1)?.params.text));
{
  // Донат даёт титул «Меценат» — один раз: второй донат титул не дублирует
  const titlesOf = () => JSON.parse(app.players.byId('tg1').titles || '[]').filter((x) => x.title === 'Меценат').length;
  const first = calls('sendMessage').at(-1)?.params.text ?? '';
  await hook({ message: { from: { id: 1 }, chat: { id: 1, type: 'private' },
    successful_payment: { currency: 'XTR', total_amount: 10, invoice_payload: 'donate:10:tg1', telegram_payment_charge_id: 'ch-1b' } } });
  const second = calls('sendMessage').at(-1)?.params.text ?? '';
  const me = (await call('GET', '/api/me', null, a.token)).data;
  check('донат: титул «Меценат» один раз, спасибо с упоминанием титула',
    titlesOf() === 1 && /титул «Меценат»/.test(first) && /уже твой/.test(second)
      && (me?.player?.titles ?? []).some((x) => x.title === 'Меценат'),
    `${titlesOf()} | ${first} | ${second}`);
}

// Платный турнир: взнос, затем отмена — звёзды возвращаются
await hook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/newtour 4 взнос=5 Платный' } });
const tid3 = (await call('GET', '/api/tournaments', null, a.token)).data.items.find((x) => x.name === 'Платный').id;
r = await call('POST', `/api/tournaments/${tid3}/join`, {}, b.token);
const inv3 = calls('createInvoiceLink').at(-1)?.params;
check('платный турнир: запись через счёт на взнос', Boolean(r.data.invoice) && inv3.prices[0].amount === 5);
await hook({ pre_checkout_query: { id: 'pc2', from: { id: 1 }, currency: 'XTR', total_amount: 5, invoice_payload: inv3.payload } });
check('чужой счёт оплатить нельзя', calls('answerPreCheckoutQuery').at(-1)?.params.ok === false);
await hook({ message: { from: { id: 2 }, chat: { id: 2, type: 'private' },
  successful_payment: { currency: 'XTR', total_amount: 5, invoice_payload: inv3.payload, telegram_payment_charge_id: 'ch-2' } } });
t = (await call('GET', `/api/tournaments/${tid3}`, null, b.token)).data.tournament;
check('после оплаты игрок в турнире', t.joined === true && t.count === 1);

// Оплата прошла, а запись в турнир сорвалась: платёж записан, звёзды не возвращаются,
// админу — сбой; выдача повторяется на тике, пока не выйдет, админу — «выдано»
{
  const invC = { payload: `tour:${tid3}:${c.player.id}` };    // счёт — как от POST join (без лишнего POST: лимит записи)
  const addPaid = app.tournaments.addPaid;
  app.tournaments.addPaid = () => { throw new Error('database is locked'); };
  const refunds0 = calls('refundStarPayment').length;
  const toAdmin = () => calls('sendMessage').filter((x) => x.params.chat_id === ADMIN).map((x) => x.params.text);
  const admin0 = toAdmin().length;
  const paid = { message: { from: { id: 3 }, chat: { id: 3, type: 'private' },
    successful_payment: { currency: 'XTR', total_amount: 5, invoice_payload: invC.payload, telegram_payment_charge_id: 'ch-3' } } };
  await hook(paid);
  await hook(paid);                                        // Telegram прислал повтор
  const row1 = { ...db.prepare("select delivery, delivery_tries from payment where charge_id = 'ch-3'").get() };
  const in1 = (await call('GET', `/api/tournaments/${tid3}`, null, c.token)).data.tournament.joined;
  await app.bot.payTick();                                 // ещё рано (RETRY_MS) — и addPaid всё ещё падает
  app.tournaments.addPaid = addPaid;
  await app.bot.payTick();                                 // всё ещё рано
  const row2 = { ...db.prepare("select delivery, delivery_tries from payment where charge_id = 'ch-3'").get() };
  setClock(clock + 61_000);
  const delivered = await app.bot.payTick();
  const again = await app.bot.payTick();
  await new Promise((res) => setTimeout(res, 200));
  const row3 = { ...db.prepare("select delivery, delivery_tries from payment where charge_id = 'ch-3'").get() };
  const tc = (await call('GET', `/api/tournaments/${tid3}`, null, c.token)).data.tournament;
  const alerts = toAdmin().slice(admin0);
  const toC = calls('sendMessage').filter((x) => x.params.chat_id === 3).map((x) => x.params.text);
  check('оплата прошла, выдача сорвалась: платёж записан, звёзды не вернули, админу сбой; на тике выдано, админу «выдано»',
    row1.delivery === 'pending' && row1.delivery_tries === 1 && in1 === false
      && row2.delivery === 'pending' && row2.delivery_tries === 1
      && delivered === 1 && again === 0 && row3.delivery === 'done' && tc.joined === true && tc.count === 2
      && calls('refundStarPayment').length === refunds0
      && alerts.filter((x) => /выдача сорвалась/.test(x) && /ch-3/.test(x)).length === 1
      && alerts.filter((x) => /Выдано после сбоя/.test(x) && /ch-3/.test(x)).length === 1
      && toC.filter((x) => /Взнос принят/.test(x)).length === 1,
    `${JSON.stringify([row1, row2, row3, delivered, again, in1, tc.count])} ${alerts.join(' | ')}`);
}
await hook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: `/canceltour ${tid3}` } });
const ref = calls('refundStarPayment').find((x) => x.params.telegram_payment_charge_id === 'ch-2')?.params;
check('отмена турнира возвращает взнос', ref?.telegram_payment_charge_id === 'ch-2' && ref.user_id === 2
  && db.prepare("select refunded_at from payment where charge_id = 'ch-2'").get()?.refunded_at > 0);

// ------------------------------------------------------------------- бот
await hook({ message: { from: { id: 3, first_name: 'Вика' }, chat: { id: 3, type: 'private' }, text: '/start' } });
const hello = calls('sendAnimation').at(-1)?.params;
check('/start: ролик с боем, приветствие и кнопка «Играть» в мини-приложение',
  hello?.animation === 'https://example.test/worms/assets/promo/welcome.mp4' && hello.caption.includes('Вика')
  && hello.reply_markup?.inline_keyboard?.[0]?.[0]?.web_app?.url === 'https://example.test/worms/');
check('/start: под «Играть» — «Позвать друга на дуэль», он открывает выбор чата с @ботом',
  hello?.reply_markup?.inline_keyboard?.[1]?.[0]?.switch_inline_query === ''
    && /Позвать друга на дуэль/.test(hello.reply_markup.inline_keyboard[1][0].text), JSON.stringify(hello?.reply_markup));
await hook({ message: { from: { id: 4, first_name: 'Ann', language_code: 'en' }, chat: { id: 4, type: 'private' }, text: '/start' } });
check('/start по-английски: подпись, кнопка Play и своё меню',
  calls('sendAnimation').at(-1)?.params.caption.startsWith('Hi, Ann!')
  && calls('sendAnimation').at(-1)?.params.reply_markup.inline_keyboard[0][0].text === '🎮 Play'
  && calls('setChatMenuButton').some((c) => c.params.chat_id === 4 && c.params.menu_button.text === 'Play'));
await hook({ message: { from: { id: 1 }, chat: { id: 1, type: 'private' }, text: '/stats' } });
check('/stats: статистика в чате', calls('sendMessage').at(-1)?.params.text
  .includes(`Рейтинг: ${app.players.byId('tg1').rating}`), calls('sendMessage').at(-1)?.params.text.split('\n')[1]);
await app.setupBot();
check('при запуске: вебхук с секретом и кнопка меню', calls('setWebhook').at(-1)?.params.url === 'https://example.test/worms/api/bot/webhook'
  && calls('setWebhook').at(-1)?.params.secret_token === app.webhookSecret
  && calls('setChatMenuButton').at(-1)?.params.menu_button.web_app.url === 'https://example.test/worms/');
check('«твой ход» бот не пишет', !calls('sendMessage').some((x) => /твой ход/i.test(x.params.text)));
