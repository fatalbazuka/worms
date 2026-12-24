/**
 * Боты-друзья в «Пати на босса» (scene.raid): перед выстрелом бот идёт
 * выручать — к лежащему другу, к проклятому, прочь с метки удара. Насколько
 * плохо стоять в точке, говорит сцена (scenes/game/raid.js _raidCost), здесь —
 * только куда дойти или подтянуться, чтобы стало лучше. Во что стрелять —
 * scene._raidFoes (Bot.foes).
 *
 * Экспорт: raidMethods — на Bot.prototype (core/mixin.js), this — Bot;
 * walkAndJump — докуда боец дойдёт (и куда ставить кнопки — raidRobot.js).
 * План дела — {moveTo, jumpAt, errand} или {hookTo, errand}, без ствола: Bot после него
 * решает заново (_decideMove, _walk, _zip). В остальных режимах молчит.
 */
import { CFG } from '../config.js';

/** Дел за ход: дальше — стрелять, иначе бот пробегает всё время хода. */
const ERRANDS = 5;
/** За один подход: столько ног, px, и столько прыжков. */
const REACH = 240;
const JUMPS = 2;

/** Куда боец допрыгнет из точки (Worm.jump, тот же полёт крупными шагами); null — в воду, больно или никуда. */
function jumpEnd(worm, x0, y0, dir) {
  const dt = 1 / 120;
  let x = x0, y = y0, vy = CFG.JUMP_VY;
  for (let i = 0; i < 300; i++) {
    vy += CFG.GRAVITY * dt;
    const nx = x + dir * CFG.JUMP_VX * dt;
    if (worm.rectClear(nx, y)) x = nx;
    const ny = y + vy * dt;
    if (worm.rectClear(x, ny)) { y = ny; if (y > CFG.DROWN_Y - 30) return null; continue; }
    if (vy < 0) { vy = 0; continue; }
    return Math.abs(x - x0) > 14 && y - y0 < CFG.FALL_SAFE - 10 ? { x, y } : null;
  }
  return null;
}

/** Как Bot.walkableSpots, но через ямы и уступы — прыжком: jumpAt — в каких x прыгать (Bot._walk). */
export function walkAndJump(worm, reach) {
  const out = [], edge = worm.scene.terrain.width - 30;
  for (const dir of [-1, 1]) {
    let { x, y } = worm, jumpAt = [];
    for (let d = 3; d <= reach; d += 3) {
      const nx = x + dir * 3;
      if (nx < 30 || nx > edge) break;
      const ny = worm.footYAt(nx, y);
      if (ny !== null && ny <= CFG.DROWN_Y - 30 && worm.bodyClear(nx, ny)) {
        x = nx; y = ny;
      } else {
        const to = jumpAt.length < JUMPS ? jumpEnd(worm, x, y, dir) : null;
        if (!to || to.x < 30 || to.x > edge) break;
        jumpAt = [...jumpAt, x];
        d += Math.abs(to.x - x);
        ({ x, y } = to);
      }
      if (d % 15 < 3) out.push({ x, y, jumpAt });
    }
  }
  return out;
}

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
      for (const p of walkAndJump(worm, Math.min(REACH, legs))) take(p.x, p.y, Math.abs(p.x - worm.x) * 0.1, { moveTo: p.x, jumpAt: p.jumpAt, errand: true });
    }
    if (!this.noHook && s.hooksLeft > 0 && s.canHook?.()) {
      for (const h of this.hookSpots(worm, true)) take(h.end.x, h.end.y, 25, { hookTo: h.anchor, errand: true });
    }
    if (!best) return null;
    this.errands++;
    return best.plan;
  },
};
