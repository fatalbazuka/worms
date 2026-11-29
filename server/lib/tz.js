/**
 * Часовой пояс бота (BOT_TZ, по умолчанию Europe/Moscow): части даты и
 * «момент по местным часам» — общее для analytics (день, час), seasons
 * (понедельник 00:00), weekly (суббота 19:00) и бота (/newtour 20:00).
 *
 * Своей базы поясов нет — только Intl. zonedTime считает сдвиг пояса в
 * целых часах на этот момент: для поясов с получасом (Asia/Kolkata) он
 * ошибётся на 30 минут — бот работает в Москве, это допустимо.
 */

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const formats = new Map();

/** Intl.DateTimeFormat на пояс — один на процесс: создавать его дорого. */
function format(tz) {
  let f = formats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit',
    });
    formats.set(tz, f);
  }
  return f;
}

/**
 * Части даты ms в поясе tz.
 * @returns {{y:number, m:number, d:number, h:number, min:number, wd:number}} m — 1–12, h — 0–23, wd — 0 (вс) … 6 (сб)
 */
export function tzParts(ms, tz) {
  const p = Object.fromEntries(format(tz).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, wd: WEEKDAYS.indexOf(p.weekday) };
}

/**
 * Момент «день y-m-d, час h» по часам пояса tz, мс. День может выйти за
 * месяц (d = 35) — Date.UTC перенесёт его сам.
 */
export function zonedTime(tz, y, m, d, h = 0) {
  const guess = Date.UTC(y, m - 1, d, h);
  const p = tzParts(guess, tz);
  // Сдвиг пояса = местные часы в этот момент минус UTC
  return guess - (Date.UTC(p.y, p.m - 1, p.d, p.h) - guess);
}

/** День «YYYY-MM-DD» в поясе tz: «сегодня» у сервера одно на всех игроков. */
export function dayKey(ms, tz) {
  const p = tzParts(ms, tz);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}
