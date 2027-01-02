import { tgApi, inTelegram } from '../platform/telegram.js';
import { adoptAccount, dropAccount, player } from '../platform/player.js';
import { COMPAT, COMPAT_HEADER } from './compat.js';
import { mustUpdate } from '../platform/update.js';

/**
 * Свой сервер: аккаунт, рейтинг, турниры (server/index.mjs).
 * Клиент API — тонкие обёртки над call() на каждый маршрут; пути и тела
 * запросов — договор с server/index.mjs.
 *
 * Аккаунт — это Telegram: вход сам, сервер проверяет подпись initData и
 * заводит игрока tg<id>. С сайта и иконки — почта и пароль, код или подтверждение в боте.
 * Токен входа лежит в localStorage; на сервере только его хэш.
 *
 * Рейтинг на сервере главный. Бой засчитывается, когда оба игрока
 * сообщили согласный итог; локальный пересчёт на экране итога — только
 * предварительный показ, пока сервер не ответил.
 *
 * Адрес API — WORMS_API из env.js, по умолчанию api/ рядом со страницей:
 * в корне домена это /api, а если игра живёт по адресу /worms/, то
 * /worms/api — так одна и та же сборка работает в любой папке сайта.
 * Нет сервера (статика без бэкенда, локальная разработка) — игра живёт
 * как раньше, на локальном профиле.
 *
 * Соглашения об ошибках (переименовывать нельзя — у функций много импортёров):
 *   • то, что нужно экрану и без чего игра живёт (fetchSave, fetchShop,
 *     fetchDailyTower, submitDailyTower, fetchPuzzles, submitPuzzle, uploadMedia, prepare*Challenge,
 *     syncMe, knockRoom, fetchDuels, telegramLogin), — null без входа и
 *     при любой ошибке; fetchFriends без входа — пустой список;
 *   • reportResult — null без входа, {status:'error'} при ошибке;
 *     inviteFriend — false;
 *   • действия и всё остальное бросают ApiError {message, status, field}
 *     (status 0 — сервер недоступен); duel.js по status решает, отвергнут
 *     ли ход насовсем;
 *   • putSave, track, trackStep — без ожидания, ошибки глотаются.
 * Любой ответ с data.player тихо применяется к локальному профилю
 * (adoptAccount) — на это полагаются вызывающие. Ответ 401 на запрос со
 * входом (кроме /login и /register) сбрасывает вход на устройстве.
 *
 * localStorage: 'worms.account.v1' — {token}; 'worms.steps.v1' — какие шаги
 * воронки уже отправлены (trackStep once); 'worms.guestday.v1' — {src, day, sent}:
 * откуда гость сайта пришёл и какие шаги за сегодня уже посчитаны (guestStep).
 */

// ------------------------------------------------------------ ядро

const KEY = 'worms.account.v1';
const listeners = new Set();

export function apiBase() {
  return String(globalThis.WORMS_API ?? 'api').replace(/\/+$/, '');
}

/** Полный адрес запроса: относительный путь считается от страницы игры. */
function apiUrl(path) {
  return new URL(`${apiBase()}${path}`, globalThis.document?.baseURI ?? globalThis.location?.href).href;
}

function loadToken() {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null')?.token ?? null; } catch { return null; }
}

let token = loadToken();

function saveToken(t) {
  token = t;
  try {
    if (t) localStorage.setItem(KEY, JSON.stringify({ token: t }));
    else localStorage.removeItem(KEY);
  } catch { /* инкогнито: вход живёт до закрытия вкладки */ }
}

/** Вошёл ли игрок в аккаунт. */
export function loggedIn() { return Boolean(token); }

/** Сервер примет отчёт о бое — только от вошедшего. */
export function serverAvailable() { return loggedIn(); }

/** Подписка на вход и выход: меню перерисовывается. @returns {() => void} отписка */
export function onAccountChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function changed() {
  for (const fn of listeners) {
    try { fn(player()); } catch (e) { console.warn('[account] listener', e); }
  }
}

/** Ошибка сервера с понятным текстом и полем, к которому она относится. */
export class ApiError extends Error {
  constructor(message, status, field = null) { super(message); this.status = status; this.field = field; }
}

/**
 * Сколько ждать ответа API. Без срока «застывшее» мобильное соединение держит
 * fetch минутами: ход дуэли не доходит до своих повторов, опрос встаёт.
 * Долгих запросов (длинный опрос, загрузки) через call() нет — медиа идёт мимо.
 */
const CALL_TIMEOUT_MS = 25000;
const timeoutSignal = (ms) => (typeof AbortSignal !== 'undefined' && AbortSignal.timeout
  ? AbortSignal.timeout(ms) : undefined);

/** Запрос к API с токеном. Не 2xx или не JSON — ApiError с текстом сервера; сеть и срок — «сервер недоступен». */
async function call(method, path, body, ms = CALL_TIMEOUT_MS) {
  let res;
  const signal = timeoutSignal(ms);
  try {
    res = await fetch(apiUrl(path), {
      signal,
      method,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        [COMPAT_HEADER]: String(COMPAT),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('сервер недоступен', 0);
  }
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  // Срок вышел, пока читали тело, — это та же недоступность, а не ответ сервера
  if (!data && signal?.aborted) throw new ApiError('сервер недоступен', 0);
  if (!res.ok || !data) {
    // Сервер не пускает эту версию в бой (server/lib/compat.js) — перезапуск
    if (res.status === 426 || data?.update) mustUpdate();
    // Токен отозван или база пересоздана — выходим, чтобы не стучаться зря
    if (res.status === 401 && token && path !== '/login' && path !== '/register') signOutLocal();
    throw new ApiError(data?.error ?? `сервер ответил ${res.status}`, res.status, data?.field ?? null);
  }
  if (data.player) adoptAccount(data.player);
  return data;
}

function signedIn(data) {
  guestStep('login');   // пока токена нет: гость сайта вошёл или зарегистрировался
  saveToken(data.token);
  adoptAccount(data.player);
  for (const step of guestSteps) trackStep(step, { once: true });
  guestSteps.clear();
  changed();
  return data.player;
}

function signOutLocal() {
  saveToken(null);
  dropAccount();
  changed();
}

// ------------------------------------------------------------ вход и профиль

/** Выйти на этом устройстве (на случай смены аккаунта Telegram). */
export function forgetLogin() {
  signOutLocal();
}

/**
 * Вход из Telegram: подпись initData вместо пароля. Тихо ничего не делает,
 * если игра не в Telegram, вход уже есть или на сервере нет токена бота.
 */
export async function telegramLogin() {
  const initData = tgApi()?.initData;
  if (!inTelegram() || !initData) return null;
  if (token && player().id.startsWith('tg')) return player();
  try {
    return signedIn(await call('POST', '/telegram', { initData }));
  } catch (e) {
    if (e.status !== 503) console.warn('[account] вход через Telegram не удался:', e.message);
    return null;
  }
}

/** Вход с сайта: логин (выдал админ через /web) или почта, и пароль. */
export async function passwordLogin(login, password) {
  return signedIn(await call('POST', '/login', { login, password }));
}

/** Регистрация с сайта по почте: сразу и вход. */
export async function registerEmail(email, password, name) {
  return signedIn(await call('POST', '/register', { email, password, name }));
}

/** Код для входа в браузере в этот же аккаунт (ссылка ?app=КОД, platform/appLink.js). */
export async function appLinkCode() {
  return (await call('POST', '/me/app-link', {})).code;
}

/** Вход по такому коду (platform/appLink.js). */
export async function appLogin(code, ms) {
  return signedIn(await call('POST', '/app-login', { code }, ms));
}

/** «Войти через Telegram» с иконки и сайта — заявка, которую подтверждают в боте: {id, key, n, bot, ttl}. */
export const loginAsk = () => call('POST', '/login-ask', {});

/** Подтвердили ли заявку: true — вошли, false — ещё ждём. Бросает ApiError: устарела (410), отклонена (403). */
export async function loginAskPoll(id, ms) {
  const data = await call('POST', '/login-ask/poll', { id }, ms);
  if (data.wait) return false;
  signedIn(data);
  return true;
}

/**
 * Почта и пароль для входа с сайта — у своего аккаунта. В Telegram вместо
 * старого пароля годится подпись Telegram: так забытый пароль сбрасывается.
 */
export async function setEmailLogin(email, password, current = null) {
  const initData = inTelegram() ? tgApi()?.initData ?? null : null;
  const data = await call('POST', '/me/email', { email, password, ...(current ? { current } : {}), ...(initData ? { initData } : {}) });
  return data.player;
}

let lastSync = 0;

/**
 * Подтянуть свой профиль: рейтинг, победы, место. Не чаще раза в десять
 * секунд; ошибки глотаются — без сервера игра живёт на локальном.
 */
export async function syncMe(force = false) {
  if (!token || (!force && Date.now() - lastSync < 10_000)) return null;
  lastSync = Date.now();
  try {
    const data = await call('GET', '/me');
    return data.player ?? null;
  } catch (e) {
    if (e.status !== 401) console.warn('[server] профиль не синхронизирован', e.message);
    lastSync = 0;
    return null;
  }
}

// ------------------------------------------------------------ прогресс в облаке

/** Прогресс игры на сервере: { ключ: строка JSON }. null — не вышло. */
export async function fetchSave() {
  if (!token) return null;
  try { return (await call('GET', '/save')).items ?? {}; } catch { return null; }
}

// Запись прогресса — не чаще раза в полторы секунды на ключ: кошелёк и
// задания сохраняются после каждого боя, серверу хватит последнего.
// Пишется последнее значение через 1,5 с после первого изменения.
const pendingSave = new Map();
export function putSave(key, value) {
  if (!token) return;
  const was = pendingSave.get(key);
  if (was) { was.value = value; return; }
  const entry = { value };
  pendingSave.set(key, entry);
  setTimeout(() => {
    pendingSave.delete(key);
    call('PUT', '/save', { key, value: entry.value }).catch(() => {});
  }, 1500);
}

// ------------------------------------------------------------ статистика

/**
 * Событие для статистики (open | battle). Без ожидания: игра от него не
 * зависит, ошибки глотаются. Без входа — только шаг гостя сайта (guestStep).
 */
export function track(name, props = {}) {
  if (!token) { guestStep(name); return; }
  call('POST', '/event', { name, props }).catch(() => {});
}

/**
 * Запись боя в журнал (server/battles.mjs), с входом или без.
 * @returns {Promise<boolean>} false — не дошло, повторить позже; отказ сервера — true, повторять незачем
 */
export async function sendBattle(rec) {
  try { await call('POST', '/battle', rec); return true; } catch (e) { return e.status >= 400 && e.status < 500 && e.status !== 429 && e.status !== 401; }
}

const GUEST_STEPS = new Set(['gate', 'open', 'first_shot', 'battle', 'login']);

/** Откуда гость: метка ссылки (?src= или utm_source), иначе — сайт, с которого пришли. */
function guestFrom() {
  const p = new URLSearchParams(globalThis.location?.search ?? '');
  const tag = p.get('src') ?? p.get('utm_source');
  if (tag) return tag;
  try {
    const host = new URL(document.referrer).hostname;
    return host === location.hostname ? '' : host;
  } catch { return ''; }
}

/**
 * Шаг гостя сайта — раз в день с устройства, без входа и без меток: сервер
 * только прибавляет единицу к счётчику (server/analytics.mjs guest). В
 * Telegram вход идёт сам, там гостей нет.
 */
export function guestStep(step) {
  if (token || inTelegram() || !GUEST_STEPS.has(step)) return;
  let g = {};
  try { g = JSON.parse(localStorage.getItem('worms.guestday.v1') ?? '{}') || {}; } catch { g = {}; }
  const day = new Date().toISOString().slice(0, 10);
  if (g.day !== day) g = { src: guestFrom() || g.src || '', day, sent: {} };
  if (g.sent?.[step]) return;
  g.sent = { ...g.sent, [step]: 1 };
  try { localStorage.setItem('worms.guestday.v1', JSON.stringify(g)); } catch { return; }   // инкогнито — не считаем, иначе каждый бой был бы новым гостем
  call('POST', '/guest', { step, source: g.src }).catch(() => {});
}

const guestSteps = new Set();

/**
 * Шаг воронки (server/analytics.mjs, STEPS). once — только первый раз на
 * этом устройстве: «первый выстрел» второй раз не первый.
 */
export function trackStep(step, { once = false } = {}) {
  // Гость (вход в Telegram ещё идёт или его нет): событие без игрока сервер
  // не примет. Отметить «отправлено» сейчас — потерять шаг навсегда, поэтому
  // первые шаги ждут входа (signedIn)
  if (once && !token) { guestSteps.add(step); guestStep(step); return; }
  if (once) {
    let seen = {};
    try { seen = JSON.parse(localStorage.getItem('worms.steps.v1') ?? '{}') || {}; } catch { seen = {}; }
    if (seen[step]) return;
    seen[step] = 1;
    try { localStorage.setItem('worms.steps.v1', JSON.stringify(seen)); } catch { /* инкогнито */ }
  }
  track('step', { step });
}

// ------------------------------------------------------------ магазин, башня дня, медиа, промокоды

/** Что положено игроку на сервере: подарки и старые покупки. */
export async function fetchShop() {
  if (!token) return null;
  try { return await call('GET', '/shop'); } catch { return null; }
}

/** «Башня дня»: таблица и моё место. null — сервера нет. */
export async function fetchDailyTower() {
  if (!token) return null;
  try { return await call('GET', '/daily-tower'); } catch { return null; }
}

/** Итог попытки «Башни дня». */
export async function submitDailyTower(run) {
  if (!token) return null;
  try { return await call('POST', '/daily-tower', run); } catch { return null; }
}

/** «Задачи дня»: id задач дня, таблица дня и свои записи (server/puzzles.mjs). */
export async function fetchPuzzles() {
  if (!token) return null;
  try { return await call('GET', '/puzzles'); } catch { return null; }
}

/** Попытка «Задачи дня»: {day, n, id, tries, solved} → то же, что fetchPuzzles, + accepted. */
export async function submitPuzzle(run) {
  if (!token) return null;
  try { return await call('POST', '/puzzles', run); } catch { return null; }
}

/**
 * Выложить картинку или клип на сервер — Telegram берёт сторис и «скачать»
 * только по ссылке. Тело — сами байты, не JSON, поэтому мимо call().
 * @returns {Promise<{url: string, ext: string}|null>}
 */
export async function uploadMedia(blob) {
  if (!token || !blob) return null;
  try {
    const res = await fetch(apiUrl('/media'), {
      method: 'POST',
      headers: { 'content-type': blob.type.split(';')[0], authorization: `Bearer ${token}` },
      body: blob,
    });
    const data = await res.json();
    if (!res.ok || !data?.path) return null;
    return { url: new URL(data.path, apiUrl('/')).href, ext: data.ext };
  } catch {
    return null;
  }
}

/**
 * Прислать клип боя в личку от бота (файл уже на сервере — uploadMedia).
 * Мимо call(): бот отдаёт видео Telegram дольше обычного запроса.
 * @returns {Promise<'ok'|'closed'|'fail'>} closed — боту нельзя писать этому игроку
 */
export async function sendClip(body) {
  if (!token) return 'fail';
  try {
    const res = await fetch(apiUrl('/clip'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    return res.ok && data?.ok ? 'ok' : data?.closed ? 'closed' : 'fail';
  } catch {
    return 'fail';
  }
}

/**
 * Активировать промокод. @returns {Promise<{boxes, coins, skin, owned}>}
 * Ошибку сервера («нет такого», «уже активирован») — исключением с текстом.
 */
export async function redeemPromo(code) {
  if (!token) throw new ApiError('промокоды работают после входа — открой игру через Telegram', 401);
  return call('POST', '/promo', { code });
}

// ------------------------------------------------------------ вызовы, друзья, таблицы

/** Карточка «вызов на бой» для комнаты башни. @returns {Promise<string|null>} id сообщения */
export async function prepareChallenge(room, link) {
  if (!token) return null;
  try { return (await call('POST', '/challenge', { room, link })).id ?? null; } catch { return null; }
}

/** То же для дуэли-вызова по переписке: карточка с кнопкой на startapp=duel_КОД. */
export async function prepareDuelChallenge(code, link) {
  if (!token) return null;
  try { return (await call('POST', '/challenge', { duel: code, link })).id ?? null; } catch { return null; }
}

let seasonWait = null;   // {token, p} — запрос в пути

/**
 * Сезон рейтинга: сроки, награды, моё место, итог прошлого (server/seasons.mjs).
 * На входе его спрашивают сразу двое (плашка главного и итог сезона) — запрос один.
 */
export function fetchSeason() {
  if (seasonWait?.token === token) return seasonWait.p;
  const wait = { token, p: call('GET', '/season').then((d) => d.season ?? null) };
  const free = () => { if (seasonWait === wait) seasonWait = null; };
  seasonWait = wait;
  wait.p.then(free, free);
  return wait.p;
}

/**
 * Таблица лидеров: по рейтингу (kind 'rating') или по победам в турнирах.
 * У массива — свойство me: {rank, around} (своё место и по два соседа,
 * с полем rank у строк) или null — нет входа, не играл, старый сервер.
 */
export async function fetchTop(limit = 20, kind = 'rating') {
  const data = await call('GET', `/top?limit=${limit}&kind=${kind}`);
  const rows = Array.isArray(data.players) ? data.players : [];
  rows.me = data.me && Array.isArray(data.me.around) ? data.me : null;
  return rows;
}

/** Моё место в таблице: null, если меня там нет. */
export function myRank(rows) {
  const i = rows.findIndex((r) => r.id === player().id);
  return i >= 0 ? i + 1 : null;
}

/**
 * Топ друзей: кого позвал, кто позвал тебя, с кем доиграл бой на рейтинг —
 * и ты сам с местом среди них. Без входа друзей нет.
 * @returns {Promise<{friends: object[], place: number|null, total: number, known: object[]}>}
 */
export async function fetchFriends() {
  if (!token) return { friends: [], place: null, total: 0 };
  const data = await call('GET', '/friends');
  return {
    friends: Array.isArray(data.friends) ? data.friends : [], place: data.place ?? null, total: data.total ?? 0,
    known: Array.isArray(data.known) ? data.known : [],
  };
}

/**
 * Сидим в комнате вызова одни: попросить бота написать позвавшему.
 * {sent, owner, reason} или null без входа / без сервера.
 */
export async function knockRoom(room) {
  if (!token) return null;
  try { return await call('POST', '/room/knock', { room }); } catch { return null; }
}

/**
 * Делюсь ссылкой на «Лобби»: сервер запомнит меня её хозяином, и новичок,
 * пришедший по ссылке, засчитается мне приведённым другом (коробка обоим).
 * Без входа — ничего; ошибки глотаются: поделиться можно и без этого.
 */
export async function claimPartyRoom(room) {
  if (!token) return null;
  try { return await call('POST', '/room/own', { room }); } catch { return null; }
}

/**
 * Вызвать друга через бота: ему придёт сообщение с кнопкой в комнату.
 * false — не вышло (лимит, друг отписался, нет сети): зовём карточкой.
 */
export async function inviteFriend(id, room) {
  if (!token) return false;
  try { return (await call('POST', '/friends/challenge', { id, room })).sent === true; } catch { return false; }
}

// ------------------------------------------------------------ итог боя

/**
 * Сообщить итог сетевого боя.
 * @returns {Promise<{status:string, delta?:number}|null>}
 *   status: pending — ждём отчёт соперника; confirmed — засчитано;
 *   disputed — стороны разошлись; unrated — у соперника нет аккаунта;
 *   error — запрос не прошёл (в error — текст).
 */
export async function reportResult({ room, seed, opponent, won }) {
  if (!token || !opponent) return null;
  try {
    return await call('POST', '/result', { room, seed, opponent, won });
  } catch (e) {
    console.warn('[server] итог не принят', e.message);
    return { status: 'error', error: e.message };
  }
}

// ------------------------------------------------------------ дуэли по переписке

/** Мои дуэли: {items, myTurn, max}. null — без входа или сервер молчит. */
export async function fetchDuels() {
  if (!token) return null;
  try { return await call('GET', '/duels'); } catch { return null; }
}

/**
 * «Кого вызвать» → «По рейтингу»: соперники ближе всех по рейтингу.
 * @returns {Promise<{rating: number, items: object[]}>}
 */
export async function fetchRivals() {
  if (!token) return { rating: null, items: [] };
  const r = await call('GET', '/duels/rivals');
  return { rating: r.rating ?? null, items: Array.isArray(r.items) ? r.items : [] };
}

/** Дуэль целиком, с историей ходов (её же опрашивает DuelSession._poll). */
export async function fetchDuel(id) {
  return (await call('GET', `/duels/${Number(id)}`)).duel;
}

/** Новая дуэль: {opponent: id} — с другом, {link: true} — ссылкой с кодом. */
export async function createDuel(body) {
  const r = await call('POST', '/duels', body);
  return r.existing ? { ...r.duel, existing: true } : r.duel;
}

/** Принять дуэль по коду из ссылки. */
export async function joinDuel(code) {
  return (await call('POST', '/duels/join', { code })).duel;
}

/** Свой ход: приказы и снимок итога. Повтор того же хода сервер примет как есть. */
export async function sendDuelTurn(id, payload) {
  return call('POST', `/duels/${Number(id)}/turn`, payload);
}

/** Ход соперника-бота, разыгранный здесь (server/simbots.mjs). */
export async function sendDuelBotTurn(id, payload) {
  return call('POST', `/duels/${Number(id)}/relay`, payload);
}

/**
 * Оконченная ходом соперника дуэль восстановлена здесь: свёртка итога и кто
 * победил по этой сцене — серверу (server/duels.mjs confirm). Ответ не нужен.
 */
export async function confirmDuelEnd(id, body) {
  return call('POST', `/duels/${Number(id)}/confirm`, body);
}

export async function resignDuel(id) {
  return (await call('POST', `/duels/${Number(id)}/resign`, {})).duel;
}

// ------------------------------------------------------------ «Пати на босса» по переписке

/** Мои бои с боссами: {items, myTurn, max}. null — без входа или сервер молчит. */
export async function fetchRaids() {
  if (!token) return null;
  try { return await call('GET', '/raids'); } catch { return null; }
}

/** Кого можно позвать: друзья, которым бот может написать. */
export async function fetchRaidFriends() {
  const r = await call('GET', '/raids/friends');
  return Array.isArray(r.friends) ? r.friends : [];
}

/** Бой целиком, с историей ходов; turn — ход, который уже видели: ничего нового — без неё. */
export async function fetchRaid(id, turn = null) {
  return (await call('GET', `/raids/${Number(id)}${turn ? `?turn=${turn}` : ''}`)).raid;
}

/** Собрать пати: {boss, friends: [id…], link: мест по ссылке, turnMs}. */
export async function createRaid(body) {
  return (await call('POST', '/raids', body)).raid;
}

/** Занять место по коду из ссылки. */
export async function joinRaid(code) {
  return (await call('POST', '/raids/join', { code })).raid;
}

export async function sendRaidTurn(id, payload) {
  return call('POST', `/raids/${Number(id)}/turn`, payload);
}

/** Выйти: бой не засчитывается всем. */
export async function quitRaid(id) {
  return (await call('POST', `/raids/${Number(id)}/quit`, {})).raid;
}

/** История боёв для кабинета: дуэли на рейтинг и матчи турниров. */
export async function fetchHistory() {
  const data = await call('GET', '/me/history');
  return Array.isArray(data.items) ? data.items : [];
}

// ------------------------------------------------------------ турниры

export async function fetchTournaments() {
  return call('GET', '/tournaments');
}

export async function fetchTournament(id) {
  return (await call('GET', `/tournaments/${Number(id)}`)).tournament;
}

/** Записаться на турнир. */
export async function joinTournament(id) {
  return call('POST', `/tournaments/${Number(id)}/join`, {});
}

export async function leaveTournament(id) {
  return call('POST', `/tournaments/${Number(id)}/leave`, {});
}

export async function startTournament(id) {
  return call('POST', `/tournaments/${Number(id)}/start`, {});
}

