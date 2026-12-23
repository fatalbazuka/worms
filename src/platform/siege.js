/**
 * Рекорд «Осады» (worms.siege.v1): сколько волн отбито за один забег и
 * сколько чудищ повалено в лучшем — на устройстве и копией в облаке
 * (store.js). Сведение — максимум. Правила — core/siege.js.
 */
import { siegeCoins } from '../core/siege.js';
import { readJson, writeJson, syncCloud } from './store.js';
import { grantCoins } from './daily.js';

const STORE_KEY = 'worms.siege.v1';
const num = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
const clean = (raw) => ({ best: num(raw?.best, 999), kills: num(raw?.kills, 99999), runs: num(raw?.runs, 99999) });

const load = () => readJson(STORE_KEY, clean);
const save = (st) => writeJson(STORE_KEY, st);

export const siegeRecord = load;

/** Забег окончен. Монеты за новые волны — сразу в кошелёк. @returns {{coins:number, record:boolean, best:number}} */
export function recordSiege(waves, kills) {
  const st = load();
  const coins = siegeCoins(waves, st.best);
  save({ best: Math.max(st.best, waves), kills: Math.max(st.kills, kills), runs: st.runs + 1 });
  if (coins) grantCoins(coins);
  return { coins, record: waves > st.best, best: Math.max(st.best, waves) };
}

export function syncSiegeCloud() {
  return syncCloud(STORE_KEY, {
    load,
    merge: (st, raw) => {
      const c = clean(raw);
      return { best: Math.max(st.best, c.best), kills: Math.max(st.kills, c.kills), runs: Math.max(st.runs, c.runs) };
    },
    save,
  });
}
