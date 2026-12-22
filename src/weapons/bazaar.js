/** Необычные орудия для пробного баланса. Все эффекты локальные. */
import { bodies } from '../core/bodies.js';
import { Weapon } from './base.js';
import { CFG } from '../config.js';

const live = (w) => w?.alive && !w.down;
const mapHas = (t, x, y) => x >= 16 && x <= t.width - 16 && y >= 16 && y < CFG.WATER_Y - 6;
const sayHit = (scene, w, owner) => {
  scene.tagHit?.(w, owner);
  if (scene._turnShot && owner && w.team !== owner.team) scene._turnShot.hits++;
};

export class GumBomb extends Weapon {
  onDetonate(scene, p, x, y) {
    if (!mapHas(scene.terrain, x, y)) return null;
    scene.explode(x, y, this.explosion, p.owner);
    for (const w of scene.worms) {
      if (!live(w) || w.team === p.owner?.team || Math.hypot(w.x - x, w.centerY - y) > 68) continue;
      // Не замораживает: гасит отскок и ломает защиту, оставляя следующий ход.
      w.vx *= 0.22; w.vy *= 0.55; w.guard = false;
      scene.fx?.flare?.(w.x, w.centerY, 'bubble', 0.65);
    }
    return null;
  }
}

export class OrbitToy extends Weapon {
  onDetonate(scene, p, x, y) {
    if (!mapHas(scene.terrain, x, y)) return null;
    for (const w of bodies(scene)) {
      if (!live(w) || w.team === p.owner?.team) continue;
      const dx = w.x - x, dy = w.centerY - y, d = Math.hypot(dx, dy);
      if (d > 105 || scene.terrain.raycast(x, y, w.x, w.centerY).hit) continue;
      const side = dx >= 0 ? -1 : 1;
      const force = 1 - d / 165;
      w.applyImpulse(side * 475 * force, -290 * force);
      w.damage(22, 'взрыв');
      sayHit(scene, w, p.owner);
      scene.fx?.flare?.(w.x, w.centerY, 'tornado', 0.65);
    }
    scene.fx?.flare?.(x, y, 'tornado', 1);
    return null;
  }
}

export class MusicBox extends Weapon {
  onDetonate(scene, p, x, y) {
    const t = scene.terrain;
    if (!mapHas(t, x, y)) return null;
    const victim = bodies(scene).filter(w => live(w) && w.team !== p.owner?.team
      && Math.hypot(w.x-x,w.centerY-y)<=115 && !t.raycast(x,y,w.x,w.centerY).hit)
      .sort((a,b)=>Math.hypot(a.x-x,a.centerY-y)-Math.hypot(b.x-x,b.centerY-y))[0];
    if (!victim) { scene.fx?.flare?.(x, y, 'zap', 0.5); return null; }
    const px = victim.x, py = victim.centerY;
    scene.drawBeam?.(x, y, px, py, this.color, 500);
    sayHit(scene, victim, p.owner);
    victim.damage(42, 'молния');
    const ally = scene.worms.filter(w=>live(w)&&w.team===p.owner?.team&&Math.hypot(w.x-x,w.centerY-y)<=130)
      .sort((a,b)=>a.health-b.health)[0];
    if (ally) {
      const hp=ally.health;
      ally.heal(22);
      if(ally.health>hp)scene.fx?.pickup?.(ally.x,ally.centerY-24,`+${ally.health-hp}`,'#a6ffd1');
    }
    scene.fx?.flare?.(px, py, 'zap', 1);
    return null;
  }
}

export class ConfettiJar extends Weapon {
  onDetonate(scene, p, x, y) {
    if (!mapHas(scene.terrain, x, y)) return null;
    scene.explode(x, y, this.explosion, p.owner);
    // Союзники защищены от взрыва, но земля под ними всё равно уходит.
    for (const w of scene.worms) {
      if (!live(w) || !p.owner || w.team !== p.owner.team || Math.hypot(w.x-x,w.centerY-y)>108) continue;
      w.heal(26);
      scene.fx?.healGlow?.(w.x, w.centerY);
    }
    scene.fx?.flare?.(x, y, 'beacon', 1);
    return null;
  }
}
