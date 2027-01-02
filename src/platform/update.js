/**
 * Обновление игры без участия игрока. Telegram держит Mini App открытой
 * часами, и после выкладки игрок продолжает играть старой версией —
 * дуэль или живой бой у него посчитается не так, как у соперника.
 *
 * Экспорт:
 *   installUpdateCheck() — из main.js: сверяет свою сборку (window.WORMS_BUILD,
 *     её пишет deploy/40-worms-env.sh) со свежим env.js при запуске,
 *     возврате в игру, раз в UPDATE_EVERY и по checkForUpdate();
 *   checkForUpdate() — проверить сейчас;
 *   outdated(), isStale() — вышла ли сборка новее: спросить сервер или уже
 *     известно. Старая сборка прогресс не сводит и в облака не пишет (sync.js,
 *     cloud.js): незнакомый ей скин, полученный новой на другом устройстве, она
 *     выбросила бы и записала копию без него;
 *   updateNow() — на заставке нового устройства: перезапуск, не докачивая;
 *   mustUpdate() — версия точно устарела (сервер ответил 426 на дуэль,
 *     net/server.js; соперник в живом бою новее, net/session.js, net/party.js).
 *
 * Страница лежит в кэше телефона (deploy/nginx.conf, location = /index.html) и
 * открывается без сети: через VPN первое соединение бывает по 3–10 секунд, и всё
 * это время игрок видел пустой экран. Поэтому первый запуск после выкладки — ещё
 * старой версией; здесь узнаём о новой, фоном качаем её (fetchNew) и только
 * потом перезапускаем: всё уже на месте, и это доли секунды. Не скачалась — игра
 * остаётся как есть и пробует позже.
 *
 * Новая версия скачана: в меню — сразу перезапуск с плашкой «Обновляю…» (не
 * посреди ввода, поиска соперника и комнаты ожидания — busy);
 * в дуэли, пока свой ход не начат (ждём соперника, повтор, итог), — сразу
 * и обратно в эту дуэль (?duel=ID); в остальном бою — после боя, когда
 * игрок вернётся в меню: бой с ботом или тренировку не обрываем.
 * mustUpdate перезапускает и в бою — старой версией этот бой всё равно не
 * доиграть; ход дуэли, который сервер не принял, не теряется (duelStore).
 * Игроку ничего делать не нужно.
 *
 * Подводные камни: локально и в тестах версии нет ('dev') — проверка молчит.
 * env.js отдаётся с no-store. Перезапуск — переходом на адрес с ?fresh=…, а не
 * location.reload(): тот в Safari качает заново и код с картинками, которые уже в
 * кэше; новый адрес в кэше не лежит, поэтому страница точно свежая (index.html
 * потом убирает fresh из адреса).
 * Кэш хранит страницу отдельно на каждый адрес (./, ?duel=5, ?app=…): старую на
 * другом адресе узнаёт сама страница (index.html, worms.latest.v1).
 * Перезапуск не чаще раза в RELOAD_GAP: если сервер почему-то отдаёт другую
 * версию каждый раз, игра не уйдёт в бесконечную перезагрузку.
 */
import { tr } from '../i18n/index.js';

const UPDATE_EVERY = 5 * 60_000;
const RELOAD_GAP = 2 * 60_000;
const RELOAD_KEY = 'worms.update.v1';

/** Для какой сборки страница в кэше уже освежена (renew). */
const PAGE_KEY = 'worms.page.v1';

/** Сколько ждать новые файлы: не доехали — попробуем ещё раз через RETRY. */
const FETCH_MAX = 40_000;
const RETRY = 30_000;
/** Ответ сервера о версии годится столько: запуск, свод и проверка спрашивают почти разом. */
const ASK_FOR = 30_000;
/** Сколько ждать сам ответ: застывшее соединение держит запрос минутами, а его ждёт свод (sync.js). */
const ASK_MAX = 15_000;

let stale = false;     // вышла сборка новее
let ready = false;     // и она скачана (или ждать нельзя): можно перезапускать
let reloading = false;
let files = null;      // идёт загрузка новой версии
let asked = null, askedAt = 0;
let retry = 0;         // таймер повторной проверки
let onCurrent = null;  // что сделать, если сборка снова оказалась свежей

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const myBuild = () => String(globalThis.WORMS_BUILD ?? globalThis.WORMS_VERSION ?? 'dev');
const scene = (key) => globalThis.__WORMS__?.scene?.getScene(key);

/** Идёт бой — и пока он грузится тоже: статусы сцены Phaser от START (2) до SLEEPING (7). */
function inBattle() {
  try { const st = scene('Game')?.sys?.settings?.status; return st >= 2 && st <= 7; } catch { return false; }
}

/** В меню, но перезапуск помешает: пишут в поле, открыто HTML-окно, ищут соперника, ждут друзей, открывают дуэль. */
function busy() {
  try {
    if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '') || document.querySelector('.acc-shade')) return true;
    if ([...document.querySelectorAll('#gate input')].some((f) => f.value && !/^(checkbox|radio|hidden)$/.test(f.type))) return true;
    const m = scene('Menu');
    return Boolean(m?.hosting || globalThis.__WORMS__?.registry?.get('party') || opening()
      || (m?.section && m.section === m.startSearch));
  } catch { return false; }
}

/** Меню открывает дуэль или бой с боссом по ссылке из адреса. */
function opening() {
  const m = scene('Menu');
  return Boolean(m?.section && m.section === m._showOpening);
}

/**
 * Дуэль (или бой с боссом по переписке), из которой можно уйти на перезапуск без
 * потерь, — {id, param} (после перезапуска игра откроет её сама, ?duel=ID), иначе null. Можно, пока свой
 * ход не начат: ждём соперника, смотрим повтор, партия окончена.
 */
function calmDuel() {
  try {
    const net = scene('Game')?.net;
    if (!net?.isDuel || !net.duel?.id) return null;
    const calm = ['wait', 'over', 'replay'].includes(net.phase) || (net.phase === 'play' && !net.started);
    return calm ? { id: net.duel.id, param: net.isRaid ? 'raid' : 'duel' } : null;
  } catch { return null; }
}

/** Дуэль, в которой игрок сейчас (любая фаза), — вернуть его в неё после перезапуска. */
function currentDuel() {
  try {
    const g = scene('Game');
    return g?.sys?.isActive() && g.net?.isDuel && g.net.duel?.id ? { id: g.net.duel.id, param: g.net.isRaid ? 'raid' : 'duel' } : null;
  } catch { return null; }
}

async function askVersion() {
  try {
    const url = new URL('./env.js', document.baseURI);
    url.searchParams.set('u', String(Date.now()));
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const text = await res.text();
    const get = (name) => new RegExp(`WORMS_${name}\\s*=\\s*'([^']+)'`).exec(text)?.[1] ?? null;
    const build = get('BUILD') ?? get('VERSION');
    const parts = /WORMS_PARTS = (\{.*\});/.exec(text)?.[1];
    return build ? { build, version: get('VERSION'), game: get('GAME'), menu: get('MENU'), parts: parts ? JSON.parse(parts) : null } : null;
  } catch { return null; }
}

/** Свежий env.js: {build, version, game, menu, parts} (null — не узнали). */
function serverVersion() {
  if (!asked || Date.now() - askedAt > ASK_FOR) {
    askedAt = Date.now();
    const answer = Promise.race([askVersion(), pause(ASK_MAX).then(() => null)]);
    const mine = asked = answer.then((v) => { if (!v && asked === mine) asked = null; return v; });
  }
  return asked;
}

/** Уже известно, что вышла сборка новее. */
export const isStale = () => stale;

/** Спросить сервер, вышла ли сборка новее (не ответил — считаем, что нет). */
export async function outdated() {
  if (myBuild() === 'dev') return false;
  const fresh = ready ? null : await serverVersion();
  if (fresh) stale = fresh.build !== myBuild();
  return stale;
}

/** Выкладку откатили раньше, чем она скачалась: эта сборка снова свежая — досвести пропущенное (sync.js). */
export function whenCurrentAgain(fn) { onCurrent = fn; }

/** Страницу — в кэш заново (она там на две недели): index.html __BOOT.renew. @returns {Promise<boolean>} */
async function renew(build) {
  const ok = Boolean(await globalThis.__BOOT?.renew?.());
  if (ok) try { localStorage.setItem(PAGE_KEY, build); } catch { /* — */ }
  return ok;
}

/** Скачать новую версию в кэш: адреса — те же, что возьмёт index.html. @returns {Promise<boolean>} всё ли доехало */
function fetchNew(fresh) {
  const pull = globalThis.__BOOT?.pull;
  if (fresh.parts && pull) {
    // Кусками, как и на запуске: зависшее соединение сменит сторож, доехавшее не пропадёт
    const names = ['game', 'phaser', 'menu', ...(globalThis.Telegram?.WebApp ? ['sdk'] : [])];
    return Promise.all(names.map((name) => pull(fresh.parts, name))).then(() => renew(fresh.build)).catch(() => false);
  }
  const get = async (path) => {
    const res = await fetch(new URL(path, document.baseURI));
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    await res.arrayBuffer();
  };
  const all = Promise.all([
    fresh.game && get(`./game.js?v=${fresh.game}`),
    fresh.menu && get(`./menu-pack.json?v=${fresh.menu}`),
    globalThis.Telegram?.WebApp && get(`./vendor/telegram-web-app.js?v=${fresh.version}`),
  ]).then(() => renew(fresh.build));   // страница — последней: она поведёт уже на новые файлы
  return Promise.race([all, pause(FETCH_MAX).then(() => false)]).catch(() => false);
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

/**
 * Перезапуск: в ту же дуэль или бой с боссом (?duel=ID, ?raid=ID — MenuScene
 * откроет сама) или в меню. @returns {boolean} false — недавно уже перезапускались
 */
function reload(text, back = null) {
  if (reloading) return true;
  let last = 0;
  try { last = Number(localStorage.getItem(RELOAD_KEY)) || 0; } catch { /* — */ }
  if (Date.now() - last < RELOAD_GAP) return false;
  try { localStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* — */ }
  reloading = true;
  banner(text);
  pause(900).then(() => {
    try {
      // Хэш не трогаем: в нём Telegram держит данные входа
      const url = new URL(globalThis.location.href);
      // Ссылка на дуэль уже сработала, и игрок из неё вышел — второй раз не открывать
      const used = globalThis.__WORMS__?.registry?.get('duelLinkUsed') && !opening();
      if (used || back) for (const p of ['duel', 'raid']) url.searchParams.delete(p);
      if (back) url.searchParams.set(back.param, String(back.id));
      url.searchParams.set('fresh', Date.now().toString(36));
      globalThis.location.replace(url.href);
    } catch { globalThis.location.reload(); }
  });
  return true;
}

const UPDATING = 'Вышла новая версия игры — обновляю…';

/**
 * Новая версия скачана: в меню — перезапуск; в дуэли, пока свой ход не начат,
 * — перезапуск обратно в неё; в остальном бою — после боя.
 */
function found() {
  if (!ready) return;
  if (!inBattle()) { if (!busy()) reload(tr(UPDATING)); return; }
  const duel = calmDuel();
  if (duel) reload(tr(UPDATING), duel);
}

const soon = () => { if (document.visibilityState === 'visible') checkForUpdate(); };

export async function checkForUpdate() {
  if (myBuild() === 'dev' || reloading) return false;
  if (ready) { found(); return true; }
  const was = stale;
  const fresh = await serverVersion();
  if (!fresh) { later(); return false; }
  if (fresh.build === myBuild()) {
    stale = false;
    if (was) onCurrent?.();
    keepPage();
    return false;
  }
  stale = true;
  files ??= fetchNew(fresh).then((ok) => {
    files = null;
    if (ok) { ready = true; found(); } else { asked = null; later(); }
  });
  return true;
}

/** Не дозвонились или не докачали — ещё раз через RETRY. */
function later() {
  clearTimeout(retry);
  retry = setTimeout(soon, RETRY);
}

/**
 * Сборка свежая, но пришла, может быть, по другому адресу (из сообщения бота):
 * освежить страницу и по главному — раз на сборку и не на запуске.
 */
function keepPage() {
  let page = null;
  try { page = localStorage.getItem(PAGE_KEY); } catch { return; }
  if (page !== myBuild()) setTimeout(() => { if (!stale) renew(myBuild()); }, 8000);
}

/** Сборка старая, а показать ещё нечего (новое устройство, заставка): перезапуск сразу. @returns {boolean} пошёл ли */
export function updateNow() { return reload(tr(UPDATING)); }

/**
 * Эта версия точно устарела (сервер ответил 426, соперник новее) —
 * перезапуск сейчас, даже в бою. Из дуэли — обратно в неё; ход, который
 * сервер не принял, лежит на устройстве (net/duelStore.js) и дойдёт после
 * перезапуска сам.
 */
export function mustUpdate() {
  if (myBuild() === 'dev') return;
  stale = true;
  ready = true;   // только что перезапускались — повторит проверка раз в 2 секунды
  reload(tr(UPDATING), currentDuel());
}

export function installUpdateCheck() {
  if (myBuild() === 'dev') return;
  document.addEventListener('visibilitychange', soon);
  // Страница уже догрузилась (файлы ехали с повтором) — события pageshow не будет
  if (document.readyState === 'complete') soon();
  else globalThis.addEventListener('pageshow', soon);
  setInterval(soon, UPDATE_EVERY);
  // Отложенное обновление: игрок вышел из боя в меню или дуэль затихла
  setInterval(found, 2000);
}
