/**
 * Язык сообщений бота игроку: русский или английский.
 *
 * Правило то же, что у игры (src/i18n/index.js RU_LIKE) и у ответов бота на
 * команды: русский — для ru и соседних языков, где русский понятнее
 * английского; остальным — английский. Язык не известен (игрок не входил
 * с тех пор, как его стали запоминать, сайт без Telegram) — русский, как
 * бот писал всегда.
 *
 * Экспорты: enCode(code) — по language_code Telegram; enOf(player) — по
 * строке игрока (player.lang, миграция 38; пишет players.upsertTg).
 * Зовут: server/bot.mjs, duels, friends, social, seasons, auth, bot/rooms.
 * Сообщения админу — всегда по-русски, сюда не ходят.
 */
const RU_LIKE = /^(ru|uk|be|kk|ky|uz|tg|tt|ba|hy|az|ka|mn)\b/i;

/** Английский ли для language_code Telegram («en», «de», «uk»…). Пусто — нет. */
export function enCode(code) {
  const c = String(code ?? '');
  return c !== '' && !RU_LIKE.test(c);
}

/** Английский ли для игрока (строка player или null). */
export function enOf(p) {
  return enCode(p?.lang);
}
