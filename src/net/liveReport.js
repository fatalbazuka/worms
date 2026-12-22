/**
 * Отчёт о живом рейтинговом бое, который ещё не дошёл до сервера:
 * localStorage 'worms.live.v1' = {room, seed, opponent, at, won?}.
 *
 * Зачем. Рейтинг сервер двигает, когда отчитались оба (server/matches.mjs).
 * Проигрывающий закрывал игру — и победитель навсегда оставался в «ждём
 * отчёт соперника», а ушедший ничего не терял. Верить одному победителю
 * нельзя (накрутка), поэтому поражение присылает сам ушедший, когда
 * откроет игру: соперник ждёт NET_GONE секунд и потом забирает победу, так
 * что возвращаться уже некуда. Заодно не теряется и обычный итог, если на
 * последнем ходу пропала связь.
 *
 * Запись одна: бой начат (beginLive) → пока идёт, отметка времени (touchLive)
 * → итог (finishLive) → сервер ответил или бой не в счёт — стёрта (dropLive).
 * Только со входом: анонима сервер не знает. Бои без рейтинга и турнирные
 * сюда не попадают (у турнира свой срок матча, server/tournaments.mjs).
 *
 * Зовут: net/session.js (начало, пинг), scenes/game/result.js и net.js (итог),
 * MenuScene (flushLive). Ничего не показывает: что сказать — решает меню.
 */
import { CFG } from '../config.js';
import { isCasualRoom, isTournamentRoom } from './rooms.js';
import { loggedIn, reportResult } from './server.js';

const KEY = 'worms.live.v1';
/** Молчишь дольше — соперник точно уже забрал победу (NET_GONE и запас на часы и сеть). */
const GONE_MS = (CFG.NET_GONE + 30) * 1000;

function read() {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return r && typeof r === 'object' && r.room && r.opponent && Number.isSafeInteger(r.seed) ? r : null;
  } catch { return null; }
}

function write(rec) {
  try {
    if (rec) localStorage.setItem(KEY, JSON.stringify(rec));
    else localStorage.removeItem(KEY);
  } catch { /* инкогнито — отчёт уйдёт только сразу */ }
}

const same = (r, room, seed) => Boolean(r) && r.room === room && r.seed === seed;

async function send(rec) {
  const res = await reportResult({ room: rec.room, seed: rec.seed, opponent: rec.opponent, won: rec.won === true });
  // Ошибка сети — запись останется до следующего раза
  if (res && res.status !== 'error' && same(read(), rec.room, rec.seed)) write(null);
  return res;
}

/** Спарились на рейтинговый бой (или вернулись в него). */
export function beginLive(room, seed, opponent) {
  if (!loggedIn() || !opponent || isCasualRoom(room) || isTournamentRoom(room)) return;
  const old = read();
  // Прошлый бой так и не отчитался, а место одно — досылаем сейчас
  if (old && !same(old, room, seed)) send(old);
  write({ room, seed, opponent, at: Date.now() });
}

/** Я ещё в бою: от этой отметки считается «не вернулся». */
export function touchLive(room, seed) {
  const r = read();
  if (same(r, room, seed) && r.won === undefined) write({ ...r, at: Date.now() });
}

/** Бой кончился: итог на устройство, чтобы не пропал вместе со связью. */
export function finishLive(room, seed, won) {
  const r = read();
  if (same(r, room, seed)) write({ ...r, won: Boolean(won), at: Date.now() });
}

/** Отчёт принят или бой не в счёт (ничья). */
export function dropLive(room, seed) {
  if (same(read(), room, seed)) write(null);
}

/** Сколько мс до того, как брошенный бой станет поражением; 0 — пора слать, null — слать нечего. */
export function liveDue() {
  const r = read();
  if (!r) return null;
  return r.won !== undefined ? 0 : Math.max(0, r.at + GONE_MS - Date.now());
}

/**
 * Дослать, если пора. @returns {Promise<{room, left: boolean, status}|null>}
 *   left — бой был брошен (это поражение), status — ответ сервера
 */
export async function flushLive() {
  if (!loggedIn() || liveDue() !== 0) return null;
  const rec = read();
  const res = await send(rec);
  return res ? { room: rec.room, left: rec.won === undefined, status: res.status } : null;
}
