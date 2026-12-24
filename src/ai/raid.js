/**
 * Боты-друзья в «Пати на босса» (scene.raid): перед выстрелом бот идёт
 * выручать — к лежащему другу, к проклятому, прочь с метки удара. Насколько
 * плохо стоять в точке, говорит сцена (scenes/game/raid.js _raidCost), здесь —
 * только куда дойти или подтянуться, чтобы стало лучше. Во что стрелять —
 * scene._raidFoes (Bot.foes).
 *
 * Экспорт: raidMethods — на Bot.prototype (core/mixin.js). this — Bot.
 * План дела — {moveTo, errand} или {hookTo, errand}, без ствола: Bot после него
 * решает заново (_decideMove, _walk, _zip). В остальных режимах молчит.
 */
/** Дел за ход: дальше — стрелять, иначе бот пробегает всё время хода. */
const ERRANDS = 5;
const MARKS = Array.from({ length: 16 }, (_, i) => (i + 1) * 15);

export const raidMethods = {
  /** Куда сходить до выстрела. @returns {object|null} план без ствола или null — стоим, где надо */
  raidErrand(worm) {
    const s = this.scene;
    if (!s.raid || worm.ko || this.errands >= ERRANDS) return null;
    const here = s._raidCost(worm, worm.x, worm.y);
    if (here <= 0) return null;
    // Дойти до самого места — всегда; просто ближе — если заметно
    let best = null;
    const take = (x, y, price, plan) => {
      const cost = s._raidCost(worm, x, y);
      if (cost > 0 && cost > here - 35) return;
      if (!best || cost + price < best.v) best = { v: cost + price, plan };
    };
    const legs = Number.isFinite(s.walkLeft) ? s.walkLeft : 240;
    if (!this.noWalk && legs > 15) {
      for (const p of this.walkableSpots(worm, Math.min(240, legs), MARKS)) take(p.x, p.y, Math.abs(p.x - worm.x) * 0.1, { moveTo: p.x, errand: true });
    }
    if (!this.noHook && s.hooksLeft > 0 && s.canHook?.()) {
      for (const h of this.hookSpots(worm, true)) take(h.end.x, h.end.y, 25, { hookTo: h.anchor, errand: true });
    }
    if (!best) return null;
    this.errands++;
    return best.plan;
  },
};
