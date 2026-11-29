import { randomId } from './transport.js';

/**
 * Запись живой партии на устройстве: localStorage 'worms.session.v1' =
 * {room, id, seed?, t}. Одна на устройство — последняя комната.
 *
 * Зачем: Mini App на телефоне перезапускается с нуля от любого чиха
 * (звонок, свернули Telegram). Вернувшийся приходит в ту же комнату под
 * тем же идентификатором сессии — соперник узнаёт его, а не принимает за
 * третьего, — и с тем же зерном, если перезапустились оба.
 *
 * Запись живёт SESSION_TTL (2 ч) с последнего обращения. MenuScene
 * предлагает «Вернуться в бой» по pendingSession(), если запись моложе
 * 15 минут. session.js реэкспортирует sessionIdFor, pendingSession и
 * forgetSession (MenuScene импортирует их оттуда).
 */

const KEY = 'worms.session.v1';
/** Дольше этого партия точно не живёт — запись устарела. */
const SESSION_TTL = 2 * 3600 * 1000;

function readSession() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw || typeof raw !== 'object') return null;
    if (Date.now() - (raw.t ?? 0) > SESSION_TTL) return null;
    return raw;
  } catch {
    return null;
  }
}

function writeSession(rec) {
  try { localStorage.setItem(KEY, JSON.stringify(rec)); } catch { /* инкогнито */ }
}

/**
 * Идентификатор сессии для комнаты: тот же, что в прошлый раз, если мы
 * в неё возвращаемся. Так соперник узнаёт вернувшегося. fresh — новый
 * в любом случае (две вкладки одного браузера взяли один и тот же).
 */
export function sessionIdFor(room, fresh = false) {
  const rec = readSession();
  if (!fresh && rec && rec.room === room && rec.id) {
    writeSession({ ...rec, t: Date.now() });
    return rec.id;
  }
  const id = randomId();
  writeSession({ room, id, t: Date.now() });
  return id;
}

/** Зерно прошлой встречи в этой комнате или null. */
export function storedSeed(room) {
  const rec = readSession();
  return rec && rec.room === room && Number.isFinite(rec.seed) ? rec.seed : null;
}

/** Запомнить общее зерно — только в запись этой же комнаты. */
export function rememberSeed(room, seed) {
  const rec = readSession();
  if (!rec || rec.room !== room) return;
  writeSession({ ...rec, seed, t: Date.now() });
}

/** Комната, в которой мы недавно играли и ещё не доиграли, — или null. */
export function pendingSession() {
  const rec = readSession();
  return rec?.room ? { room: rec.room, at: rec.t } : null;
}

/** Забыть запись (партия кончилась или брошена). С room — только если она про эту комнату. */
export function forgetSession(room) {
  const rec = readSession();
  if (!rec || (room && rec.room !== room)) return;
  try { localStorage.removeItem(KEY); } catch { /* — */ }
}
