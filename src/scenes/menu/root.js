/**
 * Главный экран меню («Играть»). Два вида — настройка «Расширенный
 * интерфейс» в профиле (src/platform/menu.js, worms.menu.v1):
 *
 *   простой (по умолчанию, _rootSimple) — шапка (боец, имя, «рейтинг ·
 *     лига», монеты), крупный боец, над вкладками три большие кнопки
 *     «ДУЭЛЬ · С БОТОМ · С ДРУЗЬЯМИ» — каждая ведёт на экран выбора
 *     (соперник, сила бота, комната), сама бой не запускает; на «ДУЭЛИ» —
 *     красное число дуэлей, где твой ход; оборвалась партия —
 *     плашка «Вернуться в бой». Под шапкой — карточка «Кампании» (в
 *     ландшафте — в шапке справа от имени), строка плиток «Задания ·
 *     Задачи дня · Башня дня», плашка «Путь новичка» (пока не пройден) и
 *     ссылка «Все режимы ›» (= «Ещё режимы»). Уровня, звука и музыки,
 *     сезона, ленты и «На экран Домой» тут нет (звук и музыка — в профиле);
 *   расширенный — шапка игрока (боец, имя, лига, уровень, монеты, звук и
 *     музыка), под ней столбец крупных цветных карточек — тап сразу ведёт
 *     в режим: «Твой ход» (если есть), «Кампания» (широкой карточкой,
 *     menu/story.js), «Дуэль», «Бой с ботом», «Лобби 3–4»,
 *     «Подъём», плитки «Задания» · «Башня дня», «Задачи дня» · «Турниры» и
 *     «Ещё режимы» во всю ширину.
 *     Над карточками — плашки, когда они есть: сезон, «Путь новичка»,
 *     «Вернуться в бой», «На экран Домой». Внизу — лента событий.
 *
 * У новичка до первого выстрела в обоих видах — одна большая «ИГРАТЬ»
 * (обучение) и боец.
 *
 * Экспорт: RootPart — методы для MenuScene.prototype (через src/core/mixin.js).
 * Зовут: MenuScene.create, ESC, вкладка «Играть», «назад» из разделов, тесты
 * (scene.getScene('Menu').showRoot()).
 *
 * Подводные камни:
 *   - showRoot перерисовывается сам по себе: поворот (_relayout), вход и
 *     выход (onAccountChange), иконка «на экран Домой», новая сводка дуэлей
 *     (_refreshDuelBadge). Поэтому окна поверх главного (бонус серии, итог
 *     сезона) переживают перерисовку только потому, что умеют открыться
 *     снова; разовые действия сюда не класть.
 *   - Ключи кнопок — контракт с тестами. Простой: play (только у новичка —
 *     «ИГРАТЬ» с обучением), mode-duel, mode-bot, mode-lobby, rating, hero (крупный боец), resume,
 *     simple-story, simple-tasks, simple-puzzles, simple-daily, path, all-modes.
 *     Расширенный: story-card, duel (карточка «Дуэль»), play
 *     («Бой с ботом», у новичка — «ИГРАТЬ»), company, ascent-card, tasks,
 *     daily-card, puzzles-card, tournaments, modes («Ещё режимы»), home, resume,
 *     duel-turn, hero (боец в шапке), box, path, level, coins-shop, sound,
 *     music, season и вкладки (battle, skins, top, account).
 *   - Столбец длиннее экрана (маленький телефон, много плашек) —
 *     прокручивается (_scrollable); шапка и вкладки при этом уезжают /
 *     стоят как в любом разделе. В ландшафте карточки — сеткой в 4 колонки.
 *   - Наборы тестов жмут карточки, поэтому browser.mjs (advancedMenu)
 *     включает им расширенный вид; простой проверяет tests/single.mjs.
 *   - Пять тапов по имени — оверлей диагностики экрана (index.html, __diag).
 */
import { UI, font, hasArt, ensureArt, ensureButton } from '../../ui/theme.js';
import { towerMatch, rookieMatch, tutorialMatch } from '../../core/match.js';
import { onboardStage, tutorialLesson, tutorialSkipped } from '../../platform/onboard.js';
import { pathState, claimPath } from '../../platform/path.js';
import { pendingSession, forgetSession } from '../../net/session.js';
import { loggedIn } from '../../net/server.js';
import { player } from '../../platform/player.js';
import { canOfferHomeScreen, addToHomeScreen, haptic } from '../../platform/telegram.js';
import { leagueOf, leagueProgress } from '../../platform/league.js';
import { BOT_LEVELS } from '../../ai/Bot.js';
import { sfx } from '../../audio/Sfx.js';
import { music } from '../../audio/Music.js';
import { skinState, equippedSkin } from '../../platform/skins.js';
import { streakReady, dayKey, TASK_BY_ID } from '../../core/daily.js';
import { dailyState, rewardWaiting } from '../../platform/daily.js';
import { ASCENT } from '../../campaign/ascent.js';
import { PUZZLES } from '../../campaign/puzzleSet.js';
import { puzzleDay } from '../../platform/puzzles.js';
import { ascentDone } from '../../platform/ascent.js';
import { fitScale } from '../../core/assets.js';
import { holidayHat, placeHat } from '../../ui/holiday.js';
import { menuPrefs } from '../../platform/menu.js';

/** Поля главного экрана от краёв. */
const PAD = 20;

/** Подпись плитки «Задачи дня»: сколько решено сегодня (или зов). */
function puzzleTileHint() {
  const solved = puzzleDay(dayKey()).filter((e) => e.s).length;
  return solved ? `решено ${solved} из 3` : 'три в день';
}

/** Точка на плитке: задачи есть, а сегодня ещё ни одной попытки. */
function puzzlesWaiting() {
  return PUZZLES.length > 0 && puzzleDay(dayKey()).every((e) => e.t === 0);
}

export class RootPart {
  /**
   * Каким ботом запускает «Бой с ботом» (кнопка play): последний выбор на
   * экране «Бой с ботом» (Режимы). Пока игрок не выбрал сам — «Новичок» для
   * того, кто ещё не побеждал, иначе «Боец». level: null — вдвоём на одном телефоне.
   */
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
   * Главный экран. Сверху шапка, ниже — плашки (если есть) и карточки
   * режимов столбцом; внизу вкладки. У новичка — шапка, боец и одна
   * «ИГРАТЬ» над вкладками. Порядок частей — порядок рисования.
   */
  showRoot() {
    this.duelsFrom = null;
    this.section = this.showRoot;
    this.fromShop = false;
    this._clear();
    const tabH = this._tabs('battle');
    const tutorial = onboardStage() === 'tutorial';
    // По умолчанию — простая главная; карточки — «Расширенный интерфейс» (профиль)
    if (!menuPrefs().advanced) {
      this._rootSimple(tabH, tutorial);
      this._rootLater(tutorial);
      return;
    }
    let y = this._rootHeader(tutorial);
    if (tutorial) {
      // Иконка на экран Домой нужна и новичку — плашкой под шапкой
      y = this._homePlate(y + 14) - 14;
      y = this._storyHome('story-card', y, Math.min(this.W - PAD * 2 - 16, this.portrait ? 660 : 720));
      const { playY, playH } = this._rootTutorial(tabH);
      const areaBottom = this._rootStrips(playY - playH / 2 - 22, true);
      this._rootHero(y, areaBottom);
    } else {
      y = this._rootPlates(y + 14);
      y = this._rootCards(y);
      // Лента событий — под карточками: кто кого победил, кто поднялся в лигу
      if (loggedIn()) {
        this._feedTicker(this.W / 2, y + 6, Math.min(this.W - 48, 560));
        y += 76;
      }
      this._scrollable(y);
    }
    this._rootLater(tutorial);
  }

  /**
   * Карточка «Кампании» на главной: в портрете — под шапкой (top — её низ),
   * в ландшафте — в шапке справа от имени (по высоте там места нет).
   * @returns {number} верх свободного места под карточкой
   */
  _storyHome(key, top, w) {
    if (this.portrait) {
      const h = 104, y = top + 10;
      this._storyBanner(key, this.W / 2, y + h / 2, w, h);
      return y + h + 12;
    }
    const coins = this.buttons['coins-shop'];
    const left = PAD + 100 + 16 + 440 + 24;   // за пределом имени (_rootHeader)
    const right = coins.x - coins.w / 2 - 20;
    const bw = Math.min(640, right - left);
    this._storyBanner(key, right - bw / 2, this.topY(0) + 62, bw, 100);
    return top + 10;
  }

  /**
   * Простая главная (по умолчанию): шапка (боец, имя, «рейтинг · лига»,
   * монеты), крупный боец, над вкладками — три большие кнопки «ДУЭЛЬ ·
   * С БОТОМ · С ДРУЗЬЯМИ» (ключи mode-duel, mode-bot, mode-lobby; каждая
   * ведёт на свой экран выбора, _simplePlay) с красным числом дуэлей, где
   * твой ход. Оборвалась партия — плашка «Вернуться в бой» над кнопками. Новичок до первого выстрела — как в
   * расширенной: одна «ИГРАТЬ» с обучением.
   */
  _rootSimple(tabH, tutorial) {
    const W = this.W, cx = W / 2;
    const portrait = this.portrait;
    const top = this._rootHeader(tutorial, true);
    if (tutorial) {
      const { playY, playH } = this._rootTutorial(tabH);
      // «Кампания» видна и новичку: это тоже вход в игру, а не «лишнее окно»
      const heroTop = this._storyHome('simple-story', top, Math.min(W - PAD * 2 - 16, portrait ? 660 : 720));
      this._rootHero(heroTop, this._rootStrips(playY - playH / 2 - 22, true));
      return;
    }
    const dn = this.duelsTurn ?? 0;
    const w = Math.min(W - PAD * 2 - 16, portrait ? 660 : 720);
    // Три кнопки — три способа играть; каждая ведёт на свой экран выбора,
    // сам бой отсюда не запускается. Портрет — столбцом, ландшафт — в ряд.
    const rows = [
      ['mode-duel', 'orange', 'ui_ic_duel', 'ДУЭЛЬ', this._simpleHint('duel', !portrait), () => this._simplePlay('duel')],
      ['mode-bot', 'blue', 'ui_ic_quick', 'С БОТОМ', this._simpleHint('bot', !portrait), () => this._simplePlay('bot')],
      ['mode-lobby', 'green', 'ui_ic_friend', 'С ДРУЗЬЯМИ', this._simpleHint('lobby', !portrait), () => this._simplePlay('lobby')],
    ];
    const gap = 14;
    const bh = portrait ? 116 : 104;
    const bw = portrait ? w : Math.floor((w - gap * 2) / 3);
    const lastY = this.bottomY(0) - tabH - (portrait ? 26 : 14) - bh / 2;
    let topEdge = lastY - bh / 2;
    rows.forEach(([key, variant, icon, label, hint, onTap], i) => {
      const x = portrait ? cx : cx - w / 2 + bw / 2 + i * (bw + gap);
      const y = portrait ? lastY - (rows.length - 1 - i) * (bh + gap) : lastY;
      this._button(key, x, y, label, hint, onTap,
        { w: bw, h: bh, variant, big: true, icon, titleSize: portrait ? 44 : 26, hintSize: portrait ? 26 : 20 });
      const sub = this.buttonTexts[key]?.sub;
      if (sub) this._fit(sub, bw - (portrait ? 150 : 16));
      if (key === 'mode-duel' && dn > 0) this._dot(x + bw / 2 - 10, y - bh / 2 + 8, String(dn));
      topEdge = Math.min(topEdge, y - bh / 2);
    });
    let areaBottom = topEdge - 18;

    // Партия оборвалась — вернуться, пока соперник ждёт (спасение партии)
    const pending = pendingSession();
    if (pending && Date.now() - pending.at < 15 * 60 * 1000) {
      const h = portrait ? 92 : 86, y = areaBottom - h / 2;
      this._button('resume', cx - 40, y, 'Вернуться в бой', `комната ${pending.room} · соперник ждёт`,
        () => this.startOnline(pending.room), { w: w - 80, h, variant: 'active', titleSize: 30, hintSize: 26 });
      this._button('resume-no', cx + w / 2 - 34, y, '✕', '',
        () => { forgetSession(pending.room); this.showRoot(); }, { w: 64, h: 64 });
      areaBottom = y - h / 2 - 12;
    }
    if (this.raidsTurn > 0) {
      const h = portrait ? 92 : 86;
      this._raidTurnCard(cx, areaBottom - h / 2, w, h);
      areaBottom -= h + 12;
    }
    const y = this._storyHome('simple-story', top, w);
    // Ежедневное — строкой плиток под шапкой, «Путь новичка» и «Все режимы ›»
    const dailyBottom = this._simpleDaily(y, w);
    this._rootHero(dailyBottom, areaBottom, 3.6);
  }

  /**
   * Ежедневное на простой главной, сверху вниз от y: строка плиток
   * «Задания» (точка — есть что забрать) · «Задачи дня» · «Башня дня»,
   * плашка «Путь новичка» (пока не пройден, с «забери награду») и
   * неброская ссылка «Все режимы ›» — тот же экран, что «Ещё режимы»
   * расширенной. Обработчики — те же, что у карточек расширенной.
   * @returns {number} низ последнего элемента
   */
  _simpleDaily(y, w) {
    const cx = this.W / 2;
    const portrait = this.portrait;
    const gap = 12, h = portrait ? 96 : 74;
    const tw = (w - gap * 2) / 3;
    const tiles = [
      ['simple-tasks', 'ui_ic_tasks', 'Задания', () => this.showTasks(), rewardWaiting()],
      ['simple-puzzles', 'ui_ic_tasks', 'Задачи дня', () => this.showPuzzles(), puzzlesWaiting()],
      ['simple-daily', 'ui_ic_tours', 'Башня дня', () => this.showDailyTower(), false],
    ];
    tiles.forEach(([key, icon, label, onTap, dot], i) => {
      this._miniTile(key, cx - w / 2 + tw / 2 + i * (tw + gap), y + h / 2, tw, h, icon, label, onTap, dot);
    });
    y += h + 10;
    const path = pathState({ duelsLive: this.duelsLive ?? 0, pastTutorial: !tutorialSkipped() });
    if (path) y = this._pathRow(cx, y + 100, w, path) + 100 + 8;
    // «Все режимы ›» — тихой плашкой справа: выбор бота, Подъём, испытания…
    // Голой серой ссылкой её не замечали и не попадали (28 CSS-пикселей)
    const link = this.add.text(cx + w / 2 - 2, y + 26, 'Все режимы ›', font(this.fz(26), 800, '#fff1d6'))
      .setOrigin(1, 0.5).setPadding(20, 9, 18, 10);
    const lw = link.displayWidth + 24;
    const pill = this.add.graphics();
    pill.fillStyle(0x10131a, 0.5).fillRoundedRect(cx + w / 2 - 2 - link.width, y + 26 - link.height / 2, link.width, link.height, 18);
    this.items.push(pill, link);
    const zone = this.add.zone(cx + w / 2 - lw / 2, y + 26, lw, 80).setInteractive({ useHandCursor: true });
    const go = () => this.showModes();
    zone.on('pointerup', () => { if (!this._dragging) { haptic('tap'); go(); } });
    this.items.push(zone);
    this.buttons['all-modes'] = { x: cx + w / 2 - lw / 2, y: y + 26 + this.oy, w: lw, h: 80, enabled: true };
    this.buttonHandlers ??= {};
    this.buttonHandlers['all-modes'] = go;
    return y + 56;
  }

  /**
   * Плитка простой главной: деревянная дощечка, значок сверху, подпись
   * снизу (ужимается до tMin), красная точка в углу — dot.
   */
  _miniTile(key, x, y, w, h, icon, label, onTap, dot = false) {
    const texKey = `menu-mini-${Math.round(w)}x${h}`;
    ensureButton(this, texKey, Math.round(w), h, 'wood');
    const img = this.add.image(x, y, texKey);
    this.items.push(img);
    const size = h * 0.42;
    if (this.textures.exists(icon)) {
      this.items.push(this.add.image(x, y - h * 0.17, icon).setScale(fitScale(this, icon, size)));
    }
    const ts = this.fz(this.portrait ? 26 : 22);
    const t = this.add.text(x, y + h * 0.27, label, font(ts, 900, UI.text)).setOrigin(0.5).setStroke('#3a1d00', 5);
    if (t.width > w - 16) t.setScale(Math.max((w - 16) / t.width, this.tMin / ts));
    this.items.push(t);
    if (dot) this._dot(x + w / 2 - 12, y - h / 2 + 10);
    img.setInteractive({ useHandCursor: true });
    img.on('pointerdown', () => { img.setTint(0xdddddd); haptic('tap'); });
    const release = () => img.clearTint();
    img.on('pointerout', release);
    img.on('pointerup', () => { release(); if (!this._dragging) onTap(); });
    this.buttonTexts[key] = { title: t, sub: null };
    this.buttonHandlers ??= {};
    this.buttonHandlers[key] = onTap;
    this.buttons[key] = { x, y: y + this.oy, w, h, enabled: true };
    return img;
  }

  /** Подпись под кнопкой простой главной: куда она ведёт. short — узкая кнопка (ландшафт). */
  _simpleHint(mode, short = false) {
    if (mode === 'bot') return short ? 'выбери силу' : onboardStage() === 'rookie' ? 'начни с «Новичка» · выбери силу' : 'выбери силу бота';
    if (mode === 'lobby') return short ? 'по коду' : 'комната по коду · 2–4 игрока';
    const dn = this.duelsTurn ?? 0;
    if (dn === 1 && this.duelsNext && !short) return `Твой ход против ${this.duelsNext.name}`;
    if (dn > 0) return short ? `твой ход: ${dn}` : `Твой ход в дуэлях: ${dn}`;
    if (short) return 'с человеком';
    return loggedIn() ? 'выбери соперника' : 'друг или соперник по силе';
  }

  /**
   * Кнопки простой главной. Дуэль: твой ход в одной — открыть её, в
   * нескольких — список дуэлей; иначе экран «Кого вызвать» (без входа — экран
   * дуэлей, как карточка «Дуэль»). Бот — выбор силы бота (showTower).
   * Друзья — комната по коду. Соперника и бота выбирает игрок: само ничего
   * не подбирается и не запускается.
   */
  _simplePlay(mode) {
    if (mode === 'bot') { this.towerBack = 'root'; this.showTower(); return; }
    if (mode === 'lobby') { this.showCompany(); return; }
    const dn = this.duelsTurn ?? 0;
    if (dn === 1 && this.duelsNext) { this.openDuel(this.duelsNext.id); return; }
    this.duelsFrom = 'tab';
    if (dn > 0 || !loggedIn()) { this.showDuels(); return; }
    this.showDuelPick('rating');
  }

  /** Быстрый бой с ботом из playChoice («Бой с ботом», «ИГРАТЬ» в режиме Бот). */
  _quickBot() {
    const { level } = this.playChoice;
    this.start(level === 'rookie' && onboardStage() === 'rookie' ? rookieMatch() : towerMatch(level));
  }

  /**
   * Шапка: боец в рамке (тап — к скинам), имя, щит лиги с рейтингом и
   * полосой лиги, монеты с «+» (магазин); вторым рядом — уровень, звук и
   * музыка. В ландшафте всё одним рядом. simple — шапка простой главной:
   * боец, имя, «рейтинг · лига» и монеты, без второго ряда.
   * @returns {number} низ шапки
   */
  _rootHeader(tutorial, simple = false) {
    const W = this.W;
    const me = player();
    const top = this.topY(0);
    const pad = PAD;
    const row1 = top + 62;

    // --- боец в рамке: тап — к скинам; неоткрытая коробка — на уголке ---
    const av = 100, ax = pad + av / 2;
    this.items.push(this.add.image(ax, row1, ensureButton(this, `menu-ava-${av}`, av, av, 'yellow')));
    const sheet = this._skinSheet(equippedSkin().id);
    if (this.textures.exists(sheet)) {
      const hero = this.add.sprite(ax, row1 + av * 0.36, sheet, 0).setOrigin(0.5, 0.92).setScale(0.72).setFlipX(true);
      hero.play(`${sheet}_idle`);
      this.items.push(hero);
      this._heroHat(hero, sheet);
    }
    const avZone = this.add.zone(ax, row1, av, av).setInteractive({ useHandCursor: true });
    avZone.on('pointerup', () => { if (!this._dragging) { haptic('tap'); this.showSkins(); } });
    this.items.push(avZone);
    this.buttons.hero = { x: ax, y: row1 + this.oy, w: av, h: av, enabled: true };
    const st = skinState();
    if (!tutorial && st.boxes > 0 && this.textures.exists(this.boxKey)) {
      const bx = ax + av / 2 - 16, by = row1 + av / 2 - 2;
      const box = this.add.image(bx, by, this.boxKey).setOrigin(0.5, 1).setScale(fitScale(this, this.boxKey, 50));
      this.tweens.add({ targets: box, y: by - 8, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      box.setInteractive({ useHandCursor: true });
      box.on('pointerup', () => { if (!this._dragging) { haptic('tap'); this.showSkins(); } });
      this.items.push(box);
      this.buttons.box = { x: bx, y: by - 25 + this.oy, w: 54, h: 50, enabled: true };
    }

    // --- монеты с «+» — вход в магазин ---
    const coinW = this._coinShopLink(W - pad, row1 - 18);

    // --- имя; ниже — щит лиги, рейтинг и полоса до следующей лиги ---
    const nx = pad + av + 16;
    const room = (this.portrait ? W - pad - coinW - 12 : Math.min(W - pad - coinW - 12, nx + 440)) - nx;
    const name = this.add.text(nx, row1 - 18, me.name, font(this.fz(34), 800)).setOrigin(0, 0.5);
    if (name.width > room) name.setScale(Math.max(room / name.width, this.tMin / 34));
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
    const ly = row1 + 30;
    // Простая главная: одной строкой «🏆 рейтинг · лига» — тап в рейтинг.
    // Уровня, звука и музыки нет (звук и музыка — в профиле)
    if (simple) {
      const cup = this.textures.exists('ui_tab_rating') ? 'ui_tab_rating' : null;
      let tx = nx;
      if (cup) {
        this.items.push(this.add.image(nx + 18, ly, cup).setScale(fitScale(this, cup, 38)));
        tx = nx + 42;
      }
      const lg = leagueOf(me.rating);
      const line = this.add.text(tx, ly, `${cup ? '' : '🏆 '}${me.rating} · ${lg.name}`, font(this.fz(28), 900, UI.accent)).setOrigin(0, 0.5);
      if (line.width > room - (tx - nx)) line.setScale(Math.max((room - (tx - nx)) / line.width, this.tMin / this.fz(28)));
      this.items.push(line);
      const lw = tx - nx + line.displayWidth;
      const lz = this.add.zone(nx + lw / 2, ly, lw + 16, 52).setInteractive({ useHandCursor: true });
      lz.on('pointerup', () => { if (!this._dragging) { haptic('tap'); this._openRating('all'); } });
      this.items.push(lz);
      this.buttons.rating = { x: nx + lw / 2, y: ly + this.oy, w: lw + 16, h: 52, enabled: true };
      return row1 + av / 2 + 6;
    }
    const shieldKey = `ui_league_${leagueOf(me.rating).id}`;
    let rx = nx;
    if (this.textures.exists(shieldKey)) {
      this.items.push(this.add.image(nx + 20, ly, shieldKey).setScale(fitScale(this, shieldKey, 46)));
      rx = nx + 46;
    }
    const rating = this.add.text(rx, ly, `${me.rating}${me.rank ? ` · ${me.rank}-й` : ''}`, font(this.fz(28), 900, UI.accent)).setOrigin(0, 0.5);
    this.items.push(rating);
    // В ландшафте шапка в один ряд: полоса лиги — до уровня, не дальше
    const wide = !this.portrait;
    const end = wide ? Math.min(W - pad, nx + 440) : W - pad;
    const barX = rx + rating.width + 12, barW = end - 12 - barX;
    if (barW > 60) this._bar(barX, ly, barW, 14, leagueProgress(me.rating), 0xffc247, { min: 6 });
    // Щит, рейтинг и полоса — вход в рейтинг
    const lz = this.add.zone(nx + (end - nx) / 2, ly, end - nx, 48).setInteractive({ useHandCursor: true });
    lz.on('pointerup', () => { if (!this._dragging) { haptic('tap'); this._openRating('all'); } });
    this.items.push(lz);

    // --- второй ряд: уровень (не у новичка), музыка и звук ---
    const row2 = wide ? row1 : top + 160;
    const iconSize = 60;
    const sx = wide ? W - pad - coinW - 12 - iconSize / 2 : W - pad - iconSize / 2;
    this._iconButton('sound', sx, row2, sfx.muted ? 'mute' : 'sound',
      () => { sfx.setMuted(!sfx.muted); this.showRoot(); }, iconSize);
    // Музыка — отдельно от звука: эффекты оставить, мелодию выключить.
    // Общий «звук выкл» глушит и её, но переключатель помнит своё
    this._iconButton('music', sx - iconSize - 10, row2, music.enabled ? 'music' : 'music-off',
      () => { music.toggle(); this.showRoot(); }, iconSize);
    // Уровень — вход в «Дорогу наград». До первого выстрела его нет:
    // новичку нужна одна «Играть»
    if (!tutorial) {
      const lw = wide ? 300 : Math.min(340, sx - iconSize * 1.5 - 20 - pad);
      this._levelBadge(wide ? sx - iconSize * 1.5 - 20 - lw : pad, row2, lw);
    }
    return wide ? row1 + 62 : row2 + 34;
  }

  /**
   * Новичок до первого выстрела: одна «ИГРАТЬ» (обучение — мишень, без
   * ветра) над вкладками. @returns {{playY: number, playH: number}}
   */
  _rootTutorial(tabH) {
    const W = this.W, cx = W / 2;
    const portrait = this.portrait;
    const playH = portrait ? 128 : 104;
    const playY = this.bottomY(0) - tabH - (portrait ? 168 : 124);
    const lesson = tutorialLesson();
    this._button('play', cx, playY, lesson > 1 ? 'ПРОДОЛЖИТЬ' : 'ОБУЧЕНИЕ',
      lesson > 1 ? `урок ${lesson} из 3` : 'три коротких урока · 1 минута', () => this.start(tutorialMatch(lesson)),
      { w: Math.min(W - 72, 560), h: playH, variant: 'orange', big: true, icon: 'ui_tab_battle', hintSize: 28 });
    return { playY, playH };
  }

  /**
   * Плашки над карточками, сверху вниз: сезон, «Путь новичка»,
   * «Вернуться в бой», «На экран Домой». y — верх первой.
   * @returns {number} низ последней (или y, если плашек нет)
   */
  _rootPlates(y) {
    const W = this.W, cx = W / 2;
    const w = Math.min(W - PAD * 2, this.portrait ? 680 : 900);
    // Сезон — сколько осталось и где ты. Тап — в рейтинг
    if (loggedIn()) {
      const h = this._seasonCard(cx, y + 42, w);
      y += h + 10;
    }
    // «Путь новичка» — пока не пройден: дуэль, рейтинг, скины
    const path = pathState({ duelsLive: this.duelsLive ?? 0, pastTutorial: !tutorialSkipped() });
    if (path) y = this._pathRow(cx, y + 100, w, path) + 100 + 12;
    // Партия оборвалась (Telegram перезапустился, погас экран), а мы
    // открылись без ссылки: предлагаем вернуться, пока соперник ждёт
    const pending = pendingSession();
    if (pending && Date.now() - pending.at < 15 * 60 * 1000) {
      const h = 96;
      this._button('resume', cx - 40, y + h / 2, 'Вернуться в бой',
        `комната ${pending.room} · соперник ждёт`, () => this.startOnline(pending.room),
        { w: w - 80, h, variant: 'active', titleSize: 30, hintSize: 26 });
      this._button('resume-no', cx + w / 2 - 34, y + h / 2, '✕', '',
        () => { forgetSession(pending.room); this.showRoot(); }, { w: 68, h: 68 });
      y += h + 14;
    }
    return this._homePlate(y);
  }

  /**
   * «⌂ На экран Домой» — пока Telegram говорит, что иконки нет. y — верх.
   * @returns {number} низ плашки с отступом (или y, если её нет)
   */
  _homePlate(y) {
    if (!canOfferHomeScreen()) return y;
    const w = Math.min(this.W - PAD * 2, this.portrait ? 680 : 900);
    this._button('home', this.W / 2, y + 36, '⌂ На экран Домой', '', () => addToHomeScreen(), { w, h: 72, titleSize: 28 });
    return y + 72 + 14;
  }

  /**
   * Карточки режимов. Портрет: «Твой ход» (если есть), «Дуэль», «Бой с
   * ботом», «Лобби», «Подъём» во всю ширину и две пары плиток.
   * Ландшафт: «Твой ход» строкой, остальное — сеткой в 4 колонки.
   * @returns {number} низ последней карточки
   */
  _rootCards(y) {
    const W = this.W, cx = W / 2;
    const portrait = this.portrait;
    const quick = () => this._quickBot();
    const st = dailyState();
    const tasksDone = st.tasks.filter((t) => t.progress >= (TASK_BY_ID[t.id]?.goal ?? Infinity)).length;
    const done = ascentDone().size;
    const gap = portrait ? 16 : 14;
    const w = Math.min(W - PAD * 2, portrait ? 680 : 1500);

    // Дуэль ждёт твоего хода — красной плашкой первой, в один тап
    const dn = this.duelsTurn ?? 0;
    if (dn > 0) {
      const one = dn === 1 && this.duelsNext;
      const h = portrait ? 112 : 92;
      this._card('duel-turn', cx, y + h / 2, w, h, {
        variant: 'red', icon: 'ui_tab_duels', ...(portrait ? {} : { titleSize: 34, hintSize: 24 }),
        title: one ? `Твой ход против ${this.duelsNext.name}` : `Твой ход в дуэлях: ${dn}`,
        hint: one ? 'тап — ходить' : 'соперники ждут',
        chevron: true, pulse: true,
        onTap: () => (one ? this.openDuel(this.duelsNext.id) : (this.duelsFrom = 'tab', this.showDuels())),
      });
      y += h + gap;
    }
    if (this.raidsTurn > 0) {
      const h = portrait ? 112 : 92;
      this._raidTurnCard(cx, y + h / 2, w, h);
      y += h + gap;
    }
    // «Кампания» — широкой карточкой над режимами
    const sh = portrait ? 128 : 100;
    this._storyBanner('story-card', cx, y + sh / 2, portrait ? w : Math.min(w, 900), sh);
    y += sh + gap;
    const cards = [
      ['duel', 'green', 'ui_ic_duel', 'Дуэль', 'друг или соперник по силе', () => { this.duelsFrom = 'tab'; this.showDuels(); }],
      ['play', 'blue', 'ui_ic_quick', 'Бой с ботом', 'быстро, без рейтинга', quick],
      ['company', 'purple', 'ui_ic_friend', 'Лобби 3–4', 'комната по коду для друзей', () => this.showCompany(), { badge: 'NEW' }],
      ['ascent-card', 'yellow', 'emoji_mountain', 'Подъём', portrait ? `кампания · ${done} из ${ASCENT.length}` : `${done} из ${ASCENT.length}`, () => this.showAscent(),
        { progress: done / ASCENT.length }],
    ];
    const tiles = [
      ['tasks', 'orange', 'ui_ic_tasks', 'Задания', `${tasksDone} из ${st.tasks.length}`, () => this.showTasks(), { dot: rewardWaiting() }],
      ['daily-card', 'orange', 'ui_ic_tours', 'Башня дня', 'одна на всех', () => this.showDailyTower()],
      ['puzzles-card', 'blue', 'ui_ic_tasks', 'Задачи дня', puzzleTileHint(), () => this.showPuzzles(), { dot: puzzlesWaiting() }],
      ['tournaments', 'wood', 'ui_tab_rating', 'Турниры', '', () => this.openTournaments()],
      ['modes', 'wood', 'ui_ic_modes', 'Ещё режимы', '', () => this.showModes(), { chevron: true }],
    ];
    const draw = ([key, variant, icon, title, hint, onTap, extra = {}], x, cy, cw, ch, size) => this._card(key, x, cy, cw, ch,
      { variant, icon, title, hint, onTap, ...size, ...extra });
    if (portrait) {
      const h = 146;
      for (const c of cards) { draw(c, cx, y + h / 2, w, h, {}); y += h + gap; }
      const tw = (w - gap) / 2, th = 116;
      for (let i = 0; i < tiles.length; i += 2) {
        // Нечётная последняя («Ещё режимы») — во всю ширину и ниже
        if (!tiles[i + 1]) { draw(tiles[i], cx, y + 44, w, 88, { titleSize: 34, iconSize: 56 }); y += 88 + gap; break; }
        draw(tiles[i], cx - tw / 2 - gap / 2, y + th / 2, tw, th, { titleSize: 34, iconSize: 64 });
        draw(tiles[i + 1], cx + tw / 2 + gap / 2, y + th / 2, tw, th, { titleSize: 34, iconSize: 64 });
        y += th + gap;
      }
      return y;
    }
    // Ландшафт: восемь одинаковых клеток, 4 × 2. Клетки узкие — подписи
    // только числом (Подъём, Задания), остальные — одним заголовком
    const counted = new Set(['ascent-card', 'tasks']);
    const all = [...cards, ...tiles].map((c) => (counted.has(c[0]) ? c : [...c.slice(0, 4), '', ...c.slice(5)]));
    // Девять клеток (с «Задачами дня») — в пять колонок, иначе по четыре
    const cols = all.length > 8 ? 5 : 4, cw = (w - gap * (cols - 1)) / cols, ch = 112;
    all.forEach((c, i) => {
      const x = cx - w / 2 + cw / 2 + (i % cols) * (cw + gap);
      const cy = y + ch / 2 + Math.floor(i / cols) * (ch + gap);
      draw(c, x, cy, cw, ch, { titleSize: 32, iconSize: 64 });
    });
    return y + Math.ceil(all.length / cols) * (ch + gap);
  }

  /**
   * Карточка режима: цветная дощечка, значок слева, крупный заголовок и
   * строка подписи под ним (не мельче tMin, не влезла — «…»). Дополнительно:
   * badge — плашка «NEW» в углу, progress — полоса под подписью, dot —
   * красная точка «есть что забрать», chevron — «›» справа, pulse — дышит.
   * Регистрирует buttons/buttonHandlers/buttonTexts[key], как _button.
   */
  _card(key, x, y, w, h, {
    variant = 'wood', icon = null, title, hint = '', onTap, titleSize = 44, hintSize = 28,
    iconSize = 92, badge = null, progress = null, dot = false, chevron = false, pulse = false,
  }) {
    const texKey = `menu-card-${Math.round(w)}x${h}-${variant}`;
    ensureButton(this, texKey, Math.round(w), h, variant);
    const img = this.add.image(x, y, texKey);
    this.items.push(img);
    const left = x - w / 2;
    let tx = left + 26;
    if (icon && this.textures.exists(icon)) {
      const size = Math.min(iconSize, h * 0.66);
      const ic = this.add.image(left + 22 + size / 2, y, icon).setScale(fitScale(this, icon, size));
      this.items.push(ic);
      tx = left + 22 + size + 16;
    }
    const right = x + w / 2 - (chevron ? 48 : 22);
    const room = right - tx;
    const tSize = this.fz(titleSize);
    const hasSub = Boolean(hint);
    const subY = progress !== null ? y + 4 : y + h * 0.17;
    const t = this.add.text(tx, hasSub ? (progress !== null ? y - h * 0.24 : y - h * 0.13) : y, title, font(tSize, 900, UI.text))
      .setOrigin(0, 0.5).setStroke('#3a1d00', Math.max(4, Math.round(tSize / 6)));
    if (t.width > room) t.setScale(Math.max(room / t.width, this.tMin / tSize));
    this.items.push(t);
    let sub = null;
    if (hasSub) {
      sub = this.add.text(tx, subY, hint, font(this.fz(hintSize), 800, '#fff4dc'))
        .setOrigin(0, 0.5).setStroke('#3a1d00', 4);
      sub.fitRoom = room;
      this._fitHint(sub);
      this.items.push(sub);
    }
    if (progress !== null) {
      this._bar(tx, y + h * 0.3, Math.min(room, 360), 16, Math.max(0, Math.min(1, progress)), 0xffffff, { min: 8, skipEmpty: true });
    }
    if (chevron) {
      this.items.push(this.add.text(x + w / 2 - 28, y - 2, '›', font(this.fz(56), 900, '#ffffff')).setOrigin(0.5).setStroke('#3a1d00', 6));
    }
    if (badge) {
      const b = this.add.text(x + w / 2 - 26, y - h / 2 + 4, badge, font(this.fz(24), 900, '#4a2600'))
        .setOrigin(1, 0.5).setPadding(12, 4, 12, 4).setBackgroundColor('#ffd23a').setStroke('#ffd23a', 0);
      this.items.push(b);
    }
    if (dot) this._dot(x + w / 2 - 14, y - h / 2 + 12);
    if (pulse) this.tweens.add({ targets: img, scale: 1.02, duration: 650, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    img.setInteractive({ useHandCursor: true });
    img.on('pointerdown', () => { img.setTint(0xdddddd); haptic('tap'); });
    const release = () => img.clearTint();
    img.on('pointerout', release);
    img.on('pointerup', () => { release(); if (!this._dragging) onTap(); });
    this.buttonTexts[key] = { title: t, sub };
    this.buttonHandlers ??= {};
    this.buttonHandlers[key] = onTap;
    this.buttons[key] = { x, y: y + this.oy, w, h, enabled: true };
    return img;
  }

  /**
   * Строки над «ИГРАТЬ» у новичка: «Твой ход» / «Мои дуэли» — он принял
   * вызов друга и ждёт хода соперника. areaBottom — их нижний край.
   * @returns {number} верх самой верхней строки (низ места под бойца)
   */
  _rootStrips(areaBottom, tutorial) {
    const W = this.W, cx = W / 2;
    const dn = this.duelsTurn ?? 0;
    if (dn > 0 || (tutorial && (this.duelsLive ?? 0) > 0)) {
      const h = 100, y = areaBottom - h / 2;
      const one = dn === 1 && this.duelsNext;
      this._card('duel-turn', cx, y, Math.min(W - 48, 600), h, {
        variant: dn ? 'red' : 'wood', icon: 'ui_tab_duels', titleSize: 34, iconSize: 72, chevron: true,
        title: dn ? (one ? `Твой ход против ${this.duelsNext.name}` : `Твой ход в дуэлях: ${dn}`) : 'Мои дуэли',
        hint: dn ? (one ? 'тап — ходить' : 'соперники ждут') : 'ход соперника · бот напишет',
        onTap: () => (one ? this.openDuel(this.duelsNext.id) : (this.duelsFrom = 'tab', this.showDuels())),
      });
      areaBottom = y - h / 2 - 16;
    }
    if (this.raidsTurn > 0) {
      this._raidTurnCard(cx, areaBottom - 50, Math.min(W - 48, 600), 100);
      areaBottom -= 116;
    }
    return areaBottom;
  }

  /**
   * Новичок: боец в надетом скине крупно между шапкой и «ИГРАТЬ» (тап — к
   * скинам; ключ hero у новичка и на простой главной — он, а не рамка в
   * шапке). maxK — предел увеличения (простая главная — крупнее).
   */
  _rootHero(areaTop, areaBottom, maxK = 2.8) {
    const cx = this.W / 2;
    const areaH = areaBottom - areaTop;
    const sheet = this._skinSheet(equippedSkin().id);
    if (areaH <= 110 || !this.textures.exists(sheet)) return;
    const k = Phaser.Math.Clamp(areaH / 175, 1, maxK);
    const fy = areaTop + areaH * 0.6;
    this.items.push(this.add.ellipse(cx, fy + 2 * k, 84 * k, 14 * k, 0x000000, 0.28));   // тень — по ширине бойца
    const hero = this.add.sprite(cx, fy, sheet, 0).setOrigin(0.5, 0.92).setScale(k).setFlipX(true);
    hero.play(`${sheet}_idle`);
    hero.setInteractive({ useHandCursor: true });
    hero.on('pointerdown', () => { haptic('tap'); this.showSkins(); });
    this.items.push(hero);
    this._heroHat(hero, sheet);
    this.buttons.hero = { x: cx, y: fy - 40 * k + this.oy, w: 100 * k, h: 90 * k, enabled: true };
  }

  /** Праздничный колпак бойцу на главной: садится заново на каждом кадре анимации. */
  _heroHat(hero, sheet) {
    const hat = holidayHat(this, sheet);
    if (!hat) return;
    this.items.push(hat);
    const place = () => { if (hat.active) placeHat(this, hat, hero, sheet); };
    hero.on('animationupdate', place);
    place();
  }

  /**
   * Что главный экран запускает «на потом»: сводку дуэлей с сервера (значок
   * «Твой ход»), итог прошедшего сезона и окно бонуса серии. Всё приходит
   * позже и само перерисовывает главный или открывает окно поверх.
   */
  _rootLater(tutorial) {
    if (loggedIn()) this._refreshDuelBadge();
    // Сезон кончился, пока не заходил, — окно с итогом (раз на сезон)
    if (loggedIn() && !tutorial && Date.now() - (this.seasonCheckedAt ?? 0) > 20_000) {
      this.seasonCheckedAt = Date.now();
      this._seasonResult();
    }
    // Первый вход за день — бонус серии, одним окном поверх экрана
    // Новичку — никаких окон до первого боя: сначала «Играть», бонус подождёт.
    // Окно — до «Забрать»: его стирает любая перерисовка главного (поворот,
    // ответ про дуэли, вход), и тогда оно планируется снова. streakShown —
    // «забрано или не показывать» (тесты ставят его, чтобы окно не мешало)
    if (!tutorial && streakReady(dailyState(), dayKey()) && !this.streakShown && !this.streakWait) {
      this.streakWait = this.time.delayedCall(350, () => {
        this.streakWait = null;
        // За 350 мс бонус могли забрать или окно выключить (streakShown)
        if (this.section === this.showRoot && !this.streakShown) this._streakPopup();
      });
    }
  }

  /**
   * «Путь новичка»: плашка с текущим шагом и кружками всех шагов. Шаг
   * сделан — «Забери +50»; нет — тап ведёт туда, где его делают.
   * y — нижний край плашки. @returns {number} верх плашки
   */
  _pathRow(cx, y, w, path) {
    const cur = path.current;
    const h = 100, top = y - h;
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
    this.items.push(ink(this.add.text(cx - w / 2 + 26, top + 28, `Путь новичка · шаг ${path.steps.indexOf(cur) + 1} из ${path.total}`,
      font(this.fz(24), 800, paper ? '#7a5a36' : UI.textDim)).setOrigin(0, 0.5)));
    const main = ready ? `✓ Готово — забери ${prize}` : `${cur.icon} ${cur.text}${prize ? ` · ${prize}` : ''} ›`;
    const t = ink(this.add.text(cx - w / 2 + 26, top + 66, main,
      font(this.fz(30), 900, ready ? (paper ? '#2f7a3a' : '#8ef0a0') : (paper ? '#3b2410' : '#ffe9c2'))).setOrigin(0, 0.5));
    if (t.width > w - 52) t.setScale(Math.max((w - 52) / t.width, this.tMin / this.fz(30)));
    this.items.push(t);
    // Кружки шагов справа: зелёные — пройдено, жёлтый — текущий
    path.steps.forEach((s, i) => {
      const x = cx + w / 2 - 30 - (path.steps.length - 1 - i) * 26;
      const col = s.claimed ? 0x5cc46a : s === cur ? 0xffb72b : paper ? 0xc9ad85 : 0x3a4060;
      this.items.push(this.add.circle(x, top + 28, 9, col).setStrokeStyle(2, paper ? 0x5a3a1c : 0x10131a));
    });
    if (ready) this.tweens.add({ targets: t, scale: t.scale * 1.05, duration: 600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    const zone = this.add.zone(cx, top + h / 2, w, h).setInteractive({ useHandCursor: true });
    zone.on('pointerup', () => {
      if (this._dragging) return;
      haptic('tap');
      if (ready) {
        const got = claimPath(cur.id, { duelsLive: this.duelsLive ?? 0, pastTutorial: !tutorialSkipped() });
        this.showRoot();
        if (got) {
          haptic('win');
          sfx.play('pickup');
          // Поверх нового экрана и мимо списка items: showRoot его чистит
          const msg = this.add.text(cx, top + h / 2, got.coins ? `+${got.coins} монет` : '🎁 Коробка — открой в «Скинах»',
            font(this.fz(30), 900, '#8ef0a0')).setOrigin(0.5).setStroke('#10131a', 6).setDepth(80);
          this.tweens.add({ targets: msg, y: msg.y - 60, alpha: 0, delay: 700, duration: 700, onComplete: () => msg.destroy() });
        }
        return;
      }
      const go = {
        tutorial: () => this.start(tutorialMatch(tutorialLesson())),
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
}
