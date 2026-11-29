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
 *   — на сервер пишем, только когда его копия в этой сессии прочитана и
 *     сведена (serverSaveRead). Сбой и таймаут чтения иначе неотличимы от
 *     «копии нет», и первая же запись затёрла бы серверный прогресс,
 *     сыгранный на другом устройстве. Не прочиталась при запуске или вход
 *     случился посреди сессии — sync.js resyncServerSave читает и сводит
 *     заново, после этого запись идёт как обычно;
 *   — сервер принимает только ключи из server/saves.mjs SAVE_KEYS (JSON до
 *     32 КБ) и хранит последнюю запись, ничего не сводя: сводит клиент;
 *   — запись «выстрелил и забыл»: cloudSet не ждём, putSave сам копит
 *     запись на 1.5 с по ключу (net/server.js).
 * Профиля (worms.player.v1) здесь нет: player.js пишет его только в
 * облако Telegram, сервер такой ключ отвергает.
 */
import { inTelegram, cloudGet, cloudSet } from './telegram.js';
import { loggedIn, fetchSave, putSave } from '../net/server.js';

let server = null;      // прочитанное с сервера: { ключ: строка }
let serverRead = false; // серверная копия прочитана в этой сессии (пусть и пустая)

/** Есть ли куда сохранять, кроме этого устройства. */
export function cloudReady() { return inTelegram() || loggedIn(); }

/**
 * Прочитать серверную копию: при запуске (до sync*Cloud) и при пересводе
 * (sync.js). Без входа — ничего. @returns {Promise<boolean>} прочитана ли
 */
export async function prefetchServerSave(timeoutMs = 2000) {
  server = null;
  serverRead = false;
  if (!loggedIn()) return false;
  // Сервер молчит — запуск не ждёт дольше двух секунд
  const got = await Promise.race([fetchSave(), new Promise((r) => setTimeout(() => r(null), timeoutMs))]);
  // fetchSave: {} — копии нет, null — сбой или нет входа
  server = got;
  serverRead = got !== null;
  return serverRead;
}

/** Прочитана ли серверная копия в этой сессии: до этого на сервер не пишем. */
export function serverSaveRead() { return serverRead; }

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

/** Записать во все доступные облака (сервер — если его копия уже сведена). */
export function cloudSave(key, raw) {
  if (inTelegram()) cloudSet(key, raw);
  if (loggedIn() && serverRead) putSave(key, raw);
}
