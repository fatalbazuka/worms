/**
 * Номер совместимости боя — то же число, что COMPAT в src/net/compat.js
 * (сервер не видит src/, поэтому число повторено; tests/match.mjs сверяет).
 *
 * Клиент шлёт его в заголовке x-worms-compat с каждым запросом к API.
 * Дуэли (server/routes/duels.mjs) не пускают клиента с меньшим номером или
 * без заголовка: ответ 426 {error, update: true}, и игра перезапускается
 * сама (src/platform/update.js). Так открытая со вчера старая версия не
 * сыграет ход по другим правилам и не разойдётся с соперником.
 *
 * Подводный камень: число поднимают ВМЕСТЕ на клиенте и здесь, когда бой у
 * старой и новой версии посчитается по-разному (src/config.js, правила
 * core/match.js, RULES дуэлей в server/duels.mjs). Только вверх. Что
 * значит каждый номер — в шапке src/net/compat.js; последний:
 *   5 — новое оружие, огонь в снимке, арсенал 5/8, ящики чаще (дуэли правил 7).
 */
export const COMPAT = 5;
export const COMPAT_HEADER = 'x-worms-compat';
/** Текст для старой версии — он же ключ перевода (src/i18n/en.js). */
export const UPDATE_TEXT = 'Вышла новая версия игры — перезапусти её';

/** Номер совместимости из запроса; нет заголовка — 0 (версия до номеров). */
export function clientCompat(req) {
  const n = Number(req?.headers?.[COMPAT_HEADER]);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}
