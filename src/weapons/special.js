/**
 * Оружие со своей механикой подрыва или полёта:
 *
 *   ClusterWeapon — кассета и улей: взрыв + веер бомблетов (пчёл);
 *   SheepWeapon   — овца: бег по земле целиком в Projectile (walker);
 *   GasWeapon     — колба: на месте подрыва остаётся облако газа;
 *   HolyWeapon    — святая: своих не ранит, а лечит;
 *   MagnetWeapon  — магнит: на месте подрыва — поле, которое тянет.
 */
import { CFG } from '../config.js';
import { Projectile } from '../entities/Projectile.js';
import { Weapon } from './base.js';

/**
 * Кассетная бомба: взрывается и разбрасывает clusterCount бомблетов
 * (bombletWeapon) веером вверх; скорость каждого — clusterSpeed px/с
 * ±20 %. Пример того, как расширять поведение, не трогая физику.
 */
export class ClusterWeapon extends Weapon {
  constructor(cfg) {
    super(cfg);
    this.clusterCount = cfg.clusterCount ?? 5;
    this.clusterSpeed = cfg.clusterSpeed ?? 260;
    this.bombletWeapon = cfg.bombletWeapon;
  }

  onDetonate(scene, projectile, x, y) {
    scene.explode(x, y, this.explosion, projectile.owner);
    const out = [];
    const spread = Math.PI * 0.62;
    // Разброс бомблетов — из ГПСЧ хода (scene.turnRng), а не Math.random.
    // Совпадает у двух игроков он не всегда: тот же поток до выстрела уже
    // тратят ящик и ветер (TurnManager._activate) и бот, а у принявшего
    // очередь по сети (forceTurn) поток свежий. Поэтому у зрителя бомблеты
    // показа ложатся иначе, чем у стрелка; итог всё равно приходит снимком
    // (см. таблицу потоков в core/rng.js).
    const rng = scene.turnRng;
    for (let i = 0; i < this.clusterCount; i++) {
      const t = this.clusterCount === 1 ? 0.5 : i / (this.clusterCount - 1);
      const a = -Math.PI / 2 - spread / 2 + spread * t;
      const s = this.clusterSpeed * (0.8 + rng() * 0.4);
      out.push(new Projectile(
        scene, x, y - 6,
        Math.cos(a) * s + projectile.vx * 0.15,
        Math.sin(a) * s,
        this.bombletWeapon, projectile.owner,
      ));
    }
    return out;
  }
}

/**
 * Овца: бросается, а приземлившись — бежит сама в ту сторону, куда
 * летела. Кочки перешагивает, на стенку прыгает, упёрлась — разворачивается.
 * Взрывается, когда тапнешь (как сплит-ракета — тот же сетевой «тап»),
 * когда упрётся в бойца или по фитилю. Вся ходьба — в Projectile (walker,
 * ProjectileMotion._walkStep); класс нужен боту (instanceof).
 */
export class SheepWeapon extends Weapon {}

/**
 * Ядовитый газ: колба лопается почти без взрыва, а на месте остаётся
 * облако (entities/Gas.js, cfg.gas: radius px, turns ходов, damage hp).
 * Облако живёт несколько ходов и в конце каждого хода травит всех, кто в
 * нём стоит (GameScene.tickHazards). Облако — часть снимка партии, как мины.
 */
export class GasWeapon extends Weapon {
  constructor(cfg) {
    super(cfg);
    this.gas = Object.assign({ radius: 72, turns: 3, damage: 10 }, cfg.gas);
  }

  onDetonate(scene, projectile, x, y) {
    scene.explode(x, y, this.explosion, projectile.owner);
    scene.addGas(x, y - 12, this.gas, projectile.owner);
    return null;
  }
}

/**
 * Святая граната: кара врагам, благодать своим. Взрыв (explosion.spareOwn)
 * команду стрелка не ранит и не толкает — combat._blastWorms пропускает её,
 * — а своих в радиусе поражения ещё и лечит на heal hp. Землю рвёт у всех:
 * упасть в собственную воронку можно. Лечение — только у того, кто ходит:
 * при показе чужого хода здоровье приносит снимок, здесь — только «+20».
 */
export class HolyWeapon extends Weapon {
  constructor(cfg) {
    super(cfg);
    this.heal = cfg.heal ?? 20;
  }

  onDetonate(scene, projectile, x, y) {
    scene.explode(x, y, this.explosion, projectile.owner);
    const team = projectile.owner?.team;
    if (team == null) return null;
    for (const w of scene.worms) {
      // down — выбыл в показе чужого хода; лечим и в показе: снимок всё равно сверит
      if (!w.alive || w.down || w.team !== team) continue;
      if (Math.hypot(w.x - x, w.centerY - y) > this.explosion.damageRadius) continue;
      w.heal(this.heal);
      scene.fx?.pickup?.(w.x, w.centerY - 24, `+${this.heal}`, '#8ef0a0');
    }
    return null;
  }
}

/**
 * Магнит: летит как обычный снаряд, а где коснулся земли или бойца — или
 * где его застал тап по экрану (projectile.tapBoom) — там встаёт поле
 * (fieldWeapon, снаряд с projectile.field). Поле полторы секунды тянет к
 * себе всех бойцов в радиусе — и своих — и мины, потом разряд (взрыв без
 * воронки), и пойманные падают. Над водой у берега — топит, под потолком —
 * роняет с высоты, у края уступа — стаскивает вниз. Упал в воду — коротит,
 * поля нет. Вся тяга — в
 * ProjectileMotion._fieldStep, картинка — ProjectileView._drawField.
 */
export class MagnetWeapon extends Weapon {
  constructor(cfg) {
    super(cfg);
    this.fieldWeapon = cfg.fieldWeapon;
  }

  onDetonate(scene, projectile, x, y) {
    // Лёг на дно под водой — коротит: иначе одним броском к берегу
    // утаскивало бы под воду всех в радиусе, без всякого умения
    if (y > CFG.WATER_Y) {
      scene.fx?.splash(x, CFG.WATER_Y);
      scene.fx?.sound('splash');
      return null;
    }
    const f = new Projectile(scene, x, y, 0, 0, this.fieldWeapon, projectile.owner);
    f.insideGround = false;
    f.ownerGrace = Infinity;
    scene.fx?.sound('thunk');
    scene.rig?.shake(120, 0.003);
    return [f];
  }
}
