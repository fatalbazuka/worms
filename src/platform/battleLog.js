/**
 * Журнал боёв на устройстве: черновик текущего боя и очередь на отправку.
 *
 * Запись собирает сцена (scenes/game/battleLog.js), принимает её
 * server/battles.mjs (POST /api/battle), выгружает админу команда бота /battles.
 * Мини-приложение закрывают свайпом посреди боя, и событий об этом нет:
 * поэтому черновик лежит в localStorage и уходит при следующем запуске с
 * пометкой end: 'closed'. Повтор не страшен: на сервере ключ — id боя.
 *
 * Экспорт: draftBattle(rec) — сохранить черновик; endBattle(rec) — бой кончен,
 * отправить; flushBattles() — дослать всё, что не ушло (зовёт main.js при запуске).
 * Игра от журнала не зависит: любая ошибка глотается.
 */
import { sendBattle } from '../net/server.js';

const KEY = 'worms.battlelog.v1';
/** Больше боёв без сети не копим: журнал не должен вытеснить прогресс из хранилища. */
const QUEUE_MAX = 8;

function read() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') || {};
    return { draft: s.draft ?? null, queue: Array.isArray(s.queue) ? s.queue : [] };
  } catch { return { draft: null, queue: [] }; }
}

function write(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* инкогнито или места нет */ }
}

export function draftBattle(rec) {
  write({ ...read(), draft: rec });
}

export function endBattle(rec) {
  const s = read();
  write({ draft: null, queue: [...s.queue, rec].slice(-QUEUE_MAX) });
  return drain();
}

export function flushBattles() {
  const s = read();
  if (s.draft) write({ draft: null, queue: [...s.queue, { ...s.draft, end: 'closed' }].slice(-QUEUE_MAX) });
  return drain();
}

let busy = false;
async function drain() {
  if (busy) return;
  busy = true;
  try {
    for (let rec = read().queue[0]; rec; rec = read().queue[0]) {
      // false — сеть или лимит: попробуем в другой раз; отказ сервера — запись не нужна
      if (!await sendBattle(rec)) break;
      const s = read();
      write({ ...s, queue: s.queue.filter((r) => r.id !== rec.id) });
    }
  } finally { busy = false; }
}
