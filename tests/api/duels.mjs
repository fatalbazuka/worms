/**
 * Набор api, часть «duels» (tests/api.mjs грузит части по очереди в одном процессе,
 * на одном сервере и одной базе — порядок важен: части опираются на состояние от прежних).
 * Дуэли по переписке: очередь, повтор хода, лимиты, срок хода, пропуски.
 */
import { createServer } from 'node:http';
import { openDb } from '../../server/db.mjs';
import { createApp } from '../../server/index.mjs';
import { signInitData } from '../../server/lib/telegram.js';
import { COMPAT_HEADER, COMPAT } from '../../server/lib/compat.js';
import { check, fakeTg, BOT, clock, setClock, mediaDir, callAt, calls } from './env.mjs';

// --- дуэли по переписке: очередь, повтор хода, лимиты, срок хода, пропуски, только друзья ---
{
  const ddb = openDb(':memory:');
  const warns = [];
  const dapp = createApp({
    db: ddb, botToken: BOT, mediaDir, adminIds: [7001], publicUrl: 'https://example.test/worms',
    telegramApiBase: `http://127.0.0.1:${fakeTg.address().port}`, now: () => clock,
    log: { warn: (m) => warns.push(String(m)), log() {}, error: console.error },
  });
  const dsrv = createServer(dapp);
  await new Promise((res) => dsrv.listen(0, '127.0.0.1', res));
  const at = `http://127.0.0.1:${dsrv.address().port}`;
  const call = (method, path, body, token, headers = {}) => callAt(method, path, body, token, headers, at);
  const hook = (update) => callAt('POST', '/api/bot/webhook', update, null, { 'x-telegram-bot-api-secret-token': dapp.webhookSecret }, at);
  const login = async (id, first_name, extra = {}) => (await call('POST', '/api/telegram', { initData: await signInitData({
    query_id: 'q', user: { id, first_name }, auth_date: String(Math.floor(clock / 1000)), ...extra,
  }, BOT) })).data;
  const realNow = clock;
  setClock(Date.UTC(2026, 10, 20, 10, 0));            // 13:00 МСК — днём бот пишет со звуком
  const A = await login(7001, 'Хозяин'), B = await login(7002, 'Гость', { start_param: 'ref_7001' });
  const C = await login(7003, 'Чужой');
  await call('GET', '/api/season', null, A.token);   // сезон идёт с этой минуты: в нём — приведённые друзья
  const msgsTo = (tg) => calls('sendMessage').filter((m) => m.params.chat_id === tg);
  // Ход как его шлёт игра: приказы для показа и снимок итога — очередь у соперника
  const turn = (n, extra = {}) => ({ turn: n, cmds: [{ k: 'shot', at: 900, cmd: { type: 'shot', turn: n, worm: 0, vx: 300, vy: -200 } }],
    state: { turn: n + 1, team: n % 2, worms: [{ x: 1, y: 2, hp: 100, alive: true }] }, hash: `h${n}`, ...extra });
  // Снимок конца партии: 2 на 2, команда бойца i — i % 2; живы только бойцы команд из alive
  const endState = (n, alive) => ({ turn: n, team: (n + 1) % 2, over: true,
    worms: [0, 1, 2, 3].map((i) => ({ x: 10 * i, y: 2, hp: alive.includes(i % 2) ? 40 : 0, alive: alive.includes(i % 2) })) });

  // Вызвать можно любого — и не друга (из рейтинга, по коду); одна идущая дуэль на пару
  let r = await call('POST', '/api/duels', { opponent: C.player.id }, A.token);
  const twice = await call('POST', '/api/duels', { opponent: C.player.id }, A.token);
  // Старая версия игры (без номера совместимости или с меньшим) в дуэль не пускается
  const oldGet = await call('GET', `/api/duels/${r.data.duel.id}`, null, A.token, { [COMPAT_HEADER]: '' });
  const oldNew = await call('POST', '/api/duels', { opponent: C.player.id }, A.token, { [COMPAT_HEADER]: String(COMPAT - 1) });
  check('дуэль: старая версия игры получает 426 и просьбу обновиться',
    oldGet.status === 426 && oldGet.data?.update === true && oldNew.status === 426, `${oldGet.status} ${oldNew.status}`);
  check('дуэль по переписке: и не с другом можно; вторая с тем же — та же дуэль',
    r.status === 200 && twice.data?.existing === true && twice.data.duel.id === r.data.duel.id, `${r.status} ${JSON.stringify(twice.data)}`);
  await call('POST', `/api/duels/${r.data.duel.id}/resign`, null, A.token);
  // Код игрока: в профиле, пять знаков; вызов по коду — без дружбы и без чата
  const meC = (await call('GET', '/api/me', null, C.token)).data.player;
  const meC2 = (await call('GET', '/api/me', null, C.token)).data.player;
  const byCode = await call('POST', '/api/duels', { code: meC.code.toLowerCase(), theyFirst: true }, B.token);
  const ownCode = await call('POST', '/api/duels', { code: meC.code }, C.token);
  const noCode = await call('POST', '/api/duels', { code: 'ZZZZZ' }, B.token);
  check('код игрока: пять знаков, не меняется; по коду — дуэль, свой код и чужой несуществующий — отказ',
    /^[A-Z2-9]{5}$/.test(meC.code ?? '') && meC2.code === meC.code && byCode.status === 200
      && byCode.data.duel.opponent?.id === C.player.publicId && byCode.data.duel.myTurn === false
      && ownCode.status === 400 && noCode.status === 404, `${meC.code} ${byCode.status} ${ownCode.status} ${noCode.status}`);
  await call('POST', `/api/duels/${byCode.data.duel.id}/resign`, null, B.token);
  // Соперник — по публичному id (как из рейтинга); выше C — по прежнему tg-id
  r = await call('POST', '/api/duels', { opponent: B.player.publicId }, A.token);
  const d1 = r.data?.duel;
  const bView = (await call('GET', '/api/duels', null, B.token)).data;
  check('дуэль с другом: создатель ходит первым, у друга — «ждём»',
    r.status === 200 && d1.myTurn === true && d1.me === 0 && d1.turn === 1 && d1.opponent.id === B.player.publicId
      && d1.p1.id === A.player.id
      && bView.items[0]?.id === d1.id && bView.items[0].myTurn === false && bView.myTurn === 0, JSON.stringify(d1));

  const notMine = await call('POST', `/api/duels/${d1.id}/turn`, turn(1), B.token);
  const badQueue = await call('POST', `/api/duels/${d1.id}/turn`, { ...turn(1), state: { turn: 3, team: 0, worms: [] } }, A.token);
  const sentBefore = msgsTo(7002).length;
  const ok1 = await call('POST', `/api/duels/${d1.id}/turn`, turn(1), A.token);
  const again = await call('POST', `/api/duels/${d1.id}/turn`, turn(1), A.token);
  const toB = msgsTo(7002).slice(sentBefore);
  check('ход: чужой — отказ, не сходится с очередью — отказ, свой — принят; повтор того же хода — тот же ответ',
    notMine.status === 409 && badQueue.status === 400 && ok1.status === 200 && ok1.data.duel.turn === 2
      && again.status === 200 && again.data.repeated === true
      && ddb.prepare('select count(*) as n from duel_turn where duel_id = ?').get(d1.id).n === 1,
    `${notMine.status} ${badQueue.status} ${ok1.status} ${again.status}`);
  check('бот: «⚔️ Твой ход против Хозяин» с кнопкой прямо в дуэль, один раз',
    toB.length === 1 && /твой ход против Хозяин/i.test(toB[0].params.text)
      && toB[0].params.reply_markup.inline_keyboard[0][0].web_app.url.endsWith(`?duel=${d1.id}`)
      && !toB[0].params.disable_notification, JSON.stringify(toB.map((m) => m.params.text)));

  // Второй игрок получает партию целиком и шлёт свой ход с тем, что у него вышло
  const full = (await call('GET', `/api/duels/${d1.id}`, null, B.token)).data.duel;
  check('дуэль целиком: зерно и история ходов с приказами и снимком',
    Number.isSafeInteger(full.seed) && full.turns.length === 1 && full.turns[0].team === 0
      && full.turns[0].cmds[0].k === 'shot' && full.turns[0].state.turn === 2 && full.turns[0].hash === 'h1', JSON.stringify(full.turns));
  // Хозяин сейчас смотрит дуэль (опрашивает её) — бот ему не пишет
  await call('GET', `/api/duels/${d1.id}`, null, A.token);
  const toA0 = msgsTo(7001).length;
  await call('POST', `/api/duels/${d1.id}/turn`, turn(2, { prevHash: 'other' }), B.token);
  check('свёртка не сошлась — в журнале сервера и в истории; партия идёт дальше',
    warns.some((w) => /разошлось h1 != other/.test(w))
      && ddb.prepare('select seen_hash from duel_turn where duel_id = ? and n = 1').get(d1.id).seen_hash === 'other'
      && (await call('GET', `/api/duels/${d1.id}`, null, A.token)).data.duel.myTurn === true, warns.join(' | '));
  check('кто сейчас смотрит дуэль, тому «твой ход» не пишем', msgsTo(7001).length === toA0);

  // «Кого вызвать»: соперник по дуэли, где оба сходили, — друг; по рейтингу — ближайшие, без тех, с кем уже идёт дуэль
  {
    const E = await login(7005, 'Дуэлянт');
    const de = (await call('POST', '/api/duels', { opponent: E.player.publicId }, A.token)).data.duel;
    await call('POST', `/api/duels/${de.id}/turn`, turn(1), A.token);
    const before = (await call('GET', '/api/friends', null, E.token)).data.friends.some((f) => f.name === 'Хозяин');
    await call('POST', `/api/duels/${de.id}/turn`, turn(2), E.token);
    const after = (await call('GET', '/api/friends', null, E.token)).data.friends.some((f) => f.name === 'Хозяин');
    check('дуэль, где оба сходили, делает друзьями (после одного хода — ещё нет)', !before && after, `${before} ${after}`);
    const rv = await call('GET', '/api/duels/rivals', null, A.token);
    check('«По рейтингу»: список без себя и без тех, с кем уже идёт дуэль',
      rv.status === 200 && Array.isArray(rv.data.items) && rv.data.items.length <= 6
        && !rv.data.items.some((x) => x.name === 'Хозяин' || x.name === 'Дуэлянт' || x.name === 'Гость'), JSON.stringify(rv.data));
    await call('POST', `/api/duels/${de.id}/resign`, null, A.token);
  }

  // Срок хода: за два часа — напоминание (одно), после срока — пропуск и ход сопернику
  setClock(clock + 22 * 3600_000 + 60_000);
  const t1 = await dapp.duels.tick();
  const t1again = await dapp.duels.tick();
  const remind = msgsTo(7001).at(-1)?.params.text ?? '';
  setClock(clock + 2 * 3600_000);
  const t2 = await dapp.duels.tick();
  const skipMsg = msgsTo(7002).at(-1)?.params.text ?? '';
  let d = (await call('GET', `/api/duels/${d1.id}`, null, B.token)).data.duel;
  check('за 2 часа до срока — одно напоминание; срок вышел — ход пропущен, очередь у соперника',
    t1.reminded === 1 && t1again.reminded === 0 && /Осталось 2 часа/.test(remind) && t2.skipped === 1
      && d.turn === 4 && d.myTurn === true && d.turns.at(-1).kind === 'skip' && d.skips[0] === 1
      && /Хозяин не успел походить/.test(skipMsg), `${JSON.stringify(t1)} ${JSON.stringify(t2)} ${skipMsg.split('\n')[0]}`);
  // Пропуски подряд: Гость ходит, Хозяин молчит ещё дважды — поражение по времени
  await call('POST', `/api/duels/${d1.id}/turn`, turn(4), B.token);
  setClock(clock + 24 * 3600_000 + 1000); await dapp.duels.tick();           // пропуск Хозяина №2
  await call('POST', `/api/duels/${d1.id}/turn`, turn(6), B.token);
  setClock(clock + 24 * 3600_000 + 1000);
  const t3 = await dapp.duels.tick();                                // №3 — конец
  d = (await call('GET', `/api/duels/${d1.id}`, null, A.token)).data.duel;
  const finA = msgsTo(7001).at(-1)?.params.text ?? '', finB = msgsTo(7002).at(-1)?.params.text ?? '';
  check('три пропуска подряд — поражение; итог бот пишет обоим',
    t3.lost === 1 && d.status === 'finished' && d.winner === 1 && d.reason === 'timeout'
      && /проиграна/.test(finA) && /Победа в дуэли против Хозяин/.test(finB), `${d.status} ${d.reason} | ${finA} | ${finB}`);
  {
    // Гость пришёл по ссылке Хозяина и доиграл первый бой — обоим по скину, один раз
    await new Promise((res) => setTimeout(res, 100));
    const gifts = ddb.prepare("select player_id, skin, boxes, reason from bonus where reason like 'ref-play-%' order by reason").all();
    const shopB = (await call('GET', '/api/shop', null, B.token)).data;
    const season = (await call('GET', '/api/season', null, A.token)).data.season;
    const gotMsg = msgsTo(7001).some((m) => /сыграл первый бой — тебе скин/.test(m.params.text))
      && msgsTo(7002).some((m) => /Первый бой сыгран/.test(m.params.text));
    check('друг сыграл первый бой: обоим по скину и сообщение; в сезоне счёт приведённых',
      gifts.length === 2 && gifts.every((g) => g.skin) && shopB.owned.skins.includes(gifts[0].skin) && gotMsg
        && season.invite?.me === 1 && season.invite.top[0]?.name === 'Хозяин',
      `${JSON.stringify(gifts)} ${gotMsg} ${JSON.stringify(season.invite)}`);
  }

  // Ссылкой: чужой принимает по коду после первого хода; потом с ним можно реванш
  const link = (await call('POST', '/api/duels', { link: true }, A.token)).data.duel;
  await call('POST', `/api/duels/${link.id}/turn`, turn(1), A.token);
  const joined = await call('POST', '/api/duels/join', { code: link.code }, C.token);
  const joinedAgain = await call('POST', '/api/duels/join', { code: link.code }, B.token);
  check('по ссылке: код у создателя, принявший сразу ходит, второй раз ссылка не принимается',
    /^[A-Z2-9]{6}$/.test(link.code ?? '') && joined.status === 200 && joined.data.duel.myTurn === true
      && joined.data.duel.me === 1 && joined.data.duel.deadline > clock && joinedAgain.status === 404,
    `${link.code} ${joined.status} ${joinedAgain.status}`);
  // Итог боем: ходивший сообщает победителя — дуэль окончена, обоим итог
  const before = msgsTo(7001).length;
  const rA0 = ddb.prepare('select rating, wins, losses from player where id = ?').get(A.player.id);
  const rC0 = ddb.prepare('select rating, wins, losses from player where id = ?').get(C.player.id);
  // Подделка итога: победа при живых бойцах соперника в своём же снимке, ничья при
  // живых, снимок без over — сервер отклоняет «плохой ход», дуэль идёт, рейтинг на месте
  const fakes = [
    { ...turn(2), over: true, winner: 1 },
    { ...turn(2), state: endState(2, [0, 1]), over: true, winner: 1 },
    { ...turn(2), state: endState(2, [0]), over: true, winner: 1 },
    { ...turn(2), state: endState(2, [1]), over: true, winner: -1 },
    { ...turn(2), state: { ...endState(2, [1]), over: false }, over: true, winner: 1 },
  ];
  const fakeRes = [];
  for (const body of fakes) fakeRes.push(await call('POST', `/api/duels/${link.id}/turn`, body, C.token));
  const afterFake = (await call('GET', `/api/duels/${link.id}`, null, C.token)).data.duel;
  const rC0f = ddb.prepare('select rating, wins, losses from player where id = ?').get(C.player.id);
  check('итог, которого нет в снимке ходившего, отклоняется: дуэль идёт, рейтинг не тронут',
    fakeRes.every((x) => x.status === 400 && x.data?.error === 'плохой ход')
      && afterFake.status === 'active' && afterFake.turn === 2 && afterFake.myTurn === true
      && rC0f.rating === rC0.rating && rC0f.wins === rC0.wins,
    `${fakeRes.map((x) => `${x.status} ${x.data?.error}`).join(' | ')} ${afterFake.status} ${afterFake.turn}`);
  r = await call('POST', `/api/duels/${link.id}/turn`, { ...turn(2), state: endState(2, [1]), over: true, winner: 1 }, C.token);
  check('последний ход с победой — дуэль окончена, проигравшему итог',
    r.data?.duel?.status === 'finished' && r.data.duel.winner === 1 && r.data.duel.reason === 'kill'
      && msgsTo(7001).slice(before).some((m) => /проиграна/.test(m.params.text)), JSON.stringify(r.data?.duel));
  {
    const rA1 = ddb.prepare('select rating, wins, losses from player where id = ?').get(A.player.id);
    const rC1 = ddb.prepare('select rating, wins, losses from player where id = ?').get(C.player.id);
    const d = r.data.duel;
    const lostMsg = msgsTo(7001).slice(before).map((m) => m.params.text).join(' | ');
    check('дуэль по переписке на рейтинг: победителю +, проигравшему −, счёт побед; в итоге и в сообщении',
      d.delta > 0 && rC1.rating === rC0.rating + d.delta
        && rC1.wins === rC0.wins + 1 && rA1.losses === rA0.losses + 1
        && (rA0.rating === 1000 ? /Рейтинг остаётся 1000/.test(lostMsg) : new RegExp(`Рейтинг −${rA0.rating - rA1.rating}\\.`).test(lostMsg))
        && rA1.rating === Math.max(1000, rA0.rating - d.delta),
      `${JSON.stringify(rA0)}→${JSON.stringify(rA1)} ${JSON.stringify(rC0)}→${JSON.stringify(rC1)} δ${d.delta} | ${lostMsg}`);
    const hist = (await call('GET', '/api/me/history', null, C.token)).data.items ?? [];
    const chess = hist.find((x) => x.kind === 'chess');
    check('профиль: доигранная шахматная партия в «Последних боях» — с соперником и сдвигом рейтинга',
      chess && chess.won === true && chess.delta === d.delta && chess.opponent?.name === 'Хозяин', JSON.stringify(hist.slice(0, 3)));
  }
  // Соперник восстановил последний ход и сообщил, что у него вышло (duels.confirm).
  // Не сошлось — дуэль спорная: рейтинг и победитель на месте (автоматического отката нет), админу строка
  {
    const rating = (id) => ({ ...ddb.prepare('select rating, wins, losses from player where id = ?').get(id) });
    const self = await call('POST', `/api/duels/${link.id}/confirm`, { turn: 2, hash: 'h2', winner: 1 }, C.token);
    const toAdmin = msgsTo(7001).length;          // в этом наборе админ — Хозяин (adminIds)
    const rA1 = rating(A.player.id), rC1 = rating(C.player.id);
    const delta0 = ddb.prepare('select delta from duel where id = ?').get(link.id).delta;
    const bad = await call('POST', `/api/duels/${link.id}/confirm`, { turn: 2, hash: 'feedbeef', winner: 1 }, A.token);
    const rA2 = rating(A.player.id), rC2 = rating(C.player.id);
    const again = await call('POST', `/api/duels/${link.id}/confirm`, { turn: 2, hash: 'h2', winner: 1 }, A.token);
    const rA3 = rating(A.player.id), rC3 = rating(C.player.id);
    const viewA = (await call('GET', `/api/duels/${link.id}`, null, A.token)).data.duel;
    await new Promise((res) => setTimeout(res, 100));   // админу бот пишет, не дожидаясь ответа
    const row = { ...ddb.prepare('select check_status, check_by, check_hash, check_winner, winner, delta from duel where id = ?').get(link.id) };
    const alert = msgsTo(7001).slice(toAdmin).map((m) => m.params.text).join(' | ');
    check('итог не сошёлся у соперника — дуэль спорная, рейтинг и победитель на месте, админу строка',
      self.status === 200 && self.data.check === null && bad.status === 200 && bad.data.check === 'disputed' && again.data?.check === 'disputed'
        && JSON.stringify([rA2, rC2]) === JSON.stringify([rA1, rC1])
        && JSON.stringify([rA3, rC3]) === JSON.stringify([rA2, rC2])
        && viewA.check === 'disputed' && viewA.winner === 1 && viewA.status === 'finished' && delta0 > 0 && typeof viewA.delta === 'number' && row.delta === delta0
        && row.check_by === A.player.id && row.check_hash === 'feedbeef' && row.check_winner === 1 && row.winner === C.player.id
        && /Спорная дуэль/.test(alert) && /рейтинг не тронут/.test(alert) && warns.some((w) => /итог спорный/.test(w)),
      `${JSON.stringify(self.data)} ${JSON.stringify(bad.data)} ${JSON.stringify([rA1, rA2, rC1, rC2])} ${JSON.stringify(row)} ${alert}`);

    // Совпало — подтверждена, рейтинг на месте
    const dd = (await call('POST', '/api/duels', { opponent: B.player.id }, A.token)).data.duel;
    const end = await call('POST', `/api/duels/${dd.id}/turn`, { ...turn(1), state: endState(1, [0]), over: true, winner: 0 }, A.token);
    const before = [rating(A.player.id), rating(B.player.id)];
    const ok = await call('POST', `/api/duels/${dd.id}/confirm`, { turn: 1, hash: 'h1', winner: 0 }, B.token);
    const after = [rating(A.player.id), rating(B.player.id)];
    const viewB = (await call('GET', `/api/duels/${dd.id}`, null, B.token)).data.duel;
    check('итог сошёлся у соперника — дуэль подтверждена, рейтинг не тронут',
      end.data?.duel?.status === 'finished' && end.data.duel.delta > 0 && ok.data?.check === 'ok'
        && JSON.stringify(before) === JSON.stringify(after) && viewB.check === 'ok' && typeof viewB.delta === 'number',
      `${JSON.stringify(end.data?.duel)} ${JSON.stringify(ok.data)} ${JSON.stringify([before, after])}`);
  }
  r = await call('POST', '/api/duels', { opponent: C.player.id }, A.token);
  check('с соперником по прошлой дуэли можно реванш, хоть он и не друг', r.status === 200, r.data?.error);

  // Вызов «позвал и ушёл»: создатель не ходит, первым ходит принявший, создателю — «твой ход»
  const inv = (await call('POST', '/api/duels', { link: true, theyFirst: true }, B.token)).data.duel;
  const early = await call('POST', `/api/duels/${inv.id}/turn`, turn(1), B.token);
  const accepted = await call('POST', '/api/duels/join', { code: inv.code }, C.token);
  const beforeB = msgsTo(7002).length;
  const first = await call('POST', `/api/duels/${inv.id}/turn`, turn(1), C.token);
  const nudge = msgsTo(7002).slice(beforeB).map((m) => m.params.text).join(' | ');
  check('вызов: пока не приняли — не «твой ход» и ходить нельзя; принявший ходит первым, позвавшему — «твой ход»',
    inv.invite === true && inv.myTurn === false && early.status === 409
      && accepted.data?.duel?.me === 0 && accepted.data.duel.myTurn === true
      && first.status === 200 && /Твой ход против Чужой/.test(nudge),
    `${JSON.stringify(inv)} ${early.status} ${JSON.stringify(accepted.data?.duel)} ${first.status} ${nudge}`);

  // Сходил и тут же закрыл игру, а соперник ответил через секунды: «он же
  // смотрит» — сразу не пишем, но хода он не увидел — сообщение досылается
  await call('GET', `/api/duels/${inv.id}`, null, C.token);
  const toC0 = msgsTo(7003).length;
  await call('POST', `/api/duels/${inv.id}/turn`, turn(2), B.token);
  const quiet = msgsTo(7003).length === toC0;
  setClock(clock + 50_000);
  const lateTick = await dapp.duels.tick();
  const lateMsg = msgsTo(7003).slice(toC0).map((m) => m.params.text).join(' | ');
  const lateAgain = await dapp.duels.tick();
  check('«твой ход» досылается, если игрок ушёл, не увидев ход соперника; один раз',
    quiet && lateTick.late === 1 && /Твой ход против Гость/.test(lateMsg) && lateAgain.late === 0
      && msgsTo(7003).length === toC0 + 1, `${quiet} ${JSON.stringify(lateTick)} ${lateMsg}`);

  // Пришёл в игру по ссылке на шахматную партию — тоже приглашение: обоим по коробке
  {
    const inv2 = (await call('POST', '/api/duels', { link: true, theyFirst: true }, B.token)).data.duel;
    const fresh = (await call('POST', '/api/telegram', { initData: await signInitData({
      query_id: 'q', user: { id: 7099, first_name: 'Новичок' }, auth_date: String(Math.floor(clock / 1000)), start_param: `duel_${inv2.code}`,
    }, BOT) })).data;
    await new Promise((res) => setTimeout(res, 150));   // сообщение позвавшему уходит без ожидания
    const row = ddb.prepare('select referred_by from player where id = ?').get(fresh.player.id);
    const gifts = ddb.prepare("select player_id, reason from bonus where ref = ? or player_id = ?").all(fresh.player.id, fresh.player.id);
    const hostMsg = msgsTo(7002).map((m) => m.params.text).filter((t) => /по твоему приглашению/.test(t)).join(' | ');
    check('новичок по ссылке на партию — приглашённый: обоим по коробке, позвавшему сообщение',
      row?.referred_by === B.player.id && gifts.some((g) => g.reason === 'ref-host') && gifts.some((g) => g.reason === 'ref-guest')
        && /по твоему приглашению/.test(hostMsg), `${JSON.stringify(row)} ${JSON.stringify(gifts)} ${hostMsg}`);
    await call('POST', '/api/duels/join', { code: inv2.code }, fresh.token);
    await call('POST', `/api/duels/${inv2.id}/resign`, null, B.token);
  }

  // /duellog: разбор дуэли по ходам — чем стрелял, куда пришёл взрыв, здоровье
  {
    const lg = (await call('POST', '/api/duels', { link: true, theyFirst: true }, A.token)).data.duel;
    await call('POST', '/api/duels/join', { code: lg.code }, C.token);
    const st = (n, hp) => ({ turn: n + 1, team: n % 2, worms: [{ x: 1, y: 2, hp: hp[0], alive: true }, { x: 5, y: 2, hp: hp[1], alive: true }] });
    await call('POST', `/api/duels/${lg.id}/turn`, { turn: 1, hash: 'a', state: st(1, [100, 64]), cmds: [
      { k: 'shot', at: 100, cmd: { type: 'shot', turn: 1, worm: 0, vx: 1, vy: 1, weapon: 0 } },
      { k: 'boom', at: 900, x: 5, y: 2, r: 72, hits: [[1, 36]], near: 12 }] }, C.token);
    await call('POST', `/api/duels/${lg.id}/turn`, { turn: 2, hash: 'b', state: st(2, [100, 64]), cmds: [
      { k: 'shot', at: 100, cmd: { type: 'shot', turn: 2, worm: 1, vx: 1, vy: 1, weapon: 17 } },
      { k: 'boom', at: 900, x: 300, y: 2, r: 72, hits: [], near: 140 }] }, A.token);
    await hook({ message: { from: { id: 7001, first_name: 'Хозяин' }, chat: { id: 7001, type: 'private' }, text: `/duellog ${lg.id}` } });
    const text = msgsTo(7001).at(-1)?.params.text ?? '';
    check('/duellog: по ходам — оружие, взрыв (задел или мимо) и здоровье с разницей',
      /1\. Чужой: базука → задел #1 −36/.test(text) && /HP 100\/64/.test(text)
        && /2\. Хозяин: самонаводка → мимо \(до бойца 140px, радиус 72\)/.test(text), text);
    const stranger = msgsTo(7003).length;
    await hook({ message: { from: { id: 7003, first_name: 'Чужой' }, chat: { id: 7003, type: 'private' }, text: `/duellog ${lg.id}` } });
    check('/duellog — только админу', !/Дуэль \d+:/.test(msgsTo(7003).slice(stranger).map((m) => m.params.text).join()));
    await call('POST', `/api/duels/${lg.id}/resign`, null, A.token);
  }

  // Сдаться: дуэль соперника, пишем только ему. Ночью — без звука
  setClock(Date.UTC(2026, 10, 27, 21, 30));           // 00:30 МСК
  const rev = r.data.duel;
  await call('POST', `/api/duels/${rev.id}/turn`, turn(1), A.token);
  const night = msgsTo(7003).at(-1)?.params;
  const toCbefore = msgsTo(7003).length, toAbefore = msgsTo(7001).length;
  r = await call('POST', `/api/duels/${rev.id}/resign`, {}, A.token);
  check('ночью «твой ход» приходит без звука', night?.disable_notification === true && /твой ход/i.test(night.text));
  check('сдался — победа сопернику, итог пишем только ему',
    r.data?.duel?.status === 'finished' && r.data.duel.winner === 1 && r.data.duel.reason === 'resign'
      && msgsTo(7003).length === toCbefore + 1 && msgsTo(7001).length === toAbefore, JSON.stringify(r.data?.duel));

  // /mute глушит напоминания, но не «твой ход»; /muteall — и дуэли
  await hook({ message: { from: { id: 7002, first_name: 'Гость' }, chat: { id: 7002, type: 'private' }, text: '/mute' } });
  setClock(Date.UTC(2026, 10, 28, 10, 0));
  const d2 = (await call('POST', '/api/duels', { opponent: B.player.id }, A.token)).data.duel;
  const toBmuted = msgsTo(7002).length;
  await call('POST', `/api/duels/${d2.id}/turn`, turn(1), A.token);
  check('после /mute «твой ход» всё равно приходит', msgsTo(7002).length === toBmuted + 1 && /твой ход/i.test(msgsTo(7002).at(-1).params.text),
    JSON.stringify(msgsTo(7002).slice(-1)));
  await hook({ message: { from: { id: 7003, first_name: 'Третий' }, chat: { id: 7003, type: 'private' }, text: '/muteall' } });
  const d3 = (await call('POST', '/api/duels', { opponent: C.player.id }, A.token)).data.duel;
  const toCmuted = msgsTo(7003).length;
  await call('POST', `/api/duels/${d3.id}/turn`, turn(1), A.token);
  check('после /muteall «твой ход» не приходит', msgsTo(7003).length === toCmuted, JSON.stringify(msgsTo(7003).slice(-1)));
  await hook({ message: { from: { id: 7003, first_name: 'Третий' }, chat: { id: 7003, type: 'private' }, text: '/unmute' } });
  await call('POST', `/api/duels/${d3.id}/resign`, null, A.token);    // слот A — для проверки лимита ниже
  // Язык Telegram запоминается при входе: англоязычному бот пишет «твой ход» по-английски
  const john = dapp.players.upsertTg({ id: 7021, first_name: 'John', language_code: 'en-US' });
  const dj = (await call('POST', '/api/duels', { opponent: dapp.players.publicId(john.id) }, A.token)).data.duel;
  await call('POST', `/api/duels/${dj.id}/turn`, turn(1), A.token);
  const toJohn = msgsTo(7021).at(-1)?.params;
  check('англоязычному «твой ход» — по-английски, с английской кнопкой; русскому — по-русски',
    /^⚔️ Your turn against Хозяин!/.test(toJohn?.text ?? '') && /24 hours per move/.test(toJohn.text) && /\/muteall — no duel/.test(toJohn.text)
      && toJohn.reply_markup.inline_keyboard[0][0].text === '⚔️ Move' && dapp.players.byId(john.id).lang === 'en-US'
      && /Твой ход против/.test(msgsTo(7002).at(-1)?.params.text ?? ''), JSON.stringify(toJohn));
  await call('POST', `/api/duels/${dj.id}/resign`, null, A.token);

  // Срок хода на выбор (10 минут, 1 час, 1 день, 3 дня): хранится у дуэли, по нему —
  // сроки, напоминание и пропуск; старый клиент (без поля) и чужое число — сутки
  {
    const P = await login(7011, 'Быстрый'), Q = await login(7012, 'Шустрый'), S = await login(7013, 'Соня'), Z = await login(7014, 'Засоня');
    const quick = (await call('POST', '/api/duels', { opponent: Q.player.publicId, turnMs: 600_000 }, P.token)).data.duel;
    const row = ddb.prepare('select turn_ms, deadline from duel where id = ?').get(quick.id);
    const old = (await call('POST', '/api/duels', { opponent: S.player.publicId }, P.token)).data.duel;
    const odd = (await call('POST', '/api/duels', { link: true, theyFirst: true, turnMs: 12345 }, P.token)).data.duel;
    const listQ = (await call('GET', '/api/duels', null, Q.token)).data.items.find((x) => x.id === quick.id);
    check('срок хода хранится у дуэли и виден обоим; запрос без срока (старый клиент) и с чужим числом — сутки',
      quick.turnMs === 600_000 && row.turn_ms === 600_000 && row.deadline === clock + 600_000 && listQ?.turnMs === 600_000
        && old.turnMs === 86_400_000 && old.deadline === clock + 86_400_000 && odd.turnMs === 86_400_000,
      JSON.stringify({ quick: quick.turnMs, row, old: old.turnMs, odd: odd.turnMs }));
    // Старая дуэль (до миграции, turn_ms null) — сутки
    ddb.prepare('update duel set turn_ms = null where id = ?').run(old.id);
    check('дуэль без срока в базе (до миграции) — сутки',
      (await call('GET', `/api/duels/${old.id}`, null, P.token)).data.duel.turnMs === 86_400_000);
    await call('POST', `/api/duels/${old.id}/resign`, null, P.token);
    await call('POST', `/api/duels/${odd.id}/resign`, null, P.token);
    // Короткий срок: оба сходили; Быстрый молчит — за 3 минуты напоминание, через 10 — пропуск
    const toQ0 = msgsTo(7012).length;
    await call('POST', `/api/duels/${quick.id}/turn`, turn(1), P.token);
    const qMsg = msgsTo(7012).slice(toQ0).map((m) => m.params.text).join(' | ');
    await call('POST', `/api/duels/${quick.id}/turn`, turn(2), Q.token);
    const dl = ddb.prepare('select deadline from duel where id = ?').get(quick.id).deadline;
    setClock(clock + 7 * 60_000 + 30_000);
    const r1 = await dapp.duels.tick();
    const remindP = msgsTo(7011).at(-1)?.params.text ?? '';
    setClock(clock + 3 * 60_000);
    const r2 = await dapp.duels.tick();
    const qd = (await call('GET', `/api/duels/${quick.id}`, null, Q.token)).data.duel;
    check('10 минут на ход: срок следующего хода — 10 минут, напоминание за 3 минуты, потом пропуск и очередь сопернику на те же 10 минут',
      /на ход 10 минут/.test(qMsg) && dl === clock - 3 * 60_000 - 7 * 60_000 - 30_000 + 600_000
        && r1.reminded >= 1 && /Осталось 3 минуты на ход против Шустрый/.test(remindP) && r2.skipped >= 1
        && qd.turn === 4 && qd.myTurn === true && qd.turns.at(-1).kind === 'skip' && qd.deadline === clock + 600_000,
      `${qMsg.split('\n')[0]} ${JSON.stringify(r1)} ${remindP.split('\n')[0]} ${JSON.stringify(r2)} ${qd.turn}`);
    await call('POST', `/api/duels/${quick.id}/resign`, null, P.token);
    // Короткий срок, а вызванный так и не начал: вызов отменяется — без рейтинга и без поражения
    const rZ0 = ddb.prepare('select rating, wins, losses from player where id = ?').get(Z.player.id);
    const toZ0 = msgsTo(7014).length;
    const nap = (await call('POST', '/api/duels', { opponent: Z.player.publicId, theyFirst: true, turnMs: 3600_000 }, P.token)).data.duel;
    await new Promise((res) => setTimeout(res, 100));              // «зовёт на дуэль» уходит без ожидания
    const invite = msgsTo(7014).slice(toZ0).map((m) => m.params.text).join(' | ');
    setClock(clock + 3600_000 + 1000);
    const r3 = await dapp.duels.tick();
    const nd = (await call('GET', `/api/duels/${nap.id}`, null, P.token)).data.duel;
    const rZ1 = ddb.prepare('select rating, wins, losses from player where id = ?').get(Z.player.id);
    const toP = msgsTo(7011).at(-1)?.params ?? {};
    check('1 час на ход, вызванный не начал: дуэль отменена (noshow), рейтинг и счёт не тронуты, обоим сообщение',
      /на ход 1 час/.test(invite) && /вызов отменится/.test(invite) && r3.cancelled === 1
        && nd.status === 'cancelled' && nd.reason === 'noshow' && nd.delta === null
        && JSON.stringify(rZ0) === JSON.stringify(rZ1) && /Засоня не успел сделать первый ход/.test(toP.text ?? '')
        && toP.reply_markup?.inline_keyboard?.[0]?.[0]?.web_app?.url.endsWith('?duels=1')
        && /отменена/.test(msgsTo(7014).at(-1)?.params.text ?? ''),
      `${invite.split('\n')[1]} ${JSON.stringify(r3)} ${nd.status}/${nd.reason} ${toP.text}`);
    // На сутки — как было: не начавший получает обычный пропуск, а не отмену
    const day = (await call('POST', '/api/duels', { opponent: Z.player.publicId, theyFirst: true }, P.token)).data.duel;
    setClock(clock + 86_400_000 + 1000);
    const r4 = await dapp.duels.tick();
    const dayRow = ddb.prepare('select status, turn, skips1 from duel where id = ?').get(day.id);
    check('на сутки не начавший — обычный пропуск хода, не отмена',
      r4.cancelled === 0 && dayRow.status === 'active' && dayRow.turn === 2 && dayRow.skips1 === 1, `${JSON.stringify(r4)} ${JSON.stringify(dayRow)}`);
    await call('POST', `/api/duels/${day.id}/resign`, null, P.token);
  }

  // Не больше пяти идущих дуэлей у игрока
  const made = [];
  for (let i = 0; i < 6; i++) made.push((await call('POST', '/api/duels', { link: true }, A.token)).status);
  const list = (await call('GET', '/api/duels', null, A.token)).data;
  check('идущих дуэлей не больше 5: шестая — отказ', made.filter((s) => s === 200).length === 4 && made.at(-1) === 409
    && list.items.filter((x) => ['open', 'active'].includes(x.status)).length === 5, made.join(','));
  setClock(realNow);
  dsrv.close();
  ddb.close();
}
