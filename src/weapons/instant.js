import { rangeBlast } from '../core/rangeBalance.js';
/**
 * Мгновенное оружие: снаряда нет, всё решается в кадр выстрела.
 *
 *   InstantWeapon — луч до первого бойца или земли; дробовик — веер дроби;
 *   LaserWeapon   — луч с рикошетами от стен;
 *   BatWeapon     — размах перед собой, толчок без воронки (бита);
 *   UppercutWeapon — тот же размах, но снизу вверх: сосед летит в небо;
 *   PlungerWeapon — вантуз на верёвке: летит дугой (снаряд, не луч — не
 *                   наследник InstantWeapon); присосался к бойцу — дёрнул к себе;
 *   SwapWeapon    — рокировка: стрелок и задетый лучом боец меняются местами;
 *   GuardWeapon   — «Окопаться»: не выстрел, а щит до своего хода.
 *
 * Все, кроме вантуза, — наследники InstantWeapon, и это важно: ai/Bot.js делит
 * оружие по instanceof, а TurnManager по instant держит ход открытым для
 * второго выстрела дробовика. fire() у всех возвращает пустой список —
 * ждать в воздухе нечего, сцена сразу переходит к разбору хода.
 *
 * Вантуз, рокировку и «Окопаться» бот не берёт: ai/levels.js kindOf отдаёт
 * им null. Апперкот идёт решателем биты, лазер — своим (ai/special.js
 * solveLaser зовёт LaserWeapon.trace: поменял путь луча — бот считает им же).
 */
import { Weapon } from './base.js';
import { CFG } from '../config.js';
import { bodies, sameSide } from '../core/bodies.js';

/** Искра рикошета лазера и ожог там, где луч кончился в стене (урон — плюс за рикошеты). */
export const LASER_SPARK = { radius: 8, damageRadius: 40, damage: 12, knockback: 90, shake: 0.002 };
export const LASER_END = { radius: 12, damageRadius: 40, damage: 12, knockback: 90, shake: 0.002 };
/** Ближе стольких px к стрелку искра рикошета безвредна. */
export const LASER_SAFE = 40;

/**
 * Мгновенное оружие: дробовик (и база для лазера, биты, «Окопаться»).
 *
 * Снаряда нет вовсе — попадание считается лучом в тот же кадр. Луч идёт
 * шагами по 2 px на range px и останавливается на первом, что встретит:
 * чужом бойце или земле. Своего стрелка пропускаем — ствол начинается
 * внутри него.
 *
 * Дробовик бьёт не одним лучом, а дробью: pellets лучей веером через
 * spread рад (средний — точно по прицелу). Вплотную в бойца ложится вся
 * дробь, издалека — одна дробина: урон падает с расстоянием сам, без
 * формул. Дробины, попавшие в одного бойца, складываются в один удар в его
 * центр (explosion × число дробин) — цифра урона одна, а не три; мимо —
 * каждая выгрызает свою ямку там, где встретила землю. ai/solvers.js
 * (solveBeam, pelletHits) считает дробь тем же шагом.
 */
export class InstantWeapon extends Weapon {
  constructor(cfg) {
    super({ ...cfg, instant: true });
    this.range = cfg.range ?? 600;
    this.pellets = cfg.pellets ?? 1;
    this.spread = cfg.spread ?? 0;
  }

  /**
   * Куда упрётся луч из (x, y) по единичному (dx, dy): первый чужой боец
   * или земля, иначе конец дальности. worm — боец или монстр кампании
   * (isMonster). @returns {{x, y, worm}}
   */
  beam(scene, x, y, dx, dy, owner) {
    const all = bodies(scene);
    let hx = x, hy = y;
    for (let d = 0; d <= this.range; d += 2) {
      hx = x + dx * d;
      hy = y + dy * d;
      if (hx < 0 || hx > scene.terrain.width || hy > scene.terrain.height) break;

      const worm = all.find(
        (w) => w.alive && w !== owner && w.containsPoint(hx, hy),
      );
      if (worm) return { x: hx, y: hy, worm };
      if (scene.terrain.solidAt(hx, hy)) break;
    }
    return { x: hx, y: hy, worm: null };
  }

  /** Направления дробин: средняя — ровно (vx, vy), остальные веером через spread. */
  pelletDirs(vx, vy) {
    const len = Math.hypot(vx, vy) || 1;
    const out = [];
    const a0 = Math.atan2(vy, vx);
    for (let i = 0; i < this.pellets; i++) {
      const k = i - (this.pellets - 1) / 2;
      out.push(k === 0 ? { dx: vx / len, dy: vy / len }
        : { dx: Math.cos(a0 + k * this.spread), dy: Math.sin(a0 + k * this.spread) });
    }
    return out;
  }

  fire(scene, x, y, vx, vy, owner) {
    // Сначала все лучи, потом взрывы: воронка первой дробины не должна
    // пропускать вторую — иначе у зрителя (там воронок при показе нет)
    // дробь легла бы иначе
    const hits = this.pelletDirs(vx, vy).map(({ dx, dy }) => ({ ...this.beam(scene, x, y, dx, dy, owner), dx, dy }));
    // Бойцы, в которых попала дробь, — по порядку первого попадания
    const struck = [];
    for (const h of hits) {
      scene.drawBeam(x, y, h.x, h.y, this.color);
      if (!h.worm) { this.onBeamHit(scene, h.x, h.y, h.dx, h.dy, owner); continue; }
      const s = struck.find((e) => e.worm === h.worm);
      if (s) s.n++; else struck.push({ worm: h.worm, n: 1, dx: h.dx, dy: h.dy });
    }
    for (const s of struck) this.onBeamHit(scene, s.worm.x, s.worm.centerY, s.dx, s.dy, owner, s.n);
    return [];
  }

  /**
   * Что происходит в точке попадания. По умолчанию — обычный взрыв; n
   * дробин в одного бойца — урон и отброс в n раз.
   */
  onBeamHit(scene, x, y, dx, dy, owner, n = 1) {
    const ex = rangeBlast(scene, this.explosion, this);
    scene.explode(x, y, n === 1 ? ex : { ...ex, damage: ex.damage * n, knockback: ex.knockback * n }, owner);
  }
}

/**
 * Лазер: луч без полёта и гравитации; тонкую стенку прожигает, от толстой
 * отражается.
 *
 * Первую стенку не толще burnDepth px луч прожигает насквозь (burnThrough
 * раз за выстрел) и режет в ней тонкую щель (cuts → fire: круги r = 3
 * целыми, в журнал хода) — бойца за перегородкой или под тонким полом
 * башни можно достать напрямую. От толстой земли луч отскакивает по
 * нормали, до bounces раз. Каждый рикошет добавляет урона (bounceBonus hp):
 * прямой выстрел — слабый, хитрый через две стены — самый больной; сам
 * отскок тоже жжёт стоящих рядом (LASER_SPARK). Бойца
 * можно достать за углом, а можно и себя самого — после первого отскока
 * свой стрелок уже не защищён. Всё считается по маске земли без
 * случайности, поэтому у зрителя и в повторе луч идёт так же (прожиг —
 * после расчёта всего пути).
 */
export class LaserWeapon extends InstantWeapon {
  constructor(cfg) {
    super(cfg);
    this.bounces = cfg.bounces ?? 3;
    this.bounceBonus = cfg.bounceBonus ?? 10;
    this.burnThrough = cfg.burnThrough ?? 0;
    this.burnDepth = cfg.burnDepth ?? 24;
  }

  /**
   * Путь луча (его же рисует прицел, ui/AimController). (dx, dy) — единичный.
   * @returns {{segs:number[][], cuts:number[][], hit:object|null, end:{x,y},
   * wall:boolean, bounces:number}}
   */
  trace(scene, x, y, dx, dy, owner) {
    const t = scene.terrain;
    const all = bodies(scene);
    const segs = [];
    const cuts = [];
    let left = this.range;
    let cx = x, cy = y, bounces = 0, hit = null, wall = false;
    while (left > 0) {
      let hx = cx, hy = cy, d = 2, out = false;
      wall = false;
      for (; d <= left; d += 2) {
        const nx = cx + dx * d, ny = cy + dy * d;
        if (nx < 0 || nx > t.width || ny > t.height || ny < -1500) { out = true; break; }
        hit = all.find((w) => w.alive && (w !== owner || bounces > 0) && w.containsPoint(nx, ny)) ?? null;
        if (hit) { hx = nx; hy = ny; break; }
        if (t.solidAt(nx, ny)) {
          // Тонкая стенка — насквозь: ищем выход на воздух не дальше burnDepth
          if (cuts.length < this.burnThrough) {
            let k = 2;
            while (k <= this.burnDepth && t.solidAt(nx + dx * k, ny + dy * k)) k += 2;
            if (k <= this.burnDepth && d + k <= left) {
              cuts.push([nx, ny, nx + dx * k, ny + dy * k]);
              d += k;
              hx = cx + dx * d; hy = cy + dy * d;
              continue;
            }
          }
          wall = true;
          break;
        }
        hx = nx; hy = ny;
      }
      segs.push([cx, cy, hx, hy]);
      left -= d;
      if (hit || out || !wall || bounces >= this.bounces) break;
      // Отражение от стены по её нормали (нормаль смотрит из земли наружу)
      const n = t.normalAt(hx, hy, 5);
      const vn = dx * n.x + dy * n.y;
      if (vn < 0) { dx -= 2 * vn * n.x; dy -= 2 * vn * n.y; } else { dx = -dx; dy = -dy; }
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      bounces++;
      cx = hx; cy = hy;
    }
    const last = segs[segs.length - 1];
    return { segs, cuts, hit, end: { x: last[2], y: last[3] }, wall, bounces };
  }

  /**
   * Щель прожига: круги r = 3 через 3 px от входа до выхода, центры целые;
   * в журнал хода и историю — только у ходившего (как Projectile._carve).
   */
  burn(scene, [x0, y0, x1, y1]) {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 3));
    for (let i = 0; i <= n; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / n), y = Math.round(y0 + ((y1 - y0) * i) / n);
      scene.terrain.destroyCircle(x, y, 3);
      if (scene.replaying) continue;
      scene.explosionLog?.push({ x, y, r: 3 });
      scene.explosionHistory?.push({ x, y, r: 3 });
    }
    scene.fx?.dust(Math.round(x1), Math.round(y1), 5);
  }

  fire(scene, x, y, vx, vy, owner) {
    const len = Math.hypot(vx, vy) || 1;
    const path = this.trace(scene, x, y, vx / len, vy / len, owner);
    // Прожиг — после расчёта пути: щель не должна менять уже посчитанный луч
    for (const c of path.cuts) this.burn(scene, c);
    path.segs.forEach(([x0, y0, x1, y1], i) => {
      // Луч держится дольше выстрела дробовика: рикошет надо успеть разглядеть
      scene.drawBeam(x0, y0, x1, y1, this.color, 900);
      // Каждый отскок — искра: обжигает тех, кто рядом (у самого стрелка — только подпалина)
      if (i > 0) {
        scene.fx?.dust(x0, y0, 6);
        const safe = owner && Math.hypot(owner.x - x0, owner.centerY - y0) < LASER_SAFE;
        scene.explode(x0, y0, safe ? { ...LASER_SPARK, damageRadius: 1, damage: 0, knockback: 0 } : LASER_SPARK, owner);
      }
    });
    const bonus = this.bounceBonus * path.bounces;
    if (path.hit) {
      // В центр задетого бойца: луч касается края тела, и по спаду урона
      // от края попадание стоило бы вдвое меньше
      scene.explode(path.hit.x, path.hit.centerY, { ...this.explosion, damage: this.explosion.damage + bonus }, owner);
      // Рикошет — комбо: выкрик (в записи хода — зритель увидит), замедление, бонус
      if (path.bounces > 0 && !scene.replaying) {
        if (scene._combo) scene._combo(`Рикошет ×${path.bounces}!`, '#ff6b8a', path.hit.x, path.hit.centerY - 56, 36);
        else scene.fx?.banner?.(`Рикошет ×${path.bounces}!`, '#ff6b8a', 1100);
      }
    } else if (path.wall) {
      scene.explode(path.end.x, path.end.y, { ...LASER_END, damage: LASER_END.damage + bonus }, owner);
    }
    return [];
  }
}

/** Рывок перед ударом битой: не дальше стольких px, и не ближе LUNGE_GAP к цели. */
export const LUNGE = 45;
const LUNGE_GAP = 30;

/**
 * Бита: земля цела, зато отправляет в полёт.
 *
 * Урон небольшой, весь смысл — в толчке: сбросить соседа в воду стоит
 * дешевле любого снаряда. Чуть не достал — боец сам делает рывок к врагу
 * (lunge): удар в шаге от цели не уходит в воздух.
 */
export class BatWeapon extends InstantWeapon {
  constructor(cfg) {
    super(cfg);
    // Машинный ключ причины урона (Worm.damage, core/knockouts.js)
    this.cause = cfg.cause ?? 'бита';
    // Сила — не натяжкой, а шкалой удара (game/input.js tapTiming)
    this.timing = true;
  }

  /**
   * Множитель толчка от силы удара p (0…1, длина вектора / AIM_MAX_POWER):
   * 0.8 — прежний толчок, центр шкалы (1) — на четверть сильнее, промах
   * по шкале (0.2) — вдвое слабее. Бот бьёт с силой 0.8 (ai/solvers.js).
   */
  powerScale(p) {
    return 0.25 + 0.9375 * Math.max(0, Math.min(1, p));
  }

  /**
   * Толчок задетому при ударе по направлению dx (±1 — сторона, дробное —
   * косинус прицела): бита — в сторону удара и вверх. Его же считает бот
   * (ai/solvers.js solveBat) — формула одна.
   */
  impulse(dx, k = 1) {
    const kb = this.explosion.knockback * k;
    return { ix: dx * kb, iy: -Math.abs(kb) * 0.55 };
  }

  /**
   * Куда боец рванёт перед ударом, если до ближайшего врага впереди чуть
   * не достать: по земле в сторону side, шагами в 1 px, пока ноги идут
   * (подъём и обрыв — стоп). Только стоя на земле. null — бьёт с места.
   * Бот считает тем же (solveBat).
   */
  lunge(scene, owner, side) {
    if (!owner.grounded || owner.hang || owner.zip) return null;
    let gap = Infinity;
    for (const w of bodies(scene)) {
      if (!w.alive || w.down || w === owner || sameSide(scene, w.team, owner.team)) continue;
      // Тот же сектор, что у удара (fire): за спиной — не цель; кто уже вплотную,
      // тому зазор 0 — рывка мимо него к дальнему не будет
      const cx = (w.x - owner.x) * side;
      if (cx < -6) continue;
      const big = w.isMonster && cx >= 0;
      const half = big ? w.def.w / 2 : 0, tall = big ? w.def.h / 2 : 0;
      if (Math.abs(w.centerY - owner.centerY) - tall > this.range * 0.8) continue;
      gap = Math.min(gap, Math.max(0, cx - half));
    }
    if (gap <= this.range || gap > this.range + LUNGE) return null;
    let x = owner.x, y = owner.y;
    for (let k = Math.floor(Math.min(LUNGE, gap - LUNGE_GAP)); k > 0; k--) {
      const ny = owner.footYAt(x + side, y);
      if (ny === null || !owner.bodyClear(x + side, ny)) break;
      x += side; y = ny;
    }
    return x === owner.x ? null : { x, y };
  }

  /** Вид удара: след взмаха и вспышка у кулака. */
  swingFx(scene, ox, oy, side, hit) {
    scene.drawBeam(ox, oy, ox + side * this.range, oy - this.range * 0.3, this.color);
    if (hit) scene.fx.flare(ox + side * 22, oy - 6, 'smack', 1);
    else scene.fx.dust(ox + side * 18, oy - 6, 4);
  }

  /**
   * Бита бьёт не лучом, а размахом перед собой.
   *
   * Лучом она почти никогда не попадала: прицел в начале хода стоит на 45°,
   * и тонкая линия уходила соседу над головой. Игрок видел взмах и полное
   * отсутствие последствий. Поэтому цель ищется в секторе перед бойцом —
   * по дальности от него самого (range px) и по стороне, куда он повёрнут,
   * — а угол прицела задаёт только направление толчка.
   *
   * Урон и толчок — и при показе чужого хода (scene.replaying), в отличие
   * от взрывов: см. правило показа в base.js.
   */
  fire(scene, x, y, vx, vy, owner) {
    const len = Math.hypot(vx, vy) || 1;
    const dx = vx / len;
    const side = dx >= 0 ? 1 : -1;
    const k = this.powerScale(len / CFG.AIM_MAX_POWER);
    const to = owner ? this.lunge(scene, owner, side) : null;
    if (to) {
      scene.fx?.dust(owner.x, owner.y, 5);
      owner.x = to.x; owner.y = to.y;
      owner.fallStartY = to.y;
    }
    const ox = owner ? owner.x : x;
    const oy = owner ? owner.centerY : y;

    let hit = 0;
    for (const w of bodies(scene)) {
      if (!w.alive || w === owner) continue;
      let gapX = (w.x - ox) * side;               // впереди, а не за спиной
      let gapY = Math.abs(w.centerY - oy);
      // Монстр крупный: меряем до края, а не до центра
      if (w.isMonster && gapX >= 0) {
        gapX = Math.max(0, gapX - w.def.w / 2);
        gapY = Math.max(0, gapY - w.def.h / 2);
      }
      if (gapX < -6 || gapX > this.range) continue;
      if (gapY > this.range * 0.8) continue;
      // Бьём в сторону удара и вверх — иначе цель просто вжимается в землю
      const { ix, iy } = this.impulse(dx, k);
      w.applyImpulse(ix, iy);
      w.damage(this.explosion.damage, this.cause);
      hit++;
    }

    this.swingFx(scene, ox, oy, side, hit);
    scene.rig.shake(120, 0.003);
    return [];
  }
}

/**
 * Апперкот: удар снизу вверх — сосед в упор взлетает почти отвесно и
 * падает с высоты (урон от падения, с уступа — в воду). Тот же размах,
 * что у биты (BatWeapon.fire: сектор перед бойцом), другой только толчок
 * и вид: огненный кулак и столб искр. Бот бьёт им решателем биты
 * (ai/solvers.js solveBat берёт impulse() отсюда).
 */
export class UppercutWeapon extends BatWeapon {
  impulse(dx, k = 1) {
    const kb = this.explosion.knockback * k;
    return { ix: Math.sign(dx || 1) * kb * 0.2, iy: -kb };
  }

  swingFx(scene, ox, oy, side, hit) {
    scene.drawBeam(ox + side * 10, oy + 8, ox + side * 22, oy - this.range * 1.4, this.color, 320);
    scene.fx.flare(ox + side * 20, oy - 10, 'uppercut', hit ? 1 : 0.5);
    if (hit) scene.fx.sound('punch');
  }
}

/**
 * Вантуз на верёвке: не луч, а бросок — летит дугой (обычный снаряд,
 * weapon.projectile: тяжесть ослаблена, ветра нет), так что достаёт через
 * бугор и из-за укрытия, куда прямой наводкой не попасть. Присосался к
 * бойцу (прямое попадание — projectile.hitWorm) — дёрнул его к стрелку
 * дугой (вверх — lift, выше бугра, за которым цель пряталась) и с обрыва;
 * в землю — чпок, и всё. Вбок — чтобы упасть сразу за стрелком (не
 * быстрее pull): цель перелетает к стрелку, а не ползёт по земле. Земля цела. Не InstantWeapon: ход ждёт полёта, бот
 * его не берёт (ai/levels.js kindOf → null).
 */
export class PlungerWeapon extends Weapon {
  constructor(cfg) {
    super(cfg);
    this.pull = cfg.pull ?? 560;
    this.lift = cfg.lift ?? 300;
  }

  onDetonate(scene, projectile, x, y) {
    scene.fx?.sound('plop');
    const owner = projectile.owner;
    // «Пати на босса»: вантуз выдёргивает друга из клетки
    const w = scene._raidPluck?.(projectile.hitWorm) ?? projectile.hitWorm;
    // Мимо, в стрелка или в монстра кампании (его не дёрнуть) — только чпок
    if (!w || w === owner || !w.alive || w.down || typeof w.applyImpulse !== 'function') {
      scene.fx?.dust(x, y, 4);
      return null;
    }
    const ox = owner ? owner.x : x;
    const side = Math.sign(ox - w.x) || -1;
    // Дугой высотой lift²/2g — через бугор, за которым цель пряталась; вбок —
    // так, чтобы упасть сразу за стрелком (не быстрее pull)
    const air = (2 * this.lift) / CFG.GRAVITY;
    const pull = side * Math.min(this.pull, (Math.abs(ox - w.x) + 40) / air);
    if (owner) scene.drawBeam?.(owner.x, owner.centerY, w.x, w.centerY, this.color, 420);
    w.applyImpulse(pull, -this.lift);
    w.damage(this.explosion.damage, 'вантуз');
    // Сдёрнут вантузом и утонул — выбывание за стрелком
    if (owner) scene.tagHit?.(w, owner);
    scene.fx?.flare(w.x, w.centerY, 'plunger', 1);
    return null;
  }
}

/**
 * Рокировка: луч до первого бойца (своего или чужого) на range px — и
 * стрелок с ним меняются местами. Врага — на свой край у воды, себя — на
 * его уступ. Урона нет; кто как висел (стена, потолок) — так висит тот,
 * кто встал на его место. Ход на этом кончается (снаряда нет).
 */
export class SwapWeapon extends InstantWeapon {
  trace(scene, x, y, dx, dy, owner) {
    const h = this.beam(scene, x, y, dx, dy, owner);
    return { segs: [[x, y, h.x, h.y]], hit: h.worm, end: { x: h.x, y: h.y }, wall: !h.worm, bounces: 0 };
  }

  fire(scene, x, y, vx, vy, owner) {
    const len = Math.hypot(vx, vy) || 1;
    const h = this.beam(scene, x, y, vx / len, vy / len, owner);
    scene.drawBeam(x, y, h.x, h.y, this.color, 420);
    // Монстра с места не сдвинуть
    const w = scene._raidPluck?.(h.worm) ?? h.worm;     // пленника клетки — можно
    if (!w || w.isMonster || !owner) { scene.fx.dust(h.x, h.y, 4); scene.fx.sound('thunk'); return []; }
    const a = { x: owner.x, y: owner.y, hang: owner.hang ?? null };
    const b = { x: w.x, y: w.y, hang: w.hang ?? null };
    scene.fx.warp(a.x, owner.centerY, false, 'swap');
    scene.fx.warp(b.x, w.centerY, false, 'swap');
    SwapWeapon.place(owner, b);
    SwapWeapon.place(w, a);
    // Сбит рокировкой и утонул — выбывание за стрелком (combat._noteHit)
    scene.tagHit?.(w, owner);
    scene.fx.flare(owner.x, owner.centerY, 'swap', 1);
    scene.fx.flare(w.x, w.centerY, 'swap', 1);
    return [];
  }

  /** Поставить бойца на место p: ноги, висит ли, без скорости; падать — отсюда. */
  static place(o, p) {
    o.x = p.x;
    o.y = p.y;
    o.vx = 0;
    o.vy = 0;
    o.zip = null;
    o.hang = p.hang && o.touching(p.x, p.y) ? p.hang : null;
    o.grounded = !o.hang && o.supported(o.x, o.y);
    o.fallStartY = o.y;
    if (o.grounded && o.parachuting) o.foldChute();
  }
}

/**
 * «Окопаться»: вместо выстрела — защита до своего следующего хода. Урон
 * вдвое меньше, отбрасывает втрое слабее (Worm.damage / applyImpulse).
 * Ход кончается сразу, без отхода. Есть только в партиях с тактикой.
 */
export class GuardWeapon extends InstantWeapon {
  constructor(cfg) {
    super({ ...cfg, noRetreat: true });
  }

  fire(scene, x, y, vx, vy, owner) {
    if (owner) {
      owner.guard = true;
      scene.fx?.dust(owner.x, owner.y, 8);
      if (!scene.replaying) scene.fx?.callout?.(Math.max(110, Math.min(scene.terrain.width - 110, owner.x)), owner.y - 60, 'Окопался!', '#9fd2ff', 30);
    }
    scene.fx?.sound('digIn');
    return [];
  }
}
