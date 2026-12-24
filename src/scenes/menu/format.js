/**
 * Подписи меню: склонение, «когда был в игре», «сколько осталось на ход»,
 * обрезка длинного ника. Чистые функции, без Phaser.
 *
 * Зовут части меню (progress, modes, rating, duels). Строки, которые они
 * собирают, — ключи перевода src/i18n/en.js: менять их можно только вместе
 * со словарём.
 */

/** Русское склонение: plural(5, 'день', 'дня', 'дней') → «дней». */
export function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/** Когда друг был в игре (at — мс): «сегодня», «вчера», «3 дн. назад», «давно». */
export function seenText(at) {
  if (!at) return '';
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  if (at >= midnight.getTime()) return 'в игре сегодня';
  const days = Math.ceil((midnight.getTime() - at) / 86400_000);
  if (days <= 1) return 'в игре вчера';
  return days > 30 ? 'в игре давно' : `в игре ${days} дн. назад`;
}

/** Сколько осталось на ход до deadline (мс): «3 дн.», «23 ч», «40 мин». */
export function leftText(deadline) {
  const ms = Math.max(0, (deadline ?? 0) - Date.now());
  // Больше двух суток (срок «3 дня») — днями: «72 ч» читается хуже
  if (ms > 2 * 86400_000) return `${Math.ceil(ms / 86400_000)} дн.`;
  // Вверх: только что начатый ход — «24 ч», как в сообщении бота
  const min = Math.max(1, Math.round(ms / 60_000));
  // «60 мин» — это уже час
  if (ms >= 3600_000 || min >= 60) return `${Math.ceil(ms / 3600_000)} ч`;
  return `${min} мин`;
}

/** Ник не длиннее n знаков: лишнее — многоточием («Константи…»). */
export function ellipsize(name, n) {
  return name.length > n ? `${name.slice(0, n - 1)}…` : name;
}

/**
 * Рейтинг, друзья, строка сезона: ответ моложе этого — тот же экран просто
 * перерисовали (доехали скины, поворот), сервер заново не спрашиваем.
 */
export const TOP_FRESH = 5000;
