/**
 * Оружие со своей механикой подрыва или полёта:
 *
 *   ClusterWeapon — кассета и улей: взрыв + веер бомблетов (пчёл);
 *   SheepWeapon   — овца: бег по земле целиком в Projectile (walker);
 *   GasWeapon     — колба: на месте подрыва остаётся облако газа.
 */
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
