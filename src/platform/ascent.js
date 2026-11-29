/**
 * Кампания «Подъём» игрока — два хранилища в одном файле, оба на
 * устройстве и копией в облаке (Telegram и сервер игры, см. store.js):
 *   worms.ascent.v1      — пройденные бои, МАССИВ id. Навсегда массив: так
 *                          его читают старые клиенты и server/admin.mjs
 *                          (ascent.length). Сведение — объединение;
 *   worms.ascentstars.v1 — звёзды боёв и главы, за которые выдана коробка.
 *                          Сведение — максимум звёзд, главы объединяются.
 * Правила и сами бои — campaign/ascent.js, монеты за звёзды — STAR_COINS
 * из campaign/challenges.js (начисляет вызывающий).
 */
import { ASCENT_BY_ID, CHAPTERS, chapterCleared } from '../campaign/ascent.js';
import { STAR_COINS } from '../campaign/challenges.js';
import { readJson, writeJson, syncCloud } from './store.js';

const STORE_KEY = 'worms.ascent.v1';

function clean(raw) {
  return new Set(Array.isArray(raw) ? raw.filter((id) => ASCENT_BY_ID[id]) : []);
}

/** На устройство и в облака — массивом (см. заголовок). */
function save(done) { writeJson(STORE_KEY, [...done]); }

/** @returns {Set<string>} id пройденных боёв (новый Set на каждый вызов) */
export function ascentDone() { return readJson(STORE_KEY, clean); }

export function markAscentDone(id) {
  const done = ascentDone();
  if (done.has(id) || !ASCENT_BY_ID[id]) return false;
  done.add(id);
  save(done);
  return true;
}

/** Облачная копия: объединение пройденного. */
export function syncAscentCloud() {
  return syncCloud(STORE_KEY, {
    load: ascentDone,
    merge: (done, raw) => { for (const id of clean(raw)) done.add(id); return done; },
    save,
  });
}

// ------------------------------------------------- звёзды и главы

/**
 * Звёзды боёв и главы, за которые выдана коробка, — отдельным ключом:
 * старые версии игры читают worms.ascent.v1 как список и другой формат
 * там бы не поняли. { stars: { id: 1…3 }, chapters: [id глав] }.
 */
const STARS_KEY = 'worms.ascentstars.v1';

function cleanStars(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const stars = {};
  for (const [id, n] of Object.entries(r.stars ?? {})) {
    if (ASCENT_BY_ID[id]) stars[id] = Math.max(0, Math.min(3, Math.floor(Number(n) || 0)));
  }
  const ids = new Set(CHAPTERS.map((c) => c.id));
  const chapters = Array.isArray(r.chapters) ? [...new Set(r.chapters.filter((c) => ids.has(c)))] : [];
  return { stars, chapters };
}

function loadStars() { return readJson(STARS_KEY, cleanStars); }
function saveStars(st) { return writeJson(STARS_KEY, st); }

/** @returns {Record<string, number>} лучшие звёзды по боям */
export function ascentStars() { return loadStars().stars; }

/**
 * Итог боя: лучшее — в память, монеты — за новые звёзды (как у испытаний).
 * @returns {{gained:number, coins:number}}
 */
export function saveAscentStars(id, stars) {
  const st = loadStars();
  const was = st.stars[id] ?? 0;
  if (stars <= was || !ASCENT_BY_ID[id]) return { gained: 0, coins: 0 };
  st.stars[id] = stars;
  saveStars(st);
  return { gained: stars - was, coins: (stars - was) * STAR_COINS };
}

/**
 * Главы, пройденные целиком, за которые коробка ещё не выдана, — отметить
 * выданными. Задним числом тоже: кто прошёл главу до появления наград,
 * получит их при первом открытии карты. Коробки кладёт вызывающий.
 * @returns {string[]} id глав
 */
export function claimChapterBoxes() {
  const done = ascentDone();
  const st = loadStars();
  const fresh = CHAPTERS.filter((c) => !st.chapters.includes(c.id) && chapterCleared(c.id, done)).map((c) => c.id);
  if (fresh.length) saveStars({ ...st, chapters: [...st.chapters, ...fresh] });
  return fresh;
}

/** Облачная копия звёзд: лучшее из двух, главы — объединение. */
export function syncAscentStarsCloud() {
  return syncCloud(STARS_KEY, { load: loadStars, merge: mergeStars, save: saveStars });
}

function mergeStars(st, raw) {
  const c = cleanStars(raw);
  for (const [id, n] of Object.entries(c.stars)) st.stars[id] = Math.max(st.stars[id] ?? 0, n);
  st.chapters = [...new Set([...st.chapters, ...c.chapters])];
  return st;
}
