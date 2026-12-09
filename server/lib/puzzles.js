/**
 * «Задачи дня»: какие задачи выпадают на день — зеркало src/core/puzzles.js
 * (dayNumber, puzzleSlotsOfDay, puzzlesOfDay): сервер собирается без src/,
 * поэтому правило повторено, а списки id набора и ключи их целей лежат в
 * puzzleIds.js (их пишет tools/puzzles.mjs). Сверяет tests/api/daily.mjs
 * (тексты puzzleSlotsOfDay и dayNumber — один в один) — менять только вместе.
 *
 * Сервер знает только id задачи дня: сама позиция и проверка цели — у
 * клиента. По id он отбрасывает итог устаревшего клиента со старым набором
 * (у него сегодня другая задача — таблица сравнивала бы разное).
 */
import { PUZZLE_IDS, PUZZLE_GOALS } from './puzzleIds.js';

export const PUZZLE_DIFFS = ['easy', 'medium', 'hard'];
export const PUZZLE_TRIES = 3;

/** Номер дня от 2026-01-01 (то же — src/core/puzzles.js). */
export function dayNumber(d) {
  const [y, m, dd] = String(d).split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, dd) - Date.UTC(2026, 0, 1)) / 86400000);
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

/** Ключи целей пулов набора — один массив: по нему puzzleSlotsOfDay помнит ответ. */
const POOL_GOALS = PUZZLE_DIFFS.map((diff) => PUZZLE_GOALS[diff] ?? []);

/** id трёх задач дня (null — пул пуст). goals — ключи целей тех же пулов. */
export function puzzleIdsOfDay(d, ids = PUZZLE_IDS, goals = PUZZLE_GOALS) {
  const lists = goals === PUZZLE_GOALS ? POOL_GOALS : PUZZLE_DIFFS.map((diff) => goals[diff] ?? []);
  const at = puzzleSlotsOfDay(d, lists);
  return PUZZLE_DIFFS.map((diff, slot) => (ids[diff] ?? [])[at[slot]] ?? null);
}
