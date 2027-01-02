/**
 * Скины бойца и коробки с ними — правила без хранилища и без сцены.
 *
 * Скин — это другой лист тех же шестнадцати кадров (tools/build_smiley.py):
 * меняется только внешность, на бой он не влияет.
 *
 * В игре всё — за монеты; за звёзды Telegram коробки и скины продаёт
 * сервер (server/shop.mjs), а сюда они приходят через applyOwned:
 *   • скин можно купить напрямую — цена по редкости (RARITY[*].price);
 *   • коробка — гача: сначала по шансам (RARITY[*].odds, видны игроку)
 *     выпадает редкость, потом любой скин этой редкости. Повтор не
 *     пропадает: за него возвращаются монеты (RARITY[*].dup), тем больше,
 *     чем реже скин.
 * Коробки ещё дают за кампанию: за первую миссию сразу, чтобы игрок
 * увидел, как это работает, дальше через одну и за последнюю.
 *
 * Состояние: { owned: [id], equipped: id, boxes: N, claimed: [id миссий и
 * боёв, за которые коробка выдана], paidSeen: сколько коробок с сервера
 * уже положено, coinsSeen: сколько монет-подарков с сервера уже положено }.
 * Все функции чистые — берут состояние, возвращают новое; где оно лежит,
 * решает platform/skins.js (worms.skins.v1, облако, сервер). Так правила
 * проверяются тестом без браузера. Чистый модуль: без Phaser, DOM и
 * хранилища.
 *
 * Зовут: platform/skins.js, core/assets.js (листы SKINS → SHEETS),
 * core/achievements.js (SKINS.length), MenuScene, GameScene (rivalSkin),
 * tests/match.mjs.
 *
 * ИНВАРИАНТЫ: id скинов хранятся и повторены в server/shop.mjs SKIN_NAMES
 * (сверяет tests/match.mjs); sheet — имя файла листа и ключ SHEETS; шансы
 * RARITY показываются игроку; порядок SKINS — часть rivalSkin(seed).
 * name и RARITY[*].name — ключи перевода.
 * Подводные камни: normalize/emptyState совпадают по имени с daily.js;
 * коробки сводятся журналом прихода и расхода (core/ledger.js), старые
 * копии без журнала — по большему числу.
 */

import { cleanLedger, mergeLedger } from './ledger.js';

export const DEFAULT_SKIN = 'classic';

/** Больше коробок не копится: лишние ждут на сервере, пока не откроешь. */
export const BOX_MAX = 99;

/**
 * Редкость: odds — шанс в коробке, %; price — цена напрямую, монет;
 * dup — сколько монет вернётся, если из коробки выпал уже собранный.
 */
export const RARITY = {
  common: { name: 'обычный', odds: 60, price: 800, dup: 160, color: '#c8d2e0' },
  rare: { name: 'редкий', odds: 27, price: 1800, dup: 400, color: '#6fb7ff' },
  epic: { name: 'эпический', odds: 10, price: 3600, dup: 900, color: '#c58bff' },
  legendary: { name: 'легендарный', odds: 3, price: 7000, dup: 1800, color: '#ffb347' },
};
export const RARITY_ORDER = ['common', 'rare', 'epic', 'legendary'];

/** Цена скина за монеты (классический бесплатный — 0). */
export function skinPrice(id) {
  const s = SKIN_BY_ID[id];
  if (!s || s.id === DEFAULT_SKIN || s.chapter || s.storyMission || s.promo) return 0;   // за главу и по промокоду — не продаётся
  return RARITY[s.rarity]?.price ?? 0;
}

export const SKINS = [
  { id: 'classic', name: 'Смайлик', sheet: 'smiley', rarity: 'common' },
  { id: 'ice', name: 'Ледышка', sheet: 'skin_ice', rarity: 'rare' },
  { id: 'alien', name: 'Пришелец', sheet: 'skin_alien', rarity: 'common' },
  { id: 'toxic', name: 'Токсик', sheet: 'skin_toxic', rarity: 'rare' },
  { id: 'pumpkin', name: 'Тыква', sheet: 'skin_pumpkin', rarity: 'common' },
  { id: 'rage', name: 'Злюка', sheet: 'skin_rage', rarity: 'common' },
  { id: 'devil', name: 'Чертёнок', sheet: 'skin_devil', rarity: 'epic' },
  { id: 'clown', name: 'Клоун', sheet: 'skin_clown', rarity: 'epic' },
  { id: 'cool', name: 'Крутой', sheet: 'skin_cool', rarity: 'common' },
  { id: 'nerd', name: 'Ботаник', sheet: 'skin_nerd', rarity: 'common' },
  { id: 'sleepy', name: 'Соня', sheet: 'skin_sleepy', rarity: 'common' },
  { id: 'ninja', name: 'Ниндзя', sheet: 'skin_ninja', rarity: 'common' },
  { id: 'pirate', name: 'Пират', sheet: 'skin_pirate', rarity: 'common' },
  { id: 'robot', name: 'Робот', sheet: 'skin_robot', rarity: 'common' },
  { id: 'astro', name: 'Космонавт', sheet: 'skin_astro', rarity: 'epic' },
  { id: 'king', name: 'Король', sheet: 'skin_king', rarity: 'legendary' },
  { id: 'rainbow', name: 'Радуга', sheet: 'skin_rainbow', rarity: 'legendary' },
  { id: 'detective', name: 'Детектив', sheet: 'skin_detective', rarity: 'common' },
  { id: 'chef', name: 'Шеф', sheet: 'skin_chef', rarity: 'rare' },
  { id: 'bubblegum', name: 'Жвачка', sheet: 'skin_bubblegum', rarity: 'rare' },
  { id: 'zipper', name: 'Молния', sheet: 'skin_zipper', rarity: 'rare' },
  { id: 'knight', name: 'Рыцарь', sheet: 'skin_knight', rarity: 'epic' },
  { id: 'bomb', name: 'Бомба', sheet: 'skin_bomb', rarity: 'epic' },
  { id: 'beardo', name: 'Бородач', sheet: 'skin_beardo', rarity: 'legendary' },
  { id: 'poophead', name: 'Какашка', sheet: 'skin_poophead', rarity: 'legendary' },
  // За главы «Подъёма»: chapter — id главы (campaign/ascent.js CHAPTERS). Не в
  // коробках и не продаются — выдаются за прохождение главы
  // (platform/skins.js grantChapterSkins). Сервер знает их в CHAPTER_SKIN_IDS
  { id: 'frostdandy', name: 'Модник', sheet: 'skin_frostdandy', rarity: 'legendary', chapter: 'glacier' },
  { id: 'hothead', name: 'Огнеголовый', sheet: 'skin_hothead', rarity: 'legendary', chapter: 'crater' },
  { id: 'rocketeer', name: 'Ракетчик', sheet: 'skin_rocketeer', rarity: 'legendary', chapter: 'space' },
  // Только по промокоду (promo): не в коробках и не продаётся. Код заводит
  // миграция или админ (/newpromo КОД скин=id); сервер знает их в PROMO_SKIN_IDS
  { id: 'penguin', name: 'Шкипер', sheet: 'skin_penguin', rarity: 'legendary', promo: true },
  { id: 'foundry_furnace', name: 'Жарик', sheet: 'skin_foundry_furnace', rarity: 'legendary', storyMission: 'cm-13' },
  { id: 'foundry_bell', name: 'Бряк', sheet: 'skin_foundry_bell', rarity: 'legendary', storyMission: 'cm-14' },
  { id: 'foundry_magnet', name: 'Полюс', sheet: 'skin_foundry_magnet', rarity: 'legendary', storyMission: 'cm-15' },
  { id: 'foundry_ice_crown', name: 'Иней', sheet: 'skin_foundry_ice_crown', rarity: 'legendary', storyMission: 'cm-16' },
  { id: 'foundry_eclipse', name: 'Лунчик', sheet: 'skin_foundry_eclipse', rarity: 'legendary', storyMission: 'cm-17' },
  { id: 'fair_mole', name: 'Кротыш', sheet: 'skin_fair_mole', rarity: 'legendary', storyMission: 'cm-18' },
  { id: 'fair_mirror', name: 'Блик', sheet: 'skin_fair_mirror', rarity: 'legendary', storyMission: 'cm-19' },
  { id: 'fair_flame', name: 'Огонёк', sheet: 'skin_fair_flame', rarity: 'legendary', storyMission: 'cm-20' },
  { id: 'fair_puppet', name: 'Ниточка', sheet: 'skin_fair_puppet', rarity: 'legendary', storyMission: 'cm-21' },
  { id: 'winter_snow', name: 'Снежок', sheet: 'skin_winter_snow', rarity: 'legendary', storyMission: 'cm-22' },
  { id: 'winter_nut', name: 'Орешек', sheet: 'skin_winter_nut', rarity: 'legendary', storyMission: 'cm-23' },
  { id: 'winter_tree', name: 'Ёлочка', sheet: 'skin_winter_tree', rarity: 'legendary', storyMission: 'cm-25' },
  { id: 'winter_frost', name: 'Морозец', sheet: 'skin_winter_frost', rarity: 'legendary', storyMission: 'cm-26' },
];

/** Что может выпасть из коробки: все, кроме стартового, скинов за главы и по промокоду. */
export const BOX_SKINS = SKINS.filter((s) => s.id !== DEFAULT_SKIN && !s.chapter && !s.storyMission && !s.promo);

export const SKIN_BY_ID = Object.fromEntries(SKINS.map((s) => [s.id, s]));

/** Новый игрок: только стартовый скин, коробок нет. */
export function emptyState() {
  // paidSeen — сколько коробок с сервера (куплено + подарено) уже положено
  // coinsSeen — сколько монет-подарков от админа уже положено в кошелёк
  return { owned: [DEFAULT_SKIN], equipped: DEFAULT_SKIN, boxes: 0, claimed: [], paidSeen: 0, coinsSeen: 0 };
}

/** Привести что угодно из хранилища к правильному состоянию. */
export function normalize(raw) {
  const st = emptyState();
  if (!raw || typeof raw !== 'object') return st;
  const owned = Array.isArray(raw.owned) ? raw.owned.filter((id) => SKIN_BY_ID[id]) : [];
  st.owned = [...new Set([DEFAULT_SKIN, ...owned])];
  st.equipped = st.owned.includes(raw.equipped) ? raw.equipped : DEFAULT_SKIN;
  st.boxes = Math.max(0, Math.min(BOX_MAX, Math.floor(Number(raw.boxes) || 0)));
  const led = cleanLedger(raw.led);
  if (led) st.led = led;
  st.claimed = Array.isArray(raw.claimed) ? [...new Set(raw.claimed.map(String))] : [];
  st.paidSeen = Math.max(0, Math.floor(Number(raw.paidSeen) || 0));
  st.coinsSeen = Math.max(0, Math.floor(Number(raw.coinsSeen) || 0));
  if (raw.eqAt > 0) st.eqAt = Number(raw.eqAt);   // когда надел сам (platform/skins.js equipSkin)
  return st;
}

/**
 * Что надето после свода двух копий: выбранное позже. У старых записей времени
 * нет — тогда не стандартное (на новом устройстве «надет» смайлик, которого никто
 * не выбирал, и он снимал скин и на сервере), а из двух своих — с этого устройства.
 */
export function laterWorn(mine, theirs, mineAt = 0, theirsAt = 0, def = DEFAULT_SKIN) {
  if (mineAt !== theirsAt) return mineAt > theirsAt ? mine : theirs;
  return mine === def ? theirs : mine;
}

/**
 * Свести две копии (устройство и облако Telegram): собранное — объединяем,
 * коробки — по журналу (ledger.js), остальные счётчики — берём больший. Так ни одна копия не теряет того, что есть в
 * другой; надетый — laterWorn.
 */
export function mergeSkins(a, b) {
  const x = normalize(a), y = normalize(b);
  const owned = [...new Set([...x.owned, ...y.owned])];
  const { value, led } = mergeLedger(x.boxes, x.led, y.boxes, y.led);
  return normalize({
    led,
    owned,
    equipped: laterWorn(x.equipped, y.equipped, x.eqAt, y.eqAt),
    eqAt: Math.max(x.eqAt ?? 0, y.eqAt ?? 0),
    boxes: value,
    claimed: [...new Set([...x.claimed, ...y.claimed])],
    paidSeen: Math.max(x.paidSeen, y.paidSeen),
    coinsSeen: Math.max(x.coinsSeen, y.coinsSeen),
  });
}

/**
 * Применить то, что положено с сервера: коробки — разницей с уже
 * положенными (paidSeen), купленные скины — в собранные. Повторный вызов
 * ничего не добавляет. Не влезло в BOX_MAX — не отмечаем положенным:
 * остаток придёт, когда откроешь имеющиеся.
 * @returns {{state, boxes:number, skins:string[]}} что прибавилось
 */
export function applyOwned(state, owned) {
  const total = Math.max(0, Math.floor(Number(owned?.boxes) || 0));
  const add = Math.max(0, Math.min(total - state.paidSeen, BOX_MAX - state.boxes));
  const coinsTotal = Math.max(0, Math.floor(Number(owned?.coins) || 0));
  const coins = Math.max(0, coinsTotal - (state.coinsSeen ?? 0));
  const newSkins = (owned?.skins ?? []).filter((id) => SKIN_BY_ID[id] && !state.owned.includes(id));
  if (!add && !coins && !newSkins.length) return { state, boxes: 0, coins: 0, skins: [] };
  return {
    state: {
      ...state,
      boxes: state.boxes + add,
      paidSeen: state.paidSeen + add,
      coinsSeen: Math.max(state.coinsSeen ?? 0, coinsTotal),
      owned: [...state.owned, ...newSkins],
    },
    boxes: add,
    coins,
    skins: newSkins,
  };
}

/** За какие миссии дают коробку: первая, дальше через одну и последняя. */
export function rewardMissions(missionIds) {
  const last = missionIds.length - 1;
  return missionIds.filter((_, i) => i % 2 === 0 || i === last);
}

/**
 * Выдать коробки за пройденные миссии, за которые их ещё не выдавали.
 * Вызывается и сразу после победы, и при входе в меню — так коробки
 * получают и те, кто прошёл миссии до появления скинов.
 */
export function claimBoxes(state, doneIds, missionIds) {
  const done = new Set(doneIds);
  const fresh = rewardMissions(missionIds)
    .filter((id) => done.has(id) && !state.claimed.includes(id));
  if (!fresh.length) return { state, gained: 0 };
  return {
    state: { ...state, boxes: state.boxes + fresh.length, claimed: [...state.claimed, ...fresh] },
    gained: fresh.length,
  };
}

/**
 * Открыть коробку: редкость по шансам RARITY, потом любой скин этой
 * редкости (кроме стартового). Повтор возможен: тогда dup: true и refund —
 * монеты RARITY[*].dup (их кладёт вызывающий). Коробка тратится всегда;
 * «все собраны — не открывать» проверяет platform/daily.js (allSkinsOwned).
 * rnd — источник случайности (тесты подставляют свой).
 * @returns {{state, skin:string|null, dup:boolean, refund:number}}
 */
export function openBox(state, rnd = Math.random) {
  if (state.boxes <= 0) return { state, skin: null, dup: false, refund: 0 };
  // Редкость — по шансам; если такой редкости скинов нет, берём обычную
  let r = rnd() * RARITY_ORDER.reduce((a, k) => a + RARITY[k].odds, 0);
  let rarity = 'common';
  for (const k of RARITY_ORDER) {
    r -= RARITY[k].odds;
    if (r < 0) { rarity = k; break; }
  }
  const same = BOX_SKINS.filter((s) => s.rarity === rarity);
  const pool = same.length ? same : BOX_SKINS;
  const skin = pool[Math.min(Math.floor(rnd() * pool.length), pool.length - 1)];
  const dup = state.owned.includes(skin.id);
  return {
    state: { ...state, boxes: state.boxes - 1, owned: dup ? state.owned : [...state.owned, skin.id] },
    skin: skin.id,
    dup,
    refund: dup ? RARITY[skin.rarity].dup : 0,
  };
}

/** Купить скин напрямую (монеты списывает вызывающий). */
export function addSkin(state, id) {
  if (!SKIN_BY_ID[id] || state.owned.includes(id)) return state;
  return { ...state, owned: [...state.owned, id] };
}

/** Надеть скин — только свой. */
export function equip(state, id) {
  return state.owned.includes(id) ? { ...state, equipped: id } : state;
}

/**
 * Скин соперника, когда свой он не прислал (бот, сосед по телефону):
 * любой, кроме скина игрока, — один и тот же для данного зерна партии.
 */
export function rivalSkin(seed, team, mine = DEFAULT_SKIN) {
  const pool = SKINS.filter((s) => s.id !== mine && !s.storyMission);
  return pool[((seed >>> 0) + team * 7) % pool.length].id;
}
