import { bodies } from '../core/bodies.js';
import { CFG } from '../config.js';
import { WEAPONS } from '../weapons/index.js';
import { TeleportWeapon } from '../weapons/Weapon.js';
import { simulateFlight, ghostFlight, muzzle } from './ballistics.js';
import { AMMO_COST, kindOf } from './levels.js';
import { SCORE } from './scoring.js';

/**
 * Решатели бота: лучший выстрел одним стволом по одной цели — без промаха
 * (промах по уровню добавляет Bot.withError уже к выбранному).
 *
 * Экспорт: solverMethods — методы, которые Bot.js кладёт на Bot.prototype:
 * solve (развилка по kindOf), solveFlight, solveBeam, beamHit, solveBat,
 * solveAir, solvePlaced, teleportShot, ammoCost. Лучи со своим правилом
 * (цепная молния, вуду, лазер) решает special.js; призрак, бур, овца, магнит
 * и остальное летящее — solveFlight (тап в полёте — splitAt). Зовут их Bot.bestAgainst,
 * secondShot, decide, а снаружи — tests/single.mjs и tools/ads/* (solve) и
 * tools/sim/agent.js (SimBot.bestShot → solve).
 *
 * Решение: {angle, power, facing, weapon (индекс в WEAPONS), score,
 * retreatTo?, splitAt?, time?} — angle в радианах от горизонта (вверх
 * положительный), power 0…1, facing ±1. score — по шкале scoring.js плюс
 * цена патрона (ammoCost).
 *
 * Подводные камни: всё считается настоящей физикой ballistics.js и теми же
 * точками, что у самих стволов (muzzle, AirstrikeWeapon.plan/targetPoint,
 * шаг луча InstantWeapon.fire). Поменялся ствол — проверь его решатель.
 * Бойца решатели не двигают, кроме teleportShot: он на время прикидки
 * ставит worm.x/y в точку переноса и возвращает обратно.
 */

/** Сила удара бота битой и апперкотом: толчок как до шкалы удара (BatWeapon.powerScale). */
const BAT_POWER = 0.8;
export const solverMethods = {
  /**
   * Лучший выстрел этим стволом по цели (без промаха).
   * @returns {{angle, power, facing, weapon, score, retreatTo?, splitAt?}|null}
   */
  solve(worm, target, weaponIndex) {
    switch (kindOf(WEAPONS[weaponIndex])) {
      case 'beam': return this.solveBeam(worm, target, weaponIndex);
      case 'bat': return this.solveBat(worm, target, weaponIndex);
      case 'air': return this.solveAir(worm, target, weaponIndex);
      case 'placed': return this.solvePlaced(worm, target, weaponIndex);
      case 'chain': return this.solveChain(worm, target, weaponIndex);
      case 'voodoo': return this.solveVoodoo(worm, target, weaponIndex);
      case 'laser': return this.solveLaser(worm, target, weaponIndex);
      case 'ballistic': case 'mine': case 'ghost': return this.solveFlight(worm, target, weaponIndex);
      default: return null;
    }
  },

  /**
   * Сколько стоит потратить патрон этого ствола: по редкости, и тем
   * дешевле, чем больше их осталось, — последнюю гранату бот бережёт, а
   * три подряд в сундуке не держит.
   */
  ammoCost(weapon) {
    if (weapon.startAmmo === null) return 0;
    const left = this.scene.turn.ammoOf(WEAPONS.indexOf(weapon));
    const cost = (AMMO_COST[weapon.rarity] ?? 6) / Math.max(1, Math.min(3, left));
    return this.level.pro ? cost / 2 : cost;            // профи патронов на потом не копит
  },

  /**
   * Перебор углов и сил с уточнением вокруг лучшего — настоящей физикой
   * ствола. Считается на одном ходу один раз, не в каждом кадре.
   */
  solveFlight(worm, target, weaponIndex) {
    const weapon = WEAPONS[weaponIndex];
    const facing = target.x >= worm.x ? 1 : -1;
    const lo = -CFG.AIM_ANGLE_LIMIT, hi = CFG.AIM_ANGLE_LIMIT;
    const cost = this.ammoCost(weapon);

    let best = null;
    const wp = weapon.projectile;
    // Призрак земли не видит: свой полёт (ballistics.ghostFlight); фитиль у
    // него — только срок жизни, сетка полная
    const ghost = kindOf(weapon) === 'ghost';
    const flight = ghost ? ghostFlight : simulateFlight;
    const plain = ghost || (!wp.bounciness && !wp.fuse && !wp.walker);
    // Граната рвётся от тапа (tapBoom): бот «тапает» в миг, когда она ближе
    // всего к цели, — взрыв в воздухе над головой. Овца и магнит — нет:
    // у овцы тап на бегу, у магнита — поле, а не взрыв
    // Крот и сам рвётся у цели под землёй: ловить его тапом в воздухе ни к чему
    const airburst = wp.tapBoom && !wp.walker && !weapon.fieldWeapon && !(wp.digRadius > 0);
    const top = [];      // лучшие кандидаты — для проверки на дрожь руки
    const fly = (angle, power, splitAt = null, near = null) => {
      const dx = Math.cos(angle) * facing;
      const dy = -Math.sin(angle);
      const m = muzzle(this.scene, worm, dx, dy);
      const speed = power * CFG.AIM_MAX_POWER;
      const opts = splitAt != null ? { splitAt } : near ? { near } : undefined;
      const res = flight(this.scene, m.x, m.y, dx * speed, dy * speed, weapon, worm, opts);
      if (near && opts.nearT != null) res.burst = { kind: 'terrain', x: opts.nearPX, y: opts.nearPY, worm: null, time: opts.nearT };
      return res;
    };
    // Магнит тапом вешают не в цель, а рядом над водой (special.magnetSpot);
    // овца сама сообщает, когда она ближе всего к цели (res.tapAt)
    const aimAt = weapon.fieldWeapon ? this.magnetSpot(worm, target, weapon)
      : airburst || wp.walker ? { x: target.x, y: target.centerY } : null;
    const keep = (shot) => {
      if (!best || shot.score < best.score) best = shot;
      top.push(shot);
      if (top.length > 6) { top.sort((a, b) => a.score - b.score); top.length = 3; }
    };
    const tryShot = (angle, power) => {
      const res = fly(angle, power, null, aimAt);
      const score = this.scoreShot(res, target, worm, weapon) + cost;
      const shot = { angle, power, facing, weapon: weaponIndex, score, time: res.time };
      if (res.tapAt != null) shot.splitAt = res.tapAt;
      keep(shot);
      // Тот же бросок, но подорванный тапом над целью
      if (res.burst && res.burst.time > 0.15) {
        const bs = this.scoreShot(res.burst, target, worm, weapon) + cost;
        keep({ angle, power, facing, weapon: weaponIndex, score: bs, time: res.burst.time, splitAt: res.burst.time });
      }
    };

    // Отскоки и фитиль считать дороже прямого полёта, а точнее от мелкой
    // сетки они не становятся: исход всё равно решает рельеф. Сетка реже
    const grid = this.grid ?? this.level;
    const n = plain ? grid.coarse : Math.max(7, grid.coarse - 4);
    const refine = plain ? grid.refine : Math.min(1, grid.refine);
    for (let i = 0; i < n; i++) {
      const angle = lo + ((hi - lo) * i) / (n - 1);
      for (let p = 0.35; p <= 1.001; p += 0.1625) tryShot(angle, p);
    }
    if (!best) return null;

    let stepA = (hi - lo) / (n - 1) / 2;
    let stepP = 0.08;
    for (let r = 0; r < refine; r++) {
      const { angle, power } = best;
      for (const da of [-stepA, 0, stepA]) {
        for (const dp of [-stepP, 0, stepP]) {
          const a = Math.min(hi, Math.max(lo, angle + da));
          const p = Math.min(1, Math.max(0.2, power + dp));
          tryShot(a, p);
        }
      }
      stepA /= 2; stepP /= 2;
    }
    // Идеальный бросок мало что значит, если чуть дрогнувшая рука уводит
    // гранату в другую сторону бугра, а ракету — в край уступа. Лучшие
    // кандидаты переоцениваем как среднее по броскам с промахом этого
    // уровня — берём тот, что надёжен, а не тот, что красив. Так и стволы
    // сравниваются честно: у прыгучих разброс исхода больше
    if (top.length) {
      top.sort((a, b) => a.score - b.score);
      const da = Math.max(this.level.pro ? 0.004 : 0.012, this.level.angleErr * 0.7);
      const dp = Math.max(this.level.pro ? 0.004 : 0.015, this.level.powerErr * 0.7);
      let robust = null;
      for (const c of top.slice(0, 3)) {
        let sum = c.score;
        for (const [ja, jp] of [[da, 0], [-da, 0], [0, dp], [0, -dp]]) {
          const a = Math.min(hi, Math.max(lo, c.angle + ja));
          const p = Math.min(1, Math.max(0.2, c.power * (1 + jp)));
          sum += this.scoreShot(fly(a, p, c.splitAt ?? null), target, worm, weapon) + cost;
        }
        const score = sum / 5;
        if (!robust || score < robust.score) robust = { ...c, score };
      }
      best = robust;
    }
    // Сплит-ракета: пробуем разделить её незадолго до удара — веер из трёх
    // накрывает того, кто прячется за бугром
    if (weapon.projectile.split && best.time > 0.5) {
      const base = best;
      for (const before of [0.22, 0.38]) {
        const at = base.time - before;
        const score = this.scoreShot(fly(base.angle, base.power, at), target, worm, weapon) + cost;
        if (score < best.score) best = { ...base, score, splitAt: at };
      }
    }
    return best;
  },

  /**
   * Дробовик: луч, ветра и дуги нет. Целимся в корпус, в голову и в ноги —
   * что не перекрыто землёй. Дробь — веером (weapon.pellets, pelletDirs):
   * каждая дробина — свой луч, попадания складываются. Два выстрела за ход:
   * второй чаще всего тоже в цель, но толчок от первого может её сдвинуть.
   */
  solveBeam(worm, target, weaponIndex) {
    const weapon = WEAPONS[weaponIndex];
    const facing = target.x >= worm.x ? 1 : -1;
    const turn = this.scene.turn;
    const shots = turn.weaponIndex === weaponIndex && turn.shotsLeft < weapon.shots ? turn.shotsLeft : weapon.shots;
    let best = null;
    for (const oy of [0, -9, 9]) {
      const ty = target.centerY + oy;
      const ang = Math.atan2(-(ty - worm.centerY), Math.abs(target.x - worm.x));
      if (Math.abs(ang) > CFG.AIM_ANGLE_LIMIT) continue;
      const dx = Math.cos(ang) * facing, dy = -Math.sin(ang);
      const m = muzzle(this.scene, worm, dx, dy);
      const one = this.scoreImpacts(this.pelletHits(m.x, m.y, dx, dy, weapon, worm), target, worm, weapon.explosion);
      // Второй выстрел: ожидаемо ещё ~70% урона первого
      const more = Math.max(0, SCORE.BASE - one) * 0.7;
      const score = one - (shots > 1 ? (this.level.pro ? Math.min(25, more) : more) : 0) + this.ammoCost(weapon);
      if (!best || score < best.score) best = { angle: ang, power: 0.35, facing, weapon: weaponIndex, score };
    }
    return best;
  },

  /**
   * Куда легла дробь — тем же веером, что InstantWeapon.fire: на дробину по
   * исходу ('worm' — попала в бойца, в его центр, как в игре; 'out' — ушла
   * за край). Попавшие в одного бойца scoreImpacts сложит сам.
   */
  pelletHits(x, y, dx, dy, weapon, owner) {
    const out = [];
    for (const d of weapon.pelletDirs ? weapon.pelletDirs(dx, dy) : [{ dx, dy }]) {
      const hit = this.beamHit(x, y, d.dx, d.dy, weapon.range, owner);
      if (hit.out) out.push({ kind: 'out', x: hit.x, y: hit.y, worm: null });
      else if (hit.worm) out.push({ kind: 'worm', x: hit.worm.x, y: hit.worm.centerY, worm: hit.worm });
      else out.push({ kind: 'terrain', x: hit.x, y: hit.y, worm: null });
    }
    return out;
  },

  /** Куда упрётся луч дробовика — тем же шагом, что InstantWeapon.fire. */
  beamHit(x, y, dx, dy, range, owner) {
    const s = this.scene, all = bodies(s);
    let hx = x, hy = y;
    for (let d = 0; d <= range; d += 2) {
      hx = x + dx * d; hy = y + dy * d;
      if (hx < 0 || hx > s.terrain.width || hy > s.terrain.height) return { x: hx, y: hy, worm: null, out: true };
      for (const w of all) if (w.alive && w !== owner && w.containsPoint(hx, hy)) return { x: hx, y: hy, worm: w };
      if (s.terrain.solidAt(hx, hy)) return { x: hx, y: hy, worm: null };
    }
    return { x: hx, y: hy, worm: null, out: true };
  },

  /**
   * Бита (и апперкот): бьёт всех в секторе перед собой, урон мелкий —
   * весь смысл в толчке (weapon.impulse). Прикидываем, куда улетит цель: в воду или за край — это
   * добивание, с обрыва — урон от падения. Чуть не достаёт — считаем с той
   * точки, куда вынесет рывок (BatWeapon.lunge).
   */
  solveBat(worm, target, weaponIndex) {
    // Бита и апперкот обходят только бойцов, не псевдоцели монстров.
    if (target.monster) return null;
    const weapon = WEAPONS[weaponIndex];
    const facing = target.x >= worm.x ? 1 : -1;
    const at = weapon.lunge(this.scene, worm, facing) ?? worm;
    const ox = at.x, oy = at.y - (worm.y - worm.centerY);
    const gapX = (target.x - ox) * facing;
    if (gapX < -6 || gapX > weapon.range || Math.abs(target.centerY - oy) > weapon.range * 0.8) return null;
    const hp = target.health ?? 100;
    // Своих рядом бита тоже задевает
    let self = 0;
    for (const w of this.scene.worms) {
      if (!w.alive || w === worm || !this.isOwn(w, worm)) continue;
      const gx = (w.x - ox) * facing;
      if (gx >= -6 && gx <= weapon.range && Math.abs(w.centerY - oy) <= weapon.range * 0.8) self += this.level.selfRisk * 4;
    }
    let best = null;
    for (const ang of [0.05, 0.35, 0.7]) {
      // Толчок — той же формулой, что у самого удара (бита — вбок и вверх, апперкот — вверх)
      const { ix: kx, iy: ky } = weapon.impulse(Math.cos(ang) * facing, weapon.powerScale(BAT_POWER));
      // Цель летит точкой из своего центра; себя же она не задевает
      const fly = simulateFlight(this.scene, target.x, target.centerY, kx, ky,
        { projectile: { gravityScale: 1, windScale: 0 } }, target);
      let value = weapon.explosion.damage;
      const drop = fly.y - target.centerY;
      if (fly.kind === 'water' || fly.kind === 'out' || fly.y > CFG.DROWN_Y) value = hp + SCORE.KILL;
      else if (drop > CFG.FALL_SAFE) value += Math.min(CFG.FALL_DMG_MAX, (drop - CFG.FALL_SAFE) * CFG.FALL_DMG_PER_PX);
      if (value >= hp) value = hp + SCORE.KILL;
      const score = SCORE.BASE - value + self + this.ammoCost(weapon);
      if (!best || score < best.score) best = { angle: ang, power: BAT_POWER, facing, weapon: weaponIndex, score };
    }
    return best;
  },

  /**
   * Авиаудар: сторона — куда смотрит ствол, дальность — сила. Ракеты
   * считаем по одной, из тех же точек, что AirstrikeWeapon.fire (план —
   * weapon.plan: и авиаудар, и истукан).
   */
  solveAir(worm, target, weaponIndex) {
    const weapon = WEAPONS[weaponIndex];
    // Башня: удар — в точку прицела; ракеты приходят на этаж под ней
    if (weapon.tall(this.scene)) {
      const reach = weapon.reachOf(this.scene);
      let hit = null;
      for (const off of [-24, 0, 24]) {
        const dx = target.x + off - worm.x, dy = target.centerY - worm.centerY;
        const power = Math.hypot(dx, dy) / reach;
        if (power < CFG.CHARGE_MIN + 0.06 || power > 1) continue;
        const facing = dx >= 0 ? 1 : -1;
        const angle = Math.atan2(-dy, Math.abs(dx));
        const speed = power * CFG.AIM_MAX_POWER;
        const plan = weapon.plan(this.scene, worm, Math.cos(angle) * facing * speed, -Math.sin(angle) * speed);
        const impacts = plan.missiles.map((m) => ({ kind: 'terrain', x: m.landX, y: plan.t.y }));
        const score = this.scoreImpacts(impacts, target, worm, weapon.missileWeapon.explosion) + this.ammoCost(weapon);
        if (!hit || score < hit.score) hit = { angle, power, facing, weapon: weaponIndex, score };
      }
      return hit;
    }
    const side = target.x >= worm.x ? 1 : -1;
    let best = null;
    for (const off of [-36, -12, 12, 36]) {
      const power = (Math.abs(target.x - worm.x) + off * side) / weapon.reach;
      if (power < CFG.CHARGE_MIN + 0.06 || power > 1) continue;
      const speed = power * CFG.AIM_MAX_POWER * Math.SQRT1_2;
      const impacts = weapon.plan(this.scene, worm, side * speed, -speed).missiles
        .map((m) => simulateFlight(this.scene, m.x, m.y, m.vx, m.vy, weapon.missileWeapon, worm));
      const score = this.scoreImpacts(impacts, target, worm, weapon.missileWeapon.explosion) + this.ammoCost(weapon);
      if (!best || score < best.score) best = { angle: Math.PI / 4, power, facing: side, weapon: weaponIndex, score };
    }
    return best;
  },

  /**
   * Динамит под ноги: враг рядом, и есть куда уйти ногами дальше радиуса
   * взрыва, — иначе это самоподрыв. retreatTo — куда уходить после выстрела.
   */
  solvePlaced(worm, target, weaponIndex) {
    const weapon = WEAPONS[weaponIndex];
    const R = weapon.explosion.damageRadius;
    let away = null;
    for (const spot of this.walkableSpots(worm, 240, [150, 180, 210, 240])) {
      if (Math.abs(spot.x - worm.x) < R + 15) continue;
      const fromFoe = Math.abs(spot.x - target.x);
      if (!away || fromFoe > away.fromFoe) away = { x: spot.x, fromFoe };
    }
    if (!away) return null;
    const score = this.scoreImpacts([{ kind: 'terrain', x: worm.x, y: worm.y - 6 }], target, null, weapon.explosion, worm)
      + this.ammoCost(weapon);
    return { angle: 0, power: 0.35, facing: away.x > worm.x ? 1 : -1, weapon: weaponIndex, score, retreatTo: away.x };
  },

  /**
   * Телепорт: ход кончается переносом, так что выбираем точку, откуда
   * следующим ходом будет хороший выстрел и где не стоишь у врага под
   * носом (а если поднимается вода — повыше). here — лучший выстрел с места.
   */
  teleportShot(worm, here, drowning) {
    const wi = WEAPONS.findIndex((w) => w instanceof TeleportWeapon);
    if (wi < 0 || !this.level.weapons.includes(WEAPONS[wi].id) || this.scene.turn.ammoOf(wi) <= 0) return null;
    const weapon = WEAPONS[wi];
    const foes = this.foes(worm);
    if (!foes.length) return null;
    const x0 = worm.x, y0 = worm.y;
    let best = null;
    for (const facing of [-1, 1]) {
      for (const angle of [0.2, 0.6, 1.0]) {
        for (const power of [0.3, 0.55, 0.8]) {
          const speed = power * CFG.AIM_MAX_POWER;
          const t = weapon.targetPoint(this.scene, worm, Math.cos(angle) * facing * speed, -Math.sin(angle) * speed);
          if (t.water || t.y > CFG.DROWN_Y - 40 || (drowning && t.y > worm.y - 60)) continue;
          // Точка, где телепорт не нашёл места (в толще земли), — не годится
          if (!worm.bodyClear(t.x, t.y) || !worm.supported(t.x, t.y)) continue;
          const near = Math.min(...foes.map((f) => Math.hypot(f.x - t.x, f.y - t.y)));
          if (near < 140) continue;
          worm.x = t.x; worm.y = t.y;
          const shot = this.bestShot(worm, 1, { weapons: ['bazooka'] });
          worm.x = x0; worm.y = y0;
          if (!shot) continue;
          const score = shot.score + 25 + this.ammoCost(weapon);
          if (!best || score < best.score) best = { angle, power, facing, weapon: wi, score };
        }
      }
    }
    // Переносимся, только если оттуда правда лучше, чем стрелять отсюда
    if (!best || (here && !drowning && best.score > here.score - 30)) return null;
    return best;
  },
};
