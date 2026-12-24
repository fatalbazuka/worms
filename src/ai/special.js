import { CFG } from '../config.js';
import { WEAPONS } from '../weapons/index.js';
import { simulateFlight, muzzle } from './ballistics.js';
import { SCORE } from './scoring.js';
import { LASER_SPARK, LASER_END, LASER_SAFE } from '../weapons/instant.js';

/**
 * Бот и оружие «со своим лицом»: решатели лучей (цепная молния, кукла вуду,
 * лазер) и оценки того, что не сводится к взрыву в точке (пчёлы, магнит,
 * газ, ледышка, маяк). Призрак, бур и овца идут общим перебором
 * solvers.solveFlight (их полёт — в ballistics.js).
 *
 * Экспорт: specialMethods — методы на Bot.prototype (Bot.js, mixin):
 *   solveChain, solveVoodoo, solveLaser — зовёт solvers.solve по kindOf;
 *   scoreBees, scoreMagnet, scoreGas, scoreFreeze, scoreBeacon — зовёт
 *   scoring.scoreShot; magnetSpot — solvers.solveFlight (куда вешать магнит);
 *   deepWater — ещё и Bot.situation (цель у воды).
 *
 * Как бот решает, что ствол к месту (шкала — scoring.js, меньше — лучше):
 *   цепная молния — считает всю цепь тем же правилом, что сам ствол
 *     (ChainWeapon.links: цепь или дуга из земли): кучка врагов — выгодно,
 *     свой в цепи — штраф;
 *   кукла вуду    — тем же расчётом, что ствол (VoodooWeapon.outcome): снятое
 *     у врага, чуть дешевле — полученное самим, или укол;
 *   лазер         — веер лучей настоящим путём луча (LaserWeapon.trace:
 *     прожиг, рикошеты с прибавкой урона, искры рикошетов); лучший
 *     проверяется на дрожь руки;
 *   пчёлы         — каждая пчела летит своим полётом самонаводки от места,
 *     где разбился улей (разброс скорости ±20 % берётся средним — случайных
 *     чисел оценка не тянет);
 *   магнит        — кого поле поймает и дотянет (нет земли на пути): разряд,
 *     падение с высоты, а над глубокой водой — утопление; тап в воздухе — у
 *     воды рядом с целью (magnetSpot, deepWater: мелководье и кромка берега
 *     не топят — проверено настоящим выстрелом);
 *   газ           — куда облако стечёт (тем же правилом, что GasCloud.settle)
 *     и кто в нём окажется к концу хода;
 *   ледышка       — пропущенный ход врага: дороже, когда своим грозит
 *     добивание, врагов больше или цель здорова; уже замёрзшего не морозит;
 *   маяк          — удар придёт через ход: прицепился к врагу — почти в
 *     полную, рядом на земле — в треть (цель уйдёт; замёрзшая — нет).
 *
 * Подводные камни: всё — по живому состоянию сцены, без случайности (в
 * решении бота случайны только mind() и withError — scene.turnRng). Шаг
 * луча, правило цепи, осадка газа повторяют само оружие: поменялось оно —
 * проверь и здесь. Монстры «Истории» — не бойцы: лучи их не видят, решатель
 * по такой цели возвращает null.
 */

/** Осадка газа — числа entities/Gas.js (FLOW_STEP, FLOW_NEW, FLOW_LIP). */
const GAS_STEP = 12, GAS_NEW = 6, GAS_LIP = 4;
/** Веер пчёл — как ClusterWeapon.onDetonate. */
const BEE_SPREAD = Math.PI * 0.62;

export const specialMethods = {
  /** Угол прицела в точку (x, y) цели; null — выше или ниже, чем поднимается ствол. */
  _aimAngle(worm, x, y) {
    const ang = Math.atan2(-(y - worm.centerY), Math.abs(x - worm.x));
    return Math.abs(ang) > CFG.AIM_ANGLE_LIMIT ? null : ang;
  },

  /**
   * Цепная молния: луч до первого бойца, дальше — вся цепь по правилу
   * самого ствола. Свой в цепи (и первым на луче) — плохо.
   */
  solveChain(worm, target, weaponIndex) {
    const weapon = WEAPONS[weaponIndex];
    if (!this.scene.worms.includes(target)) return null;
    const facing = target.x >= worm.x ? 1 : -1;
    const cost = this.ammoCost(weapon);
    let best = null;
    // Ещё и под ноги, и над головой: молния, ушедшая в землю рядом, бьёт дугой
    for (const oy of [0, -9, 9, 40, -40]) {
      const ang = this._aimAngle(worm, target.x, target.centerY + oy);
      if (ang == null) continue;
      const dx = Math.cos(ang) * facing, dy = -Math.sin(ang);
      const m = muzzle(this.scene, worm, dx, dy);
      const hit = this.beamHit(m.x, m.y, dx, dy, weapon.range, worm);
      if (hit.worm && this.isOwn(hit.worm, worm)) continue;
      const links = weapon.links(this.scene, hit, worm);
      if (!links.length) continue;
      let gain = 0, pen = 0;
      for (const { worm: w, dmg } of links) {
        if (this.isOwn(w, worm)) { pen += this.level.selfRisk * 4; continue; }
        const d = w.guard ? dmg * 0.5 : dmg;
        gain += Math.min(d, w.health) + (d >= w.health ? SCORE.KILL : 0);
      }
      const score = SCORE.BASE - gain + pen + cost;
      if (!best || score < best.score) best = { angle: ang, power: 0.35, facing, weapon: weaponIndex, score };
    }
    return best;
  },

  /**
   * Кукла вуду: здоровье поровну или укол (VoodooWeapon.outcome). Снятое у
   * врага — в полную цену, полученное самим — чуть дешевле (0.7).
   */
  solveVoodoo(worm, target, weaponIndex) {
    const weapon = WEAPONS[weaponIndex];
    if (!this.scene.worms.includes(target)) return null;
    const facing = target.x >= worm.x ? 1 : -1;
    for (const oy of [0, -9, 9]) {
      const ang = this._aimAngle(worm, target.x, target.centerY + oy);
      if (ang == null) continue;
      const dx = Math.cos(ang) * facing, dy = -Math.sin(ang);
      const m = muzzle(this.scene, worm, dx, dy);
      const f = this.beamHit(m.x, m.y, dx, dy, weapon.range, worm).worm;
      if (!f || this.isOwn(f, worm)) continue;
      const out = weapon.outcome(f, worm.health);
      const gain = out.pin ? Math.min(out.pin, f.health) + (out.pin >= f.health ? SCORE.KILL : 0)
        : out.take + (Math.min(CFG.MAX_HEALTH, out.mine) - worm.health) * 0.7;
      return { angle: ang, power: 0.35, facing, weapon: weaponIndex, score: SCORE.BASE - gain + this.ammoCost(weapon) };
    }
    return null;
  },

  /**
   * Лазер: прямой луч в цель и веер по обе стороны — настоящим путём луча
   * (прожиг тонкой стенки, рикошеты: каждый +bounceBonus урона). Рикошет
   * чувствителен к углу, поэтому лучшие лучи пересчитываются с дрожью руки
   * этого уровня: остаётся тот, что попадает и чуть мимо прицела.
   */
  solveLaser(worm, target, weaponIndex) {
    const weapon = WEAPONS[weaponIndex];
    const cost = this.ammoCost(weapon);
    const side = target.x >= worm.x ? 1 : -1;
    const lim = CFG.AIM_ANGLE_LIMIT;
    const MISS = SCORE.BASE + 40;
    const shoot = (angle, facing) => {
      const dx = Math.cos(angle) * facing, dy = -Math.sin(angle);
      const m = muzzle(this.scene, worm, dx, dy);
      const path = weapon.trace(this.scene, m.x, m.y, dx, dy, worm);
      const hit = path.hit;
      if (hit && (hit === worm || this.isOwn(hit, worm))) return SCORE.OWN_HIT;
      const bonus = weapon.bounceBonus * path.bounces;
      let score = hit ? this.scoreImpacts([{ kind: 'worm', x: hit.x, y: hit.centerY, worm: hit }], target, worm,
        { ...weapon.explosion, damage: weapon.explosion.damage + bonus }) : MISS;
      // Искры рикошетов и ожог в конце луча: только прибавка, если рядом враг
      const burn = (x, y, ex) => {
        const s = this.scoreImpacts([{ kind: 'terrain', x, y, worm: null }], target, worm, ex);
        if (s < SCORE.BASE) score = Math.min(score, SCORE.BASE) - (SCORE.BASE - s);
      };
      path.segs.forEach(([x0, y0], i) => {
        if (i > 0 && Math.hypot(worm.x - x0, worm.centerY - y0) >= LASER_SAFE) burn(x0, y0, LASER_SPARK);
      });
      if (!hit && path.wall) burn(path.end.x, path.end.y, { ...LASER_END, damage: LASER_END.damage + bonus });
      return score;
    };
    const top = [];
    const keep = (angle, facing) => {
      const score = shoot(angle, facing);
      if (score >= MISS) return;
      top.push({ angle, facing, score });
    };
    for (const oy of [0, -9, 9]) {
      const ang = this._aimAngle(worm, target.x, target.centerY + oy);
      if (ang != null) keep(ang, side);
    }
    const n = Math.max(12, this.level.coarse * 2);
    for (const facing of [side, -side]) {
      for (let i = 0; i < n; i++) keep(-lim + (2 * lim * (i + 0.5)) / n, facing);
    }
    if (!top.length) return null;
    top.sort((a, b) => a.score - b.score);
    const da = Math.max(0.012, this.level.angleErr * 0.7);
    let best = null;
    for (const c of top.slice(0, 3)) {
      const a1 = Math.min(lim, c.angle + da), a0 = Math.max(-lim, c.angle - da);
      const score = (c.score + Math.min(MISS * 4, shoot(a1, c.facing)) + Math.min(MISS * 4, shoot(a0, c.facing))) / 3 + cost;
      if (!best || score < best.score) best = { angle: c.angle, power: 0.35, facing: c.facing, weapon: weaponIndex, score };
    }
    return best;
  },

  // ----------------------------------------------------------------- оценки

  /**
   * Пчёлы: улей разбился в res — шесть пчёл веером вверх, каждая сама
   * летит к ближайшему чужому (полёт самонаводки, simulateFlight). Врагов
   * рядом нет — пчёл не считаем: останется щелчок самого улья.
   */
  scoreBees(res, target, self, weapon) {
    const hive = this.scoreImpacts([res], target, self, weapon.explosion);
    if (res.kind === 'water') return hive;
    const foes = this.foesWith(self, target);
    if (!foes.some((w) => Math.hypot(w.x - res.x, w.centerY - res.y) < 330)) return hive;
    const t = this.scene.terrain;
    let y = res.y - 6;
    for (let k = 0; k < 14 && t.solidAt(res.x, y); k++) y -= 1;
    const bee = weapon.bombletWeapon;
    const n = weapon.clusterCount;
    const stings = [];
    let pen = 0;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 - BEE_SPREAD / 2 + BEE_SPREAD * (n === 1 ? 0.5 : i / (n - 1));
      const r = simulateFlight(this.scene, res.x, y, Math.cos(a) * weapon.clusterSpeed, Math.sin(a) * weapon.clusterSpeed, bee, self);
      if (r.kind === 'worm' && self && this.isOwn(r.worm, self)) { pen += this.level.selfRisk * 2; continue; }
      // Профи считает честно: жалят в среднем четыре из шести
      if (!this.level.pro || i % 3 !== 1) stings.push(r);
    }
    const sb = stings.length ? this.scoreImpacts(stings, target, self, bee.explosion) : SCORE.OUT;
    return (sb < SCORE.BASE ? Math.min(hive, SCORE.BASE) - (SCORE.BASE - sb) : hive) + pen;
  },

  /**
   * Под точкой (x, y) — глубокая вода на всю ширину бойца: упавший утонет.
   * Мелководье (дно выше линии утопления) и край берега не годятся — боец
   * встанет на дно или зацепится за берег.
   */
  deepWater(x, y) {
    const t = this.scene.terrain;
    for (const dx of [-16, -8, 0, 8, 16]) {
      const ix = Math.round(x + dx);
      if (ix < 0 || ix >= t.width) continue;
      const g = t.surfaceYAt(ix, Math.max(0, Math.round(y)));
      if (g !== null && g < CFG.DROWN_Y + 12) return false;
    }
    return true;
  },

  /**
   * Куда вешать магнит тапом: над водой рядом с целью (поле дотянет и уронит
   * в воду), а нет воды — над самой целью (поднимет и уронит).
   */
  magnetSpot(worm, target, weapon) {
    const t = this.scene.terrain;
    const R = weapon.fieldWeapon.projectile.field.radius;
    const y = target.centerY - 30;
    for (const off of [60, 90, 130, 170]) {
      for (const side of [1, -1]) {
        const x = target.x + side * off;
        if (x < 10 || x > t.width - 10 || off > R - 60) continue;
        if (this.deepWater(x, y) && !t.raycast(target.x, target.centerY, x, y).hit) return { x, y };
      }
    }
    return { x: target.x, y: target.centerY - 70 };
  },

  /**
   * Магнит: поле встало в res. Чужой в радиусе, до которого нет земли на
   * пути, приплывёт к точке над магнитом и получит разряд; потом упадёт:
   * над водой — утонет, с высоты — ушибётся. Кого земля не пустит — берём
   * только если он и так в радиусе разряда. Своих поле не трогает.
   */
  scoreMagnet(res, target, self, weapon) {
    const f = weapon.fieldWeapon.projectile.field;
    const ex = weapon.explosion;
    const t = this.scene.terrain;
    const miss = Math.hypot(res.x - target.x, res.y - target.centerY);
    if (res.kind === 'water' || res.y > CFG.WATER_Y) return SCORE.BASE + miss + 300;
    const hx = res.x, hy = res.y - f.lift;
    const ground = t.surfaceYAt(Math.round(hx), Math.max(0, Math.round(hy)));
    const overWater = this.deepWater(hx, hy);
    let gain = 0;
    for (const w of this.scene.worms) {
      if (!w.alive || (self && this.isOwn(w, self))) continue;
      const d = Math.hypot(res.x - w.x, res.y - w.centerY);
      if (d > f.radius) continue;
      const hp = Math.max(1, w.health ?? 100);
      const k = w.guard ? 0.35 : 1;
      const free = !t.raycast(w.x, w.centerY, hx, hy).hit;
      if (!free) {
        if (d < ex.damageRadius) gain += Math.min(hp, ex.damage * (1 - d / ex.damageRadius));
        continue;
      }
      // Доплыл: висит в lift над магнитом — разряд почти в полную
      let v = ex.damage * (1 - f.lift / ex.damageRadius);
      if (overWater) v = (hp + SCORE.KILL) * 0.8;
      else {
        const drop = (ground ?? CFG.WATER_Y) - hy - CFG.WORM_H / 2;
        if (drop > CFG.FALL_SAFE) v += Math.min(CFG.FALL_DMG_MAX, (drop - CFG.FALL_SAFE) * CFG.FALL_DMG_PER_PX);
        if (v >= hp) v = hp + SCORE.KILL;
      }
      // Союзника чужой команды («История») поле тоже тянет
      gain += (self && this.isOwn(w, self) ? -3 : 1) * Math.min(v, hp + SCORE.KILL) * k;
    }
    return gain ? SCORE.BASE - gain : SCORE.BASE + Math.max(0, miss - ex.damageRadius);
  },

  /** Где осядет облако газа, выпущенное в (x, y): как GasCloud.settle. */
  gasRest(x0, y0, r) {
    const t = this.scene.terrain;
    const W = t.width;
    const lim = Math.min(t.height - 1, CFG.WATER_Y);
    const below = (x, y) => {
      for (let yy = Math.max(0, Math.round(y)); yy < lim; yy++) if (t.solidAt(x, yy)) return yy;
      return lim;
    };
    let x = Math.max(8, Math.min(W - 8, Math.round(x0)));
    let g = below(x, Math.round(y0));
    for (let k = 0; k < GAS_NEW; k++) {
      let best = g + GAS_LIP, bx = null;
      for (const nx of [x - GAS_STEP, x + GAS_STEP]) {
        if (nx < 8 || nx > W - 8) continue;
        const ng = below(nx, g - GAS_LIP);
        if (ng > best) { best = ng; bx = nx; }
      }
      if (bx === null) break;
      x = bx; g = best;
    }
    return { x, y: g - Math.round(r * 0.45) };
  },

  /**
   * Газ: колба — щелчок, главное — облако. Оно стекает в низину и в конце
   * этого же хода травит всех, кто в нём (наверняка), потом ещё два конца
   * хода — если не уйдут (в полцены). Своих травит так же.
   */
  scoreGas(res, target, self, weapon) {
    const base = this.scoreImpacts([res], target, self, weapon.explosion);
    if (res.kind === 'water') return base;
    const g = weapon.gas;
    const c = this.gasRest(res.x, res.y - 12, g.radius);
    let gain = 0, pen = 0;
    for (const w of this.scene.worms) {
      if (!w.alive || Math.hypot(w.x - c.x, w.centerY - c.y) > g.radius) continue;
      if (self && this.isOwn(w, self)) { pen += this.level.selfRisk * 3; continue; }
      const dmg = g.damage * (1 + 0.25 * Math.max(0, g.turns - 1));
      gain += Math.min(dmg, w.health) + (g.damage >= w.health ? SCORE.KILL : 0);
    }
    return (gain ? Math.min(base, SCORE.BASE) - gain : base) + pen;
  },

  /**
   * Ледышка: сколько стоит заморозить тех, кто в радиусе взрыва res.
   * Пропущенный ход врага — примерно один его выстрел; дороже, когда своим
   * грозит добивание, когда врагов больше и когда цель здорова (доживёт до
   * хода). Уже замёрзший и тот, кого добьёт сам взрыв, — не в счёт; свой в
   * радиусе — потерянный ход. Возвращает поправку к оценке (минус — хорошо).
   */
  scoreFreeze(res, self, weapon) {
    if (res.kind === 'out' || res.kind === 'water' || res.y > CFG.WATER_Y) return 0;
    const live = this.scene.worms.filter((w) => w.alive);
    const own = live.filter((w) => self && this.isOwn(w, self));
    const foes = live.length - own.length;
    const danger = own.some((w) => w.health <= 45);
    let out = 0;
    for (const w of live) {
      if (w.y >= CFG.DROWN_Y || Math.hypot(w.x - res.x, w.centerY - res.y) > weapon.freeze) continue;
      if (self && this.isOwn(w, self)) { out += this.level.selfRisk; continue; }
      if (w.iced || w.health <= weapon.explosion.damage * 0.5) continue;
      out -= 22 + Math.min(10, w.health * 0.1) + (danger ? 12 : 0) + (foes > own.length ? 6 : 0);
    }
    return out;
  },

  /**
   * Маяк: удар придёт в конце хода соперника. Прицепился к врагу
   * (BeaconWeapon.stickTo) — от удара не уйти: 0.85 цены. Лёг на землю
   * рядом — цель успеет уйти, польза в треть; замёрзшая не уйдёт. Рядом
   * уже есть метка — вторую туда же не кладём.
   */
  scoreBeacon(res, target, self, weapon) {
    const miss = Math.hypot(res.x - target.x, res.y - target.centerY);
    if (res.kind === 'water' || res.y > CFG.WATER_Y - 2) return SCORE.BASE + miss + 300;
    const hit = res.kind === 'worm' && res.worm ? res.worm : null;
    const stuck = weapon.stickTo(this.scene, res.x, res.y, self, hit);
    const at = stuck ?? hit ?? res;
    const mx = at.x, my = at.y;
    for (const m of this.scene.marks ?? []) {
      if (m.alive !== false && Math.hypot(m.x - mx, m.y - my) < 70) return SCORE.BASE + 60;
    }
    const s = this.scoreImpacts([{ kind: 'terrain', x: mx, y: my, worm: null }], target, self, weapon.explosion);
    if (s >= SCORE.BASE) return s;
    return SCORE.BASE - (SCORE.BASE - s) * (stuck ? 0.85 : target.iced ? 1 : 0.35);
  },
};
