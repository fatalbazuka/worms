/**
 * ЗАГЛУШКА — заменит ветка feat/story-game.
 *
 * Прогресс «Кампании» на устройстве: пройденные бои (worms.story.v1,
 * массив id) и звёзды (worms.storystars.v1, {id: 1…3}). Только localStorage,
 * без облака: настоящее хранилище с облачной копией — в feat/story-game.
 * (Не platform/story.js: там сторис Telegram.)
 *
 * ЭКСПОРТЫ (контракт): storyDone() → Set, storyStars() → {id: n},
 * markStory(id, stars). Зовут: menu/story.js, menu/root.js, бой (позже).
 */
import { STORY_BY_ID } from '../campaign/story.js';

const DONE_KEY = 'worms.story.v1';
const STARS_KEY = 'worms.storystars.v1';

function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback; } catch { return fallback; }
}

function write(key, v) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* инкогнито */ }
}

/** @returns {Set<string>} id пройденных боёв */
export function storyDone() {
  const raw = read(DONE_KEY, []);
  return new Set(Array.isArray(raw) ? raw.filter((id) => STORY_BY_ID[id]) : []);
}

/** @returns {Object<string, number>} лучшие звёзды боёв (1…3) */
export function storyStars() {
  const raw = read(STARS_KEY, {});
  const out = {};
  for (const [id, n] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
    const k = Math.max(0, Math.min(3, Math.floor(Number(n) || 0)));
    if (STORY_BY_ID[id] && k) out[id] = k;
  }
  return out;
}

/** Бой пройден со stars звёздами: запомнить, звёзды — лучшие. */
export function markStory(id, stars) {
  if (!STORY_BY_ID[id]) return;
  const done = storyDone();
  done.add(id);
  write(DONE_KEY, [...done]);
  const st = storyStars();
  st[id] = Math.max(st[id] ?? 0, Math.max(1, Math.min(3, stars | 0)));
  write(STARS_KEY, st);
}
