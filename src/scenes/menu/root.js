/**
 * Главный экран меню («Играть»), вид один:
 *
 *   сверху — шапка: боец в рамке, имя, «рейтинг · лига», монеты;
 *   посередине — крупный боец в надетом скине (тап — к скинам);
 *   над вкладками — четыре входа в игру: «Кампания», «ДУЭЛЬ», «С БОТОМ»,
 *     «С ДРУЗЬЯМИ» (комната по коду и босс, menu/party.js), и две кнопки
 *     поменьше: «Сегодня» (ежедневное, точка — есть что забрать) и «Ещё
 *     режимы» (menu/modes.js).
 *
 * Каждая кнопка ведёт на свой экран выбора, сама бой не запускает. Остальное
 * появляется, только когда нужно: «Вернуться в бой» (партия оборвалась),
 * «Твой ход» у боссов, «Путь новичка» (пока не пройден), красное число дуэлей
 * с твоим ходом. Новое сюда не добавлять: сезон и турниры — в «Рейтинге»,
 * уровень, звук и настройки — в профиле.
 *
 * В ландшафте «Кампания» — в шапке справа от имени, остальное — рядами.
 * У новичка до первого выстрела — «ОБУЧЕНИЕ», «Кампания» и боец.
 *
 * Экспорт: RootPart — методы для MenuScene.prototype (через src/core/mixin.js).
 * Зовут: MenuScene.create, ESC, вкладка «Играть», «назад» из разделов, тесты
 * (scene.getScene('Menu').showRoot()).
 *
 * Подводные камни:
 *   - showRoot перерисовывается сам по себе: поворот (_relayout), вход и
 *     выход (onAccountChange), новая сводка дуэлей (_refreshDuelBadge).
 *     Поэтому окна поверх главного (бонус серии, итог сезона) переживают
 *     перерисовку только потому, что умеют открыться снова; разовые действия
 *     сюда не класть.
 *   - Ключи кнопок — контракт с тестами: play (только у новичка), story-card,
 *     mode-duel, mode-bot, mode-lobby, today, modes, rating, hero, resume,
 *     raid-turn, path, coins-shop и вкладки (battle, skins, top, account).
 *   - Пять тапов по имени — оверлей диагностики экрана (index.html, __diag).
 */
import { UI, font, hasArt, ensureArt, ensureButton } from '../../ui/theme.js';
import { towerMatch, rookieMatch, tutorialMatch } from '../../core/match.js';
import { LESSON_COUNT, onboardStage, tutorialLesson, tutorialSkipped } from '../../platform/onboard.js';
import { pathState, claimPath } from '../../platform/path.js';
import { savesSettled } from '../../platform/sync.js';
import { pendingSession, forgetSession } from '../../net/session.js';
import { loggedIn } from '../../net/server.js';
import { player } from '../../platform/player.js';
import { haptic } from '../../platform/telegram.js';
import { leagueOf } from '../../platform/league.js';
import { BOT_LEVELS } from '../../ai/Bot.js';
import { sfx } from '../../audio/Sfx.js';
import { skinState, equippedSkin } from '../../platform/skins.js';
import { streakReady, dayKey } from '../../core/daily.js';
import { dailyState } from '../../platform/daily.js';
import { fitScale } from '../../core/assets.js';
import { todayWaiting } from './modes.js';
import { holidayHat, placeHat } from '../../ui/holiday.js';

/** Поля главного экрана от краёв. */
const PAD = 20;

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

  /** Главный экран — см. шапку файла. Порядок частей — порядок рисования. */
  showRoot() {
    this.duelsFrom = null;
    this.section = this.showRoot;
    this.fromShop = false;
    this._clear();
    const tabH = this._tabs('battle');
    const tutorial = onboardStage() === 'tutorial';
    this._rootHome(tabH, tutorial);
    this._rootLater(tutorial);
  }

  /** «Кампания» в ландшафте: в шапке справа от имени — по высоте места ниже нет. */
  _storyHead() {
    const coins = this.buttons['coins-shop'];
    const left = PAD + 100 + 16 + 440 + 24;   // за пределом имени (_rootHeader)
    const right = coins.x - coins.w / 2 - 20;
    const w = Math.min(640, right - left);
    this._storyBanner('story-card', right - w / 2, this.topY(0) + 62, w, 100);
  }

  /** Содержимое главной между шапкой и вкладками: снизу вверх, бойцу — что осталось. */
  _rootHome(tabH, tutorial) {
    const W = this.W, cx = W / 2;
    const portrait = this.portrait;
    let top = this._rootHeader(tutorial) + 10;
    const w = Math.min(W - PAD * 2 - 16, portrait ? 660 : 720);
    if (!portrait) this._storyHead();
    if (tutorial) {
      // «Кампания» видна и новичку: это тоже вход в игру
      if (portrait) { this._storyBanner('story-card', cx, top + 52, w, 104); top += 116; }
      const { playY, playH } = this._rootTutorial(tabH);
      this._rootHero(top, this._rootStrips(playY - playH / 2 - 22));
      return;
    }
    const gap = 14;
    let edge = this.bottomY(0) - tabH - (portrait ? 26 : 14);   // верх уже занятого снизу

    // «Сегодня» и «Ещё режимы» — вполовину, тише главных кнопок
    const sw = (w - gap) / 2, sh = portrait ? 84 : 70;
    this._button('today', cx - sw / 2 - gap / 2, edge - sh / 2, 'Сегодня', '', () => this.showToday(),
      { w: sw, h: sh, titleSize: 30, icon: 'ui_ic_tasks' });
    if (todayWaiting()) this._dot(cx - gap / 2 - 10, edge - sh + 8);
    this._button('modes', cx + sw / 2 + gap / 2, edge - sh / 2, 'Ещё режимы', '', () => this.showModes(),
      { w: sw, h: sh, titleSize: 30, icon: 'ui_ic_modes' });
    edge -= sh + gap;

    const rows = [
      ['mode-duel', 'orange', 'ui_ic_duel', 'ДУЭЛЬ', 'duel'],
      ['mode-bot', 'blue', 'ui_ic_quick', 'С БОТОМ', 'bot'],
      ['mode-lobby', 'green', 'ui_ic_friend', 'С ДРУЗЬЯМИ', 'lobby'],
    ];
    const bh = portrait ? 108 : 100;
    const bw = portrait ? w : Math.floor((w - gap * 2) / 3);
    const dn = this.duelsTurn ?? 0;
    rows.forEach(([key, variant, icon, label, mode], i) => {
      const x = portrait ? cx : cx - w / 2 + bw / 2 + i * (bw + gap);
      const y = edge - bh / 2 - (portrait ? (rows.length - 1 - i) * (bh + gap) : 0);
      this._button(key, x, y, label, this._modeHint(mode, !portrait), () => this._modeOpen(mode),
        { w: bw, h: bh, variant, big: true, icon, titleSize: portrait ? 42 : 26, hintSize: portrait ? 26 : 20 });
      const sub = this.buttonTexts[key]?.sub;
      if (sub) this._fit(sub, bw - (portrait ? 150 : 16));
      if (mode === 'duel' && dn > 0) this._dot(x + bw / 2 - 10, y - bh / 2 + 8, String(dn));
    });
    edge -= portrait ? (bh + gap) * rows.length : bh + gap;
    if (portrait) {
      this._storyBanner('story-card', cx, edge - 56, w, 112);
      edge -= 112 + gap;
    }

    // Дальше — только то, что ждёт игрока прямо сейчас
    const pending = pendingSession();
    if (pending && Date.now() - pending.at < 15 * 60 * 1000) {
      const h = portrait ? 92 : 86, y = edge - h / 2;
      this._button('resume', cx - 40, y, 'Вернуться в бой', `комната ${pending.room} · соперник ждёт`,
        () => this.startOnline(pending.room), { w: w - 80, h, variant: 'active', titleSize: 30, hintSize: 26 });
      this._button('resume-no', cx + w / 2 - 34, y, '✕', '',
        () => { forgetSession(pending.room); this.showRoot(); }, { w: 64, h: 64 });
      edge -= h + 12;
    }
    if (this.raidsTurn > 0) {
      const h = portrait ? 92 : 86;
      this._raidTurnCard(cx, edge - h / 2, w, h);
      edge -= h + 12;
    }
    const path = pathState({ duelsLive: this.duelsLive ?? 0, pastTutorial: !tutorialSkipped() });
    if (path) { this._pathRow(cx, top + 100, w, path); top += 108; }
    this._rootHero(top, edge, 3.6);
  }

  /** Подпись под кнопкой: куда она ведёт. short — узкая кнопка (ландшафт). */
  _modeHint(mode, short = false) {
    if (mode === 'bot') return short ? 'выбери силу' : onboardStage() === 'rookie' ? 'начни с «Новичка» · выбери силу' : 'выбери силу бота';
    if (mode === 'lobby') return short ? 'бой или босс' : 'бой на 3–4 или вместе на босса';
    const dn = this.duelsTurn ?? 0;
    if (dn === 1 && this.duelsNext && !short) return `Твой ход против ${this.duelsNext.name}`;
    if (dn > 0) return short ? `твой ход: ${dn}` : `Твой ход в дуэлях: ${dn}`;
    if (short) return 'с человеком';
    return loggedIn() ? 'выбери соперника' : 'друг или соперник по силе';
  }

  /**
   * Куда ведут три кнопки. Дуэль: твой ход в одной — открыть её, в
   * нескольких — список дуэлей; иначе экран «Кого вызвать» (без входа — экран
   * дуэлей, как карточка «Дуэль»). Бот — выбор силы бота (showTower).
   * Друзья — комната по коду и «Пати на босса». Соперника и бота выбирает игрок: само ничего
   * не подбирается и не запускается.
   */
  _modeOpen(mode) {
    if (mode === 'bot') { this.showTower(); return; }
    if (mode === 'lobby') { this.showCompany(); return; }
    const dn = this.duelsTurn ?? 0;
    if (dn === 1 && this.duelsNext) { this.openDuel(this.duelsNext.id); return; }
    this.duelsFrom = 'tab';
    if (dn > 0 || !loggedIn()) { this.showDuels(); return; }
    this.showDuelPick('rating');
  }

  /** Бой с ботом последней выбранной силы («Пока ждёшь — бой с ботом», game/duelUi.js). */
  _quickBot() {
    const { level } = this.playChoice;
    this.start(level === 'rookie' && onboardStage() === 'rookie' ? rookieMatch() : towerMatch(level));
  }

  /**
   * Шапка: боец в рамке (тап — к скинам), имя, «рейтинг · лига» (тап — в
   * рейтинг), монеты с «+» (магазин); tutorial — без коробки. @returns {number} низ шапки
   */
  _rootHeader(tutorial) {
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
    // Одной строкой «🏆 рейтинг · лига»
    const cup = this.textures.exists('ui_tab_rating') ? 'ui_tab_rating' : null;
    let tx = nx;
    if (cup) {
      this.items.push(this.add.image(nx + 18, ly, cup).setScale(fitScale(this, cup, 38)));
      tx = nx + 42;
    }
    const line = this.add.text(tx, ly, `${cup ? '' : '🏆 '}${me.rating} · ${leagueOf(me.rating).name}`, font(this.fz(28), 900, UI.accent)).setOrigin(0, 0.5);
    if (line.width > room - (tx - nx)) line.setScale(Math.max((room - (tx - nx)) / line.width, this.tMin / this.fz(28)));
    this.items.push(line);
    const lw = tx - nx + line.displayWidth;
    const lz = this.add.zone(nx + lw / 2, ly, lw + 16, 52).setInteractive({ useHandCursor: true });
    lz.on('pointerup', () => { if (!this._dragging) { haptic('tap'); this._openRating('all'); } });
    this.items.push(lz);
    this.buttons.rating = { x: nx + lw / 2, y: ly + this.oy, w: lw + 16, h: 52, enabled: true };
    return row1 + av / 2 + 6;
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
      lesson > 1 ? `урок ${lesson} из ${LESSON_COUNT}` : 'четыре коротких урока · 2 минуты', () => this.start(tutorialMatch(lesson)),
      { w: Math.min(W - 72, 560), h: playH, variant: 'orange', big: true, icon: 'ui_tab_battle', hintSize: 28 });
    return { playY, playH };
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
  _rootStrips(areaBottom) {
    const W = this.W, cx = W / 2;
    const dn = this.duelsTurn ?? 0;
    if (dn > 0 || (this.duelsLive ?? 0) > 0) {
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
   * Боец в надетом скине крупно между шапкой и кнопками (тап — к
   * скинам; ключ hero — он, а не рамка в шапке). maxK — предел увеличения.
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
      const later = () => {
        this.streakWait = null;
        if (this.section !== this.showRoot || this.streakShown) return;
        // Свод с сервером ещё идёт: бонус могли забрать на другом устройстве
        if (!savesSettled()) this.streakWait = this.time.delayedCall(350, later);
        // За это время бонус могли забрать или окно выключить (streakShown)
        else if (streakReady(dailyState(), dayKey())) this._streakPopup();
      };
      this.streakWait = this.time.delayedCall(350, later);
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
        this._afterSaves(() => {
          const got = claimPath(cur.id, { duelsLive: this.duelsLive ?? 0, pastTutorial: !tutorialSkipped() });
          this.showRoot();
          if (!got) return;
          haptic('win');
          sfx.play('pickup');
          // Поверх нового экрана и мимо списка items: showRoot его чистит
          const msg = this.add.text(cx, top + h / 2, got.coins ? `+${got.coins} монет` : '🎁 Коробка — открой в «Скинах»',
            font(this.fz(30), 900, '#8ef0a0')).setOrigin(0.5).setStroke('#10131a', 6).setDepth(80);
          this.tweens.add({ targets: msg, y: msg.y - 60, alpha: 0, delay: 700, duration: 700, onComplete: () => msg.destroy() });
        });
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
