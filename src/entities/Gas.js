import { CFG, DEPTH } from '../config.js';
import { has, animSprite, fitScale } from '../core/assets.js';
import { gapTo } from '../core/bodies.js';

/** Тяжёлый газ: шаг стекания, px; на сколько шагов растекается при рождении и за ход. */
const FLOW_STEP = 12;
const FLOW_NEW = 6;
const FLOW_TURN = 4;
/** Через какую ступеньку вверх газ не перетекает, px (стена его держит). */
const FLOW_LIP = 4;

/**
 * Облако ядовитого газа.
 *
 * Газ тяжёлый: где лопнула колба, облако оседает к земле и стекает в
 * низину (settle) — в яму, в долину между холмами, к подножию склона;
 * стена и уступ его держат. В конце каждого хода (своего и чужого) травит
 * всех, кто внутри, на damage — GameScene.tickHazards, — чуть сносится
 * ветром и стекает дальше; живёт turns ходов. Как мины и батуты, живёт в
 * списке сцены и едет в снимке партии (x, y): урон и стекание считает
 * только тот, кто ходил, зритель получает итог.
 * ДЕТЕРМИНИЗМ: стекание — по маске земли, целыми координатами, без случайности.
 */
export { FLOW_NEW };

export class GasCloud {
  constructor(scene, x, y, cfg, owner = null) {
    this.scene = scene;
    this.x = x;
    this.y = y;
    this.r = cfg.radius ?? 72;
    this.turns = cfg.turns ?? 3;
    this.dmg = cfg.damage ?? 10;
    this.owner = owner;
    this.alive = true;
    this.t = 0;

    // Несколько ядовитых клубов: рисованная анимация газа (anim_gas, пять
    // клубов не в такт), эмодзи ☁️, перекрашенное в яд, или круги
    this.puffs = [];
    const drawn = has(scene, 'anim_gas');
    const cloud = has(scene, 'emoji_cloud');
    const n = drawn ? 5 : 7;
    for (let i = 0; i < n; i++) {
      const a = (i / (n - 1)) * Math.PI * 2;
      const k = i === 0 ? 0 : 0.55;
      const ox = Math.cos(a) * this.r * k, oy = Math.sin(a) * this.r * k * 0.6;
      const size = this.r * (i === 0 ? 1.2 : 0.85);
      const v = drawn
        ? animSprite(scene, 'anim_gas', x + ox, y + oy, { size: size * 1.1 }).setFlipX(i % 2 === 1)
        : cloud
          ? scene.add.image(x + ox, y + oy, 'emoji_cloud').setScale(size / 128).setTint(0x7fdc3a)
          : scene.add.circle(x + ox, y + oy, size / 2, 0x7fdc3a);
      v.setAlpha(0).setDepth(DEPTH.FX ?? 50);
      scene.rig.world(v);
      this.puffs.push({ v, ox, oy, ph: i * 1.3 });
      scene.tweens.add({ targets: v, alpha: drawn ? 0.62 : 0.5, duration: 400 });
    }
    // Над облаком — значок яда (st_poison) или ☠️
    this.label = scene.rig.world((has(scene, 'st_poison')
      ? scene.add.image(x, y, 'st_poison').setScale(fitScale(scene, 'st_poison', 24))
      : scene.add.text(x, y, '☠️', { fontSize: '22px' }).setOrigin(0.5))
      .setDepth((DEPTH.FX ?? 50) + 1).setAlpha(0.85));
  }

  /** Первая твердь под точкой (x, y), не ниже воды и низа мира. */
  groundBelow(x, y) {
    const t = this.scene.terrain;
    const lim = Math.min(t.height - 1, CFG.WATER_Y);
    for (let yy = Math.max(0, Math.round(y)); yy < lim; yy++) if (t.solidAt(x, yy)) return yy;
    return lim;
  }

  /**
   * Осесть и стечь: steps шагов по FLOW_STEP px туда, где земля ниже (из
   * двух сторон — более глубокую; ровно — стоит), центр — на высоте
   * полурадиуса над землёй. Ступенька вверх выше FLOW_LIP — стена: туда
   * газ не идёт. Только у ходившего (создание по выстрелу, tick).
   */
  settle(steps) {
    const W = this.scene.terrain.width;
    const hover = Math.round(this.r * 0.45);
    let x = Math.max(8, Math.min(W - 8, Math.round(this.x)));
    let g = this.groundBelow(x, this.y);
    for (let k = 0; k < steps; k++) {
      let best = g + FLOW_LIP, bx = null;
      for (const nx of [x - FLOW_STEP, x + FLOW_STEP]) {
        if (nx < 8 || nx > W - 8) continue;
        const ng = this.groundBelow(nx, g - FLOW_LIP);
        // Ниже хотя бы на ступеньку — туда; из двух — глубже, при равенстве — влево
        if (ng > best) { best = ng; bx = nx; }
      }
      if (bx === null) break;
      x = bx; g = best;
    }
    this.x = x;
    this.y = g - hover;
  }

  contains(w) {
    return Math.hypot(w.x - this.x, w.centerY - this.y) <= this.r;
  }

  /** Только картинка: клубы колышутся. */
  update(dt) {
    if (!this.alive) return;
    this.t += dt;
    for (const p of this.puffs) {
      p.v.setPosition(this.x + p.ox + Math.sin(this.t * 0.9 + p.ph) * 5, this.y + p.oy + Math.cos(this.t * 0.7 + p.ph) * 3);
    }
    this.label.setPosition(this.x, this.y + Math.sin(this.t * 1.5) * 3);
  }

  /**
   * Конец хода: травим тех, кто внутри, сносимся ветром, стареем.
   * @returns {number} сколько бойцов и монстров задело
   */
  tick() {
    const s = this.scene;
    let hit = 0;
    // Чей газ — того и выбывание, хоть ход уже чужой (combat._noteHit)
    s._gasBy = this;
    try {
      for (const w of s.worms) {
        if (!w.alive || !this.contains(w)) continue;
        w.damage(this.dmg, 'газ');
        s._countHit?.(w, this.dmg);
        hit++;
      }
    } finally { s._gasBy = null; }
    for (const m of [...(s.monsters ?? [])]) {
      if (!m.alive || gapTo(m, this.x, this.y) > this.r) continue;
      m.damage(this.dmg, { x: this.x, y: this.y, owner: this.owner, weapon: null });
      hit++;
    }
    this.x = Math.round(this.x + Math.max(-30, Math.min(30, (s.wind ?? 0) * 0.12)));
    this.settle(FLOW_TURN);
    this.turns--;
    if (this.turns <= 0) this.destroy();
    else for (const p of this.puffs) p.v.setAlpha(0.2 + 0.12 * this.turns);
    return hit;
  }

  destroy() {
    if (!this.alive) return;
    this.alive = false;
    for (const p of this.puffs) {
      this.scene.tweens.add({ targets: p.v, alpha: 0, duration: 500, onComplete: () => p.v.destroy() });
    }
    this.label.destroy();
  }
}
