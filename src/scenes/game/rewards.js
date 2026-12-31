/**
 * Строки и карточки наград на экране итога: нокауты, достижения, задания
 * дня, «Башня дня», звёзды «Подъёма» и испытаний, опыт и новый уровень,
 * следующая цель. Каждый _xxxResult возвращает строки для экрана итога и
 * сам начисляет то, что положено (монеты, коробки, звёзды).
 *
 * Кто зовёт: Result.onGameOver. Русские строки — ключи перевода (i18n/en.js).
 */
import { CFG, DEPTH } from '../../config.js';
import { ASCENT_BY_ID, ascentStarsFor, ascentStarTurns } from '../../campaign/ascent.js';
import { CHALLENGE_BY_ID, starsFor } from '../../campaign/challenges.js';
import { item as cosItem } from '../../core/cosmetics.js';
import { koSummary } from '../../core/knockouts.js';
import { COS_LABEL } from '../../core/levels.js';
import { plural } from '../../core/nextgoal.js';
import { submitDailyTower, trackStep } from '../../net/server.js';
import { saveAscentStars } from '../../platform/ascent.js';
import { saveChallenge } from '../../platform/challenges.js';
import { grantCoins } from '../../platform/daily.js';
import { recordDailyTower } from '../../platform/dailytower.js';
import { currentGoal } from '../../platform/nextgoal.js';
import { LESSON_COUNT, claimTutorialBox, markLesson, markTutorialDone } from '../../platform/onboard.js';
import { grantBoxes } from '../../platform/skins.js';
import { haptic } from '../../platform/telegram.js';
import { TOP_H } from '../../ui/Hud.js';
import { font, UI } from '../../ui/theme.js';

export const Rewards = {
  /** Строка итога «Победа: 1 добил ты · 1 утонул» — под заголовком. */
  _koResult(winner, y) {
    if (!this._vsOpponent || winner < 0) return;
    const text = koSummary(this.kos, { won: winner === this.myTeamIndex, myTeam: this.myTeamIndex, boss: this.match.mode === 'story' && this.match.boss
      ? (this.monsters.find((m) => m.def.boss)?.name ?? true) : Boolean(this.match.boss) });
    if (!text) return;
    const t = this.rig.ui(this.add.text(CFG.VIEW_W / 2, y, text, font(21, 800, '#e8f0ff'))
      .setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.HUD + 11).setStroke('#10131a', 5)
      .setAlpha(0));
    if (t.width > 624) t.setScale(624 / t.width);
    this.tweens.add({ targets: t, alpha: 1, duration: 300, delay: 450 });
    this.gameOverUi?.push(t);
  },

  /**
   * Достижения за бой на экране итога: значок, название, награда. В
   * портрете — над итогом под лентой, в ландшафте — колонкой слева от
   * кнопок: в середине и так звёзды, монеты и заголовок.
   */
  _achResult() {
    const list = this.achGot;
    if (!list.length) return;
    this.time.delayedCall(350, () => this.fx.sound('achievement'));
    const W = CFG.VIEW_W, H = CFG.VIEW_H;
    const portrait = H > W;
    const cw = portrait ? Math.min(W - 80, 520) : Math.min(420, W / 2 - 380);
    if (cw < 240) return;
    const x0 = portrait ? (W - cw) / 2 : 24 + (CFG.CORNER || 0);
    let y = portrait ? TOP_H + 90 : H / 2 - 170;
    this._achBox = { x: x0, y, cw };
    const ui = (o, d = 13) => {
      o.stick = 'ach';
      this.rig.ui(o.setScrollFactor(0).setDepth(DEPTH.HUD + d));
      this.gameOverUi?.push(o);
      return o;
    };
    ui(this.add.text(x0 + cw / 2, y, '🏅 Достижения за бой', font(22, 800, '#ffe27a'))
      .setOrigin(0.5, 0).setStroke('#10131a', 5));
    y += 40;
    const rh = 62, shown = list.slice(0, 4);
    shown.forEach((a, i) => {
      const parts = [];
      const g = ui(this.add.graphics());
      g.fillStyle(0x1c1440, 0.94).fillRoundedRect(x0, y, cw, rh - 8, 16);
      g.lineStyle(2, 0xffc247, 0.8).strokeRoundedRect(x0, y, cw, rh - 8, 16);
      parts.push(g);
      const key = `emoji_${a.icon}`;
      if (this.textures.exists(key)) parts.push(ui(this.add.image(x0 + 32, y + (rh - 8) / 2, key).setScale(38 / 128), 14));
      parts.push(ui(this.add.text(x0 + 60, y + 15, a.title, font(20, 800, UI.text)).setOrigin(0, 0.5), 14));
      const reward = [a.coins ? `+${a.coins} монет` : '', a.boxes ? 'коробка со скином' : ''].filter(Boolean).join(' · ');
      parts.push(ui(this.add.text(x0 + 60, y + 38, reward, font(15, 700, '#8ef0a0')).setOrigin(0, 0.5), 14));
      for (const o of parts) o.setAlpha(0);
      this.tweens.add({ targets: parts, alpha: 1, duration: 260, delay: 350 + i * 160 });
      y += rh;
    });
    if (list.length > shown.length) {
      ui(this.add.text(x0 + cw / 2, y, `и ещё ${list.length - shown.length} — в меню, «Достижения»`,
        font(16, 700, UI.textDim)).setOrigin(0.5, 0));
    }
  },

  /** Повернули экран: куда сдвинуть список достижений (result.js _moveResult). */
  _achMove() {
    const b = this._achBox;
    if (!b) return { dx: 0, dy: 0, fits: true };
    const W = CFG.VIEW_W, H = CFG.VIEW_H, portrait = H > W;
    const x = portrait ? (W - b.cw) / 2 : 24 + (CFG.CORNER || 0);
    const y = portrait ? TOP_H + 90 : H / 2 - 170;
    const move = { dx: x - b.x, dy: y - b.y, fits: portrait || b.cw <= W / 2 - 356 };
    b.x = x; b.y = y;
    return move;
  },

  /**
   * Башня дня: монеты за первую победу дня, серия дней и карточка итога
   * «Башня дня · 4 хода · 3-е место из 27» — над заголовком, место
   * приходит с сервера. Кнопки «Поделиться» и «Ещё попытка» — в общем ряду.
   */
  _dailyResult(won) {
    const day = this.match.day;
    const hp = this.worms.filter((w) => w.team === this.myTeamIndex && w.alive).reduce((a, w) => a + w.health, 0);
    const res = recordDailyTower(won, day);
    const turns = `${this.myTurns} ${plural(this.myTurns, ['ход', 'хода', 'ходов'])}`;
    this._daily = { won, turns, place: null, players: null };
    const W = CFG.VIEW_W, cx = W / 2, y = CFG.VIEW_H / 2 - 168;
    const cw = Math.min(W - 40, 560), ch = 96;
    const ui = (o, d = 11) => { this.rig.ui(o.setScrollFactor(0).setDepth(DEPTH.HUD + d)); this.gameOverUi?.push(o); return o; };
    const g = ui(this.add.graphics());
    g.fillStyle(0x10131a, 0.9).fillRoundedRect(cx - cw / 2, y - ch / 2, cw, ch, 20);
    g.lineStyle(3, 0xffd23f, 0.85).strokeRoundedRect(cx - cw / 2, y - ch / 2, cw, ch, 20);
    const head = won ? `Башня дня · ${turns}` : 'Башня дня не взята';
    const t = ui(this.add.text(cx, y - 18, `${head} · отправляю…`, font(22, 800, '#ffe27a')).setOrigin(0.5));
    const extra = [];
    if (res.coins) extra.push(`+${res.coins} монет за первую победу дня`);
    if (res.streak) extra.push(`серия: ${res.streak} ${plural(res.streak, ['день', 'дня', 'дней'])}`);
    if (res.bonus) extra.push(`+${res.bonus} монет за серию`);
    if (!won) extra.push('серия держится, пока башня берётся каждый день');
    const t2 = ui(this.add.text(cx, y + 20, extra.join(' · '), font(17, 700, res.bonus ? '#8ef0a0' : UI.textDim)).setOrigin(0.5));
    for (const o of [t, t2]) if (o.width > cw - 24) o.setScale((cw - 24) / o.width);
    submitDailyTower({ day, won, turns: this.myTurns, hp }).then((r) => {
      if (!t.active) return;
      if (!r?.me) { t.setText(`${head} · без сервера не в таблице`); return; }
      this._daily.place = r.me.place;
      this._daily.players = r.players;
      // Таблица хранит лучшую попытку: место — её, а не этой
      t.setText(`${head} · ${r.me.place}-е место из ${r.players}${r.accepted ? '' : ' (лучшая — прежняя)'}`);
      if (t.width > cw - 24) t.setScale((cw - 24) / t.width);
    });
  },

  /**
   * Звёзды боя «Подъёма» — как у испытаний, над заголовком: ★ победа,
   * ★★ за N своих ходов, ★★★ — ещё и без потерь бойцов. Монеты — за новые.
   * @returns {number} сколько звёзд добыто впервые
   */
  _ascentResult(won) {
    const m = ASCENT_BY_ID[this.match.ascentId];
    if (!m) return 0;
    const lost = this.worms.some((w) => w.team === this.myTeamIndex && !w.alive);
    const stars = ascentStarsFor(m, { won, myTurns: this.myTurns, lost });
    const res = saveAscentStars(m.id, stars);
    if (res.coins) grantCoins(res.coins);
    const y = CFG.VIEW_H / 2 - 210;
    for (let i = 0; i < 3; i++) {
      const on = i < stars;
      const t = this.rig.ui(this.add.text(CFG.VIEW_W / 2 + (i - 1) * 74, y, '★',
        font(64, 800, on ? '#ffd23f' : '#3a4052')).setOrigin(0.5).setScrollFactor(0)
        .setDepth(DEPTH.HUD + 11).setStroke('#10131a', 6).setScale(on ? 0.2 : 1));
      if (on) this.tweens.add({ targets: t, scale: 1, duration: 320, delay: 300 + i * 260, ease: 'Back.easeOut' });
      this.gameOverUi?.push(t);
    }
    const turns = ascentStarTurns(m);
    const hint = !won ? 'попробуй ещё раз'
      : stars === 1 ? `★★ — победи за ${turns} ${plural(turns, ['свой ход', 'своих хода', 'своих ходов'])}`
        : stars === 2 ? '★★★ — ещё и не потеряв ни одного бойца' : 'идеально!';
    const line = res.coins ? `${hint} · +${res.coins} монет за новые звёзды` : hint;
    const t = this.rig.ui(this.add.text(CFG.VIEW_W / 2, y + 52, line, font(19, 800, '#ffe27a'))
      .setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.HUD + 11).setStroke('#10131a', 5)
      .setWordWrapWidth(CFG.VIEW_W - 40).setAlign('center'));
    this.gameOverUi?.push(t);
    return res.gained;
  },

  /** Звёзды испытания на экране итога. @returns {number} сколько звёзд добыто впервые */
  _challengeResult(won) {
    const c = CHALLENGE_BY_ID[this.match.challengeId];
    if (!c) return 0;
    const mine = this.worms.filter((w) => w.team === this.myTeamIndex);
    const hpLost = mine.reduce((a, w) => a + (CFG.MAX_HEALTH - (w.alive ? w.health : 0)), 0);
    const stars = starsFor(c, { won, myTurns: this.myTurns, hpLost });
    const res = saveChallenge(c.id, stars);
    if (c.id === 'first' && stars > 0 && (!this.match.tutorial || !this.coachLessons || this.match.lesson >= LESSON_COUNT)) {
      trackStep('tutorial_done', { once: true });
    }
    if (res.coins) grantCoins(res.coins);
    // Выше строки монет за бой (она на -96), чтобы не наезжали
    const y = CFG.VIEW_H / 2 - 210;
    for (let i = 0; i < 3; i++) {
      const on = i < stars;
      const t = this.rig.ui(this.add.text(CFG.VIEW_W / 2 + (i - 1) * 74, y, '★',
        font(64, 800, on ? '#ffd23f' : '#3a4052')).setOrigin(0.5).setScrollFactor(0)
        .setDepth(DEPTH.HUD + 11).setStroke('#10131a', 6).setScale(on ? 0.2 : 1));
      if (on) this.tweens.add({ targets: t, scale: 1, duration: 320, delay: 300 + i * 260, ease: 'Back.easeOut' });
      this.gameOverUi?.push(t);
    }
    const hint = won
      ? (stars < 3 ? (stars < 2 ? `★★ — победи за ${c.stars.turns} ${plural(c.stars.turns, ['ход', 'хода', 'ходов'])}` : '★★★ — ещё и без потерь здоровья') : 'идеально!')
      : 'попробуй ещё раз';
    const line = res.coins ? `${hint} · +${res.coins} монет за новые звёзды` : hint;
    const t = this.rig.ui(this.add.text(CFG.VIEW_W / 2, y + 52, line, font(19, 800, '#ffe27a'))
      .setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.HUD + 11).setStroke('#10131a', 5)
      .setWordWrapWidth(CFG.VIEW_W - 40).setAlign('center'));
    this.gameOverUi?.push(t);
    // Уроки: добил раньше третьего — продолжить со следующего; третий (или
    // обучение одним боем, без тренера) — обучение пройдено
    const moreLessons = this.coachLessons && (this.match.lesson ?? 1) < LESSON_COUNT;
    if (won && this.match.tutorial) {
      if (moreLessons) markLesson((this.match.lesson ?? 1) + 1);
      else markTutorialDone();
    }
    // Обучение пройдено — подарок: коробка со скином, её ждут в меню
    if (won && this.match.tutorial && !moreLessons && claimTutorialBox()) {
      grantBoxes(1);
      // Между строкой про звёзды (y + 52) и монетами за бой (на -96) — не внахлёст
      const gift = this.rig.ui(this.add.text(CFG.VIEW_W / 2, y + 84, '🎁 Подарок за обучение: коробка со скином',
        font(19, 900, '#8ef0a0')).setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.HUD + 11).setStroke('#10131a', 5)
        .setScale(0.3));
      this.tweens.add({ targets: gift, scale: 1, duration: 380, delay: 1100, ease: 'Back.easeOut' });
      this.gameOverUi?.push(gift);
    }
    return res.gained;
  },

  /**
   * Опыт на экране итога: «Ур. 5», полоса и «+N опыта» — полосой внизу
   * экрана. Она ложится поверх кнопок боя (джойстик, «огонь», оружие): бой
   * кончился, а полоса так никому не мешает и не лезет в середину, где
   * заголовок, звёзды и кнопки итога. Полоса доливается на глазах; взят
   * уровень — она добегает до конца, номер подпрыгивает, а над кнопками
   * итога на пару секунд встаёт карточка с подарком.
   */
  _xpResult(gain) {
    if (!gain?.xp) return;
    const W = CFG.VIEW_W, H = CFG.VIEW_H, cx = W / 2;
    // В портрете джойстик и «огонь» выше — полоса закрывает их целиком
    const fh = H > W ? 210 : 104, y = H - fh / 2 - 6;
    const bw = Math.min(340, W - 380), bh = 16;
    const left = cx - bw / 2 + 10;
    const ui = (o, d = 32) => {
      o.stick = 'xp';
      this.rig.ui(o.setScrollFactor(0).setDepth(DEPTH.HUD + d));
      this.gameOverUi?.push(o);
      return o;
    };
    // Подложка до самого низа (и под рамку безопасной области); ловит тапы,
    // чтобы под ней ничего не нажималось
    ui(this.add.rectangle(0, H - fh, W, fh + 400, 0x0b1018, 0.94).setOrigin(0, 0), 31).setInteractive();
    ui(this.add.rectangle(0, H - fh, W, 2, 0xffc247, 0.35).setOrigin(0, 0), 31);
    const by = y - 10;
    const lvl = ui(this.add.text(left - 16, by, `Ур. ${gain.before.level}`, font(26, 900, '#ffe27a'))
      .setOrigin(1, 0.5).setStroke('#10131a', 5));
    ui(this.add.rectangle(left, by, bw, bh, 0x0b1220, 0.9).setOrigin(0, 0.5).setStrokeStyle(2, 0xffc247, 0.55));
    const fill = ui(this.add.rectangle(left, by, Math.max(4, bw * gain.before.progress), bh - 4, 0xffc247)
      .setOrigin(0, 0.5));
    const plus = ui(this.add.text(left + bw + 16, by, `+${gain.xp} опыта`, font(23, 800, '#8fe3ff'))
      .setOrigin(0, 0.5).setStroke('#10131a', 5).setScale(0.4));
    const toNext = (st) => `до ур. ${st.level + 1} ещё ${st.need - st.into}`;
    const note = ui(this.add.text(left + bw / 2, by + 16, toNext(gain.before), font(16, 700, UI.textDim))
      .setOrigin(0.5, 0));
    // Что дальше — строкой под полосой: тяга в следующий бой
    this._goalResult(cx, by + (H > W ? 62 : 44), ui);
    this.tweens.add({ targets: plus, scale: 1, duration: 320, delay: 600, ease: 'Back.easeOut' });

    const to = (k, onComplete) => this.tweens.add({
      targets: fill, width: Math.max(4, bw * k), duration: 700, ease: 'Cubic.easeOut', onComplete,
    });
    this.time.delayedCall(800, () => {
      if (!fill.active) return;
      if (!gain.rewards.length) { to(gain.after.progress, () => note.active && note.setText(toNext(gain.after))); return; }
      to(1, () => {
        if (!fill.active) return;
        lvl.setText(`Ур. ${gain.after.level}`);
        this.tweens.add({ targets: lvl, scale: { from: 1.8, to: 1 }, duration: 420, ease: 'Back.easeOut' });
        fill.width = 4;
        to(gain.after.progress);
        note.setText(toNext(gain.after));
        this._levelUpCard(gain);
      });
    });
  },

  /**
   * Высота детали полосы опыта после поворота: в портрете полоса выше
   * (210 против 104), и строки в ней стоят просторнее — числа из _xpResult.
   */
  _xpY(o, h0, h1, port0, port1) {
    const panel = (p) => (p ? 210 : 104);
    const bar = (p) => panel(p) / 2 + 16;
    const goal = (p) => (p ? 62 : 44);
    if (o.y <= h0 - panel(port0)) return h1 - panel(port1);
    let k = o.y - (h0 - bar(port0));
    if (k >= goal(port0) - 1) k += goal(port1) - goal(port0);
    return h1 - bar(port1) + k;
  },

  /**
   * «Что дальше»: одна ближайшая цель (core/nextgoal.js) с полоской
   * прогресса. Ведёт в меню (задания, коробки, дорога наград) — строка
   * нажимается; цель «просто сыграй» нажимать незачем, для неё есть «Ещё раз».
   */
  _goalResult(cx, y, ui) {
    if (this.match.tutorial) return;
    const goal = currentGoal();
    if (!goal) return;
    const menu = { tasks: 'tasks', skins: 'skins', road: 'road', achievements: 'achievements' }[goal.action];
    const t = ui(this.add.text(cx, y, `🎯 ${goal.text}${menu ? ' ›' : ''}`, font(19, 800, menu ? '#8ef0a0' : '#ffe9c2'))
      .setOrigin(0.5).setStroke('#10131a', 5));
    if (t.width > CFG.VIEW_W - 40) t.setScale((CFG.VIEW_W - 40) / t.width);
    const bw = Math.min(t.displayWidth, 320);
    ui(this.add.rectangle(cx - bw / 2, y + 17, bw, 5, 0x0b1220, 0.9).setOrigin(0, 0.5));
    ui(this.add.rectangle(cx - bw / 2, y + 17, Math.max(3, bw * Math.min(1, goal.progress)), 5, 0x8ef0a0).setOrigin(0, 0.5));
    if (!menu) return;
    t.setInteractive({ useHandCursor: true });
    t.on('pointerup', () => this.toMenu(menu));
    (this.overButtons ??= {}).goal = { x: cx, y, text: t };
  },

  /** Что в подарке — одной строкой: «+150 монет · коробка со скином». */
  _rewardText(rewards) {
    const coins = rewards.reduce((a, r) => a + r.coins, 0);
    const boxes = rewards.reduce((a, r) => a + r.boxes, 0);
    const parts = [];
    if (coins) parts.push(`+${coins} монет`);
    if (boxes) parts.push(boxes > 1 ? `коробки со скином ×${boxes}` : 'коробка со скином');
    for (const r of rewards) {
      if (r.cos) parts.push(`${COS_LABEL[r.cos.kind]} «${cosItem(r.cos.kind, r.cos.id)?.name}»`);
    }
    return parts.join(' · ');
  },

  /** Новый уровень: карточка с подарком над кнопками итога, конфетти, вибрация. */
  _levelUpCard(gain) {
    const W = CFG.VIEW_W, H = CFG.VIEW_H, cx = W / 2;
    const cw = Math.min(W - 40, 560), ch = 220;
    const cy = H / 2 - 112;
    const top = cy - ch / 2;
    const items = [];
    const add = (o) => {
      this.rig.ui(o.setScrollFactor(0).setDepth(DEPTH.HUD + 14));
      items.push(o);
      this.gameOverUi?.push(o);
      return o;
    };
    const card = add(this.add.graphics());
    card.fillStyle(0x1c1440, 0.96).fillRoundedRect(cx - cw / 2, top, cw, ch, 26);
    card.lineStyle(4, 0xffc247, 0.9).strokeRoundedRect(cx - cw / 2, top, cw, ch, 26);
    add(this.add.text(cx, top + 34, 'Новый уровень!', font(24, 800, '#ffe9c2')).setOrigin(0.5));
    add(this.add.text(cx, top + 92, `Уровень ${gain.after.level}`, font(52, 900, '#ffe27a'))
      .setOrigin(0.5).setStroke('#5a2a08', 7));
    const boxes = gain.rewards.some((r) => r.boxes);
    const boxKey = this.textures.exists('ui_ic_box') ? 'ui_ic_box' : 'shot_crate_weapon';
    const icon = boxes && this.textures.exists(boxKey) ? boxKey
      : this.textures.exists('menu-coin') && gain.rewards.some((r) => r.coins) ? 'menu-coin' : null;
    const line = add(this.add.text(cx, top + 166, `${icon ? '' : '🎁 '}${this._rewardText(gain.rewards)}`, font(23, 800, '#8ef0a0'))
      .setOrigin(0.5).setStroke('#10131a', 5).setWordWrapWidth(cw - (icon ? 110 : 40)).setAlign('center'));
    if (icon) {
      const img = add(this.add.image(cx - line.width / 2 - 30, top + 166, icon));
      img.setScale(Math.min(46 / img.width, 46 / img.height));
      line.setX(cx + 22);
      img.setX(line.x - line.width / 2 - 30);
    }
    // Вся карточка — из центра, с перехлёстом: это главный момент экрана
    const pivot = { k: 0.2 };
    const place = () => {
      for (const o of items) {
        if (!o.active) continue;
        o.__base ??= { x: o.x, y: o.y, s: o.scale };
        o.setScale(o.__base.s * pivot.k);
        o.setPosition(cx + (o.__base.x - cx) * pivot.k, cy + (o.__base.y - cy) * pivot.k);
      }
    };
    place();
    this.tweens.add({ targets: pivot, k: 1, duration: 460, ease: 'Back.easeOut', onUpdate: place });
    this.fx.confetti();
    this.fx.sound('levelUp');
    haptic('win');
    // Карточка уходит сама: экран итога под ней нужен целиком
    this.time.delayedCall(3200, () => {
      this.tweens.add({ targets: items.filter((o) => o.active), alpha: 0, duration: 450 });
    });
  },
};
