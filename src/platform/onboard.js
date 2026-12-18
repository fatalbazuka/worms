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
 * обучение заново не проходит: выстрелы из рогатки у него уже есть.
 *
 * Своё — worms.onboard.v1 (won, box), только на устройстве: в облако не
 * уходит. Читает и чужие ключи: 'worms.slingUses' (пишет GameScene) и
 * 'worms.play.v1' (выбор бота, пишет MenuScene; тесты ставят его, чтобы
 * пропустить обучение).
 */
import { challengeStars } from './challenges.js';

const KEY = 'worms.onboard.v1';
const PLAY_KEY = 'worms.play.v1';

function read() {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') || {}; } catch { return {}; }
}

function num(key) {
  try { return Number(localStorage.getItem(key)) || 0; } catch { return 0; }
}

function hasPlayChoice() {
  try { return localStorage.getItem(PLAY_KEY) !== null; } catch { return false; }
}

/** @returns {'tutorial'|'rookie'|'free'} */
export function onboardStage() {
  if (hasPlayChoice() || read().won) return 'free';
  const st = read();
  // Уроки пройдены до третьего или пропущены — обучение больше не предлагаем
  const shot = (challengeStars().first ?? 0) > 0 || st.skip || (st.lesson ?? 1) < 2 && num('worms.slingUses') >= 2;
  return shot ? 'rookie' : 'tutorial';
}

/** Какой урок обучения следующий: 1…3 (src/ui/Coach.js). */
export function tutorialLesson() {
  const n = Number(read().lesson) || 1;
  return Math.min(3, Math.max(1, n));
}

/** Урок пройден — следующий раз начинать с n (назад не откатывается). */
export function markLesson(n) {
  const st = read();
  if ((st.lesson ?? 1) >= n) return;
  try { localStorage.setItem(KEY, JSON.stringify({ ...st, lesson: Math.min(3, n) })); } catch { /* инкогнито */ }
}

/** «Пропустить» в обучении: больше его не предлагать. */
export function skipTutorial() {
  try { localStorage.setItem(KEY, JSON.stringify({ ...read(), skip: 1 })); } catch { /* инкогнито */ }
}

/** Первая победа над ботом или человеком — дальше обычный выбор. */
export function markWon() {
  const st = read();
  if (st.won) return;
  try { localStorage.setItem(KEY, JSON.stringify({ ...st, won: 1 })); } catch { /* инкогнито */ }
}

/** Новичок: ещё ни разу не победил по-настоящему — меню без лишних окон и точек. */
export function isNewbie() { return onboardStage() !== 'free'; }

/** Награда за обучение — один раз на устройство. @returns {boolean} выдать ли сейчас */
export function claimTutorialBox() {
  const st = read();
  if (st.box) return false;
  try { localStorage.setItem(KEY, JSON.stringify({ ...st, box: 1 })); } catch { return false; }
  return true;
}
