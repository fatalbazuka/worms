/**
 * Коды комнат и режим боя.
 *
 * Режим зашит в сам код: бой без рейтинга — комната на «Z». Так его знают
 * все, у кого есть код, — и хозяин, и гость по ссылке, и тот, кто вбил код
 * руками, — и сервер рейтинга, который такой бой не засчитает, что бы ни
 * прислал клиент. Договариваться о режиме отдельным сообщением не нужно.
 *
 *   Z… — без рейтинга;  ZW… — башня (без рейтинга);  T… — турнирный матч
 *   (коды выдаёт сервер);  всё остальное — на рейтинг (M… — быстрый подбор).
 *   ZP и пять знаков (семь всего) — «Компания»: живой бой на 3–4
 *   (net/party.js). Длина отличает её от комнат подбора (roomFor — шесть
 *   знаков, может начаться на «ZP») и от randomRoom (шесть знаков).
 *
 * То же правило — в server/lib/rooms.js (сервер не видит src/); тест
 * tests/match.mjs сверяет, что они согласны. Меняются только вместе.
 *
 * Экспорты: CASUAL_PREFIX, TOWER_PREFIX, PARTY_PREFIX, isTournamentRoom,
 * isCasualRoom, isTowerRoom, isPartyRoom, randomPartyRoom (компания), queueOf (только tests/match.mjs), randomRoom (ссылки
 * приглашений; реэкспорт и из transport.js), roomFor (подбор в лобби;
 * реэкспорт из lobby.js).
 */

export const CASUAL_PREFIX = 'Z';
// Башня: бой без рейтинга на высокой арене с тросом. Вторая буква «W»
// после «Z» — и хозяин, и гость по ссылке получают одну и ту же карту и
// правила, ни о чём не договариваясь. Для сервера это обычная комната
// без рейтинга.
export const TOWER_PREFIX = 'ZW';
// Компания на 3–4 (net/party.js): без рейтинга, «Z» впереди — и сервер
// такой бой не засчитает, даже если клиент что-то пришлёт
export const PARTY_PREFIX = 'ZP';
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// Первая буква обычной комнаты — не Z (бои без рейтинга) и не T (турниры)
const ABC_NO_Z = ABC.replace('Z', '').replace('T', '');

/** Комната турнирного матча: их коды выдаёт сервер, все начинаются на «T». */
export function isTournamentRoom(room) {
  return String(room ?? '').toUpperCase().startsWith('T');
}

/** Комната боя без рейтинга? */
export function isCasualRoom(room) {
  return String(room ?? '').toUpperCase().startsWith(CASUAL_PREFIX);
}

/** Комната боя на башне? */
export function isTowerRoom(room) {
  return String(room ?? '').toUpperCase().startsWith(TOWER_PREFIX);
}

/** Комната «Компании» (живой бой на 3–4): ZP и ровно пять знаков. */
export function isPartyRoom(room) {
  return /^ZP[A-Z0-9]{5}$/.test(String(room ?? '').toUpperCase());
}

/** Новый код «Компании»: ZP и пять случайных знаков. */
export function randomPartyRoom() {
  let out = PARTY_PREFIX;
  while (out.length < 7) out += ABC[Math.floor(Math.random() * ABC.length)];
  return out;
}

/** Очередь по коду комнаты: rated | casual. */
export function queueOf(room) {
  return isCasualRoom(room) ? 'casual' : 'rated';
}

/**
 * Случайный код из шести знаков. Рейтинговый никогда не начинается с «Z»
 * или «T», иначе случайно оказался бы боем без рейтинга или турнирным.
 */
export function randomRoom(casual = false, tower = false) {
  const pick = (abc) => abc[Math.floor(Math.random() * abc.length)];
  let out = tower ? TOWER_PREFIX : casual ? CASUAL_PREFIX : pick(ABC_NO_Z);
  // Обычная комната без рейтинга не должна случайно оказаться башней
  if (casual && !tower) out += pick(ABC.replace('W', ''));
  while (out.length < 6) out += pick(ABC);
  return out;
}

/**
 * Комната быстрого подбора из пары идентификаторов игроков: оба клиента
 * считают её сами, ни о чём не договариваясь (порядок пары не важен —
 * сортируем). Рейтинговая — «M» и пять знаков, без рейтинга — «Z» и пять.
 *
 * ФОРМАТ ЗАМОРОЖЕН: у двух клиентов разных версий комнаты не совпали бы, и
 * подбор разводил бы пару по разным комнатам. Поэтому известная странность
 * остаётся как есть: код без рейтинга может выйти «ZW…», и isTowerRoom
 * примет его за башню (randomRoom такого не допускает).
 */
export function roomFor(a, b, casual = false) {
  const key = [a, b].sort().join('|');
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let out = casual ? CASUAL_PREFIX : 'M';
  let n = h >>> 0;
  for (let i = 0; i < 5; i++) { out += ABC[n % ABC.length]; n = Math.floor(n / ABC.length); }
  return out;
}
