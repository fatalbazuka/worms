/**
 * Облачная копия прогресса: облако Telegram и сервер игры.
 *
 * В Telegram прогресс лежит в его облаке (CloudStorage) и копией на нашем
 * сервере; с сайта по логину — только на сервере. Читаем оба, что есть, и
 * сводим (каждое хранилище своим merge*, см. store.js): так сыгранное в
 * браузере доезжает в Telegram и наоборот. Пишем во все доступные.
 *
 * Зовут store.js (все хранилища прогресса) и main.js (prefetchServerSave).
 *
 * Инварианты:
 *   — prefetchServerSave() завершается до любого sync*Cloud: cloudLoad
 *     берёт серверную копию из кеша модуля, а не с сервера;
 *   — сервер принимает только ключи из server/saves.mjs SAVE_KEYS (JSON до
 *     32 КБ) и хранит последнюю запись, ничего не сводя: сводит клиент;
 *   — запись «выстрелил и забыл»: cloudSet не ждём, putSave сам копит
 *     запись на 1.5 с по ключу (net/server.js).
 * Профиля (worms.player.v1) здесь нет: player.js пишет его только в
 * облако Telegram, сервер такой ключ отвергает.
 */
import { inTelegram, cloudGet, cloudSet } from './telegram.js';
import { loggedIn, fetchSave, putSave } from '../net/server.js';

let server = null;      // прочитанное с сервера при запуске: { ключ: строка }

/** Есть ли куда сохранять, кроме этого устройства. */
export function cloudReady() { return inTelegram() || loggedIn(); }

/** Прочитать серверную копию один раз при запуске (до sync*Cloud). */
export async function prefetchServerSave() {
  if (!loggedIn()) { server = null; return; }
  // Сервер молчит — запуск не ждёт дольше двух секунд
  server = await Promise.race([fetchSave(), new Promise((r) => setTimeout(() => r(null), 2000))]);
}

/** Все облачные копии ключа (строки JSON), какие есть. */
export async function cloudLoad(key) {
  const out = [];
  if (inTelegram()) {
    const v = await cloudGet(key);
    if (v) out.push(v);
  }
  if (server?.[key]) out.push(server[key]);
  return out;
}

/** Записать во все доступные облака. */
export function cloudSave(key, raw) {
  if (inTelegram()) cloudSet(key, raw);
  if (loggedIn()) putSave(key, raw);
}
