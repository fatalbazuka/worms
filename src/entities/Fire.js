import { CFG, DEPTH } from '../config.js';
import { has, animSprite } from '../core/assets.js';

/**
 * Горящее пятно на земле — от перчика (weapons/special.js FireWeapon).
 *
 * Лежит там, где его положили (x — центр, y — строка над твердью, обе
 * целые), полушириной r. Обжигает бойца, чьи ноги в пятне: урон dmg и
 * подскок прочь от огня — не чаще раза за ход на бойца (Worm.burnTurn), чтобы
 * пробежка по пяти пятнам не стоила полжизни. Жжёт того, кто в огонь вошёл
 * (шёл, отброшен, упал), а кто стоит в нём неподвижно — в конце хода. Живёт
 * turns ходов: в конце каждого хода (GameScene.tickHazards) — минус один;
 * землю под ним снесло или поднялась вода — гаснет сразу. Как газ и мины, живёт в списке сцены
 * (scene.fire) и едет в снимке партии (net/protocol.js fire) и в записи
 * хода (net/trackRec.js тело 'f').
 *
 * Кто зовёт: GameScene.addFire (из FireWeapon), update (вид — всегда;
 * step — ожоги — только у ходящего: не при показе чужого хода), tickHazards,
 * applyState и показ записи (net/trackPlay.js) — пересоздают.
 *
 * ДЕТЕРМИНИЗМ: ожог — по месту бойца и номеру хода, без случайности;
 * огоньки колышутся по часам, кадры анимации — от Math.random — только вид.
 */
export class FirePatch {
  constructor(scene, x, y, cfg, owner = null) {
    this.scene = scene;
    this.terrain = scene.terrain;
    this.x = x;
    this.y = y;
    this.r = cfg.r ?? 14;
    this.turns = cfg.turns ?? 2;
    this.dmg = cfg.damage ?? 8;
    this.owner = owner;
    this.alive = true;
    this.t = 0;
    this.ph = (x * 0.37) % 6.28;

    // Два языка пламени: рисованная анимация костра (anim_fire, кадры с
    // разного места — не в такт), эмодзи 🔥 или оранжевые капли
    const fire = has(scene, 'emoji_fire');
    this.flames = [];
    for (let i = 0; i < 2; i++) {
      const ox = (i ? 0.45 : -0.35) * this.r;
      const size = this.r * (i ? 1.7 : 2.1);
      const anim = animSprite(scene, 'anim_fire', x + ox, y + 3, { size: size * 1.15 });
      const v = anim ? anim.setOrigin(0.5, 1)
        : fire
          ? scene.add.image(x + ox, y + 2, 'emoji_fire').setOrigin(0.5, 1).setScale(size / 128)
          : scene.add.triangle(x + ox, y + 2, 0, size, size / 2, 0, size, size, 0xff7a2a).setOrigin(0.5, 1);
      v.setDepth(DEPTH.WORM - 1).setAlpha(0);
      scene.rig.world(v);
      scene.tweens.add({ targets: v, alpha: 0.95, duration: 220 });
      this.flames.push({ v, ox, size, base: v.scaleX });
    }
    // Тлеющая подпалина на земле под огнём
    this.ember = scene.rig.world(scene.add.ellipse(x, y + 1, this.r * 2.4, 7, 0xff5a1f, 0.55)
      .setDepth(DEPTH.WORM - 2));
  }

  /** Ноги бойца в пятне (по x — с запасом в полкорпуса). */
  contains(w) {
    return Math.abs(w.x - this.x) <= this.r + CFG.WORM_W / 2 - 4 && w.y >= this.y - 10 && w.y <= this.y + 8;
  }

  /** Только вид: огоньки колышутся и пульсируют. */
  update(dt) {
    if (!this.alive) return;
    this.t += dt;
    for (const [i, f] of this.flames.entries()) {
      const k = 1 + Math.sin(this.t * (9 + i * 3) + this.ph + i) * 0.12;
      f.v.setPosition(this.x + f.ox + Math.sin(this.t * 5 + i) * 1.5, this.y + 2);
      if (f.v.setScale && f.base) f.v.setScale(f.base * (2 - k), f.base * k);
    }
    this.ember.setAlpha(0.35 + Math.sin(this.t * 6 + this.ph) * 0.15);
  }

  /**
   * Кадр у ходящего: опоры нет или вода выше — гаснет; кто вошёл в огонь
   * (сдвинулся за кадр — шагом, отбросом, падением: w._fireMoved ставит
   * combat._burnStep) и в этот ход ещё не обжигался — ожог и подскок прочь.
   * Стоящего неподвижно огонь жжёт в конце хода (tick): иначе в начале
   * чужого хода боец подпрыгивал сам, ещё до того, как соперник что-то сделал.
   * @returns {number} сколько бойцов обожгло
   */
  step() {
    if (!this.alive) return 0;
    const t = this.terrain;
    const ground = t.solidInRow(this.x - 4, this.x + 4, this.y + 1) || t.solidInRow(this.x - 4, this.x + 4, this.y + 4);
    if (this.y > CFG.WATER_Y - 2 || !ground) {
      this.destroy();
      return 0;
    }
    let hit = 0;
    for (const w of this.scene.worms) if (w._fireMoved && this._burn(w)) hit++;
    return hit;
  }

  /** Ожог бойца в пятне, если в этот ход ещё не обжигался. @returns {boolean} */
  _burn(w) {
    const s = this.scene;
    const turn = s.turn?.turnNumber ?? 0;
    if (!w.alive || w.down || w.burnTurn === turn || !this.contains(w)) return false;
    w.burnTurn = turn;
    // Кто поджёг — тому и выбывание (combat._noteHit по взрыву перчика)
    s._burnBy = this;
    try {
      const side = w.x >= this.x ? 1 : -1;
      w.applyImpulse(side * 90, -260);
      w.damage(this.dmg, 'огонь');
    } finally { s._burnBy = null; }
    s.fx?.flare(w.x, w.y - 6, 'burn', 1);
    return true;
  }

  /**
   * Конец хода (GameScene.tickHazards, у ходившего): кто стоит в огне и в
   * этот ход не обжигался — ожог; потом на ход меньше, кончились — гаснет.
   * Монстра, что стоит в огне, жжёт так же — раз за ход, без подскока.
   * @returns {number} сколько бойцов и монстров обожгло
   */
  tick() {
    let hit = 0;
    for (const w of this.scene.worms) if (this._burn(w)) hit++;
    const turn = this.scene.turn?.turnNumber ?? 0;
    for (const m of [...(this.scene.monsters ?? [])]) {
      if (!m.alive || m.burnTurn === turn) continue;
      if (Math.abs(m.x - this.x) > this.r + m.def.w / 2 || m.y < this.y - 10 || m.y > this.y + 8) continue;
      m.burnTurn = turn;
      m.damage(this.dmg, { x: this.x, y: this.y, owner: this.owner, weapon: null });
      hit++;
    }
    this.turns--;
    if (this.turns <= 0) this.destroy();
    else for (const f of this.flames) f.v.setAlpha(0.6 + 0.2 * this.turns);
    return hit;
  }

  destroy() {
    if (!this.alive) return;
    this.alive = false;
    const s = this.scene;
    for (const f of this.flames) {
      s.tweens.add({ targets: f.v, alpha: 0, scaleY: 0, duration: 300, onComplete: () => f.v.destroy() });
    }
    s.tweens.add({ targets: this.ember, alpha: 0, duration: 400, onComplete: () => this.ember.destroy() });
  }
}
