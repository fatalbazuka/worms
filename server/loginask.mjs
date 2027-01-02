/**
 * «Войти через Telegram» с иконки или сайта — подтверждением в боте.
 *
 * Не зависит ни от адреса иконки, ни от привязки домена к боту, ни от
 * telegram.org в браузере:
 *   1) страница берёт заявку (POST /api/login-ask) → {id, key, n, bot};
 *   2) кнопка открывает бота: tg://resolve?domain=БОТ&start=login_KEY;
 *   3) бот просит выбрать из трёх чисел то, что показано в игре (bot.mjs askLogin);
 *   4) выбрали верно — заявка привязана к игроку, страница забирает вход
 *      (POST /api/login-ask/poll {id}) и открывается со своим аккаунтом.
 *
 * id — секрет страницы (в памяти — только хеш): без него вход не забрать. key
 * виден в ссылке. Присланную кем-то ссылку игрок мог бы подтвердить не глядя и
 * впустить чужого в свой аккаунт (у админа — и в админку): поэтому число надо
 * именно выбрать, верное бот не подсказывает, а промах гасит заявку.
 * Ошибся — «Это был не я» под ответом бота закрывает все входы в аккаунт
 * (auth.mjs askUndo); заявка для этого не нужна, кнопка работает и через день.
 * Заявки живут в памяти 10 минут: перезапуск сервера — страница берёт новую.
 */
import { randomInt } from 'node:crypto';
import { newToken, tokenHash } from './lib/accounts.js';
import { HttpError } from './http.mjs';

const TTL = 10 * 60_000;
const MAX = 5000;
const LATE = 'заявка на вход устарела — нажми ещё раз';
/** Забрать вход ещё раз: ответ мог потеряться на слабой сети. */
const AGAIN = 60_000;
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function createLoginAsks({ now = () => Date.now() } = {}) {
  const byKey = new Map();
  const byId = new Map();   // хеш id → key

  function drop(key) {
    const a = byKey.get(key);
    if (!a) return;
    byKey.delete(key);
    byId.delete(a.idHash);
  }
  function prune() {
    for (const [key, a] of byKey) { if (a.until > now()) break; drop(key); }   // по порядку создания
  }
  const live = (key) => { const a = byKey.get(key); return a && a.until > now() ? a : null; };

  return {
    create() {
      prune();
      if (byKey.size >= MAX) throw new HttpError(503, 'сервер занят — попробуй через минуту');
      const id = newToken();
      const key = Array.from({ length: 12 }, () => ABC[randomInt(ABC.length)]).join('');
      const picks = new Set();
      while (picks.size < 3) picks.add(String(randomInt(10, 100)));
      const a = { idHash: tokenHash(id), n: [...picks][0], picks: [...picks].sort(), until: now() + TTL, playerId: null, denied: false, takeUntil: 0 };
      byKey.set(key, a);
      byId.set(a.idHash, key);
      return { id, key, n: a.n, ttl: TTL };
    },
    /** Три числа на выбор; null — заявки нет, вышел срок или уже решена. */
    picks(key) { const a = live(key); return a && !a.playerId && !a.denied ? a.picks : null; },
    /** Выбрали число: true — верное, false — нет (заявка погашена). */
    guess(key, n) { const a = live(key); if (a?.n === n) return true; if (a) a.denied = true; return false; },
    /** Эту заявку уже подтвердил он же и тем же числом (двойное нажатие). */
    isDone(key, n, playerId) { const a = live(key); return Boolean(a && !a.denied && a.playerId === playerId && a.n === n); },
    confirm(key, playerId) { live(key).playerId = playerId; },
    /**
     * «Это не я»: заявка погашена, забрать вход по ней больше нельзя. После
     * подтверждения — только подтвердившему. false — заявки уже нет или она чужая.
     */
    deny(key, playerId) {
      const a = live(key);
      if (!a || (a.playerId && a.playerId !== playerId)) return false;
      a.denied = true;
      return true;
    },
    /** Подтвердил ли эту заявку этот игрок (вход мог быть уже выдан). */
    isBy(key, playerId) { return live(key)?.playerId === playerId; },
    /** Кто подтвердил: id игрока или null — ещё ждём. */
    take(id) {
      const key = byId.get(tokenHash(String(id ?? '')));
      const a = key && live(key);
      if (!a) throw new HttpError(410, LATE);
      if (a.denied) throw new HttpError(403, 'вход отклонён в Telegram');
      if (!a.playerId) return null;
      a.takeUntil ||= now() + AGAIN;
      if (now() > a.takeUntil) throw new HttpError(410, LATE);
      return a.playerId;
    },
  };
}
