#!/usr/bin/env node
/**
 * Аффиксы боя ботами: по --n боёв «Боец против Бойца» на «Островках» на
 * каждый аффикс ротации (core/battleAffix.js) и столько же без аффикса —
 * зависания, ошибки страницы, длина боя и винрейт первой команды.
 *
 *   node tools/sim/affixes.mjs [--n 20] [--workers 3] [--only isles,storm] [--out f.json]
 *
 * Бой — tools/sim/agent.js (виртуальное время, без отрисовки), аффикс —
 * rules.affix (cfg.affix). Перекос винрейта сильнее 60/40 помечается «!».
 * Сервер, страница и страховка по времени — tools/sim/harness.mjs. Браузер —
 * под замком: Chromium не гонять параллельно с тестами.
 */
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { launchOptions } from '../../tests/browser.mjs';
import { opt, openSimPage, startServer, withTimeout } from './harness.mjs';
import { ROTATION } from '../../src/core/battleAffix.js';

const N = Number(opt('n', 20));
const WORKERS = Number(opt('workers', 3));
const PORT = Number(opt('port', 5617));
const OUT = opt('out', null);
const HANG_MS = Number(opt('hang', 240)) * 1000;
const ONLY = opt('only', null)?.split(',');

const ids = ['none', ...ROTATION].filter((id) => !ONLY || ONLY.includes(id));
const list = [];
for (const affix of ids) {
  for (let k = 0; k < N; k++) {
    list.push({ id: `${affix}-${k}`, affix, kind: 'islands', level0: 'fighter', level1: 'fighter', seed: 91000 + k * 37, rand: 5000 + k });
  }
}

const { base, stop } = await startServer(PORT, 'affix-sim');
const browser = await chromium.launch(launchOptions());
const results = [];
let done = 0;

async function worker(queue) {
  const errors = [];
  let pg = await openSimPage(browser, base, { errors });
  while (queue.length) {
    const b = queue.shift();
    errors.length = 0;
    const t0 = Date.now();
    let status = 'ok', res = null, info = null;
    try {
      info = await pg.page.evaluate((c) => window.__sim.start(c), b);
      if (!info.ok) throw new Error(info.error);
      for (;;) {
        const r = await withTimeout(pg.page.evaluate(() => window.__sim.run(3000)), HANG_MS);
        if (r.done) break;
        if (r.stuck) { status = 'stuck'; break; }
        if (r.limit) { status = 'limit'; break; }
        if (r.lost) { status = 'lost'; break; }
        if (Date.now() - t0 > HANG_MS) { status = 'slow'; break; }
      }
      res = await pg.page.evaluate(() => window.__sim.result());
      await pg.page.evaluate(() => window.__sim.toMenu());
    } catch (e) {
      status = e.message === 'timeout' ? 'hang' : 'crash';
      res = { error: e.message.slice(0, 200) };
      await pg.ctx.close().catch(() => {});
      pg = await openSimPage(browser, base, { errors });
    }
    const rec = { ...b, status, winner: res?.winner ?? null, turns: res?.turns ?? null, gameTime: res?.gameTime ?? null,
      got: info?.affix ?? null, errors: [...new Set(errors)], anomalies: (res?.anomalies ?? []).map((a) => a.kind) };
    results.push(rec);
    done++;
    console.log(`[${done}/${list.length}] ${b.id}: ${status} · аффикс ${rec.got} · победа ${rec.winner} · ходов ${rec.turns}`
      + `${rec.errors.length ? ` · ошибок ${rec.errors.length}: ${rec.errors[0]}` : ''}${rec.anomalies.length ? ` · ${rec.anomalies.join(',')}` : ''}`);
  }
  await pg.ctx.close();
}

const queue = [...list];
await Promise.all(Array.from({ length: Math.min(WORKERS, list.length) }, () => worker(queue)));
await browser.close();
stop();

console.log('\n| аффикс | боёв | доиграно | ошибок | ходов (ср.) | время боя, с (ср.) | победы 1-й команды |');
console.log('|---|---|---|---|---|---|---|');
for (const affix of ids) {
  const rs = results.filter((r) => r.affix === affix);
  const ok = rs.filter((r) => r.status === 'ok');
  const errs = rs.filter((r) => r.errors.length).length;
  const avg = (f) => (ok.length ? Math.round(ok.reduce((a, r) => a + f(r), 0) / ok.length * 10) / 10 : '—');
  const decided = ok.filter((r) => r.winner === 0 || r.winner === 1);
  const w0 = decided.length ? decided.filter((r) => r.winner === 0).length / decided.length : null;
  const skew = w0 !== null && (w0 > 0.6 || w0 < 0.4) ? ' !' : '';
  const wrong = rs.filter((r) => r.got !== (affix === 'none' ? null : affix)).length;
  console.log(`| ${affix}${wrong ? ` (не тот аффикс: ${wrong})` : ''} | ${rs.length} | ${ok.length} | ${errs} | ${avg((r) => r.turns)} | ${avg((r) => r.gameTime)} | `
    + `${w0 === null ? '—' : `${Math.round(w0 * 100)}% (${decided.length})${skew}`} |`);
}
if (OUT) writeFileSync(OUT, JSON.stringify(results, null, 1));
