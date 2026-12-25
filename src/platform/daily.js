/**
 * Кошелёк, задания и серия дней игрока (worms.daily.v1): где лежат и как
 * меняются.
 *
 * Правила — в core/daily.js, здесь только хранилище (на устройстве и копией
 * в облаке: Telegram и сервер игры, см. cloud.js и store.js) и связка со
 * скинами: коробку за серию и купленную коробку кладём к остальным
 * коробкам (skins.js). load() всегда прокатывает день (rollDay): с утра
 * задания новые, даже если со вчера ничего не сохраняли.
 *
 * Сведение — mergeDaily: побеждает более поздний день, монеты — по журналу
 * прихода и расхода каждого устройства (core/ledger.js): save() сам
 * записывает в него разницу. Поля coins и streak читает сервер
 * (server/admin.mjs).
 *
 * Цикл импортов daily.js ↔ skins.js безопасен, пока ни один из них не
 * вызывает функций другого при загрузке модуля.
 */
import {
  normalize, rollDay, addBattle, claimTask, claimStreak, payForBox, hasReward, dayKey, mergeDaily,
  buyFreeze, spendCoins, addProgress, taskWeapon,
} from '../core/daily.js';
import { noteLedger, SERVER_ROW } from '../core/ledger.js';
import { deviceId } from './deviceId.js';
import { readJson, writeJson, syncCloud } from './store.js';
import { grantBoxes, allSkinsOwned } from './skins.js';

const STORE_KEY = 'worms.daily.v1';

function load() { return rollDay(readJson(STORE_KEY, normalize), dayKey()); }
/** Записать; пришедшее и потраченное — ещё и в журнал этого устройства. */
function save(state, row = deviceId()) {
  const was = load();
  return writeJson(STORE_KEY, { ...state, led: noteLedger(was.coins, state.coins, state.led ?? was.led, row) });
}

/** Подтянуть облачную копию кошелька и заданий и свести с местной. */
export function syncDailyCloud() {
  return syncCloud(STORE_KEY, { load, merge: mergeDaily, save: (st) => writeJson(STORE_KEY, rollDay(st, dayKey())) });
}

/** Состояние на сегодня: монеты, задания дня, серия. */
export function dailyState() { return load(); }

export function coins() { return load().coins; }

/** Есть ли что забрать — для точки на вкладке. */
export function rewardWaiting() { return hasReward(load(), dayKey()); }

/** Итог боя. @returns {{coins:number, done:string[]}} */
export function recordBattle(stats, won) {
  const res = addBattle(load(), dayKey(), stats, won);
  save(res.state);
  return { coins: res.coins, done: res.done };
}

/** По ходу боя: добил, утопил, трюк. @returns {string[]} выполненные этим задания */
export function bumpDaily(stats) {
  const res = addProgress(load(), dayKey(), stats);
  if (res.moved) save(res.state);
  return res.done;
}

/** Оружие невыполненного задания дня — его дают в бою с ботом. */
export function dailyWeapon() { return taskWeapon(load(), dayKey()); }

export function claimDailyTask(id) {
  const res = claimTask(load(), dayKey(), id);
  if (res.coins) save(res.state);
  return res.coins;
}

/** Бонус серии. Коробку, если положена, кладём к скинам. */
export function claimDailyStreak() {
  const res = claimStreak(load(), dayKey());
  if (!res.coins) return null;
  save(res.state);
  if (res.box) grantBoxes(1);
  return { coins: res.coins, box: res.box, streak: res.streak, frozen: res.frozen };
}

/** Начислить монеты (звёзды испытаний); fromServer — выданные сервером (core/ledger.js SERVER_ROW). */
export function grantCoins(n, { fromServer = false } = {}) {
  if (!(n > 0)) return;
  const st = load();
  save({ ...st, coins: st.coins + Math.floor(n) }, fromServer ? SERVER_ROW : undefined);
}

/** Купить заморозку серии. @returns {boolean} */
export function buyStreakFreeze() {
  const res = buyFreeze(load());
  if (res.ok) save(res.state);
  return res.ok;
}

/** Списать монеты. @returns {boolean} хватило ли */
export function payCoins(n) {
  const res = spendCoins(load(), n);
  if (res.ok) save(res.state);
  return res.ok;
}

/**
 * Купить коробку за монеты.
 * @returns {'ok'|'poor'|'full'} куплено / не хватает / скины собраны все
 */
export function buyBox() {
  if (allSkinsOwned()) return 'full';
  const res = payForBox(load());
  if (!res.ok) return 'poor';
  save(res.state);
  grantBoxes(1);
  return 'ok';
}
