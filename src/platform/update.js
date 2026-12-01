/**
 * Обновление игры без участия игрока. Telegram держит Mini App открытой
 * часами, и после выкладки игрок продолжает играть старой версией —
 * дуэль или живой бой у него посчитается не так, как у соперника.
 *
 * Экспорт:
 *   installUpdateCheck() — из main.js: сверяет свою версию (window.WORMS_VERSION,
 *     её пишет deploy/40-worms-env.sh в env.js) со свежим env.js при
 *     возврате в игру, раз в UPDATE_EVERY и по checkForUpdate();
 *   checkForUpdate() — проверить сейчас;
 *   mustUpdate(text) — версия точно устарела (сервер ответил 426 на дуэль,
 *     net/server.js; соперник в живом бою новее, net/session.js, net/party.js).
 *
 * Новая версия найдена: в меню — сразу перезапуск с плашкой «Обновляю…»;
 * в бою (кроме mustUpdate) — после боя, когда игрок вернётся в меню: бой
 * с ботом или тренировку не обрываем. mustUpdate перезапускает и в бою —
 * старой версией этот бой всё равно не доиграть.
 *
 * Подводные камни: локально и в тестах версии нет ('dev') — проверка молчит.
 * env.js отдаётся с no-store, src/ — с must-revalidate (deploy/nginx.conf),
 * поэтому обычной перезагрузки хватает, чтобы взять новые файлы.
 * Перезапуск не чаще раза в RELOAD_GAP: если сервер почему-то отдаёт другую
 * версию каждый раз, игра не уйдёт в бесконечную перезагрузку.
 */
import { tr } from '../i18n/index.js';

const UPDATE_EVERY = 5 * 60_000;
const RELOAD_GAP = 2 * 60_000;
const RELOAD_KEY = 'worms.update.v1';

let pending = false;
let reloading = false;

const myVersion = () => String(globalThis.WORMS_VERSION ?? 'dev');

function inBattle() {
  try { return Boolean(globalThis.__WORMS__?.scene?.getScene('Game')?.sys?.isActive()); } catch { return false; }
}

/** Версия из свежего env.js (null — не узнали). */
async function serverVersion() {
  try {
    const url = new URL('./env.js', document.baseURI);
    url.searchParams.set('u', String(Date.now()));
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    return /WORMS_VERSION\s*=\s*'([^']+)'/.exec(await res.text())?.[1] ?? null;
  } catch { return null; }
}

function banner(text) {
  try {
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText = 'position:fixed;inset:0;z-index:100000;display:flex;align-items:center;justify-content:center;'
      + 'padding:24px;text-align:center;background:rgba(12,14,28,.86);color:#fff;font:600 20px/1.35 system-ui,sans-serif;';
    document.body.appendChild(el);
  } catch { /* без плашки — просто перезапуск */ }
}

function reload(text) {
  if (reloading) return;
  let last = 0;
  try { last = Number(localStorage.getItem(RELOAD_KEY)) || 0; } catch { /* — */ }
  if (Date.now() - last < RELOAD_GAP) return;
  try { localStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* — */ }
  reloading = true;
  banner(text);
  setTimeout(() => globalThis.location.reload(), 900);
}

/** Есть новая версия: в меню — перезапуск, в бою — после боя. */
function found() {
  pending = true;
  if (!inBattle()) reload(tr('Вышла новая версия игры — обновляю…'));
}

export async function checkForUpdate() {
  if (myVersion() === 'dev' || reloading) return false;
  if (pending) { found(); return true; }
  const v = await serverVersion();
  if (!v || v === myVersion()) return false;
  found();
  return true;
}

/** Эта версия точно устарела — перезапуск сейчас, даже в бою. */
export function mustUpdate(text = 'Вышла новая версия игры — перезапусти её') {
  if (myVersion() === 'dev') return;
  pending = true;
  reload(tr(text));
}

export function installUpdateCheck() {
  if (myVersion() === 'dev') return;
  const soon = () => { if (document.visibilityState === 'visible') checkForUpdate(); };
  document.addEventListener('visibilitychange', soon);
  globalThis.addEventListener('pageshow', soon);
  setInterval(soon, UPDATE_EVERY);
  // Отложенное обновление: игрок вышел из боя в меню
  setInterval(() => { if (pending && !inBattle()) found(); }, 2000);
}
