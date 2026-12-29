#!/usr/bin/env node
/**
 * Замер баланса оружия ботами: три опыта и сводка.
 *
 *   node tools/sim/balance.mjs usage [--seeds 12] [--out f.jsonl]   # обычные бои, ход за ходом
 *   node tools/sim/balance.mjs ban   [--seeds 6]  [--out f.jsonl]   # «Все стволы» зеркально, ствол запрещён одной стороне
 *   node tools/sim/balance.mjs lab   [--seeds 10] [--out f.jsonl]   # один выстрел каждым стволом по сетке прицелов
 *   node tools/sim/balance.mjs style [--seeds 3]  [--out f.jsonl]   # характеры соперников (ai/styles.js) против ровного бота
 *   node tools/sim/balance.mjs report usage.jsonl ban.jsonl lab.jsonl   # таблицы в stdout (markdown)
 *
 * Общие ключи: --port 5615, --workers 3, --weapons id,id (только эти стволы
 * в ban/lab), --limit N, --arsenal 4 (правила арсенала в usage). Запускать из корня репозитория, браузер — под
 * замком (Chromium не гонять параллельно с тестами).
 *
 * usage — пары уровней (боец/боец, снайпер/снайпер, новичок/боец, «все
 *   стволы»/«все стволы») на пяти формах классики и пяти видах башни; агент
 *   пишет каждый ход: чем стрелял, что было в запасе, урон и добивания.
 * ban   — на каждое зерно: бой без запрета и по бою на каждый ствол бота с
 *   запретом команде 0 и команде 1 (место за столом уравнивается). Вклад
 *   ствола — насколько чаще выигрывает сторона, у которой он есть.
 * style — «Боец» с характером против «Бойца» без него, за обе стороны стола;
 *   сводка — сразу в stdout. Характер — вкус, а не сила: доля побед должна
 *   держаться около половины.
 * lab   — tools/sim/agent.js __sim.lab: бот выключен, первый боец стреляет
 *   в ближайшего чужого по сетке углов и сил (ближний бой — встав вплотную).
 *   Так меряются и стволы, которыми бот не стреляет вовсе.
 *
 * Результаты пишутся построчно (JSONL) по мере боёв: прерванный прогон не
 * пропадает. Сервер, страница и страховка по времени — tools/sim/harness.mjs.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { argv, opt, openSimPage, startServer, withTimeout } from './harness.mjs';
import { STYLES } from '../../src/ai/styles.js';

const MODE = argv[0];
const WORKERS = Number(opt('workers', 3));
const SEEDS = Number(opt('seeds', MODE === 'style' ? 3 : MODE === 'ban' ? 6 : MODE === 'lab' ? 10 : 12));
const LIMIT = Number(opt('limit', 0));
const ARSENAL = Number(opt('arsenal', 0)) || undefined;
const ONLY_W = opt('weapons', null)?.split(',');
const HANG_MS = Number(opt('hang', 240)) * 1000;

const SHAPES = ['island', 'archipelago', 'canyon', 'mesas', 'caverns'];
const VARIANTS = ['classic', 'ice', 'lava', 'wind', 'space'];
/** Стволы, которыми стреляет «Снайпер» (и sim_all) — src/ai/levels.js. */
const BOT_WEAPONS = ['bazooka', 'grenade', 'cluster', 'mole', 'shotgun', 'bat', 'banana', 'holy', 'sticky',
  'mortar', 'mine', 'dynamite', 'homing', 'boomerang', 'airstrike', 'weight', 'teleport',
  'pepper', 'statue', 'uppercut'];
const MELEE = ['bat', 'uppercut'];
/**
 * Лаборатория: стволы, которыми бот не стреляет (кроме батута и «Окопаться» —
 * они не бьют), ближний бой (шкала удара) и пять привычных стволов для
 * сравнения. Авиаудар и истукан бьют по точке на карте, а не вектором, —
 * их сетка прицела не годится; бот ими стреляет, они видны в usage.
 */
const LAB_WEAPONS = ['bazooka', 'grenade', 'banana', 'holy', 'dynamite', 'boomerang',
  'bat', 'uppercut', 'bees', 'drill', 'magnet', 'sheep', 'laser', 'gas', 'twister', 'bubble', 'plunger', 'swap', 'quake'];

/** Карты: 5 форм классики и 5 видов башни. */
function maps(seed) {
  return [
    ...SHAPES.map((shape, i) => ({ map: `classic-${shape}`, kind: 'classic', shape, seed: 50000 + seed * 100 + i })),
    ...VARIANTS.map((variant, i) => ({ map: `tower-${variant}`, kind: 'tower', variant, seed: 60000 + seed * 100 + i })),
  ];
}

function jobs() {
  const out = [];
  if (MODE === 'usage') {
    const pairs = [['fighter', 'fighter'], ['sniper', 'sniper'], ['rookie', 'fighter'], ['sim_all', 'sim_all']];
    for (let s = 1; s <= SEEDS; s++) {
      for (const m of maps(s)) {
        for (const [l0, l1] of pairs) {
          out.push({ type: 'battle', id: `${m.map}-${l0}-${l1}-${s}`, ...m, level0: l0, level1: l1, rand: m.seed * 7 + 1, turnLog: true, arsenal: ARSENAL });
        }
      }
    }
  } else if (MODE === 'style') {
    for (let s = 1; s <= SEEDS; s++) {
      for (const m of maps(s)) {
        for (const st of STYLES) {
          for (const side of [0, 1]) {
            out.push({ type: 'battle', id: `${m.map}-${s}-${st.id}-${side}`, ...m, level0: 'fighter', level1: 'fighter',
              rand: m.seed * 7 + 1, turnLog: true, style: st.id, side });
          }
        }
      }
    }
  } else if (MODE === 'ban') {
    const ws = ONLY_W ?? BOT_WEAPONS;
    for (let s = 1; s <= SEEDS; s++) {
      for (const m of maps(s)) {
        const base = { ...m, level0: 'sim_all', level1: 'sim_all', rand: m.seed * 7 + 3, pos: `${m.map}-${s}` };
        out.push({ type: 'battle', id: `${m.map}-${s}-none`, ...base, ban: null });
        for (const w of ws) {
          for (const team of [0, 1]) out.push({ type: 'battle', id: `${m.map}-${s}-${w}-${team}`, ...base, ban: { team, weapon: w } });
        }
      }
    }
  } else if (MODE === 'lab') {
    const ws = ONLY_W ?? LAB_WEAPONS;
    // Только классика: в башне ближайший чужой часто за перекрытием, и по
    // сетке прицелов почти всё уходит в потолок
    for (let s = 1; s <= SEEDS; s++) {
      const shape = SHAPES[(s - 1) % SHAPES.length];
      const pos = { kind: 'classic', shape, seed: 70000 + s * 37, level0: 'fighter', level1: 'fighter', rand: 70000 + s };
      for (const w of ws) {
        let aims;
        if (MELEE.includes(w)) aims = [0.2, 0.5, 0.8, 1].map((power) => ({ elev: 30, power }));
        else if (w === 'quake') aims = [{ elev: 20, power: 0.5 }];
        else {
          aims = [];
          for (const power of [0.45, 0.7, 0.95]) {
            for (const direct of [-6, 0, 6]) aims.push({ direct, power });
            for (const elev of [0, 20, 35, 50, 65, 80]) aims.push({ elev, power });
          }
        }
        for (const [k, aim] of aims.entries()) {
          out.push({ type: 'lab', id: `lab-${shape}-${s}-${w}-${k}`, pos: `${shape}-${s}`, weapon: w, aim,
            place: MELEE.includes(w) ? 'adjacent' : null, ...pos });
        }
      }
    }
  }
  return LIMIT ? out.slice(0, LIMIT) : out;
}

// ------------------------------------------------------------------ сводка

const pct = (a, b) => (b ? `${(100 * a / b).toFixed(1)}%` : '—');
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : '—');
const table = (head, rows) => [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const readJsonl = (f) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

/** Характеры: доля побед, урон за ход и любимые стволы — против ровного бота за тем же столом. */
function styleReport(file) {
  const R = readJsonl(file).filter((r) => r.status === 'ok' && r.style);
  const rows = STYLES.map(({ id }) => {
    const rs = R.filter((r) => r.style === id);
    const mine = rs.flatMap((r) => r.turnLog.filter((t) => t.team === r.side));
    const foe = rs.flatMap((r) => r.turnLog.filter((t) => t.team !== r.side));
    const avg = (ts) => ts.reduce((a, t) => a + t.dmg, 0) / Math.max(1, ts.length);
    const use = {};
    for (const t of mine) if (t.weapon) use[t.weapon] = (use[t.weapon] ?? 0) + 1;
    const top = Object.entries(use).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([w, n]) => `${w} ${pct(n, mine.length)}`).join(', ');
    return [id, rs.length, pct(rs.filter((r) => r.winner === r.side).length, rs.length), f1(avg(mine)), f1(avg(foe)), top];
  });
  console.log(table(['характер', 'боёв', 'победы', 'урон/ход', 'у соперника', 'чем бьёт'], rows));
}

function report(files) {
  const P = (x = '') => console.log(x);
  const [uf, bf, lf] = files;
  if (uf) {
    const R = readJsonl(uf).filter((r) => r.status === 'ok');
    P(`## usage: ${R.length} боёв`);
    const st = {};
    for (const r of R) st[r.status] = (st[r.status] ?? 0) + 1;
    // по уровням: доля ходов, выбор при наличии
    const byLevel = {};   // level -> id -> {turns, avail, chosen, dmg, miss, kills, self}
    const all = {};       // id -> агрегат по ходам всех уровней
    let turnsTotal = 0;
    for (const r of R) {
      for (const t of r.turnLog ?? []) {
        if (!t.level) continue;
        const L = (byLevel[t.level] ??= { _turns: 0 });
        L._turns++;
        if (t.first) turnsTotal++;
        for (const id of t.avail ?? []) (L[id] ??= { avail: 0, chosen: 0 }).avail++;
        if (t.first) {
          const x = (L[t.first] ??= { avail: 0, chosen: 0 });
          x.chosen++;
          const a = (all[t.first] ??= { turns: 0, dmg: 0, miss: 0, kills: 0, self: 0, selfTurns: 0, dmgs: [] });
          a.turns++; a.dmg += t.dmg; a.dmgs.push(t.dmg); if (t.dmg <= 0) a.miss++; a.kills += t.kills; a.self += t.self; if (t.self > 0) a.selfTurns++;
        }
      }
    }
    const weap = {};   // из счётчиков агента (урон по стволу, а не по ходу)
    for (const r of R) for (const [id, w] of Object.entries(r.weapons ?? {})) {
      const x = (weap[id] ??= { shots: 0, hitTurns: 0, foeDamage: 0, selfDamage: 0, kills: 0, fallFoe: 0, selfKills: 0 });
      for (const k of Object.keys(x)) x[k] += w[k] ?? 0;
    }
    P();
    P('### По ходам (ход = первый выстрел хода)');
    const rows = Object.entries(all).sort((a, b) => b[1].turns - a[1].turns).map(([id, a]) => {
      const sd = Math.sqrt(a.dmgs.reduce((s, d) => s + (d - a.dmg / a.turns) ** 2, 0) / Math.max(1, a.turns - 1));
      return [id, a.turns, pct(a.turns, turnsTotal), f1(a.dmg / a.turns), f1(sd / Math.sqrt(a.turns)), pct(a.miss, a.turns), f1(a.kills / a.turns), pct(a.selfTurns, a.turns), f1(a.self / a.turns)];
    });
    P(table(['ствол', 'ходов', 'доля ходов', 'урон за ход', '± ош.ср.', 'промах (0 урона)', 'добиваний за ход', 'ходов с уроном своим', 'урон своим за ход'], rows));
    P();
    P('### По стволу (счётчики агента: урон и добивания от самого заряда, в т.ч. в чужой ход)');
    P(table(['ствол', 'выстрелов', 'урон чужим', 'из него падение', 'урон своим', 'добиваний', 'своих убито'],
      Object.entries(weap).sort((a, b) => b[1].shots - a[1].shots).map(([id, w]) => [id, w.shots, w.foeDamage, w.fallFoe, w.selfDamage, w.kills, w.selfKills])));
    P();
    P('### Выбор при наличии, по уровням (выбран / ходов, когда был в запасе)');
    const lvls = Object.keys(byLevel);
    const ids = [...new Set(lvls.flatMap((l) => Object.keys(byLevel[l]).filter((k) => k !== '_turns')))];
    P(table(['ствол', ...lvls.map((l) => `${l} (${byLevel[l]._turns} ходов)`)],
      ids.map((id) => [id, ...lvls.map((l) => { const x = byLevel[l][id]; return x ? `${pct(x.chosen, x.avail)} (${x.chosen}/${x.avail})` : '—'; })])));
    // победы по паре уровней
    P();
    const pairs = {};
    for (const r of R) { const k = `${r.level0}-${r.level1}`; const p = (pairs[k] ??= { n: 0, w0: 0, turns: 0 }); p.n++; p.turns += r.turns ?? 0; if (r.winner === 0) p.w0++; else if (r.winner == null || r.winner < 0) p.w0 += 0.5; }
    P(table(['пара', 'боёв', 'побед команды 0', 'ходов в среднем'], Object.entries(pairs).map(([k, p]) => [k, p.n, pct(p.w0, p.n), f1(p.turns / p.n)])));
    P(`\nСтатусы всех строк: ${JSON.stringify(readJsonl(uf).reduce((m, r) => ((m[r.status] = (m[r.status] ?? 0) + 1), m), {}))}`);
  }
  if (bf) {
    const all = readJsonl(bf);
    const R = all.filter((r) => r.status === 'ok');
    P();
    P(`## ban: ${R.length} боёв доиграно из ${all.length}`);
    const score = (r, team) => (r.winner === team ? 1 : (r.winner == null || r.winner < 0 ? 0.5 : 0));
    const base = R.filter((r) => !r.ban);
    const seat0 = base.reduce((s, r) => s + score(r, 0), 0) / Math.max(1, base.length);
    P(`Без запрета: ${base.length} боёв, команда 0 (ходит первой) выигрывает ${(seat0 * 100).toFixed(1)}%`);
    const byW = {};
    for (const r of R) {
      if (!r.ban) continue;
      const x = (byW[r.ban.weapon] ??= { n: 0, win: 0, turns: 0, used: 0 });
      x.n++;
      x.win += score(r, 1 - r.ban.team);    // выиграла сторона, у которой ствол есть
      x.turns += r.turns ?? 0;
      x.used += r.usage?.sim_all?.[r.ban.weapon] ?? 0;
    }
    const rows = Object.entries(byW).map(([id, x]) => {
      const p = x.win / x.n;
      const se = Math.sqrt(p * (1 - p) / x.n);
      return { id, n: x.n, p, se, used: x.used / x.n, turns: x.turns / x.n };
    }).sort((a, b) => b.p - a.p);
    P(table(['ствол', 'боёв', 'побед стороны со стволом', '± 1.96·ош.', 'выстрелов им за бой', 'ходов в бою'],
      rows.map((r) => [r.id, r.n, `${(r.p * 100).toFixed(1)}%`, `±${(196 * r.se).toFixed(1)}`, f1(r.used), f1(r.turns)])));
    P(`\nСтатусы: ${JSON.stringify(all.reduce((m, r) => ((m[r.status] = (m[r.status] ?? 0) + 1), m), {}))}`);
  }
  if (lf) {
    const all = readJsonl(lf);
    const R = all.filter((r) => r.lab?.ok);
    P();
    P(`## lab: ${R.length} выстрелов из ${all.length}`);
    const fails = {};
    for (const r of all) if (!r.lab?.ok) { const k = `${r.weapon}: ${r.lab?.error ?? r.status}`; fails[k] = (fails[k] ?? 0) + 1; }
    if (Object.keys(fails).length) P(`Не вышло: ${JSON.stringify(fails)}`);
    const byW = {};
    for (const r of R) {
      const x = (byW[r.weapon] ??= { shots: [], pos: {} });
      x.shots.push(r.lab);
      (x.pos[r.pos] ??= []).push({ ...r.lab, aim: r.aim });
    }
    const rows = Object.entries(byW).map(([id, x]) => {
      const n = x.shots.length;
      const hit = x.shots.filter((l) => l.foe > 0).length;
      const mean = x.shots.reduce((s, l) => s + l.foe, 0) / n;
      const kills = x.shots.reduce((s, l) => s + l.foeKills, 0) / n;
      const self = x.shots.filter((l) => l.self > 0).length;
      const ps = Object.values(x.pos);
      // Лучший прицел на позиции — «в руках умелого игрока»
      const best = ps.map((a) => a.reduce((m, l) => (l.foe - l.self > m.foe - m.self ? l : m)));
      const bestMean = best.reduce((s, l) => s + l.foe, 0) / ps.length;
      const bestKill = best.filter((l) => l.foeKills > 0).length;
      const bestSelf = best.reduce((s, l) => s + l.self, 0) / ps.length;
      const dist = ps.map((a) => a[0].dist);
      return [id, n, ps.length, pct(hit, n), f1(mean), f1(kills), pct(self, n), f1(bestMean), pct(bestKill, ps.length), f1(bestSelf), Math.round(dist.reduce((a, b) => a + b, 0) / dist.length)];
    }).sort((a, b) => Number(b[7]) - Number(a[7]));
    P(table(['ствол', 'выстрелов', 'позиций', 'попаданий', 'урон в среднем по сетке', 'гибелей за выстрел', 'задел своих', 'урон лучшим прицелом', 'позиций с гибелью', 'урон своим лучшим', 'дистанция до цели'], rows));
    for (const m of MELEE) {
      if (!byW[m]) continue;
      P();
      P(`### ${m}: от силы удара (вплотную, ${Object.keys(byW[m].pos).length} позиций)`);
      const byP = {};
      for (const a of Object.values(byW[m].pos)) for (const l of a) { const y = (byP[l.aim.power] ??= { n: 0, foe: 0, kills: 0, drown: 0 }); y.n++; y.foe += l.foe; y.kills += l.foeKills; y.drown += l.causes?.['утонул'] ?? 0; }
      P(table(['сила', 'ударов', 'урон в среднем', 'гибелей', 'из них утонул'], Object.entries(byP).map(([p, y]) => [p, y.n, f1(y.foe / y.n), y.kills, y.drown])));
    }
  }
}

if (MODE === 'report') { report(argv.slice(1)); process.exit(0); }
if (!['usage', 'ban', 'lab', 'style'].includes(MODE)) { console.log('режим: usage | ban | lab | style | report'); process.exit(1); }

const OUT = opt('out', `tools/sim/balance-${MODE}.jsonl`);
const list = jobs();
writeFileSync(OUT, '');
const { base: BASE, stop } = await startServer(Number(opt('port', 5615)), 'balance');
const { chromium } = await import('playwright');
const { launchOptions } = await import('../../tests/browser.mjs');
const browser = await chromium.launch(launchOptions());

let done = 0;
const t0 = Date.now();

async function runJob(page, b) {
  const cfg = { id: b.id, kind: b.kind, level0: b.level0, level1: b.level1, variant: b.variant, shape: b.shape,
    seed: b.seed, rand: b.rand, turnLog: !!b.turnLog, ban: b.ban ?? null, arsenal: b.arsenal, ...(b.style ? { [`style${b.side}`]: b.style } : {}) };
  const info = await page.evaluate((c) => window.__sim.start(c), cfg);
  if (!info.ok) throw new Error(info.error);
  if (b.type === 'lab') {
    const lab = await withTimeout(page.evaluate((a) => window.__sim.lab(a), { weapon: b.weapon, aim: b.aim, place: b.place }), HANG_MS);
    await page.evaluate(() => window.__sim.toMenu());
    return { status: lab.ok ? 'ok' : 'fail', lab };
  }
  const started = Date.now();
  let status = 'ok';
  for (;;) {
    const r = await withTimeout(page.evaluate(() => window.__sim.run(3000, { fps: 60 })), HANG_MS);
    if (r.done) break;
    if (r.stuck) { status = 'stuck'; break; }
    if (r.limit) { status = 'limit'; break; }
    if (r.lost) { status = 'lost'; break; }
    if (Date.now() - started > HANG_MS) { status = 'slow'; break; }
  }
  const res = await page.evaluate(() => window.__sim.result());
  await page.evaluate(() => window.__sim.toMenu());
  const { anomalies, selfTurns, decideMs, ...keep } = res;
  return { status, ...keep, anomalies: anomalies?.length ?? 0 };
}

async function worker(queue) {
  let pg = await openSimPage(browser, BASE, { render: 0 });
  while (queue.length) {
    const b = queue.shift();
    let rec;
    try {
      rec = { ...b, ...(await runJob(pg.page, b)) };
    } catch (e) {
      rec = { ...b, status: e.message === 'timeout' ? 'hang' : 'crash', error: e.message.slice(0, 300) };
      await pg.ctx.close().catch(() => {});
      pg = await openSimPage(browser, BASE, { render: 0 });
    }
    appendFileSync(OUT, `${JSON.stringify(rec)}\n`);
    done++;
    if (done % 25 === 0 || rec.status !== 'ok') {
      const min = (Date.now() - t0) / 60000;
      console.log(`[${done}/${list.length}] ${min.toFixed(1)} мин · ${b.id}: ${rec.status}${rec.error ? ` ${rec.error}` : ''}${rec.lab && !rec.lab.ok ? ` ${rec.lab.error}` : ''}`);
    }
  }
  await pg.ctx.close();
}

const queue = [...list];
console.log(`${MODE}: ${list.length} заданий, ${WORKERS} страницы → ${OUT}`);
await Promise.all(Array.from({ length: Math.min(WORKERS, list.length) }, () => worker(queue)));
await browser.close();
stop();
console.log(`готово: ${done} за ${((Date.now() - t0) / 60000).toFixed(1)} мин`);
if (MODE === 'style') styleReport(OUT);
