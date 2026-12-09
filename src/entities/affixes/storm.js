import { DEPTH } from '../../config.js';

/**
 * «Гроза» (из «Подъёма», entities/Affixes.js — туча, метка и молния
 * _bolt): каждые EVERY ходов над самым высоким бойцом собирается туча 🌩️,
 * на его месте — метка; через круг туда бьёт молния и выбивает кусок
 * земли. В «Подъёме» гроза била в вершину башни, здесь — в того, кто
 * забрался выше всех: сидеть на макушке весь бой нельзя.
 */
const EVERY = 4;
const BOLT = { radius: 40, damageRadius: 66, damage: 34, knockback: 340, shake: 0.014 };

export const storm = {
  endTurn(ba, n) {
    if (n < EVERY || n % EVERY !== 0 || ba.plans.some((p) => p.k === 'bolt')) return false;
    const s = ba.scene;
    const alive = s.worms.filter((w) => w.alive);
    if (!alive.length) return false;
    const top = alive.reduce((a, b) => (b.y < a.y ? b : a));
    const x = Math.round(top.x), y = Math.round(top.y);
    ba.plan({ k: 'bolt', x, y, top: y - 140, r: 66, harm: 34 });
    if (!s.fastForward) s.fx.banner('Гроза над самым высоким — уходи!', '#ffe27a', 1500);
    return true;
  },

  drawPlan(ba, p) {
    const s = ba.scene;
    const cy = Math.max(150, p.y - 130);
    const cloud = ba.emoji('storm', p.x, cy, 100, DEPTH.FX)
      ?? s.rig.world(s.add.ellipse(p.x, cy, 120, 50, 0x3a4050, 0.9).setDepth(DEPTH.FX));
    s.tweens.add({ targets: cloud, x: p.x + 10, yoyo: true, repeat: -1, duration: 900, ease: 'Sine.easeInOut' });
    return [cloud, ...ba._defaultMark(p)];
  },

  strike(ba, p) {
    const s = ba.scene;
    const y = s.terrain.surfaceYAt(p.x, p.y - 90) ?? p.y;
    ba.look._bolt(p.x, y, Math.max(150, p.y - 130) + 20);
    s.explode(p.x, y + 6, BOLT, null);
  },
};
