/**
 * «Задачи дня»: какие задачи выпадают на день — зеркало src/core/puzzles.js
 * (dayNumber, puzzleIndexOfDay, puzzlesOfDay): сервер собирается без src/,
 * поэтому правило повторено, а списки id набора лежат в puzzleIds.js (их
 * пишет tools/puzzles.mjs). Сверяет tests/api.mjs — менять только вместе.
 *
 * Сервер знает только id задачи дня: сама позиция и проверка цели — у
 * клиента. По id он отбрасывает итог устаревшего клиента со старым набором
 * (у него сегодня другая задача — таблица сравнивала бы разное).
 */
import { PUZZLE_IDS } from './puzzleIds.js';

export const PUZZLE_DIFFS = ['easy', 'medium', 'hard'];
export const PUZZLE_TRIES = 3;

/** Номер дня от 2026-01-01 (то же — src/core/puzzles.js). */
export function dayNumber(d) {
  const [y, m, dd] = String(d).split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, dd) - Date.UTC(2026, 0, 1)) / 86400000);
}

function gcd(a, b) { return b ? gcd(b, a % b) : a; }

/** Индекс задачи пула размера n на день (то же — src/core/puzzles.js). */
export function puzzleIndexOfDay(d, slot, n) {
  if (!(n > 0)) return -1;
  const steps = [7, 5, 3];
  let step = steps[slot] % n || 1;
  while (gcd(step, n) !== 1) step++;
  return ((dayNumber(d) * step + slot * 11) % n + n) % n;
}

/** id трёх задач дня (null — пул пуст). */
export function puzzleIdsOfDay(d, ids = PUZZLE_IDS) {
  return PUZZLE_DIFFS.map((diff, slot) => {
    const pool = ids[diff] ?? [];
    return pool[puzzleIndexOfDay(d, slot, pool.length)] ?? null;
  });
}
