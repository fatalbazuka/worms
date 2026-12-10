/**
 * «Скачок гравитации» (из «Подъёма»: scene.setGravityMul): каждый EVERY-й
 * ход (3, 7, 11…) тяжесть вдвое слабее — снаряды летят выше и дальше,
 * прыжки и падения мягче. Расписание известно заранее (строка аффикса),
 * в начале такого хода — плашка, ходом раньше — предупреждение. Только от
 * номера хода: у обоих клиентов одинаково, в снимок не нужно; бот считает
 * с той же тяжестью (CFG.GRAVITY).
 */
import { DEPTH, canvasSize } from '../../config.js';
import { animSprite } from '../../core/assets.js';

const EVERY = 4;
const LOW = 0.5;

export const gravity = {
  low(n) {
    return n >= 3 && n % EVERY === 3;
  },

  turnStart(ba, n) {
    const s = ba.scene;
    const low = this.low(n);
    s.setGravityMul?.(low ? LOW : 1);
    if (s.fastForward) return;
    if (low) {
      s.fx.banner('Скачок гравитации — на этот ход всё летит выше!', '#c9b8ff', 1800);
      this._swirl(s);
    }
    else if (this.low(n + 1)) s.fx.banner('Следующий ход — слабая тяжесть', '#c9b8ff', 1300);
  },

  /** Рисованная гравитационная воронка (anim_gravity): крутится, растёт и тает. Только вид. */
  _swirl(s) {
    const [cw, ch] = canvasSize();
    const v = animSprite(s, 'anim_gravity', cw / 2, ch * 0.32, { size: 120 });
    if (!v) return;
    s.rig.ui(v.setScrollFactor(0).setDepth(DEPTH.HUD - 4).setAlpha(0.9));
    s.tweens.add({ targets: v, scale: v.scale * 1.8, alpha: 0, angle: 200, delay: 500, duration: 1500,
      onComplete: () => v.destroy() });
  },

  destroy(ba) {
    ba.scene.setGravityMul?.(1);
  },
};
