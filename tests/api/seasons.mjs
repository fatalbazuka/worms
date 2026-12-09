/**
 * Набор api, часть «seasons» (tests/api.mjs грузит части по очереди в одном процессе,
 * на одном сервере и одной базе — порядок важен: части опираются на состояние от прежних).
 * Сезоны рейтинга, лиги, лента и «тебя обогнали».
 */
import { createServer } from 'node:http';
import { openDb } from '../../server/db.mjs';
import { createApp } from '../../server/index.mjs';
import { signInitData } from '../../server/lib/telegram.js';
import { check, fakeTg, BOT, ADMIN, clock, setClock, mediaDir, callAt, calls } from './env.mjs';

// --- сезоны рейтинга: зачёт, места, награды подарком, титул, сброс, итог в игре ---
{
  const zdb = openDb(':memory:');
  const zapp = createApp({
    db: zdb, botToken: BOT, mediaDir, adminIds: [ADMIN], publicUrl: 'https://example.test/worms',
    telegramApiBase: `http://127.0.0.1:${fakeTg.address().port}`, now: () => clock,
    log: { warn() {}, log() {}, info() {}, error: console.error },
  });
  const zsrv = createServer(zapp);
  await new Promise((res) => zsrv.listen(0, '127.0.0.1', res));
  const at = `http://127.0.0.1:${zsrv.address().port}`;
  const call = (method, path, body, token, headers = {}) => callAt(method, path, body, token, headers, at);
  const zhook = (update) => callAt('POST', '/api/bot/webhook', update, null, { 'x-telegram-bot-api-secret-token': zapp.webhookSecret }, at);
  const realNow = clock;
  setClock(Date.UTC(2026, 10, 25, 9, 0));              // среда
  const login = async (id, name) => (await call('POST', '/api/telegram', { initData: await signInitData({
    query_id: 'q', user: { id, first_name: name }, auth_date: String(Math.floor(clock / 1000)) }, BOT) })).data;
  const P = [await login(9301, 'Первый'), await login(9302, 'Второй'), await login(9303, 'Третий'), await login(9304, 'Новичок'),
    await login(9305, 'Пятый')];
  const s0 = (await call('GET', '/api/season', null, P[0].token)).data.season;
  // Рейтинг и партии сезона: четверо в зачёте, «Новичок» сыграл мало
  const set = zdb.prepare('update player set rating = ?, wins = ?, losses = ?, season_games = ? where id = ?');
  set.run(1420, 10, 2, 8, P[0].player.id);
  set.run(1260, 6, 4, 5, P[1].player.id);
  set.run(1050, 2, 3, 3, P[2].player.id);
  set.run(1300, 1, 1, 2, P[3].player.id);
  set.run(1150, 3, 1, 4, P[4].player.id);
  const mid = (await call('GET', '/api/season', null, P[1].token)).data.season;
  const { medalFor } = await import('../../server/seasons.mjs');
  check('сезон на 28 дней (endsAt); моё место, зачёт и медаль «если закроют сейчас»; медали по рейтингу',
    s0.n === 1 && s0.endsAt === s0.startsAt + 28 * 86400_000 && mid.me?.eligible === true && mid.me.rank === 2 && mid.me.medal === 'top3'
      && s0.places.length === 4 && s0.leagues.length === 7 && s0.medals.length === 6
      && medalFor(5, 1450) === 'diamond' && medalFor(5, 1300) === 'gold' && medalFor(5, 1100) === 'silver' && medalFor(5, 1000) === 'bronze',
    JSON.stringify({ n: s0.n, ends: s0.endsAt, me: mid.me }));
  // До срока сезон сам не кончается; админ может закрыть раньше
  setClock(clock + 10 * 86400_000);
  zapp.seasons.tick();
  const early = zdb.prepare('select count(*) as n from season_result').get().n;
  const before = calls('sendMessage').length;
  await zhook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/finish season' } });
  const reply = calls('sendMessage').at(-1)?.params.text ?? '';
  await new Promise((r) => setTimeout(r, 300));
  const res = zdb.prepare('select * from season_result order by rank').all();
  const gifts = zdb.prepare("select player_id, boxes, coins from bonus where reason = 'season' order by player_id").all();
  const p0 = zdb.prepare('select rating, titles, season_games from player where id = ?').get(P[0].player.id);
  const p3 = zdb.prepare('select rating from player where id = ?').get(P[3].player.id);
  const msgs = calls('sendMessage').slice(before).filter((m) => /Сезон 1 окончен/.test(m.params.text));
  check('сезон закрывает админ (/finish season): места, медали и награды тем, кто в зачёте; рейтинг всем 1000; бот пишет итог',
    early === 0 && /Сезон 1 закрыт/.test(reply) && res.length === 4 && res[0].player_id === P[0].player.id
      && res.map((r) => r.medal).join() === 'top1,top3,top3,bronze'
      && res[0].league === 'ruby' && res[0].boxes === 3 + 3 && res[0].coins === 200 + 500
      && /Чемпион сезона 1/.test(res[0].title) && gifts.length === 4
      && p0.rating === 1000 && p0.season_games === 0 && JSON.parse(p0.titles)[0].title.includes('Чемпион')
      && p3.rating === 1000 && msgs.length === 4 && msgs.every((m) => /Медаль сезона/.test(m.params.text)),
    JSON.stringify({ reply: reply.slice(0, 60), res: res.map((r) => [r.rank, r.medal, r.boxes, r.coins]), rating: [p0.rating, p3.rating], msgs: msgs.length }));
  const s1 = (await call('GET', '/api/season', null, P[0].token)).data.season;
  const shop = (await call('GET', '/api/shop', null, P[0].token)).data;
  const me = (await call('GET', '/api/me', null, P[0].token)).data.player;
  check('новый сезон идёт сразу; игра видит итог прошлого, медаль в профиле и награду подарком',
    s1.n === 2 && s1.endsAt === clock + 28 * 86400_000 && s1.last?.n === 1 && s1.last.rank === 1 && s1.last.medal === 'top1'
      && JSON.stringify(me.medals) === JSON.stringify([{ season: 1, medal: 'top1' }])
      && shop.owned?.boxes >= 6 && shop.owned.coins >= 700, JSON.stringify({ n: s1.n, last: s1.last, medals: me.medals }));
  await zhook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/season' } });
  check('/season у админа — сводка', /Сезон 2: идёт 0 д, до конца 28 д 0 ч/.test(calls('sendMessage').at(-1)?.params.text ?? ''),
    calls('sendMessage').at(-1)?.params.text);

  // За сутки до конца — одно сообщение тем, кому до лиги рукой подать; срок вышел — сезон закрывается сам, один раз
  const games = zdb.prepare('update player set rating = ?, season_games = ? where id = ?');
  games.run(1235, 4, P[0].player.id);                 // до Золота 15 — напишем
  games.run(1180, 4, P[1].player.id);                 // до Золота 70 — далеко
  games.run(1245, 4, P[2].player.id);                 // до Золота 5, но отписался
  await zhook({ message: { from: { id: 9303, first_name: 'Третий' }, chat: { id: 9303, type: 'private' }, text: '/mute' } });
  setClock(s1.endsAt - 23 * 3600_000);
  const w0 = calls('sendMessage').length;
  zapp.seasons.tick();
  zapp.seasons.tick();
  await new Promise((r) => setTimeout(r, 200));
  const warns = calls('sendMessage').slice(w0).filter((m) => /кончается через сутки/.test(m.params.text));
  check('за сутки до конца сезона — одно сообщение, только тем, кому до лиги близко и кто не отписался',
    warns.length === 1 && warns[0].params.chat_id === 9301 && /До лиги Золото тебе 15 очков/.test(warns[0].params.text),
    JSON.stringify(warns.map((m) => [m.params.chat_id, m.params.text])));
  setClock(s1.endsAt + 1000);
  const auto = zapp.seasons.tick();
  const again = zapp.seasons.tick();
  const s2 = (await call('GET', '/api/season', null, P[0].token)).data.season;
  check('срок вышел — сезон закрывается сам (тем же путём, что /finish season), один раз; следующий идёт сразу',
    auto?.season === 2 && again === null && s2.n === 3 && s2.last?.n === 2 && s2.endsAt === clock + 28 * 86400_000
      && zdb.prepare('select count(*) as n from season where finished_at is null').get().n === 1,
    JSON.stringify({ auto, again, n: s2.n, last: s2.last }));
  await new Promise((r) => setTimeout(r, 200));
  setClock(realNow);
  zsrv.close();
  zdb.close();
}

// --- миграция 37: идущий сезон без срока получает срок, но не короче недели от выкладки ---
{
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'worms-mig-'));
  const file = join(dir, 'old.db');
  const day = 86400_000, real = Date.now();
  // База как до шага 37: первые 36 шагов, срока у сезона нет (заглушка «через 10 лет»)
  const { MIGRATIONS } = await import('../../server/db.mjs');
  const { DatabaseSync } = await import('node:sqlite');
  let mdb = new DatabaseSync(file);
  for (const m of MIGRATIONS.slice(0, 36)) mdb.exec(m);
  mdb.exec('pragma user_version = 36');
  mdb.prepare('insert into season (starts_at, ends_at, finished_at) values (?, ?, ?)').run(real - 90 * day, real - 80 * day, real - 50 * day);
  mdb.prepare('insert into season (starts_at, ends_at) values (?, ?)').run(real - 40 * day, real + 3650 * day);
  mdb.close();
  mdb = openDb(file);
  const [old, cur] = mdb.prepare('select ends_at, finished_at from season order by id').all();
  mdb.close();
  rmSync(dir, { recursive: true, force: true });
  check('миграция 37: идущему 40 дней сезону — срок через 7 дней от выкладки, закрытые не тронуты',
    old.ends_at === real - 80 * day && Math.abs(cur.ends_at - (Date.now() + 7 * day)) < 60_000, JSON.stringify({ old, cur, real }));
}

// --- призы сезона за место — по месту среди людей; таблица, медаль и титул — по общему ---
{
  const { createSeasons } = await import('../../server/seasons.mjs');
  const sdb = openDb(':memory:');
  const seasons = createSeasons({ db: sdb, now: () => clock, log: { info() {} } });
  seasons.current();                                   // первый сезон обнуляет партии — заводим до игроков
  const add = sdb.prepare(`insert into player (id, name, rating, season_games, created_at, seen_at, sim, tg_id)
                           values (?, ?, ?, 5, ?, ?, ?, ?)`);
  add.run('ub1', 'Бот1', 1500, 1, 1, 'x', null);
  add.run('ub2', 'Бот2', 1480, 2, 2, 'x', null);
  add.run('tg1', 'Человек', 1300, 3, 3, null, 1);
  add.run('ub3', 'Бот3', 1290, 4, 4, 'x', null);
  add.run('tg2', 'Второй', 1000, 5, 5, null, 2);
  seasons.finish();
  const res = Object.fromEntries(sdb.prepare('select player_id, rank, boxes, coins, title, medal from season_result').all().map((r) => [r.player_id, r]));
  // Человек: 3-й в таблице (медаль и титул 3-го), а монеты и коробки — за 1-е среди людей: лига Золото 150+2 и место 500+3
  check('сезон: призы за место — среди людей, место, медаль и титул — общие; боты без наград',
    res.tg1.rank === 3 && res.tg1.medal === 'top3' && /Призёр сезона/.test(res.tg1.title)
      && res.tg1.coins === 150 + 500 && res.tg1.boxes === 2 + 3
      && res.tg2.rank === 5 && res.tg2.coins === 100 + 300 && res.tg2.boxes === 0 + 2 && /Топ-10/.test(res.tg2.title)
      && res.ub1.coins === 0 && res.ub1.boxes === 0 && /Чемпион/.test(res.ub1.title),
    JSON.stringify(res));
  sdb.close();
}

// --- лиги, лента и «тебя обогнали» (server/social.mjs) ---
{
  const xdb = openDb(':memory:');
  const xapp = createApp({
    db: xdb, botToken: BOT, mediaDir, adminIds: [ADMIN], publicUrl: 'https://example.test/worms',
    telegramApiBase: `http://127.0.0.1:${fakeTg.address().port}`, now: () => clock, simRandom: () => 0,
    log: { warn() {}, log() {}, info() {}, error: console.error },
  });
  const xsrv = createServer(xapp);
  await new Promise((res) => xsrv.listen(0, '127.0.0.1', res));
  const at = `http://127.0.0.1:${xsrv.address().port}`;
  const call = (method, path, body, token, headers = {}) => callAt(method, path, body, token, headers, at);
  const realNow = clock;
  setClock(Date.UTC(2026, 10, 26, 10, 0));             // 13:00 МСК
  const login = async (id, name) => (await call('POST', '/api/telegram', { initData: await signInitData({
    query_id: 'q', user: { id, first_name: name }, auth_date: String(Math.floor(clock / 1000)) }, BOT) })).data;
  const U = await login(9501, 'Растущий'), V = await login(9502, 'Обогнанный');
  // Пока играют боты, «Обогнанный» выше их: иначе первым его «обгонит» бот
  xdb.prepare('update player set rating = 1300 where id = ?').run(V.player.id);
  xapp.seasons.current();
  xapp.simbots.ensure();
  xapp.simbots.tick();
  const feed = (await call('GET', '/api/feed?limit=5')).data.items;
  // Текст — без склонения имён (старому клиенту); рядом структура — новый клиент строит строку на своём языке
  const wins = feed.filter((f) => f.kind === 'win');
  check('лента: партии ботов дают строки «победа над игроком» и структуру с именами',
    feed.length === 5 && feed.every((f) => /победа над игроком|новая лига|подряд/.test(f.text) && f.data?.who)
      && wins.length > 0 && wins.every((f) => f.text.startsWith(`⚔️ ${f.data.who}: победа над игроком ${f.data.foe}`) && Number.isInteger(f.data.delta)),
    JSON.stringify(feed.slice(0, 2)));
  const set = xdb.prepare('update player set rating = ?, wins = wins + 1 where id = ?');
  set.run(1090, U.player.id);
  set.run(1105, V.player.id);
  const before = calls('sendMessage').length;
  // Растущий выиграл: 1090 → 1120, Серебро впервые; обогнал «Обогнанного»
  set.run(1120, U.player.id);
  xapp.social.onRated({ winnerId: U.player.id, loserId: null, before: 1090, after: 1120, delta: 30 });
  await new Promise((r) => setTimeout(r, 300));
  const promos = (await call('GET', '/api/season', null, U.token)).data.season.promos;
  const gift = xdb.prepare("select boxes, coins from bonus where player_id = ? and reason = 'league'").all(U.player.id);
  const toV = calls('sendMessage').slice(before).filter((m) => m.params.chat_id === 9502);
  // Опустился и снова поднялся в Серебро — второго подарка нет; второго «обогнал» за день — тоже
  xapp.social.onRated({ winnerId: U.player.id, loserId: null, before: 1095, after: 1120, delta: 25 });
  await new Promise((r) => setTimeout(r, 200));
  const gift2 = xdb.prepare("select count(*) as n from bonus where player_id = ? and reason = 'league'").get(U.player.id).n;
  const toV2 = calls('sendMessage').slice(before).filter((m) => m.params.chat_id === 9502);
  const feed2 = (await call('GET', '/api/feed?limit=3')).data.items;
  check('лига: Серебро впервые за сезон — подарок один раз, в игре праздник, в ленте строка',
    promos.length === 1 && promos[0].league === 'silver' && gift.length === 1 && gift[0].boxes === 1 && gift2 === 1
      && feed2.some((f) => /Растущий: новая лига — Серебро/.test(f.text) && f.data?.league === 'silver'), JSON.stringify({ promos, gift, gift2 }));
  check('«тебя обогнали»: обогнанному бот пишет с кнопкой вызова, не чаще раза в день',
    toV.length === 1 && /Растущий обогнал тебя/.test(toV[0].params.text)
      && JSON.stringify(toV[0].params.reply_markup).includes(`rival=${U.player.publicId}`)
      && !JSON.stringify(toV[0].params.reply_markup).includes(U.player.id) && toV2.length === 1,
    `${toV.length} ${toV2.length} ${toV[0]?.params.text}`);
  setClock(realNow);
  xsrv.close();
  xdb.close();
}
