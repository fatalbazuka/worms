import { rangeProjectile } from '../core/rangeBalance.js';
/**
 * Снаряд с самописной физикой: жизнь, кадр и порядок правил подшага.
 *
 * Файл разложен на три, все методы — на Projectile.prototype:
 *   Projectile.js       — конструктор, update (фитиль, страховка по
 *                         времени, подшаги), _substep — порядок правил,
 *                         сплит, подрыв с множителем тактики, destroy;
 *   ProjectileMotion.js — сами правила движения и касаний: интегрирование,
 *                         отскок, липучка, пролом, бурение, овца, доворот,
 *                         бумеранг, попадание в бойца;
 *   ProjectileView.js   — картинка и след.
 *
 * Единицы: пиксели мира, секунды, px/с и px/с²; y растёт вниз.
 * Каждый кадр — CFG.SUBSTEPS подшагов, и внутри каждого земля
 * трассируется попиксельно (Terrain.raycast), а боец — по всему отрезку
 * шагом 4 px: даже быстрый снаряд не проскочит тонкую перемычку или бойца.
 * Поведение задаёт weapon.projectile (поля — в weapons/Weapon.js,
 * ProjectileCfg), что делать при подрыве — weapon.onDetonate.
 *
 * Кто создаёт: оружие (Weapon.fire), сплит, монстры, аффиксы. Список
 * живых снарядов — scene.projectiles; update зовёт GameScene.
 *
 * Подводные камни:
 *   • ai/ballistics.js (simulateShot/simulateFlight) повторяет этот
 *     интегратор и правила касаний «в уме» — правка здесь без правки там,
 *     и бот целится мимо;
 *   • поля читают снаружи — не переименовывать: тесты (pierced, stuck,
 *     bounces, walking, resting, digging, age, caught, smashed, hitWorm),
 *     сеть и бот (splitAt, splitSend, armY),
 *     тактика GameScene (launch), бот и тесты (direct);
 *   • землю мимо scene.explode снаряд режет сам (_carve: пролом, крот) —
 *     целыми координатами и с записью в журнал хода, иначе снимок и
 *     дуэль не соберут ту же землю;
 *   • при показе чужого хода (scene.replaying) снаряд летит, режет землю и
 *     рвётся по-настоящему (GameScene._replayExplode), но итог приносит снимок.
 */
import { CFG } from '../config.js';
import { ProjectileMotion } from './ProjectileMotion.js';
import { ProjectileView } from './ProjectileView.js';
import { mixin } from '../core/mixin.js';

/** Тактика: ближе этого (px) от ствола ракета не взведена. Нужен и боту, и подсказкам. */
export const ARM_DIST = 110;

export class Projectile {
  /**
   * @param weapon  чьи правила полёта и подрыва (Weapon)
   * @param owner   стрелок (Worm) или null — монстр, аффикс
   */
  constructor(scene, x, y, vx, vy, weapon, owner) {
    this.scene = scene;
    this.terrain = scene.terrain;
    this.weapon = weapon;
    this.flightCfg = rangeProjectile(scene, weapon);
    this.owner = owner;

    this.x = x; this.y = y;
    this.vx = vx; this.vy = vy;

    this.alive = true;
    this.age = 0;                   // секунды полёта
    this.fuseLeft = weapon.projectile.fuse || 0;
    this.digging = false;
    this.digLeft = 0;
    this.resting = false;

    // Если вылетаем из земли (боец в яме) — не считаем это попаданием,
    // пока снаряд не окажется в воздухе.
    this.insideGround = this.terrain.solidAt(x, y);
    this.ownerGrace = 0.12;         // секунд, пока снаряд не задевает своего стрелка

    this.trailPts = [];
    this._buildView();
  }

  /** Кадр: фитиль, страховка по времени, CFG.SUBSTEPS подшагов, картинка. */
  update(dt) {
    if (!this.alive) return;
    this.age += dt;
    if (this.ownerGrace > 0) this.ownerGrace -= dt;

    if (this.fuseLeft > 0) {
      this.fuseLeft -= dt;
      if (this.fuseLeft <= 0) { this.detonate(this.x, this.y); return; }
    }

    // Страховка: снаряд без фитиля и с отскоком мог бы прыгать вечно,
    // и ход не сдвинулся бы никогда. Через PROJECTILE_MAX_LIFE подрываем.
    if (this.age > CFG.PROJECTILE_MAX_LIFE) {
      this.detonate(this.x, this.y);
      return;
    }

    const sdt = dt / CFG.SUBSTEPS;
    for (let i = 0; i < CFG.SUBSTEPS && this.alive; i++) this._substep(sdt);

    if (this.alive) this._syncView();
  }

  /**
   * Подшаг. Порядок правил несущий (и повторён в ai/ballistics.js):
   * поле магнита, вихрь, трясучка, бумеранг, сплит по сети, бурение, доворот самонаводки, бег овцы,
   * прилипший и лежащий, интегрирование, вылет за мир, высота взвода
   * авиаракеты, боец на отрезке, земля на отрезке, касание земли.
   */
  _substep(dt) {
    const p = this.flightCfg ?? this.weapon.projectile;

    // Поле магнита стоит на месте и тянет (ProjectileMotion._fieldStep)
    if (p.field) { this._fieldStep(dt, p); return; }
    // Вихрь идёт по земле, трясучка трясёт карту — своим ходом, без полёта
    if (p.twister) { this._twisterStep(dt, p); return; }
    if (p.quake) { this._quakeStep(dt, p); return; }
    if (p.boomerang) { this._boomerangStep(dt, p); return; }
    // Сплит по сети: соперник разделил ракету в этот момент полёта. Или
    // бот «тапнул» (splitSend): его тап, как и тап игрока (combat.trySplit),
    // уходит в сеть и в запись дуэли — иначе у зрителя граната бота
    // долетала бы до фитиля, а сплит-ракета не делилась
    if (this.splitAt != null && this.age >= this.splitAt) {
      const t = this.age;
      if (this.split() && this.splitSend) this.scene.net?.sendSplit?.({ turn: this.scene.turn.turnNumber, t });
      return;
    }
    if (this.digging) { this._digStep(dt); return; }
    if (p.homing && this.age >= p.homeDelay) this._steer(dt, p);
    // Овца на земле: бежит сама
    if (this.walking) { this._walkStep(dt, p); return; }

    if (this.stuck) {
      // Прилипла. Стену под ней снесли — отваливается и липнет заново
      if (!this._touchesGround(p.radius + 3)) { this.stuck = false; } else return;
    }

    if (this.resting) {
      // Лежит на земле (граната). Если землю под ней снесли — снова падает.
      if (!this.terrain.solidInRow(this.x - p.radius, this.x + p.radius, this.y + p.radius + 1)) {
        this.resting = false;
      } else {
        return;
      }
    }

    this._integrate(dt, p);
    const nx = this.x + this.vx * dt;
    const ny = this.y + this.vy * dt;

    // Вылет за пределы мира
    if (nx < -80 || nx > this.terrain.width + 80 || ny > this.terrain.height + 120) {
      if (ny > CFG.WATER_Y && nx > 0 && nx < this.terrain.width) {
        this.scene.fx.splash(Math.min(Math.max(nx, 0), this.terrain.width), CFG.WATER_Y);
      }
      this.destroy();
      return;
    }
    if (ny < -3000) { this.destroy(); return; }

    // Ракета авиаудара на башне: пока не дошла до своей высоты (armY),
    // она «высоко» — этажи и бойцов выше точки прицела пролетает насквозь
    if (this.armY != null) {
      if (ny < this.armY) {
        this.x = nx; this.y = ny;
        if (this.view && this.view.alpha !== 0.5) this.view.setAlpha(0.5);
        this._pushTrail();
        return;
      }
      this.armY = null;
      this.view?.setAlpha(1);
      // Взвелась внутри перекрытия — подождёт, пока выйдет из него
      this.insideGround = this.terrain.solidAt(nx, ny);
    }

    // Прямое попадание в бойца — по всему отрезку, а не по его концу.
    // Землю мы и так трассируем попиксельно, а бойца проверяли одной
    // точкой: на большой скорости подшаг длиннее бойца, и снаряд проходил
    // сквозь него насквозь. Крот на полной силе улетал за цель на треть
    // экрана и рвался там.
    const wormHit = this.weapon.id === 'dynamite'
      ? null : this._wormOnSegment(this.x, this.y, nx, ny);
    if (wormHit) {
      // Истукан бойца не замечает: бьёт и падает дальше (_smash)
      if (p.smash > 0 && (this.smashed ?? 0) < p.smash) { this._smashAt(wormHit.x, wormHit.y, p, wormHit.w); return; }
      this.x = wormHit.x; this.y = wormHit.y;
      this.direct = true;          // прямое попадание (тактика: сильнее)
      this.hitWorm = wormHit.w;    // в кого (пузырь запирает именно его)
      this.detonate(wormHit.x, wormHit.y);
      return;
    }

    // Попиксельная трассировка по маске
    const ray = this.terrain.raycast(this.x, this.y, nx, ny);

    if (this.insideGround) {
      // Ждём, пока снаряд покинет землю, только потом включаем коллизию
      this.x = nx; this.y = ny;
      if (!this.terrain.solidAt(nx, ny)) this.insideGround = false;
      this._pushTrail();
      return;
    }

    if (!ray.hit) {
      this.x = nx; this.y = ny;
      this._pushTrail();
      return;
    }

    this._onGround(ray, p);
  }

  /**
   * Сплит-ракета: тап в полёте — три ракеты веером по текущему курсу.
   * Не разделил — рвётся при ударе, как обычная. Граната и овца (tapBoom)
   * на тот же тап рвутся на месте, магнит — зависает там, где летел (его
   * onDetonate ставит поле).
   * @returns {boolean} сработал ли тап
   */
  split() {
    // Граната, овца, магнит: тот же тап, только подрыв на месте
    if (this.alive && this.weapon.projectile.tapBoom) { this.detonate(this.x, this.y); return true; }
    if (!this.alive || !this.weapon.projectile.split) return false;
    this.alive = false;
    const child = this.weapon.projectile.split;
    const speed = Math.hypot(this.vx, this.vy) || 1;
    const a0 = Math.atan2(this.vy, this.vx);
    const kids = [-0.24, 0, 0.24].map((da) => new Projectile(this.scene, this.x, this.y,
      Math.cos(a0 + da) * speed, Math.sin(a0 + da) * speed, child, this.owner));
    // Точка вылета (launch) — от матери: тактика (_blastMul) считает по ней взвод и прямое попадание
    for (const k of kids) { k.insideGround = false; k.ownerGrace = 0; k.launch = this.launch; }
    this.scene.projectiles.push(...kids);
    this.scene.fx?.dust(this.x, this.y, 6);
    this.scene.fx?.sound('shot');
    this._cleanupView();
    return true;
  }

  /**
   * Подрыв в (x, y): weapon.onDetonate, вокруг вызова — множитель тактики
   * в scene.blastMul (сбрасывается в 1 и при исключении). Что вернул
   * onDetonate (бомблеты, пчёлы), уходит в scene.projectiles.
   */
  detonate(x, y) {
    if (!this.alive) return;
    this.alive = false;
    const mul = this._blastMul(x, y);
    this.scene.blastMul = mul;
    // Сколько отскоков было до взрыва — для выкрика «Рикошет!» (combat._impact; только вид)
    this.scene.blastBounces = this.bounces ?? 0;
    let spawned;
    try { spawned = this.weapon.onDetonate(this.scene, this, x, y); } finally {
      this.scene.blastMul = 1;
      this.scene.blastBounces = 0;
    }
    this._cleanupView();
    if (spawned && spawned.length) this.scene.projectiles.push(...spawned);
  }

  /**
   * Тактика: ракета взводится на ARM_DIST от ствола — вплотную она едва
   * царапает (×0.3) и почти не толкает; прямое попадание в бойца — ×1.4.
   * Что ложится и ждёт (фитиль, липучка, овца), взводится и так.
   */
  _blastMul(x, y) {
    const s = this.scene, p = this.weapon.projectile;
    // Монстрам множитель не достаётся (combat._blastObjects) — и надписи нет
    const quiet = this.hitWorm?.isMonster;
    if (!s.tactics || !this.launch || p.fuse > 0 || p.sticky || p.walker || p.armless) return 1;
    if (Math.hypot(x - this.launch.x, y - this.launch.y) < ARM_DIST) {
      if (!quiet) s.fx?.callout?.(x, y - 40, 'не взвелась', '#c8ccd6', 24);
      return 0.3;
    }
    if (this.direct) {
      if (!quiet) s.fx?.callout?.(x, y - 56, 'Прямое!', '#ffd166', 30);
      return 1.4;
    }
    return 1;
  }

  /** Убрать без взрыва (за краем мира, пойман бумеранг, конец полёта по таймеру хода). */
  destroy() {
    if (!this.alive) return;
    this.alive = false;
    this._cleanupView();
  }
}

mixin(Projectile, ProjectileMotion, ProjectileView);
