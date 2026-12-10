/**
 * Прогресс кампании «История» (campaign/story.js) — два хранилища, оба на
 * устройстве и копией в облаке (Telegram и сервер игры, см. store.js;
 * ключи — в server/saves.mjs SAVE_KEYS):
 *   worms.story.v1      — пройденные миссии, МАССИВ id 'cm-N'. Сведение —
 *                         объединение;
 *   worms.storystars.v1 — { stars: {id: 1…3}, chapters: [id глав, за
 *                         которые выдана коробка] }. Сведение — максимум
 *                         звёзд, главы объединяются.
 * (platform/story.js — другое: сторис Telegram.)
 *
 * ЭКСПОРТЫ: storyDone, storyStars, markStory, claimStoryChapterBoxes,
 * syncStoryCloud, syncStoryStarsCloud. Зовут: game/result.js (итог боя),
 * game/story.js («Дальше»), меню «Истории» (scenes/menu), platform/sync.js.
 * Монеты за звёзды — STAR_COINS (как у испытаний и «Подъёма»), начисляет
 * вызывающий; коробки за главы кладёт вызывающий (grantBoxes).
 * Подводный камень: id миссий хранятся — не переименовывать (campaign/story.js).
 */
import { STORY_BY_ID, STORY_CHAPTERS, storyChapterCleared } from '../campaign/story.js';
import { STAR_COINS } from '../campaign/challenges.js';
import { readJson, writeJson, syncCloud } from './store.js';

const DONE_KEY = 'worms.story.v1';
const STARS_KEY = 'worms.storystars.v1';

function cleanDone(raw) {
  return new Set(Array.isArray(raw) ? raw.filter((id) => STORY_BY_ID[id]) : []);
}

function saveDone(done) { writeJson(DONE_KEY, [...done]); }

/** @returns {Set<string>} id пройденных миссий (новый Set на каждый вызов) */
export function storyDone() { return readJson(DONE_KEY, cleanDone); }

function cleanStars(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const stars = {};
  for (const [id, n] of Object.entries(r.stars ?? {})) {
    if (STORY_BY_ID[id]) stars[id] = Math.max(0, Math.min(3, Math.floor(Number(n) || 0)));
  }
  const ids = new Set(STORY_CHAPTERS.map((c) => c.id));
  const chapters = Array.isArray(r.chapters) ? [...new Set(r.chapters.filter((c) => ids.has(c)))] : [];
  return { stars, chapters };
}

function loadStars() { return readJson(STARS_KEY, cleanStars); }
function saveStars(st) { return writeJson(STARS_KEY, st); }

/** @returns {Record<string, number>} лучшие звёзды по миссиям */
export function storyStars() { return loadStars().stars; }

/**
 * Итог миссии: stars > 0 — победа (пройдена, лучшие звёзды). Монеты — за
 * новые звёзды (STAR_COINS каждая), начисляет вызывающий.
 * @returns {{first:boolean, gained:number, coins:number}}
 */
export function markStory(id, stars) {
  const out = { first: false, gained: 0, coins: 0 };
  if (!STORY_BY_ID[id] || !(stars > 0)) return out;
  const done = storyDone();
  if (!done.has(id)) { done.add(id); saveDone(done); out.first = true; }
  const st = loadStars();
  const was = st.stars[id] ?? 0;
  const n = Math.min(3, Math.floor(stars));
  if (n > was) {
    st.stars[id] = n;
    saveStars(st);
    out.gained = n - was;
    out.coins = out.gained * STAR_COINS;
  }
  return out;
}

/**
 * Главы, пройденные целиком, за которые коробка ещё не выдана, — отметить
 * выданными. @returns {string[]} id глав (коробки кладёт вызывающий)
 */
export function claimStoryChapterBoxes() {
  const done = storyDone();
  const st = loadStars();
  const fresh = STORY_CHAPTERS.filter((c) => !st.chapters.includes(c.id) && storyChapterCleared(done, c.id)).map((c) => c.id);
  if (fresh.length) saveStars({ ...st, chapters: [...st.chapters, ...fresh] });
  return fresh;
}

/** Облачная копия пройденного: объединение. */
export function syncStoryCloud() {
  return syncCloud(DONE_KEY, {
    load: storyDone,
    merge: (done, raw) => { for (const id of cleanDone(raw)) done.add(id); return done; },
    save: saveDone,
  });
}

/** Облачная копия звёзд: лучшее из двух, главы — объединение. */
export function syncStoryStarsCloud() {
  return syncCloud(STARS_KEY, {
    load: loadStars,
    merge: (st, raw) => {
      const c = cleanStars(raw);
      for (const [id, n] of Object.entries(c.stars)) st.stars[id] = Math.max(st.stars[id] ?? 0, n);
      st.chapters = [...new Set([...st.chapters, ...c.chapters])];
      return st;
    },
    save: saveStars,
  });
}
