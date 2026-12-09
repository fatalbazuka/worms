#!/usr/bin/env node
/**
 * «Задачи дня»: собрать и проверить набор позиций (src/campaign/puzzleSet.js
 * и список id для сервера server/lib/puzzleIds.js).
 *
 *   node tools/puzzles.mjs --gen  [--per 30] [--workers 3] [--seed 1] [--tag a]
 *   node tools/puzzles.mjs --check [--fps 30,60,120] [--workers 3]
 *   node tools/puzzles.mjs --gen --keep --drop a-h05,hard/spare   # дополнить набор взамен выброшенных
 *   node tools/puzzles.mjs --rewrite   # переписать набор и список id сервера как есть
 *
 * Запускать из корня репозитория: поднимает сервер игры с временной базой и
 * headless Chromium (tools/sim/harness.mjs startServer), в страницы грузит
 * tools/puzzleAgent.js — позиция строится и выстрел летит НАСТОЯЩЕЙ сценой
 * боя (GameScene по core/match.js puzzleMatchOf), не моделью.
 *
 * --gen: кандидаты от зерна (--seed): «Островки» по зерну задачи, места
 * бойцов — из точек, где можно стоять, здоровье, ветер, оружие и цель по
 * сложности. Кандидат принимается, если:
 *   1. бот решает его в пределах трёх попыток: сначала выстрелы «Снайпера»
 *      без промаха (ai/Bot.js solve по каждой цели и стволу, лучшие по его
 *      оценке), следом — ближайшие к цели по той же баллистике бота
 *      (ai/ballistics.js); три первых стреляются настоящей сценой, первый
 *      решивший — решение задачи (sol; bot — с какой попытки);
 *   2. решение решает на 30, 60 и 120 кадрах в секунду (физика идёт по dt
 *      кадра) и хотя бы два из четырёх соседних выстрелов (±1°, ±2% силы)
 *      тоже решают — решение не «на острие пикселя»;
 *   3. площадь решений подходит сложности: перебор баллистикой бота (шаг 1°
 *      и 2% силы) отбирает выстрелы, чей взрыв у цели, до CAP из них
 *      стреляются по-настоящему; area — сколько клеток сетки решают задачу
 *      (оценка): лёгкая — широкая, трудная — узкая (AREA ниже).
 * --check: каждое решение набора — на всех --fps, и бот по-прежнему решает
 * в три попытки. Код выхода 1, если что-то не так (после правки физики,
 * config.js, карт «Островков» или правил puzzleMatch — гонять обязательно).
 *
 * --per — сколько задач будет в КАЖДОЙ сложности всего (с оставленными
 * --keep), а не сколько добавить. --keep берёт готовый набор (без --drop),
 * номера новых id продолжают наибольший номер сложности из набора (любого
 * тега): a-e21 → b-e22. Цель кандидата — по весам GOALS, поделённым на
 * 1 + число задач этого вида в сложности: редкие виды добираются.
 * Сервер получает id по сложностям и ключи их целей (PUZZLE_GOALS, по ним
 * core/puzzles.js puzzleSlotsOfDay выбирает задачи дня с разными целями).
 *
 * Подводные камни: id задач — `${tag}-${буква сложности}${номер}`, уходят
 * на сервер и в сохранения игроков; новый набор — новый --tag, старые id не
 * переиспользовать (номер — две цифры: больше 99 в сложности не бывает).
 * Выбор задачи дня зависит от состава пулов: поменял набор — на проде у
 * всех сменятся задачи со следующей загрузки игры, и сегодняшние тоже.
 */
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { launchOptions } from '../tests/browser.mjs';
import { argv, opt, startServer } from './sim/harness.mjs';

const GEN = argv.includes('--gen');
const CHECK = argv.includes('--check');
const STATS = argv.includes('--stats');
const PER = Number(opt('per', 30));
const WORKERS = Number(opt('workers', 3));
const TAG = opt('tag', 'a');
const FPS = String(opt('fps', '30,60,120')).split(',').map(Number);
/** Сколько выстрелов из отобранных баллистикой стрелять по-настоящему для оценки площади. */
const CAP = Number(opt('cap', 30));
/**
 * Площадь решений (клеток 1° × 2% силы) по сложности: [от, до). 25–40 —
 * и средняя, и трудная: решают параметры генерации (у трудной ветер
 * сильнее, здоровья у целей больше, свой стоит ближе к цели).
 */
const AREA = { easy: [60, Infinity], medium: [25, 60], hard: [0, 40] };
const DIFF_LETTER = { easy: 'e', medium: 'm', hard: 'h' };

if (!GEN && !CHECK && !STATS && !argv.includes('--rewrite')) {
  console.log('node tools/puzzles.mjs --gen | --check  (подробности — в шапке файла)');
  process.exit(2);
}

let rnd = mulberry(Number(opt('seed', 1)));
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const range = (lo, hi) => lo + rnd() * (hi - lo);
const irange = (lo, hi) => Math.round(range(lo, hi));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Цели по сложности: какие задачи бывают и с какими весами. */
const GOALS = {
  easy: [['kill', 0.6], ['drown', 0.4]],
  medium: [['kill', 0.3], ['double', 0.4], ['drown', 0.3]],
  hard: [['spare', 0.35], ['double', 0.25], ['kill', 0.2], ['drown', 0.2]],
};
const WIND = { easy: [0, 60], medium: [40, 150], hard: [80, 240] };

function weighted(list) {
  let r = rnd() * list.reduce((a, [, w]) => a + w, 0);
  for (const [v, w] of list) { r -= w; if (r <= 0) return v; }
  return list[0][0];
}

/** Вид задачи набора, как его выбирает генерация: «двое» — kill с двумя целями. */
const kindOf = (p) => (p.goal === 'kill' && p.worms.filter((w) => w[0] !== 0).length > 1 ? 'double' : p.goal);

/**
 * Цель кандидата с поправкой на уже набранное: вес вида делится на 1 + число
 * задач этого вида в сложности — редкие виды (у лёгкой «в воду» проходит
 * реже) добираются, и выбор задачи дня с разными целями (core/puzzles.js)
 * не упирается в один вид.
 */
const balancedGoal = (diff, have) => weighted(GOALS[diff].map(([k, w]) => [k, w / (1 + have.filter((p) => kindOf(p) === k).length)]));

/**
 * Ключ цели задачи для выбора задач дня — как core/puzzles.js goalKey:
 * kill | kill2 | drown | drown2 | spare (2 — целей двое, другая формулировка).
 */
const goalKeyOf = (p) => `${p.goal}${p.goal !== 'spare' && p.worms.filter((w) => w[0] !== 0).length > 1 ? '2' : ''}`;

/** Основа кандидата: зерно карты, вода, ветер, оружие (без бойцов). */
function baseCandidate(diff, kind) {
  const raised = kind === 'drown' || rnd() < 0.5;
  const [w0, w1] = WIND[diff];
  const wind = diff === 'easy' && rnd() < 0.4 ? 0 : Math.round(range(w0, w1) / 10) * 10 * (rnd() < 0.5 ? -1 : 1);
  const weapons = diff === 'easy' ? pick([{ bazooka: 1 }, { grenade: 1 }, { bazooka: 1, grenade: 1 }])
    : diff === 'hard' && rnd() < 0.3 ? pick([{ grenade: 1 }, { bazooka: 1 }]) : { bazooka: 1, grenade: 1 };
  return {
    id: 'cand', diff, goal: kind === 'double' ? 'kill' : kind, kind, seed: irange(100000, 999999), layout: null,
    waterY: raised ? Math.round(range(1150, 1230)) : null, wind, weapons, worms: [],
  };
}

/** Места бойцов по цели задачи из точек, где можно стоять. null — не вышло. */
function placeWorms(c, spots) {
  const diff = c.diff;
  // Край островка: с одной стороны в 36 px нет опоры — туда и сбрасывать
  const edge = (p) => [-1, 1].some((s) => !spots.some((q) => Math.abs(q.x - (p.x + s * 36)) <= 4 && Math.abs(q.y - p.y) < 30));
  for (let tries = 0; tries < 200; tries++) {
    const a = pick(spots);
    const far = spots.filter((q) => Math.abs(q.x - a.x) >= 260 && Math.abs(q.x - a.x) <= 600 && Math.abs(q.y - a.y) <= 420);
    const pool = c.kind === 'drown' ? far.filter(edge) : far;
    if (!pool.length) continue;
    const b = pick(pool);
    const shooterHp = irange(40, 100);
    if (c.kind === 'kill') {
      const hp = diff === 'easy' ? irange(25, 45) : diff === 'medium' ? irange(35, 55) : irange(42, 49);
      return [[0, a.x, a.y, shooterHp], [1, b.x, b.y, hp]];
    }
    if (c.kind === 'drown') {
      const second = diff !== 'easy' && rnd() < 0.35
        ? spots.find((q) => q !== b && dist(q, b) >= 40 && dist(q, b) <= 90 && Math.abs(q.x - a.x) >= 220) : null;
      return [[0, a.x, a.y, shooterHp], [1, b.x, b.y, 100], ...(second ? [[1, second.x, second.y, 100]] : [])];
    }
    if (c.kind === 'double') {
      const near = spots.filter((q) => q !== b && dist(q, b) >= 40 && dist(q, b) <= 115 && Math.abs(q.x - a.x) >= 220);
      if (!near.length) continue;
      const q = pick(near);
      const hp = () => (diff === 'medium' ? irange(20, 35) : irange(32, 48));
      return [[0, a.x, a.y, shooterHp], [1, b.x, b.y, hp()], [1, q.x, q.y, hp()]];
    }
    if (c.kind === 'spare') {
      const near = spots.filter((q) => q !== b && dist(q, b) >= 45 && dist(q, b) <= 90 && dist(q, a) >= 200);
      if (!near.length) continue;
      const f = pick(near);
      return [[0, a.x, a.y, shooterHp], [0, f.x, f.y, 100], [1, b.x, b.y, irange(25, 45)]];
    }
  }
  return null;
}

/**
 * Страница с агентом задач: телефон 390×844, меню без обучения. Агент
 * симуляции боёв (tools/sim/agent.js) не грузится — его обёртки на каждом
 * уроне здесь только мешают.
 */
async function openWorker(browser, base) {
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`.slice(0, 400)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('Failed to load resource')) errors.push(`console: ${m.text()}`.slice(0, 400));
  });
  await page.addInitScript(() => localStorage.setItem('worms.play.v1', JSON.stringify({ level: 'fighter' })));
  await page.goto(`${base}/?lang=ru`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__WORMS__?.scene.isActive('Menu')
    && Object.keys(window.__WORMS__.scene.getScene('Menu').buttons ?? {}).length > 0, null, { timeout: 180000 });
  await page.evaluate(async () => {
    window.__WORMS__.scene.getScene('Menu').streakShown = true;
    await import('/tools/puzzleAgent.js');
  });
  return { ctx, page, errors };
}

const call = (page, fn, ...args) => page.evaluate(([f, a]) => window.__pz[f](...a), [fn, args]);
const cell = (s) => `${s.w}:${s.vx}:${s.vy}`;

/** Соседи выстрела: ±1° по направлению и ±2% силы. */
function neighbours(s, power) {
  const a = Math.atan2(s.vy, s.vx), sp = Math.hypot(s.vx, s.vy);
  const d = Math.PI / 180, k = 0.02 * power;
  return [[a + d, sp], [a - d, sp], [a, Math.min(power, sp + k)], [a, Math.max(0.1 * power, sp - k)]]
    .map(([aa, ss]) => ({ w: s.w, vx: Math.round(Math.cos(aa) * ss), vy: Math.round(Math.sin(aa) * ss) }));
}

/**
 * Оценить кандидата (позиция уже расставлена): бот в три попытки,
 * надёжность решения, площадь решений. @returns {object|null} задача без id
 */
async function evaluate(page, c, power, { quick = false } = {}) {
  // Перебор баллистикой бота: выстрелы, чей взрыв ложится у цели (ближе — раньше)
  const scan = await call(page, 'scan', c, { stepDeg: 1, stepP: 0.02, near: 60 });
  const shots = scan.shots.sort((a, b) => a.d - b.d);
  // Три попытки бота: его лучший выстрел по своей оценке (Bot.solve по
  // каждой цели и стволу), потом — ближайшие к цели по той же баллистике
  const botList = await call(page, 'botShots', c);
  const seen = new Set();
  const tries = [...botList, ...shots].filter((s) => !seen.has(cell(s)) && seen.add(cell(s))).slice(0, 3);
  let sol = null, bot = 0;
  for (let i = 0; i < tries.length && !sol; i++) {
    const r = await call(page, 'shoot', c, tries[i], { fps: 60 });
    if (r.ok) { sol = { w: tries[i].w, vx: tries[i].vx, vy: tries[i].vy }; bot = i + 1; }
  }
  if (!sol) return { reject: 'бот не решил за 3 попытки' };
  for (const fps of [30, 120]) {
    const r = await call(page, 'shoot', c, sol, { fps });
    if (!r.ok) return { reject: `решение не держится на ${fps} к/с` };
  }
  let near = 0;
  for (const n of neighbours(sol, power)) if ((await call(page, 'shoot', c, n, { fps: 60 })).ok) near++;
  if (near < 2) return { reject: `решение на острие (${near}/4 соседей)` };
  if (quick) return { sol, bot, near };
  // Площадь: до CAP выстрелов у цели — по-настоящему, доля решивших × сколько их всего
  const sample = shots.length <= CAP ? shots : shuffle(shots.slice()).slice(0, CAP);
  let ok = 0;
  for (const s of sample) if ((await call(page, 'shoot', c, s, { fps: 60 })).ok) ok++;
  const area = sample.length ? Math.round((ok / sample.length) * shots.length) : 0;
  return { sol, bot, near, area, scanned: shots.length, sampled: sample.length, hits: ok };
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Задача для файла набора: порядок полей — как читать глазами. */
function puzzleOf(c, ev, layout) {
  return {
    id: c.id, diff: c.diff, goal: c.goal, seed: c.seed, layout, waterY: c.waterY, wind: c.wind,
    weapons: c.weapons, worms: c.worms, sol: ev.sol, area: ev.area, bot: ev.bot,
  };
}

/** Запись JS-литералом в одну строку: { id: 'a-e01', worms: [[0, 1, 2, 3]] }. */
function fmt(v) {
  if (Array.isArray(v)) return `[${v.map(fmt).join(', ')}]`;
  if (v && typeof v === 'object') return `{ ${Object.entries(v).map(([k, x]) => `${k}: ${fmt(x)}`).join(', ')} }`;
  return typeof v === 'string' ? `'${v}'` : String(v);
}

function writeSet(list) {
  const order = { easy: 0, medium: 1, hard: 2 };
  list.sort((a, b) => order[a.diff] - order[b.diff] || a.id.localeCompare(b.id));
  const body = list.map((p) => `  ${fmt(p)},`).join('\n');
  writeFileSync('src/campaign/puzzleSet.js', `/**
 * Набор «Задач дня» — генерирует и проверяет tools/puzzles.mjs (там же —
 * как именно). Руками не править: позиция, ветер и решение проверены
 * настоящей сценой боя на 30/60/120 к/с, бот решает каждую в три попытки.
 *
 * Задача: id (хранится у игроков и на сервере — не переиспользовать), diff
 * (easy | medium | hard), goal (kill | drown | spare — core/puzzles.js
 * judgePuzzle), seed и layout «Островков», waterY (вода выше обычной или
 * null), wind, weapons {id: патронов}, worms [[команда, x, y, здоровье]] —
 * первый — стрелок, sol {w, vx, vy} — выстрел-решение (показ решения),
 * area — сколько клеток сетки 1° × 2% силы решают (оценка ширины), bot — с
 * какой попытки решил бот.
 */
export const PUZZLES = [
${body}
];
`);
  const ids = { easy: [], medium: [], hard: [] };
  const goals = { easy: [], medium: [], hard: [] };
  for (const p of list) { ids[p.diff].push(p.id); goals[p.diff].push(goalKeyOf(p)); }
  writeFileSync('server/lib/puzzleIds.js', `/**
 * id задач набора «Задач дня» по сложности и ключи их целей (в том же
 * порядке; core/puzzles.js goalKey — выбор задач дня с разными целями) —
 * пишет tools/puzzles.mjs вместе с src/campaign/puzzleSet.js. Руками не править.
 */
export const PUZZLE_IDS = {
${Object.entries(ids).map(([d, l]) => `  ${d}: ${fmt(l)},`).join('\n')}
};

export const PUZZLE_GOALS = {
${Object.entries(goals).map(([d, l]) => `  ${d}: ${fmt(l)},`).join('\n')}
};
`);
}

// --rewrite: переписать набор как есть (формат файла, список id для сервера)
if (argv.includes('--rewrite')) {
  const { PUZZLES } = await import('../src/campaign/puzzleSet.js');
  writeSet(PUZZLES.map((p) => ({ ...p })));
  process.exit(0);
}

const { base, stop } = await startServer(Number(opt('port', 5702)), 'puzzles');
const browser = await chromium.launch(launchOptions());
let failed = false;
try {
  if (GEN || STATS) await generate();
  if (CHECK) failed = !(await check());
} finally {
  await browser.close();
  stop();
}
process.exit(failed ? 1 : 0);

async function generate() {
  const want = { easy: PER, medium: PER, hard: PER };
  const got = { easy: [], medium: [], hard: [] };
  const counts = { easy: 0, medium: 0, hard: 0 };
  // --keep: дополнить готовый набор (без задач из --drop); номера новых id
  // идут дальше — старые id не переиспользуются
  if (argv.includes('--keep')) {
    const { PUZZLES } = await import('../src/campaign/puzzleSet.js');
    const drop = new Set(String(opt('drop', '')).split(',').filter(Boolean));
    for (const p of PUZZLES) {
      counts[p.diff] = Math.max(counts[p.diff], Number(p.id.slice(-2)));
      if (!drop.has(p.id) && !(drop.has(`${p.diff}/${p.goal}`))) got[p.diff].push({ ...p });
    }
    console.log(`из набора оставлено: лёгких ${got.easy.length}, средних ${got.medium.length}, трудных ${got.hard.length}`);
  }
  let tried = 0;
  const t0 = Date.now();
  const need = () => Object.keys(want).filter((d) => got[d].length < want[d]);
  const worker = async () => {
    const w = await openWorker(browser, base);
    while (need().length && !(STATS && tried >= PER)) {
      const diff = pick(need());
      const kind = balancedGoal(diff, got[diff]);
      const c = baseCandidate(diff, kind);
      tried++;
      const tc = Date.now();
      const sp = await call(w.page, 'spots', { ...c, worms: [[0, 1000, 100, 100], [1, 1100, 100, 100]] });
      if (sp.spots.length < 20) continue;
      c.layout = sp.layout;
      c.worms = placeWorms(c, sp.spots);
      if (!c.worms) continue;
      const ev = await evaluate(w.page, c, sp.power);
      const tag = `${diff}/${kind} seed ${c.seed} wind ${c.wind} water ${c.waterY ?? '-'} · ${Math.round((Date.now() - tc) / 1000)} с`;
      if (ev.reject) { console.log(`  ✗ ${tag}: ${ev.reject}`); continue; }
      // Площадь решает сложность; подошла другой, где ещё есть место, — туда
      const fits = Object.keys(AREA).filter((d) => ev.area >= AREA[d][0] && ev.area < AREA[d][1]);
      const into = fits.includes(diff) ? diff : fits.find((d) => got[d].length < want[d] && GOALS[d].some(([k]) => k === kind));
      console.log(`  ${into ? '✓' : '·'} ${tag}: area ${ev.area} (${ev.hits}/${ev.sampled} из ${ev.scanned}), бот с ${ev.bot}-й, соседей ${ev.near}/4${into && into !== diff ? ` → ${into}` : ''}`);
      if (STATS || !into || got[into].length >= want[into]) continue;
      counts[into]++;
      c.id = `${TAG}-${DIFF_LETTER[into]}${String(counts[into]).padStart(2, '0')}`;
      c.diff = into;
      got[into].push(puzzleOf(c, ev, sp.layout));
      // Набор — на диск после каждой принятой: долгий прогон не пропадёт целиком
      if (GEN) writeSet([...got.easy, ...got.medium, ...got.hard].map((p) => ({ ...p })));
      console.log(`    → ${c.id} · лёгких ${got.easy.length}, средних ${got.medium.length}, трудных ${got.hard.length} · ${Math.round((Date.now() - t0) / 1000)} с`);
      if (w.errors.length) { console.log(w.errors.slice(0, 3)); w.errors.length = 0; }
    }
    await w.ctx.close();
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  if (GEN) {
    writeSet([...got.easy, ...got.medium, ...got.hard]);
    console.log(`набор записан: ${got.easy.length + got.medium.length + got.hard.length} задач, кандидатов ${tried}`);
  }
}

async function check() {
  const { PUZZLES } = await import('../src/campaign/puzzleSet.js');
  const queue = PUZZLES.slice();
  const bad = [];
  const worker = async () => {
    const w = await openWorker(browser, base);
    for (let p = queue.shift(); p; p = queue.shift()) {
      const fails = [];
      for (const fps of FPS) {
        const r = await call(w.page, 'shoot', p, p.sol, { fps });
        if (!r.ok) fails.push(`решение на ${fps} к/с: ${r.why}`);
      }
      const ev = await evaluate(w.page, p, 1150, { quick: true });
      if (ev.reject) fails.push(ev.reject);
      if (w.errors.length) { fails.push(...w.errors.slice(0, 3)); w.errors.length = 0; }
      console.log(`${fails.length ? '✗' : '✓'} ${p.id} ${p.diff}/${p.goal}${fails.length ? `: ${fails.join('; ')}` : ` · бот с ${ev.bot}-й`}`);
      if (fails.length) bad.push(p.id);
    }
    await w.ctx.close();
  };
  await Promise.all(Array.from({ length: Math.min(WORKERS, queue.length || 1) }, worker));
  console.log(bad.length ? `не прошли: ${bad.join(', ')}` : `все ${PUZZLES.length} задач решаются`);
  return bad.length === 0 && PUZZLES.length > 0;
}
