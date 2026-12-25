/**
 * Набор api, часть «raids»: «Пати на босса» по переписке (server/raids.mjs) — своя
 * база и свой сервер, от других частей не зависит. Приглашения ботом, очередь
 * ходов по снимку, срок (бой не засчитан никому), место по ссылке, выход.
 */
import { createServer } from 'node:http';
import { openDb } from '../../server/db.mjs';
import { createApp } from '../../server/index.mjs';
import { signInitData } from '../../server/lib/telegram.js';
import { shiftDeadlines } from '../../server/ticker.mjs';
import { check, fakeTg, BOT, clock, setClock, mediaDir, callAt, calls } from './env.mjs';

{
  const rdb = openDb(':memory:');
  const warns = [];
  const rapp = createApp({
    db: rdb, botToken: BOT, mediaDir, publicUrl: 'https://example.test/worms',
    telegramApiBase: `http://127.0.0.1:${fakeTg.address().port}`, now: () => clock,
    log: { warn: (m) => warns.push(String(m)), log() {}, error: console.error },
  });
  const srv = createServer(rapp);
  await new Promise((res) => srv.listen(0, '127.0.0.1', res));
  const at = `http://127.0.0.1:${srv.address().port}`;
  const call = (method, path, body, token, headers = {}) => callAt(method, path, body, token, headers, at);
  const login = async (id, first_name, extra = {}) => (await call('POST', '/api/telegram', { initData: await signInitData({
    query_id: 'q', user: { id, first_name }, auth_date: String(Math.floor(clock / 1000)), ...extra,
  }, BOT) })).data;
  const realNow = clock;
  setClock(Date.UTC(2026, 10, 20, 10, 0));
  const A = await login(8001, 'Аня'), B = await login(8002, 'Боря', { start_param: 'ref_8001' });
  const C = await login(8003, 'Вика', { start_param: 'ref_8001' }), D = await login(8004, 'Чужак');
  const msgs = (tg) => calls('sendMessage').filter((m) => m.params.chat_id === tg);
  const last = (tg) => msgs(tg).at(-1)?.params;
  const urlOf = (m) => m?.reply_markup?.inline_keyboard?.[0]?.[0]?.web_app?.url ?? '';
  const settle = () => new Promise((r) => setTimeout(r, 60));
  /** Ход n, следующий — место team; dead — кто выбыл насовсем. */
  const turn = (n, team, seats, dead = [], extra = {}) => ({ turn: n, cmds: [{ k: 'track', at: 0, v: 1, n, d: [] }, { k: 'shot', at: 9, cmd: {} }],
    state: { turn: n + 1, team, worms: Array.from({ length: seats }, (_, i) => ({ x: i, y: 2, hp: 100, alive: !dead.includes(i) })) }, hash: `h${n}`, ...extra });

  const list = (await call('GET', '/api/raids/friends', null, A.token)).data.friends;
  check('босс: позвать можно своих, кому бот может написать', list.length === 2 && list.every((f) => !/^tg/.test(f.id)), JSON.stringify(list));
  const idOf = (name) => list.find((f) => f.name === name).id;
  const alien = await call('POST', '/api/raids', { boss: 'kraken', friends: [D.player.id] }, A.token);
  const nobody = await call('POST', '/api/raids', { boss: 'kraken', friends: [] }, A.token);
  const noboss = await call('POST', '/api/raids', { boss: 'х', friends: [idOf('Боря')] }, A.token);
  check('босс: чужого не позвать, одному не пойти, босса надо знать', alien.status === 403 && nobody.status === 400 && noboss.status === 400,
    [alien, nobody, noboss].map((x) => x.status).join());

  // Втроём: обоим — приглашение с кнопкой в бой, ходить сразу тому, кто собрал
  const body = { boss: 'kraken', friends: [idOf('Боря'), idOf('Вика')], turnMs: 3600_000 };
  const made = (await call('POST', '/api/raids', body, A.token)).data;
  const again = (await call('POST', '/api/raids', body, A.token)).data;
  await settle();
  const id = made.raid.id;
  check('босс: друзьям сразу пришло приглашение с кнопкой в бой',
    [8002, 8003].every((tg) => /Аня зовёт тебя на босса: Кракен/.test(last(tg)?.text) && urlOf(last(tg)).endsWith(`/?raid=${id}`)), last(8002)?.text);
  check('босс: второе нажатие — тот же бой, без новых сообщений', again.existing === true && again.raid.id === id && msgs(8002).length === 1);
  check('босс: первым ходит собравший', made.raid.myTurn && made.raid.me === 0 && made.raid.seats.length === 3 && Array.isArray(made.raid.turns));
  const early = await call('POST', `/api/raids/${id}/turn`, turn(1, 1, 3), B.token);
  check('босс: вне очереди не сходить', early.status === 409, String(early.status));

  // Очередь — по снимку; «твой ход» — следующему
  const skip = await call('POST', `/api/raids/${id}/turn`, turn(1, 2, 3), A.token);
  const t1 = await call('POST', `/api/raids/${id}/turn`, turn(1, 1, 3), A.token);
  const rep = await call('POST', `/api/raids/${id}/turn`, turn(1, 1, 3), A.token);
  await settle();
  check('босс: живого друга в очереди не перескочить', skip.status === 400, String(skip.status));
  check('босс: ход принят, повтор — тот же ответ, следующему — «твой ход»',
    t1.data.raid.seat === 1 && rep.data.repeated === true && /Твой ход! Босс — Кракен/.test(last(8002).text) && !/Твой ход/.test(last(8003).text));
  await call('POST', `/api/raids/${id}/turn`, turn(2, 2, 3), B.token);
  await call('POST', `/api/raids/${id}/turn`, turn(3, 1, 3, [0]), C.token);
  const seen = (await call('GET', `/api/raids/${id}`, null, B.token)).data.raid;
  const same = (await call('GET', `/api/raids/${id}?turn=${seen.turn}`, null, B.token)).data.raid;
  const tracks = seen.turns.map((t) => t.cmds.some((c) => c.k === 'track'));
  check('босс: выбывшего очередь обходит; повтор хранится у ходов, что игрок ещё не видел',
    seen.myTurn && seen.turn === 4 && String(tracks) === 'false,true,true', JSON.stringify(tracks));
  check('босс: опрос без нового хода — без истории', !same.turns && same.turn === seen.turn);
  // Победа — всем, кроме закончившего
  const win = turn(4, 1, 3, [0], { over: true, won: true });
  win.state.over = true;
  const done = (await call('POST', `/api/raids/${id}/turn`, win, B.token)).data.raid;
  await settle();
  check('босс: победа — остальным сообщение с кнопкой в бой', done.status === 'won'
    && [8001, 8003].every((tg) => /Босс повержен: Кракен/.test(last(tg).text) && urlOf(last(tg)).endsWith(`/?raid=${id}`)) && !/повержен/.test(last(8002).text));

  // Не сходил вовремя — бой не засчитан никому, об этом — всем
  const r2 = (await call('POST', '/api/raids', { ...body, friends: [idOf('Боря')] }, A.token)).data.raid;
  await call('POST', `/api/raids/${r2.id}/turn`, turn(1, 1, 2), A.token);
  await settle();
  setClock(clock + 50 * 60_000);
  const reminded = await rapp.raids.tick();
  check('босс: перед сроком — напоминание тому, чей ход', reminded.reminded === 1 && /Осталось 15 минут/.test(last(8002).text), last(8002).text);
  setClock(clock + 11 * 60_000);
  const out = await rapp.raids.tick();
  const v = (await call('GET', '/api/raids', null, B.token)).data.items.find((x) => x.id === r2.id);
  check('босс: срок вышел — бой не засчитан, сообщение обоим', out.voided === 1 && v.status === 'void' && v.reason === 'timeout' && v.fault === 1
    && /твой ход не сделан вовремя/.test(last(8002).text) && /Боря не успел сходить/.test(last(8001).text), `${last(8001).text} | ${last(8002).text}`);
  const tooLate = await call('POST', `/api/raids/${r2.id}/turn`, turn(2, 0, 2), B.token);
  check('босс: ход в незасчитанном бою не принимается', tooLate.status === 409 && tooLate.data.raid.status === 'void', String(tooLate.status));

  // «Ещё раз» нажали оба: второй попадает в бой первого
  const back = (await call('GET', '/api/raids/friends', null, B.token)).data.friends.find((f) => f.name === 'Аня').id;
  const one = (await call('POST', '/api/raids', { boss: 'robot', friends: [idOf('Боря')], turnMs: 3600_000 }, A.token)).data.raid;
  const two = (await call('POST', '/api/raids', { boss: 'robot', friends: [back], turnMs: 3600_000 }, B.token)).data;
  check('босс: позвали друг друга разом — один бой, а не два', two.existing === true && two.raid.id === one.id && two.raid.me === 1);

  // Место по ссылке: новичок по ней — в бой, приглашение засчитано собравшему; срок — с его прихода
  const r3 = (await call('POST', '/api/raids', { boss: 'doll', link: 1, turnMs: 600_000 }, A.token)).data.raid;
  await call('POST', `/api/raids/${r3.id}/turn`, turn(1, 1, 2), A.token);
  setClock(clock + 5 * 60_000);
  const N = await login(8005, 'Новичок', { start_param: `raid_${r3.code}` });
  const joined = (await call('POST', '/api/raids/join', { code: r3.code }, N.token)).data.raid;
  const full = await call('POST', '/api/raids/join', { code: r3.code }, D.token);
  const from = rdb.prepare('select referred_by, source from player where id = ?').get('tg8005');
  check('босс: место по ссылке занял первый, дальше мест нет', joined.me === 1 && joined.myTurn && !joined.code
    && joined.deadline === clock + 600_000 && full.status === 404, JSON.stringify(joined));
  check('босс: новичок по ссылке — приглашённый собравшим', from.referred_by === 'tg8001' && from.source === 'raid', JSON.stringify(from));

  // Выход — бой не засчитан; простой сервера сдвигает срок
  rdb.prepare("insert or replace into setting (key, value) values ('alive_at', ?)").run(String(clock));
  shiftDeadlines(rdb, clock + 3600_000);
  const moved = (await call('GET', `/api/raids/${r3.id}`, null, N.token)).data.raid.deadline;
  check('босс: простой сервера сдвигает срок хода', moved === clock + 600_000 + 3600_000, String(moved - clock));
  const quit = (await call('POST', `/api/raids/${r3.id}/quit`, {}, N.token)).data.raid;
  await settle();
  check('босс: вышел один — бой не засчитан, другому сообщение', quit.status === 'void' && quit.reason === 'quit' && /Новичок — выход из боя/.test(last(8001).text), last(8001).text);
  check('босс: без предупреждений сервера', !warns.length, warns.join('\n'));
  setClock(realNow);
  srv.close();
}
