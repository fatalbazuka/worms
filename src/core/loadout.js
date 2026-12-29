import { subRng } from './rng.js';

/**
 * «Арсенал боя»: каждой стороне — одни и те же «гости» сверх обычного.
 *
 * С патронами на старте — базука, граната и пара мелочей; остальное
 * оружие приходит только из ящиков. Симуляция 280 боёв: ~80% выстрелов —
 * базука. Разнообразие, которым игра хвалится, почти не видно. Теперь в
 * каждом бою по восемь «гостей» с ботом и по двенадцать с человеком из того,
 * чего на старте нет (startAmmo === 0), — по зерну партии, у обеих сторон
 * одинаково (бой честный, и «Башня дня» у всех одна).
 *
 * Версия правил арсенала — rules.arsenal (arsenalOf): 4 — со стволами мастерской
 * (готова, см. ARSENAL_V); 3 — сейчас (8/12
 * гостей: стволов в реестре стало 41, пять гостей показывали восьмую часть);
 * 2 — 5/8 гостей, всё оружие реестра, двойные ящики (game/crates.js): так
 * доигрываются дуэли правил 7–8 (COMPAT 5–8); 1 —
 * прежние 3/5 гостей из первых LEGACY_WEAPON_COUNT стволов и прежние ящики:
 * так доигрываются дуэли, начатые до COMPAT 5 (net/duel.js duelMatch,
 * правила дуэли ≤ 6) — их патроны и ящики уже в истории ходов.
 *
 * Без Phaser: проверяется в tests/match.mjs. Зовут: GameScene (патроны на
 * старте боя, содержимое ящиков).
 *
 * ИНВАРИАНТ ДЕТЕРМИНИЗМА: battleLoadout считают оба клиента онлайн-боя и
 * дуэли — результат зависит от порядка WEAPONS, startAmmo === 0,
 * NOT_IN_LOADOUT, числа стволов в пуле (count) и subRng(seed, SALT).
 * Менять что-то из этого — значит развести клиентов (истина — снимок
 * патронов в ходе, но повтор будет другим). Первые гости PvP-набора
 * равны набору боя с ботом на том же зерне (и набору правил 2 — его
 * первые пять/восемь те же: пул и порядок вызовов ГПСЧ не менялись).
 */

/** Сколько оружий в арсенале боя с ботом (правила арсенала 3; у правил 2 — пять). */
export const LOADOUT_SIZE = 8;
/**
 * В бою с человеком (онлайн, дуэль по переписке) — двенадцать (у правил 2 — восемь): там нет бота,
 * которого надо щадить, а разнообразие и есть смысл боя с другом.
 */
export const PVP_LOADOUT_SIZE = 12;

/**
 * Текущая версия правил арсенала (rules.arsenal не задан — эта).
 *
 * Правила 4 — готовы, но НЕ включены: как 3, но в пул гостей и ящиков входят
 * стволы мастерской (WORKSHOP_WEAPON_COUNT). Включить — четыре числа разом:
 * здесь 3 → 4, RULES 9 → 10 в server/duels.mjs и COMPAT +1 в src/net/compat.js
 * и server/lib/compat.js. Начатые дуэли доиграются по правилам 3 (net/duel.js).
 */
export const ARSENAL_V = 3;
/** Сколько стволов было в реестре до COMPAT 5: пул арсенала и ящиков правил 1. */
export const LEGACY_WEAPON_COUNT = 25;
/** Не расширять исторические правила 2/3 и их сетевые ящики. */
export const STANDARD_WEAPON_COUNT = 41;
export const WORKSHOP_WEAPON_COUNT = 51;

/**
 * Шансы редкостей в ящике с правил арсенала 2, %: обычное и так есть на
 * старте, поэтому в ящиках чаще редкое и эпическое (было 52/30/14/4 —
 * weapons/index.js WEAPON_RARITY, правила 1).
 */
const CRATE_ODDS = { common: 42, rare: 32, epic: 22, legendary: 4 };

/**
 * Правила арсенала партии: size/pvp — гостей с ботом и с человеком, count
 * — сколько первых стволов реестра идут в арсенал и ящики, double — доля
 * двойных ящиков, odds — шансы редкостей ящика (null — WEAPON_RARITY).
 * @param {object} [rules] match.rules
 * @returns {{v:number, size:number, pvp:number, count:number, double:number, odds:object|null}}
 */
export function arsenalOf(rules) {
  if ((rules?.arsenal ?? ARSENAL_V) < 2) {
    return { v: 1, size: 3, pvp: 5, count: LEGACY_WEAPON_COUNT, double: 0, odds: null };
  }
  const v = rules?.arsenal ?? ARSENAL_V;
  // Ящики у правил 2 и 3 одни; разница — только число гостей на старте
  if (v < 3) return { v: 2, size: 5, pvp: 8, count: STANDARD_WEAPON_COUNT, double: 0.25, odds: CRATE_ODDS };
  return { v, size: LOADOUT_SIZE, pvp: PVP_LOADOUT_SIZE, count: v < 4 ? STANDARD_WEAPON_COUNT : WORKSHOP_WEAPON_COUNT, double: 0.25, odds: CRATE_ODDS };
}

/** Соль генератора: арсенал не должен зависеть от того, сколько случайностей взяла карта. */
const SALT = 7331;

/**
 * Телепорт и батут — не оружие, а ход: в «гостях» они вытесняли бы то,
 * ради чего арсенал и придуман, — новый способ попасть.
 */
const NOT_IN_LOADOUT = new Set(['teleport', 'spring']);

/**
 * Режимы, где арсенал боя есть: быстрый бой, «Башня дня», бой онлайн и
 * дуэль по переписке. Кампания, испытания и «Подъём» строят бой на своих
 * правилах (only, ammo, кривая сложности).
 *
 * По сети арсенал у обоих один — по зерну партии. Патроны едут в снимке
 * хода, и снимок — истина: если у соперника клиент старый (из кэша) и
 * арсенала не знает, после его хода патроны станут как у него, а не
 * разойдутся. Дуэль, начатая до арсенала (rules.loadout === false), идёт
 * по старым правилам до конца: её патроны уже записаны в истории ходов.
 */
export function loadoutApplies(match) {
  if (!match || match.tutorial) return false;
  if (!['quick', 'daily', 'online', 'duel', 'raid'].includes(match.mode)) return false;
  const r = match.rules ?? {};
  if (r.loadout === false) return false;
  // Бой со своим набором оружия — не трогаем
  if (Array.isArray(r.only) || r.ammo || r.enemyAmmo) return false;
  return true;
}

/**
 * Оружия арсенала по зерну: первые size — те же, что при меньшем size на
 * этом зерне, дальше добавляются ещё.
 * @param {number} seed
 * @param {{id:string, startAmmo:number|null}[]} weapons — реестр (WEAPONS)
 * @param {number} [size] сколько гостей
 * @param {number} [count] из скольких первых стволов реестра (правила 1 — LEGACY_WEAPON_COUNT)
 * @returns {string[]} id в порядке реестра
 */
export function battleLoadout(seed, weapons, size = LOADOUT_SIZE, count = weapons.length) {
  const pool = weapons.slice(0, count).filter((w) => w.startAmmo === 0 && !NOT_IN_LOADOUT.has(w.id)).map((w) => w.id);
  const rng = subRng(Number(seed) >>> 0, SALT);
  const picked = [];
  while (picked.length < size && pool.length) {
    picked.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  }
  const order = weapons.map((w) => w.id);
  return picked.sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

/**
 * Патронов на сторону: по одному, слабым редким (крот, миномёт, липучка,
 * перчик, пузырь, вантуз, апперкот — урон меньше полусотни) — по два,
 * иначе их и пробовать незачем.
 */
export function loadoutAmmo(w) {
  return w.rarity === 'rare' && (w.explosion?.damage ?? 0) < 50 ? 2 : 1;
}
