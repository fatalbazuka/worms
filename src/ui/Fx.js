/**
 * Визуальные эффекты боя и их звуки: частицы, обломки, ударная волна, пыль,
 * выбывание, конфетти, штрихи ветра, телепорт, взрыв (спрайты fx_* или
 * заглушка), брызги, числа урона, подписи ящиков, выкрики, плашка хода,
 * баннер по центру.
 *
 * Здесь же живёт и звук. Не потому, что ему тут место по смыслу, а потому
 * что каждый эффект уже вызывается ровно там, где событие произошло: один
 * вызов fx.explosion() даёт и картинку, и грохот, и остальному коду не надо
 * помнить про вторую подсистему. Звуки без картинки — fx.sound(name).
 *
 * Экспорт: Fx (GameScene: this.fx; зовут GameScene, Weapon, TurnManager,
 * Hud, Coach, Tips, AimController).
 *
 * Подводные камни:
 * - Только для глаз: случайность — Math.random, никакого состояния
 *   симуляции и её зернистого ГСЧ. Дуэли переигрывают симуляцию на обоих
 *   устройствах, и эффект, тронувший мир, разведёт их.
 * - banner() выбирает звук по тексту (TURN_BANNER): объявление хода надо
 *   передавать по-русски «… — ход N», перевод случится позже, в setText.
 * - bannerUntil читает Hud: пока висит баннер, строка подсказки спрятана.
 * - Плашка в портрете — по центру экрана (на BANNER_Y она ложилась на
 *   верхний этаж и строку подсказки), в ландшафте — на BANNER_Y. Экран
 *   итога занимает середину: Result.onGameOver зовёт raiseBanners, и
 *   висящие плашки, как и новые, встают на BANNER_Y.
 */
import { CFG, DEPTH } from '../config.js';
import { has, animSprite, fitScale } from '../core/assets.js';
import { sfx } from '../audio/Sfx.js';
import { font } from './theme.js';

// Мельче этого взрываются только бомблеты кассеты (радиус 22) — им
// положен сухой щелчок, а не полноценный бабах.
const SMALL_BLAST = 24;

// «Синие — ход 3»: так выглядит объявление хода и только оно.
const TURN_BANNER = /—\s*ход\s+\d/i;

// Высота плашки в ландшафте (и на экране итога): под рядом оружия
const BANNER_Y = 168;

/**
 * Вид взрыва по стволу (explosion.fx): оттенок вспышки и кольца, цвета
 * обломков и искры поверх. Нет вида — обычный взрыв.
 */
const BLAST_STYLE = {
  fire: { flash: 0xffc070, ring: 0xff5a1f, sparks: [0xffd23f, 0xff7a2a, 0xff4a2a] },
  holy: { flash: 0xfff4c0, ring: 0xffd166, sparks: [0xffffff, 0xffe27a] },
  stone: { flash: 0xe0d8c8, ring: 0xa89c8a, debris: [0x8a8070, 0x6a6258, 0xb0a490] },
  goo: { flash: 0xd8ffb0, ring: 0x7ed650, sparks: [0x7ed650, 0x4fae2a] },
  toxic: { flash: 0xd8ffb0, ring: 0x8fdc4a, sparks: [0x8fdc4a, 0xc8ff7a] },
  honey: { flash: 0xffe8a0, ring: 0xffc23a, sparks: [0xffd23f, 0xffa020] },
};

/**
 * Рисованные эффекты к flare(kind) (tools/build_compat8.py): ключ картинки,
 * размер, сдвиг и параметры art(). Нет картинки — только кольца и частицы.
 */
const FLARE_ART = {
  ice: { key: 'fx_iceburst', size: 84 },
  leech: { key: 'fx_leech', size: 70, rise: 24 },
  earth: { key: 'fx_earth', size: 90, origin: [0.5, 0.8], dy: 20 },
  strike: { key: 'fx_skybeam', size: 170, origin: [0.5, 0.92], hold: 200, fade: 320, from: 0.8 },
  snow: { key: 'fx_snowburst', size: 100, hold: 200 },
};

export class Fx {
  constructor(scene) {
    this.scene = scene;
    this.banners = new Set();   // живые плашки banner() — для raiseBanners
  }

  // ---------------------------------------------------------------- частицы

  /** Белая точка — заготовка для всех частиц; красится оттенком. */
  _dot() {
    const s = this.scene;
    if (!s.textures.exists('fx-dot')) {
      const tex = s.textures.createCanvas('fx-dot', 12, 12);
      const ctx = tex.getContext();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(6, 6, 5.5, 0, Math.PI * 2); ctx.fill();
      tex.refresh();
    }
    return 'fx-dot';
  }

  /**
   * Разовый выброс частиц. Живёт столько, сколько живут частицы, потом
   * убирает за собой. ui — в экранных координатах поверх игры (конфетти).
   */
  burst(x, y, {
    count = 10, colors = [0xffffff], speed = [80, 220], angle = [0, 360], gravity = 600,
    life = [350, 700], scale = [0.9, 0.2], ui = false, depth = DEPTH.FX,
  } = {}) {
    const s = this.scene;
    const em = s.add.particles(x, y, this._dot(), {
      speed: { min: speed[0], max: speed[1] },
      angle: { min: angle[0], max: angle[1] },
      gravityY: gravity,
      lifespan: { min: life[0], max: life[1] },
      scale: { start: scale[0], end: scale[1] },
      alpha: { start: 1, end: 0.2 },
      tint: colors,
      emitting: false,
    });
    em.setDepth(depth);
    if (ui) s.rig.ui(em.setScrollFactor(0)); else s.rig.world(em);
    em.explode(count);
    s.time.delayedCall(life[1] + 150, () => em.destroy());
    return em;
  }

  /** Куски земли из воронки: летят вверх веером и падают. */
  debris(x, y, radius) {
    const b = this.scene.terrain?.biome?.fallback ?? {};
    const colors = [b.fill, b.fillDark, b.rim].filter(Boolean)
      .map((c) => Number.parseInt(String(c).replace('#', ''), 16)).filter(Number.isFinite);
    this.burst(x, y, {
      count: Math.round(6 + radius / 4), colors: colors.length ? colors : [0x6b4a2a, 0x4a3320],
      speed: [90 + radius * 2, 220 + radius * 4], angle: [205, 335], gravity: 900,
      life: [450, 900], scale: [0.5 + radius / 60, 0.25],
    });
  }

  /** Ударная волна: тонкое кольцо, быстро расходится и тает. */
  shockwave(x, y, radius) {
    const s = this.scene;
    const ring = s.rig.world(s.add.circle(x, y, radius * 0.4).setDepth(DEPTH.FX));
    ring.setStrokeStyle(4, 0xffffff, 0.75);
    s.tweens.add({
      targets: ring, radius: radius * 2.1, alpha: 0, duration: 300,
      ease: 'Cubic.easeOut', onComplete: () => ring.destroy(),
    });
  }

  /** Облачко пыли: приземлился, крюк впился в стену. */
  dust(x, y, count = 6) {
    this.burst(x, y, {
      count, colors: [0xd8cdb8, 0xb8ad98], speed: [30, 110], angle: [190, 350], gravity: 120,
      life: [250, 480], scale: [0.7, 0.1],
    });
  }

  /** Боец выбит: жёлтые брызги и тяжёлый звук. */
  knockout(x, y) {
    sfx.play('knockout');
    this.burst(x, y, {
      count: 16, colors: [0xffd21f, 0xffb300, 0xffffff], speed: [120, 320], angle: [0, 360],
      gravity: 700, life: [400, 800], scale: [0.9, 0.2],
    });
  }

  /** Конфетти сверху экрана — победа. */
  confetti() {
    const colors = [0xff5a5a, 0x5aa9ff, 0x6ee36e, 0xffd45a, 0xff8ad4, 0xffffff];
    for (let i = 0; i < 5; i++) {
      this.scene.time.delayedCall(i * 160, () => {
        this.burst(CFG.VIEW_W * (0.15 + Math.random() * 0.7), -10, {
          count: 22, colors, speed: [60, 320], angle: [20, 160], gravity: 420,
          life: [1500, 2600], scale: [1.1, 0.5], ui: true, depth: DEPTH.HUD + 10,
        });
      });
    }
  }

  // ------------------------------------------------------------------ ветер

  /**
   * Ветер на глаз: по экрану несёт короткие штрихи — в ту сторону и тем
   * быстрее, чем сильнее дует. Цифра в углу говорит «сколько», а штрихи —
   * «куда и насколько это много», их видно, не отрывая глаз от прицела.
   */
  updateWind(dt) {
    const s = this.scene;
    const wind = s.wind ?? 0;
    if (!this.windGfx) {
      this.windGfx = s.rig.ui(s.add.graphics().setScrollFactor(0).setDepth(DEPTH.HUD - 2));
      this.streaks = Array.from({ length: 18 }, () => ({
        x: Math.random() * CFG.VIEW_W, y: Math.random() * CFG.VIEW_H, k: 0.6 + Math.random() * 0.8,
      }));
    }
    const g = this.windGfx;
    g.clear();
    const force = Math.abs(wind) / CFG.WIND_MAX;
    if (force < 0.05) return;
    const W = CFG.VIEW_W, H = CFG.VIEW_H;
    const len = (10 + force * 46) * Math.sign(wind);
    for (const p of this.streaks) {
      p.x += wind * 1.5 * p.k * dt;
      p.y += 26 * p.k * dt;
      if (p.x < -60) { p.x = W + 40; p.y = Math.random() * H; }
      if (p.x > W + 60) { p.x = -40; p.y = Math.random() * H; }
      if (p.y > H + 10) p.y = -10;
      g.lineStyle(2, 0xffffff, 0.1 + force * 0.22 * p.k);
      g.lineBetween(p.x, p.y, p.x - len * p.k, p.y - 3);
    }
  }

  /**
   * Звук без картинки: fx.sound('jump'), fx.sound('tick') — чтобы шаг,
   * прыжок, тик таймера и выбор оружия звались тем же fx, а не отдельным
   * импортом звука в каждом файле.
   */
  sound(name, opts) {
    return sfx.play(name, opts);
  }

  /**
   * Телепорт: голубое кольцо схлопывается там, где боец был, и
   * разворачивается там, где он появился. Без взрыва и без грохота.
   */
  warp(x, y, outward = true) {
    const s = this.scene;
    sfx.play('teleport');
    for (let i = 0; i < 2; i++) {
      const ring = s.rig.world(s.add.circle(x, y, outward ? 6 : 34)
        .setStrokeStyle(3, i ? 0xffffff : 0x9fd2ff, 0.95).setDepth(DEPTH.FX));
      s.tweens.add({
        targets: ring, radius: outward ? 38 : 4, alpha: 0,
        duration: 380 + i * 140, ease: 'Cubic.easeOut', onComplete: () => ring.destroy(),
      });
    }
  }

  /**
   * Взрыв: вспышка, кольцо, дым, обломки, звук по радиусу. style — вид по
   * стволу (BLAST_STYLE: огонь перчика, свет святой, камень гири…): оттенок
   * и искры, без лишних объектов — слабый телефон тянет.
   */
  explosion(x, y, radius, style = null) {
    const s = this.scene;
    const st = BLAST_STYLE[style] ?? null;
    sfx.play(radius <= SMALL_BLAST ? 'smallExplosion' : 'explosion', { radius });
    // Волна, обломки и короткий «наезд» камеры — взрыв должен ощущаться
    this.shockwave(x, y, radius);
    if (radius > SMALL_BLAST) {
      if (st?.debris) {
        this.burst(x, y, {
          count: Math.round(6 + radius / 4), colors: st.debris, speed: [90 + radius * 2, 220 + radius * 4],
          angle: [205, 335], gravity: 900, life: [450, 900], scale: [0.5 + radius / 60, 0.25],
        });
      } else this.debris(x, y, radius);
      s.rig.punch?.(0.012 + radius / 2600);
    }
    if (st?.sparks) {
      this.burst(x, y, {
        count: 10, colors: st.sparks, speed: [60, 200 + radius * 2], angle: [200, 340], gravity: style === 'fire' ? -60 : 300,
        life: [400, 800], scale: [0.7, 0.1],
      });
    }

    // Взрыв из оригинала собирается из двух примитивов: белая вспышка
    // (кадр 0 fx_flash), оранжевое кольцо (кадр 3) и облачка дыма.
    if (has(s, 'fx_flash')) {
      const flash = s.rig.world(s.add.sprite(x, y, 'fx_flash', 0).setDepth(DEPTH.FX));
      if (st) flash.setTint(st.flash);
      flash.setDisplaySize(radius * 2.2, radius * 2.2).setScale(flash.scaleX * 0.35);
      const full = radius * 2.2;
      s.tweens.add({
        targets: flash, displayWidth: full, displayHeight: full, alpha: 0,
        duration: 260, ease: 'Quad.easeOut', onComplete: () => flash.destroy(),
      });

      const ring = s.rig.world(s.add.sprite(x, y, 'fx_flash', 3).setDepth(DEPTH.FX));
      if (st) ring.setTint(st.ring);
      ring.setDisplaySize(radius * 0.7, radius * 0.7);
      s.tweens.add({
        targets: ring, displayWidth: radius * 3, displayHeight: radius * 3, alpha: 0,
        duration: 360, ease: 'Cubic.easeOut', onComplete: () => ring.destroy(),
      });

      if (has(s, 'fx_smoke') && s.anims.exists('fx_smoke')) {
        const puffs = Math.max(3, Math.round(radius / 12));
        for (let i = 0; i < puffs; i++) {
          const a = (i / puffs) * Math.PI * 2 + Math.random();
          const d = radius * (0.2 + Math.random() * 0.7);
          const puff = s.rig.world(s.add.sprite(x + Math.cos(a) * d, y + Math.sin(a) * d, 'fx_smoke')
            .setDepth(DEPTH.FX - 1));
          puff.setDisplaySize(radius * 1.1, radius * 1.1);
          puff.play({ key: 'fx_smoke', startFrame: Math.floor(Math.random() * 4) });
          puff.once('animationcomplete', () => puff.destroy());
        }
      }
      return;
    }

    // Плейсхолдер: вспышка + разлетающиеся искры
    const flash = s.rig.world(s.add.circle(x, y, radius, st?.flash ?? 0xfff1c1).setDepth(DEPTH.FX).setScale(0.4));
    s.tweens.add({
      targets: flash, scale: 1.5, alpha: 0, duration: 280,
      ease: 'Quad.easeOut', onComplete: () => flash.destroy(),
    });

    const ring = s.rig.world(s.add.circle(x, y, radius).setDepth(DEPTH.FX).setScale(0.25));
    ring.setStrokeStyle(4, 0xff9a3c, 0.9);
    ring.setFillStyle(0xff6a2c, 0.35);
    s.tweens.add({
      targets: ring, scale: 1.7, alpha: 0,
      duration: 340, ease: 'Cubic.easeOut', onComplete: () => ring.destroy(),
    });

    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = radius * (0.6 + Math.random() * 1.1);
      const p = s.rig.world(s.add.circle(x, y, 2 + Math.random() * 3, 0xffc46b).setDepth(DEPTH.FX));
      s.tweens.add({
        targets: p,
        x: x + Math.cos(a) * d,
        y: y + Math.sin(a) * d,
        alpha: 0,
        duration: 300 + Math.random() * 300,
        ease: 'Quad.easeOut',
        onComplete: () => p.destroy(),
      });
    }
  }

  /**
   * Эффекты нового оружия — одним методом (его подслушивает запись хода,
   * net/trackRec.js TAPS, и зритель видит то же): kind — что случилось,
   * k — сила 0…1. Каждый — пара колец и один выброс частиц со звуком.
   *   uppercut — огненный столб из кулака; plunger — чпок присоски;
   *   swap — фиолетовые кольца рокировки; bubble — поймал в пузырь;
   *   pop — пузырь лопнул; quake — топот трясучки; tornado — вихрь
   *   рассеялся; burn — ожог перчика. COMPAT 8: ice, zap, leech, voodoo,
   *   beacon, strike (удар по метке), earth, ghost, snow (снежный ком) —
   *   у части ещё рисованная картинка поверх (FLARE_ART).
   */
  flare(x, y, kind, k = 1) {
    const s = this.scene;
    // Рисованный эффект COMPAT 8 (fx_*) поверх колец — если загрузился
    const art = FLARE_ART[kind];
    if (art) this.art(art.key, x + (art.dx ?? 0), y + (art.dy ?? 0), art.size * (0.7 + 0.3 * k), art);
    const ring = (r0, r1, color, dur, w = 3) => {
      const c = s.rig.world(s.add.circle(x, y, r0).setStrokeStyle(w, color, 0.95).setDepth(DEPTH.FX));
      s.tweens.add({ targets: c, radius: r1, alpha: 0, duration: dur, ease: 'Cubic.easeOut', onComplete: () => c.destroy() });
    };
    switch (kind) {
      case 'uppercut':
        this.burst(x, y, { count: Math.round(8 + 8 * k), colors: [0xffd23f, 0xff7a2a, 0xff4a2a], speed: [160, 420],
          angle: [250, 290], gravity: 200, life: [300, 600], scale: [1, 0.2] });
        ring(6, 30, 0xffb03a, 260);
        break;
      case 'plunger':
        sfx.play('plop');
        ring(4, 26, 0xd0834a, 240, 4);
        this.dust(x, y, 4);
        break;
      case 'swap':
        sfx.play('teleport');
        ring(34, 4, 0xc58bff, 380);
        ring(6, 40, 0xffffff, 460, 2);
        break;
      case 'bubble':
        sfx.play('blub');
        ring(10, 34, 0xcff3ff, 320);
        break;
      case 'pop':
        sfx.play('pop');
        ring(26, 46, 0xe8fbff, 240, 2);
        this.burst(x, y, { count: 10, colors: [0xcff3ff, 0x9fe3ff, 0xffffff], speed: [80, 200], angle: [0, 360],
          gravity: 300, life: [250, 500], scale: [0.6, 0.1] });
        break;
      case 'quake':
        ring(20, 120, 0xd9a066, 420, 4);
        this.burst(x, y, { count: 8, colors: [0xc8b89a, 0xa08a6a], speed: [60, 180], angle: [200, 340],
          gravity: 500, life: [300, 600], scale: [0.9, 0.3] });
        break;
      case 'tornado':
        sfx.play('swing');
        this.burst(x, y, { count: 12, colors: [0xdfeef8, 0xbfd8e8, 0xc8b89a], speed: [120, 280], angle: [0, 360],
          gravity: 200, life: [300, 650], scale: [0.9, 0.2] });
        break;
      case 'burn':
        sfx.play('sizzle');
        this.burst(x, y, { count: 7, colors: [0xffd23f, 0xff7a2a], speed: [60, 160], angle: [240, 300],
          gravity: -100, life: [250, 500], scale: [0.8, 0.1] });
        break;
      // Оружие COMPAT 8 (weapons/novel.js)
      case 'ice':      // Ледышка: боец замёрз / лёд снят пропуском хода
        sfx.play('iceFreeze');
        ring(8, 38, 0xcff3ff, 360, 4);
        this.burst(x, y, { count: 10, colors: [0xffffff, 0xcff3ff, 0x9fd8ff], speed: [70, 190], angle: [0, 360],
          gravity: 220, life: [300, 600], scale: [0.7, 0.1] });
        break;
      case 'zap':      // Цепная молния: искра на задетом
        sfx.play('chainZap');
        ring(4, 28, 0x9fe8ff, 220, 3);
        this.burst(x, y, { count: 6, colors: [0xffffff, 0x9fe8ff, 0xfff27a], speed: [120, 260], angle: [0, 360],
          gravity: 0, life: [150, 300], scale: [0.6, 0.1] });
        break;
      case 'leech':    // Пиявка: здоровье течёт к стрелку
        sfx.play('bite');
        this.healGlow(x, y);
        ring(30, 6, 0xff3a5a, 380, 3);
        this.burst(x, y, { count: 8, colors: [0xff3a5a, 0xb0102a], speed: [40, 120], angle: [240, 300],
          gravity: -80, life: [300, 600], scale: [0.7, 0.2] });
        break;
      case 'voodoo':   // Кукла вуду: здоровье поровну
        sfx.play('curse');
        ring(6, 40, 0x7a2ad0, 420, 3);
        ring(40, 6, 0xff9ad8, 420, 2);
        break;
      case 'beacon':   // Маяк: метка поставлена / удар пошёл
        sfx.play('beacon');
        ring(6, 46, 0xff4a3a, 520, 3);
        break;
      case 'strike':   // Удар по метке: луч с неба в метку (картинка fx_skybeam)
        ring(10, 50, 0xff7a3a, 420, 3);
        break;
      case 'snow':     // Снежный ком: снег разлетается (картинка fx_snowburst)
        sfx.play('snow');
        this.burst(x, y, { count: Math.round(6 + 8 * k), colors: [0xffffff, 0xeaf6ff, 0xcfe8ff], speed: [80, 240],
          angle: [0, 360], gravity: 400, life: [300, 650], scale: [0.9, 0.2] });
        break;
      case 'earth':    // Ком земли: насыпь
        sfx.play('dirt');
        this.burst(x, y, { count: 10, colors: [0xa0784a, 0x7a5a35, 0xc8b89a], speed: [60, 200], angle: [200, 340],
          gravity: 500, life: [300, 600], scale: [0.9, 0.3] });
        break;
      case 'ghost':    // Призрак: вышел из земли / растаял
        ring(6, 30, 0xe8e8ff, 300, 2);
        this.burst(x, y, { count: 6, colors: [0xffffff, 0xd8d8ff], speed: [30, 90], angle: [0, 360],
          gravity: -60, life: [300, 600], scale: [0.8, 0.1] });
        break;
      default:
        break;
    }
  }

  /**
   * Рисованный эффект key в мире: появляется с отскоком из from доли
   * размера и тает (или — у листа с анимацией — проигрывается один раз).
   * size — по большей стороне, px; origin — [ox, oy]; hold — мс до таяния.
   * Нет картинки — ничего (кольца и частицы flare остаются).
   */
  art(key, x, y, size, { origin = [0.5, 0.5], from = 0.45, hold = 260, fade = 380, rise = 0 } = {}) {
    const s = this.scene;
    if (!has(s, key)) return null;
    if (s.anims.exists(key)) {
      const a = animSprite(s, key, x, y, { size, once: true });
      return s.rig.world(a.setOrigin(...origin).setDepth(DEPTH.FX + 1));
    }
    const o = s.rig.world(s.add.image(x, y, key).setOrigin(...origin).setDepth(DEPTH.FX + 1));
    const full = fitScale(s, key, size);
    o.setScale(full * from);
    s.tweens.add({ targets: o, scale: full, duration: 180, ease: 'Back.easeOut' });
    s.tweens.add({ targets: o, alpha: 0, y: y - rise, delay: hold, duration: fade, onComplete: () => o.destroy() });
    return o;
  }

  /** Лечение: бирюзовые плюсы поднимаются вокруг бойца (anim_heal). Только вид. */
  healGlow(x, y) {
    this.art('anim_heal', x, y - 6, 70);
  }

  splash(x, y = CFG.WATER_Y) {
    const s = this.scene;
    sfx.play('splash');
    for (let i = 0; i < 8; i++) {
      const p = s.rig.world(s.add.circle(x, y, 2 + Math.random() * 3, 0x9fd8ff, 0.9).setDepth(DEPTH.FX));
      s.tweens.add({
        targets: p,
        x: x + (Math.random() - 0.5) * 70,
        y: y - 30 - Math.random() * 50,
        alpha: 0,
        duration: 420 + Math.random() * 220,
        ease: 'Quad.easeOut',
        onComplete: () => p.destroy(),
      });
    }
  }

  damageNumber(x, y, amount) {
    const s = this.scene;
    // Число урона всплывает над каждым получившим по шее — это и есть
    // единственная точка, общая для взрыва, падения и утопления.
    sfx.play('hurt');
    // Сильный удар — число крупнее и краснее: глаз должен отличать
    // царапину от попадания в упор
    const heavy = amount >= 35;
    const t = s.add.text(x, y, `-${amount}`, font(heavy ? 30 : 22, 800, heavy ? '#ff5a5a' : '#ff9a9a'))
      .setOrigin(0.5).setDepth(DEPTH.FX + 1).setStroke('#1a0a0a', 4).setScale(0.4);
    s.rig.world(t);
    s.tweens.add({ targets: t, scale: heavy ? 1.25 : 1, duration: 200, ease: 'Back.easeOut' });
    s.tweens.add({
      targets: t, y: y - (heavy ? 64 : 46), alpha: 0, duration: 800, delay: 260,
      ease: 'Quad.easeOut', onComplete: () => t.destroy(),
    });
  }

  /** Всплывающая подпись о подобранном ящике. */
  pickup(x, y, text, color = '#ffd166') {
    const s = this.scene;
    sfx.play('pickup');
    const t = s.rig.world(s.add.text(x, y - 18, text, font(16, 800, color))
      .setOrigin(0.5).setDepth(DEPTH.FX + 1));
    s.tweens.add({
      targets: t, y: y - 62, alpha: 0, duration: 1100,
      ease: 'Quad.easeOut', onComplete: () => t.destroy(),
    });
  }

  /**
   * Выкрик в мире над местом события: «Бабах!», «Дуплет!», «Решающий!».
   * Выпрыгивает, чуть подлетает и тает.
   */
  callout(x, y, text, color = '#ffd166', size = 34) {
    const s = this.scene;
    const t = s.rig.world(s.add.text(x, y, text, font(size, 800, color))
      .setOrigin(0.5).setDepth(DEPTH.HUD - 6).setStroke('#10131a', 7).setScale(0.3).setAngle(-6));
    s.tweens.add({ targets: t, scale: 1, angle: 0, duration: 260, ease: 'Back.easeOut' });
    s.tweens.add({ targets: t, y: y - 46, duration: 1100, ease: 'Sine.easeOut' });
    s.tweens.add({ targets: t, alpha: 0, delay: 800, duration: 350, onComplete: () => t.destroy() });
    return t;
  }

  /**
   * Плашка начала хода: лицо бойца и чей ход. Въезжает слева, стоит
   * секунду и уезжает вправо — видно, кто ходит, ещё до первого движения.
   */
  turnPlate(worm, title, sub, color = '#ffffff') {
    const s = this.scene;
    sfx.play('turnStart');
    const W = CFG.VIEW_W, h = 96;
    // Под панелью обучения, а не поверх неё (в альбомной они совпадали)
    const y = Math.max(Math.round(CFG.VIEW_H * 0.3), (s.coach?.panelBottom ?? 0) + h / 2 + 14);
    const w = Math.min(W - 60, 460);
    const parts = [];
    const add = (o, d = DEPTH.HUD + 5) => { s.rig.ui(o.setScrollFactor(0).setDepth(d)); parts.push(o); return o; };
    const g = add(s.add.graphics());
    g.fillStyle(0x10131a, 0.88).fillRoundedRect(-w / 2, -h / 2, w, h, 22);
    g.lineStyle(4, Phaser.Display.Color.HexStringToColor(color).color, 1).strokeRoundedRect(-w / 2, -h / 2, w, h, 22);
    let face = null;
    if (worm?.smiley && s.textures.exists(worm.sheet)) {
      face = add(s.add.sprite(-w / 2 + 56, 30, worm.sheet, 0).setOrigin(0.5, 0.92).setScale(0.82).setFlipX(true), DEPTH.HUD + 6);
      face.play(`${worm.sheet}_win`);
    }
    const tx = face ? -w / 2 + 110 : 0;
    const t1 = add(s.add.text(tx, -14, title, font(32, 800, color)).setOrigin(face ? 0 : 0.5, 0.5), DEPTH.HUD + 6);
    const t2 = add(s.add.text(tx, 22, sub, font(20, 700, '#c9d3e6')).setOrigin(face ? 0 : 0.5, 0.5), DEPTH.HUD + 6);
    const box = [g, face, t1, t2].filter(Boolean);
    const base = box.map((o) => o.x);
    box.forEach((o, i) => { o.x = base[i] - W; o.y += y; });
    s.tweens.add({ targets: box, x: (o) => base[box.indexOf(o)] + W / 2, duration: 280, ease: 'Back.easeOut' });
    s.tweens.add({
      targets: box, x: `+=${W}`, alpha: 0, delay: 1150, duration: 260, ease: 'Quad.easeIn',
      onComplete: () => parts.forEach((o) => o.destroy()),
    });
  }

  /**
   * Плашка по центру экрана.
   *
   * sound — имя звука; можно передать null, если плашка должна быть немой,
   * или 'victory' / 'defeat' в конце партии. По умолчанию объявление хода
   * (единственная плашка с распознаваемым форматом) звучит сигналом «теперь
   * ты», остальные — коротким кликом уведомления: они и есть уведомления.
   */
  banner(text, color = '#ffffff', duration = 1600, sound = undefined) {
    const s = this.scene;
    sfx.play(sound === undefined ? (TURN_BANNER.test(text) ? 'turnStart' : 'select') : sound);
    // Длинная плашка (вводная к башне) не должна вылезать за экран: кегль
    // поменьше и перенос по ширине
    const long = text.length > 28;
    // Пока висит плашка, строка подсказки под панелью прячется — они на одной высоте
    this.bannerUntil = s.time.now + duration;
    const portrait = CFG.VIEW_H > CFG.VIEW_W && !s.gameOverUi;
    const t = s.add.text(CFG.VIEW_W / 2, portrait ? Math.round(CFG.VIEW_H / 2) : BANNER_Y, text,
      font(long ? 27 : 34, 800, color))
      .setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.HUD + 5)
      .setStroke('#10131a', 5).setWordWrapWidth(CFG.VIEW_W - 56);
    t.setAlign('center');
    s.rig.ui(t);
    t.setScale(0.7);
    s.tweens.add({ targets: t, scale: 1, duration: 220, ease: 'Back.easeOut' });
    s.tweens.add({
      targets: t, alpha: 0, delay: duration - 400, duration: 400,
      onComplete: () => { this.banners.delete(t); t.destroy(); },
    });
    this.banners.add(t);
    return t;
  }

  /** Экран итога: висящие плашки уходят с середины на прежнюю высоту. */
  raiseBanners() {
    for (const t of this.banners) if (t.active) t.setY(BANNER_Y);
  }
}
