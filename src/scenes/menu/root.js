/**
 * Главный экран меню («Бой»): шапка игрока, большая «ДУЭЛЬ» (у новичка —
 * «ИГРАТЬ» с обучением), строки над ней («Путь новичка», «Вернуться в
 * бой», «Твой ход»), боец в надетом скине, лента событий, коробка.
 *
 * Экспорт: RootPart — методы для MenuScene.prototype (через src/core/mixin.js).
 * Зовут: MenuScene.create, ESC, вкладка «Бой», «назад» из разделов, тесты
 * (scene.getScene('Menu').showRoot()).
 *
 * Подводные камни:
 *   - showRoot перерисовывается сам по себе: поворот (_relayout), вход и
 *     выход (onAccountChange), иконка «на экран Домой», новая сводка дуэлей
 *     (_refreshDuelBadge). Поэтому окна поверх главного (бонус серии, итог
 *     сезона) переживают перерисовку только потому, что умеют открыться
 *     снова; разовые действия сюда не класть.
 *   - Ключи кнопок — контракт с тестами: duel, play, friend, tasks,
 *     tournaments, modes, home, resume, duel-turn, hero, box, path, level,
 *     coins-shop, sound, music и вкладки.
 *   - Пять тапов по имени — оверлей диагностики экрана (index.html, __diag).
 */
import { UI, font, hasArt, ensureArt } from '../../ui/theme.js';
import { towerMatch, rookieMatch, tutorialMatch } from '../../core/match.js';
import { onboardStage } from '../../platform/onboard.js';
import { pathState, claimPath } from '../../platform/path.js';
import { pendingSession, forgetSession } from '../../net/session.js';
import { loggedIn } from '../../net/server.js';
import { player } from '../../platform/player.js';
import { canOfferHomeScreen, addToHomeScreen, haptic } from '../../platform/telegram.js';
import { leagueOf } from '../../platform/league.js';
import { BOT_LEVELS } from '../../ai/Bot.js';
import { sfx } from '../../audio/Sfx.js';
import { music } from '../../audio/Music.js';
import { skinState, equippedSkin } from '../../platform/skins.js';
import { streakReady, dayKey } from '../../core/daily.js';
import { dailyState, rewardWaiting } from '../../platform/daily.js';
import { fitScale } from '../../core/assets.js';

/** Поля шапки главного экрана от краёв. */
const PAD = 28;

export class RootPart {
  /**
   * Каким ботом запускает «Быстрый бой» (кнопка play): последний выбор на
   * экране «Бой с ботом». Пока игрок не выбрал сам — «Новичок» для того,
   * кто ещё не побеждал, иначе «Боец». level: null — вдвоём на одном телефоне.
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
   * Главный экран. Главная кнопка — «ДУЭЛЬ» (у новичка — «ИГРАТЬ»),
   * остальное вокруг неё: сверху кто ты и где в лиге, по центру твой боец,
   * внизу вкладки. Всё привязано к краям экрана, а не к блоку высотой 720:
   * в вертикальном телефоне раньше весь экран был пуст, а меню жалось в
   * середину. Порядок частей — порядок рисования (кто поверх кого).
   */
  showRoot() {
    this.duelsFrom = null;
    this.section = this.showRoot;
    this.fromShop = false;
    this._clear();
    const tabH = this._tabs('battle');
    const coinY = this._rootHeader();
    const tutorial = onboardStage() === 'tutorial';
    const { playY, playH } = this._rootActions(tabH, tutorial);
    const areaBottom = this._rootStrips(playY - playH / 2 - 22, tutorial);
    this._rootHero(coinY, areaBottom, tutorial);
    this._rootLater(tutorial);
  }

  /**
   * Шапка: щит лиги, имя, звук и музыка, рейтинг, полоса лиги, магазин,
   * «на экран Домой», уровень. @returns {number} y строки магазина
   */
  _rootHeader() {
    const W = this.W, cx = W / 2;
    const me = player();
    const top = this.topY(0);
    const pad = PAD;

    // --- кто ты: щит лиги, имя, рейтинг ---
    const shieldKey = `ui_league_${leagueOf(me.rating).id}`;
    let nameX = pad;
    if (this.textures.exists(shieldKey)) {
      const shield = this.add.image(pad + 28, top + 40, shieldKey).setScale(fitScale(this, shieldKey, 62));
      shield.setInteractive({ useHandCursor: true });
      shield.on('pointerup', () => { if (!this._dragging) { haptic('tap'); this._openRating('all'); } });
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
    return coinY;
  }

  /**
   * Кнопки над вкладками. Самый первый раз — одна «ИГРАТЬ»: это обучение
   * (мишень, без ветра). Дальше главное — «ДУЭЛЬ» с соперником по силе; под
   * ней — друг и быстрый бой с ботом; ещё ниже — задания, турниры и режимы.
   * @returns {{playY: number, playH: number}} центр и высота главной кнопки
   */
  _rootActions(tabH, tutorial) {
    const W = this.W, cx = W / 2;
    const portrait = this.portrait;
    const bottom = this.bottomY(0);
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
    return { playY, playH };
  }

  /**
   * Строки над главной кнопкой, снизу вверх: «Путь новичка», «Вернуться в
   * бой», «Твой ход в дуэли». areaBottom — их нижний край.
   * @returns {number} верх самой верхней строки (низ места под бойца)
   */
  _rootStrips(areaBottom, tutorial) {
    const W = this.W, cx = W / 2;
    // «Путь новичка» — пока не пройден: дуэль, рейтинг, скины. До обучения —
    // ничего: только «Играть»
    const path = tutorial ? null : pathState({ duelsLive: this.duelsLive ?? 0, pastTutorial: true });
    if (path) areaBottom = this._pathRow(cx, areaBottom - 16, Math.min(W - 48, 600), path) - 22;
    // Партия оборвалась (Telegram перезапустился, погас экран), а мы
    // открылись без ссылки: предлагаем вернуться, пока соперник ждёт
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
    // Дуэль ждёт твоего хода — строкой над главной кнопкой, в один тап.
    // Видна и новичку: он принял вызов друга и ждёт хода соперника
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
    return areaBottom;
  }

  /**
   * Середина экрана между шапкой и строками: плашка сезона, боец в надетом
   * скине (тап — к скинам), лента событий над ним и коробка, если есть.
   */
  _rootHero(coinY, areaBottom, tutorial) {
    const W = this.W, cx = W / 2;
    // Сезон — плашкой под шапкой: сколько осталось и где ты. Тап — в рейтинг
    let areaTop = coinY + 40;
    if (!tutorial && loggedIn()) {
      this._seasonCard(cx, coinY + 78, Math.min(W - 40, 620));
      areaTop = coinY + 126;
    }
    const areaH = areaBottom - areaTop;
    const sheet = this._skinSheet(equippedSkin().id);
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

      // Коробка у ног бойца, если есть неоткрытая: она подпрыгивает, чтобы
      // её заметили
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
}
