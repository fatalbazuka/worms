import { storyHomingTarget, storyTargets } from '../core/storyTargets.js';
import { bodies, gapTo, sameSide } from '../core/bodies.js';
import { DIG_SPEED, DIG_SENSE } from '../entities/ProjectileMotion.js';
import { CFG } from '../config.js';

/**
 * Просчёт полёта снаряда без самого снаряда.
 *
 * Бот не «знает» правильный ответ и не читает его из формулы: он гоняет тот
 * же интегратор, что и настоящий снаряд, по той же маске земли. Формулы
 * баллистики тут не хватило бы — остров дырявый, между стволом и целью
 * бывает холм, и попадание решает именно рельеф.
 *
 * simulateShot — только прямой полёт до первого касания (им пользуются и
 * тесты). simulateFlight — полёт с повадками ствола: отскоки и фитиль
 * гранаты, попрыгунчик, липучка, пролом гири, бурение крота, доворот
 * самонаводки (и пчёл: homeSpeed), возврат бумеранга, мина, сплит-ракета,
 * бег овцы (walkerFlight). По нему бот и выбирает ствол: граната за бугор,
 * кассета в яму, самонаводка за угол. ghostFlight — полёт призрака: сквозь
 * землю, до бойца, тапа или фитиля (его зовёт решатель напрямую: призрак
 * отличается классом снаряда, а не полем projectile).
 *
 * Экспорты: simulateShot, simulateFlight, ghostFlight, muzzle. Зовут: ai/solvers.js
 * (бот), ui/coachAim.js (подсказка прицела), tests/single.mjs и
 * tests/duel.mjs (simulateShot + muzzle).
 *
 * Результат: { kind, x, y, worm, time, parts?, hits?, tapAt? } — kind 'terrain' |
 * 'worm' | 'water' | 'out' | 'fuse' | 'mine' | 'boomerang' | 'split'.
 * tapAt (овца) — когда её лучше подорвать тапом: она в этот миг ближе всего к opts.near.
 *
 * Инварианты:
 *   • шаг — как у entities/Projectile.js: DT 1/60, до первого касания
 *     крупный подшаг, после — CFG.SUBSTEPS; ownerGrace 0.12 с; боец на
 *     отрезке — шагом 4 px; нормаль — радиус 5; самонаводка — радиус 700 px,
 *     скорость не ниже 380; пролом гири — трубка ±13 px. Поменял Projectile —
 *     поменяй и здесь (сверка есть только для базуки, tests/single.mjs);
 *   • горячий код: тысячи полётов на решение — никаких объектов и замыканий
 *     на подшаг; функции ниже simulateFlight зовутся раз на касание;
 *   • земля и сцена не меняются; CFG.WATER_Y читается живым (потоп).
 *
 * Подводные камни: simulateShot не видит ignoreWorm вовсе, а simulateFlight
 * задевает своего после ownerGrace; 'water' — и твердь ниже WATER_Y; у
 * бумеранга time всегда 0.
 */

const DT = 1 / 60;
const SUBSTEPS = 2;              // вдвое меньше, чем в игре: точности хватает
const MAX_TIME = 8;              // дольше снаряд всё равно не живёт

/**
 * @returns {{kind:'terrain'|'worm'|'water'|'out', x:number, y:number,
 *            worm:object|null, time:number}}
 */
export function simulateShot(scene, x0, y0, vx, vy, weapon, ignoreWorm = null) {
  const terrain = scene.terrain;
  const p = weapon.projectile;
  const wind = scene.wind;
  const W = terrain.width, H = terrain.height, solid = terrain.solid;
  const gravity = CFG.GRAVITY * (p.gravityScale ?? 1);
  const push = wind * (p.windScale ?? 1);
  const drag = p.drag > 0 ? p.drag : 0;
  // Двигатель базуки (ProjectileMotion._ignite): с вершины дуги — прямо
  const cruise = p.cruise > 0 ? p.cruise : 0;
  const boost = p.cruiseBoost ?? 1;
  let cruiseLeft = 0, cruised = !cruise;

  // Бойцы за время полёта не двигаются: их прямоугольники считаем один
  // раз (как Worm.containsPoint), а не через геттеры на каждом подшаге
  const boxes = wormBoxes(scene, ignoreWorm);
  const monsters = storyTargets(scene);

  let x = x0, y = y0;
  const sub = DT / SUBSTEPS;
  const dragK = drag ? Math.exp(-drag * sub) : 1;

  for (let t = 0; t < MAX_TIME; t += DT) {
    for (let s = 0; s < SUBSTEPS; s++) {
      vx += push * sub;
      if (cruiseLeft > 0) cruiseLeft -= sub;
      else {
        vy += gravity * sub;
        if (!cruised && vy >= 0) { cruised = true; cruiseLeft = cruise; vx *= boost; vy *= boost; }
      }
      if (drag) { vx *= dragK; vy *= dragK; }

      const nx = x + vx * sub;
      const ny = y + vy * sub;

      if (nx < -80 || nx > W + 80 || ny > H + 120) {
        const kind = ny > CFG.WATER_Y && nx > 0 && nx < W ? 'water' : 'out';
        return { kind, x: nx, y: ny, worm: null, time: t };
      }

      for (let i = 0; i < boxes.length; i += 5) {
        if (nx >= boxes[i + 1] && nx <= boxes[i + 2] && ny >= boxes[i + 3] && ny <= boxes[i + 4]) {
          return { kind: 'worm', x: nx, y: ny, worm: boxes[i], time: t };
        }
      }

      if (monsters.length) {
        const hit = monsterImpact(monsters, x, y, nx, ny, t);
        if (hit) return hit;
      }

      // Та же попиксельная трассировка, что Terrain.raycast, только без
      // объекта на каждый подшаг: их выходили миллионы за одно решение
      const dx = nx - x, dy = ny - y;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
      const sx = dx / steps, sy = dy / steps;
      for (let i = 1; i <= steps; i++) {
        const rx = x + sx * i, ry = y + sy * i;
        const ix = rx | 0, iy = ry | 0;
        if (ix >= 0 && ix < W && iy >= 0 && iy < H && solid[iy * W + ix] === 1) {
          return { kind: ry >= CFG.WATER_Y ? 'water' : 'terrain', x: rx, y: ry, worm: null, time: t };
        }
      }
      x = nx; y = ny;
    }
  }
  return { kind: 'out', x, y, worm: null, time: MAX_TIME };
}

/**
 * Точка вылета: та же, что у настоящего выстрела, — иначе бот считал бы
 * траекторию из точки, в которой снаряда никогда не будет.
 */
export function muzzle(scene, worm, dx, dy) {
  const ray = scene.terrain.raycast(
    worm.x, worm.centerY,
    worm.x + dx * CFG.MUZZLE_OFFSET, worm.centerY + dy * CFG.MUZZLE_OFFSET,
  );
  return ray.hit ? { x: ray.freeX, y: ray.freeY } : { x: ray.x, y: ray.y };
}

/**
 * Полёт со всеми повадками ствола — тем же шагом, что у Projectile, только
 * без самого снаряда и без разрушения земли. Чем кончилось:
 *   kind — 'terrain' | 'worm' | 'water' | 'out' (как simulateShot),
 *          'fuse' (фитиль догорел там, где лежит), 'mine' (мина легла),
 *          'boomerang' (вернулся или упёрся; урон — в hits),
 *          'split' (сплит-ракета разделилась; итог — в parts);
 *   x, y — точка взрыва; worm — в кого попал напрямую; time — когда.
 *
 * opts.splitAt — через сколько секунд делить сплит-ракету (как тап игрока);
 * у гранаты и магнита (projectile.tapBoom) тот же тап — подрыв на месте:
 * итог 'terrain' в точке полёта на этот миг.
 * opts.near {x, y} — запомнить, когда снаряд ближе всего пролетел мимо
 * этой точки (до первого касания земли): пишется в тот же opts — nearT,
 * nearPX, nearPY (без объекта на подшаг). Так бот находит, где подорвать
 * гранату тапом прямо над целью.
 *
 * Самый горячий код бота: за решение — тысячи полётов, а решение стоит
 * кадр. Поэтому без замыканий и объектов на шаг, а ствол без повадок
 * (базука, ракеты авиаудара) идёт прежним коротким путём — simulateShot.
 */
export function simulateFlight(scene, x0, y0, vx, vy, weapon, owner = null, opts = null) {
  const p = weapon.projectile;
  if (p.walker) return walkerFlight(scene, x0, y0, vx, vy, p, owner, opts);
  // С тапом (opts: магнит без повадок тоже зависает по тапу) — общим путём
  if (!opts && isPlainProjectile(p)) return simulateShot(scene, x0, y0, vx, vy, weapon, owner);
  if (p.boomerang) return boomerangFlight(scene, x0, y0, vx, vy, p, owner);

  const terrain = scene.terrain;
  const W = terrain.width, H = terrain.height, solid = terrain.solid;
  const gravity = CFG.GRAVITY * (p.gravityScale ?? 1);
  const windA = scene.wind * (p.windScale ?? 1);
  // Отскок чувствителен к шагу: с вдвое крупным шагом граната отскакивала
  // от другой точки склона и катилась не туда. Поэтому после первого
  // касания — шаг игры, а до него, на гладкой дуге, хватает крупного
  let subs = SUBSTEPS;
  let sub = DT / subs;
  const dragOf = (h) => (p.drag > 0 ? Math.exp(-p.drag * h) : 1);
  let dragK = dragOf(sub);
  const rules = scene.rules ?? {};
  const bounce = (p.bounciness ?? 0) * (rules.bounce ?? 1);
  const friction = (p.friction ?? 0.75) * (rules.roll ?? 1);
  const team = owner?.team;
  const splitAt = opts?.splitAt ?? null;
  const homeDelay = p.homeDelay ?? 0.6;
  const maxTime = Math.min(MAX_TIME, CFG.PROJECTILE_MAX_LIFE);
  const cruise = p.cruise > 0 ? p.cruise : 0;
  const boost = p.cruiseBoost ?? 1;
  let cruiseLeft = 0, cruised = !cruise;
  const nearX = opts?.near?.x, nearY = opts?.near?.y;
  let nearD = Infinity;

  const boxes = wormBoxes(scene, null);
  const monsters = storyTargets(scene);
  let tubeX = -1e9, tubeY0 = 0, tubeY1 = -1;   // пролом гири: тут земли уже нет

  let x = x0, y = y0;
  let fuse = p.fuse || 0;
  let bounces = 0, pierced = 0, touched = false;
  let dug = false;                             // крот уже рыл: снова встретит землю — взрыв

  for (let t = 0; t < maxTime; t += DT) {
    // Коснулся земли — со следующего кадра мелкий шаг, как в игре
    if (touched && subs !== CFG.SUBSTEPS) { subs = CFG.SUBSTEPS; sub = DT / subs; dragK = dragOf(sub); }
    if (fuse > 0) {
      fuse -= DT;
      if (fuse <= 0) return { kind: 'fuse', x, y, worm: null, time: t };
    }
    for (let s = 0; s < subs; s++) {
      const age = t + s * sub;
      if (splitAt !== null && age >= splitAt) {
        if (p.tapBoom) return { kind: 'terrain', x, y, worm: null, time: age };
        return { kind: 'split', x, y, worm: null, time: age, parts: splitParts(scene, x, y, vx, vy, p) };
      }
      if (nearX !== undefined && !touched) {
        const d = (x - nearX) * (x - nearX) + (y - nearY) * (y - nearY);
        if (d < nearD) { nearD = d; opts.nearT = age; opts.nearPX = x; opts.nearPY = y; }
      }
      const locked = p.homing && age >= homeDelay;
      if (locked) {
        // Доворот к ближайшему врагу стрелка, как Projectile._steer
        let foe = null, bd = 700;
        for (let i = 0; i < boxes.length; i += 5) {
          const w = boxes[i];
          if (team != null && sameSide(scene, w.team, team)) continue;
          const d = Math.hypot(w.x - x, w.centerY - y);
          if (d < bd) { bd = d; foe = w; }
        }
        foe = storyHomingTarget(scene, owner, x, y, bd) ?? foe;
        if (foe) {
          const cur = Math.atan2(vy, vx);
          let d = Math.atan2(foe.centerY - y, foe.x - x) - cur;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          const turn = Math.max(-p.homing * sub, Math.min(p.homing * sub, d));
          const speed = Math.max(p.homeSpeed ?? 380, Math.hypot(vx, vy));
          vx = Math.cos(cur + turn) * speed;
          vy = Math.sin(cur + turn) * speed;
        }
      }
      vx += windA * (locked ? 0.2 : 1) * sub;
      if (cruiseLeft > 0) cruiseLeft -= sub;
      else {
        if (!locked) vy += gravity * sub;
        if (!cruised && vy >= 0) { cruised = true; cruiseLeft = cruise; vx *= boost; vy *= boost; }
      }
      if (dragK !== 1) { vx *= dragK; vy *= dragK; }
      const nx = x + vx * sub, ny = y + vy * sub;

      if (nx < -80 || nx > W + 80 || ny > H + 120) {
        return { kind: ny > CFG.WATER_Y && nx > 0 && nx < W ? 'water' : 'out', x: nx, y: ny, worm: null, time: age };
      }
      if (ny < -3000) return { kind: 'out', x: nx, y: ny, worm: null, time: age };

      // Боец на отрезке — шагом в 4 px, как Projectile._wormOnSegment;
      // своего снаряд не трогает первые 0.12 с (ownerGrace)
      const segSteps = Math.max(1, Math.ceil(Math.hypot(nx - x, ny - y) / 4));
      for (let i = 0; i < boxes.length; i += 5) {
        if (boxes[i] === owner && age < 0.12) continue;
        const bl = boxes[i + 1], br = boxes[i + 2], bt = boxes[i + 3], bb = boxes[i + 4];
        // Отрезок целиком в стороне от бойца — не шагаем по нему
        if (Math.max(x, nx) < bl || Math.min(x, nx) > br || Math.max(y, ny) < bt || Math.min(y, ny) > bb) continue;
        for (let k = 1; k <= segSteps; k++) {
          const wx = x + ((nx - x) * k) / segSteps, wy = y + ((ny - y) * k) / segSteps;
          if (wx >= bl && wx <= br && wy >= bt && wy <= bb) return { kind: 'worm', x: wx, y: wy, worm: boxes[i], time: age };
        }
      }

      if (monsters.length) {
        const hit = monsterImpact(monsters, x, y, nx, ny, age);
        if (hit) return hit;
      }

      // Попиксельно по маске; hx, hy — первая твердь, fx, fy — последняя свободная
      const dx = nx - x, dy = ny - y;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy)));
      const sx = dx / steps, sy = dy / steps;
      let hit = false, hx = 0, hy = 0, fx = x, fy = y;
      for (let i = 1; i <= steps; i++) {
        const rx = x + sx * i, ry = y + sy * i;
        const ix = rx | 0, iy = ry | 0;
        if (ix >= 0 && ix < W && iy >= 0 && iy < H && solid[iy * W + ix] === 1
          && !(Math.abs(ix - tubeX) <= 13 && iy >= tubeY0 && iy <= tubeY1)) {
          hit = true; hx = rx; hy = ry;
          break;
        }
        fx = rx; fy = ry;
      }
      if (!hit) { x = nx; y = ny; continue; }

      if (p.deploy === 'mine') return { kind: 'mine', x: fx, y: fy, worm: null, time: age };
      if (p.sticky) return { kind: 'terrain', x: fx, y: fy, worm: null, time: age + (fuse > 0 ? fuse : (p.stickFuse || 3)) };
      if (p.pierce > 0 && pierced < (p.pierceTimes ?? 1)) {
        // Сплошная толща — рвётся на поверхности (ProjectileMotion._pierce)
        if (!openBelow(solid, W, H, Math.round(hx), Math.round(hy), p.pierce * ((p.pierceTimes ?? 1) - pierced) + 13)) {
          return { kind: 'terrain', x: hx, y: hy, worm: null, time: age };
        }
        pierced++;
        tubeX = Math.round(hx); tubeY0 = Math.round(hy) - 13; tubeY1 = Math.round(hy) + p.pierce + 13;
        x = hx; y = hy;
        vx *= 0.25;
        vy = Math.max(vy, 260);
        continue;
      }
      if (p.digRadius > 0 && !dug) {
        const end = digEnd(scene, hx, hy, vx, vy, p, owner, age);
        if (end.kind !== 'exit') return end;
        // Прошёл насквозь — летит дальше с той стороны
        dug = true;
        x = end.x; y = end.y;
        continue;
      }
      if (bounce > 0) {
        const n = surfaceNormal(solid, W, H, hx, hy);
        const v = bounceOff(vx, vy, n.nX, n.nY, bounce, friction);
        vx = v.vx; vy = v.vy;
        touched = true;
        if (p.maxBounces > 0 && (++bounces >= p.maxBounces || Math.hypot(vx, vy) < 42)) {
          return { kind: 'terrain', x: fx, y: fy, worm: null, time: age };
        }
        x = fx + n.nX * 1.5;
        y = fy + n.nY * 1.5;
        const rest = restAfterBounce(boxes, x, y, Math.hypot(vx, vy), fuse, age);
        if (rest) return rest;
        continue;
      }
      // Заряд с фитилём без отскока ложится и ждёт фитиля
      if (fuse > 0) return { kind: 'fuse', x: fx, y: fy, worm: null, time: age + fuse };
      return { kind: hy >= CFG.WATER_Y ? 'water' : 'terrain', x: hx, y: hy, worm: null, time: age };
    }
  }
  return { kind: fuse > 0 ? 'fuse' : 'out', x, y, worm: null, time: maxTime };
}

// ------------------------------------------- то, что случается раз на касание

/**
 * Снаряд без повадок — ему хватает короткого пути simulateShot. Здесь
 * перечислено всё, что simulateFlight умеет сверх прямого полёта: отскок,
 * фитиль, самонаводка, липучка, пролом, бурение, сплит, бумеранг, мина,
 * сопротивление воздуха. Новая повадка снаряда в Projectile, не попавшая
 * сюда и в simulateFlight, молча считалась бы прямым полётом.
 */
function isPlainProjectile(p) {
  return !p.bounciness && !p.fuse && !p.homing && !p.sticky && !p.pierce && !p.digRadius
    && !p.split && !p.boomerang && !p.deploy && !(p.drag > 0);
}

/** Сплит-ракета делится: три осколка веером ±0.24 рад от курса, каждый — своим полётом. */
function splitParts(scene, x, y, vx, vy, p) {
  const speed = Math.hypot(vx, vy) || 1;
  const a0 = Math.atan2(vy, vx);
  return [-0.24, 0, 0.24].map((da) => simulateFlight(scene, x, y,
    Math.cos(a0 + da) * speed, Math.sin(a0 + da) * speed, p.split, null));
}

/** Есть ли пустота под касанием в пределах пролома гири и бура (ProjectileMotion._pierce). */
function openBelow(solid, W, H, ix, iy, deep) {
  if (ix < 0 || ix >= W) return true;
  for (let d = 14; d <= deep && iy + d < CFG.WATER_Y; d++) {
    const yy = iy + d;
    if (yy >= H || (yy >= 0 && solid[yy * W + ix] !== 1)) return true;
  }
  return false;
}

/**
 * Крот под землёй (ProjectileMotion._digStep): роет по курсу до digTime
 * секунд, рвётся в ближайшей к врагу точке; вышел на воздух — kind 'exit',
 * точка — уже в воздухе. Ход вырезан только в уме: землю не трогаем.
 */
function digEnd(scene, hx, hy, vx, vy, p, owner, age) {
  const t = scene.terrain;
  const speed = Math.hypot(vx, vy) || 1;
  const ux = vx / speed, uy = vy / speed;
  const dt = DT / CFG.SUBSTEPS;
  const step = Math.min(Math.min(speed, DIG_SPEED) * dt, 6);
  const foes = bodies(scene).filter((w) => w.alive && (owner == null || !sameSide(scene, w.team, owner.team)));
  const a = p.digRadius + 3, b = p.digRadius + 8;
  let x = hx, y = hy, last = Infinity, time = 0;
  while (time < (p.digTime || 0.5)) {
    time += dt;
    x += ux * step; y += uy * step;
    let near = Infinity;
    for (const w of foes) {
      const d = gapTo(w, x, y);
      if (d <= DIG_SENSE && d < near) near = d;
    }
    if (near > last || near < 12 || y > t.height - 4) break;
    last = near;
    if (y < CFG.WATER_Y && !t.solidAt(x + ux * a, y + uy * a) && !t.solidAt(x + ux * b, y + uy * b)) {
      return { kind: 'exit', x: x + ux * b, y: y + uy * b, worm: null, time: age + time };
    }
  }
  return { kind: y >= CFG.WATER_Y ? 'water' : 'terrain', x, y, worm: null, time: age + time };
}

/** Нормаль к земле в (cx, cy) — как Terrain.normalAt(x, y, 5), только без вызова на пиксель. */
function surfaceNormal(solid, W, H, cx, cy) {
  let mx = 0, my = 0;
  for (let oy = -5; oy <= 5; oy++) {
    const iy = (cy + oy) | 0;
    if (iy < 0 || iy >= H) continue;
    const row = iy * W;
    for (let ox = -5; ox <= 5; ox++) {
      if (!ox && !oy) continue;
      const ix = (cx + ox) | 0;
      if (ix >= 0 && ix < W && solid[row + ix] === 1) { mx -= ox; my -= oy; }
    }
  }
  const len = Math.hypot(mx, my);
  return { nX: len < 1e-4 ? 0 : mx / len, nY: len < 1e-4 ? -1 : my / len };
}

/** Отскок от нормали (nX, nY): упругость bounce по нормали, трение friction вдоль. */
function bounceOff(vx, vy, nX, nY, bounce, friction) {
  const vn = vx * nX + vy * nY;
  const rx = vx - (1 + bounce) * vn * nX;
  const ry = vy - (1 + bounce) * vn * nY;
  const tvn = rx * nX + ry * nY;
  const tx = rx - tvn * nX, ty = ry - tvn * nY;
  return { vx: tvn * nX + tx * friction, vy: tvn * nY + ty * friction };
}

/**
 * После отскока со скоростью speed: дальше для оценки ничего не случится?
 * Лёг — рванёт здесь, когда догорит фитиль, а без фитиля — по страховке
 * времени жизни. Катится медленно и далеко от всех бойцов — до кого-то
 * докатиться уже не успеет, где именно ляжет, для оценки неважно.
 * @returns {object|null} итог полёта или null — летит дальше
 */
function restAfterBounce(boxes, x, y, speed, fuse, age) {
  if (speed < 42) return { kind: 'fuse', x, y, worm: null, time: fuse > 0 ? age + fuse : CFG.PROJECTILE_MAX_LIFE };
  if (speed < 140 && fuse > 0) {
    let near = false;
    for (let i = 0; i < boxes.length && !near; i += 5) {
      near = Math.abs(boxes[i].x - x) < 230 && Math.abs(boxes[i].y - y) < 230;
    }
    if (!near) return { kind: 'fuse', x, y, worm: null, time: age + fuse };
  }
  return null;
}

/**
 * Призрак (weapons/novel.js GhostProjectile): земли для него нет — только
 * тяжесть (gravityScale) и ветер (windScale, у призрака 0). Рвётся о бойца
 * или монстра на пути (своего стрелка — после 0.12 с), по тапу (opts.splitAt)
 * или по фитилю — там, где летит. opts.near — как у simulateFlight: nearT,
 * nearPX, nearPY — где он ближе всего к точке (бот тапнет там).
 */
export function ghostFlight(scene, x0, y0, vx, vy, weapon, owner = null, opts = null) {
  const p = weapon.projectile;
  const W = scene.terrain.width, H = scene.terrain.height;
  const gravity = CFG.GRAVITY * (p.gravityScale ?? 1);
  const windA = scene.wind * (p.windScale ?? 1);
  const sub = DT / SUBSTEPS;
  const fuse = p.fuse || 4;
  const splitAt = opts?.splitAt ?? null;
  const nearX = opts?.near?.x, nearY = opts?.near?.y;
  let nearD = Infinity;
  const boxes = wormBoxes(scene, null);
  const monsters = (scene.monsters ?? []).filter((m) => m.alive);
  let x = x0, y = y0;
  for (let t = 0; t < fuse; t += DT) {
    for (let s = 0; s < SUBSTEPS; s++) {
      const age = t + s * sub;
      if (splitAt !== null && age >= splitAt) return { kind: 'terrain', x, y, worm: null, time: age };
      if (nearX !== undefined) {
        const d = (x - nearX) * (x - nearX) + (y - nearY) * (y - nearY);
        if (d < nearD) { nearD = d; opts.nearT = age; opts.nearPX = x; opts.nearPY = y; }
      }
      vx += windA * sub;
      vy += gravity * sub;
      const nx = x + vx * sub, ny = y + vy * sub;
      if (nx < -80 || nx > W + 80 || ny > H + 120 || ny < -3000) return { kind: 'out', x: nx, y: ny, worm: null, time: age };
      const segSteps = Math.max(1, Math.ceil(Math.hypot(nx - x, ny - y) / 4));
      for (let k = 1; k <= segSteps; k++) {
        const wx = x + ((nx - x) * k) / segSteps, wy = y + ((ny - y) * k) / segSteps;
        for (let i = 0; i < boxes.length; i += 5) {
          if (boxes[i] === owner && age < 0.12) continue;
          if (wx >= boxes[i + 1] && wx <= boxes[i + 2] && wy >= boxes[i + 3] && wy <= boxes[i + 4]) {
            return { kind: 'worm', x: wx, y: wy, worm: boxes[i], time: age };
          }
        }
        for (const m of monsters) if (m.containsPoint(wx, wy)) return { kind: 'worm', x: wx, y: wy, worm: m, time: age };
      }
      x = nx; y = ny;
    }
  }
  return { kind: 'fuse', x, y, worm: null, time: fuse };
}

/**
 * Овца и снежный ком (projectile.walker): летит как снаряд, села на пол — бежит туда, куда
 * летела (ProjectileMotion._landWalker, _walkStep — шаги повторены здесь:
 * ступенька CLIMB 7 px, прыжок на стену, разворот после двух неудач, обрыв —
 * падает и бежит дальше). Рвётся о бойца (своего стрелка — после 2 с), по
 * тапу (opts.splitAt) или по фитилю (у кома rollFuse — с касания пола).
 * opts.near {x, y} — куда нужно: в ответе
 * tapAt — миг, когда овца была ближе всего к этой точке (тап бота), и взрыв
 * считается там; без near — бежит до бойца или фитиля.
 */
function walkerFlight(scene, x0, y0, vx, vy, p, owner, opts) {
  const t = scene.terrain;
  const W = t.width, H = t.height;
  const gravity = CFG.GRAVITY * (p.gravityScale ?? 1);
  const windA = scene.wind * (p.windScale ?? 1);
  const dt = DT / CFG.SUBSTEPS;
  let fuse = p.fuse || (p.rollFuse > 0 ? CFG.PROJECTILE_MAX_LIFE : 7);
  let rolls = !(p.rollFuse > 0);
  const speed = p.walkSpeed ?? 70;
  const CLIMB = 7;
  const HW = CFG.WORM_W / 2 + 4, HH = CFG.WORM_H / 2 + 6;
  const splitAt = opts?.splitAt ?? null;
  const near = opts?.near ?? null;
  const worms = scene.worms.filter((w) => w.alive);
  const monsters = (scene.monsters ?? []).filter((m) => m.alive);
  const boxes = wormBoxes(scene, null);
  let x = x0, y = y0;
  let walking = false, air = false, dir = 0, hopX = null, fails = 0;
  let bestD = Infinity, bestT = 0, bestX = x, bestY = y;
  const end = (kind, ex, ey, worm, time) => {
    // Тапом у цели лучше, чем там, где овца кончила сама: бот подорвёт её там
    if (near && kind !== 'worm' && bestD < Infinity && bestT < time) {
      return { kind: 'terrain', x: bestX, y: bestY, worm: null, time: bestT, tapAt: bestT };
    }
    return { kind, x: ex, y: ey, worm, time };
  };
  for (let age = 0; age < fuse; age += dt) {
    if (splitAt !== null && age >= splitAt) return { kind: 'terrain', x, y, worm: null, time: age };
    if (near && age > 0.15) {
      const d = Math.hypot(x - near.x, y - 6 - near.y);
      if (d < bestD) { bestD = d; bestT = age; bestX = x; bestY = y - 4; }
    }
    if (walking) {
      for (const w of worms) {
        if (w === owner && age < 2) continue;
        if (Math.abs(w.x - x) < HW && Math.abs(w.centerY - (y - 6)) < HH) return end('worm', x, y - 4, w, age);
      }
      for (const m of monsters) if (gapTo(m, x, y - 6) < 6) return end('worm', x, y - 4, m, age);
      if (air) {
        vy += CFG.GRAVITY * dt;
        const nx = x + vx * dt, ny = y + vy * dt;
        if (nx < -80 || nx > W + 80 || ny > H + 120) return end(ny > CFG.WATER_Y ? 'water' : 'out', nx, ny, null, age);
        const ray = t.raycast(x, y, nx, ny);
        if (!ray.hit) { x = nx; y = ny; continue; }
        const n = t.normalAt(ray.x, ray.y, 5);
        x = ray.freeX; y = ray.freeY;
        if (n.y < -0.45 && vy >= 0) {
          air = false; vx = 0; vy = 0;
          if (hopX != null && Math.abs(x - hopX) < 6) {
            if (++fails >= 2) { dir = -dir; fails = 0; }
          } else fails = 0;
        } else {
          vx = -vx * 0.2;
          vy = Math.max(0, vy);
          x += n.x * 1.5; y += n.y * 1.5;
        }
        continue;
      }
      if (y > CFG.WATER_Y) return end('water', x, y, null, age);
      const nx = x + dir * speed * dt;
      if (nx < 2 || nx > W - 2) { dir = -dir; continue; }
      if (t.solidAt(nx, y - CLIMB) || t.solidAt(nx, y - CLIMB - 6)) {
        air = true; hopX = x; vx = dir * speed * 1.3; vy = -400; y -= 1;
        continue;
      }
      let stepped = false;
      for (let yy = Math.floor(y - CLIMB); yy <= y + CLIMB; yy++) {
        if (t.solidAt(nx, yy + 1)) { x = nx; y = yy; stepped = true; break; }
      }
      if (stepped) continue;
      air = true; hopX = null; x = nx; vx = dir * speed; vy = 0;
      continue;
    }
    // Полёт до пола — как у обычного снаряда
    vx += windA * dt;
    vy += gravity * dt;
    const nx = x + vx * dt, ny = y + vy * dt;
    if (nx < -80 || nx > W + 80 || ny > H + 120) return end(ny > CFG.WATER_Y && nx > 0 && nx < W ? 'water' : 'out', nx, ny, null, age);
    const segSteps = Math.max(1, Math.ceil(Math.hypot(nx - x, ny - y) / 4));
    for (let i = 0; i < boxes.length; i += 5) {
      if (boxes[i] === owner && age < 0.12) continue;
      const bl = boxes[i + 1], br = boxes[i + 2], bt = boxes[i + 3], bb = boxes[i + 4];
      if (Math.max(x, nx) < bl || Math.min(x, nx) > br || Math.max(y, ny) < bt || Math.min(y, ny) > bb) continue;
      for (let k = 1; k <= segSteps; k++) {
        const wx = x + ((nx - x) * k) / segSteps, wy = y + ((ny - y) * k) / segSteps;
        if (wx >= bl && wx <= br && wy >= bt && wy <= bb) return { kind: 'worm', x: wx, y: wy, worm: boxes[i], time: age };
      }
    }
    if (monsters.length) {
      const hit = monsterImpact(monsters, x, y, nx, ny, age);
      if (hit) return hit;
    }
    const ray = t.raycast(x, y, nx, ny);
    if (!ray.hit) { x = nx; y = ny; continue; }
    if (ray.y >= CFG.WATER_Y) return end('water', ray.x, ray.y, null, age);
    const n = t.normalAt(ray.x, ray.y, 5);
    x = ray.freeX; y = ray.freeY;
    if (n.y < -0.45) {
      walking = true; air = false;
      if (!rolls) { rolls = true; fuse = Math.min(fuse, age + p.rollFuse); }
      dir = dir || (vx ? Math.sign(vx) : (owner?.facing ?? 1));
      vx = 0; vy = 0;
    } else {
      dir = -(Math.sign(vx) || 1);
      vx = dir * Math.min(Math.abs(vx) * 0.3, 80);
      vy = Math.max(vy * 0.3, 0);
      x += n.x * 1.5; y += n.y * 1.5;
    }
  }
  return end('fuse', x, walking ? y - 4 : y, null, fuse);
}

/** Первый контакт с живым монстром, по той же форме и шагу, что в игре. */
function monsterImpact(monsters, x, y, nx, ny, time) {
  const dx = nx - x, dy = ny - y;
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 4));
  for (let i = 1; i <= n; i++) {
    const t = i / n, wx = x + dx * t, wy = y + dy * t;
    for (const m of monsters) {
      if (m.alive && m.containsPoint(wx, wy)) return { kind: 'worm', x: wx, y: wy, worm: m, time };
    }
  }
  return null;
}

/** Живые бойцы плоско: [боец, left, right, top, низ] — геттеры дороги в горячем цикле. */
function wormBoxes(scene, skip) {
  const boxes = [];
  for (const w of scene.worms) {
    if (!w.alive || w === skip) continue;
    boxes.push(w, w.left, w.right, w.top, w.y);
  }
  return boxes;
}

/**
 * Бумеранг: летит по прицелу, тормозит и возвращается; бьёт каждого на
 * пути по разу туда и по разу обратно (Projectile._boomerangStep); caught —
 * вернулся в руки (патрон не потрачен).
 */
function boomerangFlight(scene, x, y, vx, vy, p, owner) {
  const terrain = scene.terrain;
  const W = terrain.width, H = terrain.height;
  const gravity = CFG.GRAVITY * (p.gravityScale ?? 1);
  const windA = scene.wind * (p.windScale ?? 1);
  const sub = DT / SUBSTEPS;
  const s0 = Math.hypot(vx, vy) || 1;
  const ux = vx / s0, uy = vy / s0;
  const worms = scene.worms.filter((w) => w.alive && w !== owner);
  const hits = [];
  const seen = new Set();
  for (let t = 0; t < 4.5; t += sub) {
    vx -= ux * p.boomerang * sub;
    vy -= uy * p.boomerang * sub;
    vy += gravity * sub;
    vx += windA * sub;
    const nx = x + vx * sub, ny = y + vy * sub;
    const back = vx * ux + vy * uy < 0;
    for (let i = 0; i < worms.length; i++) {
      const w = worms[i];
      const key = back ? -1 - i : i;
      if (seen.has(key) || Math.hypot(w.x - nx, w.centerY - ny) > (p.hitRadius ?? 22)) continue;
      seen.add(key);
      hits.push({ worm: w, back });
    }
    if (back && owner && t > 0.4 && Math.hypot(owner.x - nx, owner.centerY - ny) < 24) {
      return { kind: 'boomerang', x: nx, y: ny, worm: null, time: 0, hits, caught: true };
    }
    if (nx < -120 || nx > W + 120 || ny > H + 60) break;
    if (terrain.raycast(x, y, nx, ny).hit) break;
    x = nx; y = ny;
  }
  return { kind: 'boomerang', x, y, worm: null, time: 0, hits };
}
