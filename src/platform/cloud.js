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
 *     заново, после этого запись идёт как обычно. И по каждому ключу отдельно
 *     (srvRead): меню открыто раньше свода, и покупка в эту секунду затёрла бы его;
 *   — сервер принимает только ключи из server/saves.mjs SAVE_KEYS (JSON до
 *     32 КБ) и хранит последнюю запись, ничего не сводя: сводит клиент;
 *   — в облако Telegram — тоже только после его чтения (по ключам): на знакомом
 *     устройстве меню открывается раньше свода, и запись в эту секунду затёрла
 *     бы сыгранное на другом устройстве. Свод потом сам запишет сведённое;
 *   — запись «выстрелил и забыл»: cloudSet не ждём, putSave сам копит
 *     запись на 1.5 с по ключу (net/server.js);
 *   — «прочитана» (serverSaveRead) ещё не значит «сведена»: свод идёт после
 *     чтения и ждёт облако Telegram. Подарки и покупки с сервера
 *     (skins.js applyServerOwned) кладутся только в сведённую копию
 *     (serverSaveMerged, отметку ставит sync.js): положенные в пустую копию
 *     нового телефона, они при своде с серверной (max коробок, max монет)
 *     возвращали уже открытые коробки и потраченные монеты.
 * Профиля (worms.player.v1) здесь нет: player.js пишет его только в
 * облако Telegram, сервер такой ключ отвергает.
 */
import { inTelegram, cloudGet, cloudSet } from './telegram.js';
import { loggedIn, fetchSave, putSave } from '../net/server.js';
import { isStale } from './update.js';

let server = null;      // прочитанное с сервера: { ключ: строка }
let serverRead = false; // серверная копия прочитана в этой сессии (пусть и пустая)
let serverMerged = false; // и все хранилища с ней сведены (sync.js syncAllClouds)
const warm = new Map();   // облако Telegram, спрошенное заранее: ключ → обещание (warmCloud)
const tgRead = new Map(); // ключ → копия в облаке Telegram, прочитанная в этой сессии (null — пусто или не ответило)
const srvRead = new Set(); // ключи, чья серверная копия уже отдана в свод: до этого на сервер не пишем

/** Есть ли куда сохранять, кроме этого устройства. */
export function cloudReady() { return inTelegram() || loggedIn(); }

/**
 * Прочитать серверную копию: при запуске (до sync*Cloud) и при пересводе
 * (sync.js). Без входа — ничего. @returns {Promise<boolean>} прочитана ли
 */
export async function prefetchServerSave(timeoutMs = 2000) {
  server = null;
  serverRead = false;
  serverMerged = false;
  srvRead.clear();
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

/** Сведены ли все хранилища с прочитанной серверной копией (ставит sync.js). */
export function serverSaveMerged() { return serverMerged; }

/** Отметка sync.js: свод с серверной копией этой сессии закончен. */
export function markServerSaveMerged() { if (serverRead) serverMerged = true; }

/** Спросить облако Telegram заранее, одним запросом, не дожидаясь сервера (sync.js startSaves). */
export function warmCloud(keys) {
  if (inTelegram()) for (const key of keys) warm.set(key, cloudGet(key));
}

/** Все облачные копии ключа (строки JSON), какие есть. */
export async function cloudLoad(key) {
  const out = [];
  // Серверную копию — до ожидания облака: пока оно отвечает, игрок может что-то
  // забрать или купить, и запись (cloudSave) считала бы её уже сведённой
  const mine = serverRead ? server?.[key] : null;
  const had = serverRead;
  if (inTelegram()) {
    const ask = warm.get(key) ?? cloudGet(key);
    warm.delete(key);
    const v = await ask;
    tgRead.set(key, v);
    if (v) out.push(v);
  }
  if (mine) out.push(mine);
  // Перечитали сервер, пока ждали облако, — этот свод про новую копию не знает
  if (had && serverRead && (server?.[key] ?? null) === (mine ?? null)) srvRead.add(key);
  return out;
}

/**
 * Записать во все доступные облака (сервер — если его копия уже сведена). То, что
 * там и так лежит, не пишем: свод пересохраняет все хранилища, и каждый запуск
 * слал по полтора десятка одинаковых записей. Старая сборка не пишет никуда
 * (update.js outdated): сыгранное лежит на устройстве, сведёт его уже новая.
 */
export function cloudSave(key, raw) {
  if (isStale()) return;
  if (inTelegram() && tgRead.has(key) && tgRead.get(key) !== raw) {
    tgRead.set(key, null);   // с этого момента прочитанное устарело: дальше пишем всегда
    cloudSet(key, raw);
  }
  if (loggedIn() && serverRead && srvRead.has(key) && server?.[key] !== raw) {
    delete server?.[key];
    putSave(key, raw);
  }
}
