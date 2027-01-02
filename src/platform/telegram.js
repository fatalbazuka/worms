/**
 * Интеграция с Telegram Mini App. В обычном браузере почти всё здесь
 * ничего не делает; исключения — ссылки (ведут на сайт с ?room= и
 * ?duelcode=) и cloudGet/cloudSet (работают с localStorage под тем же ключом).
 *
 * Что живёт в этом файле, по разделам:
 *   • признание «мы в Telegram»: tgApi, inTelegram, tgSupports, tgCan;
 *   • запуск: ready/expand, цвета, полный экран (не на ПК), запрет свайпов;
 *     ориентация держится только в бою (setBattle);
 *   • безопасная область: под кнопками Telegram и под «чёлкой» интерфейс
 *     не рисуем — main.js пересчитывает рамку по сигналам worms-safearea
 *     и worms-viewport;
 *   • ссылки и коды: приглашение в комнату, дуэль по коду, рефералка,
 *     поделиться в чат;
 *   • «На экран Домой»: Telegram сам ставит иконку, которая открывает
 *     игру внутри клиента сразу в полный экран;
 *   • CloudStorage — хранилище, привязанное к аккаунту, а не к устройству;
 *   • вибрация, разрешение писать в личку.
 *
 * Версии Bot API, с которых метод можно звать (проверять tgCan/tgSupports):
 *   6.1 — HapticFeedback, setHeaderColor/setBackgroundColor;
 *   6.9 — CloudStorage, requestWriteAccess;   7.7 — disableVerticalSwipes;
 *   7.8 — shareToStory (story.js);            7.10 — setBottomBarColor;
 *   8.0 — requestFullscreen, lock/unlockOrientation, checkHomeScreenStatus,
 *         addToHomeScreen, shareMessage, downloadFile (clip.js).
 * Каждый новый вызов SDK — под проверкой версии и в try/catch: старые
 * клиенты бросают исключение или сыплют ошибками в консоль.
 *
 * Форматы ссылок — публичный контракт: старые сообщения бота живут вечно,
 * сервер бота разбирает ref_. В Telegram: startapp=<КОД 4–10 [A-Z0-9]>
 * (комната), startapp=duel_<КОД> (дуэль), startapp=raid_<КОД> («Пати на босса»), startapp=party_<КОД> («Лобби»
 * на 3–4), startapp=ref_<tgId> (рефералка), startapp=dl_<id> (открыть свою
 * дуэль — карточка вызова в группе, server/bot/groups.mjs); на сайте: ?room=<КОД>,
 * ?duelcode=<КОД>, ?party=<КОД>, ?duel=<id>.
 *
 * Подводные камни:
 *   — tgApi() и inTelegram() — разные предикаты: tgApi не null уже при
 *     известной платформе, inTelegram требует initData или пользователя
 *     (device.js смотрит на tgApi, cloud.js — на inTelegram);
 *   — имя этапа __BOOT 'tg_ready' — из server/bootlog.mjs STAGES;
 *   — этот файл импортирует tr из i18n, поэтому i18n/index.js читает
 *     globalThis.Telegram напрямую (иначе цикл); audio/Music.js тоже
 *     подписывается на activated/deactivated сам, мимо этого файла.
 */
import { tr } from '../i18n/index.js';

/**
 * Имя бота из BotFather (без @). Из него собирается ссылка-приглашение.
 * Пусто — ссылка ведёт на сайт, как вне Telegram. Можно навязать из
 * env.js через window.WORMS_TG = { bot: 'имя', app: 'короткое_имя' }:
 * app нужен, только если Mini App заведён через /newapp, а не как главный.
 */
export const TELEGRAM = {
  bot: 'Cybercouch77bot',
  app: '',
};

/** Имя бота и Mini App: TELEGRAM, перекрытый window.WORMS_TG из env.js. */
export function telegramConfig() {
  return { ...TELEGRAM, ...(globalThis.WORMS_TG ?? {}) };
}

/**
 * Объект WebApp — только если игра действительно открыта в Telegram.
 *
 * SDK, загруженный в обычном браузере, тоже создаёт WebApp: версия 6.0,
 * платформа unknown, и каждый вызов новых методов сыплет в консоль ошибки
 * (а requestFullscreen и вовсе бросает исключение). Такой объект для игры
 * всё равно что его нет.
 */
export function tgApi() {
  const tg = globalThis.Telegram?.WebApp;
  if (!tg) return null;
  if (!tg.initData && (!tg.platform || tg.platform === 'unknown')) return null;
  return tg;
}

/** Открыты в Telegram под аккаунтом: есть подпись initData или пользователь. */
export function inTelegram() {
  return Boolean(tgApi()?.initData || tgApi()?.initDataUnsafe?.user);
}

/** Версия клиента не младше нужной. Старые клиенты просто без этих функций. */
export function tgSupports(version) {
  const tg = tgApi();
  if (!tg) return false;
  if (typeof tg.isVersionAtLeast === 'function') {
    try { return tg.isVersionAtLeast(version); } catch { /* ниже */ }
  }
  const [a, b] = String(tg.version ?? '0').split('.').map(Number);
  const [x, y] = version.split('.').map(Number);
  return a > x || (a === x && (b ?? 0) >= (y ?? 0));
}

/**
 * Метод есть у клиента и клиент достаточно новый, чтобы его вызвать.
 * Одного наличия мало: SDK объявляет все методы сразу, а на старом
 * клиенте вызов пишет ошибку в консоль или бросает исключение.
 */
function can(tg, method, version) {
  return typeof tg?.[method] === 'function' && tgSupports(version);
}

/** can() для текущего клиента: метод tgApi()[method] есть и версия не младше. */
export function tgCan(method, version) {
  return can(tgApi(), method, version);
}

/**
 * Клиент Telegram на компьютере: Desktop, macOS, веб-версия. Нужно только
 * чтобы не просить там полный экран. Интерфейс во всех клиентах Telegram
 * один — для пальцев (device.js).
 */
export function isDesktopClient(tg = tgApi()) {
  return ['tdesktop', 'macos', 'web', 'weba', 'webk', 'unigram'].includes(tg?.platform);
}

// ----------------------------------------------------------------- запуск

let started = false;

/** Вызывается один раз до старта игры. */
export function initTelegram() {
  const tg = tgApi();
  if (!tg || started) return tg;
  started = true;

  try {
    tg.ready();
    globalThis.__BOOT?.mark('tg_ready');   // с этого момента Telegram убрал заглушку
    tg.expand();
    if (can(tg, 'disableVerticalSwipes', '7.7')) tg.disableVerticalSwipes();
    if (can(tg, 'setHeaderColor', '6.1')) tg.setHeaderColor('#0b1021');
    if (can(tg, 'setBackgroundColor', '6.1')) tg.setBackgroundColor('#0b1021');
    if (can(tg, 'setBottomBarColor', '7.10')) tg.setBottomBarColor('#0b1021');
    // Полный экран появился в Bot API 8.0; в компактном режиме ландшафтной
    // игре тесно, поэтому просим его всегда, а не только с иконки. На ПК
    // (Telegram Desktop, macOS, web) полный экран не нужен: там окно и так
    // большое, а «развернуть на весь монитор» игрок сделает сам.
    if (can(tg, 'requestFullscreen', '8.0') && !isDesktopClient(tg)) tg.requestFullscreen();
  } catch (e) {
    console.warn('[telegram] init failed', e);
  }

  // Ориентацию фиксируем только когда телефон уже повёрнут: lockOrientation
  // держит ТЕКУЩУЮ ориентацию, а запускают игру обычно в портрете — и
  // тогда поворот не сработал бы вовсе, подсказка «поверни» висела бы вечно.
  syncOrientationLock();
  globalThis.addEventListener?.('resize', syncOrientationLock);
  globalThis.addEventListener?.('orientationchange', syncOrientationLock);

  // Отступы приходят не сразу и меняются при входе в полный экран
  for (const ev of ['safeAreaChanged', 'contentSafeAreaChanged', 'fullscreenChanged', 'viewportChanged']) {
    try { tg.onEvent?.(ev, applySafeArea); } catch { /* старый клиент */ }
  }
  // Полный экран и смена размера окна Telegram: игре — переразложиться,
  // даже если отступы не изменились (размер окна мог)
  for (const ev of ['fullscreenChanged', 'viewportChanged']) {
    try { tg.onEvent?.(ev, () => globalThis.dispatchEvent(new Event('worms-viewport'))); } catch { /* — */ }
  }
  try { tg.onEvent?.('homeScreenAdded', () => setHomeState('added')); } catch { /* — */ }
  applySafeArea();
  refreshHomeState();
  return tg;
}

let locked = null;
let inBattle = false;

/** Игровая сцена сообщает, идёт ли бой: меню крутится свободно, бой держится. */
export function setBattle(on) {
  inBattle = Boolean(on);
  syncOrientationLock();
}

/**
 * Держать ориентацию только в бою и только когда телефон уже повёрнут;
 * всё остальное время — отпустить. Меню и лобби работают в любой
 * ориентации, а lockOrientation держит ТЕКУЩУЮ: позови его в портрете —
 * и повернуть будет нельзя. Работает только в полноэкранном режиме
 * (Bot API 8.0), в компактном методов нет.
 */
export function syncOrientationLock() {
  const tg = tgApi();
  if (!can(tg, 'lockOrientation', '8.0') || !can(tg, 'unlockOrientation', '8.0')) return;
  const landscape = globalThis.innerWidth > globalThis.innerHeight;
  const want = inBattle && landscape;
  if (want === locked) return;
  locked = want;
  try {
    if (want) tg.lockOrientation();
    else tg.unlockOrientation();
  } catch (e) {
    console.warn('[telegram] orientation', e);
  }
}

// ------------------------------------------------------ безопасная область

/**
 * Отступы, под которыми игру рисовать нельзя, в CSS-пикселях.
 *
 * Их два вида, и нужны оба: safeAreaInset — «чёлка» и скруглённые углы
 * устройства, contentSafeAreaInset — кнопки самого Telegram («закрыть»,
 * «ещё»), которые в полноэкранном режиме висят поверх игры.
 */
export function safeArea() {
  const tg = tgApi();
  const a = tg?.safeAreaInset ?? {};
  const b = tg?.contentSafeAreaInset ?? {};
  const n = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
  return {
    top: n(a.top) + n(b.top),
    bottom: n(a.bottom) + n(b.bottom),
    left: n(a.left) + n(b.left),
    right: n(a.right) + n(b.right),
    // Кнопки Telegram («Close», «…») сидят только в верхних углах, середина
    // верхней полосы свободна. Ширину углов клиент не сообщает; на iPhone
    // в ландшафте кнопка кончается примерно в 110 CSS-пикселях от края
    // безопасной области — берём с запасом. Панель боя благодаря этому
    // стоит у самого верха, а от кнопок отступают только её края.
    corner: n(b.top) > 0 ? 130 : 0,
  };
}

/**
 * Отступы безопасной области, где бы игра ни была открыта: в Telegram —
 * от клиента, снаружи — из CSS env(safe-area-inset-*) через щуп в
 * index.html (у JS к env() прямого доступа нет).
 */
export function screenInsets() {
  if (tgApi()) return safeArea();
  const probe = globalThis.document?.getElementById('safe-probe');
  if (!probe) return { top: 0, bottom: 0, left: 0, right: 0 };
  const cs = getComputedStyle(probe);
  const n = (v) => Math.max(0, Math.round(parseFloat(v) || 0));
  return {
    top: n(cs.paddingTop), bottom: n(cs.paddingBottom),
    left: n(cs.paddingLeft), right: n(cs.paddingRight),
    corner: 0,
  };
}

let lastInset = '';

/**
 * Telegram прислал отступы. Сами они применяются в main.js через рамку
 * CFG.FRAME: канвас остаётся на весь экран, внутрь сдвигается только
 * интерфейс. Здесь — лишь сигнал, что рамку пора пересчитать.
 */
export function applySafeArea() {
  if (!tgApi()) return;
  const s = safeArea();
  const inset = `${s.top} ${s.right} ${s.bottom} ${s.left}`;
  if (inset === lastInset) return;
  lastInset = inset;
  globalThis.dispatchEvent(new Event('worms-safearea'));
}

// ------------------------------------------------------------- приглашение

// Код из start_param уже отыгран (forgetStartRoom): флаг на всё время жизни страницы
let startParamUsed = false;

/** База ссылки на Mini App: t.me/бот или t.me/бот/игра (если app задан). */
function appBase({ bot, app }) {
  return app ? `https://t.me/${bot}/${app}` : `https://t.me/${bot}`;
}

/**
 * Комната из ссылки-приглашения — или null.
 *
 * В Telegram ссылка выглядит как t.me/бот?startapp=КОД, и код приезжает в
 * start_param — адресной строки, куда можно дописать ?room=, внутри
 * клиента просто нет. Снаружи работает обычный ?room=.
 *
 * Код из start_param живёт в Telegram всю сессию, поэтому брать его можно
 * только для первой партии — той, ради которой открыли ссылку. Раньше он
 * побеждал всегда: открыл игру по приглашению — и потом и своя игра, и
 * быстрый бой, и турнирный матч уводили в ту старую комнату. Текущая
 * комната (?room= в адресе, её ставит меню) теперь главнее, а код из
 * ссылки гасится, как только из той партии вышли (forgetStartRoom).
 */
export function startRoom() {
  const fromUrl = new URLSearchParams(location.search).get('room');
  if (fromUrl) return fromUrl.toUpperCase();
  if (startParamUsed) return null;
  const p = tgApi()?.initDataUnsafe?.start_param;
  if (p && /^[A-Z0-9]{4,10}$/i.test(p)) return p.toUpperCase();
  return null;
}

/** Партия по ссылке окончена — код из ссылки больше не действует. */
export function forgetStartRoom() {
  startParamUsed = true;
}

/**
 * Ссылка на дуэль по переписке с кодом: в Telegram — t.me/бот/игра с
 * startapp=duel_КОД (друг откроет её под своим аккаунтом), снаружи —
 * адрес сайта с ?duelcode=.
 */
export function duelLink(code) {
  const cfg = telegramConfig();
  if (cfg.bot && inTelegram()) return `${appBase(cfg)}?startapp=duel_${encodeURIComponent(code)}`;
  const url = new URL(location.href);
  url.search = '';
  url.searchParams.set('duelcode', code);
  return url.toString();
}

/** Код дуэли, по ссылке на которую открыли игру (?duelcode= или startapp=duel_…), — или null. */
export function startDuelCode() {
  const fromUrl = new URLSearchParams(location.search).get('duelcode');
  const p = fromUrl ?? (/^duel_([A-Z0-9]{4,10})$/i.exec(tgApi()?.initDataUnsafe?.start_param ?? '')?.[1] ?? null);
  return p && /^[A-Z0-9]{4,10}$/i.test(p) ? p.toUpperCase() : null;
}

/**
 * Дуэль, которую открыли из карточки в группе (startapp=dl_<id>: «Открыть
 * дуэль» после того, как вызов приняли), — id или null. Как ?duel=<id> у
 * кнопки бота в личке: там адресная строка, в группе — только start_param.
 */
export function startDuelId() {
  const m = /^dl_(\d{1,12})$/.exec(tgApi()?.initDataUnsafe?.start_param ?? '');
  return m ? Number(m[1]) : null;
}

/** Игру открыли из группового чата (кнопка карточки в группе). */
export function openedFromGroup() {
  const t = tgApi()?.initDataUnsafe?.chat_type;
  return t === 'group' || t === 'supergroup';
}

/**
 * «В чат» с экрана итога: у публичной группы — её ссылка (t.me/имя), иначе
 * закрыть мини-приложение — Telegram вернёт в чат, из которого его открыли.
 * @returns {boolean} получилось ли
 */
export function backToChat(link = null) {
  const tg = tgApi();
  if (!tg) return false;
  try {
    if (link && tg.openTelegramLink) { tg.openTelegramLink(link); return true; }
    if (tg.close) { tg.close(); return true; }
  } catch { /* старый клиент */ }
  return false;
}

/**
 * Ссылка в «Лобби» (живой бой на 3–4, net/party.js): в Telegram —
 * t.me/бот/игра?startapp=party_КОД, снаружи — адрес сайта с ?party=КОД.
 */
export function partyLink(code) {
  const cfg = telegramConfig();
  if (cfg.bot && inTelegram()) return `${appBase(cfg)}?startapp=party_${encodeURIComponent(code)}`;
  const url = new URL(location.href);
  url.search = '';
  url.searchParams.set('party', code);
  return url.toString();
}

/** Код «Лобби» из ссылки (?party= или startapp=party_…) — или null. Меню берёт его раз за запуск. */
export function startPartyCode() {
  const fromUrl = new URLSearchParams(location.search).get('party');
  const p = fromUrl ?? (/^party_([A-Z0-9]{4,10})$/i.exec(tgApi()?.initDataUnsafe?.start_param ?? '')?.[1] ?? null);
  return p && /^[A-Z0-9]{4,10}$/i.test(p) ? p.toUpperCase() : null;
}

/** Ссылка на место в «Пати на босса» (net/raids.js): startapp=raid_КОД, снаружи — ?raidcode=КОД. */
export function raidLink(code) {
  const cfg = telegramConfig();
  if (cfg.bot && inTelegram()) return `${appBase(cfg)}?startapp=raid_${encodeURIComponent(code)}`;
  const url = new URL(location.href);
  url.search = '';
  url.searchParams.set('raidcode', code);
  return url.toString();
}

/** Код места в пати из ссылки (?raidcode= или startapp=raid_…) — или null. */
export function startRaidCode() {
  const fromUrl = new URLSearchParams(location.search).get('raidcode');
  const p = fromUrl ?? (/^raid_([A-Z0-9]{4,10})$/i.exec(tgApi()?.initDataUnsafe?.start_param ?? '')?.[1] ?? null);
  return p && /^[A-Z0-9]{4,10}$/i.test(p) ? p.toUpperCase() : null;
}

/**
 * Ссылка-приглашение в комнату.
 *
 * В Telegram, если бот назван, — глубокая ссылка t.me: друг откроет игру
 * внутри клиента под своим аккаунтом. Ссылка на сайт открыла бы Safari,
 * где он был бы анонимом с другим рейтингом. Вне Telegram — адрес сайта
 * с ?room=, как и раньше.
 */
export function inviteLink(room) {
  const cfg = telegramConfig();
  if (cfg.bot && inTelegram()) return `${appBase(cfg)}?startapp=${encodeURIComponent(room)}`;
  // Свои параметры адреса другу не нужны: ?duelcode= увёл бы его после
  // партии в чужую дуэль, ?ui= и ?lang= навязали бы ему чужие настройки
  const url = new URL(location.href);
  url.search = '';
  url.searchParams.set('room', room);
  return url.toString();
}

/**
 * Ссылка «приходи в игру» с меткой пригласившего: новичку и другу — по
 * коробке со скином (сервер, shop.referral). null — нет бота или не в Telegram.
 */
let refIdOf = () => null;
/** Откуда брать публичный id игрока для ref_ (ставит platform/player.js — без цикла импортов). */
export function setRefIdSource(fn) { refIdOf = fn; }

export function refLink(prefix = 'ref') {
  const cfg = telegramConfig();
  // Публичный id (сервер: players.publicId) — Telegram ID в ссылке видел бы
  // каждый, кому её переслали. Сервер принимает и старые ref_<Telegram ID>
  const id = refIdOf() ?? tgApi()?.initDataUnsafe?.user?.id;
  if (!cfg.bot || !id) return null;
  // prefix 'st' — та же ссылка друга со сторис (сервер различает источник прихода)
  return `${appBase(cfg)}?startapp=${prefix === 'st' ? 'st' : 'ref'}_${id}`;
}

/**
 * Поделиться ссылкой в чат родным окном Telegram. text — русская строка:
 * переводится здесь (tr), поэтому она же — ключ в en.js.
 * @returns {boolean} false — не в Telegram (вызывающий копирует ссылку сам)
 */
export function shareLink(link, text) {
  const tg = tgApi();
  if (!tg?.openTelegramLink) return false;
  try {
    tg.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(tr(text))}`);
    return true;
  } catch (e) {
    console.warn('[telegram] поделиться не вышло', e);
    return false;
  }
}

/**
 * Отправить подготовленное сервером сообщение (карточку с кнопкой) в
 * выбранный чат — родным окном Telegram 8.0+. @returns {boolean} показано ли
 */
export function shareMessage(id) {
  if (!id || !tgCan('shareMessage', '8.0')) return false;
  try {
    tgApi().shareMessage(id);
    return true;
  } catch {
    return false;
  }
}

/**
 * Позвать друга в бой.
 *
 * В Telegram — родным выбором чата: жмёшь, выбираешь, туда улетает ссылка.
 * Это две-три секунды против «скопируй и куда-то вставь». Инлайн-режим
 * (switchInlineQuery) сюда не годится: на инлайн-запрос должен ответить
 * сервер бота, а его нет. Снаружи Telegram возвращаем false, и вызывающий
 * копирует ссылку сам.
 */
export function shareRoom(room, link = inviteLink(room)) {
  return shareLink(link, `Го в Smiles! Комната ${room}`);
}

// --------------------------------------------------------- на экран Домой

/**
 * Состояние иконки на домашнем экране:
 *   unsupported — клиент без Bot API 8.0 или платформа не умеет;
 *   unknown     — платформа не может сказать (тогда предлагать можно);
 *   added       — уже стоит;
 *   missed      — не стоит, можно предложить.
 */
let homeState = 'unsupported';
const homeListeners = new Set();

/** Подписка на смену homeState: fn(state). @returns отписка */
export function onHomeScreenChange(fn) {
  homeListeners.add(fn);
  return () => homeListeners.delete(fn);
}

function setHomeState(state) {
  if (state === homeState) return;
  homeState = state;
  for (const fn of homeListeners) {
    try { fn(state); } catch (e) { console.warn('[telegram] home listener', e); }
  }
}

function refreshHomeState() {
  const tg = tgApi();
  if (!can(tg, 'checkHomeScreenStatus', '8.0') || !can(tg, 'addToHomeScreen', '8.0')) {
    return setHomeState('unsupported');
  }
  try {
    tg.checkHomeScreenStatus((status) => setHomeState(status || 'unknown'));
  } catch {
    setHomeState('unsupported');
  }
}

/** Можно ли сейчас предложить иконку. */
export function canOfferHomeScreen() {
  return inTelegram() && (homeState === 'missed' || homeState === 'unknown');
}

/** Показать родное предложение Telegram поставить иконку. */
export function addToHomeScreen() {
  const tg = tgApi();
  if (!canOfferHomeScreen()) return false;
  try {
    tg.addToHomeScreen();
    return true;
  } catch (e) {
    console.warn('[telegram] addToHomeScreen', e);
    return false;
  }
}

// ---------------------------------------------------------- CloudStorage

/**
 * Хранилище Telegram, привязанное к аккаунту: рейтинг едет за человеком
 * на другой телефон и в веб-клиент. Вне Telegram и на клиентах младше 6.9 —
 * localStorage под тем же ключом, чтобы вызывающему было всё равно, где он.
 *
 * cloudGet/cloudSet никогда не отклоняются: не ответил клиент за 1.5 с или
 * вернул ошибку — null/false. На этом держится запуск (main.js ждёт облака).
 *
 * Ключ CloudStorage по документации — только [A-Za-z0-9_-] до 128
 * символов, значение — до 4096. Наши ключи вида 'worms.skins.v1' (их же
 * держит localStorage — данные игроков, не переименовывать), поэтому в
 * облако они идут под cloudKey: 'worms_skins_v1'. Читаем сначала его, а
 * если пусто — прежний ключ с точками (вдруг клиент его всё-таки хранил);
 * следующая запись ляжет уже под новым. Ошибка клиента — тихо null/false.
 */
export const cloudKey = (key) => String(key).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 128);

function cloud() {
  const tg = tgApi();
  return tg && tgSupports('6.9') ? tg.CloudStorage : null;
}

export function cloudGet(key) {
  const cs = cloud();
  if (!cs?.getItem) {
    try { return Promise.resolve(localStorage.getItem(key)); } catch { return Promise.resolve(null); }
  }
  // Запуск читает больше десятка ключей разом: всё, что спросили в этом же
  // тике, уходит одним запросом — каждый отдельный клиент везёт на серверы
  // Telegram сам, и на слабой сети это секунды
  batch ??= { keys: new Set(), got: Promise.resolve().then(() => readBatch(cs)) };
  batch.keys.add(key);
  return batch.got.then((all) => all[key] ?? null);
}

let batch = null;   // {keys, got} — ключи, спрошенные в текущем тике

/**
 * Прочитать накопленные ключи. Прежние имена (с точками) — только когда облако
 * ответило и под новыми не лежит ничего: свод при запуске пересохраняет все
 * хранилища под новыми именами (store.js). Промолчало — второй раз не ждём.
 */
async function readBatch(cs) {
  const keys = [...batch.keys];
  batch = null;
  const now = await readKeys(cs, keys.map(cloudKey));
  const out = {};
  for (const key of keys) out[key] = now?.[cloudKey(key)] || null;
  if (now && !keys.some((key) => out[key])) {
    const old = await readKeys(cs, keys);
    for (const key of keys) out[key] = old?.[key] || null;
  }
  return out;
}

/** {имя: значение} одним getItems, а нет его у клиента или вернул ошибку — по одному; null — никто не ответил. */
async function readKeys(cs, names) {
  if (typeof cs.getItems === 'function' && names.length > 1) {
    const got = await cloudCall((cb) => cs.getItems(names, cb));
    if (got === undefined) return null;
    if (got && typeof got === 'object') return got;
  }
  const list = await Promise.all(names.map((name) => cloudCall((cb) => cs.getItem(name, cb))));
  if (list.every((v) => v === undefined)) return null;
  return Object.fromEntries(names.map((name, i) => [name, list[i] || null]));
}

/** Один вопрос CloudStorage: ответ, null — ошибка, undefined — нет ответа за 1.5 с. */
function cloudCall(ask) {
  return new Promise((resolve) => {
    // Хранилище может не ответить (нет сети, старый клиент): игра не
    // должна ждать его вечно
    const timer = setTimeout(() => resolve(undefined), 1500);
    try {
      ask((err, value) => {
        clearTimeout(timer);
        resolve(err ? null : (value ?? null));
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

export function cloudSet(key, value) {
  const cs = cloud();
  if (!cs?.setItem) {
    try { localStorage.setItem(key, value); } catch { /* инкогнито */ }
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 1500);
    try {
      cs.setItem(cloudKey(key), String(value), (err, ok) => {
        clearTimeout(timer);
        resolve(!err && ok !== false);
      });
    } catch {
      clearTimeout(timer);
      resolve(false);
    }
  });
}

/** Те же виды для navigator.vibrate, мс. */
const VIBRATE = { select: 6, tap: 10, shot: 18, hit: 25, hurt: 45, turn: [20, 60, 20], win: [30, 50, 60], lose: 80, warn: [20, 40, 20] };

/**
 * Вибрация — родная, через Telegram. Виды:
 *   tap    — лёгкий щелчок нажатия кнопки
 *   select — смена выбора (оружие, вкладка)
 *   shot   — выстрел
 *   hit    — попадание рядом / по сопернику
 *   hurt   — ранили своего: сильный толчок
 *   turn   — начался твой ход
 *   win, lose, warn — итоги и предупреждения
 * Вне Telegram и на старых клиентах — вибрация браузера, где она есть.
 */
export function haptic(kind = 'tap') {
  const tg = tgApi();
  const h = tg && tgSupports('6.1') ? tg.HapticFeedback : null;
  // На сайте и в старых клиентах — вибрация браузера (Android; на iOS её нет)
  if (!h) { try { navigator.vibrate?.(VIBRATE[kind] ?? 10); } catch { /* запрещена */ } return; }
  try {
    switch (kind) {
      case 'select': h.selectionChanged(); break;
      case 'shot': h.impactOccurred('medium'); break;
      case 'hit': h.impactOccurred('rigid'); break;
      case 'hurt': h.impactOccurred('heavy'); break;
      case 'turn': h.notificationOccurred('warning'); break;
      case 'win': h.notificationOccurred('success'); break;
      case 'lose': h.notificationOccurred('error'); break;
      case 'warn': h.notificationOccurred('warning'); break;
      default: h.impactOccurred('light');
    }
  } catch { /* старый клиент — просто без отдачи */ }
}

/**
 * Разрешить боту писать в личку — нужно для сообщений о турнире, если
 * игрок открыл игру по ссылке, ни разу не написав боту. Telegram сам
 * спросит; повторно не спрашивает, если уже разрешено.
 */
export function requestWriteAccess() {
  if (!tgCan('requestWriteAccess', '6.9')) return Promise.resolve(false);
  return new Promise((resolve) => {
    try { tgApi().requestWriteAccess((ok) => resolve(Boolean(ok))); } catch { resolve(false); }
  });
}

const WRITE_ASK_KEY = 'worms.writeAsk.v1';

/**
 * Дуэли по переписке: попросить разрешение писать в личку при первом
 * вызове или принятии — иначе бот не напишет «твой ход» тому, кто открыл
 * игру по ссылке, ни разу не написав боту. Один раз на устройство (worms.
 * writeAsk.v1), не ждём ответа: отказ дуэль не останавливает.
 * @returns {boolean} спросили ли сейчас (тогда вызывающий поясняет зачем)
 */
export function askDuelWriteAccess() {
  if (!tgCan('requestWriteAccess', '6.9')) return false;
  try {
    if (localStorage.getItem(WRITE_ASK_KEY)) return false;
    localStorage.setItem(WRITE_ASK_KEY, '1');
  } catch { return false; }
  requestWriteAccess().catch(() => {});
  return true;
}

/**
 * «Играть в своём чате»: ссылка добавить бота в группу (?startgroup= —
 * Telegram откроет выбор группы, бот там поздоровается сам; формат — как у
 * кнопки в /help, server/bot.mjs). null — бот не назван.
 */
export function groupLink() {
  const { bot } = telegramConfig();
  return bot ? `https://t.me/${bot}?startgroup=play` : null;
}

/** Открыть groupLink: в Telegram — родным переходом, снаружи — новой вкладкой. @returns {boolean} */
export function openGroupAdd() {
  const link = groupLink();
  if (!link) return false;
  try {
    const tg = tgApi();
    if (tg?.openTelegramLink) tg.openTelegramLink(link);
    else globalThis.open?.(link, '_blank', 'noopener');
    return true;
  } catch { return false; }
}

/**
 * Ссылка на бота: t.me/<бот>, со startParam — t.me/<бот>?startapp=…
 * (без имени Mini App, в отличие от appBase). null — бот не назван.
 */
export function botLink(startParam = '') {
  const { bot } = telegramConfig();
  if (!bot) return null;
  return `https://t.me/${bot}${startParam ? `?startapp=${encodeURIComponent(startParam)}` : ''}`;
}
