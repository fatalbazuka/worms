/**
 * Мастерская: десять стволов 41–50 (семечки, штамп, ветродуй, батут-семя,
 * пена, газировка, камертон, попкорн, грелка, калейдоскоп).
 *
 * Каждый и бьёт, и делает своё дело: удар — обычный scene.explode (монстры,
 * журнал хода, показ у соперника, задания — всё как у остального оружия),
 * затем — своё действие. У «мирных» взрыв своих не ранит (explosion.spareOwn).
 *
 * Где выпадают: Полигон, Джинн («весь арсенал»), Грелка — у спасателей в
 * «Пати на босса»; обычные бои, ящики и дуэли — с правил арсенала 4
 * (core/loadout.js: там же, как их включить).
 *
 * ДЕТЕРМИНИЗМ: без случайности; всё, что режет или насыпает землю, — по целым
 * и в журнал. Зовут: weapons/defs/workshop.js, проверки — tools/check-workshop.mjs.
 */
import { Weapon } from './base.js';
import { InstantWeapon } from './instant.js';
import { TargetedWeapon } from './targeted.js';
import { Projectile } from '../entities/Projectile.js';
import { CFG } from '../config.js';
import { sameSide } from '../core/bodies.js';

const live = (w) => w?.alive && !w.down;
const air = (terrain, x, y) => x >= 2 && x < terrain.width - 2 && y >= 20 && y < CFG.WATER_Y - 8;

/** Три семечка: колючий хлопок и до трёх опор — в стене прорастает то, что в воздухе. */
export class SeedPod extends Weapon {
  onDetonate(scene, p, x, y) {
    scene.explode(x, y, this.explosion, p.owner);
    for (const off of [{ x: -46, y: 18 }, { x: 0, y: 0 }, { x: 46, y: 18 }]) {
      const sx = Math.round(x + off.x), sy = Math.round(y + off.y);
      if (!air(scene.terrain, sx, sy) || scene.terrain.solidAt(sx, sy)) continue;
      scene.buildEarth(sx, sy, 16);
      scene.fx?.flare?.(sx, sy, 'earth', 1);
    }
    return null;
  }
}

/** Штамп: удар с неба в точку — широкая канава и сотрясение. */
export class GroundStamp extends TargetedWeapon {
  cutWidth = 56;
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
    if (!p.valid) { scene.drawBeam(x, y, p.x, p.y, this.color, 340); return []; }
    // Печать падает сверху: столб света и волна по земле
    scene.drawBeam(p.x, p.y - 260, p.x, p.y, this.color, 420);
    for (const dx of [-32, 32]) {
      const tx = p.x + dx;
      if (!air(scene.terrain, tx, p.y)) continue;
      scene.terrain.destroyCircle(tx, p.y, 24);
      scene.explosionLog?.push({ x: tx, y: p.y, r: 24 });
      scene.explosionHistory?.push({ x: tx, y: p.y, r: 24 });
      scene.fx?.explosion?.(tx, p.y, 24, 'stone');
    }
    scene.explode(p.x, p.y - 3, this.explosion, owner);
    scene.fx?.flare?.(p.x, p.y, 'quake', 1.2);
    return [];
  }
}

/** Толчок всем врагам рядом: вбок (Ветродуй) или вверх (Газировка); за стеной не достаёт. */
class ImpulseTool extends Weapon {
  constructor(cfg, axis) { super(cfg); this.axis = axis; this.effectRange = cfg.effectRange; this.push = cfg.push; this.drop = cfg.drop ?? 0; }
  onDetonate(scene, p, x, y) {
    scene.explode(x, y, this.explosion, p.owner);
    for (const w of scene.worms) {
      if (!live(w) || p.owner?.team === w.team) continue;
      const dx = w.x - x, dy = w.centerY - y, d = Math.hypot(dx, dy);
      if (d > this.effectRange || scene.terrain.raycast(x, y, w.x, w.centerY).hit) continue;
      const gain = 1 - d / (this.effectRange * 1.8);
      scene.tagHit?.(w, p.owner);
      if (this.axis === 'side') w.applyImpulse((Math.sign(dx) || 1) * this.push * gain, -200 * gain);
      else {
        w.applyImpulse(0, -this.push * gain);
        // Высоту падения считают от места толчка, а порог (CFG.FALL_SAFE) свой
        // у каждой карты: вернулся на то же место — ударился на drop px сверх него
        if (!w.grounded) w.fallStartY = w.y - Math.round(CFG.FALL_SAFE + this.drop * gain);
      }
    }
    scene.fx?.flare?.(x, y, this.axis === 'side' ? 'gust' : 'fizz', 1);
    return null;
  }
}
export class AirBell extends ImpulseTool {
  constructor(cfg) { super(cfg, 'side'); }
}
export class FizzLift extends ImpulseTool {
  constructor(cfg) { super(cfg, 'up'); }
}

/** Прыгучее семя: хлопок отбрасывает врага, на месте вырастает батут на один прыжок. */
export class BounceSeed extends Weapon {
  onDetonate(scene, p, x, y) {
    scene.explode(x, y, this.explosion, p.owner);
    if (!air(scene.terrain, x, y)) return null;
    const dir = Math.sign(p.vx) || p.owner?.facing || 1;
    scene.addSpring(Math.round(x), Math.round(y), p.owner, { vx: 310 * dir, vy: -560 });
    scene.fx?.flare?.(x, y, 'sprout', 1);
    return null;
  }
}

/** Холодная пена: гасит огонь и газ, обжигает холодом; врага в самой точке — морозит. */
export class ColdFoam extends Weapon {
  onDetonate(scene, p, x, y) {
    let cleared = 0;
    for (const group of [scene.fire ?? [], scene.gas ?? []]) {
      for (const effect of group) {
        if (!effect.alive || Math.hypot(effect.x - x, effect.y - y) > 140) continue;
        effect.destroy();
        cleared++;
      }
    }
    scene.explode(x, y, this.explosion, p.owner);
    if (y <= CFG.WATER_Y) {
      for (const w of scene.worms) {
        if (!live(w) || w.team === p.owner?.team || w.y >= CFG.DROWN_Y) continue;
        if (Math.hypot(w.x - x, w.centerY - y) > this.freeze) continue;
        w.iced = true;
        scene.fx?.flare?.(w.x, w.centerY, 'ice', 1);
      }
    }
    scene.fx?.flare?.(x, y, 'snow', 1.6);
    if (cleared) scene.fx?.healGlow?.(x, y);
    return null;
  }
  constructor(cfg) { super(cfg); this.freeze = cfg.freeze ?? 22; }
}

/** Камертон: звуковой луч. Окопавшемуся сбивает щит и бьёт сильнее (cracked). */
export class TuningFork extends InstantWeapon {
  constructor(cfg) { super(cfg); this.cracked = { ...this.explosion, damage: cfg.crack }; }
  onBeamHit(scene, x, y, dx, dy, owner) {
    // Луч попал в бойца — точка взрыва ровно в нём (InstantWeapon.fire)
    const w = scene.worms.find((q) => live(q) && q.guard && q.team !== owner?.team && q.x === x && q.centerY === y);
    if (w) { w.guard = false; scene.fx?.flare?.(x, y, 'guard', 1); }
    scene.explode(x, y, w ? this.cracked : this.explosion, owner);
    scene.fx?.flare?.(x, y, 'sonic', w ? 1.5 : 1);
  }
}

/** Попкорн: хлопок и пять зёрен веером, каждое рвётся само. */
export class Popcorn extends Weapon {
  constructor(cfg) {
    super(cfg);
    this.kernel = new Weapon({
      id: 'popcorn', color: cfg.color, shotKey: cfg.shotKey,
      projectile: { radius: 4, fuse: 0.5, bounciness: 0.42, windScale: 0.1, trail: false },
      explosion: cfg.kernel,
    });
  }
  onDetonate(scene, p, x, y) {
    scene.explode(x, y, this.explosion, p.owner);
    if (!air(scene.terrain, x, y)) return null;
    const origin = Math.round(y - 12);
    scene.fx?.flare?.(x, y, 'popcorn', 1);
    return [-230, -115, 0, 115, 230].map((vx, i) => new Projectile(scene, x, origin, vx, -150 - (i % 2) * 90, this.kernel, p.owner));
  }
}

/**
 * Грелка: лечит своих и снимает лёд, врагов рядом обжигает. В «Пати на
 * босса» — прежние числа и без ожога: баланс боссов снят с ними.
 */
export class FirstAid extends Weapon {
  onDetonate(scene, p, x, y) {
    if (!p.owner) return null;
    const [heal, range] = scene.raid ? [24, 96] : [35, 120];
    if (!scene.raid) scene.explode(x, y, this.explosion, p.owner);
    for (const w of scene.worms) {
      if (!live(w) || !sameSide(scene, w.team, p.owner.team) || Math.hypot(w.x - x, w.centerY - y) > range) continue;
      const before = w.health;
      w.heal(heal);
      w.iced = false;
      w.frozen = false;
      if (w.health > before) scene.fx?.pickup?.(w.x, w.centerY, `+${w.health - before}`, '#a6ffd1');
      scene.fx?.healGlow?.(w.x, w.centerY);
    }
    scene.fx?.flare?.(x, y, 'warm', 1);
    return null;
  }
}

/**
 * Калейдоскоп: три луча веером, каждый раз отражается от земли — достаёт за
 * угол. Лучи считаются до взрывов (как дробь): первый не открывает дорогу
 * остальным. Сколько лучей сошлось на бойце — во столько раз сильнее удар.
 */
export class Prism extends InstantWeapon {
  fire(scene, x, y, vx, vy, owner) {
    const t = scene.terrain;
    const struck = [];
    for (const { dx, dy } of this.pelletDirs(vx, vy)) {
      let h = this.beam(scene, x, y, dx, dy, owner);
      scene.drawBeam(x, y, h.x, h.y, this.color, 420);
      if (!h.worm && t.solidAt(h.x, h.y)) {
        const n = t.normalAt(h.x, h.y), k = 2 * (dx * n.x + dy * n.y);
        const rx = dx - k * n.x, ry = dy - k * n.y;
        // Отойти от стенки, чтобы луч не упёрся в неё же
        const sx = h.x + n.x * 6, sy = h.y + n.y * 6;
        scene.fx?.flare?.(h.x, h.y, 'prism', 0.6);
        if (!t.solidAt(sx, sy)) {
          h = this.beam(scene, sx, sy, rx, ry, owner);
          scene.drawBeam(sx, sy, h.x, h.y, this.color, 420);
        }
      }
      if (!h.worm) continue;
      const s = struck.find((e) => e.worm === h.worm);
      if (s) s.n++; else struck.push({ worm: h.worm, n: 1 });
    }
    for (const { worm, n } of struck) {
      const { x: wx, centerY: wy } = worm;
      this.onBeamHit(scene, wx, wy, 0, 0, owner, n);
      scene.fx?.flare?.(wx, wy, 'prism', 0.8 + n * 0.3);
    }
    return [];
  }
}
