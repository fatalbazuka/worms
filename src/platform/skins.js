/**
 * Скины и коробки игрока (worms.skins.v1): открыть, купить, надеть, выдать.
 *
 * Правила — в core/skins.js, здесь только хранилище: на устройстве и копией
 * в облаке (Telegram и сервер игры, см. cloud.js и store.js). Сведение —
 * mergeSkins: собранное объединяется, коробки — по журналу (ledger.js).
 *
 * Форму JSON читает сервер, поля не переименовывать: players.mjs (skinSql)
 * берёт json_extract($.equipped) — чей скин показать сопернику и в топе,
 * admin.mjs — owned, equipped и boxes, simbots.mjs пишет этот ключ сам.
 * Покупки за звёзды и подарки приходят с сервера (applyServerOwned).
 */
import {
  SKINS, SKIN_BY_ID, DEFAULT_SKIN, BOX_SKINS, normalize, claimBoxes, openBox, equip, mergeSkins, applyOwned,
  addSkin, skinPrice, BOX_MAX,
} from '../core/skins.js';
import { noteLedger, SERVER_ROW } from '../core/ledger.js';
import { deviceId } from './deviceId.js';
import { readJson, writeJson, syncCloud } from './store.js';
import { serverSaveMerged } from './cloud.js';
import { loggedIn } from '../net/server.js';
// Кошелёк — в daily.js (он сам импортирует отсюда коробки: цикл безопасен,
// функции вызываются только по ходу игры, не при загрузке модулей)
import { grantCoins, payCoins } from './daily.js';
import { MISSIONS, loadProgress } from '../campaign/missions.js';
import { ASCENT, chapterCleared } from '../campaign/ascent.js';
import { ascentDone } from './ascent.js';

const STORE_KEY = 'worms.skins.v1';

function load() { return readJson(STORE_KEY, normalize); }
/** Записать; пришедшие и открытые коробки — ещё и в журнал этого устройства. */
function save(state, row = deviceId()) {
  const was = load();
  return writeJson(STORE_KEY, { ...state, led: noteLedger(was.boxes, state.boxes, state.led ?? was.led, row) });
}

/** Подтянуть облачную копию и свести с местной. Зовётся при запуске (sync.js). */
export function syncSkinsCloud() {
  return syncCloud(STORE_KEY, { load, merge: mergeSkins, save: (st) => writeJson(STORE_KEY, st) });
}

/**
 * Применить то, что положено с сервера (покупки за звёзды, подарки).
 * Повторный вызов ничего не добавляет: выданное помнится в paidSeen.
 * Монеты из подарка — сразу в кошелёк.
 *
 * Только в копию, уже сведённую с серверной (cloud.js serverSaveMerged):
 * иначе на новом телефоне подарки ложились в пустую копию (paidSeen 0 —
 * «положить всё»), а свод с серверной брал больше коробок и монет — и
 * открытые коробки и потраченные монеты возвращались. Не сведено — ничего
 * не кладём: выданное лежит на сервере и придёт при следующем вызове.
 * @returns {{boxes:number, coins:number, skins:string[]}} что прибавилось
 */
export function applyServerOwned(owned) {
  if (loggedIn() && !serverSaveMerged()) return { boxes: 0, coins: 0, skins: [] };
  const before = load();
  const res = applyOwned(before, owned);
  if (res.boxes || res.coins || res.skins.length || res.state.paidSeen !== before.paidSeen) save(res.state, SERVER_ROW);
  // Монеты в подарок — в кошелёк (он в daily.js)
  if (res.coins) grantCoins(res.coins, { fromServer: true });
  return { boxes: res.boxes, coins: res.coins, skins: res.skins };
}

export function skinState() { return load(); }

/** Надетый скин: { id, name, sheet }. */
export function equippedSkin() {
  return SKIN_BY_ID[load().equipped] ?? SKIN_BY_ID[DEFAULT_SKIN];
}

export function equipSkin(id) { return save({ ...equip(load(), id), eqAt: Date.now() }); }

/**
 * Открыть коробку. Повтор — монеты назад в кошелёк.
 * @returns {{skin: string|null, dup: boolean, refund: number}}
 */
export function openSkinBox() {
  const res = openBox(load());
  save(res.state);
  if (res.refund) grantCoins(res.refund);
  return { skin: res.skin, dup: res.dup, refund: res.refund };
}

/**
 * Купить скин за монеты.
 * @returns {'ok'|'poor'|'owned'|'locked'}
 */
export function buySkin(id) {
  if (!BOX_SKINS.some((s) => s.id === id)) return 'locked';
  const st = load();
  if (st.owned.includes(id)) return 'owned';
  if (!payCoins(skinPrice(id))) return 'poor';
  save({ ...equip(addSkin(load(), id), id), eqAt: Date.now() });
  return 'ok';
}

/** Добавить коробок (серия дней, покупка за монеты). */
export function grantBoxes(n = 1) {
  const st = load();
  return save({ ...st, boxes: Math.min(BOX_MAX, st.boxes + n) });
}

/** Собраны ли все скины — тогда коробку покупать незачем. */
export function allSkinsOwned() {
  const { owned } = load();
  return BOX_SKINS.every((s) => owned.includes(s.id));
}

/**
 * Выдать коробки за пройденные миссии кампании.
 * @returns {number} сколько коробок выдано сейчас
 */
export function syncCampaignBoxes() {
  // И за «Подъём»: первый бой, дальше через один и последний
  const old = claimBoxes(load(), [...loadProgress()], MISSIONS.map((m) => m.id));
  const up = claimBoxes(old.state, [...ascentDone()], ASCENT.map((m) => m.id));
  const res = { state: up.state, gained: old.gained + up.gained };
  if (res.gained) save(res.state);
  return res.gained;
}

/**
 * Скины за главы «Подъёма» (SKINS с chapter): каждой пройденной главе — её
 * скин, один раз. Задним числом тоже: кто прошёл главу раньше, получит при
 * следующем бое «Подъёма» или открытии карты. Сразу надевает новый.
 * @returns {string[]} id новых скинов
 */
export function grantChapterSkins() {
  const done = ascentDone();
  const st = load();
  const fresh = SKINS.filter((s) => s.chapter && !st.owned.includes(s.id) && chapterCleared(s.chapter, done)).map((s) => s.id);
  if (fresh.length) save({ ...equip(fresh.reduce(addSkin, st), fresh[fresh.length - 1]), eqAt: Date.now() });
  return fresh;
}

/** Награды «Истории» из уже пройденных миссий. Текущий скин не меняется. */
export function grantStorySkins(done) {
  const st = load();
  const fresh = SKINS.filter((s) => s.storyMission && done.has(s.storyMission) && !st.owned.includes(s.id)).map((s) => s.id);
  if (fresh.length) save(fresh.reduce(addSkin, st));
  return fresh;
}
