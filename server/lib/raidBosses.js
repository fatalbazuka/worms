/**
 * Боссы «Пати на босса» для сервера: id и имя для сообщений бота. Сервер не
 * видит src/, поэтому список повторён; с RAID_BOSSES из src/core/raid.js
 * сверяет tests/match.mjs. Новый босс — строка и здесь: иначе сервер не примет.
 *
 * Экспорты: isRaidBoss(id), bossName(id, en). Зовёт server/raids.mjs.
 */
export const RAID_BOSS_NAMES = {
  crab: ['Капитан Краб', 'Captain Crab'],
  shaman: ['Шаман', 'Shaman'],
  robot: ['Железный Смайл', 'Iron Smiley'],
  kraken: ['Кракен', 'Kraken'],
  doll: ['Матрёна', 'Matryona'],
  clock: ['Злые Ходики', 'Mean Clock'],
  genie: ['Джинн', 'Genie'],
  dragon: ['Дракон', 'Dragon'],
};

export const isRaidBoss = (id) => typeof id === 'string' && Object.hasOwn(RAID_BOSS_NAMES, id);
export const bossName = (id, en = false) => RAID_BOSS_NAMES[id]?.[en ? 1 : 0] ?? '';
