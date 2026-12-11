#!/usr/bin/env node
/**
 * Проверка кампании «История» (src/campaign/story.js) настоящей игрой.
 *
 *   node tools/story.mjs --check                  # по 4 боя на миссию, 2 потока
 *   node tools/story.mjs --check --runs 10 --only cm-6,cm-7 [--trace]   # --trace: смерти, выжившие, стволы
 *   node tools/story.mjs --shots /путь/missions.png   # первые кадры всех миссий одной картинкой
 *
 * --check: каждая миссия собирается сценой боя, старт проверяется (никто не
 * в земле и не в воде, у босса есть босс), потом за игрока играет обычный
 * бот «Снайпер» (tools/storyAgent.js сажает ai/Bot.js: оружие миссий —
 * призрак, цепную молнию, куклу вуду, ледышку — бот умеет сам), за
 * остальных — боты миссии. Итог —
 * доля побед, медиана своих ходов и раскладка звёзд по миссиям (консоль и tools/sim/story.json).
 * Провал — если миссия не собралась, старт плохой или ни одной победы:
 * значит, миссия неразрешима для точного игрока. Код выхода — 1.
 *
 * Сервер, страница и агент симуляции — tools/sim/harness.mjs и agent.js;
 * ветер и ящики каждого прогона — со своей солью (как ascent-curve.mjs).
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { chromium } from 'playwright';
import { launchOptions } from '../tests/browser.mjs';
import { STORY } from '../src/campaign/story.js';
import { argv, opt, openSimPage, startServer, withTimeout } from './sim/harness.mjs';

const PORT = Number(opt('port', 5674));
const WORKERS = Number(opt('workers', 2));
const RUNS = Number(opt('runs', 4));
const ONLY = opt('only', null)?.split(',') ?? null;
const HANG_MS = Number(opt('hang', 300)) * 1000;
const SHOTS = opt('shots', null);
const TRACE = argv.includes('--trace');
const JSON_OUT = opt('json', 'tools/sim/story.json');
const missions = STORY.filter((m) => !ONLY || ONLY.includes(m.id));

const { base: BASE, stop } = await startServer(PORT, 'story');
const browser = await chromium.launch(launchOptions());

async function openPage(render = 0) {
  const pg = await openSimPage(browser, BASE, { render });
  await pg.page.evaluate(() => import('/tools/storyAgent.js'));
  return pg;
}

/** Плохой старт: боец в земле, в воде; у боя с боссом нет босса. */
function openingProblems(m, o) {
  const bad = [];
  if (!o) return ['сцена не поднялась'];
  for (const w of o.worms) {
    if (w.inGround) bad.push(`боец ${w.team} в земле (${w.x}, ${w.y})`);
    if (w.wet) bad.push(`боец ${w.team} в воде (${w.x}, ${w.y})`);
  }
  if (m.boss && !o.monsters.some((x) => x.boss)) bad.push('нет босса');
  const want = typeof m.rules.affix === 'string' ? m.rules.affix : null;
  if (want && o.affix !== want) bad.push(`аффикс ${o.affix} вместо ${want}`);
  if (m.placement && o.worms.length !== m.placement.length) bad.push('бойцов не столько, сколько в расстановке');
  return bad;
}

async function check() {
  const list = [];
  for (let r = 0; r < RUNS; r++) for (const m of missions) list.push({ id: m.id, run: r });
  const results = [];
  let done = 0;
  const t0 = Date.now();
  const worker = async (queue) => {
    let pg = await openPage();
    while (queue.length) {
      const b = queue.shift();
      const m = STORY.find((x) => x.id === b.id);
      const started = Date.now();
      let status = 'ok', res = null, bad = [];
      try {
        const info = await pg.page.evaluate((c) => window.__sim.start(c), { kind: 'story', id: b.id, level0: 'sniper', rand: m.seed * 31 + b.run * 7919 + 1 });
        if (!info.ok) throw new Error(info.error);
        bad = openingProblems(m, await pg.page.evaluate(() => window.__story.opening()));
        await pg.page.evaluate((salt) => {
          window.__story.seat();
          const s = window.__WORMS__.scene.getScene('Game');
          const orig = Object.getPrototypeOf(s).beginTurnRandom.bind(s);
          s.beginTurnRandom = (n) => orig(n + salt * 1000);
        }, b.run);
        for (;;) {
          const r = await withTimeout(pg.page.evaluate(() => window.__sim.run(3000, { fps: 60 })), HANG_MS);
          if (r.done) break;
          if (r.stuck) { status = 'stuck'; break; }
          if (r.limit) { status = 'limit'; break; }
          if (r.lost) { status = 'lost'; break; }
          if (Date.now() - started > HANG_MS) { status = 'slow'; break; }
        }
        res = await pg.page.evaluate(() => {
          const r = window.__sim.result();
          const s = window.__WORMS__.scene.getScene('Game');
          const mons = (s.monsters ?? []).filter((x) => x.alive).map((x) => `${x.kind ?? x.def?.name}:${x.health ?? x.hp}`);
          return { ...r, own: s.myTurns, mons, ...s._storyScore(r.winner === 0) };
        });
        await pg.page.evaluate(() => window.__sim.toMenu());
      } catch (e) {
        status = e.message === 'timeout' ? 'hang' : `crash: ${e.message.slice(0, 120)}`;
        await pg.ctx.close().catch(() => {});
        pg = await openPage();
      }
      done++;
      results.push({ ...b, status, bad, winner: res?.winner ?? null, turns: res?.own ?? null, stars: res?.stars ?? 0, anomalies: res?.anomalies?.length ?? 0 });
      console.log(`[${done}/${list.length}] ${b.id}#${b.run}: ${status} · победитель ${res?.winner} · своих ходов ${res?.own} · звёзд ${res?.stars ?? 0}`
        + `${bad.length ? ` · СТАРТ: ${bad.join('; ')}` : ''} · ${Math.round((Date.now() - started) / 1000)} с`);
      if (TRACE && res) console.log(`   смерти ${JSON.stringify(res.deaths)} · живы ${res.survivors.join(' ')} · чудища ${res.mons.join(' ')} · стволы ${Object.keys(res.weapons ?? {}).join(',')}`);
    }
    await pg.ctx.close();
  };
  const queue = [...list];
  await Promise.all(Array.from({ length: Math.min(WORKERS, list.length) }, () => worker(queue)));

  let fail = 0;
  const table = {};
  console.log('\nмиссия  победы  доля  своих ходов (медиана побед)  звёзды 1/2/3  старт');
  for (const m of missions) {
    const rs = results.filter((r) => r.id === m.id);
    const played = rs.filter((r) => r.status === 'ok');
    const wins = played.filter((r) => r.winner === 0);
    const turns = wins.map((r) => r.turns).sort((a, b) => a - b);
    const bad = [...new Set(rs.flatMap((r) => r.bad))];
    const crashed = rs.filter((r) => r.status.startsWith('crash'));
    const med = turns.length ? turns[Math.floor(turns.length / 2)] : null;
    const st = [1, 2, 3].map((k) => wins.filter((r) => r.stars === k).length);
    table[m.id] = { runs: rs.length, played: played.length, wins: wins.length, rate: played.length ? wins.length / played.length : null, medianTurns: med, stars: st, bad };
    const ok = !bad.length && !crashed.length && wins.length > 0;
    if (!ok) fail++;
    console.log(`${ok ? 'ok ' : 'FAIL'} ${m.id.padEnd(6)} ${wins.length}/${played.length}`.padEnd(22)
      + `${played.length ? Math.round((wins.length / played.length) * 100) : '—'}%`.padEnd(6)
      + `${med ?? '—'}`.padEnd(14) + `${st.join('/')}`.padEnd(10) + (bad.length ? bad.join('; ') : 'ок') + (crashed.length ? ` · падений ${crashed.length}` : ''));
  }
  writeFileSync(JSON_OUT, JSON.stringify({ at: new Date().toISOString(), runs: RUNS, missions: table }, null, 1));
  console.log(`\n${results.length} боёв за ${Math.round((Date.now() - t0) / 6000) / 10} мин · ${fail ? `не прошло миссий: ${fail}` : 'все миссии проходимы'}`);
  return fail;
}

/** Первые кадры миссий одной картинкой: 4 в ряд, подпись — id и название. */
async function shots(file) {
  const pg = await openPage(1);
  const frames = [];
  for (const m of missions) {
    const info = await pg.page.evaluate((c) => window.__sim.start(c), { kind: 'story', id: m.id, level0: 'sniper', rand: 1 });
    if (!info.ok) throw new Error(`${m.id}: ${info.error}`);
    // Полторы секунды игрового времени: плашка особенности уже на экране
    await pg.page.evaluate(() => window.__sim.run(100, { fps: 60 }));
    const png = await pg.page.screenshot({ type: 'png' });
    frames.push({ id: m.id, title: m.title, data: png.toString('base64') });
    await pg.page.evaluate(() => window.__sim.toMenu());
  }
  const out = await pg.page.evaluate(async (list) => {
    const imgs = await Promise.all(list.map((f) => new Promise((res) => {
      const i = new Image(); i.onload = () => res(i); i.src = `data:image/png;base64,${f.data}`;
    })));
    const k = 0.5, w = Math.round(imgs[0].width * k), h = Math.round(imgs[0].height * k), cols = 4;
    const c = document.createElement('canvas');
    c.width = cols * w; c.height = Math.ceil(imgs.length / cols) * (h + 26);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#10131a'; ctx.fillRect(0, 0, c.width, c.height);
    imgs.forEach((img, i) => {
      const x = (i % cols) * w, y = Math.floor(i / cols) * (h + 26);
      ctx.drawImage(img, x, y + 26, w, h);
      ctx.fillStyle = '#ffe27a'; ctx.font = 'bold 16px sans-serif';
      ctx.fillText(`${list[i].id} · ${list[i].title}`, x + 6, y + 19);
    });
    return c.toDataURL('image/png').split(',')[1];
  }, frames);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(out, 'base64'));
  await pg.ctx.close();
  console.log(`кадры миссий: ${file}`);
}

let code = 0;
try {
  if (SHOTS) await shots(SHOTS);
  if (argv.includes('--check')) code = (await check()) ? 1 : 0;
} finally {
  await browser.close();
  stop();
}
process.exit(code);
