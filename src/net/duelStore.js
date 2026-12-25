import { sendDuelTurn, sendDuelBotTurn, sendRaidTurn, ApiError } from './server.js';

/**
 * Память дуэлей на устройстве: localStorage 'worms.duels.v1'.
 *
 *   { rewarded: [id…],          — за какие дуэли награда уже выдана (последние 100)
 *     stats: { id: {…} },       — счётчики боя для заданий, копятся через свои ходы
 *     pending: { id: payload }, — свой ход, не дошедший до сервера
 *     pendingBot: { id: payload } } — ход соперника-бота, разыгранный здесь и
 *                                  не дошедший; уходит раньше своего хода
 *
 * id — номер дуэли, у боёв с боссом (net/raids.js) — «r» и номер: raidKey.
 *
 * Поля только добавляются: старый клиент читает запись через {...умолчания,
 * ...v} и пишет её обратно целиком, чужие поля не теряются.
 *
 * Зовут: DuelSession (net/duel.js) и MenuScene — flushPendingTurns при
 * открытии меню (реэкспорт из duel.js).
 */

const KEY = 'worms.duels.v1';
/** Ключ боя с боссом: номера дуэлей и боёв свои и пересекаются. */
export const raidKey = (id) => `r${id}`;
const sendTurn = (key, payload) => (/^r\d+$/.test(key) ? sendRaidTurn(key.slice(1), payload) : sendDuelTurn(key, payload));
const emptyStore = () => ({ rewarded: [], stats: {}, pending: {}, pendingBot: {} });

function readStore() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return v && typeof v === 'object' ? { ...emptyStore(), ...v } : emptyStore();
  } catch { return emptyStore(); }
}

function writeStore(st) {
  st.rewarded = st.rewarded.slice(-100);
  try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* инкогнито */ }
}

/** Отложить ход до отправки (payload) или забыть его (null). slot: 'pending' | 'pendingBot'. */
export function setPending(id, payload, slot = 'pending') {
  const st = readStore();
  if (payload) st[slot][id] = payload; else delete st[slot][id];
  writeStore(st);
}

/**
 * Сервер ход рассмотрел и отказал — слать его снова незачем. Сюда не
 * входят 401 (сессия истекла — после входа уйдёт), 408 и 429 (подождать):
 * раньше на них ход выбрасывался, как будто его отвергли. И 426 — вышла
 * новая версия игры: она перезапустится сама (platform/update.js) и дошлёт
 * этот ход, игроку переигрывать его не нужно.
 */
export function refused(e) {
  return e instanceof ApiError && e.status >= 400 && e.status < 500 && ![401, 408, 426, 429].includes(e.status);
}

/** Дослать ходы, которые не дошли (оборвалась сеть, закрыли игру). */
export async function flushPendingTurns() {
  const st = readStore();
  for (const id of new Set([...Object.keys(st.pendingBot), ...Object.keys(st.pending)])) {
    // Сначала ход соперника-бота: без него сервер отказал бы и своему ходу
    if (st.pendingBot[id] && !(await deliver(id, st.pendingBot[id], sendDuelBotTurn, 'pendingBot'))) continue;
    if (st.pending[id]) await deliver(id, st.pending[id], sendTurn, 'pending');
  }
}

/** Дослать один отложенный ход. @returns {Promise<boolean>} false — нет сети, ход ждёт на устройстве */
async function deliver(id, payload, send, slot) {
  try {
    await send(id, payload);
  } catch (e) {
    // Сервер ход знает и не примет (не тот ход, дуэль окончена) — забываем
    if (!refused(e)) return false;
  }
  setPending(id, null, slot);
  return true;
}

/** Отметить, что награда за дуэль выдана. @returns {boolean} false — уже выдавали */
export function markRewarded(id) {
  const st = readStore();
  if (st.rewarded.includes(id)) return false;
  st.rewarded.push(id);
  delete st.stats[id];
  writeStore(st);
  return true;
}

/** Счётчики боя, накопленные прошлыми своими ходами этой дуэли, или undefined. */
export function loadStats(id) {
  return readStore().stats[id];
}

export function saveStats(id, stats) {
  const st = readStore();
  st.stats[id] = { ...stats };
  writeStore(st);
}
