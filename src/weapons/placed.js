/**
 * Оружие, которое остаётся на карте или кладётся под ноги:
 *
 *   PlacedWeapon — заряд у ног (динамит): лежит и ждёт фитиля;
 *   MineWeapon   — мина: предмет сцены, переживает ход (магнитная — бросается);
 *   SpringWeapon — батут: бросает самого бойца и оставляет пружину.
 *
 * ai/Bot.js различает PlacedWeapon и MineWeapon по instanceof; что после
 * применения даётся время на отход, решает weapon.retreat (TurnManager).
 */
import { Projectile } from '../entities/Projectile.js';
import { SPRING_LAUNCH } from '../entities/Spring.js';
import { Weapon } from './base.js';

/**
 * Оружие, которое кладут под ноги, а не бросают: динамит.
 *
 * Сила заряда для него не значит ничего — предмет появляется там, где
 * стоит боец, с нулевой скоростью. Точку вылета сцена всё равно посчитает,
 * но мы её игнорируем: иначе динамит улетал бы вперёд на длину ствола.
 */
export class PlacedWeapon extends Weapon {
  fire(scene, x, y, vx, vy, owner) {
    const px = owner ? owner.x : x;
    const py = owner ? owner.centerY : y;
    const p = new Projectile(scene, px, py, 0, 0, this, owner);
    // Лежит под самим бойцом — это не попадание в него: через 0.12 с защиты
    // от своего снаряда заряд «попадал» в стрелка и рвался сразу, −81 hp
    p.ownerGrace = Infinity;
    return [p];
  }
}

/**
 * Мина: не снаряд, а предмет на карте (entities/Mine.js).
 *
 * Сам предмет живёт в списке сцены (scene.mines), рядом с ящиками: список
 * снарядов чистится в конце хода, мина бы не пережила. Единственная мина
 * реестра — магнитная (deploy: 'mine'): летит снарядом и становится миной
 * там, где легла (Projectile._deployMine). Ветка «положить под ноги» —
 * для мины без deploy; в реестре такой сейчас нет, бот её не умеет.
 */
export class MineWeapon extends Weapon {
  fire(scene, x, y, vx, vy, owner) {
    // Магнитная мина бросается рогаткой и становится миной там, где легла
    if (this.projectile.deploy === 'mine') return [new Projectile(scene, x, y, vx, vy, this, owner)];
    scene.addMine(owner ? owner.x : x, owner ? owner.y - 4 : y, this, owner);
    return [];
  }
}

/**
 * Батут. Выстрел запускает самого бойца — куда натянул рогатку, туда и
 * летит (вектор × SPRING_LAUNCH). Под ногами остаётся пружина
 * (entities/Spring.js): один раз бросит следующего, кто на неё встанет,
 * по той же дуге. После применения — время на отход (retreat).
 */
export class SpringWeapon extends Weapon {
  /**
   * Всё из одного вектора выстрела, поэтому по сети у обоих одинаково.
   * Без стрелка (стенд тестов) — только пружина в точке выстрела.
   */
  fire(scene, x, y, vx, vy, owner) {
    const lvx = vx * SPRING_LAUNCH, lvy = vy * SPRING_LAUNCH;
    if (!owner) { scene.addSpring(x, y, null, { vx: lvx, vy: lvy }); return []; }
    scene.addSpring(owner.x, owner.y, owner, { vx: lvx, vy: lvy });
    owner.launch(lvx, lvy);
    return [];
  }
}
