/**
 * Сцена для оружия COMPAT 8 (weapons/novel.js): то, что переживает ход или
 * действует в начале чужого хода.
 *
 *   метки «Маяка» (scene.marks) — в конце каждого хода стареют на ход
 *     (на плывущем островке метка едет с ним — m.isle, m.rel; isleAt)
 *     (_tickMarks из combat.tickHazards); дошли до нуля — с неба падает
 *     снаряд (BeaconWeapon.strike);
 *   лёд «Ледышки» (worm.iced) — замёрзший пропускает свой следующий ход:
 *     _iceStep (кадр GameScene.update) кончает его ход у того, кто ход ведёт;
 *   насыпь «Кома земли» — buildEarth: круг земли, запись {x, y, r, f: 1} в
 *     журналы взрывов (её повторяет net/protocol.applyState), бойцы в насыпи
 *     поднимаются наверх.
 * Снимок (net/protocol captureState/applyState) зовёт captureNovel /
 * applyNovel: метки и лёд едут в поле novel. В свёртку (net/hash.js, формат
 * заморожен) они не идут — сверяются по следствиям (здоровье, очередь).
 *
 * Кто зовёт: weapons/novel.js (addMark, buildEarth), combat.tickHazards
 * (_tickMarks), GameScene.update (_novelStep), net/protocol.js
 * (captureNovel, applyNovel), тесты (tests/weapons/novel.mjs).
 *
 * ДЕТЕРМИНИЗМ: координаты меток и насыпи — целые; ГПСЧ не тратится.
 * Лёд и удар метки считает только тот, кто ведёт ход (как газ и огонь):
 * при показе чужого хода (replaying, trackShow) — молчат, итог — снимком.
 */
import { CFG, DEPTH } from '../../config.js';
import { STATE } from '../../core/TurnManager.js';
import { WEAPONS_BY_ID } from '../../weapons/index.js';
import { font } from '../../ui/theme.js';
import { animSprite } from '../../core/assets.js';

export const Novel = {
  /** Метка «Маяка»: через turns концов хода сюда упадёт удар. on — боец, к которому прицепилась (ходит с ним). */
  addMark(x, y, owner, weaponId, turns, on = null) {
    this.marks ??= [];
    const m = { x: Math.round(x), y: Math.round(y), owner: owner ?? null, weapon: weaponId, turns, alive: true };
    // На плывущем островке — едет с ним (affixes/isles.js onIsleMove): удар
    // туда, где метка нарисована. Снимок хранит x, applyNovel узнаёт островок заново
    m.on = on;
    const k = on ? -1 : this.terrain?.isleAt?.(m.x, m.y) ?? -1;
    if (k >= 0) { m.isle = k; m.rel = m.x - this.terrain.isles[k].bx - this.terrain.isles[k].ox; }
    this._markView(m);
    this.marks.push(m);
    return m;
  },

  /** Метка на бойце — там, где он сейчас; погиб — остаётся, где стоял. */
  _followMark(m) {
    if (!m.on) return;
    if (!m.on.alive || m.on.down) { m.on = null; return; }
    m.x = Math.round(m.on.x); m.y = Math.round(m.on.y);
  },

  /** Картинка метки: мигающий прицел на земле и цифра «сколько ходов». */
  _markView(m) {
    if (!this.add) return;
    const g = this.rig.world(this.add.graphics().setDepth(DEPTH.FX - 1));
    const label = this.rig.world(this.add.text(m.x, m.y - 46, '', font(18, 900, '#ffdf6e')).setOrigin(0.5).setDepth(DEPTH.FX - 1));
    label.setStroke('#3a0d0d', 5);
    // Сам маяк — рисованный, мигает лампой и шлёт волны (anim_beacon); нет — только прицел
    const a = animSprite(this, 'anim_beacon', m.x, m.y + 2, { size: 40 });
    const spr = a ? this.rig.world(a.setOrigin(0.5, 1).setDepth(DEPTH.FX - 1)) : null;
    m.view = { g, label, spr };
    this._drawMark(m, 0);
  },

  _drawMark(m, t) {
    const v = m.view;
    if (!v) return;
    const pulse = 0.55 + 0.45 * Math.abs(Math.sin(t * 3));
    const r = 26;
    v.g.clear();
    v.g.lineStyle(3, 0xff4a3a, pulse);
    v.g.strokeCircle(m.x, m.y - 4, r);
    v.g.strokeCircle(m.x, m.y - 4, r * 0.45);
    v.g.lineBetween(m.x - r - 8, m.y - 4, m.x - r * 0.6, m.y - 4);
    v.g.lineBetween(m.x + r * 0.6, m.y - 4, m.x + r + 8, m.y - 4);
    v.g.lineBetween(m.x, m.y - 4 - r - 8, m.x, m.y - 4 - r * 0.6);
    // Луч в небо: метку видно и с другого этажа
    v.g.lineStyle(2, 0xff4a3a, 0.22 * pulse);
    v.g.lineBetween(m.x, m.y - 4 - r, m.x, m.y - 420);
    v.label.setText(m.turns <= 1 ? '!' : String(m.turns - 1));
    v.label.setPosition(m.x, m.y - (m.on ? 74 : 46));   // метка на плывущем островке едет
    v.spr?.setPosition(m.x, m.y + 2 - (m.on ? CFG.WORM_H - 4 : 0));   // на бойце — у него на макушке
  },

  _dropMark(m) {
    m.alive = false;
    m.view?.g.destroy();
    m.view?.label.destroy();
    m.view?.spr?.destroy();
    m.view = null;
  },

  /**
   * Конец хода (combat.tickHazards): метки стареют; дошла до нуля — удар с
   * неба (снаряд в scene.projectiles, ход ждёт, пока он долетит).
   * @returns {number} сколько ударов началось
   */
  _tickMarks() {
    if (!this.marks?.length) return 0;
    let n = 0;
    for (const m of this.marks) {
      if (!m.alive) continue;
      this._followMark(m);
      m.turns--;
      if (m.turns > 0) { this._drawMark(m, 0); continue; }
      const w = WEAPONS_BY_ID[m.weapon];
      const shots = w?.strike?.(this, m) ?? [];
      if (shots.length) {      // только вид и звук: луч с неба в метку
        this.fx?.flare?.(m.x, m.y, 'strike', 1);
        this.fx?.sound('skyStrike');
      }
      this.projectiles.push(...shots);
      this._dropMark(m);
      n += shots.length;
    }
    this.marks = this.marks.filter((m) => m.alive);
    return n;
  },

  /**
   * Насыпать круг земли радиуса r (Ком земли): земля, запись в журналы
   * хода и партии (f: 1 — насыпь, а не воронка), бойцы, оказавшиеся в
   * насыпи, — наверх до свободного места (не выше lift px, иначе как есть).
   */
  buildEarth(x, y, r, lift = 2 * r + CFG.WORM_H) {
    const ix = Math.round(x), iy = Math.round(y);
    if (!this.replaying) {
      this.explosionLog.push({ x: ix, y: iy, r, f: 1 });
      this.explosionHistory.push({ x: ix, y: iy, r, f: 1 });
    }
    this.terrain.fillCircle(ix, iy, r);
    for (const w of this.worms) {
      if (!w.alive || w.down || w.bodyClear(w.x, w.y)) continue;
      let k = 1;
      while (k <= lift && !w.bodyClear(w.x, w.y - k)) k++;
      if (k > lift) continue;
      w.y -= k;
      w.vx = 0; w.vy = 0;
      w.hang = null; w.zip = null;
      w.grounded = w.supported(w.x, w.y);
      w.fallStartY = w.y;
    }
    // Ящики и мины в насыпи — тоже наверх, чтобы не пропали в земле
    for (const o of [...(this.crates ?? []), ...(this.mines ?? [])]) {
      if (!o.alive) continue;
      let k = 0;
      while (k <= lift && this.terrain.solidAt(o.x, o.y - k)) k++;
      if (k > 0 && k <= lift) o.y -= k;
    }
  },

  /**
   * Кадр (GameScene.update): метки мигают; лёд — у того, кто ведёт ход:
   * замёрзший пропускает ход (как снежок йети, game/turn.js onTurnBegin,
   * но и по сети: там ход принимают forceTurn, мимо onTurnBegin).
   */
  _novelStep() {
    if (this.marks?.length) {
      const t = (this.time?.now ?? 0) / 1000;
      for (const m of this.marks) { this._followMark(m); this._drawMark(m, t); }
    }
    this._iceStep();
  },

  _iceStep() {
    const t = this.turn;
    const w = t?.activeWorm;
    if (!w?.iced || !w.alive || t.state !== STATE.AIM) return;
    if (this.replaying || this.trackShow || this.fastForward || this.waitingPeer || this.unsyncedPeer) return;
    if (this.landing?.() || this.awaitingPeer?.()) return;
    const net = this.net;
    if (net?.connected && ((net.isDuel && !net.ready) || (net.recTeam ?? net.myTeam) !== t.currentTeam)) return;
    w.iced = false;
    w.skipping = true;
    this.fx.flare(w.x, w.centerY, 'ice', 1);
    this.fx.sound('iceBreak');
    this.fx.banner('Лёд — ход пропущен', '#9fd8ff', 1300);
    const turn = t.turnNumber;
    this.time.delayedCall(1100, () => {
      w.skipping = false;
      if (t.turnNumber === turn && t.state === STATE.AIM) t.endTurn();
    });
  },

  /** Для снимка: метки и лёд (поле novel; нет ни того ни другого — null). */
  captureNovel() {
    for (const m of this.marks ?? []) this._followMark(m);
    const marks = (this.marks ?? []).filter((m) => m.alive).map((m) => ({
      x: m.x, y: m.y, turns: m.turns, w: m.weapon, owner: this.worms.indexOf(m.owner),
      ...(m.on?.alive ? { on: this.worms.indexOf(m.on) } : null),
    }));
    const iced = [];
    this.worms.forEach((w, i) => { if (w.alive && w.iced) iced.push(i); });
    return marks.length || iced.length ? { marks, iced } : null;
  },

  /** Привести метки и лёд к снимку (net/protocol.applyState). n — поле novel или нет его. */
  applyNovel(n) {
    for (const m of this.marks ?? []) this._dropMark(m);
    this.marks = [];
    for (const m of n?.marks ?? []) {
      if (!WEAPONS_BY_ID[m.w]) continue;
      const on = Number.isInteger(m.on) ? this.worms[m.on] : null;
      this.addMark(m.x, m.y, this.worms[m.owner] ?? null, m.w, m.turns, on?.alive ? on : null);
    }
    const iced = new Set(n?.iced ?? []);
    this.worms.forEach((w, i) => { w.iced = iced.has(i); });
  },
};
