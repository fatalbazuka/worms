/**
 * Оружие с целью: бьёт не туда, куда летит снаряд, а в точку на карте.
 *
 *   TargetedWeapon  — база: точка из вектора выстрела;
 *   AirstrikeWeapon — ракеты с неба (на башне — со взводом над целью);
 *   DropWeapon      — истукан: один тяжёлый с неба, бьёт в каждом слое;
 *   TeleportWeapon  — боец переносится в точку.
 *
 * targetPoint/plan зовут и прицел (ui/AimController — полоса накрытия),
 * и бот (ai/Bot.js), и тесты (tests/match.mjs — с поддельной землёй), так
 * что от земли им можно брать только width/height/solidAt/surfaceYAt.
 */
import { localWeaponRules } from '../core/localWeaponRules.js';
import { Projectile } from '../entities/Projectile.js';
import { CFG } from '../config.js';
import { Weapon } from './base.js';

/**
 * Оружие, которое бьёт не туда, куда летит снаряд, а в точку на карте:
 * авиаудар, телепорт.
 *
 * Отдельного «щёлкни по карте» нет намеренно. Точка выводится из того же
 * выстрела (vx, vy), что и у всего остального оружия: направление — куда
 * смотрит ствол, дальность — сила заряда. Поэтому оно само работает на
 * всех схемах управления (кнопки, свайп, мышь), у бота и в сети — по сети
 * и так уходит ровно этот вектор.
 */
export class TargetedWeapon extends Weapon {
  constructor(cfg) {
    super(cfg);
    this.reach = cfg.reach ?? 1500;     // дальность при полной силе, px
    this.targeted = true;
  }

  /** Сила 0…1 из длины вектора выстрела. */
  powerOf(vx, vy) {
    return Math.min(1, Math.hypot(vx, vy) / CFG.AIM_MAX_POWER);
  }

  /** Куда придётся удар: переопределяют наследники. @returns {{x, y}} */
  targetPoint(scene, owner, vx, vy) {
    const p = this.powerOf(vx, vy);
    const side = vx >= 0 ? 1 : -1;
    const ox = owner?.x ?? 0;
    const x = Math.max(40, Math.min(scene.terrain.width - 40, ox + side * p * this.reach));
    return { x, y: scene.terrain.surfaceYAt(Math.round(x), 0) ?? scene.terrain.height };
  }
}

/**
 * Авиаудар: самолёт сбрасывает ракеты на точку прицела.
 *
 * На широкой карте (одна поверхность) — как было: сторона — куда смотрит
 * ствол, дальность — сила заряда, угол не важен; ракеты падают с неба
 * почти отвесно, и за холмом от них не спрятаться.
 *
 * На башне так не работает: этажи друг над другом, и удар с неба всегда
 * приходился бы в самый верхний, а дальность в полторы тысячи px при
 * ширине башни в семьсот уводила его в край карты от любого сильного
 * натяжения. Поэтому там точка удара — куда показывает прицел (направление
 * и сила, как у телепорта), а ракеты «взводятся» только над этой точкой
 * (Projectile.armY): этажи выше пролетают насквозь и рвутся на том, в
 * который целились.
 */
export class AirstrikeWeapon extends TargetedWeapon {
  constructor(cfg) {
    super(cfg);
    this.missiles = cfg.missiles ?? 5;
    this.spacing = cfg.spacing ?? 26;   // px между точками падения ракет
    this.missileWeapon = cfg.missileWeapon;
    this.drop = cfg.drop ?? 520;        // с какой высоты над целью идут ракеты на башне
    this.armAbove = cfg.armAbove ?? 90; // за сколько px до этажа ракета взводится
  }

  /** Высокая карта: этажи друг над другом (башня). */
  tall(scene) {
    return scene.terrain.height > scene.terrain.width;
  }

  /** Дальность при полной силе: на башне — по размеру карты. */
  reachOf(scene) {
    if (!this.tall(scene)) return this.reach;
    return Math.min(this.reach, Math.hypot(scene.terrain.width, scene.terrain.height) * 0.7);
  }

  /** @returns {{x, y, aimY?, tall?}} y — верх земли под точкой; на башне — под прицелом aimY. */
  targetPoint(scene, owner, vx, vy) {
    if (!this.tall(scene)) return super.targetPoint(scene, owner, vx, vy);
    const terrain = scene.terrain;
    const p = this.powerOf(vx, vy);
    const len = Math.hypot(vx, vy) || 1;
    const reach = this.reachOf(scene);
    const ox = owner?.x ?? 0, oy = owner?.centerY ?? owner?.y ?? 0;
    const x = Math.max(40, Math.min(terrain.width - 40, ox + (vx / len) * p * reach));
    let aimY = Math.max(30, Math.min(terrain.height - 2, oy + (vy / len) * p * reach));
    // Прицел в толще этажа — бьём по нему сверху: поднимаемся до воздуха
    for (let i = 0; i < 400 && aimY > 2 && terrain.solidAt(x, aimY); i++) aimY -= 2;
    const y = terrain.surfaceYAt(Math.round(x), Math.round(aimY)) ?? terrain.height;
    return { x, y, aimY, tall: true };
  }

  /**
   * План удара: точка и ракеты — откуда, с какой скоростью (px/с), где
   * взводятся (armY, null — сразу) и куда придут (landX). Один расчёт для
   * выстрела, прицела и бота.
   */
  plan(scene, owner, vx, vy) {
    const t = this.targetPoint(scene, owner, vx, vy);
    const side = vx >= 0 ? 1 : -1;
    const half = (this.missiles - 1) / 2;
    const g = CFG.GRAVITY * (this.missileWeapon.projectile.gravityScale ?? 1);
    const missiles = [];
    for (let i = 0; i < this.missiles; i++) {
      const landX = t.x + (i - half) * this.spacing;
      if (!t.tall && localWeaponRules(scene)) {
        const y = -40 - i * 26;
        const time = (-420 + Math.sqrt(420 * 420 + 2 * g * Math.max(0, t.y - y))) / g;
        const wind = (Number(scene.wind) || 0) * (this.missileWeapon.projectile.windScale ?? 1);
        const lead = side * 60 * time + 0.5 * wind * time * time;
        missiles.push({ x: landX - lead, y, vx: side * 60, vy: 420, armY: null, landX });
        continue;
      }
      if (!t.tall) {
        // Ракеты идут лесенкой по высоте: падают не залпом, а одна за другой
        missiles.push({ x: landX - side * 40, y: -40 - i * 26, vx: side * 60, vy: 420, armY: null, landX });
        continue;
      }
      // На башне — с высоты drop над этажом; снос за время падения учтён,
      // чтобы ракета пришла туда, где нарисована полоса накрытия
      const h = this.drop + i * 26;
      const time = (-420 + Math.sqrt(420 * 420 + 2 * g * h)) / g;
      missiles.push({
        x: landX - side * 60 * time, y: t.y - h, vx: side * 60, vy: 420,
        armY: Math.min(t.aimY, t.y - this.armAbove), landX,
      });
    }
    return { t, side, missiles };
  }

  fire(scene, x, y, vx, vy, owner) {
    const out = [];
    for (const m of this.plan(scene, owner, vx, vy).missiles) {
      const pr = new Projectile(scene, m.x, m.y, m.vx, m.vy, this.missileWeapon, owner);
      if (m.armY !== null) pr.armY = m.armY;
      out.push(pr);
    }
    scene.fx?.banner?.('Авиаудар!', '#9fd2ff', 900);
    return out;
  }
}

/**
 * Телепорт: боец исчезает и появляется у точки прицела. Направление —
 * угол ствола, дальность — сила заряда. Встаёт он сразу на опору под этой
 * точкой: появиться в воздухе и разбиться о землю было бы наказанием за
 * то, что прицел смотрел вверх. Точка в земле — поднимаемся до свободного
 * места; под точкой вода — туда и уйдёт, это выбор игрока. Ход на этом
 * кончается.
 */
export class TeleportWeapon extends TargetedWeapon {
  /** @returns {{x, y, water:boolean}} где встанут ноги; water — ниже CFG.DROWN_Y */
  targetPoint(scene, owner, vx, vy) {
    const p = this.powerOf(vx, vy);
    const len = Math.hypot(vx, vy) || 1;
    const ox = owner?.x ?? 0;
    const oy = owner?.y ?? 0;
    const W = scene.terrain.width;
    let x = Math.round(Math.max(20, Math.min(W - 20, ox + (vx / len) * p * this.reach)));
    let y = Math.round(Math.max(40, Math.min(scene.terrain.height - 4, oy + (vy / len) * p * this.reach)));
    // Не в земле: шагаем вверх, пока туловище не окажется на свободе
    const clear = (cx, cy) => (owner ? owner.bodyClear(cx, cy) : !scene.terrain.solidAt(cx, cy));
    let lift = 0;
    while (!clear(x, y) && lift < 400) { y -= 2; lift += 2; }
    if (!clear(x, y)) y = 40;
    // Вниз до опоры: ноги на землю, а не в воздух
    const H = scene.terrain.height;
    const supported = (cx, cy) => (owner ? owner.supported(cx, cy) : scene.terrain.solidAt(cx, cy + 1));
    while (y < H - 2 && !supported(x, y) && clear(x, y + 1)) y++;
    return { x, y, water: y >= CFG.DROWN_Y };
  }

  fire(scene, x, y, vx, vy, owner) {
    if (!owner) return [];
    const t = this.targetPoint(scene, owner, vx, vy);
    scene.fx?.warp?.(owner.x, owner.centerY, false);
    owner.x = t.x;
    owner.y = t.y;
    owner.vx = 0;
    owner.vy = 0;
    // С потолка или стены — встаёт ногами вниз, а не висит на ровном месте
    owner.hang = null;
    owner.zip = null;
    owner.grounded = false;
    owner.fallStartY = t.y;      // встал на опору — падать неоткуда
    scene.fx?.warp?.(owner.x, owner.centerY, true);
    return [];
  }
}

/**
 * Истукан: один тяжёлый каменный идол падает с неба на точку прицела —
 * точка и заход те же, что у авиаудара (plan с missiles: 1), поэтому и
 * прицел, и бот (ai/solvers.js solveAir) его понимают. Сам снаряд
 * (missileWeapon с projectile.smash) не рвётся от первого касания: бьёт
 * взрывом и проваливается дальше — smash раз, и последний удар — подрыв
 * (ProjectileMotion._smash). Кто под ним прятался этажом ниже — тоже получит.
 */
export class DropWeapon extends AirstrikeWeapon {
  /**
   * На широкой карте падает отвесно ровно в точку прицела: снос авиаудара
   * (старт в 40 px сбоку и 60 px/с вбок) уводил одиночный груз на
   * 50–100 px мимо полосы прицела — попасть было нельзя. На башне — как у
   * авиаудара (там старт уже рассчитан на попадание в landX).
   */
  plan(scene, owner, vx, vy) {
    const r = super.plan(scene, owner, vx, vy);
    if (!r.t.tall) r.missiles = r.missiles.map((m) => ({ ...m, x: m.landX, vx: 0 }));
    return r;
  }

  fire(scene, x, y, vx, vy, owner) {
    const out = [];
    for (const m of this.plan(scene, owner, vx, vy).missiles) {
      const pr = new Projectile(scene, m.x, m.y, m.vx, m.vy, this.missileWeapon, owner);
      if (m.armY !== null) pr.armY = m.armY;
      out.push(pr);
    }
    scene.fx?.sound('whistle');
    return out;
  }
}
