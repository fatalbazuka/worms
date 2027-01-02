/**
 * Украшения игрока (worms.cosmetics.v1): что куплено и что надето (трос,
 * след, могила) — на устройстве и копией в облаке (Telegram и сервер игры,
 * см. store.js). Правила и каталог — core/cosmetics.js, монеты —
 * platform/daily.js. Сведение — mergeCos (core/cosmetics.js): собранное
 * объединяется.
 */
import { normalizeCos, mergeCos, buyCos, equipCos, item } from '../core/cosmetics.js';
import { readJson, writeJson, syncCloud } from './store.js';
import { coins, payCoins } from './daily.js';

const STORE_KEY = 'worms.cosmetics.v1';

function load() { return readJson(STORE_KEY, normalizeCos); }
function save(st) { return writeJson(STORE_KEY, st); }

export function cosState() { return load(); }

/** Что надето: { rope, trail, grave }. */
export function myCosmetics() { return load().equipped; }

/** Купить и сразу надеть. @returns {'ok'|'poor'|'owned'} */
export function buyCosmetic(kind, id) {
  const st = load();
  if (st.owned[kind]?.includes(id)) return 'owned';
  const res = buyCos(st, kind, id, coins());
  if (!res.ok) return 'poor';
  if (!payCoins(res.price)) return 'poor';
  save({ ...res.state, eqAt: Date.now() });
  return 'ok';
}

/**
 * Подарить вещь (награда за уровень): в собранные, но не надевать — что
 * носить, игрок решает сам. @returns {boolean} false — уже была или нет такой
 */
export function grantCosmetic(kind, id) {
  const st = load();
  if (!item(kind, id) || st.owned[kind]?.includes(id)) return false;
  save({ ...st, owned: { ...st.owned, [kind]: [...st.owned[kind], id] } });
  return true;
}

export function equipCosmetic(kind, id) {
  save({ ...equipCos(load(), kind, id), eqAt: Date.now() });
}

/** Подтянуть облачную копию и свести с местной. */
export function syncCosmeticsCloud() {
  return syncCloud(STORE_KEY, { load, merge: mergeCos, save });
}
