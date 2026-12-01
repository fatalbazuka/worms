/**
 * Эло на сервере. K=20: за победу над равным +10, над сильным больше (на 200
 * сильнее — +15, потолок 20), над слабым меньше (на 200 слабее — +5, не
 * меньше 1); проигравший теряет столько же — проиграть сильному не так
 * обидно. Рейтинг не опускается ниже 1000 (MIN_RATING = START_RATING).
 * Та же формула, что и в клиенте (src/platform/player.js):
 * тест tests/server.mjs сверяет их на сетке значений, чтобы предварительный
 * расчёт на экране итога совпадал с тем, что потом подтвердит сервер.
 */

export const START_RATING = 1000;
export const MIN_RATING = 1000;
export const K = 20;

/** Сдвиг рейтинга игрока с рейтингом mine против theirs; won — выиграл ли он. */
export function eloDelta(mine, theirs, won) {
  const expected = 1 / (1 + 10 ** ((theirs - mine) / 400));
  return Math.round(K * ((won ? 1 : 0) - expected));
}

/**
 * Итог подтверждённого боя для обоих: победитель получает delta, проигравший
 * теряет столько же (не ниже минимума). Одно число на двоих — иначе суммы
 * рейтинга в таблице расползались бы от округлений.
 */
export function settle(winnerRating, loserRating) {
  const delta = Math.max(1, eloDelta(winnerRating, loserRating, true));
  const loser = Math.max(MIN_RATING, loserRating - delta);
  // loss — сколько проигравший потерял на самом деле: у пола 1000 меньше delta
  return { delta, winner: winnerRating + delta, loser, loss: loserRating - loser };
}
