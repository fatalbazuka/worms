/**
 * Чудища «Осады» (core/siege.js, scenes/game/siege.js): решения для BRAINS
 * (storyBosses.js), тело — KINDS в Monster.js. Рисунки —
 * mon_spitter, mon_healer, mon_fatso; нет их — слизень в своём цвете.
 *
 *   siege_spit — «Плевун»: каждый круг плюёт в ближнего, целится в обход земли;
 *   siege_heal — «Лекарь»: каждый круг лечит соседей в HEAL_R на HEAL;
 *   siege_big  — «Толстяк»: ползёт, как слизень; убит — распался на двух.
 *
 * ДЕТЕРМИНИЗМ: ГПСЧ не тратится. Русские строки — ключи src/i18n/en.js.
 */
import { Weapon } from '../weapons/Weapon.js';
import { aimedLob } from './aim.js';

const HEAL = 12, HEAL_R = 260;
const SPIT = new Weapon({
  id: 'siege_goo', name: 'Плевок', color: 0xc080ff,
  projectile: { radius: 7, windScale: 0.1, gravityScale: 1 },
  explosion: { radius: 20, damageRadius: 50, damage: 14, knockback: 190, shake: 0.004 },
});

/** Краска — только запасному слизню: у своих картинок цвет уже есть. */
const paint = (color) => (m) => (m.imageKey === m.def.image ? null : color);

export function makeSiegeBrains({ nearest, label, roundEnds }) {
  return {
    siege_spit: {
      tint: paint(0xc080ff),
      init(m) { m._applyTint(); },
      act(m) {
        const t = nearest(m);
        if (!t || !roundEnds(m)) return false;
        aimedLob(m, t, SPIT);
        return true;
      },
    },
    siege_heal: {
      tint: paint(0xff9ac8),
      init(m) { m._applyTint(); label(m, 'лечит соседей', '#ffb0d8'); },
      act(m) {
        const s = m.scene;
        if (!roundEnds(m)) return false;
        let any = false;
        for (const x of s.monsters) {
          if (x === m || !x.alive || x.hp >= x.maxHp || Math.hypot(x.x - m.x, x.y - m.y) > HEAL_R) continue;
          x.hp = Math.min(x.maxHp, x.hp + HEAL);
          s.fx.pickup?.(x.x, x.top - 10, `+${HEAL}`, '#ffb0d8');
          any = true;
        }
        if (any) m._squish();
        return any;
      },
    },
    siege_big: {
      tint: paint(0xffb050),
      init(m) { m._applyTint(); },
      act(m) {
        const t = nearest(m);
        if (!t) return false;
        m.facing = t.x >= m.x ? 1 : -1;
        m.walkLeft = m.def.step;
        m.busy = true;
        return true;
      },
      onDie(m) {
        for (const dx of [-24, 24]) {
          const x = Math.max(40, Math.min(m.terrain.width - 40, m.x + dx));
          m.scene.addMonster('slime', x, m.y - 20);
        }
      },
    },
  };
}
