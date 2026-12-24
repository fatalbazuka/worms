import { CFG, DEPTH } from '../config.js';
import { has } from '../core/assets.js';
import { Projectile } from './Projectile.js';
import { Weapon } from '../weapons/Weapon.js';
import { BRAINS } from './storyBosses.js';
import { createFoundryView, foundryDown } from './foundryBossView.js';
import { RAID_KINDS } from './raidBosses.js';
import { RAID_ART, RAID_PX } from '../core/raidArt.js';

/**
 * Монстры кампании «Подъём»: слизень, кактус-мина и босс-великан.
 *
 * Монстр — не боец и не команда. Он ни за кого не играет, в очереди ходов
 * не стоит и победу не решает (кроме босса: его убить — и есть победа).
 * Ходят монстры между ходами бойцов: когда ход отыгран и всё затихло,
 * сцена зовёт act() у каждого (TurnManager, «ход монстров»), ждёт, пока
 * они закончат, и только потом передаёт очередь.
 *
 *   слизень — ползёт к ближайшему бойцу по полу (на стену не лезет) и,
 *             доползя, лопается: небольшой взрыв. Хватает одного попадания;
 *   кактус  — стоит. Кто в него врежется — колется и отлетает. Подорвали —
 *             взрывается сам, задевая соседей;
 *   босс    — большой злой смайлик на вершине: каждый ход швыряет камень в
 *             ближайшего бойца, каждый третий — зовёт двух слизней.
 *
 * Всё решается положением и детерминированной физикой, без случайности:
 * сеть монстрам не нужна (кампания одиночная), но повтор боя одинаков.
 * Урон от взрывов монстрам считает сцена (explode → hurtMonsters).
 */

/**
 * Боссы глав: у каждого свой снаряд, своя свита и свои картинки (стоит,
 * бросает, повержен). Пока у нового босса нет картинки — рисуется тролль
 * в его цвете (fallback + tint).
 *   boss  — тролль-Великан (Подножие): камень, зовёт слизней;
 *   yeti  — йети (Ледник): снежок замораживает — боец пропускает ход;
 *   golem — лавовый голем (Жерло): огненный шар, взрыв шире;
 *   slimeking — Король слизней (Космос): плюётся слизью, зовёт слизней чаще.
 *
 * Боссы «Истории» (brain — решения в entities/storyBosses.js): crab —
 * Капитан Краб с панцирем, shaman — Шаман с тотемами (totem), robot —
 * Железный Смайл с фазами и дронами (drone ползёт и взрывается, как
 * слизень). У боссов «Подъёма» brain нет — их ход прежний.
 */
const KINDS = {
  foundry_heat: { boss: true, hp: 165, w: 100, h: 110, image: 'mon_foundry_heat', size: 133,
    name: 'Печь', brain: 'foundry_heat', fallback: 'mon_boss', tint: 0xca6a43 },
  foundry_bell: { boss: true, hp: 190, w: 110, h: 105, image: 'mon_foundry_bell', size: 132,
    name: 'Глухой Колокол', brain: 'foundry_bell', fallback: 'mon_boss', tint: 0xccad64 },
  foundry_magnet: { boss: true, hp: 215, w: 112, h: 120, image: 'mon_foundry_magnet', size: 143,
    name: 'Магнитный Дирижёр', brain: 'foundry_magnet', fallback: 'mon_boss', tint: 0x9b70d8 },
  foundry_frost: { boss: true, hp: 240, w: 95, h: 128, image: 'mon_foundry_frost', size: 151,
    name: 'Ледяная Королева', brain: 'foundry_frost', fallback: 'mon_boss', tint: 0x86c8df },
  foundry_eclipse: { boss: true, hp: 270, w: 118, h: 132, image: 'mon_foundry_eclipse', size: 155,
    name: 'Король Затмения', brain: 'foundry_eclipse', fallback: 'mon_boss', tint: 0xd7ae55 },
  foundry_bug: { hp: 22, w: 35, h: 25, image: 'mon_foundry_bug', size: 38, name: 'Жук-мина', crawl: true,
    fallback: 'mon_drone', color: 0x8c5bb2, burst: { radius: 20, damageRadius: 50, damage: 17, knockback: 190 } },
  slime: { hp: 30, w: 32, h: 26, image: 'mon_slime', size: 44, name: 'Слизень', crawl: true },
  cactus: { hp: 40, w: 30, h: 52, image: 'mon_cactus', size: 64, name: 'Кактус' },
  boss: {
    boss: true, hp: 400, w: 100, h: 140, image: 'mon_boss', size: 156, name: 'Великан',
    throw: 'mon_boss_throw', down: 'mon_boss_down', shot: 'rock', every: 3, escort: 'slime',
  },
  yeti: {
    boss: true, hp: 420, w: 100, h: 140, image: 'mon_yeti', size: 156, name: 'Йети',
    throw: 'mon_yeti_throw', down: 'mon_yeti_down', shot: 'snowball', every: 3, escort: 'slime',
    fallback: 'mon_boss', tint: 0x9fd0ff,
  },
  golem: {
    boss: true, hp: 520, w: 100, h: 140, image: 'mon_golem', size: 160, name: 'Лавовый голем',
    throw: 'mon_golem_throw', down: 'mon_golem_down', shot: 'fireball', every: 3, escort: 'cactus',
    fallback: 'mon_boss', tint: 0xff6a3a,
  },
  slimeking: {
    boss: true, hp: 460, w: 110, h: 100, image: 'mon_slime', size: 120, name: 'Король слизней',
    shot: 'goo', every: 2, escort: 'slime',
  },
  crab: {
    boss: true, hp: 300, w: 110, h: 110, image: 'mon_crab', size: 130, name: 'Капитан Краб', brain: 'crab',
    down: 'mon_crab_down', fallback: 'mon_boss', tint: 0xff7a5a,
  },
  shaman: {
    boss: true, hp: 300, w: 90, h: 130, image: 'mon_shaman', size: 150, name: 'Шаман', brain: 'shaman',
    down: 'mon_shaman_down', fallback: 'mon_boss', tint: 0x7ad06a,
  },
  robot: {
    boss: true, hp: 450, w: 110, h: 140, image: 'mon_robot', size: 160, name: 'Железный Смайл', brain: 'robot',
    down: 'mon_robot_down', fallback: 'mon_boss', tint: 0xb8c4d8,
  },
  // «Ночная ярмарка» (entities/fairBosses.js); позы — mon_fair_<id>_attack/_down и своя особая
  fair_mole: { boss: true, hp: 300, w: 100, h: 110, image: 'mon_fair_mole', down: 'mon_fair_mole_down', size: 135, name: 'Землеед',
    brain: 'fair_mole', fallback: 'mon_boss', tint: 0x9a7a5a },
  fair_mirror: { boss: true, hp: 260, w: 90, h: 130, image: 'mon_fair_mirror', down: 'mon_fair_mirror_down', size: 150, name: 'Отражатель',
    brain: 'fair_mirror', fallback: 'mon_boss', tint: 0xa8dcf0 },
  fair_flyer: { boss: true, hp: 220, w: 90, h: 120, image: 'mon_fair_flyer', down: 'mon_fair_flyer_down', size: 140, name: 'Беглец',
    brain: 'fair_flyer', fallback: 'mon_boss', tint: 0xffa060 },
  fair_spray: { boss: true, hp: 320, w: 110, h: 130, image: 'mon_fair_spray', down: 'mon_fair_spray_down', size: 150, name: 'Кукловод',
    brain: 'fair_spray', fallback: 'mon_boss', tint: 0xe080d0 },
  // «Кража праздника» (entities/winterBosses.js); позы — mon_winter_<id>_attack/_down
  winter_snowman: { boss: true, hp: 240, w: 84, h: 96, image: 'mon_winter_snowman', down: 'mon_winter_snowman_down', size: 112, name: 'Снежный Ком',
    brain: 'winter_snowman', fallback: 'mon_yeti', tint: 0xe8f6ff },
  winter_cracker: { boss: true, hp: 230, w: 90, h: 130, image: 'mon_winter_cracker', down: 'mon_winter_cracker_down', size: 150, name: 'Щелкунчик',
    brain: 'winter_cracker', fallback: 'mon_boss', tint: 0xff8a7a },
  winter_tree: { boss: true, hp: 280, w: 100, h: 140, image: 'mon_winter_tree', down: 'mon_winter_tree_down', size: 160, name: 'Злая Ёлка',
    brain: 'winter_tree', fallback: 'mon_boss', tint: 0x6ad06a },
  winter_frost: { boss: true, hp: 300, w: 100, h: 140, image: 'mon_winter_frost', down: 'mon_winter_frost_down', size: 156, name: 'Дед Отморозок',
    brain: 'winter_frost', fallback: 'mon_yeti', tint: 0x9fc8ff },
  winter_gift: { hp: 1, w: 30, h: 30, image: 'mon_winter_gift', size: 40, name: 'Подарок', color: 0xe0404a, brain: 'winter_gift' },
  // Чудища «Осады» (entities/siegeMobs.js); нет картинки — слизень в своём цвете
  siege_spit: { hp: 36, w: 34, h: 30, image: 'mon_spitter', fallback: 'mon_slime', size: 50, name: 'Плевун', brain: 'siege_spit', color: 0xc080ff },
  siege_heal: { hp: 40, w: 34, h: 30, image: 'mon_healer', fallback: 'mon_slime', size: 50, name: 'Лекарь', brain: 'siege_heal', color: 0xff9ac8 },
  siege_big: { hp: 70, w: 52, h: 42, image: 'mon_fatso', fallback: 'mon_slime', size: 74, name: 'Толстяк', brain: 'siege_big', crawl: true, step: 80, color: 0xffb050,
    burst: { radius: 28, damageRadius: 70, damage: 34, knockback: 320, shake: 0.006 } },
  totem: { hp: 40, w: 30, h: 70, image: 'mon_totem', size: 80, name: 'Тотем', color: 0x9a6a3a },
  drone: {
    hp: 20, w: 30, h: 24, image: 'mon_drone', size: 40, name: 'Дрон', crawl: true, step: 130, color: 0x9aa4b8,
    burst: { radius: 22, damageRadius: 58, damage: 24, knockback: 260, shake: 0.005 },
  },
  ...RAID_KINDS,    // «Пати на босса»
};

/** Это босс — его повалить и есть победа. */
export const isBoss = (kind) => Boolean(KINDS[kind]?.boss);

const SLIME_STEP = 95;          // сколько проползает за ход монстров, px
const SLIME_SPEED = 90;         // px/с
const SLIME_BURST = { radius: 20, damageRadius: 54, damage: 28, knockback: 260, shake: 0.004 };
const CACTUS_BURST = { radius: 30, damageRadius: 70, damage: 34, knockback: 320, shake: 0.007 };
const CACTUS_PRICK = 10;

/** Снаряды боссов: тяжёлые, ветер их почти не сносит. Не в арсенале игрока. */
const ROCK = new Weapon({
  id: 'rock', name: 'Камень', color: 0x8a7a66,
  projectile: { radius: 9, windScale: 0.15, gravityScale: 1 },
  explosion: { radius: 38, damageRadius: 76, damage: 34, knockback: 330, shake: 0.008 },
});
const BOSS_SHOTS = {
  rock: ROCK,
  // Снежок слабее, но кого заденет — тот замерзает и пропускает свой ход
  snowball: new Weapon({
    id: 'snowball', name: 'Снежок', color: 0xe8f6ff,
    projectile: { radius: 9, windScale: 0.15, gravityScale: 1 },
    explosion: { radius: 28, damageRadius: 70, damage: 22, knockback: 220, shake: 0.006, freeze: true },
  }),
  // Огненный шар нарисован с хвостом пламени — летит хвостом назад
  fireball: new Weapon({
    id: 'fireball', name: 'Огненный шар', color: 0xff7a2a,
    projectile: { radius: 10, windScale: 0.1, gravityScale: 1, pointed: true },
    explosion: { radius: 50, damageRadius: 92, damage: 36, knockback: 360, shake: 0.011 },
  }),
  goo: new Weapon({
    id: 'goo', name: 'Слизь', color: 0x8ee04a,
    projectile: { radius: 8, windScale: 0.3, gravityScale: 1 },
    explosion: { radius: 26, damageRadius: 64, damage: 26, knockback: 260, shake: 0.005 },
  }),
};

export class Monster {
  constructor(scene, kind, x, y, hp = null) {
    this.scene = scene;
    this.terrain = scene.terrain;
    this.kind = kind;
    const k = KINDS[kind];
    this.def = k;
    this.x = x;
    this.y = y;             // ноги
    this.vx = 0; this.vy = 0;
    this.hp = hp ?? k.hp;
    this.maxHp = this.hp;
    this.alive = true;
    this.facing = -1;
    this.busy = false;      // ещё делает свой ход
    this.walkLeft = 0;
    this.acts = 0;
    this.cool = new Map();

    // Нет своей картинки — запасная в цвете босса
    this.imageKey = has(scene, k.image) ? k.image : (k.fallback && has(scene, k.fallback) ? k.fallback : k.image);
    if (has(scene, this.imageKey)) {
      const key = this.imageKey;
      const sheet = scene.textures.get(key).frameTotal > 2;
      this.view = sheet
        ? scene.add.sprite(x, y, key, 0).setOrigin(0.5, 0.92)
        : scene.add.image(x, y, key).setOrigin(0.5, 1);
      // Размер — по высоте: тролль на картинке шире, чем выше
      const src = scene.textures.get(key).getSourceImage();
      this.view.setScale(sheet ? k.size / 100 : k.size / (src.height || k.size));
      this._fitArt(key);
      if (sheet && scene.anims.exists(`${key}_idle`)) this.view.play(`${key}_idle`);
      if (key !== k.image && k.tint) this.view.setTint(k.tint);
    } else {
      this.view = scene.add.ellipse(x, y - k.h / 2, k.w, k.h, k.color ?? (kind === 'cactus' ? 0x4caf50 : 0x8bd34a));
    }
    this.baseScale = this.view.scaleX;
    scene.rig.world(this.view.setDepth(DEPTH.WORM));

    // Полоска здоровья у тех, кого надо добивать в несколько попаданий
    if (k.hp >= 40) {
      this.barBg = scene.rig.world(scene.add.rectangle(x, y - k.h - 6, 52, 6, 0x101420, 0.85)
        .setDepth(DEPTH.WORM + 1));
      this.bar = scene.rig.world(scene.add.rectangle(x - 25, y - k.h - 6, 50, 4, 0xff6b6b)
        .setOrigin(0, 0.5).setDepth(DEPTH.WORM + 2));
    }
    // Босс «Истории»: свои решения (entities/storyBosses.js)
    this.baseImage = this.imageKey;
    this.brain = k.brain ? BRAINS[k.brain] : null;
    this.brain?.init?.(this);
    this.foundryView = k.brain?.startsWith('foundry_') ? createFoundryView(this) : null;
  }

  get top() { return this.y - this.def.h; }
  get centerY() { return this.y - this.def.h / 2; }
  get name() { return this.def.name; }
  // Чтобы оружие без взрыва било монстра теми же вызовами, что бойца (core/bodies.js)
  get isMonster() { return true; }
  get health() { return this.hp; }
  get team() { return null; }

  /** Толчок: монстра подбрасывает, босса — нет (как от взрыва). */
  applyImpulse(ix, iy) {
    if (!this.def.boss && !this.def.still && iy < 0) this.vy = -Math.min(320, -iy * 0.6);
  }

  containsPoint(px, py) {
    const hw = this.def.w / 2;
    return px >= this.x - hw && px <= this.x + hw && py >= this.top && py <= this.y;
  }

  /** Ход монстра. Возвращает, начал ли он что-то делать. */
  act() {
    if (!this.alive) return false;
    this.acts += 1;
    if (this.brain) return this.brain.act(this);
    if (this.def.crawl) {
      const t = this._nearest();
      if (!t) return false;
      this.facing = t.x >= this.x ? 1 : -1;
      this.walkLeft = this.def.step ?? SLIME_STEP;
      this.busy = true;
      return true;
    }
    if (this.def.boss) return this._bossAct();
    return false;
  }

  _nearest() {
    let best = null, bd = Infinity;
    for (const w of this.scene.worms) {
      if (!w.alive || w.ko) continue;
      const d = Math.hypot(w.x - this.x, w.centerY - this.centerY);
      if (d < bd) { bd = d; best = w; }
    }
    return best;
  }

  _bossAct() {
    const t = this._nearest();
    if (!t) return false;
    // Раз в несколько ходов — подмога: по монстру свиты с каждой стороны
    if (this.acts % this.def.every === 0) {
      for (const dx of [-70, 70]) {
        const x = Math.max(40, Math.min(this.terrain.width - 40, this.x + dx));
        this.scene.addMonster(this.def.escort, x, this.y - 30);
      }
      const who = this.def.escort === 'cactus' ? 'кактусы' : 'слизней';
      this.scene.fx.banner(`${this.def.name}: на помощь ${who}!`, '#b4f08a', 1400);
    }
    // Камень навесом: угол 55°, скорость — чтобы долететь до цели без учёта
    // земли и ветра. Мажет ровно настолько, насколько мешают этажи
    const dx = t.x - this.x - Math.sign(t.x - this.x) * (this.def.w / 2 + 14);
    const dy = t.centerY - (this.top - 14);
    const ang = (55 * Math.PI) / 180;
    const g = CFG.GRAVITY;
    const cos = Math.cos(ang), tan = Math.tan(ang);
    const dist = Math.max(20, Math.abs(dx));
    const denom = 2 * cos * cos * (dist * tan + dy);
    const v = denom > 0 ? Math.min(1100, Math.sqrt((g * dist * dist) / denom)) : 700;
    const dir = dx >= 0 ? 1 : -1;
    this.facing = dir;
    // Камень вылетает из-за плеча, снаружи самого Великана
    const p = new Projectile(this.scene, this.x + dir * (this.def.w / 2 + 14), this.top - 14,
      dir * v * cos, -v * Math.sin(ang), BOSS_SHOTS[this.def.shot] ?? ROCK, null);
    this.scene.projectiles.push(p);
    // Поза броска: снаряд над головой — и обратно
    if (this.def.throw) this._pose(has(this.scene, this.def.throw) ? this.def.throw : 'mon_boss_throw', 650);
    else this._squish();
    this.scene.fx.sound('shot');
    return true;
  }

  /** Картинка разборного босса: свой размер и точка крепления (core/raidArt.js), а не высота def.size. */
  _fitArt(key) {
    const at = RAID_ART[key];
    if (at) this.view.setOrigin(...at).setScale((this.def.scale ?? 1) / RAID_PX);
  }

  /** Сменить картинку на время (поза), размер — по той же высоте. */
  _pose(key, ms) {
    if (!has(this.scene, key) || !this.view?.setTexture) return;
    const h = this.def.size;
    const set = (k) => {
      if (!this.alive || !this.view?.active) return;
      this.view.setTexture(k);
      this.view.setScale(h / (this.scene.textures.get(k).getSourceImage().height || h));
      this._fitArt(k);
    };
    set(key);
    this.scene.time.delayedCall(ms, () => set(this.imageKey));
  }

  /**
   * Постоянная поза босса «Истории» (панцирь, ярость): key — картинка
   * (нет её — прежняя), tint — цвет поверх запасной картинки или null.
   */
  showPose(key, tint) {
    if (!this.view?.setTexture) return;
    const want = key && has(this.scene, key) ? key : this.baseImage;
    if (want !== this.imageKey && has(this.scene, want)) {
      this.imageKey = want;
      this.view.setTexture(want);
      this.view.setScale(this.def.size / (this.scene.textures.get(want).getSourceImage().height || this.def.size));
      this._fitArt(want);
      this.baseScale = this.view.scaleX;
    }
    this._applyTint(tint);
  }

  _applyTint(tint = this.brain?.tint?.(this) ?? null) {
    if (!this.view?.setTint) return;
    this.view.clearTint?.();
    if (this.foundryView && !this.scene.fastForward && this.view.texture?.key !== this.baseImage) return;
    // Поза своей картинкой — без краски; запасная — цвет босса или состояния
    if (tint != null && (this.imageKey !== this.def.image || this.brain)) this.view.setTint(tint);
    // Цвет босса — только запасной картинке (тролль), не его собственным позам (mon_<id>_…)
    else if (!this.imageKey.startsWith(this.def.image) && this.def.tint) this.view.setTint(this.def.tint);
  }

  /** Плевок без отдельной позы: сжался и распрямился. */
  _squish() {
    const s = this.view?.scaleY ?? 1;
    this.scene.tweens.add({ targets: this.view, scaleY: { from: s * 0.75, to: s }, duration: 320, ease: 'Back.easeOut' });
  }

  /**
   * src — откуда удар: взрыв — {x, y, owner, weapon}; прямой удар оружием —
   * причина строкой, как у бойца (бьёт тот, чей ход). Его читают мозги боссов.
   */
  damage(amount, src = null) {
    if (!this.alive || amount <= 0) return;
    if (typeof src === 'string') {
      const turn = this.scene.turn;
      src = { x: this.x, y: this.centerY, owner: turn?.activeWorm ?? null, weapon: turn?.weapon ?? null };
    }
    // «Осада»: «Заточка» усиливает любой удар, а урон идёт в опыт и задания
    if (this.scene.siege) amount = this.scene._siegeHit(amount, src);
    // «Пати на босса»: чудищам без мозгов (дрон) урон считает сцена, остальным — brain.hurt
    if (this.scene.raid && !this.brain) amount = this.scene._raidHit(this, amount, src);
    // Панцирь краба, тотемы шамана (storyBosses.js), память Отражателя (fairBosses.js)
    if (this.brain?.hurt) {
      amount = this.brain.hurt(this, amount, src);
    }
    if (amount <= 0) return;
    this.hp = Math.max(0, this.hp - amount);
    this.scene.fx.damageNumber(this.x, this.centerY - 10, amount);
    this.foundryView?.play('hurt', 210);
    this.view.setTintFill?.(0xffffff);
    this.scene.time.delayedCall(90, () => {
      if (!this.alive) return;
      if (this.brain) { this._applyTint(); return; }
      this.view.clearTint?.();
      if (this.imageKey !== this.def.image && this.def.tint) this.view.setTint(this.def.tint);
    });
    if (this.hp <= 0) this.die();
  }

  die() {
    if (!this.alive) return;
    this.alive = false;
    this.busy = false;
    const { x } = this;
    const y = this.centerY;
    this.destroyView();
    this.brain?.onDie?.(this);
    // Босс «Истории» узнаёт о гибели своих (тотем сломан)
    for (const b of this.scene.monsters ?? []) if (b.alive && b.brain?.onChildDied) b.brain.onChildDied(b, this);
    if (this.kind === 'cactus') this.scene.explode(x, y, CACTUS_BURST, null);
    else if (this.kind === 'slime') this.scene.fx.splash?.(x, this.y);
    else if (this.def.boss) {
      this.scene.fx.banner(`${this.scene.raid ? 'Босс' : this.def.name} повержен!`, '#ffe27a', 2000);
      this._fallView();
      this.scene.explode(x, y, { radius: 50, damageRadius: 0, damage: 0, knockback: 0, shake: 0.014 }, null);
    }
    this.scene.onMonsterDied?.(this);
  }

  /** Поваленный босс: сидит, оглушённый, со звёздочками — и тает. */
  _fallView() {
    this.brain?.fall?.(this);
    const { x } = this;
    const ownDown = this.foundryView ? foundryDown(this.def.image) : this.def.down;
    const k = ownDown && (has(this.scene, ownDown) ? ownDown
      : this.imageKey === 'mon_boss' ? 'mon_boss_down' : null);
    if (k && has(this.scene, k)) {
      const down = this.scene.rig.world(this.scene.add.image(x, this.y, k).setOrigin(RAID_ART[k]?.[0] ?? 0.5, 1)
        .setScale((this.def.size * (this.foundryView ? 1 : 0.82)) / (this.scene.textures.get(k).getSourceImage().height || 1))
        .setDepth(DEPTH.WORM).setFlipX(this.facing > 0));
      if (k !== ownDown && this.def.tint) down.setTint(this.def.tint);
      if (this.foundryView) {
        const scale = down.scaleY;
        this.scene.tweens.add({ targets: down, scaleY: { from: scale * 1.14, to: scale },
          duration: 290, ease: 'Back.easeOut' });
      }
      this.scene.tweens.add({ targets: down, alpha: 0, delay: 2600, duration: 900, onComplete: () => down.destroy() });
    }
  }

  /** Убрать молча: в чужом снимке «Пати на босса» такого уже нет (game/raid.js applyRaid). */
  vanish() {
    this.alive = false;
    this.busy = false;
    this.destroyView();
  }

  /** Погиб в записи чужого хода (net/trackPlay.js): взрывы в ней есть, вид павшего босса — здесь. */
  destroy() {
    if (!this.alive) return;
    this.vanish();
    if (this.def.boss) this._fallView();
  }

  /** Шаг физики: падение, ползание слизня, уколы кактуса. */
  update(dt) {
    if (!this.alive) return;
    const moved = this.brain?.step?.(this, dt);
    if (!this.alive) return;
    if (moved || this.def.fixed) { this._sync(); return; }       // летит сам (малютка Матрёны) или стоит в воде (Кракен)
    // Вода поднялась до монстра — тонет и стоя, как боец (Worm.update)
    if (this.y > CFG.DROWN_Y) {
      this.scene.fx.splash?.(this.x, CFG.WATER_Y);
      // «Пати на босса»: столкнуть в воду — не победа, босс вылезет на берег
      if (this.def.boss && this.scene.raid && this.scene._raidBossSwim(this)) return;
      this.die();
      return;
    }
    const supported = this.terrain.solidInRow(this.x - 6, this.x + 6, this.y + 1);
    if (!supported || this.vy < 0) {
      this.vy = Math.min(this.vy + CFG.GRAVITY * dt, 900);
      const ny = this.y + this.vy * dt;
      const ray = this.terrain.raycast(this.x, this.y, this.x, ny);
      if (ray.hit && this.vy > 0) { this.y = ray.freeY; this.vy = 0; } else this.y = ny;
    } else if (this.def.crawl && this.walkLeft > 0) {
      this._crawl(dt);
    } else if (this.busy && this.def.crawl) {
      this.busy = false;
    }

    if (this.def.crawl) this._checkBurst();
    if (this.kind === 'cactus') this._prick(dt);
    this._sync();
  }

  _crawl(dt) {
    const step = Math.min(this.walkLeft, SLIME_SPEED * dt);
    this.walkLeft -= step;
    const nx = this.x + this.facing * step;
    // Ступеньку до 8 px берёт, в стену упирается — ход окончен
    let ny = null;
    for (let up = 0; up <= 8; up++) {
      if (!this.terrain.solidAt(nx, this.y - up) && !this.terrain.solidAt(nx, this.y - this.def.h + 4 - up)) {
        ny = this.y - up; break;
      }
    }
    if (ny === null) { this.walkLeft = 0; return; }
    this.x = nx; this.y = ny;
    // Чуть пружинит на ходу
    this.view.scaleY = this.baseScale * (0.9 + 0.1 * Math.abs(Math.sin(this.x / 9)));
    if (this.walkLeft <= 0) this.busy = false;
  }

  _checkBurst() {
    for (const w of this.scene.worms) {
      if (!w.alive || w.ko) continue;
      if (Math.abs(w.x - this.x) < 26 && Math.abs(w.y - this.y) < 26) {
        const { x } = this;
        const y = this.centerY;
        this.alive = false;
        this.busy = false;
        this.destroyView();
        this.scene.explode(x, y, this.def.burst ?? SLIME_BURST, null);
        this.scene.onMonsterDied?.(this);
        return;
      }
    }
  }

  _prick(dt) {
    for (const [w, t] of this.cool) {
      if (t - dt <= 0) this.cool.delete(w); else this.cool.set(w, t - dt);
    }
    for (const w of this.scene.worms) {
      if (!w.alive || this.cool.has(w)) continue;
      if (Math.abs(w.x - this.x) < (this.def.w / 2 + 10) && w.y > this.top && w.y - CFG.WORM_H < this.y) {
        this.cool.set(w, 1.2);
        const dir = w.x >= this.x ? 1 : -1;
        w.damage(CACTUS_PRICK, 'кактус');
        w.applyImpulse(dir * 260, -220);
        this.scene.fx.pickup?.(this.x, this.top - 10, 'ай!', '#ff9a9a');
      }
    }
  }

  _sync() {
    if (!this.view?.active) return;
    this.brain?.frame?.(this);
    this.foundryView?.update();
    this.view.setPosition(Math.round(this.x), Math.round(this.y));
    if (this.view.setFlipX) this.view.setFlipX(this.facing > 0);
    if (this.bar) {
      this.barBg.setPosition(this.x, this.top - 10);
      this.bar.setPosition(this.x - 25, this.top - 10);
      this.bar.width = 50 * (this.hp / this.maxHp);
    }
    if (this.label) {
      // У края мира подпись не должна уходить за него
      const half = this.label.width / 2 + 6;
      this.label.setPosition(Math.round(Math.max(half, Math.min(this.terrain.width - half, this.x))), Math.round(this.top - 16));
    }
  }

  destroyView() {
    this.view?.destroy();
    for (const o of this.extras ?? []) o.destroy();     // свои картинки разборного босса (raidKit.js)
    this.label?.destroy();
    this.barBg?.destroy();
    this.bar?.destroy();
  }
}
