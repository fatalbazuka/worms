/**
 * Общий шаблон хранилищ прогресса: прочитать, записать, свести с облаком.
 *
 * Хранилища platform/* (skins, daily, levels, ach, ascent, challenges,
 * cosmetics, dailytower) устроены одинаково, различаются только своими
 * normalize и merge* из core/ и campaign/:
 *   load()  — readJson: JSON из localStorage, нормализованный правилами;
 *   save()  — writeJson: на устройство и во все облака (cloud.js);
 *   sync*Cloud() — syncCloud: при запуске свести местное с облачными
 *             копиями и пересохранить.
 *
 * Контракт свода (его держат merge*, а не этот файл):
 *   — сервер ничего не сводит, хранит последнюю запись (server/saves.mjs),
 *     поэтому merge обязан быть монотонным: объединение пройденного,
 *     максимум звёзд и опыта, более поздний день — иначе устройство со
 *     старой копией откатило бы прогресс другого;
 *   — syncCloud пересохраняет ВСЕГДА, даже если облако пустое: так
 *     сыгранное без облака (до входа, на новом ключе) доезжает туда.
 *
 * Ключи и формат JSON — данные игроков, их читает и сервер (server/admin.mjs,
 * players.mjs): не переименовывать. Новый облачный ключ — ещё и в
 * server/saves.mjs SAVE_KEYS (иначе PUT молча получит 400) и в sync.js.
 */
import { cloudReady, cloudLoad, cloudSave } from './cloud.js';

/**
 * Прочитать ключ с устройства и нормализовать. Нет записи, битый JSON или
 * нет доступа к хранилищу (инкогнито) — normalize(null).
 */
export function readJson(key, normalize) {
  try { return normalize(JSON.parse(localStorage.getItem(key) ?? 'null')); } catch { return normalize(null); }
}

/** Записать на устройство и копией в облака (не дожидаясь). @returns state */
export function writeJson(key, state) {
  const raw = JSON.stringify(state);
  try { localStorage.setItem(key, raw); } catch { /* инкогнито */ }
  cloudSave(key, raw);
  return state;
}

/**
 * Свести местное состояние с облачными копиями ключа и пересохранить.
 * Без облака (не в Telegram и не вошёл) — ничего не делает.
 * @param {string} key
 * @param {{load: () => any, merge: (local: any, cloud: any) => any, save: (st: any) => any}} store
 *   merge получает разобранный JSON копии как есть: нормализует сам
 */
export async function syncCloud(key, { load, merge, save }) {
  if (!cloudReady()) return;
  const copies = await cloudLoad(key);
  // Местное — уже после ожидания облака: при пересводе посреди игры
  // (sync.js resyncServerSave) за это время могли что-то купить или
  // выиграть, и сохранённое не должно затереться прочитанным раньше
  let st = load();
  for (const raw of copies) {
    try { st = merge(st, JSON.parse(raw)); } catch { /* битая копия — мимо */ }
  }
  save(st);
}
