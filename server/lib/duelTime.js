/**
 * Срок хода в дуэли по переписке — на выбор при вызове: 10 минут, 1 час,
 * 1 день (по умолчанию, как было всегда) или 3 дня. Рейтинг у всех сроков
 * общий.
 *
 * Здесь — всё, что от срока зависит на сервере: TURN_TIMES (ms — сам срок;
 * text/textEn — как бот пишет «на ход …»; remind/remindText/remindEn — за сколько до конца
 * хода напоминание «⏳ осталось …»; think — сколько минут «думает» бот-игрок
 * над ходом: минуты, чтобы выглядело как человек, — но не часы: бот,
 * который полдня «думал», выглядел так, будто не играет вовсе), turnTime(ms) — запись по сроку, turnMsOf(x) — срок из запроса,
 * parseTurnTime(text) — срок из текста инлайн-запроса («@бот 1ч»).
 *
 * Зовут: server/duels.mjs (сроки, напоминания, ход бота), server/bot/inline.mjs
 * (карточка вызова), server/routes/social.mjs (карточка для shareMessage).
 * Тот же список сроков — в src/net/duelTime.js (сервер не видит src/;
 * tests/match.mjs сверяет).
 *
 * Подводные камни: неизвестный или отсутствующий срок (старый клиент, дуэль
 * до миграции 29 — turn_ms null) — DEFAULT_TURN_MS; text у суток — «24 часа»,
 * как бот писал всегда; сроки только дописывать (они хранятся в duel.turn_ms).
 */
export const DAY_MS = 86_400_000;
export const DEFAULT_TURN_MS = DAY_MS;

export const TURN_TIMES = Object.freeze([
  { ms: 10 * 60_000, text: '10 минут', textEn: '10 minutes', remind: 3 * 60_000, remindText: '3 минуты', remindEn: '3 minutes', think: [1, 3] },
  { ms: 3600_000, text: '1 час', textEn: '1 hour', remind: 15 * 60_000, remindText: '15 минут', remindEn: '15 minutes', think: [2, 6] },
  { ms: DAY_MS, text: '24 часа', textEn: '24 hours', remind: 2 * 3600_000, remindText: '2 часа', remindEn: '2 hours', think: [3, 10] },
  { ms: 3 * DAY_MS, text: '3 дня', textEn: '3 days', remind: 6 * 3600_000, remindText: '6 часов', remindEn: '6 hours', think: [5, 20] },
].map(Object.freeze));

const BY_MS = new Map(TURN_TIMES.map((t) => [t.ms, t]));

/** Срок из запроса или строки базы: один из TURN_TIMES, иначе 1 день. */
export function turnMsOf(x) {
  const n = Number(x);
  return BY_MS.has(n) ? n : DEFAULT_TURN_MS;
}

/** Запись TURN_TIMES по сроку (неизвестный — 1 день). */
export function turnTime(ms) {
  return BY_MS.get(turnMsOf(ms));
}

/**
 * Срок из текста инлайн-запроса: «10м», «10 min», «1ч», «час», «1d»,
 * «сутки», «3д», «3 дня»… Нет срока или такого нет в TURN_TIMES — null.
 */
export function parseTurnTime(text) {
  const s = String(text ?? '').toLowerCase().replace(/\s+/g, '');
  if (!s) return null;
  if (/^(час|hour)$/.test(s)) return 3600_000;
  if (/^(день|сутки|day)$/.test(s)) return DAY_MS;
  const m = /^(\d{1,3})(m|min|м|мин|минут[аы]?|h|ч|час|часа|часов|d|д|дн|день|дня|дней|day|days|сут|сутки|суток)$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2];
  const ms = /^(m|min|м|мин)/.test(unit) ? n * 60_000
    : /^(h|ч|час)/.test(unit) ? n * 3600_000 : n * DAY_MS;
  return BY_MS.has(ms) ? ms : null;
}
