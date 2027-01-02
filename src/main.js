/**
 * Точка входа: index.html грузит этот модуль после Phaser (и SDK Telegram,
 * если игра открыта в нём). Всё здесь — побочные эффекты, по порядку:
 *
 *   1. initTelegram — ready/expand/полный экран, отступы (platform/telegram.js);
 *      класс ui-desktop на body (device.js);
 *   2. installI18n — до первого текста, экрана входа тоже;
 *   3. экран входа (#gate) — только с WORMS_TELEGRAM_ONLY из env.js, вне
 *      Telegram, без входа и без выбора «играть гостем»;
 *   4. startSaves (sync.js) — свод прогресса с сервером и облаком Telegram:
 *      на знакомом устройстве фоном, на новом его ждёт меню. Шрифт — параллельно;
 *   5. размер вида по окну и безопасной области → new Phaser.Game: движок и
 *      картинки не ждут ни свода, ни шрифта. Меню ждёт их в BootScene
 *      (registry 'ready');
 *   6. аккаунт (syncMe или вход по подписи Telegram) и событие open — фоном;
 *      серверная копия не прочиталась или вход случился сейчас —
 *      resyncServerSave (sync.js) сводит прогресс с сервером заново;
 *      подарки и покупки с сервера (fetchShop) — только после этого свода;
 *   7. пересчёт размеров при resize, повороте и сигналах Telegram.
 *
 * Инварианты:
 *   — имена этапов __BOOT.mark ('modules', 'save', 'clouds', 'game') —
 *     из списка STAGES в server/bootlog.mjs (там и остальные этапы);
 *   — window.__WORMS__ (игра) читают тесты и диагностика, имя не менять;
 *     window.__WORMS_FRAME__ — рамка для диагностики экрана (index.html);
 *   — событие игры 'worms-resize' слушают MenuScene и GameScene;
 *   — сигналы 'worms-safearea' и 'worms-viewport' шлёт platform/telegram.js.
 */
import { flushBattles } from './platform/battleLog.js';
import { enterByAppLink } from './platform/appLink.js';
import { CFG, fitViewToScreen, canvasSize } from './config.js';
import { tunePhaser } from './core/phaserTune.js';
import BootScene from './scenes/BootScene.js';
import MenuScene from './scenes/MenuScene.js';
import GameScene from './scenes/GameScene.js';
import { initTelegram, startRoom, screenInsets, inTelegram, botLink } from './platform/telegram.js';
import { apiBase, loggedIn, telegramLogin, syncMe, track, guestStep, fetchShop, onAccountChange } from './net/server.js';
import { applyUiClass } from './platform/device.js';
import { installErrorReports, reportProblem } from './platform/report.js';
import { installUpdateCheck } from './platform/update.js';
import { installDetour } from './platform/detour.js';
import { installTouchGuard } from './platform/touchGuard.js';
import { mountSiteAuth, siteAuthStyles, collectLoginAsk } from './ui/SiteAuth.js';
import { serverSaveRead } from './platform/cloud.js';
import { startSaves, resyncServerSave } from './platform/sync.js';
import { applyServerOwned } from './platform/skins.js';
import { noteInvited } from './platform/achievements.js';
import { dailyState } from './platform/daily.js';
import { dayKey, prevDay } from './core/daily.js';
import { player, dropAccount } from './platform/player.js';
import { installI18n, loadDictionary } from './i18n/index.js';
import { loadMenuPack, packFonts } from './core/menuPack.js';

globalThis.__BOOT?.mark('modules');   // все файлы src/ загрузились
initTelegram();
applyUiClass();
// Ошибки после загрузки — на сервер (до меню их ловит журнал запусков)
installErrorReports();
// Вышла новая версия — перезапуск в меню, чтобы бой не разошёлся с соперником
installUpdateCheck();
installDetour();
// Английский — до того, как появится первый текст (экран входа тоже)
await loadDictionary();
installI18n(globalThis.Phaser);

// На сервере env.js включает WORMS_TELEGRAM_ONLY: в обычном браузере сначала
// экран входа — «Войти через Telegram» (тот же аккаунт, что в боте), вход по
// почте, регистрация или «Играть без входа». Гость дальше играет без
// экрана входа (войти можно из кабинета). Локально и в тестах флага нет.
const GUEST_KEY = 'worms.guest.v1';
const guestChosen = () => { try { return localStorage.getItem(GUEST_KEY) === '1'; } catch { return false; } };
// Открыли ссылку «Игра без Telegram» или иконку с ней — войти по коду
await enterByAppLink();
if (!inTelegram() && !loggedIn()) await collectLoginAsk();
if (globalThis.WORMS_TELEGRAM_ONLY && !inTelegram() && !loggedIn() && !guestChosen()) {
  await showTelegramGate();
}

async function showTelegramGate() {
  globalThis.__BOOT?.cancel();   // экран входа — не зависание
  guestStep('gate');
  const gate = document.getElementById('gate');
  if (!gate) { await new Promise(() => {}); return; }
  gate.style.display = 'flex';
  const a = gate.querySelector('a.gate-tg');
  const link = botLink();
  if (a && link) a.href = link;
  else if (a) {
    a.style.display = 'none';
    // Ссылка на Telegram необязательна: гость не ждёт ответа сервера.
    fetch(new URL(`${apiBase()}/config`, document.baseURI)).then((r) => r.json()).then((cfg) => {
      if (!/^[a-zA-Z0-9_]+$/.test(cfg?.bot ?? '')) return;
      a.href = `https://t.me/${cfg.bot}`;
      a.style.display = '';
    }).catch(() => {});
  }
  siteAuthStyles();
  // Вошёл — перезагрузка: игра поднимется уже с аккаунтом. Гость — играем дальше
  await new Promise((resolve) => {
    mountSiteAuth(gate.querySelector('#gate-auth'), {
      guest: () => {
        try { localStorage.setItem(GUEST_KEY, '1'); } catch { /* инкогнито — до закрытия вкладки */ }
        gate.style.display = 'none';
        gate.querySelector('#gate-auth').replaceChildren();   // и больше не ждать вход: он перезагрузил бы игру посреди боя
        resolve();
      },
    });
  });
}

// Шрифт должен приехать ДО первого текста меню: Phaser меряет и кеширует
// метрики при создании, и текст, созданный на запасном шрифте, так и
// останется криво расположенным. Прогресс на новом устройстве — тоже до меню:
// имя, скин и монеты читаются синхронно. Движок их не ждёт: меню ждёт в BootScene
const saves = startSaves();
const pack = loadMenuPack();
const ready = Promise.all([pack.then(loadUiFont), saves.known ? null : saves.done]);
await pack;

// Аккаунт. Профиль помнит, что вход был, а токена уже нет (вышли в другой
// вкладке, почистили хранилище) — значит, мы аноним. Иначе — освежаем
// рейтинг с сервера, а в Telegram входим сами по подписи клиента. Ничего
// из этого запуск не ждёт: сервер может и не ответить.
function enterAccount() {
  if (player().account && !loggedIn()) dropAccount();
  if (loggedIn()) {
    // Вход закрыт на сервере («Это был не я», долго не играл): в Telegram войти заново по подписи
    syncMe().then(() => { if (!loggedIn()) telegramLogin().then(openEvent); });
    openEvent();
  } else telegramLogin().then(openEvent);
  // Серверная копия не прочиталась (сервер не ответил или ответил
  // ошибкой) — ещё раз фоном и подольше; вошли посреди сессии (по подписи
  // Telegram, из кабинета) — прочитать её впервые. До этого прогресс на
  // сервер не пишется (cloud.js), иначе затёр бы сыгранное на другом устройстве
  if (loggedIn() && !serverSaveRead()) resyncServerSave(15000);
  onAccountChange(() => { if (loggedIn() && !serverSaveRead()) resyncServerSave(15000); });
}
// Открыл игру — событие для статистики, с текущей серией дней (по ней бот
// вечером напомнит, что серия сгорает). Без аккаунта ничего не уходит
const openEvent = () => {
  // Покупки за звёзды и подарки с сервера — в профиль (повтор ничего не добавит),
  // но только после свода с серверной копией: на новом телефоне вход по
  // подписи Telegram и пересвод идут фоном, и подарки, положенные в пустую
  // копию раньше свода, возвращали открытые коробки (skins.js applyServerOwned).
  // Сколько друзей пришло по твоей ссылке — оттуда же: достижение «Своя компания»
  // Первое чтение сорвалось — дождаться повторного (sync.js background)
  const merged = resyncServerSave(15000).then((ok) => ok || saves.done.then(() => resyncServerSave(15000)));
  merged.then((ok) => (ok ? fetchShop() : null)).then((shop) => {
    if (!shop?.owned) return;
    applyServerOwned(shop.owned);
    if (shop.owned.invited) noteInvited(shop.owned.invited);
  });
  saves.done.then(() => {
    const st = dailyState();
    const live = st.streakDay === dayKey() || st.streakDay === prevDay(dayKey());
    track('open', { streak: live ? st.streak : 0 });
  });
  flushBattles();   // бои, которые не ушли в прошлый раз
};
// На новом устройстве — после свода: он меняет профиль под player() (player.js)
if (saves.known) enterAccount(); else saves.done.then(enterAccount);
// Игра открыта на телефоне и на компьютере: вернулись к ней — сперва узнать,
// что забрано там, иначе бонус серии и задания выдались бы второй раз
let awayAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { awayAt = Date.now(); return; }
  if (awayAt && Date.now() - awayAt > 60_000 && loggedIn()) resyncServerSave(15000, { fresh: true });
  awayAt = 0;
});

async function loadUiFont() {
  if (!document.fonts) return;
  try {
    packFonts();
    await Promise.all([
      document.fonts.load('800 32px "Worms UI"', 'Ход1'),
      document.fonts.load('700 32px "Worms UI"', 'Ход1'),
    ]);
  } catch (e) {
    console.warn('[ui] шрифт не загрузился, будет запасной', e);
  }
}

// В одиночной игре пауза при уходе со вкладки — то, что нужно. В сетевой
// она вредна: соперник продолжает ходить, а у нас останавливается вообще
// всё, включая показ его выстрела и отправку собственного итога хода.
const online = Boolean(startRoom());

// Логический размер подгоняется под пропорции экрана ДО создания игры:
// иначе на вытянутом телефоне 16:9 вписывается с чёрными полями по бокам
// (на замере — 29% ширины впустую). Масштаб — от короткой стороны
// безопасной области (config.js fitViewToScreen): в ландшафте растёт
// ширина вида, в портрете — высота; мир от этого не меняется, камера
// просто показывает больше. Считаем здесь, а не сразу после
// initTelegram: пока ехали картинки, Telegram мог уйти в полный экран
// и прислать отступы, а слушатели resize и worms-safearea ещё не висят —
// игра создавалась бы по устаревшему окну и без рамки под кнопками.
fitViewToScreen(window.innerWidth, window.innerHeight, screenInsets());

// Канвас на весь экран, включая безопасную область: мир и небо рисуются
// до краёв, интерфейс — внутри рамки CFG.FRAME (см. CameraRig).
const [canvasW, canvasH] = canvasSize();
/*
 * Ни Arcade, ни Matter, ни Impact — блок `physics` в конфиге отсутствует
 * намеренно. Вся физика в src/entities и src/core написана вручную.
 */
tunePhaser(Phaser);
const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: canvasW,
  height: canvasH,
  backgroundColor: '#0b1021',
  disableVisibilityChange: online,
  // Звук у игры свой (audio/Sfx.js, Music.js). Звук Phaser не нужен, а его
  // второй AudioContext на iPhone будился без catch и сыпал в отчёты
  // «Failed to start the audio device» (самая частая ошибка у игроков)
  audio: { noAudio: true },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  render: {
    antialias: true,
    roundPixels: false,
  },
  input: {
    // Три, а не два: Phaser отдаёт под касания указатели с индекса 1 и
    // строго меньше activePointers, поэтому при 2 второй палец не
    // регистрируется вовсе и пинч не работает.
    activePointers: 3,
  },
  scene: [BootScene, MenuScene, GameScene],
});

game.registry.set('ready', ready);   // BootScene откроет меню, когда готово
window.__WORMS__ = game;
installTouchGuard(game);

/*
 * iPhone забирает у свёрнутой игры видеопамять и не всегда возвращает: канвас
 * навсегда чёрный, хотя игра идёт. Phaser восстанавливается сам, если вернули
 * (webglcontextrestored); не вернули за 3 секунды на виду — перезапуск, не
 * чаще раза в полминуты, чтобы не крутиться по кругу.
 */
const LOST_KEY = 'worms.gl.reload';
let lostFor = 0;
setInterval(() => {
  const lost = !document.hidden && game.renderer?.gl?.isContextLost?.();
  lostFor = lost ? lostFor + 1 : 0;
  if (lostFor < 3) return;
  try {
    if (Date.now() - Number(sessionStorage.getItem(LOST_KEY) ?? 0) < 30_000) return;
    sessionStorage.setItem(LOST_KEY, String(Date.now()));
  } catch { return; }   // без отметки перезапуск мог бы пойти по кругу
  lostFor = 0;
  reportProblem('error', 'видеопамять не вернулась — перезапуск');
  location.reload();
}, 1000);

/*
 * Страховка от «замёрзшего экрана». Цикл Phaser заказывает следующий кадр
 * только после того, как отработал текущий: одно исключение в кадре (твин
 * по уничтоженному объекту, сбой в update) — и рисование останавливается
 * навсегда, игра выглядит зависшей. Ловим исключение кадра, шлём отчёт
 * (report.js сам не повторяет одинаковые) и идём дальше: следующий кадр
 * почти всегда уже цел (твины уничтоженных объектов снимаются). step подменяется на экземпляре: loop.start() и
 * пробуждение после паузы берут его через this.step.bind(this).
 */
{
  const loop = game.loop;
  const step = loop.step;
  loop.step = function guardedStep(time) {
    try { step.call(this, time); } catch (e) {
      reportProblem('error', `кадр: ${e?.message || e}`, e?.stack ? String(e.stack).slice(0, 3000) : null);
      console.error('[кадр]', e);
      dropDeadTweens();
    }
  };
  // Частая причина — твин по уже уничтоженному объекту: он бросает каждый
  // кадр и сам не кончится. Снимаем такие твины, иначе страховка ловила бы
  // одно и то же исключение бесконечно, а экран так и стоял бы.
  function dropDeadTweens() {
    try {
      for (const sc of game.scene.getScenes(true)) {
        for (const tw of sc.tweens.getTweens()) {
          if (tw.targets?.some((o) => o && 'scene' in o && !o.scene)) tw.remove();
        }
      }
    } catch { /* страховка не должна ронять кадр сама */ }
  }
  if (loop.raf?.callback) loop.raf.callback = loop.step.bind(loop);
}
globalThis.__BOOT?.mark('game');
window.__WORMS_FRAME__ = CFG.FRAME;   // для диагностики экрана (index.html)

/**
 * Пересчёт размера при смене экрана.
 *
 * Логический размер считается из пропорций окна, а окно на телефоне живёт
 * своей жизнью: панель браузера то появляется, то уезжает, телефон
 * поворачивают. Посчитать один раз при запуске мало — стоит высоте
 * измениться, и Phaser.Scale.FIT начинает вписывать старые пропорции в
 * новые, оставляя чёрные поля по краям.
 *
 * Мелкие колебания игнорируем: пересборка интерфейса не бесплатная, а
 * пара пикселей на глаз всё равно не видна.
 */
let refitTimer = 0;
function refit() {
  const sizeBefore = canvasSize().join('x');
  const wBefore = CFG.VIEW_W;
  fitViewToScreen(window.innerWidth, window.innerHeight, screenInsets());
  const size = canvasSize();
  // Рамка меняется скачком (Telegram прислал отступы, повернули телефон):
  // её не игнорируем, мелкие колебания ширины — да
  if (Math.abs(CFG.VIEW_W - wBefore) < 24 && size.join('x') === sizeBefore) {
    // Логический размер тот же, но окно могло вырасти (Telegram ушёл в
    // полный экран): канвас всё равно вписываем заново
    game.scale.refresh();
    return;
  }
  // Именно setGameSize: resize() меняет размер, но не пересчитывает
  // пропорции, под которые вписывается канвас, — поля остаются на месте.
  // И размер — канваса, с рамкой: логический без рамки оставлял камеру
  // интерфейса торчать за край канваса, и HUD резался справа и снизу.
  game.scale.setGameSize(size[0], size[1]);
  window.__WORMS_FRAME__ = CFG.FRAME;
  game.events.emit('worms-resize', CFG.VIEW_W, CFG.VIEW_H);
}
function scheduleRefit(delay) {
  clearTimeout(refitTimer);
  refitTimer = setTimeout(refit, delay);
}
window.addEventListener('resize', () => scheduleRefit(200));
// Поворот телефона: размеры окна доезжают не сразу, поэтому ждём дольше
window.addEventListener('orientationchange', () => scheduleRefit(500));
// Telegram сообщил новые отступы безопасной области или новый размер окна
window.addEventListener('worms-safearea', () => scheduleRefit(50));
window.addEventListener('worms-viewport', () => scheduleRefit(150));

/**
 * Страховка: канвас должен занимать окно целиком. Если он заметно меньше
 * окна (браузер не прислал resize после полного экрана или поворота) —
 * переразложиться. Раз в секунду, это дёшево: два getBoundingClientRect.
 */
setInterval(() => {
  const r = game.canvas?.getBoundingClientRect();
  if (!r) return;
  const w = window.innerWidth, h = window.innerHeight;
  if (r.width < w * 0.9 && r.height < h * 0.9) refit();
}, 1000);
