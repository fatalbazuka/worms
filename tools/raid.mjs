#!/usr/bin/env node
/**
 * «Пати на босса» без человека: боты против каждого босса — не висит ли бой, за
 * сколько кругов кончается, поднимают ли друг друга. Время виртуальное: бой —
 * секунд десять.
 *
 *   node tools/raid.mjs                          — все боссы, вдвоём, по 2 боя
 *   node tools/raid.mjs --boss crab --seats 2,3,4 --runs 6 [--from 8] [--trace] [--port N]
 *
 * --from — с какого боя начать: другие карты и раздачи, чтобы не мерить на тех же;
 * --trace — здоровье босса и бойцов по ходам (K3 — сбит, ждать три круга; x — выбыл).
 * Гонять после правок core/raid.js, entities/raid*.js, weapons/raidShots.js, ai/raid.js.
 */
import { chromium } from 'playwright';
import { RAID_BOSSES } from '../src/core/raid.js';
import { startServer, openSimPage, opt, withTimeout } from './sim/harness.mjs';
const { base, stop } = await startServer(Number(opt('port', 5391)), 'raid');
const browser = await chromium.launch();
const errors = [];
const bosses = opt('boss', Object.keys(RAID_BOSSES).join(',')).split(',');
const seatsL = opt('seats', '2').split(',').map(Number);
const runs = Number(opt('runs', 2)), from = Number(opt('from', 0));
const trace = process.argv.includes('--trace');
const list = [];
for (const b of bosses) for (const s of seatsL) for (let r = from; r < from + runs; r++) list.push({ b, s, r });
const worker = async () => {
  let pg = await openSimPage(browser, base, { errors });
  for (let j; (j = list.shift());) {
    const t0 = Date.now();
    let st = 'ok', res = null;
    try {
      const info = await pg.page.evaluate((c) => window.__sim.start(c), { kind: 'raid', id: j.b, seats: j.s, seed: 1000 + j.r * 77, rand: j.r + 1, level0: 'fighter' });
      if (!info.ok) throw new Error(info.error);
      await pg.page.evaluate(() => {
        const s = window.__WORMS__.scene.getScene('Game');
        const L = window.__raidLog = { ko: 0, rev: 0, rounds: [] };
        const w = (n, f) => { const o = s[n].bind(s); s[n] = (...a) => { const r = o(...a); f(a, r); return r; }; };
        w('_raidCatch', () => L.ko++); w('_raidRevive', (a, r) => L.rev++);
        const b = s.beginTurnRandom.bind(s);
        s.beginTurnRandom = (n) => { const m = s.monsters.find((x) => x.def.boss); L.rounds.push([n, m?.hp, s.worms.map((x) => x.alive ? (x.ko ? 'K' + x.ko : x.health) : 'x').join('/')]); return b(n); };
      });
      for (;;) {
        const r = await withTimeout(pg.page.evaluate(() => window.__sim.run(3000, { fps: 60, maxTurns: 160 })), 240000);
        if (r.done) break;
        if (r.stuck || r.limit || r.lost) { st = r.stuck ? 'stuck' : r.limit ? 'limit' : 'lost'; break; }
      }
      res = await pg.page.evaluate(() => { const r = window.__sim.result(); const s = window.__WORMS__.scene.getScene('Game'); const m = s.monsters.find((x) => x.def.boss); return { ...r, log: window.__raidLog, hp: m?.hp ?? 0, max: m?.maxHp, raid: { ...s.raid } }; });
      await pg.page.evaluate(() => window.__sim.toMenu());
    } catch (e) { st = 'crash ' + e.message.slice(0, 200); await pg.ctx.close().catch(() => {}); pg = await openSimPage(browser, base, { errors }); }
    if (!res?.log) { console.log(`${j.b}×${j.s}#${j.r}: ${st}`); continue; }
    console.log(`${j.b}×${j.s}#${j.r}: ${st} поб ${res?.winner} ходов ${res?.turns} кругов ${res?.turns ? Math.ceil(res.turns / j.s) : '-'} · босс ${res?.hp}/${res?.max} · сбит ${res?.log.ko} поднят ${res?.log.rev} · аном ${JSON.stringify((res?.anomalies ?? []).slice(0, 2)).slice(0, 300)} · ${Math.round((Date.now() - t0) / 1000)} с`);
    if (trace && res) { console.log('  ', res.log.rounds.map((r) => r.join(' ')).join(' | ')); console.log('  ', JSON.stringify(res.weapons).slice(0, 600), JSON.stringify(res.deaths)); }
  }
  await pg.ctx.close();
};
await Promise.all([worker(), worker(), worker()]);
console.log('ошибок страницы', errors.length, [...new Set(errors)].slice(0, 8).join('\n'));
await browser.close(); stop(); process.exit(0);
