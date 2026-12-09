import { prevDay } from './daily.js';
import { PUZZLES } from '../campaign/puzzleSet.js';

/**
 * «Задачи дня» — аналог шахматных задач: три готовые позиции в день
 * (лёгкая → средняя → трудная), одинаковые у всех, цель — одним выстрелом.
 * Три попытки на задачу; монеты за решение, серия дней, таблица дня.
 *
 * Здесь — чистые правила без хранилищ: какие задачи сегодня, проверка цели
 * по итогу выстрела, состояние игрока (попытки, решено, монеты, серия) и
 * его сведение с облаком. Хранилище — platform/puzzles.js
 * (worms.puzzles.v1), позиции — campaign/puzzleSet.js (генерирует и
 * проверяет tools/puzzles.mjs), бой — core/match.js puzzleMatch и
 * scenes/game/puzzle.js, меню — scenes/menu/puzzles.js, сервер —
 * server/puzzles.mjs.
 *
 * ЭКСПОРТЫ: PUZZLE_DIFFS, PUZZLE_TRIES, PUZZLE_COINS, ALL_SOLVED_COINS,
 * puzzleStreakBonus, dayNumber, goalKey, puzzleSlotsOfDay, puzzlesOfDay,
 * judgePuzzle, goalText, hintText, normalizePZ, dayRecord, recordAttempt,
 * recordSolve, puzzleStreakNow, mergePZ.
 *
 * ИНВАРИАНТЫ.
 *   • Выбор задач дня (dayNumber, puzzleSlotsOfDay) повторён на сервере в
 *     server/lib/puzzles.js (тексты функций — один в один) вместе со
 *     списками id и ключей целей набора — сервер собирается без src/.
 *     Сверяет tests/api/daily.mjs: поменял правило — поменяй и там (набор
 *     tools/puzzles.mjs пишет в оба файла сам). Правило и размер пулов
 *     решают задачи всех дней: поменял — у всех сменятся задачи дня, и
 *     сегодняшние тоже (решённое хранится по месту 0..2, не по id).
 *   • Задача — данные набора, её id хранятся (worms.puzzles.v1 — только по
 *     номеру дня и месту 0..2) и уходят на сервер: id задач не переиспользовать.
 *   • Русские строки (goalText, hintText) — ключи перевода src/i18n/en.js.
 */

/** Сложности по порядку: место задачи в дне = индекс сложности. */
export const PUZZLE_DIFFS = ['easy', 'medium', 'hard'];
/** Попыток на задачу в зачёт. */
export const PUZZLE_TRIES = 3;
/** Монеты за решённую задачу (раз в день за каждую). */
export const PUZZLE_COINS = { easy: 20, medium: 40, hard: 70 };
/** Бонус за все три задачи дня. */
export const ALL_SOLVED_COINS = 50;

/** Бонус серии дней (решена хоть одна задача): на 3-й день и на каждый 7-й. */
export function puzzleStreakBonus(streak) {
  if (streak === 3) return 60;
  if (streak > 0 && streak % 7 === 0) return 150;
  return 0;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = (v) => (typeof v === 'string' && DAY.test(v) ? v : null);

/** Номер дня от 2026-01-01 (может быть отрицательным). Календарный, без часовых поясов. */
export function dayNumber(d) {
  const [y, m, dd] = String(d).split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, dd) - Date.UTC(2026, 0, 1)) / 86400000);
}

/**
 * Ключ цели задачи: kill | kill2 | drown | drown2 | spare (2 — целей двое:
 * другая формулировка, goalText). Сервер получает те же ключи готовыми —
 * server/lib/puzzleIds.js PUZZLE_GOALS (пишет tools/puzzles.mjs).
 */
export function goalKey(p) {
  return `${p.goal}${p.goal !== 'spare' && p.worms.filter((w) => w[0] !== 0).length > 1 ? '2' : ''}`;
}

/**
 * Места задач дня в пулах. lists — ключи целей пулов [лёгкая, средняя,
 * трудная] (goalKey). День за днём от 2026-12-01 (запуск задач дня; дни
 * раньше — как он) выбирается тройка ключей:
 *   1) как можно больше разных целей в дне;
 *   2) из таких — с самой «отставшей» очередью: у каждого пула и ключа свой
 *      счётчик показов, (показано + 1) / задач с этим ключом — меньше лучше
 *      (сначала по наибольшему из трёх, потом по сумме);
 *   3) при равенстве — первая по алфавиту ключей.
 * Задача — следующая по кругу в своей очереди (пул и ключ): внутри ключа
 * повтор — только когда показаны все его задачи, а частый ключ одного пула
 * не забивает остальные. Ключи «kill» и «kill2» разные (другая
 * формулировка): требовать разных kill/drown/spare нельзя — у лёгкой и
 * средней spare нет, трудная была бы spare каждый день.
 * Считает все дни от запуска (сотня шагов на квартал) и помнит последний ответ.
 * Пустой пул — -1. Текст функции одинаков с server/lib/puzzles.js (сверяет
 * tests/api/daily.mjs) — менять только вместе.
 */
export function puzzleSlotsOfDay(d, lists) {
  const memo = puzzleSlotsOfDay.memo;
  if (memo && memo.d === d && memo.lists === lists) return memo.at.slice();
  const subs = lists.map((keys) => {
    const m = new Map();
    keys.forEach((g, i) => { if (!m.has(g)) m.set(g, []); m.get(g).push(i); });
    return m;
  });
  const names = subs.map((m) => [...m.keys()].sort());
  const shown = subs.map(() => new Map());
  const lag = (s, g) => ((shown[s].get(g) ?? 0) + 1) / subs[s].get(g).length;
  const worse = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  let at = lists.map(() => -1);
  const from = 334; // dayNumber('2026-12-01')
  for (let t = from, last = Math.max(from, dayNumber(d)); t <= last; t++) {
    let best = null;
    const walk = (s, pick) => {
      if (s === lists.length) {
        const real = pick.map((g, i) => [i, g]).filter(([, g]) => g !== null);
        const lags = real.map(([i, g]) => lag(i, g));
        const score = [-new Set(real.map(([, g]) => g)).size, Math.max(0, ...lags), lags.reduce((a, x) => a + x, 0)];
        if (!best || worse(score, best.score) < 0) best = { score, pick };
        return;
      }
      if (!names[s].length) walk(s + 1, [...pick, null]);
      for (const g of names[s]) walk(s + 1, [...pick, g]);
    };
    walk(0, []);
    at = best.pick.map((g, s) => {
      if (g === null) return -1;
      const n = shown[s].get(g) ?? 0;
      shown[s].set(g, n + 1);
      return subs[s].get(g)[n % subs[s].get(g).length];
    });
  }
  puzzleSlotsOfDay.memo = { d, lists, at };
  return at.slice();
}

/** Пулы набора по сложности (порядок — как в файле набора). */
export const PUZZLE_POOLS = Object.fromEntries(PUZZLE_DIFFS.map((d) => [d, PUZZLES.filter((p) => p.diff === d)]));
const POOL_GOALS = PUZZLE_DIFFS.map((d) => PUZZLE_POOLS[d].map(goalKey));

/** Три задачи дня: лёгкая, средняя, трудная (по возможности — с разными целями). */
export function puzzlesOfDay(d) {
  const at = puzzleSlotsOfDay(d, POOL_GOALS);
  return PUZZLE_DIFFS.map((diff, slot) => PUZZLE_POOLS[diff][at[slot]] ?? null);
}

/**
 * Достигнута ли цель — по итогу выстрела. before/after — бойцы до и после:
 * [{team, hp, alive, cause}] в одном порядке; команда 0 — игрок, 1 — цели.
 *   kill  — все цели выбыли;
 *   drown — все цели выбыли, и все — в воде;
 *   spare — все цели выбыли, а свои не потеряли ни одного очка здоровья.
 * @returns {{ok:boolean, why:string}} why — коротко, почему нет (ключ перевода)
 */
export function judgePuzzle(goal, before, after) {
  const foes = after.filter((w) => w.team !== 0);
  const left = foes.filter((w) => w.alive).length;
  if (left > 0) return { ok: false, why: foes.length > 1 && left < foes.length ? 'выбит не каждый' : 'цель устояла' };
  if (goal === 'drown' && foes.some((w) => w.cause !== 'утонул')) return { ok: false, why: 'нужно было в воду' };
  if (goal === 'spare') {
    const hurt = after.some((w, i) => w.team === 0 && (!w.alive || w.hp < (before[i]?.hp ?? w.hp)));
    if (hurt) return { ok: false, why: 'задет свой' };
  }
  return { ok: true, why: '' };
}

/** Цель задачи словами (вводная и плашка в бою). */
export function goalText(p) {
  const foes = p.worms.filter((w) => w[0] !== 0).length;
  if (p.goal === 'drown') return foes > 1 ? 'Сбрось обоих в воду одним выстрелом' : 'Сбрось его в воду одним выстрелом';
  if (p.goal === 'spare') return 'Добей врага и не задень своего';
  return foes > 1 ? 'Двое одним выстрелом' : 'Добей за один выстрел';
}

/**
 * Подсказка после неудачи: после первой — чем и в какую сторону, после
 * второй — ещё и как сильно. Третья неудача показывает само решение.
 */
export function hintText(p, fails) {
  const s = p.sol;
  if (!s || fails < 1) return '';
  const dir = s.vx >= 0 ? 'вправо' : 'влево';
  const up = -s.vy > Math.abs(s.vx) * 0.6 ? 'навесом' : 'прямой наводкой';
  const name = { bazooka: 'базука', grenade: 'граната', banana: 'банан', mortar: 'миномёт' }[s.w] ?? s.w;
  const parts = [`Подсказка: ${name}, ${dir}, ${up}`];
  if (fails >= 2) {
    const k = Math.hypot(s.vx, s.vy) / (p.power ?? 1150);
    parts.push(k > 0.8 ? 'почти в полную силу' : k > 0.55 ? 'чуть больше половины силы' : 'вполсилы или слабее');
  }
  return parts.join(' · ');
}

// ---------------------------------------------------------------- состояние

/** Сколько дней хранить на устройстве (таблица смотрит только сегодня). */
const KEEP_DAYS = 8;

const entry = (e) => ({
  t: Math.max(0, Math.min(PUZZLE_TRIES, Math.floor(Number(e?.t) || 0))),
  s: e?.s ? 1 : 0,
  c: e?.c ? 1 : 0,
});

/**
 * Привести что угодно к состоянию: { days: {день: [{t, s, c}×3]}, lastWin,
 * streak, all: день, за который выдан бонус «все три» }. t — попыток в
 * зачёт, s — решена, c — монеты за неё выданы.
 */
export function normalizePZ(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const days = {};
  const src = r.days && typeof r.days === 'object' ? r.days : {};
  for (const k of Object.keys(src).filter((k) => day(k)).sort().slice(-KEEP_DAYS)) {
    const list = Array.isArray(src[k]) ? src[k] : [];
    days[k] = [0, 1, 2].map((i) => entry(list[i]));
  }
  return {
    days,
    lastWin: day(r.lastWin),
    streak: Math.max(0, Math.min(9999, Math.floor(Number(r.streak) || 0))),
    all: day(r.all),
  };
}

/** Записи дня: [{t, s, c}×3] (пустые, если день ещё не играли). */
export function dayRecord(state, d) {
  return normalizePZ(state).days[d] ?? [0, 1, 2].map(() => entry(null));
}

const withDay = (st, d, list) => normalizePZ({ ...st, days: { ...st.days, [d]: list } });

/**
 * Выстрел сделан — попытка ушла в зачёт (считается на выстреле, а не на
 * итоге: выйти до разрыва и попробовать снова нельзя). Решённая или
 * исчерпанная задача попыток не тратит.
 * @returns {{state, tries:number, counted:boolean}}
 */
export function recordAttempt(state, d, slot) {
  const st = normalizePZ(state);
  const list = dayRecord(st, d);
  const e = list[slot];
  if (!e || e.s || e.t >= PUZZLE_TRIES) return { state: st, tries: e?.t ?? 0, counted: false };
  const next = list.map((x, i) => (i === slot ? { ...x, t: x.t + 1 } : x));
  return { state: withDay(st, d, next), tries: e.t + 1, counted: true };
}

/**
 * Задача решена (в зачётной попытке): монеты за неё — раз в день, бонус за
 * все три, серия дней — с первой решённой задачей дня.
 * @returns {{state, coins:number, all:number, bonus:number, streak:number}}
 */
export function recordSolve(state, d, slot, diff) {
  const st = normalizePZ(state);
  const list = dayRecord(st, d);
  const e = list[slot];
  if (!e) return { state: st, coins: 0, all: 0, bonus: 0, streak: puzzleStreakNow(st, d) };
  const coins = e.c ? 0 : (PUZZLE_COINS[diff] ?? 0);
  const next = list.map((x, i) => (i === slot ? { ...x, s: 1, c: 1, t: Math.max(1, x.t) } : x));
  let out = withDay(st, d, next);
  let all = 0;
  if (next.every((x) => x.s) && out.all !== d) { all = ALL_SOLVED_COINS; out = { ...out, all: d }; }
  let bonus = 0;
  let streak = out.streak;
  if (out.lastWin !== d) {
    streak = out.lastWin === prevDay(d) ? out.streak + 1 : 1;
    bonus = puzzleStreakBonus(streak);
    out = { ...out, lastWin: d, streak };
  }
  return { state: out, coins, all, bonus, streak };
}

/** Серия на сегодня: живая, если последняя решённая задача — сегодня или вчера. */
export function puzzleStreakNow(state, today) {
  const st = normalizePZ(state);
  if (!st.lastWin) return 0;
  return st.lastWin === today || st.lastWin === prevDay(today) ? st.streak : 0;
}

/**
 * Две копии (устройство и облако): по каждой задаче — больше попыток,
 * решена в любой, монеты выданы в любой; серия — по более поздней победе.
 * Монотонно: сервер хранит последнюю запись, откатывать нельзя (store.js).
 */
export function mergePZ(a, b) {
  const x = normalizePZ(a), y = normalizePZ(b);
  const days = { ...x.days };
  for (const [d, list] of Object.entries(y.days)) {
    const mine = days[d];
    days[d] = mine ? mine.map((e, i) => ({ t: Math.max(e.t, list[i].t), s: e.s | list[i].s, c: e.c | list[i].c })) : list;
  }
  const later = (p, q) => ((p ?? '') >= (q ?? '') ? p : q);
  let streak;
  if (x.lastWin === y.lastWin) streak = Math.max(x.streak, y.streak);
  else streak = later(x.lastWin, y.lastWin) === x.lastWin ? x.streak : y.streak;
  return normalizePZ({ days, lastWin: later(x.lastWin, y.lastWin), streak, all: later(x.all, y.all) });
}
