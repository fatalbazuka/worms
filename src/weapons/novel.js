import { rangeBlast, rangeBalance } from '../core/rangeBalance.js';
/**
 * Оружие COMPAT 8 — своя механика у каждого (описания — defs/compat8.js):
 *
 *   BeaconWeapon  — Маяк: метка на земле или на враге, через ход по ней бьёт
 *                   снаряд с неба (метка видна всем); game/novel.js _tickMarks;
 *   IceWeapon     — Ледышка: задетый замерзает и пропускает свой ход (worm.iced,
 *                   game/novel.js _iceStep);
 *   EarthWeapon   — Ком земли: не воронка, а насыпь; тап в полёте — насыпь в
 *                   воздухе (мост, стена, крышка шахты; scene.buildEarth);
 *                   врага бьёт и отбрасывает;
 *   VampireWeapon — Вампир: взрыв лечит стрелка на долю урона по чужим,
 *                   прямое попадание — на весь урон;
 *   VoodooWeapon  — Кукла вуду: луч; у стрелка и задетого здоровье поровну,
 *                   а кто слабее стрелка — получает укол;
 *   ChainWeapon   — Цепная молния: луч до бойца, дальше прыгает на ближайшего
 *                   (и своего!), каждый прыжок слабее; из земли — короткая дуга;
 *   SnowballWeapon — Снежный ком: летит, катится и растёт — растёт и взрыв;
 *   GhostWeapon   — Призрак: летит сквозь землю; рвётся о бойца, по тапу
 *                   или по фитилю.
 *
 * Правила показа чужого хода — как в base.js: при scene.replaying урон и
 * перемещения идут, но итог приносит снимок; метки, лёд и насыпь — тоже
 * (снимок пересоберёт). Случайности нет ни у одного: всё от вектора выстрела
 * и положения бойцов, координаты насыпи и меток — целые.
 *
 * Бот (ai/levels.js, ai/special.js) берёт всё, кроме кома земли: вампира,
 * снежный ком, ледышку и маяк — обычным полётом (лёд и отложенный удар — в
 * оценке), призрака — полётом сквозь землю (ballistics.ghostFlight), цепную
 * молнию — по ChainWeapon.links, куклу вуду — по VoodooWeapon.outcome. Поменял
 * механику здесь — проверь оценку бота.
 */
import { CFG } from '../config.js';
import { bodies, gapTo } from '../core/bodies.js';
import { Projectile } from '../entities/Projectile.js';
import { Weapon } from './base.js';
import { InstantWeapon } from './instant.js';

const VOODOO_MONSTER = 50;   // сколько кукла самое большее вытянет из монстра
const BEACON_STICK = 40;     // за сколько px маяк цепляется к врагу

/** Тот, по кому можно бить: жив и не выбыл в показе. */
const live = (w) => w && w.alive && !w.down;

/**
 * Маяк: бросается как граната без фитиля; где лёг — метка (scene.addMark).
 * Попал во врага или лёг вплотную (BEACON_STICK) — метка цепляется к нему и
 * ходит с ним: убежать нельзя, зато можно прижаться к чужим.
 * В конце хода метка стареет (game/novel.js); после delay концов хода — то
 * есть в конце хода соперника — сверху падает снаряд shellWeapon и рвётся
 * в метке. Над точкой этажи пролетает (armY, как ракета авиаудара на
 * башне). Соперник видит метку весь свой ход и может уйти — или заманить
 * под неё. Утонул маяк — метки нет. Меченый погиб — удар придёт туда, где он
 * стоял. Стрелок погиб — удар всё равно будет.
 */
export class BeaconWeapon extends Weapon {
  constructor(cfg) {
    super(cfg);
    this.delay = cfg.delay ?? 2;
    this.drop = cfg.drop ?? 560;
    this.shellWeapon = cfg.shellWeapon;
    // Взрыв — тот же объект, что у снаряда удара: по нему combat._noteHit
    // узнаёт маяк, хотя рвётся в чужой ход (Weapon копирует cfg.explosion)
    if (this.shellWeapon) this.explosion = this.shellWeapon.explosion;
  }

  fire(scene, x, y, vx, vy, owner) {
    // Ход маяка не «промах»: удар будет потом — без дразнилки (combat._turnShot)
    if (!scene.replaying) scene._turnShot = null;
    return super.fire(scene, x, y, vx, vy, owner);
  }

  onDetonate(scene, projectile, x, y) {
    if (y > CFG.WATER_Y - 2) {
      scene.fx?.splash(x, CFG.WATER_Y);
      return null;
    }
    const w = this.stickTo(scene, x, y, projectile.owner, projectile.hitWorm);
    // Попал в своего — метка у него под ногами: уйти он ещё успеет
    const at = w ?? (live(projectile.hitWorm) ? projectile.hitWorm : { x, y });
    scene.addMark(at.x, at.y, projectile.owner, this.id, this.delay, w);
    scene.fx?.flare(Math.round(at.x), Math.round(at.y) - 8, 'beacon', 1);
    if (w) scene.fx?.callout?.(w.x, w.centerY - 44, 'Метка!', '#ff8a6a', 30);
    return null;
  }

  /** К кому прицепится маяк, упавший в (x, y): задетый враг, иначе ближайший не дальше BEACON_STICK. */
  stickTo(scene, x, y, owner, hit = null) {
    const foe = (w) => live(w) && !w.isMonster && w.team !== owner?.team && !(owner && scene.allied?.(w.team, owner.team));
    if (foe(hit)) return hit;
    let best = null, bd = BEACON_STICK;
    for (const w of scene.worms) {
      if (!foe(w)) continue;
      const d = Math.hypot(w.x - x, w.centerY - y);
      if (d <= bd) { best = w; bd = d; }
    }
    return best;
  }

  /** Удар по метке m: снаряд с высоты drop, взводится в 70 px над меткой. */
  strike(scene, m) {
    const p = new Projectile(scene, m.x, m.y - this.drop, 0, 520, this.shellWeapon, m.owner);
    p.armY = m.y - 70;
    p.insideGround = false;
    p.ownerGrace = 0;
    scene.fx?.banner?.('Удар по метке!', '#ff8a6a', 900);
    scene.fx?.sound('whistle');
    return [p];
  }
}

/**
 * Ледышка: колючий осколок, взрыв маленький. Кто в радиусе freeze (центр
 * бойца) — тот замёрз (worm.iced) и пропустит свой следующий ход: его ход
 * начнётся и сразу кончится (game/novel.js _iceStep). Задеть можно и своих.
 * Под водой — не морозит.
 */
export class IceWeapon extends Weapon {
  constructor(cfg) {
    super(cfg);
    this.freeze = cfg.freeze ?? 40;
  }

  onDetonate(scene, projectile, x, y) {
    scene.explode(x, y, rangeBlast(scene, this.explosion, this), projectile.owner);
    if (y > CFG.WATER_Y) return null;
    for (const w of scene.worms) {
      if (!live(w) || w.y >= CFG.DROWN_Y) continue;
      if (Math.hypot(w.x - x, w.centerY - y) > (rangeBalance(scene) ? 52 : this.freeze)) continue;
      w.iced = true;
      scene.fx?.flare(w.x, w.centerY, 'ice', 1);
    }
    return null;
  }
}

/**
 * Ком земли: вместо воронки — насыпь радиуса build (scene.buildEarth): об
 * землю — холмик, в бойца — подбрасывает его на насыпь, тап в полёте
 * (projectile.tapBoom) — круг земли висит в воздухе: мост, ступенька,
 * стена от выстрела, крышка над шахтой башни. Врага, в которого попал, ком
 * ещё и бьёт (hit) и сбивает с насыпи по ходу полёта. Взрыва нет.
 */
export class EarthWeapon extends Weapon {
  constructor(cfg) {
    super(cfg);
    this.build = cfg.build ?? 30;
    this.hit = cfg.hit ?? 0;
  }

  onDetonate(scene, projectile, x, y) {
    const t = scene.terrain;
    const cx = Math.max(0, Math.min(t.width - 1, x));
    const cy = Math.max(this.build, Math.min(t.height - 1, y));
    scene.buildEarth(cx, cy, this.build);
    scene.fx?.flare(Math.round(cx), Math.round(cy) - this.build, 'earth', 1);
    // Сначала насыпь (она гасит скорость тем, кого подняла), потом удар
    const w = projectile.hitWorm, owner = projectile.owner;
    if (this.hit > 0 && live(w) && w.team !== owner?.team) {
      scene.fx?.callout?.(w.x, w.centerY - 40, 'Шмяк!', '#e0b98a', 30);
      w.applyImpulse((Math.sign(projectile.vx) || 1) * 220, -160);
      w.damage(this.hit, 'ком');
    }
    return null;
  }
}

/**
 * Вампир: обычный взрыв, но стрелок пьёт: лечится на drain (доля) от
 * здоровья, снятого этим взрывом у чужих команд и монстров (свои не в счёт);
 * прямое попадание — на всё снятое («Досуха!»). Погибший стрелок не пьёт.
 * Лечение не выше CFG.MAX_HEALTH (Worm.heal).
 */
export class VampireWeapon extends Weapon {
  constructor(cfg) {
    super(cfg);
    this.drain = cfg.drain ?? 0.5;
  }

  onDetonate(scene, projectile, x, y) {
    const owner = projectile.owner;
    const foes = bodies(scene).filter((w) => live(w) && owner && w.team !== owner.team)
      .map((w) => ({ w, hp: w.health, x: w.x, y: w.centerY }));
    scene.explode(x, y, rangeBlast(scene, this.explosion, this), owner);
    let lost = 0;
    for (const f of foes) {
      const d = Math.max(0, f.hp - (f.w.alive ? f.w.health : 0));
      if (!d) continue;
      lost += d;
      // Кровяная нить от каждого, из кого пьём
      if (live(owner)) scene.drawBeam(f.x, f.y, owner.x, owner.centerY, this.color, 520);
    }
    const gain = Math.round(lost * (projectile.direct ? 1 : this.drain));
    if (gain > 0 && live(owner)) {
      if (projectile.direct) scene.fx?.callout?.(owner.x, owner.centerY - 48, 'Досуха!', '#ff6a8a', 30);
      owner.heal(gain);
      scene.fx?.flare(owner.x, owner.centerY, 'leech', 1);
      scene.fx?.pickup?.(owner.x, owner.centerY - 24, `+${gain}`, '#ff6a8a');
    }
    return null;
  }
}

/** Луч до первого бойца (своего тоже) или земли — общий для вуду и молнии. */
function beamTrace(weapon, scene, x, y, dx, dy, owner) {
  const h = weapon.beam(scene, x, y, dx, dy, owner);
  return { segs: [[x, y, h.x, h.y]], hit: h.worm, end: { x: h.x, y: h.y }, wall: !h.worm, bounces: 0 };
}

/**
 * Кукла вуду: луч на range px до первого бойца. Задел — у стрелка и у него
 * здоровье становится поровну (сумма пополам, лишняя единица — стрелку).
 * Раненому — спасение за счёт здорового врага. Кто здоровьем не богаче
 * стрелка — того кукла просто колет (pin): впустую не бывает. Своего тоже
 * можно: поделиться здоровьем. Земля цела, толчка нет, «Окопаться» не спасает.
 */
export class VoodooWeapon extends InstantWeapon {
  constructor(cfg) {
    super(cfg);
    this.pin = cfg.pin ?? 25;
  }

  /**
   * Чем кончится попадание куклой стрелка с health = mine во врага или
   * монстра w: {pin} — укол на столько, {take, mine} — снимет столько, а у
   * стрелка станет mine. Общий расчёт для выстрела и бота.
   */
  outcome(w, mine) {
    const sum = mine + w.health;
    const take = w.isMonster ? Math.min(VOODOO_MONSTER, Math.floor((w.health - mine) / 2)) : w.health - (sum - Math.ceil(sum / 2));
    if (take < this.pin) return { pin: this.pin };
    return { take, mine: w.isMonster ? mine + take : Math.ceil(sum / 2) };
  }

  trace(scene, x, y, dx, dy, owner) { return beamTrace(this, scene, x, y, dx, dy, owner); }

  fire(scene, x, y, vx, vy, owner) {
    const len = Math.hypot(vx, vy) || 1;
    const h = this.beam(scene, x, y, vx / len, vy / len, owner);
    scene.drawBeam(x, y, h.x, h.y, this.color, 520);
    const w = h.worm;
    if (!live(w) || !live(owner)) { scene.fx.dust(h.x, h.y, 4); scene.fx.sound('thunk'); return []; }
    scene.fx.flare(owner.x, owner.centerY, 'voodoo', 1);
    scene.fx.flare(w.isMonster ? h.x : w.x, w.isMonster ? h.y : w.centerY, 'voodoo', 1);
    if (!w.isMonster) scene.tagHit?.(w, owner);
    if (!w.isMonster && (w.team === owner.team || scene.allied?.(w.team, owner.team))) {
      // Со своим — делим здоровье поровну, без уколов
      const sum = owner.health + w.health, mine = Math.ceil(sum / 2);
      VoodooWeapon.setHealth(scene, owner, mine);
      VoodooWeapon.setHealth(scene, w, sum - mine);
      return [];
    }
    const out = this.outcome(w, owner.health);
    if (out.pin) {
      scene.fx.callout?.(w.x, w.centerY - 44, 'Укол!', '#d08aff', 30);
      w.damage(out.pin, 'вуду');
    } else {
      VoodooWeapon.setHealth(scene, owner, out.mine);
      w.damage(out.take, 'вуду');
    }
    if (w.isMonster && scene._turnShot) scene._turnShot.hits++;
    return [];
  }

  /** Здоровье бойца → hp: убыль — уроном (цифра, вспышка), прибавка — лечением. */
  static setHealth(scene, w, hp) {
    const d = hp - w.health;
    if (d < 0) w.damage(-d, 'вуду');
    else if (d > 0) {
      w.heal(d);
      scene.fx?.pickup?.(w.x, w.centerY - 24, `+${d}`, '#d08aff');
    }
  }
}

/**
 * Цепная молния: луч на range px до первого бойца. Ударила в землю — от неё
 * отскакивает одна короткая дуга (arc px, arcDamage) в ближайшего, и дальше
 * не прыгает: рядом с целью тоже больно, но втрое слабее цепи.
 * Задетый получает damage, и молния прыгает на ближайшего живого бойца в
 * jump px от него (любой команды, кроме стрелка; кого уже била — нет), с
 * уроном × decay — до jumps прыжков. Толпа врагов — подарок, свой рядом с
 * врагом — беда. Земля цела, толчок маленький (от прошлого звена).
 */
export class ChainWeapon extends InstantWeapon {
  constructor(cfg) {
    super(cfg);
    this.jumps = cfg.jumps ?? 3;
    this.jump = cfg.jump ?? 170;
    this.decay = cfg.decay ?? 0.7;
    this.arc = cfg.arc ?? 0;
    this.arcDamage = cfg.arcDamage ?? 0;
  }

  trace(scene, x, y, dx, dy, owner) {
    const path = beamTrace(this, scene, x, y, dx, dy, owner);
    const [link] = path.hit ? [] : this.links(scene, { ...path.end, worm: null }, owner);
    if (!link) return path;
    const w = link.worm;
    path.segs.push([path.end.x, path.end.y, w.x, w.centerY]);
    return { ...path, hit: w, end: { x: w.x, y: w.centerY }, wall: false };
  }

  /** Кого и насколько заденет луч, кончившийся в h (InstantWeapon.beam): [{worm, dmg}]. */
  links(scene, h, owner) {
    if (h.worm) return live(h.worm) ? this.chain(scene, h.worm, owner) : [];
    if (!(this.arc > 0) || !scene.terrain.solidAt(h.x, h.y)) return [];
    let best = null, bd = this.arc;
    for (const w of bodies(scene)) {
      if (!live(w) || w === owner) continue;
      const d = gapTo(w, h.x, h.y);
      if (d <= bd) { best = w; bd = d; }
    }
    return best ? [{ worm: best, dmg: this.arcDamage }] : [];
  }

  /** Звенья цепи от первого задетого: [{worm, dmg}] — его же читают тесты. */
  chain(scene, first, owner) {
    const out = [];
    let cur = first, dmg = this.explosion.damage;
    while (cur && out.length <= this.jumps) {
      out.push({ worm: cur, dmg: Math.max(1, Math.round(dmg)) });
      dmg *= this.decay;
      let best = null, bd = Infinity;
      for (const w of bodies(scene)) {
        if (!live(w) || w === owner || out.some((e) => e.worm === w)) continue;
        const d = Math.hypot(w.x - cur.x, w.centerY - cur.centerY);
        if (d <= this.jump && d < bd) { best = w; bd = d; }
      }
      cur = best;
    }
    return out;
  }

  fire(scene, x, y, vx, vy, owner) {
    const len = Math.hypot(vx, vy) || 1;
    const h = this.beam(scene, x, y, vx / len, vy / len, owner);
    scene.drawBeam(x, y, h.x, h.y, this.color, 420);
    // Цепь — сначала целиком, потом урон: гибель звена не должна менять путь
    const links = this.links(scene, h, owner);
    if (!live(h.worm)) { scene.fx.dust(h.x, h.y, 4); scene.fx.flare(h.x, h.y, 'zap', 0.5); }
    if (!links.length) return [];
    let px = h.worm ? x : h.x, py = h.worm ? y : h.y;
    for (const { worm: w, dmg } of links) {
      scene.drawBeam(px, py, w.x, w.centerY, this.color, 420);
      const side = Math.sign(w.x - px) || 1;
      px = w.x; py = w.centerY;
      scene.fx.flare(w.x, w.centerY, 'zap', 1);
      w.applyImpulse(side * this.explosion.knockback, -this.explosion.knockback * 0.6);
      w.damage(dmg, 'молния');
      if (scene._turnShot && owner && w.team !== owner.team) scene._turnShot.hits++;
    }
    scene.rig?.shake(140, 0.003);
    return [];
  }
}

/**
 * Снежный ком: летит, а упав — катится, как овца (projectile.walker,
 * rollFuse секунд с касания пола), и всё время растёт: взрыв — от min (сразу
 * у ствола) до explosion (через grow секунд) по линейке. Рвётся о бойца, по
 * тапу или когда докатился. В упор — щелчок, с горки издалека — лавина.
 * Рост виден: снаряд раздувается и крутится (SnowballProjectile).
 */
export class SnowballWeapon extends Weapon {
  constructor(cfg) {
    super(cfg);
    this.grow = cfg.grow ?? 2.4;
    this.min = Object.assign({ radius: 12, damageRadius: 34, damage: 10, knockback: 140 }, cfg.min);
  }

  /** Доля роста 0…1 по возрасту снаряда, с. */
  growth(age) { return Math.max(0, Math.min(1, age / this.grow)); }

  /** Взрыв кома возраста age: от min до explosion. Радиусы — целые. */
  blastAt(age) {
    const k = this.growth(age), a = this.min, b = this.explosion;
    const mix = (u, v) => u + (v - u) * k;
    return {
      ...b,
      radius: Math.round(mix(a.radius, b.radius)),
      damageRadius: Math.round(mix(a.damageRadius, b.damageRadius)),
      damage: Math.round(mix(a.damage, b.damage)),
      knockback: Math.round(mix(a.knockback, b.knockback)),
    };
  }

  fire(scene, x, y, vx, vy, owner) {
    return [new SnowballProjectile(scene, x, y, vx, vy, this, owner)];
  }

  onDetonate(scene, projectile, x, y) {
    const blast = this.blastAt(projectile.age);
    if (rangeBalance(scene)) {
      const k = this.growth(projectile.age);
      blast.damage += Math.round(k * 6);
      blast.damageRadius += Math.round(k * 8);
    }
    scene.explode(x, y, blast, projectile.owner);
    // Только вид: снег разлетается, чем больше ком — тем шире
    scene.fx?.flare?.(Math.round(x), Math.round(y), 'snow', this.growth(projectile.age));
    return null;
  }
}

/** Снаряд кома: тот же полёт и бег, картинка растёт с возрастом и катится (только вид). */
class SnowballProjectile extends Projectile {
  update(dt) {
    super.update(dt);
    if (!this.alive || !this.view || !this.baseScale) return;
    const k = 0.6 + 1.2 * this.weapon.growth(this.age);
    this.view.setScale(this.baseScale * k);
    if (!this.walking) return;
    this.spin = (this.spin ?? 0) + (this.dir ?? 1) * dt * 9;
    this.view.setRotation(this.spin);
    this.view.y = this.y - 10 * k;
    // Снежная пыль из-под кома
    if (!this.air && Math.floor(this.age / 0.12) !== this._puff) {
      this._puff = Math.floor(this.age / 0.12);
      this.scene.fx?.dust(this.x, this.y, 2);
    }
  }
}

/**
 * Призрак: летит сквозь землю (GhostProjectile — коллизии с землёй нет),
 * без ветра и с половинной тяжестью. Рвётся о бойца, по тапу в полёте
 * (projectile.tapBoom — тот же сетевой тап, что у гранаты) или по фитилю.
 * Бьёт того, кто спрятался за горой или под этажом: тапни, когда призрак
 * над ним. Ушёл за край мира — пропал.
 */
export class GhostWeapon extends Weapon {
  fire(scene, x, y, vx, vy, owner) {
    const p = new GhostProjectile(scene, x, y, vx, vy, this, owner);
    p.view?.setAlpha(0.7);
    return [p];
  }
}

/** Снаряд призрака: в каждом подшаге «внутри земли» — касания земли не бывает. */
class GhostProjectile extends Projectile {
  _substep(dt) {
    this.insideGround = true;
    super._substep(dt);
  }
}
