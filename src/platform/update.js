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
 *   mustUpdate() — версия точно устарела (сервер ответил 426 на дуэль,
 *     net/server.js; соперник в живом бою новее, net/session.js, net/party.js).
 *
 * Новая версия найдена: в меню — сразу перезапуск с плашкой «Обновляю…»;
 * в дуэли, пока свой ход не начат (ждём соперника, повтор, итог), — сразу
 * и обратно в эту дуэль (?duel=ID); в остальном бою — после боя, когда
 * игрок вернётся в меню: бой с ботом или тренировку не обрываем.
 * mustUpdate перезапускает и в бою — старой версией этот бой всё равно не
 * доиграть; ход дуэли, который сервер не принял, не теряется (duelStore).
 * Игроку ничего делать не нужно.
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

/**
 * Дуэль (или бой с боссом по переписке), из которой можно уйти на перезапуск без
 * потерь, — {id, param} (после перезапуска игра откроет её сама, ?duel=ID), иначе null. Можно, пока свой
 * ход не начат: ждём соперника, смотрим повтор, партия окончена.
 */
function calmDuel() {
  try {
    const net = globalThis.__WORMS__?.scene?.getScene('Game')?.net;
    if (!net?.isDuel || !net.duel?.id) return null;
    const calm = ['wait', 'over', 'replay'].includes(net.phase) || (net.phase === 'play' && !net.started);
    return calm ? { id: net.duel.id, param: net.isRaid ? 'raid' : 'duel' } : null;
  } catch { return null; }
}

/** Дуэль, в которой игрок сейчас (любая фаза), — вернуть его в неё после перезапуска. */
function currentDuel() {
  try {
    const g = globalThis.__WORMS__?.scene?.getScene('Game');
    return g?.sys?.isActive() && g.net?.isDuel && g.net.duel?.id ? { id: g.net.duel.id, param: g.net.isRaid ? 'raid' : 'duel' } : null;
  } catch { return null; }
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

/** Перезапуск: в ту же дуэль или бой с боссом (?duel=ID, ?raid=ID — MenuScene откроет сама) или в меню. */
function reload(text, back = null) {
  if (reloading) return;
  let last = 0;
  try { last = Number(localStorage.getItem(RELOAD_KEY)) || 0; } catch { /* — */ }
  if (Date.now() - last < RELOAD_GAP) return;
  try { localStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* — */ }
  reloading = true;
  banner(text);
  setTimeout(() => {
    try {
      // Хэш не трогаем: в нём Telegram держит данные входа
      const url = new URL(globalThis.location.href);
      for (const p of ['duel', 'raid']) url.searchParams.delete(p);
      if (back) url.searchParams.set(back.param, String(back.id));
      if (url.href !== globalThis.location.href) { globalThis.location.replace(url.href); return; }
    } catch { /* обычный перезапуск */ }
    globalThis.location.reload();
  }, 900);
}

const UPDATING = 'Вышла новая версия игры — обновляю…';

/**
 * Есть новая версия: в меню — перезапуск; в дуэли, пока свой ход не начат,
 * — перезапуск обратно в неё; в остальном бою — после боя.
 */
function found() {
  pending = true;
  if (!inBattle()) { reload(tr(UPDATING)); return; }
  const duel = calmDuel();
  if (duel) reload(tr(UPDATING), duel);
}

export async function checkForUpdate() {
  if (myVersion() === 'dev' || reloading) return false;
  if (pending) { found(); return true; }
  const v = await serverVersion();
  if (!v || v === myVersion()) return false;
  found();
  return true;
}

/**
 * Эта версия точно устарела (сервер ответил 426, соперник новее) —
 * перезапуск сейчас, даже в бою. Из дуэли — обратно в неё; ход, который
 * сервер не принял, лежит на устройстве (net/duelStore.js) и дойдёт после
 * перезапуска сам.
 */
export function mustUpdate() {
  if (myVersion() === 'dev') return;
  pending = true;
  reload(tr(UPDATING), currentDuel());
}

export function installUpdateCheck() {
  if (myVersion() === 'dev') return;
  const soon = () => { if (document.visibilityState === 'visible') checkForUpdate(); };
  document.addEventListener('visibilitychange', soon);
  globalThis.addEventListener('pageshow', soon);
  setInterval(soon, UPDATE_EVERY);
  // Отложенное обновление: игрок вышел из боя в меню или дуэль затихла
  setInterval(() => { if (pending) found(); }, 2000);
}
