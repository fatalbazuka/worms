/**
 * «Задачи дня» игрока (worms.puzzles.v1): попытки и решённые задачи по дням,
 * монеты за решение и серия дней — на устройстве и копией в облаке
 * (Telegram и сервер игры, см. store.js). Правила — core/puzzles.js.
 * Сведение — mergePZ: монотонно (больше попыток, решена в любой копии).
 *
 * Зовут: scenes/game/puzzle.js (выстрел — попытка, итог — решение),
 * scenes/menu/puzzles.js (карточки дня, серия), platform/sync.js (облако).
 * Ключ — данные игроков, его же знает server/saves.mjs SAVE_KEYS.
 */
import {
  normalizePZ, dayRecord, recordAttempt, recordSolve, puzzleStreakNow, mergePZ, PUZZLE_TRIES,
} from '../core/puzzles.js';
import { dayKey } from '../core/daily.js';
import { readJson, writeJson, syncCloud } from './store.js';
import { grantCoins } from './daily.js';

const STORE_KEY = 'worms.puzzles.v1';

function load() { return readJson(STORE_KEY, normalizePZ); }
function save(st) { return writeJson(STORE_KEY, st); }

/** Записи дня: [{t: попыток, s: решена, c: монеты выданы}×3]. */
export function puzzleDay(day = dayKey()) { return dayRecord(load(), day); }

/** Можно ли ещё играть задачу в зачёт: не решена и попытки остались. */
export function puzzleOpen(day, slot) {
  const e = puzzleDay(day)[slot];
  return Boolean(e) && !e.s && e.t < PUZZLE_TRIES;
}

/** Серия дней на сегодня (0 — прервана или не начиналась). */
export function puzzleStreak(day = dayKey()) { return puzzleStreakNow(load(), day); }

/**
 * Выстрел в зачётной попытке. @returns {{tries:number, counted:boolean}}
 * counted false — задача уже решена или попытки кончились: выстрел вне зачёта.
 */
export function recordPuzzleAttempt(day, slot) {
  const res = recordAttempt(load(), day, slot);
  if (res.counted) save(res.state);
  return { tries: res.tries, counted: res.counted };
}

/**
 * Задача решена: монеты за неё, за все три и за серию — сразу в кошелёк.
 * @returns {{coins:number, all:number, bonus:number, streak:number}}
 */
export function recordPuzzleSolve(day, slot, diff) {
  const res = recordSolve(load(), day, slot, diff);
  save(res.state);
  const sum = res.coins + res.all + res.bonus;
  if (sum) grantCoins(sum);
  return { coins: res.coins, all: res.all, bonus: res.bonus, streak: res.streak };
}

/**
 * Записи сервера о дне (GET /api/puzzles → me.rows): сыграно на другом
 * устройстве или до переустановки — попытки и решённые доезжают сюда.
 * Монеты за решённое там уже выданы там (кошелёк сводится отдельно).
 */
export function adoptServerPuzzles(day, rows) {
  if (!Array.isArray(rows) || !rows.length) return;
  const list = [0, 1, 2].map((i) => {
    const r = rows.find((x) => x.n === i);
    return r ? { t: r.tries, s: r.solved ? 1 : 0, c: r.solved ? 1 : 0 } : { t: 0, s: 0, c: 0 };
  });
  save(mergePZ(load(), { days: { [day]: list } }));
}

/** Облачная копия: сведение mergePZ. */
export function syncPuzzlesCloud() {
  return syncCloud(STORE_KEY, { load, merge: mergePZ, save });
}
