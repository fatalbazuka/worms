/**
 * Короткое имя этого устройства для журнала монет и коробок
 * (core/ledger.js): localStorage 'worms.device.v1'. Случайное, никуда кроме
 * сохранений игрока не уходит. Хранилища нет (инкогнито) — одно на вкладку.
 */
const KEY = 'worms.device.v1';
let id = null;

export function deviceId() {
  if (id) return id;
  try { id = localStorage.getItem(KEY); } catch { /* инкогнито */ }
  if (!id) {
    id = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
    try { localStorage.setItem(KEY, id); } catch { /* инкогнито */ }
  }
  return id;
}
