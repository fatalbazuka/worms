/**
 * Режим боя по коду комнаты — то же правило, что в src/net/rooms.js:
 * комната на «Z» — бой без рейтинга, сервер его не засчитывает; «ZW» —
 * башня (тоже без рейтинга); турнирные коды («T…») выдаёт tournaments.mjs.
 * Сервер не видит src/ (образ собирается из server/), поэтому правило
 * повторено; tests/match.mjs сверяет isCasualRoom с клиентом.
 */
export const CASUAL_PREFIX = 'Z';
/** Комната башни — без рейтинга, на «ZW» (src/net/rooms.js TOWER_PREFIX). */
export const TOWER_PREFIX = 'ZW';
/**
 * Алфавит кодов без похожих знаков (0/O, 1/I): комнаты (как ABC в
 * src/net/rooms.js), коды дуэлей (6 знаков) и игроков (5 знаков).
 */
export const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function isCasualRoom(room) {
  return String(room ?? '').toUpperCase().startsWith(CASUAL_PREFIX);
}

/**
 * Код комнаты башни, присланный клиентом: «ZW» и 2–10 знаков, уже в
 * верхнем регистре. Строже клиентского isTowerRoom — это проверка ввода.
 */
export function isTowerCode(code) {
  return /^ZW[A-Z0-9]{2,10}$/.test(String(code ?? ''));
}

/** Код «Лобби» (живой бой на 3–4): «ZP» и ровно пять знаков, как src/net/rooms.js isPartyRoom. */
export function isPartyCode(code) {
  return /^ZP[A-Z0-9]{5}$/.test(String(code ?? ''));
}
