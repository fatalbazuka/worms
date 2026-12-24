import { rangeBlast, rangeProjectile, rangeBalance } from '../core/rangeBalance.js';
/**
 * Оружие со своей механикой подрыва или полёта:
 *
 *   ClusterWeapon — кассета и улей: взрыв + веер бомблетов (пчёл);
 *   SheepWeapon   — овца: бег по земле целиком в Projectile (walker);
 *   GasWeapon     — колба: на месте подрыва остаётся облако газа;
 *   HolyWeapon    — святая: своих не ранит, а лечит;
 *   MagnetWeapon  — магнит: на месте подрыва — поле, которое тянет;
 *   FireWeapon    — перчик: взрыв и горящие пятна на земле (entities/Fire.js);
 *   TwisterWeapon — вихрь: идёт по земле от стрелка, подхватывает и бросает;
 *   BubbleWeapon  — пузырь: запирает бойца, тот всплывает и падает;
 *   QuakeWeapon   — трясучка: толчки по всей карте, бойцы съезжают по склонам.
 *
 * Своё у вихря, пузыря и трясучки — в ProjectileMotion (_twisterStep,
 * _quakeStep) и Worm (пузырь: trapBubble, _bubbleStep). Бот (ai/levels.js,
 * ai/special.js) берёт кассету, пчёл, овцу, газ, святую, магнит и перчик;
 * вихрь, пузырь и трясучку — нет: их исход он не просчитывает. Оценки бота
 * повторяют правила отсюда (веер пчёл, осадка газа, поле магнита).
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
    scene.explode(x, y, rangeBlast(scene, this.explosion, this), projectile.owner);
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
 * Газ тяжёлый: облако оседает и стекает в низину (GasCloud.settle — в
 * combat.addGas и в конце каждого хода). Живёт несколько ходов и в конце
 * каждого хода травит всех, кто в нём стоит (GameScene.tickHazards).
 * Облако — часть снимка партии, как мины.
 */
export class GasWeapon extends Weapon {
  constructor(cfg) {
    super(cfg);
    this.gas = Object.assign({ radius: 72, turns: 3, damage: 10 }, cfg.gas);
  }

  onDetonate(scene, projectile, x, y) {
    scene.explode(x, y, rangeBlast(scene, this.explosion, this), projectile.owner);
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
    scene.explode(x, y, rangeBlast(scene, this.explosion, this), projectile.owner);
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
 * себе чужих бойцов в радиусе (своих — нет) и мины, потом разряд (взрыв без
 * воронки, своих не ранит), и пойманные падают. Над водой у берега — топит, под потолком —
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

/**
 * Перчик: лопается небольшим взрывом, а по земле вокруг остаются горящие
 * пятна (flames: patches штук через step px, r — полуширина, turns ходов,
 * damage за ожог). Пятно — предмет сцены (entities/Fire.js, scene.fire),
 * переживает ход и едет в снимке, как газ. Обжигает того, кто в нём стоит
 * или через него идёт, — не чаще раза за ход на бойца — и подбрасывает.
 * Места пятен — по маске земли после воронки, целыми: у всех одинаково.
 */
export class FireWeapon extends Weapon {
  constructor(cfg) {
    super(cfg);
    this.flames = Object.assign({ patches: 5, step: 26, r: 14, turns: 2, damage: 8 }, cfg.flames);
  }

  onDetonate(scene, projectile, x, y) {
    scene.explode(x, y, rangeBlast(scene, this.explosion, this), projectile.owner);
    if (y > CFG.WATER_Y) return null;
    scene.fx?.sound('flame');
    const f = rangeBalance(scene) ? { ...this.flames, patches: 7, r: 17 } : this.flames;
    const half = (f.patches - 1) / 2;
    const t = scene.terrain;
    for (let i = 0; i < f.patches; i++) {
      const px = Math.round(x + (i - half) * f.step);
      if (px < 4 || px > t.width - 4) continue;
      // Поверхность рядом с точкой взрыва: первая твердь с воздухом над ней
      let py = null;
      for (let yy = Math.round(y) - 48; yy <= Math.round(y) + 96; yy++) {
        if (!t.solidAt(px, yy) && t.solidAt(px, yy + 1)) { py = yy; break; }
      }
      if (py === null || py > CFG.WATER_Y - 2) continue;
      scene.addFire(px, py, f, projectile.owner);
    }
    return null;
  }
}

/**
 * Вихрь: не летит, а идёт по земле от стрелка в сторону ствола — дальше,
 * чем сильнее натянул (fuseLeft — время жизни). Взбирается на уступы до
 * 30 px, с обрыва спускается, над водой идёт дальше по воде; стена выше —
 * рассеивается. Кого задел (своего стрелка — не сразу) — подхватывает: урон,
 * боец кружит над вихрем и поднимается, а через twister.hold с (или когда
 * вихрь кончился) вылетает вперёд и вверх (fling). Над водой отпустил — утонул.
 * Ход — ProjectileMotion._twisterStep; вид — ProjectileView (кружится).
 */
export class TwisterWeapon extends Weapon {
  fire(scene, x, y, vx, vy, owner) {
    const side = vx >= 0 ? 1 : -1;
    const power = Math.min(1, Math.hypot(vx, vy) / CFG.AIM_MAX_POWER);
    const tw = this.projectile.twister;
    const ox = owner ? Math.round(owner.x + side * 22) : x;
    const oy = owner ? Math.round(owner.y) : y;
    const p = new Projectile(scene, ox, oy, 0, 0, this, owner);
    p.dir = side;
    p.fuseLeft = tw.life * (0.35 + 0.65 * power);
    p.insideGround = false;
    p.ownerGrace = Infinity;
    scene.fx?.sound('whirl');
    return [p];
  }

  /** Вышвырнуть пойманного: вперёд по ходу вихря и вверх; падение — отсюда. */
  fling(w, projectile) {
    if (!w.alive || w.down) return;
    const tw = this.projectile.twister;
    w.vx = (projectile.dir ?? 1) * tw.fling * 0.55;
    w.vy = -tw.fling;
    w.grounded = false;
    w.fallStartY = w.y;
    projectile.scene.fx?.flare(w.x, w.centerY, 'tornado', 0.6);
  }

  onDetonate(scene, projectile, x, y) {
    for (const w of projectile.caught ?? []) this.fling(w, projectile);
    scene.fx?.flare(x, y - 30, 'tornado', 1);
    return null;
  }
}

/**
 * Пузырь: медленный лёгкий шар, ветер его сносит. Попал в бойца — тот
 * заперт в пузыре (Worm.trapBubble): всплывает (bubble.rise px/с), дрейфует
 * по ветру и через bubble.time с — или задев потолок — лопается, и боец
 * падает с высоты. Взрыва нет: урон — за поимку и от падения, а над водой
 * пузырь лопнул — утонул. Мимо бойца — лопается сам.
 */
export class BubbleWeapon extends Weapon {
  onDetonate(scene, projectile, x, y) {
    const w = projectile.hitWorm;
    if (w?.alive && !w.down && typeof w.trapBubble === 'function') {
      w.trapBubble(rangeProjectile(scene, this).bubble, projectile.owner);
      scene.tagHit?.(w, projectile.owner);
      return null;
    }
    scene.fx?.flare(x, y, 'pop', 0.6);
    return null;
  }
}

/**
 * Трясучка: стрелок топает — карта трясётся quake.pulses раз через
 * quake.every с. Каждый толчок подбрасывает всех, кто стоит на земле или
 * висит (кроме стрелка), и сталкивает по склону (по нормали земли под
 * ногами): с уступов съезжают, с краёв падают в воду; висящих стряхивает.
 * Урон — один раз, на первом толчке. Без случайности: толчок по уклону
 * и по чётности номера. Снаряд-«топот» висит над стрелком и нужен, чтобы
 * ход ждал конца тряски (ProjectileMotion._quakeStep).
 */
export class QuakeWeapon extends Weapon {
  fire(scene, x, y, vx, vy, owner) {
    const p = new Projectile(scene, owner ? owner.x : x, (owner ? owner.y : y) - 70, 0, 0, this, owner);
    p.insideGround = false;
    p.ownerGrace = Infinity;
    scene.fx?.sound('rumble');
    return [p];
  }

  onDetonate() { return null; }
}
