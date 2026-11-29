/**
 * Звёзды испытаний игрока (worms.challenges.v1): лучшее по каждому id, на
 * устройстве и копией в облаке (Telegram и сервер игры, см. store.js).
 * Правила — в campaign/challenges.js; монеты за новые звёзды начисляет
 * вызывающий. Сведение — максимум по каждому id.
 *
 * challengeStars().first (испытание «Первый выстрел») — признак «прошёл
 * обучение» для onboard.js и path.js.
 */
import { CHALLENGE_BY_ID, recordStars } from '../campaign/challenges.js';
import { readJson, writeJson, syncCloud } from './store.js';

const STORE_KEY = 'worms.challenges.v1';

function clean(raw) {
  const out = {};
  if (raw && typeof raw === 'object') {
    for (const [id, n] of Object.entries(raw)) {
      if (CHALLENGE_BY_ID[id]) out[id] = Math.max(0, Math.min(3, Math.floor(Number(n) || 0)));
    }
  }
  return out;
}

function load() { return readJson(STORE_KEY, clean); }
function save(best) { return writeJson(STORE_KEY, best); }

export function challengeStars() { return load(); }

/** Итог испытания. @returns {{gained:number, coins:number}} */
export function saveChallenge(id, stars) {
  const res = recordStars(load(), id, stars);
  if (res.gained) save(res.best);
  return { gained: res.gained, coins: res.coins };
}

/** Облачная копия: лучшее из двух. */
export function syncChallengesCloud() {
  return syncCloud(STORE_KEY, {
    load,
    merge: (best, raw) => {
      for (const [id, n] of Object.entries(clean(raw))) best[id] = Math.max(best[id] ?? 0, n);
      return best;
    },
    save,
  });
}
