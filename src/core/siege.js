/**
 * Правила «Осады» — бесконечных волн чудищ (match.mode 'siege'): из кого
 * волна, какие усиления предложить между волнами, монеты за рекорд.
 * Сцена — scenes/game/siege.js, рекорд — platform/siege.js, экран —
 * scenes/menu/siege.js, описание партии — siegeMatch в core/match.js.
 *
 * Экспорт: weekKey, siegeSeed («Осада недели»: одно зерно на всех), waveOf, perkChoices, PERK_BY_ID, siegeCoins, BOSS_EVERY.
 *
 * Состав волны и карточки — функция от зерна и номера волны (subRng):
 * повтор с тем же зерном одинаков. Режим только офлайн.
 * title и hint усилений — ключи перевода (src/i18n/en.js).
 */
import { subRng, pickWeighted } from './rng.js';

/** Понедельник недели дня YYYY-MM-DD. То же — в server/siege.mjs. */
export function weekKey(day) {
  const t = new Date(`${day}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}

/** Зерно «Осады недели». То же — в server/siege.mjs. */
export function siegeSeed(week) {
  let h = 2166136261;
  for (const ch of `siege:${week}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 900000 + 100000;
}

export const BOSS_EVERY = 5;
/** Монет за каждую волну сверх своего рекорда. */
export const RECORD_COINS = 10;
const MAX_MOBS = 9;
/** Боссы по порядку; первые два меняются местами от зерна. */
const BOSSES = ['yeti', 'crab', 'winter_cracker', 'slimeking', 'winter_snowman', 'robot'];
const bossOf = (seed, k) => BOSSES[(k < 2 ? k ^ (seed & 1) : k) % BOSSES.length];
/** Дольше стольких своих ходов волна не тянется: последние двое разбегаются. */
export const WAVE_TURNS = 14;
/** Кто в волне: с какой волны, цена из бюджета, вес. */
const MOBS = [
  { kind: 'slime', from: 1, cost: 1, weight: 4 },
  { kind: 'siege_spit', from: 2, cost: 2, weight: 4 },
  { kind: 'drone', from: 3, cost: 1, weight: 3 },
  { kind: 'siege_heal', from: 4, cost: 2, weight: 1.5, max: 2 },
  { kind: 'cactus', from: 4, cost: 1, weight: 1, max: 2 },
  { kind: 'siege_big', from: 6, cost: 3, weight: 2.5, max: 3 },
];

/**
 * Волна n (с единицы): list — виды чудищ, boss — id босса или null,
 * bossHp, hp — во сколько раз здоровее обычные.
 */
export function waveOf(seed, n) {
  const rng = subRng(seed >>> 0, 0x51e6e + n);
  const boss = n % BOSS_EVERY === 0 ? bossOf(seed >>> 0, n / BOSS_EVERY - 1) : null;
  let budget = boss ? Math.floor(n / BOSS_EVERY) : 2 + n;
  const list = [];
  const count = {};
  while (budget > 0 && list.length < MAX_MOBS) {
    const can = MOBS.filter((m) => m.from <= n && m.cost <= budget && (count[m.kind] ?? 0) < (m.max ?? MAX_MOBS));
    const pick = pickWeighted(rng, can);
    list.push(pick.kind);
    count[pick.kind] = (count[pick.kind] ?? 0) + 1;
    budget -= pick.cost;
  }
  return { list, boss, bossHp: boss ? 90 + 12 * n : 0, hp: 1 + 0.07 * (n - 1) };
}

/** Усиления. ammo — патроны команде; остальное применяет сцена по id. max — сколько раз можно взять. */
const PERKS = [
  { id: 'heal', title: 'Аптечка', hint: 'всем живым +40 здоровья' },
  { id: 'revive', title: 'Подкрепление', hint: 'павший боец вернётся в строй', need: 'dead' },
  { id: 'power', title: 'Заточка', hint: 'урон по чудищам +15%', max: 5 },
  { id: 'camp', title: 'Полевая кухня', hint: 'после каждой волны всем +12 здоровья', max: 3 },
  { id: 'rope', title: 'Запасной трос', hint: '+1 трос за ход', max: 2 },
  { id: 'time', title: 'Без спешки', hint: '+10 секунд на ход', max: 3 },
  { id: 'grenade', title: 'Ящик гранат', hint: '4 гранаты и 2 липучки', ammo: { grenade: 4, sticky: 2 } },
  { id: 'homing', title: 'Умные ракеты', hint: '3 самонаводящиеся ракеты', ammo: { homing: 3 } },
  { id: 'air', title: 'Авиация', hint: '2 авиаудара', ammo: { airstrike: 2 } },
  { id: 'close', title: 'Ближний бой', hint: '4 дробовика и 2 биты', ammo: { shotgun: 4, bat: 2 } },
  { id: 'heavy', title: 'Тяжёлый груз', hint: 'гиря, динамит и кластерная бомба', ammo: { weight: 1, dynamite: 1, cluster: 1 } },
];
export const PERK_BY_ID = Object.fromEntries(PERKS.map((p) => [p.id, p]));

/** Три разных усиления после волны n. taken — {id: раз взято}; павшие есть — «Подкрепление» всегда среди них. */
export function perkChoices(seed, n, { taken = {}, dead = 0 } = {}) {
  const rng = subRng(seed >>> 0, 0xca4d + n);
  const pool = PERKS.filter((p) => p.need !== 'dead' && (taken[p.id] ?? 0) < (p.max ?? Infinity));
  const out = dead > 0 ? [PERK_BY_ID.revive] : [];
  while (out.length < 3) out.push(...pool.splice(rng.int(0, pool.length - 1), 1));
  return out;
}

/** Монеты за забег: по RECORD_COINS за каждую волну сверх прежнего рекорда. */
export const siegeCoins = (waves, best) => Math.max(0, waves - best) * RECORD_COINS;
