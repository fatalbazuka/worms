/**
 * Настройки главного экрана: простой он или расширенный, и какой режим
 * выбран под большой «ИГРАТЬ» простого.
 *
 *   advanced — false (по умолчанию): простая главная — боец, три
 *              кнопки «ДУЭЛЬ · С БОТОМ · С ДРУЗЬЯМИ» (поле mode осталось от прежних
 *              переключателей и главной больше не читается);
 *              true: расширенная — карточки режимов, плашки, лента
 *              (src/scenes/menu/root.js). Переключатель — в профиле.
 *   mode     — 'duel' | 'bot' | 'lobby': что запускает «ИГРАТЬ» простой.
 *
 * Экспорт: menuPrefs(), setMenuPrefs(patch), MENU_MODES.
 * Зовут: MenuScene (root.js, account.js), тесты (single, browser.mjs
 * ставит advanced: true, чтобы наборы жали кнопки карточек).
 *
 * Ключ worms.menu.v1 — только на устройстве, в облако не уходит (реестр
 * ключей — src/platform/sync.js). Не переименовывать.
 */

const KEY = 'worms.menu.v1';

/** Режимы простой главной — в порядке переключателей. */
export const MENU_MODES = ['duel', 'bot', 'lobby'];

/** @returns {{advanced: boolean, mode: 'duel'|'bot'|'lobby'}} */
export function menuPrefs() {
  let raw = {};
  try { raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') || {}; } catch { raw = {}; }
  return {
    advanced: raw.advanced === true,
    mode: MENU_MODES.includes(raw.mode) ? raw.mode : 'duel',
  };
}

/** Поменять часть настроек (остальное сохраняется). */
export function setMenuPrefs(patch) {
  const next = { ...menuPrefs(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* инкогнито */ }
  return next;
}
