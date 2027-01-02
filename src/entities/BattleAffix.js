import { CFG, DEPTH } from '../config.js';
import { has, fitScale } from '../core/assets.js';
import { BATTLE_AFFIXES, AFFIX_SALT } from '../core/battleAffix.js';
import { subRng } from '../core/rng.js';
import { font, UI } from '../ui/theme.js';
import { TOP_H } from '../ui/hud/layout.js';
import { Affixes } from './Affixes.js';
import { IMPLS } from './affixes/index.js';

/**
 * Аффикс боя на сцене: одно особое правило обычного боя (выбор —
 * core/battleAffix.js, создаёт game/setup.js _buildBattleAffix). Сам класс
 * — общая часть: карточка в начале боя, значок в HUD (тап — та же
 * строка), отложенные удары с метками («планы»), снимок и хуки сцены.
 * Что делает каждый аффикс — его объект в entities/affixes/<id>.js
 * (реестр — affixes/index.js), методы которого зовутся отсюда:
 *   setup(ba)              — после расстановки бойцов, до первого хода;
 *   turnStart(ba, n)       — начало хода n у ОБОИХ клиентов (beginTurnRandom:
 *                            и _activate, и forceTurn); поток хода не трогать;
 *   endTurn(ba, n) → bool  — фаза в конце хода (game/turn.js runMonsters);
 *                            её считает только ходивший — итог едет снимком;
 *   strike(ba, plan)       — созрел отложенный удар (план);
 *   drawPlan(ba, plan)     — метка плана, массив объектов сцены;
 *   capture(ba) / restore(ba, st) — своё состояние в снимке (protocol.js);
 *   blastDamage, crater, wind, danger, frame, destroy — см. методы ниже.
 *
 * СЕТЬ И ДЕТЕРМИНИЗМ. Фаза конца хода идёт у ходившего (зритель в это
 * время ждёт снимка, TurnManager._holding), её взрывы — в журнале хода,
 * бойцы — в снимке, сдвиги островков — записями журнала {isle, ox}
 * (Terrain.moveIsle, net/protocol.applyState). Планы, направление островков
 * — в поле снимка affix (capture/restore); зритель видит метки по снимку.
 * Случайность фазы — свой поток subRng(seed ^ 0xaf1c, n), не поток хода.
 * Math.random — только для картинки.
 *
 * Кто зовёт: game/setup.js (создание, announce), game/turn.js
 * (turnStart через beginTurnRandom, rollWind → wind, runMonsters →
 * endTurn, monstersBusy → busy), game/combat.js (onFire, crater,
 * blastDamage), net/protocol.js (capture/restore), ai/position.js (danger).
 */
export class BattleAffix {
  constructor(scene, id) {
    this.scene = scene;
    this.id = id;
    this.def = BATTLE_AFFIXES[id];
    this.impl = IMPLS[id] ?? {};
    // Метки ⚠️, молния, текстуры комет и сосулек — из аффиксов «Подъёма»
    this.look = new Affixes(scene, [], scene.seed);
    this.plans = [];        // [{k, x, y, left, …}] — отложенные удары
    this.planViews = [];
    this.pending = 0;       // что-то ещё вот-вот случится (снаряд с неба, сдвиг)
    this.views = [];        // постоянные картинки аффикса (источники, стрелки)
    this.data = {};         // своё состояние аффикса (его объект в affixes/)
    this.shot = null;       // {worm, y} — кто и откуда стрелял этим ходом
    this.badge = [];
    this.card = [];
    this._dead = false;
    scene.events.on('update', this._frame, this);
    scene.game.events.on('worms-resize', this._onResize, this);
  }

  get name() { return this.def.name; }
  get tip() { return this.def.tip; }
  get busy() { return this.pending > 0; }

  setup() {
    this.impl.setup?.(this);
    this._drawPlans();
    this._buildBadge();
  }

  // ------------------------------------------------------------ хуки сцены

  /** Начало хода n (у обоих клиентов). */
  turnStart(n) {
    this.shot = null;
    this.impl.turnStart?.(this, n);
  }

  /**
   * Фаза конца хода n — только у ходившего. Сначала зреют планы, потом
   * аффикс делает своё. @returns {boolean} есть ли чего ждать
   */
  endTurn(n) {
    let any = false;
    for (const p of [...this.plans]) {
      p.left -= 1;
      if (p.left > 0) continue;
      this.plans.splice(this.plans.indexOf(p), 1);
      this.impl.strike?.(this, p);
      any = true;
    }
    if (this.impl.endTurn?.(this, n)) any = true;
    this._drawPlans();
    return any;
  }

  /** Отложить удар: метка видна всем, бьёт через круг (каждая команда сходит). */
  plan(p) {
    this.plans.push({ ...p, left: p.left ?? this.teamsAlive() });
  }

  /** Свой поток случайности фазы хода n (не поток хода — его не трогаем). */
  rng(n, salt = 0) {
    return subRng((this.scene.seed ^ AFFIX_SALT) >>> 0, n * 8 + salt);
  }

  teamsAlive() {
    const s = this.scene;
    const teams = new Set(s.worms.filter((w) => w.alive).map((w) => w.team));
    return Math.max(1, teams.size);
  }

  /** Боец выстрелил (game/combat.js fireActiveWorm): откуда — для «Силы высоты». */
  onFire(worm) {
    if (!this.shot || this.shot.worm !== worm) this.shot = { worm, y: Math.round(worm.y) };
  }

  /** Урон взрыва по бойцу w (game/combat.js _blastWorms). quiet — примерка выстрела (ai/pro.js): без плашек. */
  blastDamage(dmg, w, owner, quiet = false) {
    return this.impl.blastDamage ? this.impl.blastDamage(this, dmg, w, owner, quiet) : dmg;
  }

  /** Радиус воронки (game/combat.js explode). */
  crater(r) {
    return this.impl.crater ? this.impl.crater(this, r) : r;
  }

  /** Ветер хода: число или undefined — обычный (game/turn.js rollWind). */
  wind(rng, n) {
    return this.impl.wind?.(this, rng, n);
  }

  /**
   * Чем плохо (больше нуля) или хорошо (меньше) стоять в (x, y) к концу
   * хода — для бота (ai/position.js): метки ударов, источник.
   */
  danger(x, y) {
    let d = 0;
    for (const p of this.plans) {
      const r = p.r ?? 70;
      if (Math.abs(x - p.x) < r && y > (p.top ?? -Infinity) && y < p.y + 60) d += p.harm ?? 30;
    }
    return d + (this.impl.danger?.(this, x, y) ?? 0);
  }

  // ------------------------------------------------------------ снимок

  capture() {
    return {
      id: this.id,
      p: this.plans.map((p) => ({ ...p })),
      ...(this.impl.capture?.(this) ?? {}),
    };
  }

  restore(st) {
    if (!st || st.id !== this.id) return;
    this.plans = (st.p ?? []).map((p) => ({ ...p }));
    this.impl.restore?.(this, st);
    this._drawPlans();
  }

  // ------------------------------------------------------------ вид

  _drawPlans() {
    for (const o of this.planViews) o?.destroy?.();
    this.planViews = [];
    if (this._dead) return;
    for (const p of this.plans) {
      const objs = this.impl.drawPlan ? this.impl.drawPlan(this, p) : this._defaultMark(p);
      this.planViews.push(...(objs ?? []));
    }
  }

  /** Метка ⚠️ и под ней — через сколько ходов. */
  _defaultMark(p) {
    const s = this.scene;
    const m = this.look._mark(p.x, p.y);
    const t = s.rig.world(s.add.text(p.x, p.y + 20, `${p.left}`, font(24, 800, '#ffd166'))
      .setOrigin(0.5).setStroke('#1a0a05', 5).setDepth(DEPTH.FX));
    return [m, t];
  }

  /** Эмодзи в мире (или null). */
  emoji(name, x, y, size, depth = DEPTH.FX) {
    return this.look._emoji(name, x, y, size, depth);
  }

  _frame() {
    if (this._dead || !this.scene.turn) return;
    this.impl.frame?.(this);
  }

  // ---------------------------------------------- карточка и значок в HUD

  /** Карточка в начале боя: что за аффикс и что он значит для тебя. */
  announce(delay = 0) {
    const s = this.scene;
    s.time.delayedCall(delay, () => this.showCard(3200));
  }

  showCard(hold = 3000) {
    const s = this.scene;
    if (this._dead || s.gameOverUi || !s.sys.isActive()) return;
    for (const o of this.card) o.destroy();
    this.card = [];
    s.cardsUntil = Math.max(s.cardsUntil ?? 0, s.time.now + hold + 400);   // подсказки подождут (_tipsTick)
    const W = CFG.VIEW_W, H = CFG.VIEW_H;
    const add = (o, d = 6) => { s.rig.ui(o.setScrollFactor(0).setDepth(DEPTH.HUD + d)); this.card.push(o); return o; };
    const bw = Math.min(W - 24, 440);
    const y = Math.round(H * (H > W ? 0.3 : 0.34));
    const g = add(s.add.graphics(), 5);
    const ik = this._iconKey();
    const icon = ik ? add(s.add.image(W / 2 - bw / 2 + 46, y, ik).setScale(fitScale(s, ik, ik.startsWith('affix_') ? 60 : 52))) : null;
    const tx = W / 2 - bw / 2 + (icon ? 84 : 22);
    const tw = W / 2 + bw / 2 - 18 - tx;
    add(s.add.text(tx, y - 40, 'Аффикс боя', font(16, 800, '#ffe27a')).setOrigin(0, 0));
    add(s.add.text(tx, y - 20, this.def.name, font(26, 800, UI.text)).setOrigin(0, 0));
    const tip = add(s.add.text(tx, y + 14, this.def.tip, { ...font(18, 600, '#dfe6f2'), wordWrap: { width: tw } }).setOrigin(0, 0));
    const bh = Math.max(96, tip.y + tip.height - (y - 52) + 14);
    g.fillStyle(0x10131a, 0.9).fillRoundedRect(W / 2 - bw / 2, y - 52, bw, bh, 18);
    g.lineStyle(3, 0xffd23f, 0.85).strokeRoundedRect(W / 2 - bw / 2, y - 52, bw, bh, 18);
    icon?.setY(y - 52 + bh / 2);
    for (const o of this.card) o.setAlpha(0);
    const parts = this.card.slice();
    s.tweens.add({ targets: parts, alpha: 1, duration: 200 });
    s.tweens.add({ targets: parts, alpha: 0, delay: hold, duration: 400, onComplete: () => parts.forEach((o) => o.destroy()) });
  }

  /** Ключ значка: рисованный affix_<id>, иначе эмодзи def.icon; null — нет ни того ни другого. */
  _iconKey() {
    const s = this.scene;
    if (has(s, `affix_${this.id}`)) return `affix_${this.id}`;
    return has(s, `emoji_${this.def.icon}`) ? `emoji_${this.def.icon}` : null;
  }

  /** Значок аффикса в углу под верхней панелью: тап — карточка снова. */
  _buildBadge() {
    const s = this.scene;
    for (const o of this.badge) o.destroy();
    this.badge = [];
    if (this._dead) return;
    const W = CFG.VIEW_W;
    const hud = s.hud;
    const r = 22;
    const x = W - 14 - r;
    // Под лентой оружия и под карточкой подсказок (Tips) — справа
    const y = Math.round((hud?.stripBottom ?? TOP_H + 4) + 62 + r);
    const add = (o, d = 1) => { s.rig.ui(o.setScrollFactor(0).setDepth(DEPTH.HUD + d)); this.badge.push(o); return o; };
    const g = add(s.add.graphics());
    const ik = this._iconKey();
    // Рисованный значок — сам круглый медальон: под ним только тень, без рамки
    if (ik?.startsWith('affix_')) g.fillStyle(0x10131a, 0.5).fillCircle(x, y + 2, r + 1);
    else {
      g.fillStyle(0x10131a, 0.82).fillCircle(x, y, r);
      g.lineStyle(3, 0xffd23f, 0.9).strokeCircle(x, y, r);
    }
    if (ik) add(s.add.image(x, y, ik).setScale(fitScale(s, ik, ik.startsWith('affix_') ? r * 2 + 4 : 28)), 2);
    else add(s.add.text(x, y, '!', font(22, 800, '#ffd166')).setOrigin(0.5), 2);
    const zone = add(s.add.zone(x - r, y - r, r * 2, r * 2).setOrigin(0, 0).setInteractive(), 3);
    zone.on('pointerdown', () => this.showCard(2600));
    this.badgeRect = { x: x - r, y: y - r, w: r * 2, h: r * 2, round: true };
    hud?.uiRects.push(this.badgeRect);
  }

  /** Поворот экрана: HUD собран заново — значок на новое место. */
  _onResize() {
    this.scene.time.delayedCall(0, () => this._buildBadge());
  }

  destroy() {
    if (this._dead) return;
    this._dead = true;
    this.scene.events.off('update', this._frame, this);
    this.scene.game.events.off('worms-resize', this._onResize, this);
    this.impl.destroy?.(this);
    for (const o of [...this.planViews, ...this.views, ...this.badge, ...this.card]) o?.destroy?.();
    this.planViews = []; this.views = []; this.badge = []; this.card = [];
  }
}
