/**
 * Меню — одна сцена Phaser ('Menu') на всё, что вне боя.
 *
 * Разделы переключаются перерисовкой, отдельных сцен под каждый нет — так
 * проще держать общий фон и не гонять загрузку по кругу. Здесь — сама сцена
 * (запуск, маршруты при входе, камеры, прокрутка, фон, переход в бой), а
 * экраны разложены по частям в src/scenes/menu/ и собраны на прототип
 * MenuScene функцией mixin (src/core/mixin.js):
 *
 *   widgets.js  кнопки, заголовок, «назад», вкладки, окна, полосы, монеты
 *   root.js     главный («Играть»): шапка, плашки, карточки режимов
 *   progress.js уровень и дорога наград, достижения, задания, бонус серии
 *   shop.js     магазин, скины, украшения, промокод, коробка
 *   modes.js    «Режимы»: бот на башне, башня дня, Подъём, испытания
 *   puzzles.js  «Задачи дня»: три задачи, таблица дня, вводная задачи
 *   story.js    «Кампания»: карточка на главном, главы с тропами, карточка боя
 *   legacy.js   «Свои правила» и «Классика» — только для тестов
 *   rating.js   топ, друзья, знакомые, вызов из рейтинга
 *   season.js   сезон, лента событий, праздник лиги, итог сезона
 *   online.js   лобби, поиск соперника, свой стол, комната
 *   duels.js    дуэли по переписке и значок «твой ход»
 *   account.js  профиль и турниры (DOM-окна), экран прицела
 *   format.js   подписи: склонение, «был в игре», «осталось на ход»
 *
 * Навигация. Раздел — метод showX(): начинает с _clear(), кладёт всё в
 * this.items, кнопки — в this.buttons/buttonHandlers и запоминает себя в
 * this.section (для разделов с параметром — стрелку: showRoom, showBrief,
 * showAscentBrief, showChallengeBrief). Запоздалые ответы сервера рисуют,
 * только если section всё ещё их раздел. Вкладки внизу: Играть ('battle') ·
 * Скины · Рейтинг · Профиль (профиль — окно поверх); разделы, открытые с
 * главного, показывают вкладки, а не «назад». Куда ведёт «назад»,
 * решают поля: duelsFrom ('tab' | null), topFrom ('tab' | 'online'),
 * achFrom ('account'), fromShop. Раздел перерисовывается и сам: поворот
 * (_relayout), вход/выход (главный, онлайн, топ), иконка «на экран Домой»
 * и новая сводка дуэлей (главный) — разовых действий в разделах быть не
 * должно, а окна поверх раздела эта перерисовка закрывает.
 *
 * Состояние сессии. Phaser держит один экземпляр сцены: конструктор — раз
 * за запуск, create() — при каждом возврате из боя. Поля живут всю сессию:
 * lobby, сводка дуэлей (duelsTurn, duelsLive, duelsNext, duelsKey), кэши
 * сезона и ленты, topKind/topScope/topFrom, partySeats, streakShown и
 * т. п. create() сбрасывает только items и buttons; при остановке сцены
 * section = null. Возврат из боя — registry 'returnTo' от GameScene.toMenu
 * (RETURN_TO ниже) и 'returnTour' (турнир).
 *
 * Глубокие ссылки (один раз за запуск, флаги в registry *LinkUsed):
 * ?tour=ID|list — турниры; ?rival=ID — вызов «обидчика» на дуэль; ?top=1 —
 * рейтинг, ?top=friends — топ друзей; ?duel=ID — сразу в дуэль; ?duels=1 —
 * список дуэлей (бот: «дуэль отменена»); ?raid=ID — сразу в бой с боссом,
 * startapp=raid_КОД или ?raidcode=КОД — занять место в пати, ?raids=1 — экран
 * боссов; код дуэли
 * из startapp Telegram — принять вызов; startapp=party_КОД или ?party=КОД —
 * в комнату «Лобби» (joinParty). Шлёт их бот (server/: сообщения
 * про сезон, обгон друга, «твой ход», карточка вызова).
 *
 * Координаты. Портрет: W = 720 (CFG.VIEW_BASE), H ≥ 720; ландшафт: H = 720
 * (на 4:3 — выше), W от 1280 до 2200. Камера интерфейса uiCam прокручена
 * на oy (y = 0 раздела — на oy экрана) и на scrollY прокрутки; прибитое к
 * экрану («назад», вкладки) — setScrollFactor(0) и y + oy; окна поверх —
 * от topY(), прижатое к низу — от bottomY(). Фон рисует главная камера
 * (создаётся при _addingBackdrop = true), всё остальное — uiCam.
 *
 * Контракт для тестов и tools/: имена методов (showRoot, showDuels,
 * showTop, showShop, startSearch, start, …), ключи buttons/buttonHandlers/
 * buttonTexts, поля items, section, lobby, uiCam, topRows, searchCount,
 * fallbackText, duelNoteText, hosting, onlineQueue, streakShown (true —
 * не показывать окно серии). Русские строки — ключи src/i18n/en.js.
 *
 * Скрытое: пять тапов по имени на главном — оверлей диагностики экрана
 * (index.html).
 */
import { CFG } from '../config.js';
import { onAccountChange } from '../net/server.js';
import { flushLive, liveDue } from '../net/liveReport.js';
import { onDuelSettled } from '../net/duelStore.js';
import { onSavesChanged } from '../platform/sync.js';
import { forgetSession } from '../net/session.js';
import { dressBackdrop } from '../ui/holiday.js';
import { closeOverlay } from '../ui/Overlay.js';
import { onHomeScreenChange, startDuelCode, startDuelId, startPartyCode, startRaidCode } from '../platform/telegram.js';
import { music } from '../audio/Music.js';
import { syncCampaignBoxes } from '../platform/skins.js';
import { onAchievement } from '../platform/achievements.js';
import { AchToasts } from '../ui/AchToast.js';
import { mixin } from '../core/mixin.js';
import { WidgetsPart } from './menu/widgets.js';
import { RootPart } from './menu/root.js';
import { ProgressPart } from './menu/progress.js';
import { ShopPart } from './menu/shop.js';
import { ModesPart } from './menu/modes.js';
import { LegacyPart } from './menu/legacy.js';
import { RatingPart } from './menu/rating.js';
import { SeasonPart } from './menu/season.js';
import { OnlinePart } from './menu/online.js';
import { PartyPart } from './menu/party.js';
import { DuelsPart } from './menu/duels.js';
import { AccountPart } from './menu/account.js';
import { PuzzlesPart } from './menu/puzzles.js';
import { StoryPart } from './menu/story.js';
import { RaidPart } from './menu/raid.js';

/**
 * Куда вернуться из боя: registry 'returnTo' (GameScene.toMenu) → раздел.
 * 'root' — на главный (он и так открыт); чего нет в списке — не трогаем.
 */
const RETURN_TO = {
  challenges: 'showChallenges', daily: 'showDailyTower', ascent: 'showAscent', duels: 'showDuels',
  puzzles: 'showPuzzles', story: 'showStory', raid: 'showRaid',
  // Живой бой не начался — стол занят (game/net.js onTableBusy)
  online: 'showOnline',
  // Из итога «Лобби» — обратно в комнату ожидания
  party: 'showPartyRoom',
  // «Что дальше» с экрана итога — в свой раздел
  tasks: 'showTasks', skins: 'showSkins', road: 'showRoad', achievements: 'showAchievements',
  // «Пока ждёшь — бой с ботом» с плашки «Ход отправлен» (game/duelUi.js)
  bot: '_quickBot',
  root: null,
};

export default class MenuScene extends Phaser.Scene {
  constructor() { super('Menu'); }

  create() {
    globalThis.__BOOT?.mark('menu');   // первый экран — запуск удался (index.html)
    // Раскладка — в логическом экране, фон — на весь канвас: фон рисует
    // главная камера, а всё остальное — uiCam, чей вьюпорт сдвинут внутрь
    // на рамку безопасной области (под кнопки Telegram и «чёлку»).
    this.items = [];
    this.buttons = {};

    this.cameras.main.setBackgroundColor('#0d1220');
    // Своя тема у меню: из боя переходим в неё плавно, без обрыва
    music.play('menu');
    // Вернулись в меню — в лобби мы снова свободны
    this.lobby?.idle();
    const f = CFG.FRAME;
    this.uiCam = this.cameras.add(f.left, f.top, CFG.VIEW_W, CFG.VIEW_H);
    this._measure();
    // Всё, что появляется в сцене, — интерфейс, кроме фона: он помечается
    // отдельно в _backdrop, а остальное разводится по камерам здесь.
    const assignCamera = (go) => {
      // Лобби живёт и когда меню уснуло, и может дорисовать список уже
      // без камер — тогда просто нечего разводить
      const bg = this.cameras?.main;
      if (!bg || !this.uiCam) return;
      if (this._addingBackdrop) this.uiCam.ignore(go);
      else bg.ignore(go);
    };
    this.events.on('addedtoscene', assignCamera);
    this.events.once('shutdown', () => this.events.off('addedtoscene', assignCamera));
    // Открылось достижение (скин из коробки, серия дней, промокод) —
    // плашкой сверху, поверх любого раздела
    this.achToasts = new AchToasts(this, {
      adopt: (o) => o.setDepth(80),
      place: () => ({ x: this.W / 2, y: 14, center: true }),
    });
    const offAch = onAchievement((list) => this.achToasts.push(list));
    this.events.once('shutdown', offAch);
    this._backdrop();
    this.dressing = null;   // с прошлого захода в меню — уже убрано вместе со сценой
    this._dress();
    this._initScroll();
    // Коробки за миссии, пройденные раньше, чем появились скины
    syncCampaignBoxes();
    // Открыли игру по кнопке «♟ Сделать ход» или по карточке друга: сразу
    // экран «открываю партию», а не главное меню с «ИГРАТЬ» — иначе за
    // пару секунд загрузки новичок жал «ИГРАТЬ» и уходил не туда
    const params = new URLSearchParams(globalThis.location?.search ?? '');
    const toDuel = !this.registry.get('duelLinkUsed')
      && ((/^\d+$/.test(params.get('duel') ?? '')) || Boolean(startDuelCode()) || Boolean(startDuelId())
        || /^\d+$/.test(params.get('raid') ?? '') || Boolean(startRaidCode()));
    if (toDuel) this._showOpening();
    else this.showRoot();

    this._routeReturn();
    this._routeLink(params);
    this._subscribe();
  }

  /** Вернулись из боя — в тот раздел, откуда в него шли (RETURN_TO). */
  _routeReturn() {
    const to = this.registry.get('returnTo');
    if (!Object.hasOwn(RETURN_TO, to)) return;
    this.registry.set('returnTo', null);
    const section = RETURN_TO[to];
    // Почему вернули (registry 'menuNote', один раз) — подписью поверх раздела
    const note = this.registry.get('menuNote');
    this.registry.set('menuNote', null);
    if (section) {
      this.time.delayedCall(30, () => {
        this[section]();
        if (note) this._toast(note, { hold: 3500 });
      });
    }
  }

  /**
   * Турнир после турнирного боя или глубокая ссылка из сообщения бота —
   * одно из них, по старшинству; каждая ссылка — один раз за запуск.
   */
  _routeLink(params) {
    // Вернулись из турнирного матча — сразу к сетке. Пришли по кнопке бота
    // (?tour=ID или ?tour=list) — к турнирам, один раз за запуск.
    const back = this.registry.get('returnTour');
    const fromLink = params.get('tour');
    if (back) {
      this.registry.set('returnTour', null);
      this.time.delayedCall(50, () => this.openTournaments(back));
    } else if (fromLink && !this.registry.get('tourLinkUsed')) {
      this.registry.set('tourLinkUsed', true);
      this.time.delayedCall(300, () => this.openTournaments(/^\d+$/.test(fromLink) ? Number(fromLink) : null));
    } else if (/^[a-z0-9]{3,40}$/i.test(params.get('rival') ?? '') && !this.registry.get('rivalLinkUsed')) {
      // «⚔️ Вызвать» из сообщения «X обогнал тебя» — сразу вызов на дуэль
      this.registry.set('rivalLinkUsed', true);
      this.time.delayedCall(400, () => this.duelChallenge({ id: params.get('rival'), name: 'обидчика' }));
    } else if (params.get('top') === '1' && !this.registry.get('topLinkUsed')) {
      // «🏆 Открыть рейтинг» из сообщения об итогах сезона
      this.registry.set('topLinkUsed', true);
      this.time.delayedCall(300, () => this._openRating('all'));
    } else if (params.get('top') === 'friends' && !this.registry.get('topLinkUsed')) {
      // Кнопка из сообщения бота «друг тебя обогнал» — сразу к топу друзей
      this.registry.set('topLinkUsed', true);
      this.time.delayedCall(300, () => this._openRating('friends'));
    } else if (params.get('duels') === '1' && !this.registry.get('duelLinkUsed')) {
      // «⚔️ Дуэли» из сообщения бота «дуэль отменена» — к списку дуэлей
      this.registry.set('duelLinkUsed', true);
      this.time.delayedCall(300, () => { this.duelsFrom = 'tab'; this.showDuels(); });
    } else if (/^\d+$/.test(params.get('duel') ?? '') && !this.registry.get('duelLinkUsed')) {
      // Кнопка «⚔️ Ходить» из сообщения бота — сразу в дуэль
      this.registry.set('duelLinkUsed', true);
      this.time.delayedCall(100, () => this.openDuel(Number(params.get('duel'))));
    } else if (startDuelId() && !this.registry.get('duelLinkUsed')) {
      // «Открыть дуэль» с карточки вызова в группе (startapp=dl_<id>)
      this.registry.set('duelLinkUsed', true);
      this.time.delayedCall(100, () => this.openDuel(startDuelId()));
    } else if (startDuelCode() && !this.registry.get('duelLinkUsed')) {
      // Ссылка на дуэль от друга: принимаем и сразу в неё
      this.registry.set('duelLinkUsed', true);
      this.time.delayedCall(100, () => this.joinDuelByCode(startDuelCode()));
    } else if (/^\d+$/.test(params.get('raid') ?? '') && !this.registry.get('duelLinkUsed')) {
      // «👹 Ходить» из сообщения бота — сразу в бой с боссом
      this.registry.set('duelLinkUsed', true);
      this.time.delayedCall(100, () => this.openRaid(Number(params.get('raid'))));
    } else if (startRaidCode() && !this.registry.get('duelLinkUsed')) {
      // Место в пати по ссылке друга
      this.registry.set('duelLinkUsed', true);
      this.time.delayedCall(100, () => this.joinRaidByCode(startRaidCode()));
    } else if (params.get('raids') === '1' && !this.registry.get('duelLinkUsed')) {
      // «👹 К боссам» из сообщения «бой не засчитан»
      this.registry.set('duelLinkUsed', true);
      this.time.delayedCall(300, () => this.showRaid());
    } else if (startPartyCode() && !this.registry.get('partyLinkUsed')) {
      // Ссылка в «Лобби» от друга — сразу в комнату ожидания
      this.registry.set('partyLinkUsed', true);
      this.time.delayedCall(100, () => this.joinParty(startPartyCode()));
    }
  }

  /** Клавиша ESC, поворот экрана, вход и выход — и уборка при остановке сцены. */
  _subscribe() {
    // ESC — на главный. С экрана поиска и стола — как «Отменить»: иначе
    // лобби продолжает искать или держать стол и потом утаскивает в бой
    // с любого другого экрана
    this.input.keyboard?.on('keydown-ESC', () => {
      this._leaveLobby();
      this.showRoot();
    });

    // Повернули телефон или уехала панель браузера — раскладка считается
    // от ширины экрана, поэтому раздел перерисовывается целиком.
    this.game.events.on('worms-resize', this._relayout, this);
    // Скины доехали фоном (BootScene) — показать настоящие вместо смайликов
    const redraw = () => {
      if (!this.section) return;
      // Поверх раздела окно (открывают коробку, карточка боя) — перерисовка
      // убрала бы его: подождём, пока закроют
      if (this.modalShade?.active) {
        this.lateTimer?.remove();
        this.lateTimer = this.time.delayedCall(500, redraw);
        return;
      }
      const y = this.scrollY;
      this.section.call(this);
      if (this.scrollMax > 0) this._setScroll(y);
    };
    const onSkins = () => { if (this.lateArt) redraw(); };
    this.game.events.on('worms-skins', onSkins);
    // Меню открылось с тем, что лежит на устройстве, а с сервера пришло свежее (platform/sync.js)
    const offSaves = onSavesChanged(redraw);
    this._flushLive();
    // Telegram узнал, стоит ли иконка на экране Домой: кнопка появляется
    // или пропадает
    const offHome = onHomeScreenChange(() => {
      if (this.section === this.showRoot) this.showRoot();
    });
    // Вошли, вышли, сменили ник, сервер прислал свежий рейтинг — разделы с
    // профилем перерисовываются
    const offAccount = onAccountChange(() => {
      this._flushLive();
      this._topExpire();
      if ([this.showRoot, this.showOnline, this.showTop].includes(this.section)) this.section.call(this);
    });
    const offSettled = onDuelSettled((d) => this._duelSettled(d));
    this.events.once('shutdown', () => {
      offSettled();
      offSaves();
      this.game.events.off('worms-resize', this._relayout, this);
      this.game.events.off('worms-skins', onSkins);
      offHome();
      offAccount();
      closeOverlay();
      // Меню уснуло — никакой раздел не «открыт»: проверки вида
      // section === showX в запоздалых ответах (лобби, дуэли, сезон) не
      // должны рисовать в остановленную сцену. Таймеры сцены погасли вместе
      // с ней — окно серии надо будет запланировать заново
      this.section = null;
      this.streakWait = null;
    });
  }

  /**
   * Живой рейтинговый бой не отчитался (net/liveReport.js): итог не дошёл —
   * дослать; брошен — подождать, пока соперник заберёт победу, и признать
   * поражение. Зовётся на входе в меню и после входа в аккаунт.
   */
  _flushLive() {
    const due = liveDue();
    if (due === null) return;
    this.liveTimer?.remove();
    this.liveTimer = this.time.delayedCall(due + 500, () => {
      flushLive().then((r) => {
        if (!r?.left || !this.section) return;
        forgetSession(r.room);   // «Вернуться в бой» — уже некуда
        if (r.status !== 'confirmed') return;
        if (this.section === this.showRoot) this.showRoot();
        this._toast('Ты не вернулся в бой — он засчитан как поражение', { hold: 4000, stroke: true });
      });
    });
  }

  /** Новый размер экрана: камера, размеры, фон — и текущий раздел заново. */
  _relayout() {
    const f = CFG.FRAME;
    this.uiCam.setViewport(f.left, f.top, CFG.VIEW_W, CFG.VIEW_H);
    this._measure();
    this.backdropImage?.destroy();
    this.textures.remove('menu-bg');
    this._backdrop();
    this._dress();
    (this.section ?? this.showRoot).call(this);
  }

  /**
   * Размеры раскладки. Разделы размечены под высоту 720; в портрете экран
   * выше: камера интерфейса прокручена на oy, так что y=0 раздела
   * оказывается на oy экрана. Что прижато к низу экрана (назад, вкладки),
   * считается от bottomY.
   */
  _measure() {
    this.W = CFG.VIEW_W;
    this.H = CFG.VIEW_H;
    this.portrait = this.H > this.W;
    // В вертикальном телефоне раздел начинается у верха экрана, как любой
    // экран в приложении; раньше блок висел посередине, а сверху и снизу
    // зияла пустота. В высоком ландшафте (планшет) — по центру, как было.
    this.oy = this.portrait ? 56 : Math.max(0, Math.round((this.H - CFG.VIEW_BASE) / 2));
    this.scrollY = 0;
    this.uiCam.scrollY = -this.oy;
  }

  /**
   * Прокрутка раздела пальцем и колёсиком — там, где он длиннее экрана
   * (скины на телефоне). Раздел сам говорит, докуда он доходит
   * (_scrollable); «назад» и вкладки прибиты к экрану и не уезжают.
   * Протянул — это прокрутка, а не нажатие: _dragging гасит тап у кнопок
   * и вкладок. Подписка — на всю сцену, раз за create().
   */
  _initScroll() {
    this.scrollMax = 0;
    this.scrollY = 0;
    let start = null;
    this.input.on('pointerdown', (p) => {
      this._dragging = false;
      start = this.scrollMax > 0 ? { y: p.y, s: this.scrollY } : null;
    });
    this.input.on('pointermove', (p) => {
      if (!start || !p.isDown) return;
      const dy = p.y - start.y;
      if (!this._dragging && Math.abs(dy) < 10) return;
      this._dragging = true;
      this._setScroll(start.s - dy);
    });
    this.input.on('pointerup', () => { start = null; });
    this.input.on('wheel', (p, objs, dx, dy) => { if (this.scrollMax > 0) this._setScroll(this.scrollY + dy); });
  }

  /** Прокрутить раздел на v (в пределах 0…scrollMax). */
  _setScroll(v) {
    this.scrollY = Math.max(0, Math.min(this.scrollMax, v));
    this.uiCam.scrollY = -this.oy + this.scrollY;
  }

  /**
   * Раздел доходит до bottom (в своих координатах): если ниже экрана — можно
   * крутить. Внизу оставлено footH (полка вкладок, её ставит _tabs) или 96
   * под «назад».
   */
  _scrollable(bottom) {
    this.scrollMax = Math.max(0, Math.round(bottom - this.bottomY(this.footH ?? 96)));
    this._setScroll(this.scrollY);
  }

  /** y в координатах раздела для точки на расстоянии d от низа экрана. */
  bottomY(d) { return this.H - this.oy - d; }

  /**
   * y в координатах раздела для точки на расстоянии d от верха экрана — с
   * учётом прокрутки: окно поверх раздела встаёт по экрану, а не по разделу.
   */
  topY(d) { return d - this.oy + (this.scrollY ?? 0); }

  /**
   * Небо и силуэт холмов во весь канвас (текстура 'menu-bg', пересобирается
   * при смене размера): пустой тёмный экран смотрелся заготовкой.
   */
  _backdrop() {
    const W = this.scale.width, H = this.scale.height;   // весь канвас
    const key = 'menu-bg';
    if (!this.textures.exists(key)) {
      const tex = this.textures.createCanvas(key, W, H);
      const ctx = tex.getContext();
      // Нарисованный закат с холмами — как небо в бою, во весь экран
      // («cover»), сверху чуть темнее: на нём шапка с именем и лигой
      if (this.textures.exists('bg_classic')) {
        const img = this.textures.get('bg_classic').getSourceImage();
        const k = Math.max(W / img.width, H / img.height);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, (W - img.width * k) / 2, H - img.height * k, img.width * k, img.height * k);
        const shade = ctx.createLinearGradient(0, 0, 0, H);
        shade.addColorStop(0, 'rgba(14,20,40,0.55)');
        shade.addColorStop(0.3, 'rgba(14,20,40,0.12)');
        shade.addColorStop(0.7, 'rgba(14,20,40,0.05)');
        shade.addColorStop(1, 'rgba(14,20,40,0.35)');
        ctx.fillStyle = shade;
        ctx.fillRect(0, 0, W, H);
        tex.refresh();
        this._addingBackdrop = true;
        this.backdropImage = this.add.image(0, 0, key).setOrigin(0, 0).setDepth(-10);
        this._addingBackdrop = false;
        return;
      }
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, '#1b2a4a');
      sky.addColorStop(0.55, '#2c3f5e');
      sky.addColorStop(1, '#55407a');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);

      // Три гряды холмов той же формы, что и в игре: сумма синусоид
      const bands = [
        { y: H * 0.62, amp: 26, freq: 0.004, color: 'rgba(20,28,44,0.55)' },
        { y: H * 0.74, amp: 34, freq: 0.0026, color: 'rgba(14,20,32,0.75)' },
        { y: H * 0.88, amp: 22, freq: 0.0061, color: '#0b1018' },
      ];
      for (const b of bands) {
        ctx.beginPath();
        ctx.moveTo(0, H);
        for (let x = 0; x <= W; x += 4) {
          const y = b.y + Math.sin(x * b.freq) * b.amp + Math.sin(x * b.freq * 2.7) * b.amp * 0.4;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(W, H);
        ctx.closePath();
        ctx.fillStyle = b.color;
        ctx.fill();
      }
      tex.refresh();
    }
    this._addingBackdrop = true;
    this.backdropImage = this.add.image(0, 0, key).setOrigin(0, 0).setDepth(-10);
    this._addingBackdrop = false;
  }

  /** Праздничное поверх задника (ui/holiday.js); после поворота — заново под новый размер. */
  _dress() {
    for (const o of this.dressing ?? []) { this.tweens.killTweensOf(o); o.destroy(); }
    this._addingBackdrop = true;
    this.dressing = dressBackdrop(this, this.scale.width, this.scale.height);
    this._addingBackdrop = false;
  }

  /**
   * В бой: описание партии (core/match.js) — в registry 'match', зерно и
   * биом — рядом; дальше всё решает GameScene.
   */
  start(match) {
    this.registry.set('match', match);
    this.registry.set('seed', match.seed ?? null);
    this.registry.set('forceBiome', match.biome ?? null);
    this.scene.start('Game');
  }
}

mixin(MenuScene, WidgetsPart, RootPart, ProgressPart, ShopPart, ModesPart, LegacyPart,
  RatingPart, SeasonPart, OnlinePart, DuelsPart, AccountPart, PartyPart, PuzzlesPart, StoryPart, RaidPart);
