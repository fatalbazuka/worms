/**
 * Первые шаги новичка: куда ведёт большая «Играть», пока игрок осваивается.
 *
 *   tutorial — ещё ни разу не стрелял: «Играть» запускает испытание
 *              «Первый выстрел» (мишень стоит, ветра нет);
 *   rookie   — стрелять умеет, но ещё не побеждал: бой с ботом «Новичок»;
 *   free     — победил хоть раз или сам выбрал бота: обычный выбор
 *              (по умолчанию «Боец»).
 *
 * Сильный бот в первом же бою — верный проигрыш и закрытая вкладка. Стадия
 * считается из того, что уже лежит на устройстве: звёзд испытаний, счётчика
 * выстрелов из рогатки и отметки о победе. Кто играл до этого правила,
 * обучение заново не проходит: выстрелы из рогатки у него уже есть. А на
 * новом устройстве (иконка на телефоне — для игры отдельное хранилище)
 * бывалого видно по прогрессу аккаунта: победы, пройденные миссии, опыт.
 *
 * Своё — worms.onboard.v1 {won, done, skip, box, live, guided, lesson}: на
 * устройстве и копией в облаке (store.js); свод — любая отметка остаётся,
 * урок — больший. Читает и чужие ключи: 'worms.slingUses' (пишет GameScene) и
 * 'worms.play.v1' (выбор бота, пишет MenuScene; тесты ставят его, чтобы
 * пропустить обучение).
 */
import { challengeStars } from './challenges.js';
import { storyDone } from './storyProgress.js';
import { ascentDone } from './ascent.js';
import { levelState } from './levels.js';
import { player } from './player.js';
import { readJson, writeJson, syncCloud } from './store.js';

/** Сколько уроков в обучении (src/ui/Coach.js LESSONS). */
export const LESSON_COUNT = 4;

const KEY = 'worms.onboard.v1';
const PLAY_KEY = 'worms.play.v1';

const clean = (raw) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {});
const read = () => readJson(KEY, clean);
const write = (st) => writeJson(KEY, st);

function merge(a, b) {
  const out = { ...clean(b), ...a };
  const lesson = Math.max(Number(a.lesson) || 1, Number(clean(b).lesson) || 1);
  if (lesson > 1) out.lesson = lesson;
  return out;
}

/** Свести отметки обучения с облаком (sync.js). */
export function syncOnboardCloud() { return syncCloud(KEY, { load: read, merge, save: write }); }

function num(key) {
  try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; }
}

function hasPlayChoice() {
  try { return localStorage.getItem(PLAY_KEY) !== null; } catch { return false; }
}

/** @returns {'tutorial'|'rookie'|'free'} */
export function onboardStage() {
  if (hasPlayChoice() || read().won || (player().wins ?? 0) > 0 || storyDone().size || ascentDone().size) return 'free';
  const st = read();
  if (st.skip) return 'rookie';
  // Уроки начаты, но не закончены (lesson 2 и дальше без done) — обучение
  // продолжается, даже если звезда «Первого выстрела» уже есть: мишень
  // можно добить и на первом уроке
  // (до поля done третий урок считался пройденным по звезде — так и читаем старые записи)
  const first = (challengeStars().first ?? 0) > 0;
  if ((st.lesson ?? 1) >= 2) return st.done || (st.lesson >= 3 && first && !st.guided) ? 'rookie' : 'tutorial';
  const shot = first || num('worms.slingUses') >= 2 || levelState().xp > 0;
  return shot ? 'rookie' : 'tutorial';
}

/** Какой урок обучения следующий: 1…LESSON_COUNT (src/ui/Coach.js). */
export function tutorialLesson() {
  const n = Number(read().lesson) || 1;
  return Math.min(LESSON_COUNT, Math.max(1, n));
}

/** Урок пройден — следующий раз начинать с n (назад не откатывается). */
export function markLesson(n) {
  const st = read();
  if ((st.lesson ?? 1) >= n) return;
  write({ ...st, lesson: Math.min(LESSON_COUNT, n), guided: 1 });
}

/** Последний урок пройден (или обучение без уроков — на компьютере). */
export function markTutorialDone() {
  const st = read();
  if (st.done) return;
  write({ ...st, done: 1 });
}

/**
 * Обучение пропущено и так и не пройдено: «Путь новичка» зовёт пройти его
 * (за него коробка), а не открыть коробку, которой нет.
 */
export function tutorialSkipped() {
  const st = read();
  return Boolean(st.skip) && !st.done && !(challengeStars().first > 0);
}

/**
 * Первый бой по вызову: ни разу не играл и обучения не видел — показать
 * подсказки по шагам прямо в этом бою (Coach, режим live). Один раз.
 */
export function needsLiveGuide() {
  return onboardStage() === 'tutorial' && !read().live && (read().lesson ?? 1) < 2;
}

/** Подсказки первого боя показаны (или закрыты) — больше не нужны. */
export function markLiveGuide() {
  write({ ...read(), live: 1 });
}

/** «Пропустить» в обучении: больше его не предлагать. */
export function skipTutorial() {
  write({ ...read(), skip: 1 });
}

/** Первая победа над ботом или человеком — дальше обычный выбор. */
export function markWon() {
  const st = read();
  if (st.won) return;
  write({ ...st, won: 1 });
}

/** Новичок: ещё ни разу не победил по-настоящему — меню без лишних окон и точек. */
export function isNewbie() { return onboardStage() !== 'free'; }

/** Награда за обучение — один раз на аккаунт. @returns {boolean} выдать ли сейчас */
export function claimTutorialBox() {
  const st = read();
  if (st.box) return false;
  write({ ...st, box: 1 });
  return Boolean(read().box);   // инкогнито без хранилища — без награды: выдавалась бы каждый раз
}
