/**
 * Набор api, часть «simbots» (tests/api.mjs грузит части по очереди в одном процессе,
 * на одном сервере и одной базе — порядок важен: части опираются на состояние от прежних).
 * Игроки-боты: заводятся, играют между собой, вызывают человека.
 */
import { createServer } from 'node:http';
import { openDb } from '../../server/db.mjs';
import { createApp } from '../../server/index.mjs';
import { signInitData } from '../../server/lib/telegram.js';
import { check, fakeTg, BOT, ADMIN, clock, setClock, mediaDir, callAt, calls } from './env.mjs';

// --- игроки-боты: заводятся, играют между собой, вызывают человека, их ход разыгрывает соперник ---
{
  const sdb = openDb(':memory:');
  const sapp = createApp({
    db: sdb, botToken: BOT, mediaDir, adminIds: [ADMIN], publicUrl: 'https://example.test/worms',
    telegramApiBase: `http://127.0.0.1:${fakeTg.address().port}`, now: () => clock, simRandom: () => 0,
    log: { warn() {}, log() {}, info() {}, error: console.error },
  });
  const ssrv = createServer(sapp);
  await new Promise((res) => ssrv.listen(0, '127.0.0.1', res));
  const at = `http://127.0.0.1:${ssrv.address().port}`;
  const call = (method, path, body, token, headers = {}) => callAt(method, path, body, token, headers, at);
  const shook = (update) => callAt('POST', '/api/bot/webhook', update, null, { 'x-telegram-bot-api-secret-token': sapp.webhookSecret }, at);
  const realNow = clock;
  setClock(Date.UTC(2026, 10, 21, 9, 0));              // 12:00 МСК — боты играют
  const H = (await call('POST', '/api/telegram', { initData: await signInitData({
    query_id: 'q', user: { id: 9101, first_name: 'Живой' }, auth_date: String(Math.floor(clock / 1000)) }, BOT) })).data;
  sdb.prepare('update player set app_at = ? where id = ?').run(clock, H.player.id);
  const made = sapp.simbots.ensure();
  const again = sapp.simbots.ensure();
  const bots = sdb.prepare('select * from player where sim is not null').all();
  const levels = ['weak', 'mid', 'strong', 'pro'].map((l) => bots.filter((b) => b.sim === l).length);
  const topBefore = (await call('GET', '/api/top', null, H.token)).data;
  const topList = topBefore.top ?? topBefore.items ?? topBefore.players ?? [];
  check('боты: 14 аккаунтов — по 4 трёх уровней и двое сильнейших, без Telegram, в топе как игроки, второй раз не заводятся',
    made === 14 && again === 0 && levels.join() === '4,4,4,2' && bots.every((b) => b.tg_id === null && b.wins + b.losses > 0)
      && topList.filter((p) => bots.some((b) => b.pub_id === p.id)).length >= 10, `${made} ${again} ${levels} ${topList.length}`);
  const msgsBefore = calls('sendMessage').filter((m) => m.params.chat_id === 9101).length;
  const sum = () => sdb.prepare('select sum(wins + losses) as n from player where sim is not null').get().n;
  const games0 = sum();
  const out = sapp.simbots.tick();
  await new Promise((r) => setTimeout(r, 300));       // вызов уходит в Telegram без ожидания
  const duel = sdb.prepare("select * from duel where status = 'active'").get();
  // Только вызов: «тебя обогнали» от партий ботов сюда не считаем
  const toH = calls('sendMessage').filter((m) => m.params.chat_id === 9101).slice(msgsBefore).filter((m) => /зовёт тебя на дуэль/.test(m.params.text));
  check('боты: за такт — партии между собой (рейтинг и счёт побед) и один вызов человеку',
    out.bots >= 4 && out.humans === 1 && sum() > games0 && duel?.p1 === H.player.id
      && toH.length === 1 && /зовёт тебя на дуэль/.test(toH[0].params.text), `${JSON.stringify(out)} ${toH.length}`);
  // Лимит: 10–30 партий в день на бота (по уровню) — много тактов подряд больше не дают
  for (let i = 0; i < 20; i++) sapp.simbots.tick();
  const perBot = sdb.prepare('select sim, sim_games as n from player where sim is not null').all();
  check('боты: партий в день не больше лимита уровня', perBot.every((b) => b.n >= 1 && b.n <= { weak: 13, mid: 17, strong: 23, pro: 30 }[b.sim]),
    perBot.map((b) => `${b.sim} ${b.n}`).join());
  // Человек ходит первым, потом очередь бота: он «думает», потом ход у человека
  const turn = (n) => ({ turn: n, cmds: [{ k: 'shot', at: 900, cmd: { type: 'shot', turn: n, worm: 0, vx: 300, vy: -200 } }],
    state: { turn: n + 1, team: n % 2, worms: [{ x: 1, y: 2, hp: 100, alive: true }] }, hash: `h${n}` });
  const t1 = await call('POST', `/api/duels/${duel.id}/turn`, turn(1), H.token);
  const early = (await call('GET', `/api/duels/${duel.id}`, null, H.token)).data.duel;
  const earlyBot = await call('POST', `/api/duels/${duel.id}/relay`, turn(2), H.token);
  setClock(clock + 3 * 3600_000);
  const before2 = calls('sendMessage').filter((m) => m.params.chat_id === 9101).length;
  await sapp.duels.tick();
  await sapp.duels.tick();
  const pinged = calls('sendMessage').filter((m) => m.params.chat_id === 9101).slice(before2);
  const ready = (await call('GET', `/api/duels/${duel.id}`, null, H.token)).data.duel;
  const bt = await call('POST', `/api/duels/${duel.id}/relay`, turn(2), H.token);
  const row = sdb.prepare('select player_id from duel_turn where duel_id = ? and n = 2').get(duel.id);
  check('дуэль с ботом: ход бота наступает не сразу; потом человеку «твой ход» один раз, и его игра разыгрывает ход бота',
    t1.status === 200 && early.myTurn === false && !early.relay && earlyBot.status === 409
      && pinged.length === 1 && /Твой ход против/.test(pinged[0].params.text)
      && ready.myTurn === true && ready.relay?.team === 1 && [1, 2, 3, 4, 5].includes(ready.relay.k)
      && !/bot|level|weak|mid|strong|pro|sim/i.test(Object.keys(ready).join() + JSON.stringify(ready.relay))
      && bt.status === 200 && bt.data.duel.turn === 3 && bt.data.duel.myTurn === true && row?.player_id === duel.p2,
    `${t1.status} ${early.myTurn} ${earlyBot.status} ${pinged.length} ${JSON.stringify(ready.relay)} ${bt.status}`);
  {
    // Человек не открыл дуэль на ходу бота: одно сообщение, ход тот же, пропуск — человеку;
    // третий подряд — поражение
    const m = (await call('POST', '/api/duels', { random: true, turnMs: 86_400_000 }, H.token)).data.duel;
    await call('POST', `/api/duels/${m.id}/turn`, turn(1), H.token);
    const row = () => sdb.prepare('select status, turn, deadline, skips1, reason, winner, p2 from duel where id = ?').get(m.id);
    const texts = () => calls('sendMessage').filter((x) => x.params.chat_id === 9101).map((x) => x.params.text);
    setClock(sdb.prepare('select bot_due from duel where id = ?').get(m.id).bot_due + 1000);
    await sapp.duels.tick();
    const seen = [];
    for (let i = 0; i < 3; i++) {
      setClock(row().deadline + 1000);
      const from = texts().length;
      await sapp.duels.tick();
      await sapp.duels.tick();
      seen.push({ ...row(), said: texts().slice(from).filter((x) => /ответил|Дуэль против|Твой ход против/.test(x)) });
    }
    const foeName = m.opponent.name;
    check('ход бота просрочен: пропуск человеку, ход тот же, одно сообщение; третий подряд — поражение',
      seen[0].turn === 2 && seen[0].skips1 === 1
        && seen[1].turn === 2 && seen[1].skips1 === 2 && seen[1].status === 'active'
        && seen[2].status === 'finished' && seen[2].reason === 'timeout' && seen[2].winner === seen[2].p2
        && seen.slice(0, 2).every((s, i) => s.said.filter((x) => x.includes(foeName)).length === 1 && s.said.some((x) => x.includes(`пропуск ${i + 1} из 3`)))
        && !sdb.prepare("select 1 from duel_turn where duel_id = ? and kind = 'skip'").get(m.id),
      JSON.stringify(seen));
  }
  // «⚔️ ДУЭЛЬ»: соперник по силе одним тапом — живых нет, значит бот; ходит нажавший
  const rnd = await call('POST', '/api/duels', { random: true, turnMs: 600_000 }, H.token);
  check('«⚔️ ДУЭЛЬ»: соперник по силе одним тапом (бот, если живых нет), ходит нажавший',
    rnd.status === 200 && rnd.data.duel.myTurn === true && bots.some((b) => b.pub_id === rnd.data.duel.opponent?.id),
    `${rnd.status} ${JSON.stringify(rnd.data?.duel?.opponent)}`);
  // Бот «думает» по сроку: на 10 минут — минуты, не 10–20 минут, как на сутки
  await call('POST', `/api/duels/${rnd.data.duel.id}/turn`, turn(1), H.token);
  const quickBot = sdb.prepare('select bot_due, deadline, turn_ms from duel where id = ?').get(rnd.data.duel.id);
  check('дуэль с ботом на 10 минут: бот отвечает за 1–3 минуты, его срок — те же 10 минут',
    quickBot.turn_ms === 600_000 && quickBot.bot_due >= clock + 60_000 && quickBot.bot_due <= clock + 3 * 60_000
      && quickBot.deadline === quickBot.bot_due + 600_000, JSON.stringify({ ...quickBot, clock }));
  // Слоты: с ботами у человека не больше MAX_BOT_DUELS (5) дуэлей, и они не мешают вызвать друга
  const F = (await call('POST', '/api/telegram', { initData: await signInitData({
    query_id: 'q', user: { id: 9102, first_name: 'Друг' }, auth_date: String(Math.floor(clock / 1000)) }, BOT) })).data;
  const busyWith = (b) => sdb.prepare(`select 1 from duel where status in ('open', 'active') and (p1 = ? or p2 = ?)`).get(b.id, b.id);
  const humanBots = () => sdb.prepare(`select count(*) as n from duel d join player o on o.id = case when d.p1 = ? then d.p2 else d.p1 end
                                       where (d.p1 = ? or d.p2 = ?) and d.status in ('open', 'active') and o.sim is not null`).get(H.player.id, H.player.id, H.player.id).n;
  const toFriend = await call('POST', '/api/duels', { opponent: F.player.id }, H.token);
  // Вызывать свободных ботов, пока не откажут: отказ — ровно на шестой
  let toBot = null;
  for (const b of bots) {
    if (busyWith(b)) continue;
    toBot = await call('POST', '/api/duels', { opponent: b.pub_id }, H.token);
    if (toBot.status !== 200) break;
  }
  const filled = humanBots();
  const rnd3 = await call('POST', '/api/duels', { random: true }, H.token);
  check('слоты: дуэлей с ботами до пяти, шестой нет (бот «занят»), а друга вызвать можно',
    filled === 5 && rnd3.status === 404 && toBot?.status === 409 && /уже 5 дуэлей/.test(toBot.data.error) && toFriend.status === 200,
    `${filled} ${rnd3.status} ${toBot?.status} ${toBot?.data?.error} ${toFriend.status}`);
  // Потолок: задранный рейтинг бота опускается до потолка уровня
  const strong = bots.find((b) => b.sim === 'strong');
  sdb.prepare('update player set rating = 1900 where id = ?').run(strong.id);
  {
    // Лидер-человек ушёл далеко вперёд: сильные боты догоняют его, потолок отступает вместе с ним,
    // а слабые за ним не лезут. Считаем только партии сильных между собой — десять дней по 40
    const today = clock, all = () => sdb.prepare('select * from player where sim is not null order by rating desc').all();
    const kept = all(), hero = sdb.prepare('select rating, wins from player where id = ?').get(H.player.id);
    sdb.prepare('update player set rating = 1700, wins = 5 where id = ?').run(H.player.id);
    sapp.simbots.clampRatings();
    sdb.prepare("update player set rating = 1250 where sim = 'strong'").run();
    for (let day = 0; day < 10; day++) {
      setClock(clock + 86_400_000);
      for (let i = 0; i < 40; i++) {
        const s = all().filter((b) => b.sim === 'strong');
        sapp.simbots.playBots(s[i % 4], s[(i + 1 + (i >> 2) % 3) % 4]);
      }
    }
    const strongs = all().filter((b) => b.sim === 'strong').map((b) => b.rating);
    const far = Math.max(...all().filter((b) => ['weak', 'mid'].includes(b.sim)).map((b) => sapp.simbots.goalOf(b, '2026-12-01', 1700)));
    check('боты: сильные догоняют лидера-человека и не убегают от него, остальные держатся ниже',
      strongs[0] >= 1620 && strongs[0] <= 1760 && far < 1350, `${strongs} · ${far}`);
    // Биба и Боба: цель — выше лидера, и каждый зовёт его раз в день, хотя дуэль у него уже идёт
    const pros = all().filter((b) => b.sim === 'pro');
    const above = pros.every((b) => { const g = sapp.simbots.goalOf(b, '2026-12-01', 1700); return g >= 1760 && g <= 1900; });
    setClock(clock + 86_400_000);
    sdb.prepare('update player set wins = 20, seen_at = ? where id = ?').run(clock, H.player.id);
    sdb.prepare("update duel set status = 'cancelled' where status = 'active' and p2 != ? and p1 != ?").run(F.player.id, F.player.id);
    const hunted = () => sdb.prepare(`select p2 from duel where p1 = ? and created_at >= ? and status = 'active'`).all(H.player.id, clock).map((d) => d.p2)
      .filter((id) => pros.some((b) => b.id === id)).sort().join();
    for (let i = 0; i < 3; i++) sapp.simbots.tick();
    check('Биба и Боба: метят выше лидера и зовут его каждый по разу в день',
      above && hunted() === pros.map((b) => b.id).sort().join(), `${above} · ${hunted()}`);
    setClock(today);
    sdb.prepare('update player set rating = ?, wins = ? where id = ?').run(hero.rating, hero.wins, H.player.id);
    for (const b of kept) sdb.prepare('update player set rating = ? where id = ?').run(b.rating, b.id);
  }
  // Выключатель у админа: hide — боты не играют и не видны в топе
  await shook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/simbots hide' } });
  const rep = calls('sendMessage').at(-1)?.params.text ?? '';
  const g1 = sum();
  sapp.simbots.tick();
  const topAfter = (await call('GET', '/api/top', null, H.token)).data;
  const listAfter = topAfter.top ?? topAfter.items ?? topAfter.players ?? [];
  check('/simbots hide: сводка админу, боты не играют и не видны в топе',
    /Боты: hide/.test(rep) && sum() === g1 && !listAfter.some((p) => bots.some((b) => b.id === p.id)), rep.slice(0, 80));
  const caps = sdb.prepare('select sim, max(rating) as r from player where sim is not null group by sim').all();
  check('боты: рейтинг не выше потолка уровня (и при выключенных ботах)',
    caps.every((c) => c.r <= { weak: 1150, mid: 1350, strong: 1600, pro: 1700 }[c.sim]), JSON.stringify(caps));
  setClock(realNow);
  ssrv.close();
  sdb.close();
}
