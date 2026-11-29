import { UI, font, ensureButton, ensureIcon, hasArt, ensureArt } from '../ui/theme.js';
import { CFG, TEAM_COLORS, TEAM_NAMES } from '../config.js';
import { MISSIONS, loadProgress, isUnlocked } from '../campaign/missions.js';
import { objectiveText } from '../campaign/objectives.js';
import {
  quickMatch, campaignMatch, onlineMatch, towerMatch, rookieMatch, tutorialMatch, fallbackMatch, challengeMatch, ascentMatch, dailyMatch, partyMatch, QUICK_OPTIONS,
} from '../core/match.js';
import { CHALLENGES, challengeOpen, totalStars, STAR_COINS } from '../campaign/challenges.js';
import { ASCENT, CHAPTERS, ascentOpen, bossName, chapterOf } from '../campaign/ascent.js';
import { AFFIXES, DEFAULT_AFFIXES } from '../entities/Affixes.js';
import { ascentDone, ascentStars, claimChapterBoxes } from '../platform/ascent.js';
import { challengeStars } from '../platform/challenges.js';
import { onboardStage, isNewbie } from '../platform/onboard.js';
import { pathState, claimPath, markInvited } from '../platform/path.js';
import { currentGoal } from '../platform/nextgoal.js';
import { dailyTowerStreak, dailyTowerWon } from '../platform/dailytower.js';
import { streakBonus } from '../core/dailytower.js';
import { SHAPES } from '../core/shapes.js';
import { randomRoom, copyText } from '../net/transport.js';
import { isCasualRoom, isTowerRoom } from '../net/rooms.js';
import { Lobby } from '../net/lobby.js';
import { pendingSession, forgetSession } from '../net/session.js';
import {
  syncMe, fetchTop, myRank, loggedIn, onAccountChange, track,
  trackStep, prepareChallenge, prepareDuelChallenge, fetchDailyTower, redeemPromo, fetchFriends, inviteFriend,
  fetchDuels, fetchDuel, createDuel, joinDuel, resignDuel, fetchSeason, fetchShop, fetchFeed,
} from '../net/server.js';
import { duelMatch, flushPendingTurns } from '../net/duel.js';
import { shareChessInvite } from '../net/invite.js';
import { openAccountDialog } from '../ui/AccountDialog.js';
import { openTournaments } from '../ui/Tournaments.js';
import { askText, closeOverlay, openOverlay, closeButton, el } from '../ui/Overlay.js';
import { makeTransport } from '../net/connect.js';
import { player } from '../platform/player.js';
import {
  inviteLink as tgInviteLink, shareRoom, shareMessage, canOfferHomeScreen, addToHomeScreen, onHomeScreenChange,
  haptic, inTelegram, botLink, refLink, shareLink, duelLink, startDuelCode,
} from '../platform/telegram.js';
import { leagueOf, nextLeague, leagueProgress, toNextLeague, leagueLabel, LEAGUES } from '../platform/league.js';
import { BOT_LEVELS } from '../ai/Bot.js';
import { isDesktop, setUiMode, aimScheme, setAimScheme } from '../platform/device.js';
import { sfx } from '../audio/Sfx.js';
import { music } from '../audio/Music.js';
import { SKINS, SKIN_BY_ID, BOX_SKINS, RARITY, RARITY_ORDER, skinPrice, rewardMissions } from '../core/skins.js';
import {
  skinState, equippedSkin, equipSkin, openSkinBox, syncCampaignBoxes, buySkin, applyServerOwned, grantBoxes,
} from '../platform/skins.js';
import {
  TASK_BY_ID, BOX_PRICE, STREAK_COINS, STREAK_BOX_DAY, streakReady, dayKey, claimStreak,
  FREEZE_PRICE, FREEZE_MAX,
} from '../core/daily.js';
import {
  dailyState, rewardWaiting, claimDailyTask, claimDailyStreak, buyBox, buyStreakFreeze,
} from '../platform/daily.js';
import { COSMETICS, KINDS, KIND_NAMES, item as cosItem } from '../core/cosmetics.js';
import { cosState, buyCosmetic, equipCosmetic } from '../platform/cosmetics.js';
import { fitScale } from '../core/assets.js';
import { XP, TABLE_END, rewardFor, COS_LABEL } from '../core/levels.js';
import { levelState } from '../platform/levels.js';
import { LANG, setLang } from '../i18n/index.js';
import { GROUPS } from '../core/achievements.js';
import { achState, checkAchievements, notePromo, onAchievement } from '../platform/achievements.js';
import { AchToasts } from '../ui/AchToast.js';

/**
 * Меню.
 *
 * Один экран на всё: разделы переключаются перерисовкой, отдельных сцен под
 * каждый нет — так проще держать общий фон и не гонять загрузку по кругу.
 *
 * Разделы:
 *   быстрая игра — случайная карта, соперник рядом или бот;
 *   кампания     — миссии с фиксированной картой и условиями;
 *   онлайн       — лобби: создать комнату или войти по коду.
 *
 * Кнопки складываются в this.buttons — по ним ходит тест, чтобы не считать
 * раскладку у себя заново.
 */
/** Русское склонение: 1 день, 2 дня, 5 дней. */
function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/** Когда друг был в игре: «сегодня», «вчера», «3 дн. назад», «давно». */
function seenText(at) {
  if (!at) return '';
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  if (at >= midnight.getTime()) return 'в игре сегодня';
  const days = Math.ceil((midnight.getTime() - at) / 86400_000);
  if (days <= 1) return 'в игре вчера';
  return days > 30 ? 'в игре давно' : `в игре ${days} дн. назад`;
}

/** Сколько осталось на ход: «23 ч», «40 мин». */
function leftText(deadline) {
  const ms = Math.max(0, (deadline ?? 0) - Date.now());
  // Вверх: только что начатый ход — «24 ч», как в сообщении бота
  if (ms >= 3600_000) return `${Math.ceil(ms / 3600_000)} ч`;
  return `${Math.max(1, Math.round(ms / 60_000))} мин`;
}

/** Через сколько секунд поиска без соперника предлагается бой с ботом. */
const FALLBACK_AFTER = 20;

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
    this._initScroll();
    // Коробки за миссии, пройденные раньше, чем появились скины
    syncCampaignBoxes();
    // Открыли игру по кнопке «♟ Сделать ход» или по карточке друга: сразу
    // экран «открываю партию», а не главное меню с «ИГРАТЬ» — иначе за
    // пару секунд загрузки новичок жал «ИГРАТЬ» и уходил не туда
    const params0 = new URLSearchParams(globalThis.location?.search ?? '');
    const toDuel = !this.registry.get('duelLinkUsed')
      && ((/^\d+$/.test(params0.get('duel') ?? '')) || Boolean(startDuelCode()));
    if (toDuel) this._showOpening();
    else this.showRoot();

    // Вернулись из турнирного матча — сразу к сетке. Пришли по кнопке бота
    // (?tour=ID или ?tour=list) — к турнирам, один раз за запуск.
    // Из испытания — обратно к их списку
    if (this.registry.get('returnTo') === 'challenges') {
      this.registry.set('returnTo', null);
      this.time.delayedCall(30, () => this.showChallenges());
    }
    if (this.registry.get('returnTo') === 'daily') {
      this.registry.set('returnTo', null);
      this.time.delayedCall(30, () => this.showDailyTower());
    }
    if (this.registry.get('returnTo') === 'ascent') {
      this.registry.set('returnTo', null);
      this.time.delayedCall(30, () => this.showAscent());
    }
    if (this.registry.get('returnTo') === 'duels') {
      this.registry.set('returnTo', null);
      this.time.delayedCall(30, () => this.showDuels());
    }
    // «Что дальше» с экрана итога — в свой раздел
    const goalTo = { tasks: 'showTasks', skins: 'showSkins', road: 'showRoad', achievements: 'showAchievements' }[this.registry.get('returnTo')];
    if (goalTo) {
      this.registry.set('returnTo', null);
      this.time.delayedCall(30, () => this[goalTo]());
    }
    if (this.registry.get('returnTo') === 'root') this.registry.set('returnTo', null);
    const back = this.registry.get('returnTour');
    const params = new URLSearchParams(globalThis.location?.search ?? '');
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
      this.time.delayedCall(300, () => { this.topFrom = 'tab'; this.showTop('rating', 'all'); });
    } else if (params.get('top') === 'friends' && !this.registry.get('topLinkUsed')) {
      // Кнопка из сообщения бота «друг тебя обогнал» — сразу к топу друзей
      this.registry.set('topLinkUsed', true);
      this.time.delayedCall(300, () => { this.topFrom = 'tab'; this.showTop('rating', 'friends'); });
    } else if (/^\d+$/.test(params.get('duel') ?? '') && !this.registry.get('duelLinkUsed')) {
      // Кнопка «⚔️ Ходить» из сообщения бота — сразу в дуэль
      this.registry.set('duelLinkUsed', true);
      this.time.delayedCall(100, () => this.openDuel(Number(params.get('duel'))));
    } else if (startDuelCode() && !this.registry.get('duelLinkUsed')) {
      // Ссылка на дуэль от друга: принимаем и сразу в неё
      this.registry.set('duelLinkUsed', true);
      this.time.delayedCall(100, () => this.joinDuelByCode(startDuelCode()));
    }

    // ESC — на главный. С экрана поиска и стола — как «Отменить»: иначе
    // лобби продолжает искать или держать стол и потом утаскивает в бой
    // с любого другого экрана
    this.input.keyboard?.on('keydown-ESC', () => {
      if (this.lobby?.state === 'searching') this.lobby.search(false);
      if (this.hosting) { this.hosting = null; this.lobby?.unhost(); }
      this.showRoot();
    });

    // Повернули телефон или уехала панель браузера — раскладка считается
    // от ширины экрана, поэтому раздел перерисовывается целиком.
    this.game.events.on('worms-resize', this._relayout, this);
    // Telegram узнал, стоит ли иконка на экране Домой: кнопка появляется
    // или пропадает
    const offHome = onHomeScreenChange(() => {
      if (this.section === this.showRoot) this.showRoot();
    });
    // Вошли, вышли, сменили ник, сервер прислал свежий рейтинг — разделы с
    // профилем перерисовываются
    const offAccount = onAccountChange(() => {
      if ([this.showRoot, this.showOnline, this.showTop].includes(this.section)) this.section.call(this);
    });
    this.events.once('shutdown', () => {
      this.game.events.off('worms-resize', this._relayout, this);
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

  _relayout() {
    const f = CFG.FRAME;
    this.uiCam.setViewport(f.left, f.top, CFG.VIEW_W, CFG.VIEW_H);
    this._measure();
    this.backdropImage?.destroy();
    this.textures.remove('menu-bg');
    this._backdrop();
    (this.section ?? this.showRoot).call(this);
  }

  /**
   * Размеры раскладки. Разделы размечены под высоту 720; в портрете экран
   * выше, и содержимое центрируется по вертикали: камера интерфейса
   * прокручена на oy, так что y=0 раздела оказывается на oy экрана. Что
   * прижато к низу экрана (назад, «на экран Домой»), считается от bottomY.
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
   * (_scrollable); «назад» прибита к экрану и не уезжает.
   * Протянул — это прокрутка, а не нажатие: кнопка под пальцем не сработает.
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

  _setScroll(v) {
    this.scrollY = Math.max(0, Math.min(this.scrollMax, v));
    this.uiCam.scrollY = -this.oy + this.scrollY;
  }

  /** Раздел доходит до y (в своих координатах): если ниже экрана — можно крутить. */
  _scrollable(bottom) {
    this.scrollMax = Math.max(0, Math.round(bottom - this.bottomY(96)));
    this._setScroll(this.scrollY);
  }

  /** y в координатах раздела для точки на расстоянии d от низа экрана. */
  bottomY(d) { return this.H - this.oy - d; }

  /** Небо и силуэт холмов: пустой тёмный экран смотрелся заготовкой. */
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

  // ------------------------------------------------------------- разделы

  _clear() {
    for (const o of this.items) o.destroy();
    // Новый раздел — снова сверху и без прокрутки, пока он сам не попросит
    this.scrollMax = 0;
    this._setScroll?.(0);
    this.items = [];
    this.buttons = {};
    this.buttonTexts = {};
    this.copiedLabel = null;
    // Любой раздел рисуется заново после того, что могло сдвинуть вехи и
    // коллекцию (коробка, покупка, серия дней): тут их и проверяем
    checkAchievements();
  }

  _title(text, sub = '') {
    const t = this.add.text(this.W / 2, 54, text, font(44, 800, UI.accent)).setOrigin(0.5, 0);
    this.items.push(t);
    if (sub) {
      this.items.push(this.add.text(this.W / 2, 106, sub, font(this.fs(15), 700, UI.textDim))
        .setOrigin(0.5, 0));
    }
    return t;
  }

  /**
   * Кнопка меню. Ширина фиксированная, чтобы столбец читался как список,
   * а не как набор разных плашек.
   */
  _button(key, x, y, label, hint, onTap, {
    w = 420, h = 66, variant = 'normal', enabled = true, into = null, big = false,
    titleSize = null, hintSize = null, icon = null,
  } = {}) {
    const texKey = `menu-btn-${w}x${h}-${variant}`;
    ensureButton(this, texKey, w, h, variant);
    const img = this.add.image(x, y, texKey).setOrigin(0.5);
    const alpha = enabled ? 1 : 0.45;
    img.setAlpha(alpha);
    // На нарисованной дощечке подписи светлые: серый и бурый на дереве тонут
    const art = hasArt(this, variant);

    // big — главная кнопка экрана: надпись вдвое крупнее обычной
    const title = this.add.text(x, big ? y - h * 0.13 : hint ? y - 10 : y, label,
      font(titleSize ?? (big ? 42 : isDesktop() ? (hint ? 20 : h < 50 ? 17 : 22) : (hint ? 23 : h < 50 ? 20 : 25)),
        800, enabled ? UI.text : UI.textDim))
      .setOrigin(0.5).setAlpha(alpha);
    if (!big && hint && h >= 80) title.setY(y - h * 0.16);
    this.items.push(img, title);
    into?.push(img, title);
    // Значок слева от надписи (нарисованный предмет вместо эмодзи): пара
    // «значок + надпись» стоит по центру кнопки
    // На двухстрочной (с подписью) кнопке — значок у левого края, по высоте
    // кнопки: иначе он наезжает на подпись
    if (icon && this.textures.exists(icon)) {
      const side = Boolean(hint) && !big;
      const size = side ? Math.min(h * 0.72, 66) : Math.min(h * (big ? 0.62 : 0.74), big ? 84 : 58);
      const ic = this.add.image(0, side ? y : title.y, icon).setScale(fitScale(this, icon, size)).setAlpha(alpha);
      if (side) {
        ic.setX(x - w / 2 + 22 + ic.displayWidth / 2);
      } else {
        const gap = 10, total = ic.displayWidth + gap + title.width;
        ic.setX(x - total / 2 + ic.displayWidth / 2);
        title.setX(x - total / 2 + ic.displayWidth + gap + title.width / 2);
      }
      this.items.push(ic);
      into?.push(ic);
    }
    let sub = null;
    if (hint) {
      sub = this.add.text(x, big ? y + h * 0.27 : h >= 80 ? y + h * 0.2 : y + 15, hint,
        font(hintSize ?? (big ? 20 : this.fs(12)), 700,
          art ? '#fff1d6' : big ? '#ffe9c2' : variant === 'active' ? '#4a3408' : UI.textDim))
        .setOrigin(0.5).setAlpha(alpha);
      this.items.push(sub);
      into?.push(sub);
    }
    // Надписи кнопки — чтобы обновлять подсказку на месте (счётчик поиска)
    this.buttonTexts ??= {};
    this.buttonTexts[key] = { title, sub };
    // Действие кнопки — чтобы нажать её из кода (вызов друга с главного экрана)
    this.buttonHandlers ??= {};
    this.buttonHandlers[key] = enabled ? onTap : null;

    if (enabled) {
      img.setInteractive({ useHandCursor: true });
      img.on('pointerdown', () => { img.setScale(0.97).setTint(0xcccccc); haptic('tap'); });
      const release = () => img.setScale(1).clearTint();
      img.on('pointerout', release);
      img.on('pointerup', () => { release(); if (!this._dragging) onTap(); });
    }
    // Координаты для тестов — экранные (раздел прокручен на oy)
    this.buttons[key] = { x, y: y + this.oy, w, h, enabled };
    return img;
  }

  /**
   * Полоса лиги: где игрок внутри своей ступени и сколько до следующей.
   *
   * Голое число рейтинга не говорит ни много это, ни мало. Полоса отвечает
   * на оба вопроса сразу — видно и положение внутри лиги, и цель.
   */
  _leagueBar(cx, y, rating, w = 420, size = 12) {
    const h = size > 12 ? 14 : 10;
    const cur = leagueOf(rating);
    const next = nextLeague(rating);
    const left = cx - w / 2;

    const fill = Math.max(3, Math.round(w * leagueProgress(rating)));
    if (hasArt(this, 'groove') && hasArt(this, 'fill')) {
      // Нарисованный желобок и золотая заливка: толще прежней полоски
      const gh = h + 12;
      this.items.push(this.add.image(left - 6, y - gh / 2 - 6, ensureArt(this, `menu-groove-${w}x${gh}`, w, gh, 'groove', 0.4)).setOrigin(0, 0));
      const fw = Math.max(gh, Math.round((w - 8) * leagueProgress(rating)));
      this.items.push(this.add.image(left - 2, y - (gh - 8) / 2 - 6, ensureArt(this, `menu-fill-${fw}x${gh - 8}`, fw, gh - 8, 'fill', 0.4)).setOrigin(0, 0));
    } else {
      this.items.push(this.add.rectangle(left, y, w, h, 0x0b1220, 0.85).setOrigin(0, 0.5));
      this.items.push(this.add.rectangle(left, y, fill, h, cur.color).setOrigin(0, 0.5));
    }

    this.items.push(this.add.text(left, y + 14, cur.name, font(size, 800, cur.text))
      .setOrigin(0, 0));
    // Почти дотянул — одна победа: так и сказать, ярко и с пульсом
    const gap = next ? toNextLeague(rating) : null;
    const close = gap != null && gap <= 24;
    const hint = this.add.text(left + w, y + 14,
      next ? (close ? `одна победа до «${next.name}»!` : `до «${next.name}» ещё ${gap}`) : 'выше некуда',
      font(size, close ? 900 : 700, close ? '#ffd166' : UI.textDim)).setOrigin(1, 0);
    this.items.push(hint);
    if (close) this.tweens.add({ targets: hint, alpha: 0.55, duration: 650, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  }

  _back(onTap = () => this.showRoot()) {
    const n = this.items.length;
    this._button('back', 108, this.bottomY(52), '← назад', '', onTap, { w: 180, h: 60, titleSize: 22 });
    // Не прокручивается вместе с разделом: без прокрутки камеры (oy) — на
    // своё экранное место, и поверх содержимого
    for (const o of this.items.slice(n)) o.setScrollFactor(0).setY(o.y + this.oy).setDepth(50);
  }

  /**
   * Кегль для мелкого текста. На телефоне логический пиксель — около
   * половины экранного, и 12-й кегль выходит в шесть точек: не читается.
   * Под пальцы мелкие подписи на четверть крупнее, на ПК — как были.
   */
  fs(n) { return isDesktop() ? n : Math.round(n * 1.3); }

  /** Вертикальный телефон: кнопки во всю ширину и крупные, в столбик. */
  get roomy() { return this.portrait && !isDesktop(); }

  /** Размеры крупной кнопки-строки для вертикального экрана. */
  get rowStyle() {
    return { w: Math.min(this.W - 64, 620), h: 92, titleSize: 28, hintSize: 18 };
  }

  /** y от верха экрана в координатах раздела (сам раздел сдвинут на oy). */
  // С учётом прокрутки: окно поверх раздела встаёт по экрану, а не по разделу
  topY(d) { return d - this.oy + (this.scrollY ?? 0); }

  /** Маленькая квадратная кнопка со значком. */
  _iconButton(key, x, y, icon, onTap, size = 52) {
    const texKey = `menu-icon-btn-${size}`;
    ensureButton(this, texKey, size, size, 'normal');
    const img = this.add.image(x, y, texKey).setOrigin(0.5);
    const glyph = this.add.image(x, y, ensureIcon(this, icon, Math.round(size * 0.62)));
    this.items.push(img, glyph);
    img.setInteractive({ useHandCursor: true });
    img.on('pointerdown', () => { img.setScale(0.94); haptic('tap'); });
    img.on('pointerout', () => img.setScale(1));
    img.on('pointerup', () => { img.setScale(1); if (!this._dragging) onTap(); });
    this.buttons[key] = { x, y: y + this.oy, w: size, h: size, enabled: true };
    return img;
  }

  /**
   * Вкладки внизу экрана — как в любой игре на телефоне: большой палец
   * достаёт до них без перехвата. «Турниры» и «Профиль» открываются поверх
   * (это окна), «Бой» и «Топ» — разделы меню.
   * @returns {number} высота полосы
   */
  _tabs(active) {
    const W = this.W;
    const n = this.items.length;
    // Логический пиксель на телефоне — около половины экранного, поэтому
    // подписи здесь 19–20: меньше уже не читается
    const h = this.portrait ? 116 : 96;
    const y0 = this.bottomY(h);
    // Полоса — нарисованная деревянная полка с травой поверху (трава
    // свешивается над краем); без картинки — прежняя тёмная плашка
    const shelf = hasArt(this, 'shelf');
    const f = CFG.FRAME;
    if (shelf) {
      const lip = 34;
      const key = `menu-shelf-${W}x${h}`;
      ensureArt(this, key, W + 8, h + lip + 30, 'shelf', 1);
      this.items.push(this.add.image(W / 2, y0 - lip + (h + lip + 30) / 2, key));
    } else {
      this.items.push(this.add.rectangle(0, y0, W, h + 600, 0x0b1018, 0.94).setOrigin(0, 0));
      this.items.push(this.add.rectangle(0, y0, W, 2, 0xffffff, 0.09).setOrigin(0, 0));
    }
    // Под полосой — безопасная зона iPhone (полоска «домой»): её рисует не
    // uiCam, а камера фона, и там оставалась пустая тёмная щель под вкладками
    if (f.bottom > 0) {
      this._addingBackdrop = true;
      const fill = this.add.rectangle(0, f.top + this.H - h, this.scale.width, h + f.bottom + 4, shelf ? 0x5a3519 : 0x0b1018, shelf ? 1 : 0.94)
        .setOrigin(0, 0).setDepth(5);
      this._addingBackdrop = false;
      this.items.push(fill);
    }
    // Главное в игре — дуэли, рейтинг и скины: у каждого своя вкладка.
    // Задания, турниры и режимы — кнопками на «Бое»
    const tabs = [
      ['battle', 'Бой', 'battle', () => this.showRoot()],
      ['duels', 'Дуэли', 'scroll', () => { this.duelsFrom = 'tab'; this.showDuels(); }],
      // Топ и друзья — одна вкладка: сначала все и сезон, «Друзья» — переключателем
      ['top', 'Рейтинг', 'podium', () => { this.topFrom = 'tab'; this.showTop('rating', 'all'); }],
      ['skins', 'Скины', 'shirt', () => this.showShop()],
      ['account', 'Профиль', 'profile', () => this.openAccount()],
    ];
    // Нарисованные значки вкладок: бой — базука с бомбой, дуэли — свиток,
    // рейтинг — кубок, скины — плащ на вешалке, профиль — медаль-смайлик
    const ART_TAB = { battle: 'ui_tab_battle', duels: 'ui_tab_duels', top: 'ui_tab_rating', skins: 'ui_tab_skins', account: 'ui_tab_profile' };
    const span = Math.min(W, 960);
    const cell = span / tabs.length;
    const x0 = (W - span) / 2;
    tabs.forEach(([key, label, icon, onTap], i) => {
      const x = x0 + cell * (i + 0.5);
      const on = key === active;
      const drawn = this.textures.exists(ART_TAB[key]) ? ART_TAB[key] : null;
      const size = drawn ? (this.portrait ? 60 : 50) * (on ? 1.15 : 1) : this.portrait ? 48 : 40;
      const gy = y0 + h * (drawn ? 0.4 : 0.36) - (drawn && on ? 4 : 0);
      if (drawn && on && this.textures.exists('ui_tab_glow')) {
        const glow = this.add.image(x, gy, 'ui_tab_glow').setScale(fitScale(this, 'ui_tab_glow', size * 1.35)).setAlpha(0.7);
        this.tweens.add({ targets: glow, alpha: 0.4, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        this.items.push(glow);
      }
      const glyph = drawn
        ? this.add.image(x, gy, drawn).setScale(fitScale(this, drawn, size))
        : this.add.image(x, gy, ensureIcon(this, icon, size)).setAlpha(on ? 1 : 0.6);
      if (!drawn && on) glyph.setTint(0xffc247);
      const baseScale = glyph.scale;
      const text = this.add.text(x, y0 + h * 0.8, label,
        font(this.portrait && W < 640 ? 16 : 18, 800, on ? '#ffd166' : drawn ? '#fff1d6' : UI.textDim)).setOrigin(0.5);
      // Есть что забрать — красная точка на «Заданиях»
      // Красные точки — после первой победы: до неё новичку нужна одна «Играть»
      if (!on && !isNewbie() && ((key === 'skins' && skinState().boxes > 0)
        || (key === 'duels' && (this.duelsTurn ?? 0) > 0))) {
        this.items.push(this.add.circle(x + size * 0.5, gy - size * 0.42, 10, 0xff4d4d)
          .setStrokeStyle(3, 0x3a200c));
      }
      const zone = this.add.zone(x, y0 + h / 2, cell, h).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', () => { glyph.setScale(baseScale * 0.9); haptic('tap'); });
      zone.on('pointerout', () => glyph.setScale(baseScale));
      // Палец протянул список и отпустил на полке — это прокрутка, не тап
      zone.on('pointerup', () => { glyph.setScale(baseScale); if (!this._dragging) onTap(); });
      this.items.push(glyph, text, zone);
      if (on && !drawn) this.items.push(this.add.rectangle(x, y0 + 3, 54, 4, 0xffc247).setOrigin(0.5, 0));
      this.buttons[key] = { x, y: y0 + h / 2 + this.oy, w: cell, h, enabled: true };
    });
    // Как «назад»: не уезжают, когда раздел прокручивается (топ друзей)
    for (const o of this.items.slice(n)) o.setScrollFactor(0).setY(o.y + this.oy).setDepth(50);
    // Трава полки свешивается над ней — содержимое раздела держим выше
    return shelf ? h + 22 : h;
  }

  /** Чем запускает большая кнопка: последний выбранный вариант «Башни». */
  get playChoice() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem('worms.play.v1') ?? 'null'); } catch { saved = null; }
    // Пока игрок не выбрал бота сам и ни разу не победил — «Новичок»
    const level = saved && 'level' in saved ? saved.level : (onboardStage() === 'rookie' ? 'rookie' : 'fighter');
    return { level: level === null || BOT_LEVELS[level] ? level : 'fighter' };
  }

  set playChoice(v) {
    try { localStorage.setItem('worms.play.v1', JSON.stringify(v)); } catch { /* инкогнито */ }
  }

  /**
   * Главный экран. Одна большая кнопка — «Играть», остальное вокруг неё:
   * сверху кто ты и где в лиге, по центру твой боец, внизу вкладки. Всё
   * привязано к краям экрана, а не к блоку высотой 720: в вертикальном
   * телефоне раньше весь экран был пуст, а меню жалось в середину.
   */
  showRoot() {
    this.duelsFrom = null;
    this.section = this.showRoot;
    this.fromShop = false;
    this._clear();
    const W = this.W, cx = W / 2;
    const portrait = this.portrait;
    const me = player();
    const tabH = this._tabs('battle');
    const top = this.topY(0), bottom = this.bottomY(0);
    const pad = 28;

    // --- кто ты: щит лиги, имя, рейтинг ---
    const shieldKey = `ui_league_${leagueOf(me.rating).id}`;
    let nameX = pad;
    if (this.textures.exists(shieldKey)) {
      const shield = this.add.image(pad + 28, top + 40, shieldKey).setScale(fitScale(this, shieldKey, 62));
      shield.setInteractive({ useHandCursor: true });
      shield.on('pointerup', () => { if (!this._dragging) { haptic('tap'); this.topFrom = 'tab'; this.showTop('rating', 'all'); } });
      this.items.push(shield);
      nameX = pad + 66;
    }
    const name = this.add.text(nameX, top + 18, me.name, font(28, 800)).setOrigin(0, 0);
    // Пять тапов по имени — диагностика экрана (index.html): что видит
    // страница на самом деле, когда с телефона приходит «не весь экран»
    name.setInteractive();
    name.on('pointerdown', () => {
      this.diagTaps = (this.diagTaps ?? 0) + 1;
      if (this.diagTaps % 5 === 0) {
        this.diagOn = !this.diagOn;
        globalThis.__diag?.(this.diagOn);
      }
    });
    this.items.push(name);
    this._iconButton('sound', W - pad - 30, top + 36, sfx.muted ? 'mute' : 'sound',
      () => { sfx.setMuted(!sfx.muted); this.showRoot(); }, 60);
    // Музыка — отдельно от звука: эффекты оставить, мелодию выключить.
    // Общий «звук выкл» глушит и её, но переключатель помнит своё
    this._iconButton('music', W - pad - 96, top + 36, music.enabled ? 'music' : 'music-off',
      () => { music.toggle(); this.showRoot(); }, 60);
    this.items.push(this.add.text(W - pad - 142, top + 18,
      `${me.rating}${me.rank ? ` · место ${me.rank}` : ''}`, font(28, 800, UI.accent)).setOrigin(1, 0));
    this._leagueBar(cx, top + 84, me.rating, Math.min(W - pad * 2, 760), 18);
    // Монеты — вход в магазин: плашка с «+», как в любой игре. На узком
    // экране ряд плашек слева её бы накрыл — тогда она строкой ниже
    const coinY = W < 900 && canOfferHomeScreen() ? top + 222 : top + 156;
    this._coinShopLink(W - pad, coinY);

    // Настройки (прицел, язык, управление) — в профиле: на главном они
    // мешали «Играть». Здесь осталась только иконка на экран Домой, пока
    // Telegram говорит, что её нет
    let pillX = pad;
    if (canOfferHomeScreen()) {
      this._button('home', pillX + 125, top + 156, '⌂ На экран Домой', '', () => addToHomeScreen(), { w: 250, h: 48, titleSize: 19 });
      pillX += 260;
    }
    // Уровень — вход в «Дорогу наград». До первого выстрела его нет: новичку
    // нужна одна «Играть», а опыт он увидит на экране итога обучения.
    // Встаёт в ряд плашек, если там есть место, иначе — строкой ниже, слева
    // от магазина (на телефоне)
    if (onboardStage() !== 'tutorial') {
      const lw = 270;
      const inRow = pillX + lw <= W - pad - 316;
      this._levelBadge(inRow ? pillX : pad, inRow ? top + 156 : top + 222, lw);
    }

    // --- кнопки ---
    // Самый первый раз — одна «Играть»: это обучение (мишень, без ветра).
    // Дальше главное — «⚔️ ДУЭЛЬ» с соперником по силе; под ней — друг и
    // быстрый бой с ботом; ещё ниже — задания, турниры и режимы
    const tutorial = onboardStage() === 'tutorial';
    const rowW = Math.min(W - 48, 600);
    const choice = this.playChoice;
    let playY, playH;
    const quick = () => this.start(choice.level === 'rookie' && onboardStage() === 'rookie' ? rookieMatch() : towerMatch(choice.level));
    if (tutorial) {
      playH = portrait ? 128 : 104;
      playY = bottom - tabH - (portrait ? 168 : 124);
      this._button('play', cx, playY, 'ИГРАТЬ', 'первый бой · научим стрелять', () => this.start(tutorialMatch()),
        { w: Math.min(W - 72, 560), h: playH, variant: 'orange', big: true, icon: 'ui_tab_battle' });
    } else {
      const chipH = portrait ? 64 : 52, rowH = portrait ? 78 : 66, duelH = portrait ? 124 : 100;
      const chipY = bottom - tabH - 14 - chipH / 2;
      const rowY = chipY - chipH / 2 - 12 - rowH / 2;
      playY = rowY - rowH / 2 - 14 - duelH / 2;
      playH = duelH;
      this._button('duel', cx, playY, 'ДУЭЛЬ', loggedIn() ? 'на рейтинг · соперник по силе' : 'с другом · по очереди',
        () => this.randomDuel(), { w: rowW, h: duelH, variant: 'orange', big: true, icon: 'ui_ic_duel' });
      // Без подписей мелким: что делает кнопка, говорят значок и два слова
      const half = (rowW - 12) / 2;
      const row = { w: half, h: rowH, titleSize: portrait ? 25 : 21 };
      this._button('friend', cx - half / 2 - 6, rowY, 'Позвать друга', '',
        () => this._inviteFriend(), { ...row, variant: 'blue', icon: 'ui_ic_friend' });
      this._button('play', cx + half / 2 + 6, rowY, 'Быстрый бой', '',
        quick, { ...row, variant: 'green', icon: 'ui_ic_quick' });
      // Чипы: задания (с точкой, если есть что забрать), турниры, режимы
      const third = (rowW - 20) / 3;
      const chip = { w: third, h: chipH, titleSize: portrait ? 21 : 18 };
      this._button('tasks', cx - third - 10, chipY, 'Задания', '', () => this.showTasks(), { ...chip, icon: 'ui_ic_tasks' });
      this._button('tournaments', cx, chipY, 'Турниры', '', () => this.openTournaments(), { ...chip, icon: 'ui_ic_tours' });
      this._button('modes', cx + third + 10, chipY, 'Режимы', '', () => this.showModes(), { ...chip, icon: 'ui_ic_modes' });
      if (rewardWaiting()) {
        this.items.push(this.add.circle(cx - third / 2 - 16, chipY - chipH / 2 + 4, 11, 0xff4d4d).setStrokeStyle(3, 0x0b1018));
      }
    }
    if (loggedIn()) this._refreshDuelBadge();
    // Сезон кончился, пока не заходил, — окно с итогом (раз на сезон)
    if (loggedIn() && onboardStage() !== 'tutorial' && Date.now() - (this.seasonCheckedAt ?? 0) > 20_000) {
      this.seasonCheckedAt = Date.now();
      this._seasonResult();
    }

    // Партия оборвалась (Telegram перезапустился, погас экран), а мы
    // открылись без ссылки: предлагаем вернуться, пока соперник ждёт
    let areaBottom = playY - playH / 2 - 22;
    // «Путь новичка» — пока не пройден: дуэль, рейтинг, скины. Иначе «Что
    // дальше» — одна строка над «Играть». До обучения — ничего: только «Играть»
    const path = tutorial ? null : pathState({ duelsLive: this.duelsLive ?? 0, pastTutorial: true });
    // («Что дальше» с главного убрано: цель теперь — сезон и «Путь новичка»)
    if (path) areaBottom = this._pathRow(cx, areaBottom - 16, Math.min(W - 48, 600), path) - 22;
    const pending = pendingSession();
    if (pending && Date.now() - pending.at < 15 * 60 * 1000) {
      const y = areaBottom - 30;
      this._button('resume', cx - 32, y, 'Вернуться в бой',
        `комната ${pending.room} · соперник ждёт`, () => this.startOnline(pending.room),
        { w: 360, h: 60, variant: 'active' });
      this._button('resume-no', cx + 184, y, '✕', '',
        () => { forgetSession(pending.room); this.showRoot(); }, { w: 56, h: 56 });
      areaBottom = y - 44;
    }
    // Дуэль ждёт твоего хода — строкой над «Играть», в один тап. Видна и
    // новичку: он принял вызов друга, а раздела «С друзьями» у него ещё нет
    const dn = this.duelsTurn ?? 0;
    if (dn > 0 || (tutorial && (this.duelsLive ?? 0) > 0)) {
      const y = areaBottom - 30;
      const one = dn === 1 && this.duelsNext;
      this._button('duel-turn', cx, y - 6, dn ? (one ? `⚔️ Твой ход против ${this.duelsNext.name}` : '⚔️ Твой ход в дуэли') : 'Мои дуэли',
        dn ? (one ? 'тап — ходить' : `ждут твоего хода: ${dn}`) : 'ход соперника · бот напишет',
        () => (one ? this.openDuel(this.duelsNext.id) : (this.duelsFrom = 'tab', this.showDuels())),
        { w: Math.min(W - 48, 600), h: 70, variant: dn ? 'active' : 'normal', titleSize: 24, hintSize: 15 });
      areaBottom = y - 52;
    }


    // --- твой боец ---
    // Сезон — плашкой под шапкой: сколько осталось и где ты. Тап — в рейтинг
    let areaTop = coinY + 40;
    if (onboardStage() !== 'tutorial' && loggedIn()) {
      this._seasonCard(cx, coinY + 78, Math.min(W - 40, 620));
      areaTop = coinY + 126;
    }
    const areaH = areaBottom - areaTop;
    // Первый вход за день — бонус серии, одним окном поверх экрана
    // Новичку — никаких окон до первого боя: сначала «Играть», бонус подождёт.
    // Окно — до «Забрать»: его стирает любая перерисовка главного (поворот,
    // ответ про дуэли, вход), и тогда оно планируется снова. streakShown —
    // «забрано или не показывать» (тесты ставят его, чтобы окно не мешало)
    if (onboardStage() !== 'tutorial' && streakReady(dailyState(), dayKey()) && !this.streakShown && !this.streakWait) {
      this.streakWait = this.time.delayedCall(350, () => {
        this.streakWait = null;
        if (this.section === this.showRoot) this._streakPopup();
      });
    }

    const sheet = this.textures.exists(equippedSkin().sheet) ? equippedSkin().sheet : 'smiley';
    if (areaH > 110 && this.textures.exists(sheet)) {
      const k = Phaser.Math.Clamp(areaH / 175, 1, 2.8);
      const fy = areaTop + areaH * 0.6;
      this.items.push(this.add.ellipse(cx, fy + 6 * k, 130 * k, 20 * k, 0x000000, 0.28));
      const hero = this.add.sprite(cx, fy, sheet, 0).setOrigin(0.5, 0.92).setScale(k).setFlipX(true);
      hero.play(`${sheet}_idle`);
      // Тап по бойцу — к его скинам
      hero.setInteractive({ useHandCursor: true });
      hero.on('pointerdown', () => { haptic('tap'); this.showSkins(); });
      this.items.push(hero);
      this.buttons.hero = { x: cx, y: fy - 40 * k + this.oy, w: 100 * k, h: 90 * k, enabled: true };

      // Лента событий над бойцом: кто кого победил, кто поднялся в лигу
      if (areaH > 200) this._feedTicker(cx, areaTop + 8, Math.min(W - 48, 560));

      // Подпись под бойцом и коробка, если есть неоткрытая: она
      // подпрыгивает, чтобы её заметили
      const st = skinState();
      if (st.boxes > 0 && this.textures.exists(this.boxKey)) {
        const bx = cx + 78 * k, by = fy - 8 * k;
        const box = this.add.image(bx, by, this.boxKey).setOrigin(0.5, 1)
          .setScale(fitScale(this, this.boxKey, 46 * k));
        box.setInteractive({ useHandCursor: true });
        box.on('pointerdown', () => { haptic('tap'); this.showSkins(); });
        this.tweens.add({ targets: box, y: by - 10 * k, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        const badge = this.add.text(bx + 22 * k, by - 46 * k, `×${st.boxes}`, font(22, 800, '#1a1408'))
          .setOrigin(0.5).setPadding(8, 2, 8, 2).setBackgroundColor('#ffe27a');
        this.items.push(box, badge);
        this.buttons.box = { x: bx, y: by - 20 * k + this.oy, w: 50 * k, h: 46 * k, enabled: true };
      }
    }
  }

  /**
   * Ближайшая цель (core/nextgoal.js) строкой с полоской прогресса. Тап —
   * в её раздел: задания, коробки, дорога наград, достижения.
   * @returns {number} верхний край строки
   */
  /**
   * «Путь новичка»: плашка с текущим шагом и кружками всех четырёх. Шаг
   * сделан — «Забери +50»; нет — тап ведёт туда, где его делают.
   * @returns {number} верх плашки
   */
  /**
   * Плашка шапки (уровень, магазин): нарисованная деревянная табличка;
   * без картинки — прежняя тёмная «пилюля» с цветной обводкой.
   */
  _plate(cx, y, w, h, border) {
    if (hasArt(this, 'chip')) return this.add.image(cx, y, ensureArt(this, `menu-plate-${w}x${h}`, w, h + 6, 'chip', 0.62));
    const g = this.add.graphics();
    g.fillStyle(0x1c1440, 0.95).fillRoundedRect(cx - w / 2, y - h / 2, w, h, h / 2);
    g.lineStyle(3, border, 0.8).strokeRoundedRect(cx - w / 2, y - h / 2, w, h, h / 2);
    return g;
  }

  _pathRow(cx, y, w, path) {
    const cur = path.current;
    const h = 78, top = y - h;
    const ready = cur.done && !cur.claimed;
    // Пергамент в деревянной рамке — как записка с заданием; текст тёмный
    const paper = hasArt(this, 'panel');
    if (paper) {
      this.items.push(this.add.image(cx, top + h / 2, ensureArt(this, `menu-paper-${w}x${h}`, w, h, 'panel', 0.42)));
    } else {
      const g = this.add.graphics();
      g.fillStyle(ready ? 0x1f4a2a : 0x1c1440, 0.96).fillRoundedRect(cx - w / 2, top, w, h, 18);
      g.lineStyle(3, ready ? 0x8ef0a0 : 0xffd166, 0.85).strokeRoundedRect(cx - w / 2, top, w, h, 18);
      this.items.push(g);
    }
    const ink = (t) => (paper ? t.setStroke('#f3e2bf', 0).setShadow(0, 1, 'rgba(255,248,230,0.6)', 0) : t);
    const r = cur.reward;
    const prize = r?.coins ? `+${r.coins} 🪙` : r?.boxes ? '🎁 коробка' : '';
    this.items.push(ink(this.add.text(cx - w / 2 + 24, top + 20, `Путь новичка · шаг ${path.steps.indexOf(cur) + 1} из ${path.total}`,
      font(16, 800, paper ? '#7a5a36' : UI.textDim)).setOrigin(0, 0.5)));
    const main = ready ? `✓ Готово — забери ${prize}` : `${cur.icon} ${cur.text}${prize ? ` · ${prize}` : ''} ›`;
    const t = ink(this.add.text(cx - w / 2 + 24, top + 49, main,
      font(22, 900, ready ? (paper ? '#2f7a3a' : '#8ef0a0') : (paper ? '#3b2410' : '#ffe9c2'))).setOrigin(0, 0.5));
    if (t.width > w - 120) t.setScale((w - 120) / t.width);
    this.items.push(t);
    // Кружки шагов справа: зелёные — пройдено, жёлтый — текущий
    path.steps.forEach((s, i) => {
      const x = cx + w / 2 - 28 - (path.steps.length - 1 - i) * 22;
      const col = s.claimed ? 0x5cc46a : s === cur ? 0xffb72b : paper ? 0xc9ad85 : 0x3a4060;
      this.items.push(this.add.circle(x, top + 20, 7, col).setStrokeStyle(2, paper ? 0x5a3a1c : 0x10131a));
    });
    if (ready) this.tweens.add({ targets: t, scale: t.scale * 1.05, duration: 600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    const zone = this.add.zone(cx, top + h / 2, w, h).setInteractive({ useHandCursor: true });
    zone.on('pointerup', () => {
      if (this._dragging) return;
      haptic('tap');
      if (ready) {
        const got = claimPath(cur.id, { duelsLive: this.duelsLive ?? 0, pastTutorial: true });
        this.showRoot();
        if (got) {
          haptic('win');
          sfx.play('pickup');
          // Поверх нового экрана и мимо списка items: showRoot его чистит
          const msg = this.add.text(cx, top + h / 2, got.coins ? `+${got.coins} монет` : '🎁 Коробка — открой в «Скинах»',
            font(30, 900, '#8ef0a0')).setOrigin(0.5).setStroke('#10131a', 6).setDepth(80);
          this.tweens.add({ targets: msg, y: msg.y - 60, alpha: 0, delay: 700, duration: 700, onComplete: () => msg.destroy() });
        }
        return;
      }
      const go = {
        skins: () => this.showSkins(),
        invite: () => this._inviteFriend(),
        rated: () => ((this.duelsLive ?? 0) > 0 ? this.showDuels() : this._inviteFriend()),
      }[cur.action];
      go?.();
    });
    this.items.push(zone);
    this.buttons.path = { x: cx, y: top + h / 2 + this.oy, w, h, enabled: true };
    return top;
  }

  _goalLine(cx, y, w) {
    const goal = currentGoal();
    if (!goal) return y + 16;
    const go = { tasks: () => this.showTasks(), skins: () => this.showSkins(), road: () => this.showRoad(),
      achievements: () => { this.achFrom = 'root'; this.showAchievements(); } }[goal.action];
    const t = this.add.text(cx, y - 8, `🎯 ${goal.text}${go ? ' ›' : ''}`, font(20, 800, go ? '#8ef0a0' : '#ffe9c2'))
      .setOrigin(0.5);
    if (t.width > w) t.setScale(w / t.width);
    const bw = Math.min(t.displayWidth, 320);
    this.items.push(t,
      this.add.rectangle(cx - bw / 2, y + 12, bw, 5, 0x0b1220, 0.9).setOrigin(0, 0.5),
      this.add.rectangle(cx - bw / 2, y + 12, Math.max(3, bw * Math.min(1, goal.progress)), 5, 0x8ef0a0).setOrigin(0, 0.5));
    if (go) {
      t.setInteractive({ useHandCursor: true });
      t.on('pointerup', () => { if (!this._dragging) { haptic('tap'); go(); } });
      this.buttons.goal = { x: cx, y: y - 8 + this.oy, w: t.displayWidth, h: 32, enabled: true };
    }
    return y - 24;
  }

  // ------------------------------------------------------------- уровень

  /**
   * Плашка уровня на главном: «Ур. 5», тонкая полоса опыта и значок
   * следующего подарка. Тап — «Дорога наград». x — левый край.
   */
  _levelBadge(x, y, w) {
    const lv = levelState();
    const h = 58, cx = x + w / 2;
    this.items.push(this._plate(x + w / 2, y, w, h, 0x8fe3ff));
    const label = this.add.text(x + 22, y, `Ур. ${lv.level}`, font(24, 900, '#ffe27a')).setOrigin(0, 0.5);
    this.items.push(label);
    // Полоса — между надписью и значком подарка
    const bx = x + 34 + label.width, bw = Math.max(40, x + w - 62 - bx);
    this.items.push(this.add.rectangle(bx, y - 5, bw, 10, 0x0b1220, 0.9).setOrigin(0, 0.5));
    this.items.push(this.add.rectangle(bx, y - 5, Math.max(4, bw * lv.progress), 10, 0x8fe3ff).setOrigin(0, 0.5));
    this.items.push(this.add.text(bx, y + 13, `${lv.into}/${lv.need}`, font(15, 700, UI.textDim)).setOrigin(0, 0.5));
    // Что дадут на следующем — маленьким значком в конце
    const icon = this._rewardIcon(x + w - 32, y, rewardFor(lv.level + 1), 34);
    if (icon) this.tweens.add({ targets: icon, scale: icon.scale * 1.15, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    const zone = this.add.zone(cx, y, w, h).setInteractive({ useHandCursor: true });
    zone.on('pointerdown', () => { haptic('tap'); label.setScale(0.92); });
    zone.on('pointerout', () => label.setScale(1));
    zone.on('pointerup', () => { label.setScale(1); if (!this._dragging) this.showRoad(); });
    this.items.push(zone);
    this.buttons.level = { x: cx, y: y + this.oy, w, h, enabled: true };
  }

  /**
   * Значок подарка: монета (горка из трёх — если куча), коробка, образец
   * украшения. @returns {object|null} главный объект значка
   */
  _rewardIcon(x, y, r, size, alpha = 1) {
    if (!r) return null;
    const push = (o) => { this.items.push(o.setAlpha(alpha)); return o; };
    if (r.boxes && this.textures.exists(this.boxKey)) {
      const img = push(this.add.image(x, y, this.boxKey).setScale(fitScale(this, this.boxKey, size)));
      if (r.boxes > 1) {
        push(this.add.text(x + size * 0.45, y - size * 0.4, `×${r.boxes}`, font(Math.round(size * 0.42), 900, '#1a1408'))
          .setOrigin(0.5).setPadding(4, 0, 4, 0).setBackgroundColor('#ffe27a'));
      }
      return img;
    }
    if (r.cos) {
      const it = cosItem(r.cos.kind, r.cos.id);
      if (it?.emoji && this.textures.exists(`emoji_${it.emoji}`)) {
        return push(this.add.image(x, y, `emoji_${it.emoji}`).setScale(size / 128));
      }
      // Трос и след — образцом цвета: полоска или три точки, радуга — всеми
      const colors = it?.rainbow ? [0xff5a5a, 0xffd45a, 0x6ee36e, 0x5aa9ff, 0xc58bff] : [it?.color ?? 0xffffff];
      const g = push(this.add.graphics({ x, y }));
      if (r.cos.kind === 'trail') {
        for (let i = 0; i < 3; i++) {
          g.fillStyle(colors[(i * 2) % colors.length], 1)
            .fillCircle((i - 1) * size * 0.34, (1 - i) * size * 0.18, size * (0.1 + i * 0.04));
        }
      } else {
        const n = colors.length, seg = size / n;
        for (let i = 0; i < n; i++) {
          g.lineStyle(Math.max(4, size * 0.16), colors[i], 1);
          g.lineBetween(-size / 2 + i * seg, size * 0.3 - i * seg * 0.6, -size / 2 + (i + 1) * seg, size * 0.3 - (i + 1) * seg * 0.6);
        }
      }
      return g;
    }
    const key = this._coinTexture();
    if (r.big) {
      push(this.add.image(x - size * 0.22, y + size * 0.12, key).setScale(size / 60));
      push(this.add.image(x + size * 0.22, y + size * 0.12, key).setScale(size / 60));
      return push(this.add.image(x, y - size * 0.16, key).setScale(size / 56));
    }
    return push(this.add.image(x, y, key).setScale(size / 48));
  }

  /** Подпись подарка: «+100 монет», «Коробка со скином», «Трос «Неоновый»». */
  _rewardLabel(r) {
    if (!r) return { title: 'Начало пути', hint: 'опыт — за каждый бой' };
    if (r.boxes) {
      return { title: r.boxes > 1 ? `Коробки со скином ×${r.boxes}` : 'Коробка со скином', hint: 'случайный скин' };
    }
    if (r.cos) {
      const name = cosItem(r.cos.kind, r.cos.id)?.name ?? '';
      const kind = COS_LABEL[r.cos.kind];
      return { title: `${kind[0].toUpperCase()}${kind.slice(1)} «${name}»`, hint: 'украшение · если уже есть — монетами' };
    }
    return { title: `+${r.coins} монет`, hint: r.big ? 'куча монет' : '' };
  }

  /**
   * «Дорога наград»: уровни столбиком, на каждом — подарок. Взятые
   * отмечены галочкой, текущий подсвечен, следующий — с полосой «сколько
   * ещё». Подарки выдаются сами, как только уровень взят (на экране итога
   * боя), — здесь их не забирают, а смотрят, что впереди. В горизонтальном
   * экране слева стоит карточка уровня, справа крутится дорога.
   */
  showRoad() {
    const keep = this.section === this.showRoad ? this.scrollY : null;
    this.section = this.showRoad;
    this._clear();
    const W = this.W;
    const wide = !this.portrait;
    const lv = levelState();

    // --- шапка и карточка уровня; в ландшафте — прибиты слева ---
    const pinFrom = this.items.length;
    const hx = wide ? Math.round(Math.min(W * 0.27, 380)) : W / 2;
    this._title('Дорога наград', 'подарок на каждом уровне · опыт — за любой бой');
    if (wide) for (const o of this.items.slice(pinFrom)) o.setX(hx);
    const hw = wide ? Math.min(W * 0.42, 560) : Math.min(W - 48, 640);
    const hTop = wide ? 150 : 146, hh = wide ? 246 : 236;
    if (!this._rowArt((o) => { this.items.push(o); return o; }, hx - hw / 2, hTop, hw, hh, 'blue')) {
      const card = this.add.graphics();
      card.fillStyle(0x1c1440, 0.92).fillRoundedRect(hx - hw / 2, hTop, hw, hh, 26);
      card.lineStyle(4, 0xffc247, 0.85).strokeRoundedRect(hx - hw / 2, hTop, hw, hh, 26);
      this.items.push(card);
    }
    this.items.push(this.add.text(hx, hTop + 50, `Уровень ${lv.level}`, font(46, 900, '#ffe27a'))
      .setOrigin(0.5).setStroke('#5a2a08', 7));
    const bw = hw - 64, bl = hx - bw / 2, by = hTop + 112;
    this.items.push(this.add.rectangle(bl, by, bw, 20, 0x0b1220, 0.9).setOrigin(0, 0.5));
    this.items.push(this.add.rectangle(bl, by, Math.max(6, bw * lv.progress), 20, 0x8fe3ff).setOrigin(0, 0.5));
    this.items.push(this.add.text(bl, by + 20, `${lv.into} из ${lv.need} опыта`, font(19, 800, UI.text)).setOrigin(0, 0));
    this.items.push(this.add.text(bl + bw, by + 20, `до ур. ${lv.level + 1} ещё ${lv.need - lv.into}`,
      font(19, 700, '#e9f6ff')).setOrigin(1, 0));
    // Откуда берётся опыт — чтобы было понятно, что делать
    this.items.push(this.add.text(hx, by + 62,
      `опыт: бой +${XP.battle} · победа +${XP.win} · урон до +${XP.damageMax} · с человеком +${XP.online}`
        + ` · новые звёзды и миссии — ещё больше`,
      font(this.fs(14), 700, '#e9f6ff')).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(hw - 48));
    if (wide) {
      // Дорога крутится справа, а шапка и карточка стоят на месте
      for (const o of this.items.slice(pinFrom)) o.setScrollFactor(0).setY(o.y + this.oy).setDepth(40);
    }

    // --- дорога ---
    const last = Math.max(TABLE_END, lv.level + 10);
    const rw = wide ? Math.min(W - hx - hw / 2 - 80, 660) : Math.min(W - 48, 640);
    const lx = wide ? Math.round(hx + hw / 2 + 40 + rw / 2) : W / 2;
    const rh = this.portrait ? 100 : 86, gap = 14;
    const y0 = wide ? 40 : hTop + hh + 34;
    const rowY = (level) => y0 + (level - 1) * (rh + gap) + rh / 2;
    const x0 = lx - rw / 2;
    const nodeX = x0 + 46;
    // Сама дорога: линия через кружки уровней, пройденная часть — золотом
    this.items.push(this.add.rectangle(nodeX, rowY(1), 8, rowY(last) - rowY(1), 0x2a3350).setOrigin(0.5, 0).setDepth(-1));
    this.items.push(this.add.rectangle(nodeX, rowY(1), 8, rowY(lv.level) - rowY(1) + rh / 2, 0xffc247)
      .setOrigin(0.5, 0).setDepth(-1));
    for (let level = 1; level <= last; level++) {
      const y = rowY(level);
      const got = level <= lv.level, now = level === lv.level, next = level === lv.level + 1;
      const variant = now ? 'active' : 'normal';
      const key = `menu-road-${rw}x${rh}-${variant}`;
      ensureButton(this, key, rw, rh, variant);
      this.items.push(this.add.image(lx, y, key).setAlpha(got && !now ? 0.55 : got || next ? 1 : 0.8));
      const ink = now ? '#2a1c06' : UI.text;
      // Кружок с номером уровня
      this.items.push(this.add.circle(nodeX, y, 28, got ? 0xffc247 : next ? 0x8fe3ff : 0x22293a)
        .setStrokeStyle(4, now ? 0xffffff : 0x0b1018));
      // Тёмные буквы на светлом — без тёмной обводки, иначе они мажутся
      const dark = (t) => t.setStroke('#000000', 0);
      const num = this.add.text(nodeX, y, `${level}`, font(24, 900, got || next ? '#2a1c06' : UI.textDim)).setOrigin(0.5);
      if (got || next) dark(num);
      this.items.push(num);
      // Подарок: значок и подпись
      const r = rewardFor(level);
      const label = this._rewardLabel(r);
      this._rewardIcon(x0 + 122, y, r, 50, got && !now ? 0.6 : 1);
      const tx = x0 + (r ? 164 : 100);
      const hint = now ? 'ты здесь' : next ? `ещё ${lv.need - lv.into} опыта` : label.hint;
      const head = this.add.text(tx, hint ? y - 13 : y, label.title, font(this.portrait ? 25 : 23, 800, ink)).setOrigin(0, 0.5);
      this.items.push(now ? dark(head) : head);
      if (hint) {
        const sub = this.add.text(tx, y + 17, hint,
          font(this.fs(14), 700, now ? '#5a3a08' : next ? '#8fe3ff' : UI.textDim)).setOrigin(0, 0.5);
        this.items.push(now ? dark(sub) : sub);
      }
      // Справа: галочка за взятый, полоса — у следующего
      const rx = x0 + rw - 30;
      if (got && r) {
        const tick = this.add.text(rx, y, '✓', font(34, 900, now ? '#2a1c06' : '#8ef0a0')).setOrigin(1, 0.5);
        this.items.push(now ? dark(tick) : tick);
      } else if (next) {
        const pw = Math.min(120, rw * 0.2);
        this.items.push(this.add.rectangle(rx - pw, y, pw, 12, 0x0b1220, 0.9).setOrigin(0, 0.5));
        this.items.push(this.add.rectangle(rx - pw, y, Math.max(4, pw * lv.progress), 12, 0x8fe3ff).setOrigin(0, 0.5));
      }
    }
    this.items.push(this.add.text(lx, rowY(last) + rh / 2 + 24, 'дальше — тоже подарки: монеты, а каждый пятый уровень — коробка',
      font(this.fs(14), 700, UI.textDim)).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(rw));
    this._back();
    this._scrollable(rowY(last) + rh / 2 + 90);
    // Открыли — свой уровень и следующий на виду: если они ниже экрана,
    // дорога сама прокручена к ним, а не стоит на втором уровне
    this._setScroll(keep ?? Math.max(0, rowY(lv.level + 1) + rh - this.bottomY(110)));
  }

  // --------------------------------------------------------- достижения

  /**
   * Витрина достижений: группами (трюки, вехи, коллекция), карточки сеткой.
   * Открытое — в цвете и с датой; закрытое — силуэтом, с условием и
   * прогрессом «7/10». Награда видна у каждого: ради неё и тянутся.
   * Забирать нечего — награда выдаётся сама, как только открыл.
   */
  showAchievements() {
    const keep = this.section === this.showAchievements ? this.scrollY : null;
    this.section = this.showAchievements;
    this._clear();
    const W = this.W;
    const st = achState();
    this._title('Достижения', `открыто ${st.got} из ${st.total} · награда — сразу, как откроешь`);
    // На телефоне — два столбца, в ландшафте — сколько влезет, до четырёх
    const cols = this.portrait ? 2 : Math.max(2, Math.min(4, Math.floor((W - 64) / 330)));
    const gap = 14;
    const cw = Math.floor((Math.min(W - 48, cols * 380) - gap * (cols - 1)) / cols);
    const ch = this.portrait ? 196 : 166;
    const span = cols * cw + gap * (cols - 1);
    const x0 = Math.round((W - span) / 2);
    let y = this.portrait ? 170 : 160;
    for (const g of GROUPS) {
      const list = st.list.filter((a) => a.group === g.id);
      const got = list.filter((a) => a.done).length;
      this.items.push(this.add.text(x0, y, g.title, font(30, 900, UI.accent)).setOrigin(0, 0.5));
      this.items.push(this.add.text(x0 + span, y, `${got}/${list.length} · ${g.hint}`,
        font(this.fs(14), 700, UI.textDim)).setOrigin(1, 0.5));
      y += 30;
      list.forEach((a, i) => {
        this._achCard(a, x0 + (i % cols) * (cw + gap), y + Math.floor(i / cols) * (ch + gap), cw, ch);
      });
      y += Math.ceil(list.length / cols) * (ch + gap) + 34;
    }
    this._back(this.achFrom === 'tasks' ? () => this.showTasks()
      : this.achFrom === 'account' ? () => { this.showRoot(); this.openAccount(); } : undefined);
    this._scrollable(y + 40);
    this._setScroll(keep ?? 0);
  }

  /**
   * Строка списка (топ, дуэли, друзья) — нарисованной дощечкой: x, y —
   * левый верхний угол. @returns {boolean} нарисована ли (нет картинки — нет)
   */
  _rowArt(add, x, y, w, h, tone = 'wood') {
    if (!hasArt(this, tone)) return false;
    const rw = Math.round(w), rh = Math.round(h);
    add(this.add.image(x + w / 2, y + h / 2, ensureArt(this, `menu-row-${tone}-${rw}x${rh}`, rw, rh, tone, 0.42)));
    return true;
  }

  /** Карточка достижения: x, y — левый верхний угол. */
  _achCard(a, x, y, w, h) {
    const done = a.done;
    // Открытое — оранжевая дощечка, закрытое — простое дерево
    const art = this._rowArt((o) => { this.items.push(o); return o; }, x, y, w, h, done ? 'orange' : 'wood');
    if (!art) {
      const g = this.add.graphics();
      g.fillStyle(done ? 0x241a4e : 0x121826, 0.94).fillRoundedRect(x, y, w, h, 18);
      g.lineStyle(3, done ? 0xffc247 : 0x2a3350, done ? 0.9 : 1).strokeRoundedRect(x, y, w, h, 18);
      this.items.push(g);
    }
    // Значок: открытое — цветной эмодзи, закрытое — силуэт
    const key = `emoji_${a.icon}`;
    if (this.textures.exists(key)) {
      const img = this.add.image(x + 46, y + 46, key).setScale(62 / 128);
      if (!done) img.setTintFill(art ? 0x6b4526 : 0x3a4560);
      this.items.push(img);
    }
    this.items.push(this.add.text(x + 88, y + 46, a.title, font(21, 800, done && !art ? '#ffe27a' : UI.text))
      .setOrigin(0, 0.5).setWordWrapWidth(w - 100));
    this.items.push(this.add.text(x + 16, y + 86, a.desc, font(this.fs(13), 700, art ? '#fff1d6' : done ? UI.text : UI.textDim))
      .setOrigin(0, 0).setWordWrapWidth(w - 32));
    // Низ: когда открыто — или сколько набрано; справа — награда
    const by = y + h - 24;
    if (done) {
      const date = a.at > 1
        ? new Date(a.at).toLocaleDateString(LANG === 'en' ? 'en-GB' : 'ru-RU', { day: 'numeric', month: 'short' }) : '';
      this.items.push(this.add.text(x + 16, by, date ? `✓ открыто ${date}` : '✓ открыто', font(this.fs(13), 800, '#8ef0a0'))
        .setOrigin(0, 0.5));
    } else if (a.target > 1) {
      const bw = Math.max(60, w - 190);
      this.items.push(this.add.rectangle(x + 16, by, bw, 12, 0x0b1220, 0.95).setOrigin(0, 0.5));
      if (a.n > 0) this.items.push(this.add.rectangle(x + 16, by, Math.max(4, bw * (a.n / a.target)), 12, 0x8fe3ff).setOrigin(0, 0.5));
      this.items.push(this.add.text(x + 24 + bw, by, `${a.n}/${a.target}`, font(this.fs(13), 800, '#8fe3ff')).setOrigin(0, 0.5));
    }
    let rx = x + w - 14;
    if (a.boxes && this.textures.exists(this.boxKey)) {
      const box = this.add.image(rx - 14, by, this.boxKey).setScale(fitScale(this, this.boxKey, 28));
      this.items.push(box.setAlpha(done ? 1 : 0.7));
      rx -= 34;
    }
    if (a.coins) {
      const t = this.add.text(rx, by, `${a.coins}`, font(19, 800, done ? '#ffe27a' : '#c9b37a')).setOrigin(1, 0.5);
      this.items.push(t, this.add.image(rx - t.width - 16, by, this._coinTexture()).setScale(0.55).setAlpha(done ? 1 : 0.7));
    }
  }

  // ------------------------------------------------------------- монеты

  /** Значок монеты, нарисованный один раз. */
  /** Коробка-сюрприз: нарисованный сундук, без него — прежний ящик. */
  get boxKey() { return this.textures.exists('ui_ic_box') ? 'ui_ic_box' : 'shot_crate_weapon'; }

  _coinTexture() {
    const key = 'menu-coin';
    if (!this.textures.exists(key)) {
      const tex = this.textures.createCanvas(key, 44, 44);
      const c = tex.getContext();
      // Нарисованная монета со смайликом — в тот же размер 44, что и прежняя
      if (this.textures.exists('ui_ic_coin')) {
        const img = this.textures.get('ui_ic_coin').getSourceImage();
        const k = 44 / Math.max(img.width, img.height);
        c.imageSmoothingQuality = 'high';
        c.drawImage(img, (44 - img.width * k) / 2, (44 - img.height * k) / 2, img.width * k, img.height * k);
        tex.refresh();
        return key;
      }
      c.fillStyle = '#b8860b'; c.beginPath(); c.arc(22, 23, 19, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#ffd23f'; c.beginPath(); c.arc(22, 21, 18, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#e0a800'; c.lineWidth = 3; c.beginPath(); c.arc(22, 21, 12, 0, Math.PI * 2); c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.65)'; c.beginPath(); c.arc(15, 14, 4, 0, Math.PI * 2); c.fill();
      tex.refresh();
    }
    return key;
  }

  /** Монеты игрока: значок и число. right — прижать к правому краю по x. */
  _coinBadge(x, y, right = false) {
    const n = dailyState().coins;
    // Прибавилось с прошлого раза (бой, задание, подарок) — досчитываем вверх
    // с россыпью монет: награда видна, а не просто другое число
    const prev = this.registry.get('coinsShown') ?? n;
    this.registry.set('coinsShown', n);
    const t = this.add.text(x, y, `${prev}`, font(28, 800, '#ffe27a')).setOrigin(right ? 1 : 0, 0.5);
    const icon = this.add.image(right ? x - t.width - 24 : x - 26, y, this._coinTexture()).setScale(0.9);
    this.items.push(icon, t);
    if (n > prev) {
      const c = { v: prev };
      this.tweens.add({
        targets: c, v: n, delay: 350, duration: 900, ease: 'Cubic.easeOut',
        onUpdate: () => {
          if (!t.active) return;
          t.setText(`${Math.round(c.v)}`);
          if (right) icon.setX(x - t.width - 24);
        },
      });
      this.tweens.add({ targets: [t, icon], scale: '*=1.25', yoyo: true, delay: 350, duration: 160, repeat: 2 });
      this.time.delayedCall(350, () => { if (t.active) this._coinBurst(icon.x, icon.y); });
    }
    return { icon, text: t };
  }

  /**
   * Бонус серии дней: окно поверх главного экрана. Дни серии кружками,
   * сегодняшний подсвечен; на седьмом — коробка.
   */
  _streakPopup() {
    const W = this.W, H = this.H, cx = W / 2;
    const st = dailyState();
    // Что даст «Забрать» — те же правила, что и само забирание (с заморозкой)
    const pre = claimStreak(st, dayKey());
    const day = pre.streak, coins = pre.coins, box = pre.box;
    const cy = this.topY(H * 0.42);
    const layer = [];
    const add = (o) => { o.setDepth(50); layer.push(o); this.items.push(o); return o; };
    const shade = add(this.add.rectangle(0, this.topY(0), W, H, 0x05070c, 0.78).setOrigin(0, 0));
    shade.setInteractive();
    const pw = Math.min(W - 48, 640), ph = 420;
    ensureButton(this, `menu-streak-${pw}x${ph}`, pw, ph, 'blue');
    add(this.add.image(cx, cy, `menu-streak-${pw}x${ph}`));
    add(this.add.text(cx, cy - 160, `День ${day} подряд`, font(36, 800, UI.accent)).setOrigin(0.5));
    add(this.add.text(cx, cy - 116, pre.frozen ? 'вчера пропустил — заморозка спасла серию!' : 'заходи каждый день — награда растёт',
      font(18, 700, pre.frozen ? '#8fe3ff' : UI.textDim)).setOrigin(0.5));
    // Семь кружков недели
    const n = STREAK_BOX_DAY, step = Math.min(78, (pw - 60) / n);
    const inWeek = ((day - 1) % n) + 1;
    for (let i = 1; i <= n; i++) {
      const x = cx + (i - (n + 1) / 2) * step, y = cy - 40;
      const past = i < inWeek, now = i === inWeek;
      add(this.add.circle(x, y, now ? 30 : 24, now ? 0xffc247 : past ? 0x4f7a3a : 0x22293a)
        .setStrokeStyle(3, now ? 0xffffff : 0x0b1018));
      if (i === n && this.textures.exists(this.boxKey)) {
        add(this.add.image(x, y, this.boxKey).setScale(fitScale(this, this.boxKey, now ? 40 : 32)));
      } else {
        add(this.add.text(x, y, past ? '✓' : `${STREAK_COINS[i - 1]}`, font(now ? 20 : 16, 800, now ? '#2a1c06' : UI.text)).setOrigin(0.5));
      }
    }
    add(this.add.image(cx - 70, cy + 52, this._coinTexture()).setScale(1.3));
    add(this.add.text(cx - 40, cy + 52, `+${coins}${box ? '  и коробка!' : ''}`, font(34, 800, '#ffe27a')).setOrigin(0, 0.5));
    const before = this.items.length;
    this._button('streak-claim', cx, cy + 140, 'Забрать', '', () => {
      this.streakShown = true;
      const res = claimDailyStreak();
      // Серия выросла — серверу, чтобы вечернее напоминание знало число
      if (res) track('streak', { streak: res.streak });
      haptic('win');
      sfx.play('pickup');
      for (const o of layer) o.destroy();
      if (res) this._coinBurst(cx, cy);
      this.showRoot();
    }, { w: 300, h: 80, variant: 'primary', titleSize: 30 });
    for (const o of this.items.slice(before)) o.setDepth(51);
  }

  /** Россыпь монет — награда должна быть видна, а не только посчитана. */
  _coinBurst(x, y) {
    const em = this.add.particles(x, y, this._coinTexture(), {
      speed: { min: 180, max: 460 }, angle: { min: 200, max: 340 }, gravityY: 900,
      lifespan: { min: 700, max: 1100 }, scale: { start: 0.8, end: 0.5 }, rotate: { min: -180, max: 180 },
      emitting: false,
    }).setDepth(60);
    em.explode(18);
    this.time.delayedCall(1300, () => em.destroy());
  }

  // ------------------------------------------------------------ задания

  /**
   * Задания дня: три карточки с прогрессом, монеты за каждое. Выполненное
   * забирается кнопкой — с россыпью монет. Ниже — серия дней и коробка за
   * монеты.
   */
  showTasks() {
    this.fromShop = false;
    this.section = this.showTasks;
    this._clear();
    const st = dailyState();
    this._title('Задания', 'обновляются каждый день в полночь');
    const W = this.W;
    this._coinBadge(W - 40, 72, true);
    // В вертикальном экране всё в один столбец; в горизонтальном задания
    // слева, серия, коробка и друг — справа: иначе не влезает по высоте
    const wide = !this.portrait;
    let cx = wide ? W * 0.32 : W / 2;
    const cw = Math.min(wide ? W * 0.56 : W - 48, 660), ch = wide ? 112 : 132;
    let y = wide ? 150 : 196;
    st.tasks.forEach((t) => {
      const def = TASK_BY_ID[t.id];
      const done = t.progress >= def.goal;
      const variant = t.claimed ? 'normal' : done ? 'active' : 'normal';
      const key = `menu-task-${cw}x${ch}-${variant}`;
      ensureButton(this, key, cw, ch, variant);
      this.items.push(this.add.image(cx, y + ch / 2, key).setAlpha(t.claimed ? 0.5 : 1));
      const left = cx - cw / 2 + 24;
      const ink = done && !t.claimed ? '#2a1c06' : UI.text;
      this.items.push(this.add.text(left, y + 20, def.text, font(25, 800, ink)).setOrigin(0, 0));
      // Полоса прогресса и число
      const bw = cw - 230, by = y + ch - 48;
      this.items.push(this.add.rectangle(left, by, bw, 16, 0x0b1220, 0.85).setOrigin(0, 0.5));
      const k = Math.min(1, t.progress / def.goal);
      if (k > 0) this.items.push(this.add.rectangle(left, by, Math.max(6, bw * k), 16, done ? 0x6ee36e : 0xffc247).setOrigin(0, 0.5));
      this.items.push(this.add.text(left + bw + 12, by, `${t.progress}/${def.goal}`, font(19, 800, ink)).setOrigin(0, 0.5));
      // Справа — награда или кнопка «Забрать»
      const rx = cx + cw / 2 - 80;
      if (done && !t.claimed) {
        const before = this.items.length;
        this._button(`task-${t.id}`, rx, y + ch / 2, `+${def.coins}`, 'забрать', () => {
          const got = claimDailyTask(t.id);
          if (got) { haptic('win'); sfx.play('pickup'); this._coinBurst(rx, y + ch / 2); }
          this.showTasks();
        }, { w: 140, h: 84, variant: 'primary', titleSize: 26, hintSize: 16 });
        for (const o of this.items.slice(before)) o.setDepth(2);
      } else {
        this.items.push(this.add.image(rx - 34, y + ch / 2, this._coinTexture()).setScale(0.8).setAlpha(t.claimed ? 0.5 : 1));
        this.items.push(this.add.text(rx - 12, y + ch / 2, t.claimed ? '✓' : `${def.coins}`,
          font(26, 800, t.claimed ? '#8ef0a0' : '#ffe27a')).setOrigin(0, 0.5));
      }
      y += ch + (wide ? 10 : 16);
    });

    // Серия дней
    if (wide) { cx = W * 0.79; y = 150; }
    y += 10;
    this.items.push(this.add.text(cx, y, st.streak > 0
      ? `Серия: ${st.streak} ${plural(st.streak, 'день', 'дня', 'дней')} подряд · на ${STREAK_BOX_DAY}-й день — коробка · заморозок: ${st.freezes ?? 0}`
      : `Заходи каждый день: на ${STREAK_BOX_DAY}-й день подряд — коробка`,
      font(19, 700, UI.textDim)).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(wide ? W * 0.36 : cw));

    // Только задания и серия: коробка и украшения — в магазине, достижения —
    // в профиле, позвать друга — в «С друзьями»
    this._tabs('battle');
  }

  /**
   * «Позвать друга» — всегда на шахматную партию: позвал и ушёл, друг
   * ходит первым, бот напишет, когда твой ход. Новичку по такой ссылке и
   * тебе — по коробке (server/shop.mjs referral). Без входа партии нет —
   * тогда просто ссылка в игру, коробки те же.
   */
  _inviteButton(x, y, w, h = 90) {
    const link = refLink();
    return this._button('invite', x, y, '⚔️ Позвать друга', link ? 'на дуэль · обоим по коробке' : 'работает в Telegram',
      () => this._inviteFriend(), { w, h, titleSize: 25, hintSize: 17, enabled: Boolean(link), variant: 'primary' });
  }

  /** Позвать друга: с входом — шахматная партия карточкой в чат, без — ссылка в игру. */
  _inviteFriend() {
    // Гость на сайте: дуэли — с аккаунтом, сначала вход или регистрация
    if (globalThis.WORMS_TELEGRAM_ONLY && !loggedIn() && !inTelegram()) { this.openAccount(); return; }
    markInvited();
    if (loggedIn()) { this.challengeFriend(); return; }
    const link = refLink();
    trackStep('invite');
    if (link && !shareLink(link, 'Залетай в бой на башне! По этой ссылке нам обоим дадут коробку со скином 🎁')) copyText(link);
  }

  // --------------------------------------------------------------- прицел

  /**
   * Выбор схемы прицела: три способа стрелять, у каждого — строка о том,
   * как им пользоваться. Схема читается в начале боя, поэтому выбор — здесь,
   * а не посреди партии.
   */
  showAim() {
    this.section = this.showAim;
    this._clear();
    this._title('Прицел', 'как целиться и стрелять в бою');
    const W = this.W, cx = W / 2;
    const cur = aimScheme();
    const w = Math.min(W - 48, 600), h = this.portrait ? 116 : 100;
    const list = [
      ['sling', 'Рычаг', 'жёлтый рычаг у большого пальца: тяни от цели и отпусти'],
      ['anywhere', 'С любого места', 'тяни пальцем где угодно на поле · камера — двумя пальцами'],
      ['buttons', 'Классика', 'кнопки ▲▼ — угол, держи «Огонь» — сила, отпустил — выстрел'],
    ];
    list.forEach(([id, title, hint], i) => {
      const on = id === cur;
      this._button(`aim-${id}`, cx, 212 + i * (h + 18), on ? `✓ ${title}` : title, hint, () => {
        setAimScheme(id);
        haptic('select');
        this.showAim();
      }, { w, h, titleSize: 28, hintSize: 17, variant: on ? 'active' : 'normal' });
    });
    this._back(() => { this.showRoot(); this.openAccount(); });
    this._scrollable(212 + list.length * (h + 18) + 60);
  }

  // -------------------------------------------------------------- магазин

  /** Монеты на главном — кнопка магазина: плашка с монетами и «+». right — правый край. */
  _coinShopLink(right, y) {
    // Ширина — по числу монет: трёхзначная сумма наезжала значком на «Магазин»
    const digits = String(dailyState().coins).length;
    const w = 262 + digits * 17, h = 58, x = right - w / 2;
    this.items.push(this._plate(x, y, w, h, 0xffc247));
    const left = right - w;
    this.items.push(this.add.image(left + 32, y, ensureIcon(this, 'shop', 34)).setTint(0xffc247));
    this.items.push(this.add.text(left + 56, y, 'Магазин', font(21, 800, '#ffe27a')).setOrigin(0, 0.5));
    const coin = this._coinBadge(right - 62, y, true);
    const plus = this.add.circle(right - 28, y, 21, 0xffc247).setStrokeStyle(3, 0x5a2a08);
    const sign = this.add.text(right - 28, y - 1, '+', font(34, 900, '#2a1c06')).setOrigin(0.5);
    this.tweens.add({ targets: [plus, sign], scale: 1.12, duration: 600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.items.push(plus, sign);
    const zone = this.add.zone(x, y, w, h).setInteractive({ useHandCursor: true });
    zone.on('pointerdown', () => { haptic('tap'); coin.icon.setScale(0.8); });
    zone.on('pointerout', () => coin.icon.setScale(0.9));
    zone.on('pointerup', () => this.showShop());
    this.items.push(zone);
    this.buttons['coins-shop'] = { x, y: y + this.oy, w, h, enabled: true };
  }

  /**
   * Магазин: всё, на что тратятся монеты, в одном месте. Сверху кошелёк,
   * главная витрина — коробка-сюрприз (светится и покачивается, рядом шансы),
   * ниже — скины поштучно, украшения и промокод. Купил коробку — она
   * открывается сразу, без перехода в другой раздел.
   */
  showShop() {
    this.section = this.showShop;
    this.fromShop = true;
    this._clear();
    trackStep('shop_open');
    this._fxTextures();
    const W = this.W;
    const wide = !this.portrait;
    const st = skinState();
    const coins = dailyState().coins;
    const full = BOX_SKINS.every((s) => st.owned.includes(s.id));
    this._title('Магазин', 'монеты — за бои, задания дня и серию дней');

    // Кошелёк
    const wy = 160;
    const n = this.add.text(W / 2 + 26, wy, `${coins}`, font(46, 900, '#ffe27a')).setOrigin(0.5).setStroke('#5a2a08', 6);
    const ic = this.add.image(n.x - n.width / 2 - 30, wy, this._coinTexture()).setScale(1.3);
    this.items.push(n, ic);

    // Витрина: коробка-сюрприз
    const cardW = Math.min(W - 40, 560);
    const cx = wide ? Math.max(cardW / 2 + 30, W * 0.3) : W / 2;
    const cardTop = wide ? 212 : 216;
    const cardH = 400;
    const card = this.add.graphics();
    card.fillStyle(0x1c1440, 0.92).fillRoundedRect(cx - cardW / 2, cardTop, cardW, cardH, 28);
    card.lineStyle(4, 0xffc247, 0.85).strokeRoundedRect(cx - cardW / 2, cardTop, cardW, cardH, 28);
    this.items.push(card);
    const by = cardTop + 130;
    const rays = this.add.image(cx, by, 'fx-rays').setTint(0xffc247).setAlpha(0.32).setScale(0.85);
    this.tweens.add({ targets: rays, angle: 360, duration: 12000, repeat: -1 });
    const glow = this.add.circle(cx, by, 80, 0xffc247, 0.22);
    this.tweens.add({ targets: glow, scale: 1.2, alpha: 0.1, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.items.push(rays, glow);
    if (this.textures.exists(this.boxKey)) {
      const box = this.add.image(cx, by, this.boxKey).setScale(fitScale(this, this.boxKey, 150));
      this.tweens.add({ targets: box, y: by - 10, angle: { from: -4, to: 4 }, duration: 1100, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      box.setInteractive({ useHandCursor: true }).on('pointerup', () => {
        if (this._dragging) return;
        if (st.boxes > 0) this._openBox(() => this.showShop()); else this._buyBox();
      });
      this.items.push(box);
      if (st.boxes > 0) {
        this.items.push(this.add.text(cx + 70, by - 70, `×${st.boxes}`, font(28, 900, '#1a1408'))
          .setOrigin(0.5).setPadding(10, 2, 10, 2).setBackgroundColor('#ffe27a'));
      }
    }
    this.items.push(this.add.text(cx, cardTop + 240, 'Коробка-сюрприз', font(32, 900, '#ffffff'))
      .setOrigin(0.5).setStroke('#140a20', 6));
    // Шансы — цветом редкости, в строку
    const parts = RARITY_ORDER.map((k) => this.add.text(0, 0, `${RARITY[k].name} ${RARITY[k].odds}%`, font(17, 800, RARITY[k].color)));
    const gap = 14;
    const total = parts.reduce((a, t) => a + t.width, 0) + gap * (parts.length - 1);
    let px = cx - total / 2;
    for (const t of parts) { t.setPosition(px, cardTop + 280).setOrigin(0, 0.5); px += t.width + gap; this.items.push(t); }
    const bw = cardW - 60;
    if (st.boxes > 0) {
      this._button('shop-open', cx, cardTop + 342, `Открыть коробку${st.boxes > 1 ? ` · ×${st.boxes}` : ''}`, '',
        () => this._openBox(() => this.showShop()), { w: bw, h: 76, variant: 'primary', titleSize: 27 });
    } else {
      const can = coins >= BOX_PRICE && !full;
      this._button('shop-box', cx, cardTop + 342, `Купить · ${BOX_PRICE} 🪙`,
        full ? 'все скины уже собраны' : can ? 'повтор — монеты назад' : `не хватает ${BOX_PRICE - coins}`,
        () => this._buyBox(), { w: bw, h: 76, variant: 'primary', titleSize: 27, hintSize: 15, enabled: can });
    }

    // Остальное: скины поштучно, украшения, промокод
    const lx = wide ? Math.min(W - 250, W * 0.72) : W / 2;
    const lw = wide ? Math.min(420, W - cx - cardW / 2 - 60) : cardW;
    let y = wide ? 250 : cardTop + cardH + 66;
    const row = (key, title, hint, onTap, variant) => {
      this._button(key, lx, y, title, hint, onTap, { w: lw, h: 90, titleSize: 25, hintSize: 16, variant });
      y += 106;
    };
    row('shop-skins', 'Скины', `собрано ${st.owned.length} из ${SKINS.length} · любой — поштучно`, () => this.showSkins());
    row('shop-cosmetics', 'Украшения', 'трос, след, надгробие · заморозка серии', () => this.showCosmetics());
    row('shop-promo', '🎟 Промокод', 'подарок от друга или из канала', () => this._askPromo());
    this._tabs('skins');
    this._scrollable(y + 20);
  }

  // ------------------------------------------------------------ украшения

  /**
   * Украшения за монеты: по ряду на трос, след и надгробие. Купленное —
   * тап, и надето; некупленное — цена, тап — купить и надеть. Внизу —
   * заморозка серии.
   */
  showCosmetics() {
    this.section = this.showCosmetics;
    this._clear();
    this._title('Украшения', 'на бой не влияют · соперник видит их тоже');
    const W = this.W, cx = W / 2;
    this._coinBadge(W - 40, 72, true);
    const st = cosState();
    const coins = dailyState().coins;
    const toast = (msg, color = '#ff9a9a') => {
      const t = this.add.text(cx, 150, msg, font(22, 800, color)).setOrigin(0.5).setDepth(60);
      this.items.push(t);
      this.tweens.add({ targets: t, alpha: 0, delay: 1400, duration: 400 });
    };
    let y = 176;
    const rowH = this.portrait ? 92 : 70;
    for (const kind of KINDS) {
      this.items.push(this.add.text(cx, y, KIND_NAMES[kind], font(this.fs(15), 800, UI.accent)).setOrigin(0.5, 0));
      y += 34;
      const list = COSMETICS[kind];
      const cols = this.portrait ? 3 : list.length;
      const bw = Math.min(200, (W - 48 - (cols - 1) * 10) / cols), bh = rowH - 10;
      list.forEach((it, i) => {
        const x = cx + ((i % cols) - (cols - 1) / 2) * (bw + 10);
        const yy = y + Math.floor(i / cols) * rowH + bh / 2;
        const own = st.owned[kind].includes(it.id);
        const on = st.equipped[kind] === it.id;
        this._button(`cos-${kind}-${it.id}`, x, yy, it.name, on ? 'надето' : own ? 'надеть' : `${it.price} монет`, () => {
          if (own) { equipCosmetic(kind, it.id); haptic('select'); this.showCosmetics(); return; }
          const res = buyCosmetic(kind, it.id);
          if (res === 'ok') { haptic('win'); sfx.play('pickup'); this.showCosmetics(); toast(`«${it.name}» куплено и надето`, '#8ef0a0'); return; }
          haptic('warn'); toast('не хватает монет');
        }, {
          w: bw, h: bh, titleSize: this.portrait ? 21 : 18, hintSize: 15,
          variant: on ? 'active' : 'normal', enabled: own || coins >= it.price,
        });
        // Образец цвета у троса и следа
        if (it.color || it.rainbow) {
          const c = it.rainbow ? 0xff7ad9 : it.color;
          this.items.push(this.add.rectangle(x - bw / 2 + 12, yy, 8, bh - 22, c).setOrigin(0.5).setDepth(1));
        }
      });
      y += Math.ceil(list.length / cols) * rowH + 12;
    }
    // Заморозка серии
    const d = dailyState();
    const full = (d.freezes ?? 0) >= FREEZE_MAX;
    this._button('freeze', cx, y + 40, `Заморозка серии · ${FREEZE_PRICE}`,
      `в запасе ${d.freezes ?? 0} из ${FREEZE_MAX} · спасает серию, если пропустил день · одна бесплатно в неделю`, () => {
        if (buyStreakFreeze()) { haptic('win'); sfx.play('pickup'); this.showCosmetics(); toast('заморозка в запасе', '#8fe3ff'); return; }
        haptic('warn'); toast(full ? 'запас полон' : 'не хватает монет');
      }, { w: Math.min(W - 48, 620), h: 84, titleSize: 24, hintSize: 14, enabled: !full && d.coins >= FREEZE_PRICE });
    // Украшения — вкладка рядом со скинами: туда и обратно одной кнопкой
    this._button('to-skins', 92, 80, 'Скины', '', () => this.showSkins(), { w: 150, h: 52, titleSize: 20 });
    this._back(() => (this.fromShop ? this.showShop() : this.showRoot()));
  }

  /** Купить коробку и сразу открыть; назад — в раздел, откуда покупали. */
  _buyBox() {
    const from = this.section ?? this.showSkins;
    const back = () => from.call(this);
    const res = buyBox();
    if (res === 'ok') {
      haptic('win');
      sfx.play('pickup');
      this._openBox(back);
      return;
    }
    haptic('warn');
    const t = this.add.text(this.W / 2, 150, res === 'full' ? 'все скины уже собраны' : 'не хватает монет',
      font(24, 800, '#ff9a9a')).setOrigin(0.5).setDepth(60).setStroke('#140a20', 6);
    this.items.push(t);
    this.tweens.add({ targets: t, alpha: 0, delay: 1400, duration: 400 });
  }

  // --------------------------------------------------------------- скины

  /**
   * Скины бойца: что надето, что собрано, что ещё закрыто, и коробки.
   * Закрытые показаны тёмным силуэтом — видно, что там кто-то есть, но не
   * кто именно: открытие коробки остаётся сюрпризом.
   */
  showSkins() {
    // Перерисовка того же раздела (надел скин, закрыл окно) — место прокрутки
    // сохраняем, а не прыгаем наверх
    const keep = this.section === this.showSkins ? this.scrollY : 0;
    this.section = this.showSkins;
    this._clear();
    const st = skinState();
    this._title('Скины', `собрано ${st.owned.length} из ${SKINS.length}`);
    const W = this.W, cx = W / 2;

    // Промокод — в шапке: низ раздела на телефоне за краем экрана
    this._button('promo', W - 92, 80, '🎟 Код', '', () => this._askPromo(), { w: 150, h: 52, titleSize: 20 });
    this._button('to-cosmetics', 102, 80, 'Украшения', '', () => this.showCosmetics(), { w: 170, h: 52, titleSize: 20 });

    // --- коробки ---
    const full = BOX_SKINS.every((s) => st.owned.includes(s.id));
    const coins = dailyState().coins;
    const boxY = 186;
    if (this.textures.exists(this.boxKey)) {
      this.items.push(this.add.image(cx - 190, boxY, this.boxKey)
        .setScale(fitScale(this, this.boxKey, 72)).setAlpha(st.boxes > 0 ? 1 : 0.4));
    }
    this.items.push(this.add.text(cx - 140, boxY - 24, `Коробок: ${st.boxes}`, font(24, 800)).setOrigin(0, 0));
    this.items.push(this.add.text(cx - 140, boxY + 8, `монет: ${coins}`,
      font(17, 700, UI.accent)).setOrigin(0, 0));
    if (st.boxes > 0) {
      this._button('open-box', cx + 190, boxY, 'Открыть', '', () => this._openBox(),
        { w: 170, h: 64, variant: 'primary', titleSize: 24 });
    } else {
      this._button('buy-box', cx + 190, boxY, `Коробка · ${BOX_PRICE}`, '', () => this._buyBox(),
        { w: 190, h: 64, enabled: coins >= BOX_PRICE && !full, titleSize: 21 });
    }
    // Шансы коробки — на виду: игрок знает, на что тратит
    const odds = RARITY_ORDER.map((k) => `${RARITY[k].name} ${RARITY[k].odds}%`).join(' · ');
    this.items.push(this.add.text(cx, boxY + 50, `в коробке: ${odds}\nповтор — монеты назад`,
      font(15, 700, UI.textDim)).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(W - 40));

    // --- сетка скинов ---
    const cols = this.portrait ? 4 : 8;
    const cw = Math.min(170, Math.floor((W - 40) / cols));
    const ch = cw + 34;
    const x0 = cx - (cols * cw) / 2 + cw / 2;
    const y0 = 300 + ch / 2;
    SKINS.forEach((skin, i) => {
      const x = x0 + (i % cols) * cw, y = y0 + Math.floor(i / cols) * (ch + 10);
      const owned = st.owned.includes(skin.id);
      const on = st.equipped === skin.id;
      const key = `menu-skin-${cw - 10}x${ch}-${on ? 'active' : 'normal'}`;
      ensureButton(this, key, cw - 10, ch, on ? 'active' : 'normal');
      const plate = this.add.image(x, y, key).setAlpha(owned ? 1 : 0.6);
      this.items.push(plate);
      const sheet = this.textures.exists(skin.sheet) ? skin.sheet : 'smiley';
      const face = this.add.sprite(x, y + cw * 0.22, sheet, 0).setOrigin(0.5, 0.92)
        .setScale((cw - 30) / 100).setFlipX(true);
      if (owned) face.play(`${sheet}_idle`);
      else face.setTintFill(0x10141f).setAlpha(0.85);
      this.items.push(face);
      const rar = RARITY[skin.rarity] ?? RARITY.common;
      // Закрытый: цена в монетах цветом редкости; тап — окно покупки
      this.items.push(this.add.text(x, y + ch / 2 - 16,
        owned ? (on ? 'надет' : skin.name) : `${skinPrice(skin.id)} 🪙`,
        font(17, 800, on ? '#2a1c06' : rar.color)).setOrigin(0.5));
      plate.setInteractive({ useHandCursor: true });
      if (owned) plate.on('pointerup', () => { if (this._dragging) return; haptic('select'); equipSkin(skin.id); this.showSkins(); });
      else plate.on('pointerup', () => { if (this._dragging) return; haptic('select'); this._skinOffer(skin); });
      this.buttons[`skin-${skin.id}`] = { x, y: y + this.oy, w: cw - 10, h: ch, enabled: true };
    });

    // --- магазин: коробка за монеты ---
    const rows = Math.ceil(SKINS.length / cols);
    const sy = y0 + rows * (ch + 10) - ch / 2 + 26;
    this.items.push(this.add.text(cx, sy, 'Магазин', font(26, 800, UI.accent)).setOrigin(0.5, 0));
    trackStep('shop_open');
    this._button('shop-box', cx, sy + 92, `Коробка-сюрприз · ${BOX_PRICE} 🪙`,
      full ? 'все скины уже собраны' : coins >= BOX_PRICE ? 'случайный скин по шансам выше' : `не хватает ${BOX_PRICE - coins}`,
      () => this._buyBox(), { w: Math.min(W - 48, 520), h: 88, titleSize: 24, hintSize: 16, enabled: coins >= BOX_PRICE && !full });
    this.items.push(this.add.text(cx, sy + 148,
      'монеты — за бои, задания дня, серию дней и первое прохождение кампании',
      font(16, 700, UI.textDim)).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(W - 48));
    // Ниже экрана на телефоне — крутится пальцем
    this._back(this.fromShop ? () => this.showShop() : undefined);
    this._scrollable(sy + 210);
    this._setScroll(keep);
  }

  /** Ввести промокод: сервер проверяет, подарок сразу в коробки и кошелёк. */
  _askPromo() {
    let got = null;
    askText({
      title: 'Промокод', label: 'Код',
      maxLength: 32, upper: true, okText: 'Активировать',
      note: 'Один код — один раз на игрока.',
      validate: async (v) => {
        if (!/^[A-Z0-9_-]{3,32}$/.test(v)) return 'код — от 3 до 32 букв и цифр';
        try { got = await redeemPromo(v); return null; } catch (e) { return e.message || 'не вышло'; }
      },
    }).then(() => {
      if (!got) return;
      if (got.owned) applyServerOwned(got.owned);
      notePromo();
      haptic('win');
      (this.section === this.showShop ? this.showShop : this.showSkins).call(this);
      const parts = [got.boxes && `коробок: ${got.boxes}`, got.coins && `монет: ${got.coins}`].filter(Boolean).join(' · ');
      const t = this.add.text(this.W / 2, 120, `🎁 ${parts}`, font(30, 800, UI.accent)).setOrigin(0.5).setScale(0.4);
      this.items.push(t);
      this.tweens.add({ targets: t, scale: 1, duration: 300, ease: 'Back.easeOut' });
      this.tweens.add({ targets: t, alpha: 0, delay: 2200, duration: 500 });
    });
  }

  /**
   * Окно покупки закрытого скина: кто это, какой редкости, сколько стоит.
   * Силуэт остаётся силуэтом — сюрприз у коробки не отнимаем.
   */
  _skinOffer(skin) {
    this.scrollMax = 0;          // окно поверх — раздел под ним не крутится
    const W = this.W, H = this.H, cx = W / 2, cy = this.topY(H * 0.45);
    const price = skinPrice(skin.id);
    const coins = dailyState().coins;
    const rar = RARITY[skin.rarity] ?? RARITY.common;
    const before = this.items.length;
    const shade = this.add.rectangle(0, this.topY(0), W, H, 0x05070c, 0.8).setOrigin(0, 0).setInteractive();
    shade.on('pointerup', () => this.showSkins());
    this.items.push(shade);
    const sheet = this.textures.exists(skin.sheet) ? skin.sheet : 'smiley';
    // Силуэт светлее затемнения, с ободком цвета редкости — видно форму, но не лицо
    this.items.push(this.add.circle(cx, cy - 110, 120, Phaser.Display.Color.HexStringToColor(rar.color).color, 0.12));
    this.items.push(this.add.sprite(cx, cy - 20, sheet, 0).setOrigin(0.5, 0.92).setScale(2.2).setFlipX(true)
      .setTintFill(0x3a4766).setAlpha(0.95));
    this.items.push(this.add.text(cx, cy - 250, skin.name, font(40, 800, UI.text)).setOrigin(0.5));
    this.items.push(this.add.text(cx, cy - 205, rar.name, font(24, 800, rar.color)).setOrigin(0.5));
    this.items.push(this.add.text(cx, cy + 30, `у тебя ${coins} 🪙`, font(20, 700, UI.textDim)).setOrigin(0.5));
    this._button('skin-buy', cx, cy + 110, `Купить · ${price} 🪙`, coins >= price ? '' : `не хватает ${price - coins}`,
      () => this._buySkin(skin), { w: 320, h: 84, variant: 'primary', titleSize: 26, hintSize: 16, enabled: coins >= price });
    this._button('skin-cancel', cx, cy + 210, 'Отмена', '', () => this.showSkins(), { w: 220, h: 64, titleSize: 22 });
    for (const o of this.items.slice(before)) o.setDepth(50);
  }

  _buySkin(skin) {
    const res = buySkin(skin.id);
    if (res !== 'ok') { haptic('warn'); this.showSkins(); return; }
    haptic('win');
    sfx.play('pickup');
    this.showSkins();
    const t = this.add.text(this.W / 2, 150, `«${skin.name}» твой и уже надет`, font(22, 800, '#8ef0a0')).setOrigin(0.5).setDepth(60);
    this.items.push(t);
    this.tweens.add({ targets: t, alpha: 0, delay: 1600, duration: 400 });
  }

  /**
   * Открытие коробки: она трясётся, лопается, из неё выскакивает скин.
   * Что выпадет, решается сразу; анимация только показывает.
   */
  /**
   * Открытие коробки — маленькое шоу. Коробка трясётся всё сильнее и
   * светится, перебирая цвета редкостей, пока не остановится на выпавшей:
   * чем реже скин, тем дольше перебор. Потом вспышка цвета редкости,
   * вращающиеся лучи, конфетти, скин выпрыгивает с прыжком, крупная
   * надпись редкости. Легендарный — золотой дождь и тряска экрана;
   * повтор — россыпь монет.
   */
  _openBox(back = () => this.showSkins()) {
    const res = openSkinBox();
    if (!res.skin) { back(); return; }
    const skin = SKIN_BY_ID[res.skin];
    this.scrollMax = 0;          // окно поверх — раздел под ним не крутится
    const W = this.W, H = this.H, cx = W / 2;
    // В альбомной экран низкий: всё окно чуть плотнее
    const k = Math.min(1, (H - 120) / 680);
    const cy = this.topY(H * (this.portrait ? 0.42 : 0.47));
    const layer = [];
    const add = (o, d = 50) => { o.setDepth(d); layer.push(o); this.items.push(o); return o; };
    const hex = (c) => parseInt(String(c).slice(1), 16);
    const rank = Math.max(0, RARITY_ORDER.indexOf(skin.rarity));
    const rar = RARITY[skin.rarity] ?? RARITY.common;
    const color = hex(rar.color);
    this._fxTextures();

    // Затемнение ловит касания: под ним ничего нажать нельзя
    const shade = add(this.add.rectangle(0, this.topY(0), W, H, 0x05070c, 0.86).setOrigin(0, 0));
    shade.setInteractive();
    // Лучи за коробкой: медленно вращаются, пока белые
    const rays = add(this.add.image(cx, cy, 'fx-rays').setAlpha(0.18).setScale(1.6));
    this.tweens.add({ targets: rays, angle: 360, duration: 9000, repeat: -1 });
    // Свечение — перебирает цвета редкостей
    const glow = add(this.add.circle(cx, cy, 120, hex(RARITY.common.color), 0.35));
    this.tweens.add({ targets: glow, scale: 1.25, alpha: 0.15, duration: 260, yoyo: true, repeat: -1 });
    const box = add(this.add.image(cx, cy, this.boxKey).setScale(fitScale(this, this.boxKey, 190)));
    const base = box.scale;
    haptic('tap');
    sfx.play('crateDrop');

    // Нарастание: тряска сильнее, коробка разбухает, цвет ступенькой вверх
    const steps = 3 + rank * 2;
    const stepMs = 260;
    // Тап по экрану — сразу к раскрытию: на медленном телефоне нарастание
    // тянется дольше, а ждать его никто не обязан
    const timers = [];
    shade.on('pointerup', () => { if (box.active) reveal(); });
    for (let k = 0; k < steps; k++) {
      timers.push(this.time.delayedCall(k * stepMs, () => {
        if (!box.active) return;
        const lvl = Math.min(rank, Math.floor((k / (steps - 1)) * (rank + 0.999)));
        const c = hex(RARITY[RARITY_ORDER[lvl]].color);
        glow.setFillStyle(c, 0.4);
        rays.setTint(c);
        const amp = 5 + k * 2.2;
        this.tweens.add({ targets: box, angle: { from: -amp, to: amp }, duration: 60, yoyo: true, repeat: 1 });
        box.setScale(base * (1 + k * 0.035));
        haptic('select');
        if (k === steps - 1) sfx.play('tick');
      }));
    }

    const reveal = () => {
      if (!box.active) return;
      for (const t of timers) t.remove(false);
      box.destroy();
      haptic('win');
      sfx.play('pickup');
      sfx.play('explosion', { radius: 24 + rank * 14 });
      this.uiCam.shake(180 + rank * 120, 0.004 + rank * 0.003);
      glow.setFillStyle(color, 0.45);
      rays.setTint(color);
      this.tweens.add({ targets: rays, alpha: 0.3 + rank * 0.1, scale: 2.4, duration: 400, ease: 'Cubic.easeOut' });

      // Вспышка цвета редкости и белая середина
      const flash = add(this.add.circle(cx, cy, 40, color, 0.9));
      this.tweens.add({ targets: flash, radius: 520, alpha: 0, duration: 600, ease: 'Cubic.easeOut' });
      const core = add(this.add.circle(cx, cy, 30, 0xffffff, 1));
      this.tweens.add({ targets: core, radius: 220, alpha: 0, duration: 380, ease: 'Cubic.easeOut' });
      const ring = add(this.add.circle(cx, cy, 60).setStrokeStyle(10, color, 1));
      this.tweens.add({ targets: ring, scale: 6, alpha: 0, duration: 700, ease: 'Cubic.easeOut' });

      // Конфетти: цвет редкости, белый и золото — и звёздочки
      const palette = [color, 0xffffff, 0xffd166, color, 0xff8ad4, 0x8ef0a0];
      const em = add(this.add.particles(cx, cy, 'fx-dot', {
        speed: { min: 200, max: 640 }, angle: { min: 0, max: 360 }, gravityY: 560,
        lifespan: { min: 1000, max: 1900 }, scale: { start: 1.5, end: 0.3 }, rotate: { min: 0, max: 360 },
        tint: palette, emitting: false,
      }), 52);
      em.explode(70 + rank * 40);
      const stars = add(this.add.particles(cx, cy, 'fx-star', {
        speed: { min: 80, max: 300 }, angle: { min: 0, max: 360 }, lifespan: { min: 700, max: 1300 },
        scale: { start: 1.1, end: 0 }, rotate: { start: 0, end: 360 }, tint: [color, 0xffffff], emitting: false,
      }), 52);
      stars.explode(18 + rank * 10);
      // Легендарный — золотой дождь сверху ещё полторы секунды
      if (rank >= 3) {
        const rain = add(this.add.particles(0, this.topY(-20), 'fx-star', {
          x: { min: 0, max: W }, speedY: { min: 220, max: 420 }, speedX: { min: -40, max: 40 },
          lifespan: 2400, scale: { start: 0.9, end: 0.4 }, rotate: { start: 0, end: 540 },
          tint: [0xffd166, 0xffb347, 0xffffff], frequency: 30, quantity: 2,
        }), 52);
        this.time.delayedCall(1600, () => rain.active && rain.stop());
      }

      // Скин выпрыгивает и подпрыгивает
      const sheet = this.textures.exists(skin.sheet) ? skin.sheet : 'smiley';
      const hero = add(this.add.sprite(cx, cy + 70 * k, sheet, 0).setOrigin(0.5, 0.92).setScale(0.2).setFlipX(true), 53);
      hero.play(`${sheet}_win`);
      this.tweens.add({ targets: hero, scale: 3 * k, duration: 560, ease: 'Back.easeOut' });
      this.tweens.add({ targets: hero, y: cy + 50 * k, duration: 360, delay: 600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });

      // Редкость — крупно, с ударом; ниже имя
      const tag = res.dup ? 'ПОВТОР' : `${rar.name.toUpperCase()}!`;
      const head = add(this.add.text(cx, cy - 280 * k, tag, font(rank >= 2 ? 54 : 46, 900, rar.color))
        .setOrigin(0.5).setStroke('#140a20', 10).setShadow(0, 6, '#000000', 12, true, true).setScale(2.4).setAlpha(0), 54);
      this.tweens.add({ targets: head, scale: 1, alpha: 1, duration: 360, ease: 'Back.easeOut' });
      this.tweens.add({ targets: head, scale: 1.08, duration: 520, delay: 400, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      const name = add(this.add.text(cx, cy + 130 * k, skin.name, font(50, 900, '#ffffff'))
        .setOrigin(0.5).setStroke('#140a20', 8).setScale(0.3), 54);
      this.tweens.add({ targets: name, scale: 1, duration: 420, delay: 180, ease: 'Back.easeOut' });
      add(this.add.text(cx, cy + 180 * k, res.dup ? `уже есть — +${res.refund} монет назад` : 'новый скин в коллекции',
        font(22, 800, res.dup ? '#ffe27a' : '#cfe8ff')).setOrigin(0.5).setStroke('#140a20', 6), 54);

      // Повтор — монеты сыплются вверх
      if (res.dup) {
        const coins = add(this.add.particles(cx, cy + 40, this._coinTexture(), {
          speed: { min: 260, max: 520 }, angle: { min: 230, max: 310 }, gravityY: 700,
          lifespan: 1400, scale: { start: 0.8, end: 0.5 }, emitting: false,
        }), 52);
        coins.explode(18);
        sfx.play('pickup');
      }

      const btn = (key, dx, label, variant, onTap) => {
        const before = this.items.length;
        this._button(key, cx + dx, cy + 260 * k, label, '', onTap, { w: 250, h: 78, variant, titleSize: 26 });
        for (const o of this.items.slice(before)) o.setDepth(56);
      };
      this.time.delayedCall(450, () => {
        if (!shade.active) return;
        if (res.dup) btn('skin-later', 0, 'Дальше', 'primary', back);
        else {
          btn('skin-wear', -140, 'Надеть', 'primary', () => { equipSkin(skin.id); back(); });
          btn('skin-later', 140, 'Потом', 'normal', back);
        }
      });
    };
    timers.push(this.time.delayedCall(steps * stepMs + 120, reveal));
  }

  /** Текстуры эффектов меню: точка конфетти, звёздочка, лучи. */
  _fxTextures() {
    if (!this.textures.exists('fx-dot')) {
      const tex = this.textures.createCanvas('fx-dot', 12, 12);
      const c = tex.getContext();
      c.fillStyle = '#ffffff';
      c.beginPath(); c.arc(6, 6, 5.5, 0, Math.PI * 2); c.fill();
      tex.refresh();
    }
    if (!this.textures.exists('fx-star')) {
      const tex = this.textures.createCanvas('fx-star', 28, 28);
      const c = tex.getContext();
      c.fillStyle = '#ffffff';
      c.beginPath();
      for (let k = 0; k < 10; k++) {
        const r = k % 2 ? 5 : 13, a = -Math.PI / 2 + (k * Math.PI) / 5;
        c.lineTo(14 + Math.cos(a) * r, 14 + Math.sin(a) * r);
      }
      c.closePath(); c.fill();
      tex.refresh();
    }
    if (!this.textures.exists('fx-rays')) {
      const S = 512, tex = this.textures.createCanvas('fx-rays', S, S);
      const c = tex.getContext();
      const g = c.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2, w = Math.PI / 22;
        c.beginPath(); c.moveTo(S / 2, S / 2);
        c.arc(S / 2, S / 2, S / 2, a - w, a + w);
        c.closePath(); c.fill();
      }
      tex.refresh();
    }
  }

  // -------------------------------------------------------------- режимы

  /** Всё, кроме «Играть»: выбор соперника на башне и прежние режимы. */
  showModes() {
    this.section = this.showModes;
    this._clear();
    const title = this._title('Режимы');
    // Секрет: пять тапов по заголовку — «Вечеринка» на 3–4 команды
    title.setInteractive({ useHandCursor: false });
    title.on('pointerdown', () => {
      const t = Date.now();
      this.partyTaps = (this.partyTaps ?? []).filter((x) => t - x < 2500).concat(t);
      if (this.partyTaps.length >= 5) { this.partyTaps = []; haptic('win'); this.showParty(); }
    });
    const cx = this.W / 2;
    const stars = totalStars(challengeStars());
    const done = ascentDone().size;
    const modes = [
      // Бой с ботом с выбором силы и бой по сети — раньше «Соперник» и
      // «С друзьями» на главном; теперь главное там — дуэль
      ['tower', 'Бой с ботом', 'выбери силу: Новичок, Боец, Снайпер · или вдвоём', () => this.showTower()],
      ['online', 'Бой по сети', 'живой соперник прямо сейчас · на рейтинг', () => this.showOnline()],
      ['ascent', 'Кампания «Подъём»', `${ASCENT.length} боёв, монстры и боссы · пройдено ${done} из ${ASCENT.length}`, () => this.showAscent()],
      ['daily', 'Башня дня', 'одна башня на всех · таблица дня', () => this.showDailyTower()],
      ['challenges', 'Испытания', `задачи на три звезды · ★ ${stars} из ${CHALLENGES.length * 3}`, () => this.showChallenges()],
    ];
    // «Классика» и «Свои правила» убраны из списка: старые широкие карты
    // дублировали Подъём. Экраны остались в коде (showCampaign, showQuick)
    // В портрете — столбиком, в ландшафте — в две колонки
    const cols = this.portrait ? 1 : 2;
    const w = this.portrait ? Math.min(this.W - 64, 620) : Math.min(420, (this.W - 96) / 2);
    const h = this.portrait ? 92 : 72, step = this.portrait ? 104 : 84;
    const y0 = 176;
    modes.forEach(([key, title, hint, go], i) => {
      const x = cols === 1 ? cx : cx + ((i % 2) ? 1 : -1) * (w / 2 + 12);
      const y = y0 + Math.floor(i / cols) * step;
      const look = { tower: ['green', 'ui_ic_quick'], online: ['blue', 'ui_ic_duel'], ascent: ['wood', 'ui_ic_modes'],
        daily: ['wood', 'ui_ic_tours'], challenges: ['wood', 'ui_ic_tasks'] }[key];
      this._button(key, x, y, title, hint, go,
        { w, h, titleSize: 28, hintSize: 17, variant: look?.[0] ?? (i < 2 ? 'active' : 'normal'), icon: look?.[1] });
    });
    this._back();
  }

  // ------------------------------------------------------------- вечеринка

  /**
   * Секретный режим «Вечеринка»: 3–4 команды на одной башне. Каждое место —
   * человек (ходят по очереди с одного телефона) или бот. Тап по месту
   * меняет его: человек → бот → … Рейтинг не трогает.
   */
  showParty() {
    this.section = this.showParty;
    this._clear();
    this._title('🎉 Вечеринка', '3–4 команды на одной башне · тап по месту — человек или бот');
    const cx = this.W / 2;
    const kinds = ['human', 'rookie', 'fighter'];
    const label = { human: '🙂 Человек', rookie: '🤖 Бот-новичок', fighter: '🤖 Бот-боец' };
    this.partySeats ??= ['human', 'human', 'rookie'];
    const seats = this.partySeats;
    const w = Math.min(this.W - 64, 560), h = this.portrait ? 76 : 62, step = h + 14;
    const y0 = 190;
    seats.forEach((k, i) => {
      this._button(`party-${i}`, cx, y0 + i * step, `${TEAM_NAMES[i]}: ${label[k]}`, '', () => {
        seats[i] = kinds[(kinds.indexOf(k) + 1) % kinds.length];
        this.showParty();
      }, { w, h, titleSize: 24 });
      this.items.push(this.add.circle(cx - w / 2 + 26, y0 + i * step, 11, TEAM_COLORS[i]).setStrokeStyle(2, 0x0b1018));
    });
    const yN = y0 + seats.length * step + 10;
    const bw = (w - 14) / 2;
    this._button('party-3', cx - bw / 2 - 7, yN, '3 команды', '', () => { this.partySeats = seats.slice(0, 3); this.showParty(); },
      { w: bw, h: 52, titleSize: 20, variant: seats.length === 3 ? 'active' : 'normal' });
    this._button('party-4', cx + bw / 2 + 7, yN, '4 команды', '', () => {
      this.partySeats = seats.length === 4 ? seats : [...seats, 'rookie'];
      this.showParty();
    }, { w: bw, h: 52, titleSize: 20, variant: seats.length === 4 ? 'active' : 'normal' });
    const humans = seats.filter((k) => k === 'human').length;
    this._button('party-go', cx, yN + 96, 'В БОЙ',
      humans ? `людей: ${humans} · ходят по очереди с этого телефона` : 'только боты — смотри, кто победит',
      () => this.start(partyMatch(seats)), { w, h: 96, variant: 'primary', big: true });
    this._back(() => this.showModes());
  }

  // ------------------------------------------------------------ с друзьями

  /**
   * Всё, где играют с людьми, в одном месте: онлайн на рейтинг, дуэли по
   * переписке, турниры и вызов друга. Раньше это были три пункта режимов,
   * кнопка «Мои дуэли» на главном и отдельная вкладка турниров.
   */
  showSocial() {
    this.section = this.showSocial;
    this.duelsFrom = null;
    this._clear();
    this._title('С друзьями', 'дуэль: позвал — и ходите по очереди, когда удобно');
    const cx = this.W / 2;
    const w = Math.min(this.W - 64, 620), h = this.portrait ? 96 : 78, step = this.portrait ? 110 : 90;
    const y0 = 196;
    const n = this.duelsTurn ?? 0;
    // Главное — позвать друга на шахматную партию: одна кнопка, одна
    // карточка в чат. Остальное — ниже и спокойнее
    const rows = [
      ['challenge', '⚔️ Позвать друга', 'на дуэль · ходите по очереди, когда удобно', () => this.challengeFriend(), 'primary'],
      ['duels', 'Мои дуэли', n ? `твой ход: ${n} · на ход 24 часа` : 'кто ходит и сколько осталось', () => { this.duelsFrom = 'social'; this.showDuels(); }],
      ['online', 'Бой онлайн', 'вживую с человеком · рейтинг', () => this.showOnline()],
      ['tournaments', 'Турниры', 'сетка на выбывание · бот напишет, когда стартует', () => this.openTournaments()],
    ];
    rows.forEach(([key, title, hint, go, variant], i) => {
      this._button(key, cx, y0 + i * step, title, hint, go, { w, h, titleSize: 28, hintSize: 17, variant: variant ?? 'normal' });
    });
    if (n) {
      const y = y0 + step - h / 2 + 6;   // значок — на «Мои партии» (второй ряд)
      this.items.push(this.add.circle(cx + w / 2 - 14, y, 17, 0xff4d4d).setStrokeStyle(3, 0x0b1018));
      this.items.push(this.add.text(cx + w / 2 - 14, y, String(n), font(18, 900, '#ffffff')).setOrigin(0.5));
    }
    if (loggedIn()) this._refreshDuelBadge();
    this._back();
    this._scrollable(y0 + rows.length * step);
  }

  // ------------------------------------------------------------- башня дня

  /** Башня дня: таблица дня, моё место, «В бой». Без сервера — просто бой. */
  async showDailyTower() {
    this.section = this.showDailyTower;
    this._clear();
    this._title('Башня дня', 'одна башня на всех · меньше ходов — выше место');
    const cx = this.W / 2;
    const wait = this.add.text(cx, 190, 'загружаю таблицу…', font(this.fs(14), 700, UI.textDim)).setOrigin(0.5, 0);
    this.items.push(wait);
    const local = (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    })();
    const res = await fetchDailyTower();
    if (this.section !== this.showDailyTower) return;
    wait.destroy();
    const day = res?.day ?? local;
    const w = Math.min(560, this.W - 48);
    let y = 186;
    if (res) {
      const head = res.players ? `сегодня сыграли: ${res.players}` : 'сегодня ещё никто не играл — будь первым';
      this.items.push(this.add.text(cx, y, head, font(this.fs(14), 700, UI.textDim)).setOrigin(0.5, 0));
      y += 34;
      // Планка дня — чтобы было что побить ещё до боя
      const best = res.top[0];
      if (best?.won) {
        this.items.push(this.add.text(cx, y, `лучший сегодня: ${best.turns} ${best.turns < 5 ? 'хода' : 'ходов'} — ${best.name}`,
          font(this.fs(16), 800, '#ffe27a')).setOrigin(0.5, 0));
        y += 36;
      }
      y += 6;
      res.top.slice(0, this.portrait ? 10 : 5).forEach((r, i) => {
        const what = r.won ? `${r.turns} ${r.turns < 5 ? 'хода' : 'ходов'} · ${r.hp} hp` : 'не взял';
        this.items.push(this.add.text(cx - w / 2, y, `${i + 1}. ${r.name}`, font(this.fs(15), 800, i < 3 ? UI.accent : UI.text)).setOrigin(0, 0));
        this.items.push(this.add.text(cx + w / 2, y, what, font(this.fs(15), 700, UI.textDim)).setOrigin(1, 0));
        y += this.portrait ? 40 : 30;
      });
      if (res.me) {
        const me = res.me.won ? `${res.me.turns} ходов · ${res.me.hp} hp` : 'пока не взята';
        this.items.push(this.add.text(cx, y + 8, `ты: место ${res.me.place} · ${me} · попыток ${res.me.tries}`,
          font(this.fs(15), 800, '#8ef0a0')).setOrigin(0.5, 0));
        y += 40;
      }
    } else {
      this.items.push(this.add.text(cx, y, 'таблица дня — в Telegram', font(this.fs(14), 700, UI.textDim)).setOrigin(0.5, 0));
      y += 40;
    }
    // Своя серия «Башни дня»: дни подряд с победой, бонус на 3-й и 7-й
    const streak = dailyTowerStreak(day);
    let next = streak + 1;
    while (!streakBonus(next)) next++;
    const left = next - streak;
    const streakLine = streak
      ? `серия башни: ${streak} ${plural(streak, 'день', 'дня', 'дней')} · ещё ${left} ${plural(left, 'день', 'дня', 'дней')} — +${streakBonus(next)} монет`
      : `бери башню каждый день: на 3-й день подряд +${streakBonus(3)} монет`;
    this.items.push(this.add.text(cx, y + 6, streakLine, font(this.fs(15), 800, streak ? '#8fe3ff' : UI.textDim)).setOrigin(0.5, 0));
    y += 40;
    const won = dailyTowerWon(day);
    this._button('daily-go', cx, Math.max(y + 70, this.portrait ? 640 : 0), won ? 'Ещё попытка' : 'В бой',
      won ? 'в таблице — лучшая попытка дня' : 'первая победа дня — +60 монет',
      () => this.start(dailyMatch(day)),
      this.portrait ? { variant: 'primary', w: 360, h: 96, titleSize: 30 } : { variant: 'primary', w: 320, h: 74 });
    this._back(() => this.showModes());
  }

  // ------------------------------------------------------ кампания «Подъём»

  /**
   * Карта «Подъёма»: тропа снизу вверх — двадцать боёв узлами, четыре главы
   * со своим видом (цвет и значок места), у босса узел крупнее и с его
   * портретом. У узла — звёзды; текущий бой подсвечен, и карта открывается
   * прокрученной к нему. Тап по узлу — описание боя.
   * Плоский список не звал переигрывать; тропа со звёздами — зовёт.
   */
  showAscent() {
    const keep = this.section === this.showAscent ? this.scrollY : null;
    this.section = this.showAscent;
    this._clear();
    const done = ascentDone();
    const stars = ascentStars();
    const total = ASCENT.reduce((a, m) => a + (stars[m.id] ?? 0), 0);
    this._title('Подъём', `пройдено ${done.size} из ${ASCENT.length} · ★ ${total} из ${ASCENT.length * 3}`);
    // Главы, пройденные раньше, чем за них стали давать коробку, — задним числом
    const fresh = claimChapterBoxes();
    if (fresh.length) {
      grantBoxes(fresh.length);
      haptic('win');
      sfx.play('pickup');
      // Плашка поверх карты — не крутится вместе с ней
      const note = this.add.text(this.W / 2, 150 + this.oy, fresh.length > 1
        ? `🎁 Главы пройдены — коробки со скином ×${fresh.length}` : '🎁 Глава пройдена — коробка со скином!',
      font(22, 900, '#1a1408')).setOrigin(0.5).setPadding(16, 8, 16, 8).setBackgroundColor('#8ef0a0')
        .setScrollFactor(0).setDepth(50);
      this.items.push(note);
      this.tweens.add({ targets: note, alpha: 0, delay: 3200, duration: 500 });
    }

    const W = this.W, cx = W / 2;
    const step = this.portrait ? 132 : 112;
    const head = this.portrait ? 120 : 100;
    const amp = Math.min(W * 0.2, 190);
    const look = {
      foot: { color: 0x4f9a46, icon: 'mountain' }, glacier: { color: 0x6fc3e8, icon: 'snowflake' },
      crater: { color: 0xe0642c, icon: 'volcano' }, space: { color: 0x8a6cf0, icon: 'planet' },
    };
    // Сверху вниз: последняя глава — наверху, первый бой — в самом низу
    const rows = [];
    let y = 190;
    for (const ch of [...CHAPTERS].reverse()) {
      rows.push({ kind: 'chapter', ch, y: y + head / 2 });
      y += head;
      const list = ASCENT.filter((m) => m.chapter === ch.id).reverse();
      for (const m of list) {
        const i = ASCENT.indexOf(m);
        rows.push({ kind: 'node', m, i, y: y + step / 2, x: cx + Math.sin(i * 1.15) * amp });
        y += step;
      }
    }
    const bottom = y;
    const nodes = rows.filter((r) => r.kind === 'node');
    const current = nodes.find((r) => ascentOpen(r.i, done) && !done.has(r.m.id))
      ?? nodes.find((r) => r.i === ASCENT.length - 1);

    // Тропа: отрезки между соседними боями, пройденные — золотом
    const path = this.add.graphics().setDepth(-1);
    for (const r of nodes) {
      const prev = nodes.find((o) => o.i === r.i - 1);
      if (!prev) continue;
      const gone = done.has(prev.m.id);
      path.lineStyle(gone ? 10 : 8, gone ? 0xffc247 : 0x2a3350, 1).lineBetween(prev.x, prev.y, r.x, r.y);
    }
    this.items.push(path);

    for (const r of rows) {
      if (r.kind === 'chapter') {
        const lk = look[r.ch.id];
        const n = ASCENT.filter((m) => m.chapter === r.ch.id);
        const got = n.filter((m) => done.has(m.id)).length;
        const open = ascentOpen(ASCENT.indexOf(n[0]), done);
        const bw = Math.min(W - 48, 620), bh = head - 28;
        const g = this.add.graphics();
        g.fillStyle(lk.color, open ? 0.28 : 0.12).fillRoundedRect(cx - bw / 2, r.y - bh / 2, bw, bh, 22);
        g.lineStyle(3, lk.color, open ? 0.9 : 0.4).strokeRoundedRect(cx - bw / 2, r.y - bh / 2, bw, bh, 22);
        this.items.push(g);
        const ix = cx - bw / 2 + 44;
        if (this.textures.exists(`emoji_${lk.icon}`)) {
          this.items.push(this.add.image(ix, r.y, `emoji_${lk.icon}`).setScale(52 / 128).setAlpha(open ? 1 : 0.5));
        }
        const idx = CHAPTERS.indexOf(r.ch) + 1;
        this.items.push(this.add.text(ix + 40, r.y - 12, `Глава ${idx} · ${r.ch.title}`, font(this.portrait ? 26 : 23, 800, open ? UI.text : UI.textDim))
          .setOrigin(0, 0.5));
        const sub = !open ? 'откроется после предыдущей главы'
          : got === n.length ? '✓ пройдена · коробка со скином получена' : `${got} из ${n.length} · вся глава — коробка со скином`;
        this.items.push(this.add.text(ix + 40, r.y + 18, sub, font(this.fs(14), 700, got === n.length ? '#8ef0a0' : UI.textDim))
          .setOrigin(0, 0.5));
        continue;
      }
      const { m, i } = r;
      const open = ascentOpen(i, done), won = done.has(m.id), now = r === current;
      const rad = m.boss ? 54 : 38;
      if (now) {
        const ring = this.add.circle(r.x, r.y, rad + 12).setStrokeStyle(5, 0x8fe3ff, 0.9);
        this.tweens.add({ targets: ring, scale: 1.12, alpha: 0.4, duration: 800, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        this.items.push(ring);
      }
      const fill = won ? 0xffc247 : open ? 0x8fe3ff : 0x22293a;
      const node = this.add.circle(r.x, r.y, rad, fill).setStrokeStyle(5, now ? 0xffffff : 0x0b1018);
      this.items.push(node);
      const bossKey = m.boss ? { true: 'mon_boss', yeti: 'mon_yeti', golem: 'mon_golem', slimeking: 'mon_slime' }[m.boss] : null;
      if (bossKey && this.textures.exists(bossKey)) {
        const img = this.add.image(r.x, r.y + 4, bossKey);
        img.setScale(Math.min((rad * 1.8) / img.width, (rad * 1.8) / img.height)).setAlpha(open ? 1 : 0.45);
        if (!open) img.setTint(0x555a66);
        this.items.push(img);
      } else {
        const num = this.add.text(r.x, r.y, `${i + 1}`, font(30, 900, open ? '#2a1c06' : UI.textDim)).setOrigin(0.5);
        if (open) num.setStroke('#000000', 0);
        this.items.push(num);
      }
      // Звёзды — под узлом
      const st = stars[m.id] ?? 0;
      for (let k = 0; k < 3; k++) {
        this.items.push(this.add.text(r.x + (k - 1) * 26, r.y + rad + 16, '★',
          font(24, 900, k < st ? '#ffd23f' : won ? '#5a5f70' : '#2c3242')).setOrigin(0.5));
      }
      // Название — сбоку, со стороны центра экрана
      const right = r.x <= cx;
      const tx = r.x + (right ? 1 : -1) * (rad + 18);
      const title = this.add.text(tx, r.y - 10, m.title, font(this.portrait ? 22 : 20, 800, open ? UI.text : UI.textDim))
        .setOrigin(right ? 0 : 1, 0.5);
      this.items.push(title);
      const hint = now ? (won ? 'ещё звёзды?' : 'ты здесь') : !open ? '' : st < 3 ? `★ ${st} из 3` : 'все звёзды';
      if (hint) {
        this.items.push(this.add.text(tx, r.y + 18, m.boss ? `босс · ${hint}` : hint,
          font(this.fs(13), 700, now ? '#8fe3ff' : UI.textDim)).setOrigin(right ? 0 : 1, 0.5));
      }
      if (open) {
        node.setInteractive({ useHandCursor: true });
        node.on('pointerup', () => { if (!this._dragging) { haptic('tap'); this.showAscentBrief(m); } });
      }
      this.buttons[`up-${m.id}`] = { x: r.x, y: r.y + this.oy, w: rad * 2, h: rad * 2, enabled: open };
    }
    this._back(() => this.showModes());
    this._scrollable(bottom + 40);
    // Открыли — текущий бой на виду, посередине экрана
    const mid = (this.bottomY(96) + 160) / 2;
    this._setScroll(keep ?? (current ? current.y - mid : 0));
  }

  showAscentBrief(m) {
    this.section = () => this.showAscentBrief(m);
    this._clear();
    this._title(m.title, ascentDone().has(m.id) ? 'пройдено' : '');
    const cx = this.W / 2;
    const w = Math.min(640, this.W - 56);
    const mons = m.monsters ?? {};
    const parts = [];
    if (m.boss) parts.push(`босс: ${bossName(m)}`);
    if (mons.slime) parts.push(`слизней: ${mons.slime}`);
    if (mons.cactus) parts.push(`кактусов: ${mons.cactus}`);
    const sides = m.teams.length > 1
      ? `${m.teams[0].worms} против ${m.teams[1].worms}`
      : `${m.teams[0].worms} бойца против босса`;
    // Аффиксы уровня — что здесь особенного
    const affixes = (m.affixes ?? DEFAULT_AFFIXES[chapterOf(m).variant] ?? []).map((id) => AFFIXES[id]).filter(Boolean);
    const affixLines = affixes.length ? ['', ...affixes.map((a) => `◆ ${a.name}: ${a.desc}`)] : [];
    const t = this.add.text(cx, 176, [m.brief, '', sides, parts.join(' · '), ...affixLines].join('\n'), font(this.fs(16), 700))
      .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(w - 40).setLineSpacing(6);
    this.items.push(t);
    this._button('start', cx, 176 + t.height + 90, 'В бой', '', () => this.start(ascentMatch(m.id)),
      this.portrait ? { variant: 'primary', w: 360, h: 88, titleSize: 30 } : { variant: 'primary', w: 300, h: 66 });
    this._back(() => this.showAscent());
  }

  // ----------------------------------------------------------- испытания

  /** Список испытаний: звёзды у каждого, закрытые — до звезды в предыдущем. */
  showChallenges() {
    this.section = this.showChallenges;
    this._clear();
    const best = challengeStars();
    this._title('Испытания', `★ ${totalStars(best)} из ${CHALLENGES.length * 3} · за новую звезду +${STAR_COINS} монет`);
    const W = this.W;
    const roomy = this.portrait;
    const cols = roomy ? 1 : 3;
    const w = roomy ? Math.min(W - 64, 620) : Math.min(440, (W - 80) / 3);
    const h = roomy ? 96 : 84, gap = roomy ? 12 : 12;
    const x0 = W / 2 - ((cols - 1) * (w + 16)) / 2;
    const y0 = 172 + h / 2;
    CHALLENGES.forEach((c, i) => {
      const open = challengeOpen(i, best);
      const n = best[c.id] ?? 0;
      const x = x0 + (i % cols) * (w + 16), y = y0 + Math.floor(i / cols) * (h + gap);
      const next = open && n === 0;
      this._button(`ch-${c.id}`, x, y, `${i + 1}. ${c.title}`,
        open ? `${'★'.repeat(n)}${'☆'.repeat(3 - n)}` : 'откроется после звезды в предыдущем',
        () => this.showChallengeBrief(c), {
          w, h, enabled: open, variant: next ? 'primary' : 'normal',
          titleSize: roomy ? 26 : 22, hintSize: open ? (roomy ? 26 : 22) : (roomy ? 16 : 14),
        });
    });
    this._back(() => this.showModes());
  }

  showChallengeBrief(c) {
    this.section = () => this.showChallengeBrief(c);
    this._clear();
    const n = challengeStars()[c.id] ?? 0;
    this._title(c.title, `лучший результат: ${n ? '★'.repeat(n) + '☆'.repeat(3 - n) : 'ещё не пройдено'}`);
    const W = this.W, cx = W / 2;
    const w = Math.min(640, W - 56);
    const lines = [
      c.brief,
      '',
      '★ — победить',
      `★★ — победить не дольше чем за ${c.stars.turns} своих ${c.stars.turns < 5 ? 'хода' : 'ходов'}`,
      '★★★ — и не потерять ни одного очка здоровья',
    ];
    const t = this.add.text(cx, 176, lines.join('\n'), font(this.fs(16), 700))
      .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(w - 40).setLineSpacing(6);
    this.items.push(t);
    this._button('start', cx, 176 + t.height + 90, 'В бой', '', () => this.start(challengeMatch(c.id)),
      this.portrait ? { variant: 'primary', w: 360, h: 88, titleSize: 30 } : { variant: 'primary', w: 300, h: 66 });
    this._back(() => this.showChallenges());
  }

  // --------------------------------------------------------------- башня

  showTower() {
    this.section = this.showTower;
    this._clear();
    this._title('Башня', 'по два бойца · ход 25 с · три троса за ход');
    const cx = this.W / 2;
    const y0 = 196, step = 106;
    const big = { w: Math.min(this.W - 64, 620), h: 92, titleSize: 28, hintSize: 18 };
    // Выбор запоминается: большая кнопка «Играть» запускает его же
    const go = (level) => { this.playChoice = { level }; this.start(towerMatch(level)); };
    this._button('tower-fighter', cx, y0, 'Против бота: Боец', 'считает выстрел и пользуется тросом',
      () => go('fighter'), { ...big, variant: 'primary' });
    this._button('tower-rookie', cx, y0 + step, 'Против бота: Новичок', 'стоит на месте, целится грубо',
      () => go('rookie'), big);
    this._button('tower-sniper', cx, y0 + step * 2, 'Против бота: Снайпер', 'промахивается редко',
      () => go('sniper'), big);
    this._button('tower-hotseat', cx, y0 + step * 3, 'Вдвоём на одном телефоне', 'ходы по очереди',
      () => go(null), big);
    // С другом — всегда шахматная партия: каждый со своего телефона, когда удобно
    this._button('tower-friend', cx, y0 + step * 4, '⚔️ С другом', 'дуэль · каждый со своего телефона',
      () => this._inviteFriend(), big);
    this._back(() => this.showModes());
  }

  // ------------------------------------------------------- быстрая игра

  showQuick() {
    this.section = this.showQuick;
    this._clear();
    const o = this.quickOptions;
    this._title('Быстрая игра', `${o.worms} на ${o.worms} · ход ${o.turnTime} с`);
    const cx = this.W / 2;

    // Настройки партии: каждая кнопка перебирает свои варианты по кругу.
    // Выбор запоминается и действует и на игру вдвоём, и против бота.
    const shapes = ['random', ...SHAPES.filter((sh) => !sh.hidden).map((sh) => sh.id)];
    const shapeName = (id) => (id === 'random' ? 'любая' : SHAPES.find((sh) => sh.id === id)?.name ?? id);
    const cycle = (list, cur) => list[(list.indexOf(cur) + 1) % list.length];
    const roomy = this.roomy;
    const opt = (key, x, w, label, next) => this._button(key, x, roomy ? 180 : 168, label, '',
      () => { this.quickOptions = { ...this.quickOptions, ...next() }; this.showQuick(); },
      roomy ? { w, h: 58, titleSize: 20 } : { w, h: 44 });
    opt('opt-shape', cx - 140, 270, `Карта: ${shapeName(o.shape)}`,
      () => ({ shape: cycle(shapes, o.shape) }));
    opt('opt-worms', cx + 70, 140, `Бойцов: ${o.worms}`,
      () => ({ worms: cycle(QUICK_OPTIONS.worms, o.worms) }));
    opt('opt-time', cx + 215, 140, `Ход: ${o.turnTime} с`,
      () => ({ turnTime: cycle(QUICK_OPTIONS.turnTime, o.turnTime) }));

    const y0 = roomy ? 286 : 240, step = roomy ? 106 : 74;
    const row = roomy ? this.rowStyle : {};
    this._button('hotseat', cx, y0, 'Вдвоём на одном устройстве', 'ходы по очереди',
      () => this.start(quickMatch(null, o)), { ...row, variant: 'primary' });

    const levels = ['rookie', 'fighter', 'sniper'];
    const hints = {
      rookie: 'только базука, целится грубо',
      fighter: 'считает траекторию, бьёт уверенно',
      sniper: 'всё оружие, промахивается редко',
    };
    levels.forEach((id, i) => {
      this._button(id, cx, y0 + step * (i + 1), `Против бота: ${BOT_LEVELS[id].name}`,
        hints[id], () => this.start(quickMatch(id, o)), row);
    });
    this._back(() => this.showModes());
  }

  /** Настройки быстрой игры: запоминаются в браузере. */
  get quickOptions() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem('worms.quick.v1') ?? 'null'); } catch { saved = null; }
    const pick = (list, v, d) => (list.includes(v) ? v : d);
    const shapes = ['random', ...SHAPES.filter((sh) => !sh.hidden).map((sh) => sh.id)];
    return {
      shape: pick(shapes, saved?.shape, 'random'),
      worms: pick(QUICK_OPTIONS.worms, saved?.worms, 2),
      turnTime: pick(QUICK_OPTIONS.turnTime, saved?.turnTime, 30),
    };
  }

  set quickOptions(v) {
    try { localStorage.setItem('worms.quick.v1', JSON.stringify(v)); } catch { /* инкогнито */ }
  }

  // ------------------------------------------------------------ кампания

  showCampaign() {
    this.section = this.showCampaign;
    this._clear();
    const done = loadProgress();
    this._title('Кампания', `пройдено ${done.size} из ${MISSIONS.length}`);

    // Восемь миссий в столбик не влезают по высоте — раскладываем в две
    // колонки. Ширина плашки при этом меньше обычной кнопки меню.
    // В вертикальном телефоне места по высоте хватает на один столбец
    // крупных строк — так и читать, и попадать пальцем проще
    const roomy = this.roomy;
    const w = roomy ? Math.min(this.W - 64, 620) : Math.min(400, (this.W - 60) / 2);
    const rows = roomy ? MISSIONS.length : Math.ceil(MISSIONS.length / 2);
    const step = roomy ? 94 : 70;
    const y0 = roomy ? 178 : 168;
    const colX = roomy ? [this.W / 2] : [this.W / 2 - w / 2 - 14, this.W / 2 + w / 2 + 14];

    const rewards = new Set(rewardMissions(MISSIONS.map((mm) => mm.id)));
    const claimed = new Set(skinState().claimed);
    MISSIONS.forEach((m, i) => {
      const open = isUnlocked(i, done);
      const mark = done.has(m.id) ? ' ✓' : '';
      // Красная плашка — только у той миссии, которую играть дальше:
      // тусклая красная у запертой читалась как «сломано», а не «закрыто».
      const next = open && !done.has(m.id);
      this._button(m.id, colX[Math.floor(i / rows)], y0 + step * (i % rows),
        `${i + 1}. ${m.title}${mark}`,
        open ? m.subtitle : 'откроется после предыдущей',
        () => this.showBrief(m),
        roomy
          ? { enabled: open, variant: next ? 'primary' : 'normal', w, h: 82, titleSize: 25, hintSize: 17 }
          : { enabled: open, variant: next ? 'primary' : 'normal', w, h: 60 });
      // Миссии с наградой помечены коробкой, пока она не получена
      if (rewards.has(m.id) && !claimed.has(m.id) && this.textures.exists(this.boxKey)) {
        const size = roomy ? 44 : 32;
        this.items.push(this.add.image(colX[Math.floor(i / rows)] + w / 2 - size * 0.8,
          y0 + step * (i % rows), this.boxKey)
          .setScale(fitScale(this, this.boxKey, size)).setAlpha(open ? 1 : 0.5));
      }
    });
    this._back(() => this.showModes());
  }

  /** Вводная перед миссией: без неё условия видно только по факту. */
  showBrief(mission) {
    this.section = () => this.showBrief(mission);
    this._clear();
    this._title(mission.title, mission.subtitle);
    const cx = this.W / 2;

    // Строки переносятся по ширине плашки, высота считается по тексту:
    // на телефоне кегль крупнее, и длинная фраза в одну строку не влезает
    const w = Math.min(640, this.W - 56);
    const y = 168;
    let ty = y + 24;
    const lines = mission.brief.map((line) => {
      const t = this.add.text(cx, ty, line, font(this.fs(15), 700))
        .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(w - 48);
      ty += t.height + 10;
      this.items.push(t);
      return t;
    });
    const h = ty - y + 14;
    ensureButton(this, `menu-panel-${w}x${Math.round(h)}`, w, Math.round(h), 'normal');
    const panel = this.add.image(cx, y + h / 2, `menu-panel-${w}x${Math.round(h)}`).setOrigin(0.5).setDepth(-1);
    this.items.push(panel);
    for (const t of lines) t.setDepth(1);
    this.items.push(this.add.text(cx, y + h + 14,
      `Задача: ${objectiveText(mission.objective)}`, font(this.fs(14), 800, UI.accent))
      .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(w));

    this._button('start', cx, y + h + (this.roomy ? 110 : 74), 'В бой', '',
      () => this.start(campaignMatch(mission.id)),
      this.roomy ? { variant: 'primary', w: 360, h: 88, titleSize: 30 } : { variant: 'primary', w: 300, h: 62 });
    this._back(() => this.showCampaign());
  }

  // -------------------------------------------------------------- онлайн

  showOnline() {
    this.section = this.showOnline;
    this._clear();
    // Профиль с сервера (только в Telegram): рейтинг там главный. Придёт —
    // раздел перерисуется с настоящими числами
    syncMe().then((row) => { if (row && this.section === this.showOnline) this.showOnline(); });
    const me = player();
    this._title('Онлайн', leagueLabel(me.rating));
    const cx = this.W / 2;

    this._leagueBar(cx, 132, me.rating);

    // Профиль — Telegram-аккаунт; кабинет со статистикой по кнопке
    this._button('profile', cx, 186, `${me.name} · кабинет`, '', () => this.openAccount(), { w: 300, h: 44 });
    this.items.push(this.add.text(cx, 214,
      `побед ${me.wins} · поражений ${me.losses}`, font(this.fs(12), 700, UI.textDim))
      .setOrigin(0.5, 0));

    // Режим: на рейтинг или без. У каждого свои столы и своя очередь
    // поиска; выбор запоминается.
    const casual = this.onlineQueue === 'casual';
    const tab = (key, label, queue) => this._button(key, cx + (queue === 'casual' ? 106 : -106), 262,
      label, '', () => { this.onlineQueue = queue; this.showOnline(); },
      { w: 208, h: 40, variant: this.onlineQueue === queue ? 'active' : 'normal' });
    tab('mode-rated', 'Рейтинг', 'rated');
    tab('mode-casual', 'Без рейтинга', 'casual');

    const y0 = 322, step = 74;
    this._button('create', cx, y0, 'Создать игру',
      casual ? 'без рейтинга · стол увидят все в лобби' : 'на рейтинг · стол увидят все в лобби',
      () => this.createGame(), { variant: 'primary' });
    this._button('quickmatch', cx, y0 + step, 'Быстрый бой', this._searchHint(),
      () => this.startSearch());
    // Код от друга — редкий путь, кнопка маленькая и внизу
    this._button('join', this.W - 108, this.bottomY(46), 'по коду', '',
      () => this.askCode(), { w: 180, h: 50 });
    this._button('top', this.W - 300, this.bottomY(46), '🏆 Топ', '',
      () => { this.topFrom = 'online'; this.showTop(); }, { w: 170, h: 50 });

    this._back(() => this.showModes());
    this._ensureLobby();
    this._showTables(this.lobby?.tables() ?? []);
  }

  /**
   * Таблица лидеров с сервера. Видна всем, попасть в неё — сыграть бой по
   * сети с аккаунтом против соперника с аккаунтом.
   *
   * Сверху два переключателя в один ряд: «Все / Друзья» и, для всех,
   * «Рейтинг / Турниры». Друзья — свой список с местом и «Вызвать».
   */
  showTop(kind = this.topKind ?? 'rating', scope = this.topScope ?? 'all') {
    this.section = this.showTop;
    this.topKind = kind;
    this.topScope = scope;
    this._clear();
    const friends = scope === 'friends';
    this._title(friends ? 'Друзья' : 'Топ игроков', friends ? 'кого ты позвал, кто позвал тебя и с кем ты сыграл на рейтинг'
      : kind === 'tourney' ? 'по победам в турнирах' : 'рейтинг по боям по сети и дуэлям');
    const cx = this.W / 2;
    // Ряд: [Все][Друзья]  [Рейтинг][Турниры] — 652 в ширину, влезает и в портрет 720
    const bw = 150, x0 = cx - 326;
    const seg = (key, label, x, on, onTap) => this._button(key, x, 160, label, '', onTap,
      { w: bw, h: 40, variant: on ? 'active' : 'normal' });
    seg('top-all', 'Все', x0 + 75, !friends, () => this.showTop(kind, 'all'));
    seg('top-friends', 'Друзья', x0 + 233, friends, () => this.showTop(kind, 'friends'));
    if (!friends) {
      seg('top-rating', 'Рейтинг', x0 + 419, kind === 'rating', () => this.showTop('rating', 'all'));
      seg('top-tourney', 'Турниры', x0 + 577, kind === 'tourney', () => this.showTop('tourney', 'all'));
    }
    const note = this.add.text(cx, 204, 'загружаю…', font(this.fs(14), 700, UI.textDim)).setOrigin(0.5, 0);
    this.items.push(note);
    // Пришли со вкладки — внизу вкладки; из лобби — кнопка «назад» в лобби
    if (this.topFrom === 'tab') this._tabs('top');
    else this._back(() => this.showOnline());
    const still = () => this.section === this.showTop && this.topKind === kind && this.topScope === scope;

    if (friends) {
      // Сводка — на месте второго переключателя
      this.friendsHead = this.add.text(x0 + 498, 160, '', font(this.fs(13), 800, UI.accent)).setOrigin(0.5);
      this.items.push(this.friendsHead);
      if (!loggedIn()) {
        note.destroy();
        this._renderFriends(null);
        return;
      }
      fetchFriends().then((data) => {
        if (!still()) return;
        this.friendRows = data.friends;
        note.destroy();
        this._renderFriends(data);
      }).catch((e) => {
        if (still()) note.setText(`сервер недоступен: ${e.message}`);
      });
      return;
    }

    if (kind === 'rating') this._seasonLine(still);
    fetchTop(10, kind).then((rows) => {
      if (!still()) return;
      this.topRows = rows;
      note.destroy();
      this._renderTop(rows, kind);
    }).catch((e) => {
      if (!still()) return;
      note.setText(`сервер недоступен: ${e.message}`);
    });
  }

  /**
   * Сезон над топом: «🏁 Сезон 2 · до конца 5 д 3 ч · награды ›» на месте
   * подзаголовка. Тап — окно с наградами и тем, где игрок сейчас.
   */
  _seasonLine(still) {
    fetchSeason().then((s) => {
      if (!s || !still()) return;
      this.season = s;
      const left = Math.max(0, s.endsAt - Date.now());
      const d = Math.floor(left / 86400_000), h = Math.floor((left % 86400_000) / 3600_000);
      // Подзаголовок «рейтинг по боям…» уступает место сезону
      const sub = this.items.find((o) => o.type === 'Text' && Math.abs(o.y - 106) < 1 && o !== this.items[0]);
      sub?.destroy();
      const t = this.add.text(this.W / 2, 106, `🏁 Сезон ${s.n} · до конца ${d} д ${h} ч · награды ›`,
        font(this.fs(16), 800, '#ffd166')).setOrigin(0.5, 0);
      this.items.push(t);
      t.setInteractive({ useHandCursor: true });
      t.on('pointerup', () => { if (!this._dragging) { haptic('tap'); this._seasonPanel(s); } });
    }).catch(() => {});
  }

  /** Окно сезона: где ты, сколько партий до зачёта и что дадут за лигу и место. */
  _seasonPanel(s) {
    const W = this.W, H = this.H, cx = W / 2;
    const layer = [];
    const add = (o) => { o.setDepth(52); layer.push(o); this.items.push(o); return o; };
    const close = () => { for (const o of layer) o.destroy(); };
    const shade = add(this.add.rectangle(0, this.topY(0), W, H, 0x05070c, 0.8).setOrigin(0, 0));
    shade.setInteractive();
    shade.on('pointerup', close);
    const pw = Math.min(W - 40, 620), ph = Math.min(H - 120, 640);
    const top = this.topY(H / 2 - ph / 2);
    const g = add(this.add.graphics());
    g.fillStyle(0x161c2e, 0.98).fillRoundedRect(cx - pw / 2, top, pw, ph, 22);
    g.lineStyle(3, 0xffd166, 0.8).strokeRoundedRect(cx - pw / 2, top, pw, ph, 22);
    add(this.add.text(cx, top + 22, `🏁 Сезон ${s.n}`, font(34, 900, UI.accent)).setOrigin(0.5, 0));
    const me = s.me;
    const mine = !me ? 'войди в игру через Telegram — и сезон засчитает твои бои'
      : me.eligible ? `ты сейчас ${me.rank}-й · награда — по месту и лиге в конце сезона`
        : `сыграй ещё ${s.minGames - me.games} ${s.minGames - me.games === 1 ? 'бой' : 'боя'} на рейтинг — и ты в зачёте`;
    add(this.add.text(cx, top + 72, mine, font(18, 800, me?.eligible ? '#8ef0a0' : '#ffe9c2'))
      .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(pw - 40));
    let y = top + 118;
    add(this.add.text(cx - pw / 2 + 24, y, 'За место', font(18, 900, UI.textDim)).setOrigin(0, 0));
    y += 30;
    for (const p of s.places) {
      const who = p.from === p.to ? `${p.from}-е` : `${p.from}–${p.to}`;
      add(this.add.text(cx - pw / 2 + 24, y, `${p.title.split(' ')[0]} ${who}`, font(19, 800, UI.text)).setOrigin(0, 0));
      add(this.add.text(cx + pw / 2 - 24, y, `🎁 ×${p.boxes} · +${p.coins} 🪙 · титул`, font(18, 800, '#ffd166')).setOrigin(1, 0));
      y += 32;
    }
    y += 10;
    add(this.add.text(cx - pw / 2 + 24, y, 'За лигу', font(18, 900, UI.textDim)).setOrigin(0, 0));
    y += 30;
    for (const l of s.leagues.slice().reverse()) {
      if (y > top + ph - 70) break;
      add(this.add.text(cx - pw / 2 + 24, y, `${l.name} (${l.min}+)`, font(18, 800, UI.text)).setOrigin(0, 0));
      add(this.add.text(cx + pw / 2 - 24, y, `${l.boxes ? `🎁 ×${l.boxes} · ` : ''}+${l.coins} 🪙`, font(18, 800, '#ffe9c2')).setOrigin(1, 0));
      y += 30;
    }
    add(this.add.text(cx, top + ph - 44, `в конце сезона рейтинг сжимается к 1000 вдвое · в зачёт — от ${s.minGames} боёв`,
      font(15, 700, UI.textDim)).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(pw - 40));
  }

  /**
   * Плашка сезона на главном: «🏁 Сезон 1 · ещё 8 д» и справа «ты 5-й ›»
   * (или «в зачёт: ещё 2 боя»). Данные — с сервера, раз в минуту.
   */
  _seasonCard(cx, y, w) {
    let h = 54, g, flag = '🏁 ', ty = y, lx = cx - w / 2 + 18, rx = cx + w / 2 - 18;
    if (hasArt(this, 'ribbon')) {
      // Красная лента с клетчатым флажком; надписи — на полотнище
      h = 84;
      g = this.add.image(cx, y, ensureArt(this, `menu-ribbon-${w}x${h}`, w, h, 'ribbon', 1));
      flag = '';
      ty = y + h * 0.04;
      lx = cx - w / 2 + h * 0.62;
      rx = cx + w / 2 - h * 0.5;
    } else {
      g = this.add.graphics();
      g.fillStyle(0x2a1f40, 0.96).fillRoundedRect(cx - w / 2, y - h / 2, w, h, 16);
      g.lineStyle(3, 0xffd166, 0.85).strokeRoundedRect(cx - w / 2, y - h / 2, w, h, 16);
    }
    const left = this.add.text(lx, ty, `${flag}Сезон`, font(21, 900, '#ffe27a')).setOrigin(0, 0.5);
    const right = this.add.text(rx, ty, 'награды ›', font(18, 800, '#fff1d6')).setOrigin(1, 0.5);
    const zone = this.add.zone(cx, y, w, h).setInteractive({ useHandCursor: true });
    zone.on('pointerup', () => { if (!this._dragging) { haptic('tap'); this.topFrom = 'tab'; this.showTop('rating', 'all'); } });
    this.items.push(g, left, right, zone);
    this.buttons.season = { x: cx, y: y + this.oy, w, h, enabled: true };
    const fill = (s) => {
      if (!s || !left.active) return;
      const d = Math.max(0, Math.ceil((s.endsAt - Date.now()) / 86400_000));
      left.setText(`${flag}Сезон ${s.n} · ещё ${d} д`);
      const me = s.me;
      right.setText(me?.eligible ? `ты ${me.rank}-й ›` : me ? `в зачёт: ещё ${s.minGames - me.games} ›` : 'награды ›');
      right.setColor(me?.eligible ? '#b6ffc4' : '#fff1d6');
    };
    const now = Date.now();
    if (this.seasonData && now - this.seasonData.at < 60_000) { fill(this.seasonData.s); return; }
    fetchSeason().then((s) => { this.seasonData = { at: Date.now(), s }; fill(s); }).catch(() => {});
  }

  /**
   * Лента событий одной строкой над бойцом: сменяется раз в четыре секунды.
   * Тап — в топ. Пустая лента — ничего.
   */
  _feedTicker(cx, y, w) {
    // Нарисованный «пузырь» с хвостиком; без картинки — тёмная плашка
    const art = hasArt(this, 'bubble');
    // Пузырь — раньше надписи: позже созданный рисуется поверх
    const bubble = art ? this.add.image(cx, y, '__DEFAULT').setOrigin(0.5, 0).setAlpha(0) : null;
    const pill = this.add.text(cx, y + (art ? 4 : 0), '', font(17, 800, '#ffe9c2')).setOrigin(0.5, 0)
      .setPadding(12, 6, 12, 6).setAlpha(0);
    if (!art) pill.setBackgroundColor('#1c1440');
    if (bubble) this.items.push(bubble);
    this.items.push(pill);
    pill.setInteractive({ useHandCursor: true });
    pill.on('pointerup', () => { if (!this._dragging) { haptic('tap'); this.topFrom = 'tab'; this.showTop('rating', 'all'); } });
    const section = this.section;
    const show = (items, i) => {
      if (!pill.active || this.section !== section || !items.length) return;
      const text = items[i % items.length].text;
      pill.setText(text.length > 44 ? `${text.slice(0, 43)}…` : text);
      if (pill.width > w - 24) pill.setScale((w - 24) / pill.width); else pill.setScale(1);
      if (bubble) {
        // Ширина пузыря — по надписи, шагом 24: текстур немного, и они общие
        const bw = Math.min(w + 12, Math.ceil((pill.displayWidth + 40) / 24) * 24), bh = 64;
        bubble.setTexture(ensureArt(this, `menu-bubble-${bw}x${bh}`, bw, bh, 'bubble', 0.5)).setY(y - 6);
      }
      const shown = bubble ? [pill, bubble] : pill;
      this.tweens.add({ targets: shown, alpha: 1, duration: 260 });
      this.tweens.add({ targets: shown, alpha: 0, delay: 3600, duration: 260,
        onComplete: () => this.time.delayedCall(80, () => show(items, i + 1)) });
    };
    const now = Date.now();
    const cached = this.feedCache && now - this.feedCache.at < 60_000 ? this.feedCache.items : null;
    if (cached) { show(cached, 0); return; }
    fetchFeed(12).then((items) => { this.feedCache = { at: Date.now(), items }; show(items, 0); }).catch(() => {});
  }

  /**
   * Новая лига в этом сезоне — праздник на весь экран: значок лиги, салют
   * и подарок (он уже лежит на сервере и придёт с синхронизацией).
   * Каждую лигу сезона — один раз (помним на устройстве).
   */
  _leagueParty(p, onSeen = () => {}) {
    const W = this.W, H = this.H, cx = W / 2, cy = this.topY(H * 0.4);
    const L = leagueOf(LEAGUES.find((l) => l.id === p.league)?.min ?? 0);
    const layer = [];
    const add = (o) => { o.setDepth(54); layer.push(o); this.items.push(o); return o; };
    add(this.add.rectangle(0, this.topY(0), W, H, 0x05070c, 0.85).setOrigin(0, 0)).setInteractive();
    // Лучи за значком крутятся
    const rays = add(this.add.graphics({ x: cx, y: cy }));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      rays.fillStyle(L.color, 0.18).fillTriangle(0, 0, Math.cos(a - 0.12) * 420, Math.sin(a - 0.12) * 420, Math.cos(a + 0.12) * 420, Math.sin(a + 0.12) * 420);
    }
    this.tweens.add({ targets: rays, angle: 360, duration: 14000, repeat: -1 });
    // Щит лиги — нарисованный; нет картинки — круг цвета лиги с медалью
    const shieldKey = `ui_league_${L.id}`;
    const drawn = this.textures.exists(shieldKey);
    const badge = drawn ? add(this.add.image(cx, cy, shieldKey))
      : add(this.add.circle(cx, cy, 96, L.color).setStrokeStyle(10, 0xffffff, 0.9));
    const crown = drawn ? add(this.add.zone(cx, cy, 1, 1)) : add(this.add.text(cx, cy, '🏅', { fontSize: '96px' }).setOrigin(0.5));
    const badgeScale = drawn ? fitScale(this, shieldKey, 240) : 1;
    add(this.add.text(cx, cy - 190, 'Новая лига!', font(46, 900, '#ffffff')).setOrigin(0.5).setStroke('#10131a', 8));
    const title = add(this.add.text(cx, cy + 140, L.name, font(56, 900, L.text)).setOrigin(0.5).setStroke('#10131a', 8));
    const gift = [p.boxes ? `🎁 ×${p.boxes}` : '', p.coins ? `+${p.coins} 🪙` : ''].filter(Boolean).join('   ');
    if (gift) add(this.add.text(cx, cy + 210, gift, font(34, 900, '#8ef0a0')).setOrigin(0.5));
    for (const o of [crown, title]) o.setScale(0.2);
    badge.setScale(badgeScale * 0.2);
    this.tweens.add({ targets: [crown, title], scale: 1, duration: 520, ease: 'Back.easeOut' });
    this.tweens.add({ targets: badge, scale: badgeScale, duration: 520, ease: 'Back.easeOut' });
    // Салют: монетки и искры из значка
    this._coinBurst(cx, cy);
    this.time.delayedCall(450, () => this._coinBurst(cx - 120, cy + 40));
    this.time.delayedCall(800, () => this._coinBurst(cx + 120, cy + 40));
    haptic('win');
    sfx.play('pickup');
    const before = this.items.length;
    this._button('league-ok', cx, cy + 300, 'Забрать', '', () => {
      onSeen();
      haptic('tap');
      for (const o of layer) o.destroy();
      fetchShop().then((sh) => { if (sh?.owned) applyServerOwned(sh.owned); this.showRoot(); }).catch(() => this.showRoot());
    }, { w: 280, h: 76, variant: 'primary', titleSize: 30 });
    for (const o of this.items.slice(before)) { o.setDepth(55); layer.push(o); }
  }

  /**
   * Сезон кончился, пока игрока не было: одно окно с итогом — место, лига,
   * титул и награда (она уже лежит подарком и придёт с синхронизацией).
   * Иначе — новая лига этого сезона, если её ещё не праздновали.
   */
  _seasonResult() {
    fetchSeason().then((s) => {
      if (!s || this.section !== this.showRoot) return;
      let partied = [];
      try { partied = JSON.parse(localStorage.getItem('worms.leagueParty') ?? '[]'); } catch { partied = []; }
      const fresh = (s.promos ?? []).filter((p) => !partied.includes(`${p.season}:${p.league}`));
      const last = s.last;
      let seen = 0;
      try { seen = Number(localStorage.getItem('worms.seasonSeen')) || 0; } catch { /* инкогнито */ }
      // Отмечаем «видел» по «Забрать», а не при показе: окно стирает любая
      // перерисовка главного, и праздник пропадал бы насовсем
      if (!last || last.n <= seen) {
        if (!fresh.length) return;
        // Взял сразу несколько — празднуем самую высокую, остальные отмечаем
        this._leagueParty(fresh.at(-1), () => {
          try { localStorage.setItem('worms.leagueParty', JSON.stringify([...partied, ...fresh.map((p) => `${p.season}:${p.league}`)].slice(-40))); } catch { /* инкогнито */ }
        });
        return;
      }
      const W = this.W, H = this.H, cx = W / 2;
      const layer = [];
      const add = (o) => { o.setDepth(52); layer.push(o); this.items.push(o); return o; };
      const close = () => { for (const o of layer) o.destroy(); };
      add(this.add.rectangle(0, this.topY(0), W, H, 0x05070c, 0.8).setOrigin(0, 0)).setInteractive();
      const pw = Math.min(W - 48, 600), ph = 400, top = this.topY(H * 0.42) - ph / 2;
      const g = add(this.add.graphics());
      g.fillStyle(0x161c2e, 0.98).fillRoundedRect(cx - pw / 2, top, pw, ph, 22);
      g.lineStyle(3, 0xffd166, 0.85).strokeRoundedRect(cx - pw / 2, top, pw, ph, 22);
      add(this.add.text(cx, top + 26, `🏁 Сезон ${last.n} окончен`, font(34, 900, UI.accent)).setOrigin(0.5, 0));
      const lname = s.leagues.find((l) => l.id === last.league)?.name ?? last.league;
      add(this.add.text(cx, top + 84, `${last.rank}-е место · ${lname}`, font(30, 900, UI.text)).setOrigin(0.5, 0));
      if (last.title) add(this.add.text(cx, top + 132, last.title, font(24, 900, '#ffd166')).setOrigin(0.5, 0));
      const gift = [last.boxes ? `🎁 ×${last.boxes}` : '', last.coins ? `+${last.coins} 🪙` : ''].filter(Boolean).join('   ');
      add(this.add.text(cx, top + 186, gift || 'в этот раз без награды', font(30, 900, '#8ef0a0')).setOrigin(0.5, 0));
      add(this.add.text(cx, top + 236, 'новый сезон уже идёт: рейтинг сжат к 1000 — рвани наверх',
        font(17, 700, UI.textDim)).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(pw - 40));
      const before = this.items.length;
      this._button('season-ok', cx, top + ph - 56, 'Забрать', '', () => {
        try { localStorage.setItem('worms.seasonSeen', String(last.n)); } catch { /* инкогнито */ }
        haptic('win');
        sfx.play('pickup');
        close();
        // Награда уже лежит подарком на сервере — забираем сразу, не дожидаясь перезапуска
        fetchShop().then((sh) => { if (sh?.owned) applyServerOwned(sh.owned); }).catch(() => {});
        syncMe(true);
        if (last.coins) this._coinBurst(cx, top + 200);
      }, { w: 280, h: 72, variant: 'primary', titleSize: 28 });
      for (const o of this.items.slice(before)) { o.setDepth(53); layer.push(o); }
    }).catch(() => {});
  }

  /** Лист модельки по скину; нет такого — обычный смайлик. */
  _skinSheet(skin) {
    const sheet = SKIN_BY_ID[skin]?.sheet;
    return sheet && this.textures.exists(sheet) ? sheet : 'smiley';
  }

  /**
   * Топ друзей списком: место, моделька в надетом скине, ник, лига, когда
   * был в игре, рейтинг и «Вызвать». Ты — в списке со своим местом и
   * подсвечен. Длинный список крутится пальцем, вкладки стоят на месте.
   * Друзей нет (или нет входа) — пара строк о том, кто здесь появится, и
   * «Позвать друга».
   */
  _renderFriends(data) {
    const W = this.W, cx = W / 2;
    const add = (o) => { this.items.push(o); return o; };
    const short = (name, n) => (name.length > n ? `${name.slice(0, n - 1)}…` : name);
    const rows = data?.friends ?? [];
    const others = rows.filter((r) => !r.me);
    const tabs = this.topFrom === 'tab';
    const listTop = 200;

    if (!others.length) {
      this.friendsHead?.setText('');
      const lines = data
        ? ['Здесь пока только ты.',
          'Позови друга по своей ссылке — он появится здесь, а вам обоим дадут по коробке со скином.',
          'Сюда же попадает каждый, с кем ты доиграл бой по сети на рейтинг.']
        : ['Друзья видны в Telegram.', 'Открой игру в Telegram — и здесь появятся те, кого ты позвал и с кем сыграл.'];
      // В ландшафте по высоте тесно: плотнее строки и кнопки
      const p = this.portrait;
      const t = add(this.add.text(cx, listTop + (p ? 40 : 14), lines, font(this.fs(15), 700, UI.text))
        .setOrigin(0.5, 0).setAlign('center').setLineSpacing(p ? 10 : 3).setWordWrapWidth(Math.min(W - 80, 640)));
      const y = t.y + t.height + (p ? 70 : 52);
      const w = Math.min(W - 64, 460);
      this._inviteButton(cx, y, w, p ? 90 : 80);
      const end = this._renderKnown(data?.known, y + (p ? 100 : 86));
      this._scrollable(Math.max(y + 140, end + 30) + (tabs ? 40 : 0));
      return;
    }

    this.friendsHead?.setText(data.place ? `ты ${data.place}-й из ${data.total}` : `друзей: ${others.length}`);
    const roomy = this.portrait;
    const rowH = roomy ? 100 : 76;
    const lw = Math.min(W - 48, 980);
    const lx0 = cx - lw / 2, lx1 = cx + lw / 2;
    const g = add(this.add.graphics());
    rows.forEach((r, i) => {
      const y = listTop + i * rowH;
      const h = rowH - 10;
      const mine = Boolean(r.me);
      if (!this._rowArt(add, lx0, y, lw, h, mine ? 'orange' : 'wood')) {
        g.fillStyle(mine ? 0x2a2a1a : 0x161d2e, 1).fillRoundedRect(lx0, y, lw, h, 12);
        g.lineStyle(mine ? 3 : 2, mine ? 0xffd166 : 0xffffff, mine ? 1 : 0.08).strokeRoundedRect(lx0, y, lw, h, 12);
      }
      const placeColor = r.place <= 3 ? ['#ffc93c', '#c9d4e6', '#d98c4a'][r.place - 1] : UI.textDim;
      add(this.add.text(lx0 + 34, y + h / 2, `${r.place}`, font(this.fs(16), 800, placeColor)).setOrigin(0.5));
      const sheet = this._skinSheet(r.skin);
      add(this.add.sprite(lx0 + 92, y + h - 2, sheet, 0).setOrigin(0.5, 0.92).setScale((h * 0.95) / 100).setFlipX(true))
        .play(`${sheet}_idle`);
      const nx = lx0 + 140;
      add(this.add.text(nx, y + h / 2 - 2, short(r.name, roomy ? 14 : 20), font(this.fs(15), 800, mine ? UI.accent : UI.text))
        .setOrigin(0, 1));
      const sub = [leagueOf(r.rating).name, `побед ${r.wins}`, mine ? '' : seenText(r.seenAt)].filter(Boolean).join(' · ');
      add(this.add.text(nx, y + h / 2 + 4, sub, font(this.fs(11), 700, leagueOf(r.rating).text)).setOrigin(0, 0));
      const bx = lx1 - 86;
      add(this.add.text(bx - 92, y + h / 2, `${r.rating}`, font(this.fs(16), 800, UI.text)).setOrigin(1, 0.5));
      if (mine) {
        add(this.add.text(bx, y + h / 2, 'это ты', font(this.fs(13), 800, UI.accent)).setOrigin(0.5));
      } else {
        // Одна кнопка: позвать на шахматную партию (он ходит первым)
        this._button(`duel-${r.id}`, bx, y + h / 2, '⚔️ Позвать', '', () => this.challengeFriend(r),
          { w: 148, h: Math.min(56, h - 18), titleSize: 19, variant: 'primary' });
      }
    });
    // Под списком — позвать ещё кого-нибудь
    const endY = listTop + rows.length * rowH + 56;
    this._inviteButton(cx, endY, Math.min(lw, 460), 84);
    const knownEnd = this._renderKnown(data.known, endY + 70);
    // Низ раздела — над вкладками (или «назад»), чтобы последняя строка не пряталась
    this._scrollable(Math.max(endY + 42, knownEnd + 20) + (tabs ? (this.portrait ? 116 : 96) - 96 + 24 : 0));
  }

  /**
   * «Знакомые» под друзьями: друзья твоих друзей (пришли по той же ссылке,
   * сыграли с твоим другом). Вызвать их можно сразу — бот напишет сам, общий
   * чат не нужен. @returns {number} низ блока
   */
  _renderKnown(known, y0) {
    if (!known?.length) return y0;
    const W = this.W, cx = W / 2;
    const add = (o) => { this.items.push(o); return o; };
    const short = (name, n) => (name.length > n ? `${name.slice(0, n - 1)}…` : name);
    const roomy = this.portrait;
    const lw = Math.min(W - 48, 980);
    const lx0 = cx - lw / 2, lx1 = cx + lw / 2;
    add(this.add.text(cx, y0, 'Знакомые — друзья твоих друзей', font(this.fs(16), 800, UI.accent)).setOrigin(0.5, 0));
    add(this.add.text(cx, y0 + 26, 'вызови · бот напишет ему сам, общий чат не нужен', font(this.fs(12), 700, UI.textDim)).setOrigin(0.5, 0));
    const top = y0 + 58;
    const rowH = roomy ? 86 : 70;
    const g = add(this.add.graphics());
    known.forEach((r, i) => {
      const y = top + i * rowH;
      const h = rowH - 10;
      if (!this._rowArt(add, lx0, y, lw, h, 'wood')) {
        g.fillStyle(0x141a29, 1).fillRoundedRect(lx0, y, lw, h, 12);
        g.lineStyle(2, 0xffffff, 0.06).strokeRoundedRect(lx0, y, lw, h, 12);
      }
      const sheet = this._skinSheet(r.skin);
      add(this.add.sprite(lx0 + 46, y + h - 2, sheet, 0).setOrigin(0.5, 0.92).setScale((h * 0.9) / 100).setFlipX(true))
        .play(`${sheet}_idle`);
      const nx = lx0 + 92;
      add(this.add.text(nx, y + h / 2 - 2, short(r.name, roomy ? 14 : 22), font(this.fs(15), 800, UI.text)).setOrigin(0, 1));
      const sub = [r.via ? `через ${short(r.via, 12)}` : '', `${r.rating}`, seenText(r.seenAt)].filter(Boolean).join(' · ');
      add(this.add.text(nx, y + h / 2 + 4, sub, font(this.fs(11), 700, UI.textDim)).setOrigin(0, 0));
      this._button(`known-${r.id}`, lx1 - 86, y + h / 2, '⚔️ Позвать', '', () => this.duelChallenge(r),
        { w: 148, h: Math.min(48, h - 16), titleSize: 19, variant: 'primary' });
    });
    return top + known.length * rowH;
  }

  /**
   * Вызов из рейтинга: тап по игроку — окно «Вызвать на дуэль?». Бот
   * напишет ему сам; первым ходит он. Себя не вызвать, без входа — нельзя.
   */
  _askChallenge(r) {
    if (!loggedIn() || r.id === player().id) return;
    const { box } = openOverlay();
    box.append(closeButton(), el('h2', {}, `Позвать ${r.name} на дуэль?`),
      el('p', { class: 'acc-note' }, 'Дуэль на рейтинг: ходите по очереди, он первым, бот напишет тебе, когда твой ход.'),
      el('div', { class: 'acc-row' },
        el('button', { class: 'acc-btn primary', type: 'button', onclick: () => { closeOverlay(); this.duelChallenge(r); } }, '⚔️ Позвать'),
        el('button', { class: 'acc-btn', type: 'button', onclick: closeOverlay }, 'Отмена')));
  }

  /** Невидимая зона по плашке игрока в рейтинге: тап — вызов. */
  _tapToChallenge(r, x, y, w, h) {
    if (!loggedIn() || r.id === player().id) return;
    const zone = this.add.zone(x, y, w, h).setOrigin(0, 0).setInteractive({ useHandCursor: true });
    let down = null;
    zone.on('pointerdown', (p) => { down = { x: p.x, y: p.y }; });
    zone.on('pointerup', (p) => {
      // Палец ехал — это прокрутка, а не тап
      if (down && Math.hypot(p.x - down.x, p.y - down.y) < 12) this._askChallenge(r);
      down = null;
    });
    this.items.push(zone);
  }

  /**
   * Топ-10 лестницей: тройка — на пьедестале в своих скинах (первый в
   * короне и радуется), дальше ступени вниз — место, моделька, ник, лига
   * и рейтинг. В портрете пьедестал над лестницей, в ландшафте — рядом.
   */
  _renderTop(rows, kind = 'rating') {
    const W = this.W, cx = W / 2;
    const me = player();
    const top = 196;
    const bottom = this.bottomY(this.topFrom === 'tab' ? (this.portrait ? 170 : 140) : 110);
    if (!rows.length) {
      this.items.push(this.add.text(cx, top + 20, kind === 'tourney'
        ? 'пока ни одного чемпиона — турниры впереди' : 'пока пусто — сыграй первый бой по сети на рейтинг',
      font(this.fs(14), 700, UI.textDim)).setOrigin(0.5, 0));
      return;
    }
    const score = (r) => (kind === 'tourney' ? `🏆 ${r.tourney_wins}` : `${r.rating}`);
    const sheetOf = (r) => this._skinSheet(r.skin);
    const short = (name, n) => (name.length > n ? `${name.slice(0, n - 1)}…` : name);
    const add = (o) => { this.items.push(o); return o; };

    // Где пьедестал и где лестница
    const podW = this.portrait ? W : W * 0.46;
    const podCx = this.portrait ? cx : podW / 2 + 10;
    const podBottom = this.portrait ? top + Math.min(380, (bottom - top) * 0.47) : bottom - 10;
    const lx0 = this.portrait ? 24 : podW + 20;
    const lx1 = W - 24;
    const ly0 = this.portrait ? podBottom + 18 : top;

    // --- пьедестал ---
    const bw = Math.min(200, (podW - 60) / 3);
    const heights = [Math.min(170, (podBottom - top) * 0.45), 0, 0];
    heights[1] = heights[0] * 0.82; heights[2] = heights[0] * 0.68;
    const spots = [[podCx, heights[0]], [podCx - bw - 10, heights[1]], [podCx + bw + 10, heights[2]]];
    const medal = [0xffc93c, 0xc9d4e6, 0xd98c4a];
    const g = add(this.add.graphics());
    rows.slice(0, 3).forEach((r, i) => {
      const [x, h] = spots[i];
      const mine = r.id === me.id;
      const y = podBottom - h;
      if (!this._rowArt(add, x - bw / 2, y, bw, h, mine ? 'orange' : 'wood')) {
        g.fillStyle(0x1a2338, 1).fillRoundedRect(x - bw / 2, y, bw, h, 14);
        g.fillStyle(medal[i], 1).fillRoundedRect(x - bw / 2, y, bw, 10, { tl: 14, tr: 14, bl: 0, br: 0 });
        g.lineStyle(mine ? 4 : 2, mine ? 0xffd166 : 0xffffff, mine ? 1 : 0.12).strokeRoundedRect(x - bw / 2, y, bw, h, 14);
      }
      this._tapToChallenge(r, x - bw / 2, y - 100, bw, h + 100);
      add(this.add.text(x, y + 16, `${i + 1}`, font(this.fs(i ? 26 : 32), 800, `#${medal[i].toString(16).padStart(6, '0')}`)).setOrigin(0.5, 0));
      add(this.add.text(x, y + h - 52, short(r.name, 11), font(this.fs(13), 800, mine ? UI.accent : UI.text)).setOrigin(0.5, 0));
      add(this.add.text(x, y + h - 28, score(r), font(this.fs(12), 700, kind === 'tourney' ? UI.accent : leagueOf(r.rating).text)).setOrigin(0.5, 0));
      // Моделька на ступени: первый радуется, остальные стоят
      const sheet = sheetOf(r);
      const k = (bw * (i ? 0.68 : 0.8)) / 100;
      const hero = add(this.add.sprite(x, y + 4, sheet, 0).setOrigin(0.5, 0.92).setScale(k).setFlipX(i !== 2));
      hero.play(i === 0 ? `${sheet}_win` : `${sheet}_idle`);
      if (i === 0) {
        const crown = add(this.add.text(x, y - 100 * k * 0.86, '👑', { fontSize: `${Math.round(40 * k)}px` }).setOrigin(0.5, 1));
        this.tweens.add({ targets: crown, y: crown.y - 8, yoyo: true, repeat: -1, duration: 900, ease: 'Sine.easeInOut' });
      }
    });

    // --- лестница 4–10: каждая ступень чуть ниже и правее ---
    const rest = rows.slice(3, 10);
    const rowH = Math.min(86, (bottom - ly0) / Math.max(1, rest.length));
    const shift = Math.min(14, (lx1 - lx0) * 0.02);
    rest.forEach((r, i) => {
      const place = i + 4;
      const mine = r.id === me.id;
      const y = ly0 + i * rowH;
      const x0 = lx0 + i * shift;
      const w = lx1 - x0;
      const h = rowH - 8;
      if (!this._rowArt(add, x0, y, w, h, mine ? 'orange' : 'wood')) {
        g.fillStyle(mine ? 0x2a2a1a : 0x161d2e, 1).fillRoundedRect(x0, y, w, h, 12);
        g.lineStyle(mine ? 3 : 2, mine ? 0xffd166 : 0xffffff, mine ? 1 : 0.08).strokeRoundedRect(x0, y, w, h, 12);
      }
      this._tapToChallenge(r, x0, y, w, h);
      add(this.add.text(x0 + 30, y + h / 2, `${place}`, font(this.fs(16), 800, UI.textDim)).setOrigin(0.5));
      const sheet = sheetOf(r);
      add(this.add.sprite(x0 + 82, y + h - 2, sheet, 0).setOrigin(0.5, 0.92).setScale((h * 0.95) / 100).setFlipX(true))
        .play(`${sheet}_idle`);
      // Лига — щитом у очков, а не подписью мелким: так строка читается сразу
      const shieldKey = `ui_league_${leagueOf(r.rating).id}`;
      const shield = kind !== 'tourney' && this.textures.exists(shieldKey);
      add(this.add.text(x0 + 128, y + h / 2 - (shield ? 0 : 2), short(r.name, 16), font(this.fs(shield ? 16 : 14), 800, mine ? UI.accent : UI.text))
        .setOrigin(0, shield ? 0.5 : 1));
      if (!shield) add(this.add.text(x0 + 128, y + h / 2 + 2, leagueLabel(r.rating), font(this.fs(11), 700, leagueOf(r.rating).text)).setOrigin(0, 0));
      const sc = add(this.add.text(lx1 - 18, y + h / 2, score(r), font(this.fs(15), 800, kind === 'tourney' ? UI.accent : UI.text)).setOrigin(1, 0.5));
      if (shield) add(this.add.image(sc.x - sc.width - 26, y + h / 2, shieldKey).setScale(fitScale(this, shieldKey, Math.min(44, h * 0.62))));
    });

    const rank = myRank(rows);
    const foot = (rank ? `ты на ${rank} месте` : !loggedIn() ? 'открой игру в Telegram, чтобы попасть в таблицу'
      : kind === 'tourney' ? 'выиграй турнир — и ты здесь' : 'тебя пока нет в десятке — побеждай в боях и дуэлях')
      + (loggedIn() ? ' · нажми на игрока — позвать на дуэль' : '');
    const ft = add(this.add.text(cx, bottom + 8, foot, font(this.fs(12), 700, UI.textDim)).setOrigin(0.5, 0));
    if (ft.width > W - 32) ft.setScale((W - 32) / ft.width);
  }


  /** Личный кабинет. */
  openAccount() {
    openAccountDialog({
      onTop: () => { this.topFrom = 'tab'; this.showTop(); },
      onTours: () => this.openTournaments(),
      onAch: () => { this.achFrom = 'account'; this.showAchievements(); },
      // Настройки переехали с главного экрана
      settings: {
        aim: isDesktop() ? null : { label: `Прицел: ${{ sling: 'рычаг', anywhere: 'где угодно', buttons: 'классика' }[aimScheme()]}`, go: () => this.showAim() },
        lang: { label: LANG === 'en' ? 'Язык: English' : 'Язык: русский', go: () => setLang(LANG === 'en' ? 'ru' : 'en') },
        ui: inTelegram() ? null : { label: isDesktop() ? 'Управление: ПК' : 'Управление: сенсор',
          go: () => { setUiMode(isDesktop() ? 'touch' : 'desktop'); this.showRoot(); } },
      },
    });
  }

  /**
   * Турниры. Из экрана матча — в бой; по возвращении из боя меню снова
   * откроет этот турнир (registry 'returnTour'), чтобы видеть сетку.
   */
  openTournaments(tour = null) {
    openTournaments({
      tour,
      onPlay: (room, tid) => {
        this.registry.set('returnTour', tid);
        this.startOnline(room);
      },
    });
  }

  /** Режим онлайна: rated | casual. Запоминается в браузере. */
  get onlineQueue() {
    if (!this._queue) {
      try { this._queue = localStorage.getItem('worms.online.queue'); } catch { this._queue = null; }
      if (this._queue !== 'casual') this._queue = 'rated';
    }
    return this._queue;
  }

  set onlineQueue(q) {
    this._queue = q === 'casual' ? 'casual' : 'rated';
    try { localStorage.setItem('worms.online.queue', this._queue); } catch { /* инкогнито */ }
  }

  /** Подсказка под «Быстрым боем»: как подбираем и сколько человек ищут. */
  _searchHint() {
    const casual = this.onlineQueue === 'casual';
    const how = casual ? 'любой соперник, сразу' : 'соперник по рейтингу';
    const n = this.lobby?.searchingCount(this.onlineQueue);
    return n == null ? how : `${how} · сейчас ищут ${n}`;
  }

  /** Своя открытая игра: комната случайная, стол виден в лобби. */
  createGame() {
    this.showRoom(randomRoom(this.onlineQueue === 'casual'));
  }

  /**
   * Лобби живёт, пока открыто меню: подключаемся один раз и держим —
   * иначе список игроков собирался бы заново на каждом переходе.
   */
  async _ensureLobby() {
    if (this.lobby || this.lobbyStarting) return;
    this.lobbyStarting = true;
    try {
      this.lobby = new Lobby(await makeTransport());
      this.lobby.onChange = () => this._showTables(this.lobby.tables());
      this.lobby.onMatch = (room) => this.startOnline(room);
      // Игровая сцена по нему узнаёт, что лобби есть, и отмечает «в бою»
      this.registry.set('lobby', this.lobby);
      await this.lobby.start();
      // Прошлая попытка могла не подняться — её «сеть недоступна» уже неправда
      this.lobbyNote = '';
      // Стол открыли или поиск начали раньше, чем лобби поднялось
      if (this.hosting) this.lobby.host(this.hosting);
      else if (this.section === this.startSearch) this.lobby.search(true, this.searchQueue);
    } catch (e) {
      console.warn('[лобби] не поднялось', e);
      this.lobbyNote = 'сеть недоступна — играть можно по коду комнаты';
      if (this.section === this.showOnline) this.showOnline();
    } finally {
      this.lobbyStarting = false;
    }
  }

  /**
   * Открытые игры, как столы в «Дураке»: хозяин, лига, кнопка «Войти».
   * Список под кнопками в обеих ориентациях; в ландшафте влезает три-четыре
   * строки, в портрете — все.
   */
  _showTables(tables) {
    if (this.section !== this.showOnline) return;
    // Прежние строки — долой и из экрана, и из items: лобби бьётся раз в
    // полторы секунды, и список уничтоженных рос бы без конца
    const old = new Set(this.playerRows ?? []);
    for (const o of old) o.destroy();
    if (old.size) this.items = this.items.filter((o) => !old.has(o));
    this.playerRows = [];
    const rows = this.playerRows;

    const cx = this.W / 2;
    const x = cx - 210;
    const top = 446;
    const online = (this.lobby?.list().length ?? 0) + 1;
    const casual = this.onlineQueue === 'casual';
    tables = this.lobby ? this.lobby.tables(this.onlineQueue) : tables;
    // Счётчик ищущих живёт в подсказке «Быстрого боя» и обновляется с лобби
    const hint = this.buttonTexts?.quickmatch?.sub;
    if (hint?.active) hint.setText(this._searchHint());
    const head = this.add.text(x, top,
      `Открытые игры${casual ? ' без рейтинга' : ' на рейтинг'} · в сети ${online}`,
      font(this.fs(13), 800, UI.accent)).setOrigin(0, 0);
    rows.push(head);

    if (!tables.length) {
      rows.push(this.add.text(x, top + 28, this.lobbyNote || 'пока никто не создал игру — создай свою',
        font(this.fs(12), 700, UI.textDim)).setOrigin(0, 0));
    }

    const step = 40;
    const maxRows = Math.max(1, Math.floor((this.bottomY(70) - (top + 28)) / step));
    tables.slice(0, maxRows).forEach((t, i) => {
      const y = top + 28 + i * step;
      rows.push(this.add.text(x, y, t.name, font(this.fs(14), 800, UI.text)).setOrigin(0, 0));
      rows.push(this.add.text(x, y + 17, leagueLabel(t.rating),
        font(this.fs(11), 700, leagueOf(t.rating).text)).setOrigin(0, 0));
      this._button(`join-${t.id}`, cx + 160, y + 15, 'Войти', '',
        () => this.joinTable(t.id), { w: 100, h: 34, into: rows });
    });
    // Строки живут отдельно от items: список обновляется чаще, чем раздел
    for (const o of rows) this.items.push(o);
  }

  /** Войти в чужую открытую игру: лобби само отправит в комнату. */
  joinTable(peerId) {
    return this.lobby?.join(peerId) ?? null;
  }

  /** Поиск боя: ждём, пока лобби сведёт нас с кем-нибудь. */
  startSearch() {
    // Перерисовка того же экрана (повернули телефон, Telegram сменил
    // размер окна) — поиск продолжается: отсчёт до бота и расширение
    // круга по рейтингу не начинаются заново
    const resume = this.section === this.startSearch && this.lobby?.state === 'searching';
    this.section = this.startSearch;
    this._clear();
    const me = player();
    const queue = this.onlineQueue;
    const casual = queue === 'casual';
    this._title('Ищем соперника…', casual ? 'бой без рейтинга' : leagueLabel(me.rating));
    const cx = this.W / 2;

    // Подбор на рейтинг начинает с равных и постепенно расширяет круг.
    // Без этой строки экран выглядит зависшим: непонятно, ищет он ещё
    // впритык или уже согласен на любого.
    // Сколько человек ищут прямо сейчас — вместе с тобой. Главная строка
    // экрана: по ней видно, есть ли вообще с кем играть.
    this.searchCount = this.add.text(cx, 168, 'подключаемся к лобби…', font(24, 800, UI.text)).setOrigin(0.5, 0);
    this.items.push(this.searchCount);
    this.searchStatus = this.add.text(cx, 214, 'Ищем соперника…',
      font(this.fs(16), 800, UI.accent)).setOrigin(0.5, 0);
    this.items.push(this.searchStatus);
    this.items.push(this.add.text(cx, 244, casual
      ? 'Подойдёт любой, кто тоже ищет бой без рейтинга.'
      : 'Круг поиска расширяется каждые пять секунд ожидания.',
      font(this.fs(13), 700, UI.textDim)).setOrigin(0.5, 0));
    // Пока людей мало, ждать можно долго. Через FALLBACK_AFTER секунд — бой
    // с ботом, честно подписанный и без рейтинга; можно и не ждать
    if (!resume) this.searchStarted = performance.now();
    this.fallbackText = this.add.text(cx, 284, '', font(this.fs(14), 700, UI.textDim)).setOrigin(0.5, 0);
    this.items.push(this.fallbackText);

    this._button('cancel', cx, 360, 'Отменить поиск', '', () => {
      this.lobby?.search(false);
      this._stopSearchTicker();
      this.showOnline();
    }, { w: 300, h: 56 });
    this._button('bot-now', cx, 432, 'Сразу с ботом', 'без рейтинга', () => this._fallbackToBot(),
      { w: 300, h: 60 });

    this._ensureLobby();
    this.searchQueue = queue;
    if (!resume) this.lobby?.search(true, queue);
    this._startSearchTicker();
  }

  /** Строка статуса живёт своим таймером: лобби бьётся реже, чем хочется глазу. */
  _startSearchTicker() {
    this._stopSearchTicker();
    const tick = () => {
      if (this.section !== this.startSearch || !this.searchStatus?.active) {
        this._stopSearchTicker();
        return;
      }
      // Лобби могло подняться уже после нажатия «искать»
      if (this.lobby && this.lobby.state !== 'searching' && !this.lobby.matched) {
        this.lobby.search(true, this.searchQueue);
      }
      const text = this.lobby?.statusText();
      if (text) this.searchStatus.setText(text);
      const left = Math.ceil(FALLBACK_AFTER - (performance.now() - this.searchStarted) / 1000);
      if (left <= 0 && !this.lobby?.matched) { this._fallbackToBot(); return; }
      this.fallbackText?.setText(`никого не найдём за ${left} с — сыграешь с ботом`);
      const n = this.lobby?.searchingCount(this.searchQueue);
      if (n != null) this.searchCount?.setText(`Сейчас ищут: ${n}${n === 1 ? ' — только ты' : ''}`);
    };
    this.searchTicker = this.time.addEvent({ delay: 400, loop: true, callback: tick });
    tick();
    this.events.once('shutdown', () => this._stopSearchTicker());
  }

  /** Соперник не нашёлся (или ждать не хочется): бой с ботом на башне. */
  _fallbackToBot() {
    if (this.lobby?.matched) return;
    this.lobby?.search(false);
    this._stopSearchTicker();
    this.start(fallbackMatch());
  }

  _stopSearchTicker() {
    this.searchTicker?.remove();
    this.searchTicker = null;
  }

  askCode() {
    askText({
      title: 'Войти по коду', label: 'Код комнаты', placeholder: 'например, K7QX2M',
      maxLength: 10, upper: true, okText: 'Войти',
      note: 'Код показывает тот, кто создал игру. Ссылка-приглашение работает и без него.',
      validate: (v) => (/^[A-Z0-9]{4,10}$/.test(v) ? null : 'код — от 4 до 10 букв и цифр'),
    }).then((code) => { if (code) this.startOnline(code); });
  }

  /**
   * Игра создана: стол виден в лобби, код и ссылка — для друга. Хозяин
   * ждёт здесь; как только кто-то войдёт (из лобби или по ссылке), лобби
   * отправит обоих в комнату.
   */
  showRoom(room) {
    this.section = () => this.showRoom(room);
    this._clear();
    this._title('Игра создана', isTowerRoom(room)
      ? 'башня · без рейтинга'
      : isCasualRoom(room)
        ? 'без рейтинга · стол виден всем в лобби'
        : 'на рейтинг · стол виден всем в лобби');
    const cx = this.W / 2;

    this.hosting = room;
    this._ensureLobby();
    this.lobby?.host(room);

    const code = this.add.text(cx, 176, room, font(72, 800, UI.accent)).setOrigin(0.5, 0);
    this.items.push(code);
    // Вызов другу через бота — что с ним (challengeFriend)
    this.roomNoteText = this.add.text(cx, 142, this.roomNote?.room === room ? this.roomNote.text : '',
      font(this.fs(14), 800, '#8ef0a0')).setOrigin(0.5, 0);
    this.items.push(this.roomNoteText);
    this.items.push(this.add.text(cx, 268, 'код для друга', font(this.fs(12), 700, UI.textDim)).setOrigin(0.5, 0));

    const link = this.inviteLink(room);
    // В Telegram зовём родным выбором чата: в башню — карточкой «вызов на
    // бой» с кнопкой (Telegram 8.0+), иначе ссылкой; снаружи — буфером обмена
    this._button('copy', cx, 330, isTowerRoom(room) ? 'Вызвать друга' : 'Позвать друга', '',
      async () => {
        trackStep('invite');
        if (isTowerRoom(room) && inTelegram()) {
          const id = await prepareChallenge(room, link);
          if (shareMessage(id)) return;
        }
        if (shareRoom(room, link)) return;
        copyText(link);
        // Подтверждение одно на все нажатия: иначе оно множится стопкой
        if (this.copiedLabel) return;
        this.copiedLabel = this.add.text(cx, 372, 'ссылка скопирована', font(this.fs(13), 700, '#8ef0a0'))
          .setOrigin(0.5, 0);
        this.items.push(this.copiedLabel);
      }, { w: 340, h: 58, variant: 'primary' });
    this.items.push(this.add.text(cx, 404, 'ждём соперника…', font(this.fs(15), 800, UI.accent)).setOrigin(0.5, 0));
    // Запасной путь, если лобби не поднялось: ждать внутри комнаты
    this._button('enter', cx, 462, 'Войти в комнату самому', 'ждать соперника внутри',
      () => this.startOnline(room), { w: 340, h: 56 });

    const leave = () => { this.hosting = null; this.lobby?.unhost(); this.showOnline(); };
    this._button('cancel', this.W - 108, this.bottomY(46), 'Отменить', '', leave, { w: 180, h: 50 });
    this._back(leave);
  }

  inviteLink(room) {
    return tgInviteLink(room);
  }

  /**
   * Вызов с главного экрана: комната башни и сразу выбор чата для карточки.
   * friend — «Вызвать» из топа друзей: сначала бот пишет этому другу с
   * кнопкой прямо в комнату; не вышло (лимит, друг отписался от бота, нет
   * сети) — тот же выбор чата с карточкой, что и без друга.
   */
  challengeFriend(friend = null) {
    // С аккаунтом вызов — дуэль по переписке: позвал и ушёл, первым ходит
    // друг, бот напишет, когда твой ход. Без аккаунта (сайт без входа) —
    // живая комната, как раньше
    if (loggedIn()) { this.duelChallenge(friend); return; }
    this._liveChallenge(friend);
  }

  /**
   * Вызов по переписке. friend — сразу ему (бот пишет «твой ход»), иначе —
   * карточкой в любой чат: кто первым примет, тот и ходит первым. Сам
   * вызвавший никого не ждёт — попадает в список дуэлей.
   */
  /**
   * «⚔️ ДУЭЛЬ»: соперник по силе одним тапом — сервер подберёт живого или
   * из топа. Ходишь первым — сразу в бой.
   */
  async randomDuel() {
    if (!loggedIn()) { this._inviteFriend(); return; }
    this.duelsAt = 0;
    this.duelsFrom = this.duelsFrom ?? 'tab';
    this.showDuels();
    this._duelNote('подбираю соперника по силе…');
    try {
      const d = await createDuel({ random: true });
      trackStep('invite');
      haptic('win');
      this.openDuel(d.id);
    } catch (e) {
      this.showDuels();
      this._duelNote(e.message || 'не вышло — попробуй ещё раз', 5000);
    }
  }

  async duelChallenge(friend = null) {
    this.duelsAt = 0;
    this.showDuels();
    this._duelNote(friend ? `вызываю: ${friend.name}…` : 'готовлю вызов…');
    try {
      const d = await createDuel(friend ? { opponent: friend.id, theyFirst: true } : { link: true, theyFirst: true });
      trackStep('invite');
      if (friend && d.existing) {
        this.showDuels();
        this._duelNote(`С ${friend.name} дуэль уже идёт — она в списке`, 5000);
        return;
      }
      if (friend) {
        haptic('win');
        this.showDuels();
        this._duelNote(`Вызов ушёл: ${friend.name} ходит первым · бот напишет, когда твой ход`, 6000);
        return;
      }
      const shared = await shareChessInvite(d.code);
      this.showDuels();
      this._duelNote(shared ? 'Вызов отправлен · ждать не надо: бот напишет, когда твой ход' : 'ссылка на вызов скопирована', 6000);
    } catch (e) {
      this._duelNote(e.message);
    }
  }

  /** Живая комната с другом: ждать вдвоём (без аккаунта — только так). */
  _liveChallenge(friend = null) {
    const room = randomRoom(true, true);
    this.roomNote = null;
    this.showRoom(room);
    const share = () => { if (inTelegram()) this.buttonHandlers?.copy?.(); };
    if (!friend || !loggedIn()) {
      this.time.delayedCall(250, share);
      return;
    }
    this._setRoomNote(room, `отправляю вызов: ${friend.name}…`);
    inviteFriend(friend.id, room).then((sent) => {
      if (this.hosting !== room) return;
      if (sent) {
        trackStep('invite');
        haptic('win');
        this._setRoomNote(room, `Вызов ушёл в Telegram: ${friend.name}. Ждём здесь`);
      } else {
        this._setRoomNote(room, null);
        share();
      }
    });
  }

  /** Строка над кодом комнаты: что с вызовом другу. Живёт и после поворота экрана. */
  _setRoomNote(room, text) {
    this.roomNote = text ? { room, text } : null;
    if (this.roomNoteText?.active) this.roomNoteText.setText(text ?? '');
  }

  // ----------------------------------------------------- дуэли по переписке

  /** Вход в Telegram идёт сам и не сразу: ждём его, прежде чем звать сервер. */
  _whenLoggedIn(timeout = 10000) {
    if (loggedIn()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const off = onAccountChange(() => { if (loggedIn()) { off(); resolve(true); } });
      this.time.delayedCall(timeout, () => { off(); resolve(loggedIn()); });
    });
  }

  /** Сколько дуэлей ждут моего хода — для значка на главном. Не чаще раза в 15 секунд. */
  _refreshDuelBadge() {
    if (Date.now() - (this.duelsAt ?? 0) < 15_000) return;
    this.duelsAt = Date.now();
    // Сначала дослать ход, который не дошёл (оборвалась сеть, закрыли игру):
    // раньше он уходил, только когда открывали саму дуэль
    flushPendingTurns().then(() => fetchDuels()).then((r) => {
      if (!r || !this._noteDuels(r)) return;
      if (this.section === this.showRoot || this.section === this.showSocial) this.section.call(this);
    });
  }

  /** Запомнить сводку дуэлей для главного экрана. @returns {boolean} изменилась ли */
  _noteDuels(r) {
    const next = r.items.find((d) => d.myTurn) ?? null;
    const live = r.items.filter((d) => d.status === 'active').length;
    const key = `${r.myTurn}:${next?.id ?? 0}:${live}`;
    const changed = key !== this.duelsKey;
    this.duelsKey = key;
    this.duelsTurn = r.myTurn;
    this.duelsLive = live;
    this.duelsNext = next ? { id: next.id, name: next.opponent?.name ?? 'соперника' } : null;
    return changed;
  }

  /**
   * «Мои дуэли»: с кем, чей ход, сколько осталось, «Ходить» или «Смотреть».
   * Внизу — новая дуэль: с другом (из топа друзей) или ссылкой в любой чат.
   */
  showDuels() {
    this.section = this.showDuels;
    this._clear();
    this._title('Дуэли', 'ходите по очереди, когда удобно · на ход 24 часа · на рейтинг');
    const cx = this.W / 2;
    const note = this.add.text(cx, 150, 'загружаю…', font(this.fs(14), 700, UI.textDim)).setOrigin(0.5, 0);
    this.items.push(note);
    // «Назад» — туда, откуда пришли: с главного (кнопка «Позвать друга»,
    // строка «Твой ход») — на главный, из «С друзьями» — туда
    const from = this.duelsFrom;
    if (from === 'tab') this._tabs('duels');
    else this._back(() => (from === 'social' && onboardStage() !== 'tutorial' ? this.showSocial() : this.showRoot()));
    if (!loggedIn()) {
      note.setText('Дуэли живут на сервере — открой игру в Telegram.');
      return;
    }
    const still = () => this.section === this.showDuels;
    // Ход, который не дошёл до сервера, — сначала дослать: иначе список соврёт
    flushPendingTurns().then(() => fetchDuels()).then((r) => {
      if (!still()) return;
      if (!r) { note.setText('сервер недоступен — попробуй позже'); return; }
      this._noteDuels(r);
      this.duelsAt = Date.now();
      note.destroy();
      this._renderDuels(r);
    });
  }

  _renderDuels({ items, max }) {
    const W = this.W, cx = W / 2;
    const add = (o) => { this.items.push(o); return o; };
    const short = (name, n) => (name.length > n ? `${name.slice(0, n - 1)}…` : name);
    const roomy = this.portrait;
    const listTop = 150;
    const rowH = roomy ? 112 : 84;
    const lw = Math.min(W - 48, 980);
    const lx0 = cx - lw / 2, lx1 = cx + lw / 2;
    const live = items.filter((d) => d.status === 'open' || d.status === 'active');
    if (!items.length) {
      add(this.add.text(cx, listTop + 10, ['Дуэлей пока нет.',
        'Позови друга: он ходит первым, ты — когда бот напишет «твой ход».',
        'Ждать никого не надо. На ход — сутки.'], font(this.fs(15), 700, UI.text))
        .setOrigin(0.5, 0).setAlign('center').setLineSpacing(8).setWordWrapWidth(Math.min(W - 60, 680)));
    }
    const g = add(this.add.graphics());
    items.forEach((d, i) => {
      const y = listTop + i * rowH;
      const h = rowH - 10;
      const going = d.status === 'open' || d.status === 'active';
      if (!this._rowArt(add, lx0, y, lw, h, d.myTurn ? 'green' : 'wood')) {
        g.fillStyle(d.myTurn ? 0x1f2a1a : 0x161d2e, 1).fillRoundedRect(lx0, y, lw, h, 12);
        g.lineStyle(d.myTurn ? 3 : 2, d.myTurn ? 0x8ef0a0 : 0xffffff, d.myTurn ? 0.9 : 0.08).strokeRoundedRect(lx0, y, lw, h, 12);
      }
      const sheet = this._skinSheet(d.opponent?.skin);
      add(this.add.sprite(lx0 + 52, y + h - 2, sheet, 0).setOrigin(0.5, 0.92).setScale((h * 0.9) / 100).setFlipX(true))
        .play(`${sheet}_idle`);
      const nx = lx0 + 104;
      add(this.add.text(nx, y + h / 2 - 2, d.opponent ? short(d.opponent.name, roomy ? 13 : 20) : 'по ссылке',
        font(this.fs(15), 800, UI.text)).setOrigin(0, 1));
      let line, color = UI.textDim;
      if (d.invite) line = 'вызов отправлен · первым ходит тот, кто примет';
      else if (d.status === 'open' && !d.myTurn) line = 'ждём, кто примет ссылку';
      else if (d.myTurn) { line = `твой ход ${d.turn} · осталось ${leftText(d.deadline)}`; color = '#8ef0a0'; }
      else if (d.status === 'active') line = `ход соперника · у него ${leftText(d.deadline)}`;
      else if (d.status === 'cancelled') line = 'отменена';
      else {
        const won = d.winner === d.me;
        line = d.winner === null ? 'ничья'
          : won ? ({ resign: 'победа · соперник сдался', timeout: 'победа · соперник пропустил ходы' }[d.reason] ?? 'победа')
            : ({ resign: 'поражение · ты сдался', timeout: 'поражение · пропущено 3 хода' }[d.reason] ?? 'поражение');
        if (won) color = '#ffd166';
      }
      add(this.add.text(nx, y + h / 2 + 4, line, font(this.fs(12), 700, color)).setOrigin(0, 0));
      const bx = lx1 - 90;
      const label = d.invite ? 'Позвать' : d.myTurn ? 'Ходить' : going ? 'Ждём' : 'Итог';
      const by = roomy && going ? y + h / 2 - 20 : y + h / 2;
      const tap = d.invite
        ? () => shareChessInvite(d.code).then((ok) => { if (!ok) this._duelNote('ссылка на вызов скопирована'); })
        : () => this.openDuel(d.id);
      this._button(`duel-open-${d.id}`, bx, by, label, '', tap,
        { w: 156, h: roomy && going ? 44 : 52, titleSize: 21, variant: d.myTurn ? 'primary' : 'normal' });
      if (going) {
        // Сдаться — двумя нажатиями: первое спрашивает «точно?»
        const rx = roomy ? bx : bx - 172, ry = roomy ? y + h / 2 + 26 : y + h / 2;
        const key = `duel-resign-${d.id}`;
        this._button(key, rx, ry, d.opponent ? 'сдаться' : 'отменить', '', () => {
          const t = this.buttonTexts[key]?.title;
          if (this.resignAsk !== d.id) { this.resignAsk = d.id; t?.setText('точно?'); return; }
          this.resignAsk = null;
          resignDuel(d.id).then(() => this.showDuels()).catch(() => this.showDuels());
        }, { w: roomy ? 156 : 140, h: roomy ? 36 : 44, titleSize: 16 });
      }
    });
    // Новая дуэль — если ещё можно
    const endY = listTop + Math.max(items.length, items.length ? 0 : 1.4) * rowH + 54;
    const can = live.length < (max ?? 5);
    // Новая партия — одна главная кнопка: карточка в любой чат
    const bw = Math.min(300, (Math.min(lw, 640) - 16) / 2);
    // Сверху — соперник по силе одним тапом, под ним — с другом
    this._button('duel-random', cx, endY, 'Соперник по силе', 'на рейтинг',
      () => this.randomDuel(), { w: bw * 2 + 16, h: 84, enabled: can, variant: 'orange', titleSize: 28, icon: 'ui_ic_duel' });
    const row2 = endY + 94;
    this._button('duel-new-link', cx - bw / 2 - 8, row2, 'Позвать друга', '',
      () => this.duelChallenge(), { w: bw, h: 72, enabled: can, variant: 'blue', icon: 'ui_ic_friend' });
    this._button('duel-new-friend', cx + bw / 2 + 8, row2, 'Из друзей', '',
      () => { this.topFrom = 'tab'; this.showTop('rating', 'friends'); }, { w: bw, h: 72, enabled: can, icon: 'ui_tab_rating' });
    if (!can) {
      add(this.add.text(cx, row2 + 46, `идёт ${live.length} из ${max} — доиграй одну, чтобы начать новую`,
        font(this.fs(12), 700, UI.textDim)).setOrigin(0.5, 0));
    }
    this._scrollable(endY + 80);
  }

  /** Строка-подсказка под заголовком раздела (ошибка, «создаю…»). */
  _duelNote(text, ms = 3500) {
    this.duelNoteText?.destroy();
    this.duelNoteText = this.add.text(this.W / 2, this.topY(18), text, font(this.fs(14), 800, '#ffd166'))
      .setOrigin(0.5, 0).setDepth(60).setPadding(10, 4, 10, 4).setBackgroundColor('#10131a');
    this.items.push(this.duelNoteText);
    this.time.delayedCall(ms, () => this.duelNoteText?.destroy());
  }

  /** Открыть дуэль: вся история с сервера, сцена соберёт партию сама. */
  async openDuel(id) {
    this._duelNote('открываю дуэль…');
    if (!(await this._whenLoggedIn())) { this._openFailed('дуэли — после входа через Telegram'); return; }
    await flushPendingTurns();
    try {
      const d = await fetchDuel(id);
      this.registry.set('duel', d);
      this.start(duelMatch(d));
    } catch (e) {
      this._openFailed(`не открылась: ${e.message}`);
    }
  }

  /** Экран-заставка «открываю партию» — пока принимаем вызов и грузим историю. */
  _showOpening() {
    this.section = this._showOpening;
    this._clear();
    this._title('⚔️ Дуэль', 'сейчас откроется дуэль');
    this.items.push(this.add.text(this.W / 2, this.H / 2, 'открываю…', font(this.fs(20), 800, UI.textDim)).setOrigin(0.5));
  }

  /** Партию открыть не вышло: с заставки — на главный, с подсказкой. */
  _openFailed(text) {
    if (this.section === this._showOpening) this.showRoot();
    this._duelNote(text, 5000);
  }

  /** Открыли игру по ссылке на дуэль: принять и сразу в неё. */
  async joinDuelByCode(code) {
    this._duelNote('принимаю дуэль…');
    if (!(await this._whenLoggedIn())) { this._openFailed('дуэли — после входа через Telegram'); return; }
    try {
      const d = await joinDuel(code);
      // Свою же карточку открыл — ходить не тебе: первым пойдёт принявший
      if (d.invite) {
        this.showDuels();
        this._duelNote('Это твой вызов · первым ходит тот, кто примет', 5000);
        return;
      }
      this.openDuel(d.id);
    } catch (e) {
      this._openFailed(e.message);
    }
  }

  // ---------------------------------------------------------------- старт

  /**
   * Онлайн отличается тем, что комната живёт в адресе: так работает ссылка
   * -приглашение и так же партия переживает перезагрузку страницы.
   */
  startOnline(room) {
    this.hosting = null;
    this.lobby?.busy();
    const url = new URL(location.href);
    url.searchParams.set('room', room);
    history.replaceState(null, '', url);
    this.start(onlineMatch(room));
  }

  start(match) {
    this.registry.set('match', match);
    this.registry.set('seed', match.seed ?? null);
    this.registry.set('forceBiome', match.biome ?? null);
    this.scene.start('Game');
  }
}
