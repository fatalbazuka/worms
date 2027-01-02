/**
 * Свод всех облачных хранилищ прогресса разом: startSaves — main.js при
 * запуске; resyncServerSave — main.js, когда серверную копию не удалось
 * прочитать при запуске или вход случился посреди сессии, и перед тем, как
 * положить подарки с сервера (main.js openEvent).
 *
 * Реестр ключей localStorage 'worms.*' — где что живёт:
 *
 *   на устройстве + облако Telegram + сервер игры (store.js, этот список;
 *   на сервере — только ключи из server/saves.mjs SAVE_KEYS):
 *     worms.skins.v1, worms.daily.v1, worms.challenges.v1, worms.ascent.v1,
 *     worms.ascentstars.v1, worms.cosmetics.v1, worms.level.v1,
 *     worms.ach.v1, worms.dailytower.v1, worms.puzzles.v1, worms.story.v1,
 *     worms.storystars.v1 («История», storyProgress.js),
 *     worms.raid.v1 (победы «Пати на босса»),
 *     worms.onboard.v1, worms.path.v1 (обучение и «Путь новичка»: иначе на втором
 *     устройстве бывалый игрок видел меню новичка и мог забрать награды ещё раз)
 *   на устройстве + облако Telegram, на сервер НЕ уходит:
 *     worms.player.v1 (player.js; для аккаунта источник — /me на сервере)
 *   только на устройстве (на ноябрь 2026; искать — grep "'worms\."):
 *     онбординг — worms.play.v1, worms.slingUses, worms.hookUses, worms.tips.v1;
 *     настройки — worms.ui, worms.aim (device.js)
 *       worms.sound.v1,
 *       worms.music.v1 (audio/), worms.lang.v1 (i18n);
 *     вход и сеть — worms.account.v1 (токен), worms.steps.v1
 *       и worms.guestday.v1 (net/server.js), worms.session.v1, worms.duels.v1, worms.guest.v1,
 *       worms.duelTime.v1 (net/duelTime.js: последний выбранный срок хода дуэли),
 *       worms.writeAsk.v1 (telegram.js: разрешение писать в личку уже спрашивали);
 *     меню — worms.quick.v1, worms.online.queue, worms.leagueParty,
 *       worms.seasonSeen; старая кампания — worms.campaign.v1;
 *     worms.dailyTower.v1 — прежний ключ башни дня, только чтение;
 *     worms_boot — журнал запуска (index.html)
 *
 * Новое облачное хранилище: свой sync*Cloud и ключ (KEYS) сюда, ключ — в SAVE_KEYS
 * (иначе сервер молча ответит 400 на каждую запись).
 */
import { syncSkinsCloud, grantStorySkins } from './skins.js';
import { syncDailyCloud } from './daily.js';
import { syncChallengesCloud } from './challenges.js';
import { syncAscentCloud, syncAscentStarsCloud } from './ascent.js';
import { syncCosmeticsCloud } from './cosmetics.js';
import { syncLevelCloud } from './levels.js';
import { syncAchCloud } from './achievements.js';
import { syncDailyTowerCloud } from './dailytower.js';
import { syncPuzzlesCloud } from './puzzles.js';
import { syncRaidCloud } from './raid.js';
import { storyDone, syncStoryCloud, syncStoryStarsCloud } from './storyProgress.js';
import { syncOnboardCloud } from './onboard.js';
import { syncPathCloud } from './path.js';
import { loadCloudProfile, knownAccount } from './player.js';
import { prefetchServerSave, serverSaveRead, serverSaveMerged, markServerSaveMerged, warmCloud, cloudReady } from './cloud.js';
import { loggedIn } from '../net/server.js';
import { outdated, isStale, updateNow, whenCurrentAgain } from './update.js';

/** Ключи всех облачных хранилищ (реестр — в шапке): спросить облако разом и заметить перемены. */
const KEYS = ['worms.skins.v1', 'worms.daily.v1', 'worms.challenges.v1', 'worms.ascent.v1', 'worms.ascentstars.v1',
  'worms.cosmetics.v1', 'worms.level.v1', 'worms.ach.v1', 'worms.dailytower.v1', 'worms.puzzles.v1', 'worms.story.v1',
  'worms.storystars.v1', 'worms.raid.v1', 'worms.onboard.v1', 'worms.path.v1'];
/** Сколько первый запуск на устройстве ждёт сервер: без его копии игра показала бы меню новичка. */
const FIRST_WAIT = 6000;
/** Дольше этого награды свод не ждут — на случай, если он так и не закончится. */
const SETTLE_MAX = 45_000;

const stored = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const snapshot = () => KEYS.map((key) => stored(key) ?? '').join('\n');
const listeners = new Set();
const waiting = [];
let settled = false;

/** Свод принёс новое (сыграно на другом устройстве) — меню перерисуется. @returns {() => void} отписка */
export function onSavesChanged(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Свод при запуске закончен (или ждать его хватит). До этого награды не выдаём:
 * бонус дня и задание могли забрать на другом устройстве, а серию — продолжить.
 */
export const savesSettled = () => settled;

/** Сделать, когда свод закончен: сейчас или потом. */
export function whenSettled(fn) { if (settled) fn(); else waiting.push(fn); }

function settle() {
  settled = true;
  for (const fn of waiting.splice(0)) fn();
}

/**
 * Свод при запуске (main.js). На устройстве, где этот аккаунт уже играл, меню
 * открывается сразу — с тем, что лежит здесь, а сервер и облако сводятся фоном:
 * раньше запуск ждал их до пяти секунд. На новом — ждём: показывать нечего.
 * @returns {{known: boolean, done: Promise<void>}} known — меню может не ждать done
 */
export function startSaves() {
  const known = loggedIn() && knownAccount() && stored('worms.level.v1') !== null;
  const done = (known ? background() : first()).catch((e) => console.warn('[sync]', e)).then(() => {
    // Сборка старая — свода не было: вот-вот перезапустится новой, она и сведёт
    if (!isStale()) settle();
    globalThis.__BOOT?.mark('clouds');
  });
  setTimeout(settle, SETTLE_MAX);
  whenCurrentAgain(() => resyncServerSave(15000, { fresh: true }));
  return { known, done };
}

async function background() {
  if (await resyncServerSave(15000) || isStale()) return;
  // Сервер так и не ответил — свести хотя бы облако Telegram (без этого в него и
  // не пишем, cloud.js), а сервер спросить ещё раз: радио и VPN просыпаются не сразу
  await syncAllClouds();
  resyncServerSave(15000);
}

async function first() {
  if (!cloudReady()) return;   // гость на сайте: сводить не с чем
  warmCloud(KEYS);
  const old = outdated();
  await Promise.all([loadCloudProfile(), prefetchServerSave(FIRST_WAIT)]);
  globalThis.__BOOT?.mark('save');
  // Старая страница из кэша: сводить ею нельзя, а показать ещё нечего — сразу новую
  if (await Promise.race([old, new Promise((r) => setTimeout(() => r(false), 1000))]) && updateNow()) {
    await new Promise(() => {});
  }
  await syncAllClouds();
}

/**
 * Свести с облаком все хранилища параллельно. Профиль игрока сюда не
 * входит: loadCloudProfile (player.js) зовётся отдельно и только при первом
 * запуске — он сбрасывает кеш player(), а на объект профиля держат ссылки.
 * Серверная копия была прочитана — после свода отметка serverSaveMerged.
 */
export async function syncAllClouds() {
  const read = serverSaveRead();
  const before = snapshot();
  await Promise.all([
    syncSkinsCloud(), syncDailyCloud(), syncChallengesCloud(), syncAscentCloud(), syncCosmeticsCloud(),
    syncLevelCloud(), syncAchCloud(), syncDailyTowerCloud(), syncAscentStarsCloud(), syncPuzzlesCloud(),
    syncStoryCloud(), syncStoryStarsCloud(), syncRaidCloud(), syncOnboardCloud(), syncPathCloud(),
  ]);
  grantStorySkins(storyDone());
  if (read && serverSaveRead()) markServerSaveMerged();
  if (snapshot() !== before) for (const fn of listeners) fn();
}

let resyncing = null;   // идущий пересвод: второй вызов ждёт его, а не начинает свой

/**
 * Перечитать серверную копию и свести все хранилища заново — если она в
 * этой сессии ещё не прочитана: при запуске не ответил сервер (сбой,
 * таймаут) или вход случился уже посреди сессии (вход по подписи Telegram,
 * «Войти ещё раз» в кабинете). Пока копия не прочитана, cloud.js на сервер
 * не пишет; после пересвода сводное уходит туда как обычно.
 * Один за раз: вызовы, пришедшие во время пересвода (вход посреди сессии
 * и «открыл игру» в main.js зовут почти одновременно), ждут его же —
 * иначе второй prefetchServerSave сбросил бы уже прочитанную копию.
 * @param {number} [timeoutMs]  сколько ждать сервер (фоном можно дольше)
 * @param {{fresh?: boolean}} [opts]  fresh — перечитать, даже если уже сведена: игра
 *   долго лежала свёрнутой, и награду могли забрать на другом устройстве
 * @returns {Promise<boolean>} прочитана и сведена ли серверная копия
 */
export function resyncServerSave(timeoutMs, { fresh = false } = {}) {
  if (serverSaveMerged() && !fresh) return Promise.resolve(true);
  resyncing ??= (async () => {
    try {
      const old = outdated();   // старой сборкой не сводим (update.js)
      if ((fresh || !serverSaveRead()) && !(await prefetchServerSave(timeoutMs))) return false;
      if (await old) return false;
      await syncAllClouds();
      return serverSaveMerged();
    } finally {
      resyncing = null;
    }
  })();
  return resyncing;
}
