/**
 * Набор api, часть «daily» (tests/api.mjs грузит части по очереди в одном процессе,
 * на одном сервере и одной базе — порядок важен: части опираются на состояние от прежних).
 * «Башня дня» и «Задачи дня».
 */
import { createServer } from 'node:http';
import { openDb } from '../../server/db.mjs';
import { createApp } from '../../server/index.mjs';
import { check, fakeTg, BOT, clock, mediaDir, call, callAt, signed, login } from './env.mjs';

// --- «Башня дня»: лучшая попытка, места, вчерашняя не засчитывается ---
{
  const { dailySeed } = await import('../../server/dailytower.mjs');
  const { dailySeed: clientSeed } = await import('../../src/core/match.js');
  const a = await login(61, 'Аля');
  const b = await login(62, 'Боря');
  const c = await login(63, 'Вова');
  let board = (await call('GET', '/api/daily-tower', null, a.token)).data;
  const day = board.day;
  check('башня дня: день и зерно, у игры зерно то же', /^\d{4}-\d{2}-\d{2}$/.test(day)
    && board.seed === dailySeed(day) && clientSeed(day) === board.seed && board.me === null, `${day} ${board.seed}`);
  await call('POST', '/api/daily-tower', { day, won: true, turns: 6, hp: 120 }, a.token);
  await call('POST', '/api/daily-tower', { day, won: true, turns: 4, hp: 30 }, b.token);
  await call('POST', '/api/daily-tower', { day, won: false, turns: 9, hp: 0 }, c.token);
  const worse = (await call('POST', '/api/daily-tower', { day, won: true, turns: 8, hp: 200 }, a.token)).data;
  const better = (await call('POST', '/api/daily-tower', { day, won: true, turns: 4, hp: 90 }, a.token)).data;
  check('башня дня: хуже прежней попытка не засчитана, лучше — засчитана',
    worse.accepted === false && better.accepted === true && better.me.turns === 4 && better.me.tries === 3,
    JSON.stringify(better.me));
  board = (await call('GET', '/api/daily-tower', null, c.token)).data;
  check('башня дня: места — победы, меньше ходов, больше здоровья',
    board.top.map((r) => r.name).join(',') === 'Аля,Боря,Вова' && board.me.place === 3 && board.players === 3,
    board.top.map((r) => `${r.name}:${r.turns}/${r.hp}`).join(' '));
  const stale = (await call('POST', '/api/daily-tower', { day: '2001-01-01', won: true, turns: 1, hp: 300 }, c.token)).data;
  check('башня дня: попытка не того дня не засчитывается', stale.accepted === false && stale.me.place === 3);
}

// --- «Задачи дня»: задачи дня у сервера и у игры одни, попытки, таблица ---
{
  // Свой сервер: дюжина POST сверх прежних упёрлась бы в общий лимит записи
  // (120 в минуту с адреса) и уронила бы чужие проверки
  const pdb = openDb(':memory:');
  const papp = createApp({
    db: pdb, botToken: BOT, mediaDir, publicUrl: 'https://example.test/worms',
    telegramApiBase: `http://127.0.0.1:${fakeTg.address().port}`, now: () => clock,
    log: { warn() {}, log() {}, error: console.error },
  });
  const psrv = createServer(papp);
  await new Promise((res) => psrv.listen(0, '127.0.0.1', res));
  const at = `http://127.0.0.1:${psrv.address().port}`;
  const call = (method, path, body, token, headers = {}) => callAt(method, path, body, token, headers, at);
  const login = async (id, first_name) => {
    const r = await call('POST', '/api/telegram', { initData: await signed({ id, first_name }) });
    return { token: r.data?.token, player: r.data?.player };
  };
  const SP = await import('../../server/lib/puzzles.js');
  const { puzzleIdsOfDay } = SP;
  const CP = await import('../../src/core/puzzles.js');
  const { puzzlesOfDay, PUZZLE_POOLS, goalKey } = CP;
  const { PUZZLE_IDS, PUZZLE_GOALS } = await import('../../server/lib/puzzleIds.js');
  // Набор сервера — тот же, что у игры (tools/puzzles.mjs пишет оба файла),
  // ключи целей — те же, правило выбора — тем же текстом
  const same = ['easy', 'medium', 'hard'].every((d) => PUZZLE_IDS[d].join() === PUZZLE_POOLS[d].map((p) => p.id).join()
    && PUZZLE_GOALS[d].join() === PUZZLE_POOLS[d].map(goalKey).join())
    && SP.puzzleSlotsOfDay.toString() === CP.puzzleSlotsOfDay.toString() && SP.dayNumber.toString() === CP.dayNumber.toString();
  let diff = null;
  for (let i = -30; i < 400 && !diff; i++) {
    const d = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10);
    const client = puzzlesOfDay(d).map((p) => p?.id ?? null).join();
    if (client !== puzzleIdsOfDay(d).join()) diff = `${d}: ${client} ≠ ${puzzleIdsOfDay(d).join()}`;
  }
  check('задачи дня: набор и выбор задачи на день у сервера и игры совпадают (430 дней)',
    same && !diff && PUZZLE_POOLS.easy.length > 0 && PUZZLE_POOLS.hard.length > 0,
    diff ?? (same ? `задач: ${Object.values(PUZZLE_POOLS).map((l) => l.length).join('/')}` : 'набор у сервера другой'));
  const a = await login(64, 'Зоя');
  const b = await login(65, 'Яша');
  let board = (await call('GET', '/api/puzzles', null, a.token)).data;
  const { day, ids } = board;
  const anon = await call('GET', '/api/puzzles');
  check('задачи дня: GET — день и id задач, как у игры; без входа таблица видна, me нет',
    ids.join() === puzzlesOfDay(day).map((p) => p.id).join() && board.me?.rows.length === 0
      && anon.status === 200 && anon.data.me === null, JSON.stringify(ids));
  const post = (who, body) => call('POST', '/api/puzzles', { day, ...body }, who.token);
  const noLogin = await call('POST', '/api/puzzles', { day, n: 0, id: ids[0], tries: 1, solved: true });
  const wrongId = (await post(a, { n: 0, id: 'zz-e99', tries: 1, solved: true })).data;
  const stale = (await post(a, { day: '2001-01-01', n: 0, id: ids[0], tries: 1, solved: true })).data;
  const many = (await post(a, { n: 0, id: ids[0], tries: 4, solved: true })).data;
  check('задачи дня: без входа 401; чужой id, не тот день, больше трёх попыток — не засчитано',
    noLogin.status === 401 && !wrongId.accepted && !stale.accepted && !many.accepted && wrongId.me.rows.length === 0);
  await post(a, { n: 0, id: ids[0], tries: 1, solved: false });
  const solved = (await post(a, { n: 0, id: ids[0], tries: 2, solved: true })).data;
  const again = (await post(a, { n: 0, id: ids[0], tries: 3, solved: false })).data;
  await post(a, { n: 1, id: ids[1], tries: 1, solved: true });
  await post(b, { n: 0, id: ids[0], tries: 1, solved: true });
  await post(b, { n: 1, id: ids[1], tries: 1, solved: true });
  const back = (await post(b, { n: 2, id: ids[2], tries: 2, solved: false })).data;
  const fewer = (await post(b, { n: 2, id: ids[2], tries: 1, solved: true })).data;
  check('задачи дня: решённая не переписывается, попыток не становится меньше',
    solved.accepted && !again.accepted && again.me.rows[0].solved && again.me.rows[0].tries === 2
      && back.accepted && fewer.me.rows.find((r) => r.n === 2).tries === 2, JSON.stringify(fewer.me.rows));
  board = (await call('GET', '/api/puzzles', null, a.token)).data;
  check('задачи дня: места — больше решённых, потом меньше попыток',
    board.top.map((r) => `${r.name}:${r.solved}/${r.tries}`).join(' ') === 'Яша:3/4 Зоя:2/3'
      && board.me.place === 2 && board.players === 2, board.top.map((r) => `${r.name}:${r.solved}/${r.tries}`).join(' '));
  psrv.close();
  pdb.close();
}
