/**
 * Срок хода в дуэли по переписке на стороне игры: выбор при вызове (экран
 * «Кого вызвать»), подписи «10 мин · 1 час · 1 день · 3 дня» и последний
 * выбор на устройстве.
 *
 * Экспорт: TURN_TIMES (сроки в мс по порядку кнопок), DEFAULT_TURN_MS,
 * turnTimeLabel(ms) — подпись срока, savedTurnMs()/saveTurnMs(ms) — выбор.
 * Зовут: menu/duels.js (выбор, список дуэлей, вызовы), net/invite.js
 * (вызов-ссылка), game/duelUi.js (строка «сколько осталось»), game/result.js
 * (реванш — с тем же сроком).
 *
 * Тот же список сроков — в server/lib/duelTime.js (tests/match.mjs сверяет):
 * сервер принимает только их, чужое число — 1 день. Ключ worms.duelTime.v1 —
 * только на устройстве (реестр ключей — platform/sync.js), не переименовывать.
 * Подписи — ключи перевода src/i18n/en.js.
 */

const KEY = 'worms.duelTime.v1';
export const DAY_MS = 86_400_000;
export const DEFAULT_TURN_MS = DAY_MS;
export const TURN_TIMES = Object.freeze([10 * 60_000, 3600_000, DAY_MS, 3 * DAY_MS]);

const LABELS = { [10 * 60_000]: '10 мин', [3600_000]: '1 час', [DAY_MS]: '1 день', [3 * DAY_MS]: '3 дня' };

/** Подпись срока: «10 мин», «1 час», «1 день», «3 дня» (неизвестный — как 1 день). */
export function turnTimeLabel(ms) {
  return LABELS[ms] ?? LABELS[DEFAULT_TURN_MS];
}

/** Срок, выбранный в прошлый раз (нет или битый — 1 день). */
export function savedTurnMs() {
  let v = null;
  try { v = Number(localStorage.getItem(KEY)); } catch { /* инкогнито */ }
  return TURN_TIMES.includes(v) ? v : DEFAULT_TURN_MS;
}

/** Запомнить выбор. @returns {number} срок, который запомнили */
export function saveTurnMs(ms) {
  const v = TURN_TIMES.includes(ms) ? ms : DEFAULT_TURN_MS;
  try { localStorage.setItem(KEY, String(v)); } catch { /* инкогнито */ }
  return v;
}
