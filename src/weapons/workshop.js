import { rangeBlast, rangeBalance } from '../core/rangeBalance.js';
/** Experimental, deterministic tools. Distribution is restricted to the local range. */
import { Weapon } from './base.js';
import { InstantWeapon } from './instant.js';
import { TargetedWeapon } from './targeted.js';
import { Projectile } from '../entities/Projectile.js';
import { CFG } from '../config.js';
import { sameSide } from '../core/bodies.js';

const live = (w) => w?.alive && !w.down;
const air = (terrain, x, y) => x >= 2 && x < terrain.width - 2 && y >= 20 && y < CFG.WATER_Y - 8;
const keyOf = (p, side) => [Math.round(p.x + side.x), Math.round(p.y + side.y)];

export class SeedPod extends Weapon {
  onDetonate(scene, p, x, y) {
    const center = { x, y };
    // Three discrete support points. Skipping buried/out-of-world points
    // lets a shot into a wall plant only the seeds that emerge in air.
    for (const off of [{ x: -42, y: 16 }, { x: 0, y: 0 }, { x: 42, y: 16 }]) {
      const [sx, sy] = keyOf(center, off);
      if (!air(scene.terrain, sx, sy) || scene.terrain.solidAt(sx, sy)) continue;
      scene.buildEarth(sx, sy, 14);
      scene.fx?.flare?.(sx, sy, 'earth', 0.6);
    }
    return null;
  }
}

export class GroundStamp extends TargetedWeapon {
  cutWidth = 45;
  targetPoint(scene, owner, vx, vy) {
    const len = Math.hypot(vx, vy) || 1;
    const t = scene.terrain, power = this.powerOf(vx, vy);
    const x = Math.round(Math.max(24, Math.min(t.width - 24, owner.x + vx / len * power * this.reach)));
    const from = Math.round(Math.max(24, Math.min(t.height - 2, owner.centerY + vy / len * power * this.reach)));
    const y = t.surfaceYAt(x, from) ?? t.height;
    return { x, y, valid: air(t, x, y) };
  }

  fire(scene, x, y, vx, vy, owner) {
    if (!live(owner)) return [];
    const p = this.targetPoint(scene, owner, vx, vy);
    scene.drawBeam(x, y, p.x, p.y, this.color, 340);
    if (!p.valid) return [];
    for (const dx of [-26, 26]) {
      const tx = p.x + dx;
      if (!air(scene.terrain, tx, p.y)) continue;
      // Dig a shallow, wide trench without multiplying radial damage.
      scene.terrain.destroyCircle(tx, p.y, 19);
      scene.explosionLog?.push({ x: tx, y: p.y, r: 19 });
      scene.explosionHistory?.push({ x: tx, y: p.y, r: 19 });
      scene.fx?.explosion?.(tx, p.y, 19, 'stone');
    }
    scene.explode(p.x, p.y - 3, rangeBlast(scene, this.explosion, this), owner);
    return [];
  }
}

class ImpulseTool extends Weapon {
  constructor(cfg, axis) { super(cfg); this.axis = axis; this.effectRange = cfg.effectRange; }
  onDetonate(scene, p, x, y) {
    for (const w of scene.worms) {
      if (!live(w) || p.owner?.team === w.team) continue;
      const dx = w.x - x, dy = w.centerY - y, d = Math.hypot(dx, dy);
      if (d > this.effectRange || scene.terrain.raycast(x, y, w.x, w.centerY).hit) continue;
      const gain = 1 - d / (this.effectRange * 1.45);
      const tuned = rangeBalance(scene);
      scene.tagHit?.(w, p.owner);
      if (this.axis === 'side') w.applyImpulse((Math.sign(dx) || 1) * (tuned ? 440 : 340) * gain, -75 * gain);
      else w.applyImpulse(0, -(tuned ? 640 : 480) * gain);
    }
    scene.fx?.flare?.(x, y, this.axis === 'side' ? 'quake' : 'bubble', 0.8);
    return null;
  }
}
export class AirBell extends ImpulseTool {
  constructor(cfg) { super(cfg, 'side'); }
}
export class FizzLift extends ImpulseTool {
  constructor(cfg) { super(cfg, 'up'); }
}

export class BounceSeed extends Weapon {
  onDetonate(scene, p, x, y) {
    if (!air(scene.terrain, x, y)) return null;
    const dir = Math.sign(p.vx) || p.owner?.facing || 1;
    // The spring is a single-use shared platform, not a teleport.
    scene.addSpring(Math.round(x), Math.round(y), p.owner, { vx: 250 * dir, vy: -455 });
    scene.fx?.flare?.(x, y, 'earth', 0.8);
    return null;
  }
}

export class ColdFoam extends Weapon {
  onDetonate(scene, p, x, y) {
    let cleared = 0;
    for (const group of [scene.fire ?? [], scene.gas ?? []]) {
      for (const effect of group) {
        if (!effect.alive || Math.hypot(effect.x - x, effect.y - y) > 114) continue;
        effect.destroy();
        cleared++;
      }
    }
    scene.fx?.flare?.(x, y, 'ice', 1);
    if (cleared) scene.fx?.healGlow?.(x, y);
    return null;
  }
}

export class TuningFork extends InstantWeapon {
  fire(scene, x, y, vx, vy, owner) {
    const len = Math.hypot(vx, vy) || 1;
    const h = this.beam(scene, x, y, vx / len, vy / len, owner);
    scene.drawBeam(x, y, h.x, h.y, this.color, 420);
    const w = h.worm;
    if (live(w) && live(owner) && w.team !== owner.team) {
      const guarded = w.guard;
      w.guard = false;
      scene.tagHit?.(w, owner);
      w.damage(guarded ? 28 : 14, 'взрыв');
      if (scene._turnShot) scene._turnShot.hits++;
      scene.fx?.flare?.(w.x, w.centerY, 'zap', 1);
    }
    return [];
  }
}

export class Popcorn extends Weapon {
  constructor(cfg) {
    super(cfg);
    this.kernel = new Weapon({
      id: 'popcorn', color: cfg.color, shotKey: cfg.shotKey,
      projectile: { radius: 4, fuse: 0.38, bounciness: 0.42, windScale: 0.1, trail: false },
      explosion: { radius: 11, damageRadius: 36, damage: 16, knockback: 120, shake: 0.003 },
    });
    this.butterKernel = new Weapon({
      id: 'popcorn', color: cfg.color, shotKey: cfg.shotKey, projectile: { ...this.kernel.projectile },
      explosion: { ...this.kernel.explosion, damage: 26, damageRadius: 45 },
    });
  }
  onDetonate(scene, p, x, y) {
    if (!air(scene.terrain, x, y)) return null;
    const origin = Math.round(y - 12);
    scene.fx?.dust?.(x, y, 7);
    const tuned = rangeBalance(scene);
    return (tuned ? [-215, -104, 0, 104, 215] : [-165, 0, 165]).map((vx, i) => {
      const shot = new Projectile(scene, x, origin, vx, -125 - (i % 2) * 65, tuned ? this.butterKernel : this.kernel, p.owner);
      return shot;
    });
  }
}

export class FirstAid extends Weapon {
  onDetonate(scene, p, x, y) {
    if (!p.owner) return null;
    for (const w of scene.worms) {
      if (!live(w) || !sameSide(scene, w.team, p.owner.team) || Math.hypot(w.x - x, w.centerY - y) > 96) continue;
      const before = w.health;
      w.heal(rangeBalance(scene) ? 32 : 24);
      w.iced = false;
      w.frozen = false;
      if (w.health > before) scene.fx?.pickup?.(w.x, w.centerY, `+${w.health - before}`, '#a6ffd1');
      scene.fx?.healGlow?.(w.x, w.centerY);
    }
    return null;
  }
}

export class Prism extends InstantWeapon {
  fire(scene, x, y, vx, vy, owner) {
    // Cast simultaneously: the first beam isn't allowed to change the paths
    // of the other two, and the same enemy can only be counted once.
    const rays = this.pelletDirs(vx, vy).map(({ dx, dy }) => this.beam(scene, x, y, dx, dy, owner));
    const seen = new Set();
    for (const h of rays) {
      scene.drawBeam(x, y, h.x, h.y, this.color, 310);
      const w = h.worm;
      if (!live(w) || w.team === owner?.team || seen.has(w)) continue;
      seen.add(w);
      scene.tagHit?.(w, owner);
      w.damage(22, 'взрыв');
      if (scene._turnShot) scene._turnShot.hits++;
    }
    return [];
  }
}
