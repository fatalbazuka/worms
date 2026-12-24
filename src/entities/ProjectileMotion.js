import { bodies, gapTo, sameSide } from '../core/bodies.js';
/**
 * Правила движения снаряда — методы Projectile, примешанные к
 * Projectile.prototype (Projectile.js, там же порядок их вызова в _substep).
 *
 * Здесь: интегрирование скорости (с двигателем базуки — _ignite),
 * касание земли по повадкам ствола (овца, магнитная мина, липучка, пролом
 * гири и бура, бурение крота, отскок, фитиль), бег овцы, доворот
 * самонаводки, бумеранг, поле магнита, бурение, попадание в бойца или
 * монстра; вихрь (_twisterStep), трясучка (_quakeStep), удары истукана
 * (_smashAt). Новые три в ai/ballistics.js не повторены: бот вихрь и
 * трясучку не берёт, истукана считает первым касанием (solveAir). Единицы: пиксели мира, секунды
 * подшага (dt), px/с и px/с².
 *
 * ai/ballistics.js повторяет эти правила для бота (simulateFlight) — меняя
 * формулу или порядок здесь, правь и там. Порядок операций с плавающей
 * точкой не трогать даже «эквивалентно»: снимок и свёртка хода у
 * соперника считаются по тем же числам.
 */
import { CFG } from '../config.js';
import { storyHomingTarget } from '../core/storyTargets.js';

/** Крот: не быстрее стольких px/с под землёй; за сколько px чует врага. */
export const DIG_SPEED = 320;
export const DIG_SENSE = 44;

export const ProjectileMotion = {
  /**
   * Скорость за подшаг: ветер как горизонтальное ускорение, тяжесть,
   * сопротивление воздуха (drag, 1/с). Самонаводка после захвата цели
   * летит ровно — сама держит курс: ветер слабее, тяжести нет.
   */
  _integrate(dt, p) {
    const locked = p.homing && this.age >= p.homeDelay;
    this.vx += this.scene.wind * p.windScale * (locked ? 0.2 : 1) * dt;
    if (this.cruiseLeft > 0) {
      // Двигатель базуки работает: летит прямо, тяжести нет
      this.cruiseLeft -= dt;
    } else {
      this.vy += CFG.GRAVITY * p.gravityScale * (locked ? 0 : 1) * dt;
      // Вершина дуги (или выстрел вниз — сразу): зажигание
      if (p.cruise > 0 && !this.cruised && this.vy >= 0) this._ignite(p);
    }
    if (p.drag > 0) {
      const f = Math.exp(-p.drag * dt);
      this.vx *= f; this.vy *= f;
    }
  },

  /**
   * Базука: на вершине дуги включается двигатель — рывок скорости в
   * cruiseBoost раз и p.cruise секунд полёта по прямой без тяжести. Один раз
   * за полёт. ai/ballistics.js повторяет это в simulateShot и simulateFlight.
   */
  _ignite(p) {
    this.cruised = true;
    this.cruiseLeft = p.cruise;
    this.vx *= p.cruiseBoost;
    this.vy *= p.cruiseBoost;
    this.scene.fx?.sound('rope');
    this.scene.fx?.dust(this.x, this.y, 5);
  },

  /**
   * Поле магнита (снаряд MAGNET_FIELD — его ставит MagnetWeapon.onDetonate):
   * стоит на месте и тянет к себе. Каждый чужой боец в радиусе (команду
   * стрелка поле не трогает, разряд её не ранит — spareOwn) отрывается от
   * земли, стены и троса и плывёт к точке чуть выше магнита
   * (lift) со скоростью не больше speed, ближе — медленнее (stiff); тяжесть
   * поле гасит, скорость доводится к нужной с «хваткой» grip, 1/с. Окопался
   * — тянет втрое слабее. Мины в радиусе ползут к магниту сквозь воздух
   * (mineSpeed), но не в землю. Время поля — фитиль снаряда; по фитилю
   * разряд (weapon.onDetonate — взрыв без воронки), и пойманные падают с
   * той высоты, где висели (fallStartY держим на текущей).
   *
   * При показе чужого хода (replaying) поле работает так же — как и взрыв
   * при показе (combat._replayExplode): итог всё равно приносит снимок, а
   * утонуть в показе нельзя (Worm._downInShow). Выбывших в показе (down)
   * не трогает. ДЕТЕРМИНИЗМ: обход scene.worms и scene.mines по порядку,
   * без случайности.
   */
  _fieldStep(dt, p) {
    const f = p.field;
    const s = this.scene;
    this.caught ??= new Set();
    const R = f.radius;
    const cy = this.y - f.lift;
    const a = 1 - Math.exp(-f.grip * dt);
    const team = this.owner?.team;
    for (const w of s.worms) {
      if (!w.alive || w.down) continue;
      // Своих не тянет: «магнит на свалку» не должен ронять своих же
      if (team != null && sameSide(s, w.team, team)) continue;
      if (!this.caught.has(w)) {
        // Ловит в радиусе вокруг самого магнита; пойманного уже не отпускает
        if (Math.hypot(this.x - w.x, this.y - w.centerY) > R) continue;
        this.caught.add(w);
        // Оторвать от земли, стены и троса — дальше боец летит
        w.applyImpulse(0, 0);
        // Кто поймал — тому и выбывание, если боец потом упадёт или утонет
        if (this.owner) {
          w.lastHit = {
            team: this.owner.team, weapon: s.turn?.weapon?.name ?? '',
            who: s._whoLabel?.(this.owner.team) ?? '', turn: s.turn?.turnNumber ?? 0,
          };
        }
      }
      const dx = this.x - w.x, dy = cy - w.centerY;
      const d = Math.hypot(dx, dy);
      const k = w.guard ? 0.35 : 1;
      const want = Math.min(f.speed * k, d * f.stiff);
      const tx = d > 0.5 ? (dx / d) * want : 0;
      const ty = d > 0.5 ? (dy / d) * want : 0;
      w.vx += (tx - w.vx) * a;
      w.vy += (ty - w.vy) * a - CFG.GRAVITY * dt;
      w.grounded = false;
      w.fallStartY = w.y;
    }
    // Мины — тоже железо: ползут к магниту по воздуху, в землю не лезут
    for (const m of s.mines) {
      if (!m.alive) continue;
      const dx = this.x - m.x, dy = this.y - m.y;
      const d = Math.hypot(dx, dy);
      if (d > R || d < 8) continue;
      const step = Math.min(d - 8, f.mineSpeed * dt);
      const nx = m.x + (dx / d) * step, ny = m.y + (dy / d) * step;
      if (this.terrain.solidAt(nx, ny - 4)) continue;
      m.x = nx; m.y = ny; m.vy = 0;
    }
  },

  /**
   * Вихрь (TwisterWeapon): идёт по земле в сторону dir со скоростью speed.
   * Ступенька до CLIMB px — взбирается, стена выше — рассеивается
   * (подрыв: пойманных бросает, TwisterWeapon.onDetonate); под ногами
   * пусто — спускается, а над водой идёт по её глади. Кого задел в полосе
   * radius по x и height вверх от земли — ловит (урон один раз): пойманный
   * кружит над вихрем и поднимается, тяжесть вихрь гасит (как магнит:
   * скорость доводится к нужной), падение считается от текущей высоты;
   * через hold с его вышвыривает вперёд и вверх (TwisterWeapon.fling), и
   * второй раз тот же вихрь его не ловит.
   * Своего стрелка первые 0.7 с не трогает. ДЕТЕРМИНИЗМ: без случайности,
   * обход scene.worms по порядку; пыль — только вид.
   */
  _twisterStep(dt, p) {
    const tw = p.twister;
    const s = this.scene, t = this.terrain;
    const CLIMB = 30;
    this.caught ??= new Set();
    this.caughtAt ??= new Map();
    const nx = this.x + (this.dir ?? 1) * tw.speed * dt;
    if (nx < 6 || nx > t.width - 6) { this.detonate(this.x, this.y); return; }
    let y = Math.round(this.y);
    const waterTop = CFG.WATER_Y - 3;
    if (t.solidAt(nx, y)) {
      let up = 0;
      while (up <= CLIMB && t.solidAt(nx, y - up)) up++;
      if (up > CLIMB) { this.detonate(this.x, this.y); return; }
      y -= up;
      this.fall = 0;
    } else if (!t.solidAt(nx, y + 1) && y < waterTop) {
      this.fall = Math.min(600, (this.fall ?? 0) + 1400 * dt);
      const drop = Math.ceil(this.fall * dt);
      for (let k = 0; k < drop && !t.solidAt(nx, y + 1) && y < waterTop; k++) y++;
    } else this.fall = 0;
    this.x = nx;
    this.y = Math.min(y, waterTop);
    // Пыль из-под вихря — раз в 0.18 с (только вид)
    const fxN = Math.floor(this.age / 0.18);
    if (fxN !== this._fxN) { this._fxN = fxN; s.fx?.dust(this.x, this.y, 3); }

    this.released ??= new Set();
    for (const w of s.worms) {
      if (!w.alive || w.down || this.caught.has(w) || this.released.has(w)) continue;
      if (w === this.owner && this.age < 0.7) continue;
      if (Math.abs(w.x - this.x) > tw.radius || w.y < this.y - tw.height || w.y > this.y + 24) continue;
      this.caught.add(w);
      this.caughtAt.set(w, this.age);
      w.applyImpulse(0, 0);
      w.damage(tw.damage, 'вихрь');
    }
    const a = 1 - Math.exp(-10 * dt);
    const lim = (v) => Math.max(-700, Math.min(700, v));
    for (const w of [...this.caught]) {
      if (!w.alive || w.down) continue;
      const held = this.age - this.caughtAt.get(w);
      // Покружил hold с — вылетает вперёд и вверх; второй раз не ловится
      if (held >= tw.hold) {
        this.caught.delete(w);
        this.released.add(w);
        this.weapon.fling(w, this);
        continue;
      }
      const ph = s.worms.indexOf(w) * 1.7;
      const tx = this.x + Math.sin(this.age * 9 + ph) * 18;
      const ty = this.y - 36 - Math.min(84, held * 110);
      w.vx += (lim((tx - w.x) * 9) - w.vx) * a;
      w.vy += (lim((ty - w.centerY) * 9) - w.vy) * a - CFG.GRAVITY * dt;
      w.grounded = false;
      w.hang = null;
      w.fallStartY = w.y;
    }
  },

  /**
   * Трясучка (QuakeWeapon): толчки по возрасту снаряда — первый сразу,
   * дальше раз в every с, всего pulses. Каждый — тряска камеры и
   * _quakePulse. ДЕТЕРМИНИЗМ: номер толчка — от age, без случайности.
   */
  _quakeStep(dt, p) {
    const q = p.quake;
    const n = Math.min(q.pulses, Math.floor(this.age / q.every) + 1);
    while ((this.pulses ?? 0) < n) {
      this.pulses = (this.pulses ?? 0) + 1;
      this._quakePulse(q, this.pulses);
    }
  },

  /**
   * Толчок k: всех, кто стоит или висит (кроме стрелка), — вверх на hop и
   * вбок по уклону земли под ногами (нормаль, push) плюс качка в сторону
   * чётности толчка. Окопавшийся сдвигается втрое слабее (applyImpulse).
   * Урон — на первом толчке. В воздухе — не задевает.
   */
  _quakePulse(q, k) {
    const s = this.scene, t = this.terrain;
    const dir = k % 2 ? 1 : -1;
    s.rig?.shake(240, 0.011);
    s.fx?.sound('quake');
    s.fx?.flare(this.x, this.y + 70, 'quake', 1);
    for (const w of s.worms) {
      if (!w.alive || w.down || w === this.owner) continue;
      if (!w.grounded && !w.hang) continue;
      const n = t.normalAt(w.x, w.y + 3, 8);
      w.applyImpulse(n.x * q.push + dir * q.push * 0.3, -q.hop);
      if (k === 1) w.damage(q.damage, 'тряска');
    }
  },

  /**
   * Истукан (projectile.smash): удар взрывом в точке касания — земли или
   * бойца — и дальше вниз сквозь свою же воронку, медленнее. smash ударов,
   * следующее касание — подрыв (onDetonate: последний взрыв). Ударенного
   * бойца больше не замечает (skipWorms), иначе бил бы его в упор каждый
   * подшаг. Воронки — через scene.explode: целые и в журнале хода.
   */
  _smashAt(x, y, p, worm) {
    const s = this.scene;
    this.smashed = (this.smashed ?? 0) + 1;
    if (worm) (this.skipWorms ??= new Set()).add(worm);
    this.x = x; this.y = y;
    s.explode(x, y, this.weapon.explosion, this.owner);
    s.fx?.sound(this.weapon.landSound);
    this.vx *= 0.3;
    this.vy = Math.max(this.vy * 0.6, 260);
    this.insideGround = this.terrain.solidAt(x, y);
  },

  /**
   * Отрезок подшага упёрся в землю (ray — Terrain.raycast). Повадки ствола
   * по порядку: первая подошедшая решает, иначе — взрыв в точке касания.
   */
  _onGround(ray, p) {
    if (p.smash > 0 && (this.smashed ?? 0) < p.smash) { this._smashAt(ray.x, ray.y, p, null); return; }
    if (p.walker) { this._landWalker(ray, p); return; }
    if (p.deploy === 'mine') { this._deployMine(ray); return; }
    if (p.sticky) { this._stick(ray, p); return; }
    // Гиря (pierce) и бур (pierceTimes — несколько перекрытий подряд)
    if (p.pierce > 0 && (this.pierced ?? 0) < (p.pierceTimes ?? 1)) { this._pierce(ray, p); return; }
    // Крот роет один раз: вышел на воздух и встретил землю снова — взрыв
    if (p.digRadius > 0 && !this.dug) { this._startDig(ray, p); return; }
    if (p.bounciness > 0) { this._bounce(ray, p); return; }
    // Заряд с фитилём и без отскока (динамит) ложится и ждёт фитиля, а не
    // рвётся от касания земли
    if (this.fuseLeft > 0) { this._restOnFuse(ray); return; }

    if (p.freeImpact) {
      this.x = ray.freeX; this.y = ray.freeY;
      this.detonate(this.x, this.y);
      return;
    }
    this.x = ray.x; this.y = ray.y;
    this.detonate(ray.x, ray.y);
  },

  /**
   * Овца и снежный ком: приземлились — побежали туда, куда летели; боком о
   * стену — отлетают. У кома фитиль (rollFuse) пошёл с первого касания пола.
   */
  _landWalker(ray, p) {
    this.x = ray.freeX; this.y = ray.freeY;
    const n = this.terrain.normalAt(ray.x, ray.y, 5);
    if (n.y < -0.45) {
      this.walking = true; this.air = false;
      this.dir = this.dir ?? (this.vx ? Math.sign(this.vx) : (this.owner?.facing ?? 1));
      this.vx = 0; this.vy = 0;
      if (p.rollFuse > 0 && this.fuseLeft <= 0) this.fuseLeft = p.rollFuse;
      this.scene.fx?.sound(p.rollFuse > 0 ? 'thunk' : 'jump');
    } else {
      // Ударилась боком о стену — отлетает и разворачивается
      this.dir = -(Math.sign(this.vx) || 1);
      this.vx = this.dir * Math.min(Math.abs(this.vx) * 0.3, 80);
      this.vy = Math.max(this.vy * 0.3, 0);
      this.x += n.x * 1.5; this.y += n.y * 1.5;
    }
  },

  /** Магнитная мина: легла — стала миной (scene.addMine), без взрыва. */
  _deployMine(ray) {
    this.x = ray.freeX; this.y = ray.freeY;
    this.alive = false;
    this._cleanupView();
    this.scene.addMine(this.x, this.y, this.weapon, this.owner, { magnetic: true });
    this.scene.fx?.sound(this.weapon.landSound);
  },

  /** Липучка: встала на месте касания, фитиль stickFuse с этого момента. */
  _stick(ray, p) {
    this.x = ray.freeX; this.y = ray.freeY;
    this.vx = 0; this.vy = 0;
    this.stuck = true;
    if (this.fuseLeft <= 0) this.fuseLeft = p.stickFuse || 3;
    this.scene.fx?.sound(this.weapon.landSound);
  },

  /**
   * Гиря: первый пол проламывает насквозь (колонна кругов r = 13 на
   * pierce px вглубь) и летит дальше вниз. Пролом считается одинаково и
   * при показе хода сопернику — как ходы крота. Под точкой касания пустоты
   * нет на всю глубину, что осталась (у бура — на все проломы), — сплошная
   * толща: рвётся сразу, на поверхности, иначе взрыв уходил вглубь и никого
   * не доставал.
   */
  _pierce(ray, p) {
    const r = 13;
    const ix = Math.round(ray.x), iy = Math.round(ray.y);
    const deep = p.pierce * ((p.pierceTimes ?? 1) - (this.pierced ?? 0)) + r;
    let open = false;
    for (let d = r + 1; d <= deep && iy + d < CFG.WATER_Y && !open; d++) open = !this.terrain.solidAt(ix, iy + d);
    if (!open) {
      this.x = ray.x; this.y = ray.y;
      this.detonate(ray.x, ray.y);
      return;
    }
    this.pierced = (this.pierced ?? 0) + 1;
    for (let d = 0; d <= p.pierce; d += 6) this._carve(Math.round(ray.x), Math.round(ray.y + d), r);
    this.x = ray.x; this.y = ray.y;
    this.vx *= 0.25;
    this.vy = Math.max(this.vy, 260);
    this.scene.rig.shake(120, 0.004);
    this.scene.fx?.sound(this.weapon.landSound);
  },

  /** Крот: в землю — и роет не дольше digTime секунд (_digStep). */
  _startDig(ray, p) {
    this.digging = true;
    this.digLeft = p.digTime;
    this.digNear = Infinity;     // как близко к врагу был в прошлый подшаг
    this.x = ray.x; this.y = ray.y;
    this.scene.rig.shake(90, 0.002);
    this.scene.fx?.sound('dig');
  },

  /** Динамит: лёг и ждёт фитиля. */
  _restOnFuse(ray) {
    this.x = ray.freeX; this.y = ray.freeY;
    this.vx = 0; this.vy = 0;
    this.resting = true;
  },

  /**
   * Отскок от земли по нормали: отражение с потерей энергии (bounciness)
   * и касательное трение (friction); медленнее 42 px/с — лёг (resting).
   * Попрыгунчик (maxBounces) рвётся на N-м отскоке.
   */
  _bounce(ray, p) {
    const n = this.terrain.normalAt(ray.x, ray.y, 5);
    const vn = this.vx * n.x + this.vy * n.y;
    // Правила партии могут приглушить отскок: на тесных этажах башни
    // прыгучая граната скатывалась с плиты раньше, чем взрывалась
    const rules = this.scene.rules ?? {};
    const bounce = p.bounciness * (rules.bounce ?? 1);
    const friction = p.friction * (rules.roll ?? 1);

    // Отражение с потерей энергии + касательное трение
    let rx = this.vx - (1 + bounce) * vn * n.x;
    let ry = this.vy - (1 + bounce) * vn * n.y;
    const tvn = rx * n.x + ry * n.y;
    const tx = rx - tvn * n.x, ty = ry - tvn * n.y;
    rx = tvn * n.x + tx * friction;
    ry = tvn * n.y + ty * friction;

    this.vx = rx; this.vy = ry;
    // Попрыгунчик: на N-м отскоке рвётся сам
    if (p.maxBounces > 0) {
      this.bounces = (this.bounces ?? 0) + 1;
      this.scene.fx?.sound('jump');
      if (this.bounces >= p.maxBounces || Math.hypot(rx, ry) < 42) {
        this.x = ray.freeX; this.y = ray.freeY;
        this.detonate(this.x, this.y);
        return;
      }
    } else if (vn < -60) {
      // Граната стучит по земле: слышно, сколько отскоков и где легла
      this.scene.fx?.sound('bounce', { gain: Math.min(0.6, Math.max(0.12, -vn / 700)) });
      if (vn < -260) this.scene.fx?.dust?.(ray.x, ray.y, 3);
    }
    // Отодвигаем от поверхности, чтобы не залипнуть внутри пикселя
    this.x = ray.freeX + n.x * 1.5;
    this.y = ray.freeY + n.y * 1.5;

    if (Math.hypot(this.vx, this.vy) < 42) {
      this.vx = 0; this.vy = 0;
      this.resting = true;
    }
  },

  /**
   * Шаг овцы по земле. Ноги — точка (x, y) в первом свободном пикселе над
   * поверхностью. Вперёд на шаг (walkSpeed px/с): ступенька до CLIMB px —
   * шагает, выше — прыгает, под ногами пусто — падает (и бежит дальше там,
   * где упала). Две неудачные попытки перепрыгнуть одну стену — разворот.
   * Задела бойца (своего — только после первых секунд) или монстра — взрыв.
   * dir здесь — ±1, сторона бега.
   */
  _walkStep(dt, p) {
    const t = this.terrain, s = this.scene;
    const CLIMB = 7;
    const speed = p.walkSpeed ?? 70;
    for (const w of s.worms) {
      if (!w.alive || (w === this.owner && this.age < 2)) continue;
      if (Math.abs(w.x - this.x) < CFG.WORM_W / 2 + 4 && Math.abs(w.centerY - (this.y - 6)) < CFG.WORM_H / 2 + 6) {
        this.detonate(this.x, this.y - 4);
        return;
      }
    }
    for (const m of s.monsters ?? []) {
      if (m.alive && gapTo(m, this.x, this.y - 6) < 6) { this.detonate(this.x, this.y - 4); return; }
    }
    if (this.air) {
      this.vy += CFG.GRAVITY * dt;
      const nx = this.x + this.vx * dt, ny = this.y + this.vy * dt;
      if (nx < -80 || nx > t.width + 80 || ny > t.height + 120) {
        if (ny > CFG.WATER_Y && nx > 0 && nx < t.width) s.fx.splash(nx, CFG.WATER_Y);
        this.destroy();
        return;
      }
      const ray = t.raycast(this.x, this.y, nx, ny);
      if (!ray.hit) { this.x = nx; this.y = ny; return; }
      const n = t.normalAt(ray.x, ray.y, 5);
      this.x = ray.freeX; this.y = ray.freeY;
      if (n.y < -0.45 && this.vy >= 0) {
        this.air = false; this.vx = 0; this.vy = 0;
        // Прыгнула и упала туда же — стена не берётся
        if (this.hopX != null && Math.abs(this.x - this.hopX) < 6) {
          this.fails = (this.fails ?? 0) + 1;
          if (this.fails >= 2) { this.dir = -this.dir; this.fails = 0; }
        } else this.fails = 0;
      } else {
        this.vx = -this.vx * 0.2;
        this.vy = Math.max(0, this.vy);
        this.x += n.x * 1.5; this.y += n.y * 1.5;
      }
      return;
    }
    const nx = this.x + this.dir * speed * dt;
    if (nx < 2 || nx > t.width - 2) { this.dir = -this.dir; return; }
    if (t.solidAt(nx, this.y - CLIMB) || t.solidAt(nx, this.y - CLIMB - 6)) {
      // Стена выше ступеньки — прыжок вперёд-вверх
      this.air = true;
      this.hopX = this.x;
      this.vx = this.dir * speed * 1.3;
      this.vy = -400;
      this.y -= 1;
      s.fx?.sound('jump');
      return;
    }
    for (let y = Math.floor(this.y - CLIMB); y <= this.y + CLIMB; y++) {
      if (t.solidAt(nx, y + 1)) { this.x = nx; this.y = y; return; }
    }
    // Обрыв: падаем, сохраняя ход вперёд
    this.air = true;
    this.hopX = null;
    this.x = nx;
    this.vx = this.dir * speed;
    this.vy = 0;
  },

  /**
   * Самонаводка: доворот курса к ближайшему врагу стрелка — бойцу или
   * монстру «Истории» и «Осады» (до 700 px) — не быстрее homing рад/с;
   * скорость не меньше homeSpeed (380 px/с).
   */
  _steer(dt, p) {
    let foe = this._nearestFoe(700);
    const reach = foe ? Math.hypot(foe.x - this.x, foe.centerY - this.y) : 700;
    foe = storyHomingTarget(this.scene, this.owner, this.x, this.y, reach) ?? foe;
    if (!foe) return;
    const want = Math.atan2(foe.centerY - this.y, foe.x - this.x);
    const cur = Math.atan2(this.vy, this.vx);
    let d = want - cur;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const turn = Math.max(-p.homing * dt, Math.min(p.homing * dt, d));
    const speed = Math.max(p.homeSpeed ?? 380, Math.hypot(this.vx, this.vy));
    this.vx = Math.cos(cur + turn) * speed;
    this.vy = Math.sin(cur + turn) * speed;
  },

  /** Ближайший живой боец не из команды стрелка в пределах range px. */
  _nearestFoe(range) {
    let best = null, bd = range;
    for (const w of this.scene.worms) {
      if (!w.alive || (this.owner && sameSide(this.scene, w.team, this.owner.team))) continue;
      const d = Math.hypot(w.x - this.x, w.centerY - this.y);
      if (d < bd) { bd = d; best = w; }
    }
    return best;
  },

  /**
   * Бумеранг: летит по прицелу, тормозит (boomerang px/с² против начального
   * направления boomDir) и возвращается к хозяину. Бьёт каждого, кого
   * заденет в hitRadius px, — по разу туда и по разу обратно
   * (scene.boomerangHit); на обратном пути — в backMul раз сильнее.
   * Стена его ловит (пропал); вернулся к бросившему — пойман, и патрон
   * возвращается (scene.boomerangCaught); дольше 4.5 с не живёт.
   */
  _boomerangStep(dt, p) {
    if (!this.boomDir) {
      const s = Math.hypot(this.vx, this.vy) || 1;
      this.boomDir = { x: this.vx / s, y: this.vy / s };
      this.hitOut = new Set();
      this.hitBack = new Set();
    }
    this.vx -= this.boomDir.x * p.boomerang * dt;
    this.vy -= this.boomDir.y * p.boomerang * dt;
    this.vy += CFG.GRAVITY * p.gravityScale * dt;
    this.vx += this.scene.wind * p.windScale * dt;
    const nx = this.x + this.vx * dt, ny = this.y + this.vy * dt;
    const back = this.vx * this.boomDir.x + this.vy * this.boomDir.y < 0;
    const hit = back ? this.hitBack : this.hitOut;
    for (const w of bodies(this.scene)) {
      // Своего бросившего не бьёт ни туда, ни обратно
      if (!w.alive || hit.has(w) || w === this.owner) continue;
      if (gapTo(w, nx, ny) > (p.hitRadius ?? 22)) continue;
      hit.add(w);
      const dmg = back ? Math.round(p.hitDamage * (p.backMul ?? 1)) : p.hitDamage;
      this.scene.boomerangHit?.(w, dmg, this.vx, this.vy, this.owner, back);
    }
    // Вернулся к бросившему — пойман: патрон назад (combat.boomerangCaught)
    if (back && this.owner?.alive && this.age > 0.4 && Math.hypot(this.owner.x - nx, this.owner.centerY - ny) < 24) {
      this.caughtBack = true;
      this.scene.boomerangCaught?.(this);
      this.destroy();
      return;
    }
    if (this.insideGround) {
      this.x = nx; this.y = ny;
      if (!this.terrain.solidAt(nx, ny)) this.insideGround = false;
      return;
    }
    const ray = this.terrain.raycast(this.x, this.y, nx, ny);
    if (ray.hit || ny > this.terrain.height + 60 || nx < -120 || nx > this.terrain.width + 120 || this.age > 4.5) {
      this.scene.fx?.dust(this.x, this.y, 5);
      this.scene.fx?.sound('thunk');
      this.destroy();
      return;
    }
    this.x = nx; this.y = ny;
    this._pushTrail();
  },

  /**
   * Бурение крота: по курсу не быстрее DIG_SPEED, за собой — ход радиусом
   * digRadius (_carve). Рвётся там, где ближе всего к врагу (чует его за
   * DIG_SENSE px), по тапу, когда кончилось время или дошёл до низа мира.
   * Вышел из земли на воздух — летит дальше (dug): стену проходит насквозь.
   */
  _digStep(dt) {
    const p = this.weapon.projectile, t = this.terrain;
    this.digLeft -= dt;

    const speed = Math.hypot(this.vx, this.vy) || 1;
    const ux = this.vx / speed, uy = this.vy / speed;
    const step = Math.min(Math.min(speed, DIG_SPEED) * dt, 6);
    this.x += ux * step;
    this.y += uy * step;

    this._carve(Math.round(this.x), Math.round(this.y), p.digRadius);

    const near = this._digFoe();
    if (near > this.digNear || near < 12 || this.digLeft <= 0 || this.y > t.height - 4) {
      this.detonate(this.x, this.y);
      return;
    }
    this.digNear = near;
    const a = p.digRadius + 3, b = p.digRadius + 8;
    if (this.y < CFG.WATER_Y && !t.solidAt(this.x + ux * a, this.y + uy * a) && !t.solidAt(this.x + ux * b, this.y + uy * b)) {
      // Между ходом (digRadius) и пробой (a) осталась корка в пару px: прорыть её
      // и встать в проверенную пустую точку (как digEnd в ai/ballistics.js), иначе
      // следующий же подшаг рвётся о неё у самой стены
      this._carve(Math.round(this.x + (ux * a) / 2), Math.round(this.y + (uy * a) / 2), p.digRadius);
      this.x += ux * b;
      this.y += uy * b;
      this.digging = false;
      this.dug = true;
      this.scene.fx?.dust(this.x, this.y, 8);
    }
  },

  /** Далеко ли ближайший враг крота, px; дальше DIG_SENSE — Infinity. */
  _digFoe() {
    let best = Infinity;
    const team = this.owner?.team;
    for (const w of bodies(this.scene)) {
      if (!w.alive || w.down || (team != null && sameSide(this.scene, w.team, team))) continue;
      const d = gapTo(w, this.x, this.y);
      if (d <= DIG_SENSE && d < best) best = d;
    }
    return best;
  },

  /**
   * Вырезать круг мимо scene.explode: пролом гири и бура, ход крота. Центр
   * целый, как у воронки взрыва: у соперника и в дуэли земля собирается
   * заново из журнала, и дробный центр разъехался бы с ним на пиксель.
   * В журнал хода (explosionLog — едет в снимке) и в полную историю пишет
   * только ходивший; показ чужого хода режет землю под точкой отката
   * (Terrain.checkpoint) — итог всё равно приходит снимком. Раньше пролом и ход крота в снимок не
   * попадали: дуэль, собранная из истории, теряла дыры, и свёртка хода
   * расходилась.
   */
  _carve(x, y, r) {
    this.terrain.destroyCircle(x, y, r);
    if (this.scene.replaying) return;
    this.scene.explosionLog?.push({ x, y, r });
    this.scene.explosionHistory?.push({ x, y, r });
  },

  /** Есть ли земля вплотную — по восьми направлениям на расстоянии r. */
  _touchesGround(r) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      if (this.terrain.solidAt(this.x + Math.cos(a) * r, this.y + Math.sin(a) * r)) return true;
    }
    return false;
  },

  /**
   * Кто в точке: живой боец (свой стрелок — только после ownerGrace) по
   * Worm.containsPoint, иначе монстр кампании.
   */
  _wormAt(x, y) {
    for (const w of this.scene.worms) {
      // down — выбыл в показе чужого хода (Worm._downInShow): у ходившего его уже нет
      if (!w.alive || w.down) continue;
      if (w === this.owner && this.ownerGrace > 0) continue;
      // Истукан уже ударил этого бойца — сквозь него падает дальше
      if (this.skipWorms?.has(w)) continue;
      if (w.containsPoint(x, y)) return w;
    }
    // Монстры кампании ловят снаряд так же, как бойцы
    for (const m of this.scene.monsters ?? []) {
      if (m.alive && m.containsPoint(x, y)) return m;
    }
    return null;
  },

  /**
   * Первый боец на отрезке, если он там есть, и точка касания.
   *
   * Шаг в четыре пикселя: боец уже вдвое шире, так что проскочить сквозь
   * него нельзя, а считать чаще незачем — это самый горячий цикл полёта.
   * Возвращаем именно точку входа, а не конец подшага: воронка должна лечь
   * там, где снаряд встретил цель.
   */
  _wormOnSegment(x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y1 - y0;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 4));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = x0 + dx * t, y = y0 + dy * t;
      const w = this._wormAt(x, y);
      if (w) return { x, y, w };
    }
    return null;
  },
};
