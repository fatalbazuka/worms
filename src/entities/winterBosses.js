/**
 * Боссы шестой главы «Кража праздника» (campaign/story.js, cm-22, 23,
 * 25, 26). У каждого одна своя механика; тело, физика и урон — Monster.js,
 * решения — здесь. makeWinterBrains зовёт storyBosses.js и кладёт в BRAINS.
 *
 *   winter_snowman — «Снежный Ком»: сняли за круг меньше SNOW_MELT —
 *                    накатал снега: здоровье, рост и снежок больше. Сняли
 *                    больше — подтаял на ступень;
 *   winter_cracker — «Щелкунчик»: спереди щит (урон ×CRACKER_FRONT), сзади
 *                    и сверху — полный. Каждый круг поворачивается к
 *                    ближнему и шагает на него; вплотную — кусает;
 *   winter_tree    — «Злая Ёлка»: ставит подарки (winter_gift). Красный у
 *                    бойца рванёт через GIFT_FUSE кругов; зелёный возле неё
 *                    самой её лечит — подбей раньше, и рванёт на ней;
 *   winter_frost   — «Дед Отморозок»: раз в STORM_EVERY кругов стужа бьёт
 *                    всех, кто не у костра (match.fires). Ниже 2/3
 *                    здоровья после стужи задувает самый людный костёр.
 *
 * ДЕТЕРМИНИЗМ: ГПСЧ не тратится — всё от положения, здоровья и счётчиков.
 * «История» офлайн. Картинок mon_winter_* может не быть — тогда тролль в
 * цвете босса (Monster fallback + tint), подарок и костёр — фигурами.
 * Русские строки — ключи src/i18n/en.js.
 */
import { CFG, DEPTH } from '../config.js';
import { has, fitScale } from '../core/assets.js';
import { font } from '../ui/theme.js';
import { Projectile } from './Projectile.js';
import { Weapon } from '../weapons/Weapon.js';

const SNOW_MELT = 20;
const SNOW_GAIN = 20;
const SNOW_STEPS = 4;
const CRACKER_FRONT = 0.25;
const CRACKER_STEP = 70;
const GIFT_FUSE = 3;
const GIFT_HEAL = 25;
const GIFT_HIT = 45;
const GIFT_BOOM = { radius: 38, damageRadius: 92, damage: 30, knockback: 340, shake: 0.01 };
const STORM_EVERY = 3;
const STORM_DAMAGE = 20;
/** Теплее, чем дальше: круг костра, px. */
export const FIRE_R = 170;

const ball = (id, name, color, damage, radius, extra = {}) => new Weapon({
  id, name, color, ...extra,
  projectile: { radius: 9, windScale: 0.1, gravityScale: 1 },
  explosion: { radius, damageRadius: radius * 2 + 6, damage, knockback: 200 + damage * 5, shake: 0.006 },
});
/** Снежок Кома — свой на каждую ступень роста. */
const SNOWBALLS = Array.from({ length: SNOW_STEPS + 1 }, (_, i) => ball('winter_snow', 'Снежок', 0xe8f6ff, 17 + i * 4, 26 + i * 4, { shotKey: 'shot_snowball' }));
const NUT = ball('winter_nut', 'Орех', 0xb07a3a, 20, 28, { shotKey: 'shot_rock' });
const BAUBLE = ball('winter_bauble', 'Ёлочный шар', 0xff5a6a, 16, 24);
const ICE = ball('winter_ice', 'Ледяной ком', 0x9fd8ff, 24, 30, { shotKey: 'shot_snowball' });
const BITE = { radius: 0, damageRadius: 70, damage: 28, knockback: 420, shake: 0.01 };

/** Углы броска, градусы: сперва привычный навес, потом настильно и круто. */
const ANGLES = [55, 38, 68, 25, 78, 12];

export function makeWinterBrains({ nearest, label, roundEnds }) {
  /**
   * Бросок с прицелом: пробует углы и берёт первый, при котором дуга
   * долетает до цели, не воткнувшись в остров; не долетает ни один — навес.
   */
  const lob = (m, t, weapon, pose) => {
    const s = m.scene, terrain = s.terrain, g = CFG.GRAVITY;
    const dir = t.x >= m.x ? 1 : -1;
    const x0 = m.x + dir * (m.def.w / 2 + 14), y0 = m.top - 14;
    const dist = Math.max(20, (t.x - x0) * dir), dy = t.centerY - y0;
    let shot = null;
    for (const deg of ANGLES) {
      const a = (deg * Math.PI) / 180, cos = Math.cos(a), tan = Math.tan(a);
      const denom = 2 * cos * cos * (dist * tan + dy);
      if (denom <= 0) continue;
      const v = Math.sqrt((g * dist * dist) / denom);
      if (v > 1100) continue;
      const vx = dir * v * cos, vy = -v * Math.sin(a), T = dist / (v * cos);
      shot ??= { vx, vy };
      let clear = true;
      for (let i = 1; i < 40 && clear; i++) {
        const k = (T * i) / 40, x = x0 + vx * k, y = y0 + vy * k + (g * k * k) / 2;
        if (Math.hypot(x - t.x, y - t.centerY) < 34) break;
        clear = !terrain.solidAt(Math.round(x), Math.round(y));
      }
      if (clear) { shot = { vx, vy }; break; }
    }
    shot ??= { vx: dir * 420, vy: -560 };
    m.facing = dir;
    s.projectiles.push(new Projectile(s, x0, y0, shot.vx, shot.vy, weapon, null));
    if (pose && has(s, pose)) m._pose(pose, 650); else if (pose) m._squish();
    s.fx.sound('shot');
  };
  /** Земля в точке x не дальше reach от y; null — нет, вода или тесно. */
  const footing = (t, x, y, reach, hw = 20, h = 40) => {
    const gy = t.surfaceYAt(Math.round(x), y - reach);
    if (gy === null || gy > y + reach || gy > CFG.DROWN_Y - 40) return null;
    if (t.solidInRect(x - hw, gy - h, x + hw, gy - 8)) return null;
    return Math.round(gy) - 1;
  };
  /** Свои бойцы игрока и союзники. */
  const side = (s) => s.worms.filter((w) => w.alive && (s._storySide?.(w.team) ?? true));

  return {
    // ------------------------------------------------------- Снежный Ком
    winter_snowman: {
      init(m) {
        m.snow = 0; m.snowHurt = 0; m.baseDef = m.def;
        this.tell(m);
      },
      hurt(m, amount) { m.snowHurt += amount; return amount; },
      /** Размер тела и картинки по ступени. Своя копия def — KINDS общий. */
      grow(m) {
        const k = 1 + 0.12 * m.snow, d = m.baseDef;
        m.def = { ...d, w: d.w * k, h: d.h * k, size: d.size * k };
        const src = m.view?.texture?.getSourceImage?.();
        if (src?.height && m.view.setScale) { m.view.setScale(m.def.size / src.height); m.baseScale = m.view.scaleX; }
      },
      act(m) {
        const t = nearest(m);
        if (!t || !roundEnds(m)) return false;
        const melted = m.snowHurt >= SNOW_MELT;
        m.snowHurt = 0;
        if (melted) m.snow = Math.max(0, m.snow - 1);
        else {
          if (m.snow < SNOW_STEPS) m.snow += 1;
          m.hp = Math.min(m.maxHp, m.hp + SNOW_GAIN);
          m.scene.fx.banner('Снежный Ком накатал снега!', '#cfefff', 1200);
        }
        this.grow(m);
        lob(m, t, SNOWBALLS[m.snow], 'mon_winter_snowman_attack');
        this.tell(m);
        return true;
      },
      tell(m) { label(m, m.snow >= SNOW_STEPS ? 'Огромный! Сними 20 за круг' : 'Растёт! Сними 20 за круг', '#cfefff'); },
    },

    // -------------------------------------------------------- Щелкунчик
    winter_cracker: {
      init(m) {
        const t = nearest(m);
        if (t) m.facing = t.x >= m.x ? 1 : -1;
        label(m, 'Щит спереди · бей в спину или сверху', '#ffc9a0');
      },
      hurt(m, amount, src) {
        if (!src) return amount;
        // Прямой удар оружием — «оттуда, где стоит бьющий»; взрыв — где рванул
        const direct = src.x === m.x && src.y === m.centerY && src.owner;
        const x = direct ? src.owner.x : src.x, y = direct ? src.owner.y : src.y;
        const front = Math.sign(x - m.x) === m.facing && y > m.top;
        if (!front) return amount;
        const s = m.scene;
        if (m.shieldAt !== s.turn?.turnNumber) {
          m.shieldAt = s.turn?.turnNumber;
          s.fx.pickup?.(m.x, m.top - 10, 'щит!', '#ffc9a0');
        }
        return Math.max(1, Math.round(amount * CRACKER_FRONT));
      },
      act(m) {
        const s = m.scene, t = nearest(m);
        if (!t || !roundEnds(m)) return false;
        m.facing = t.x >= m.x ? 1 : -1;
        const dx = Math.abs(t.x - m.x);
        if (dx > m.def.w / 2 + 60) {
          const step = Math.min(CRACKER_STEP, dx - m.def.w / 2 - 30);
          const x = Math.round(m.x + m.facing * step);
          const y = footing(s.terrain, x, m.y, 36, 40, 90);
          if (y !== null && x > 60 && x < s.terrain.width - 60) { s.fx.dust?.(m.x, m.y); m.x = x; m.y = y; m.vy = 0; }
        }
        if (Math.hypot(t.x - m.x, t.centerY - m.centerY) < 125) {
          s.fx.banner('Щёлк!', '#ff9a6a', 900);
          s.explode(m.x + m.facing * (m.def.w / 2 + 20), m.y - 24, BITE, null);
          m._pose('mon_winter_cracker_attack', 650);
        } else lob(m, t, NUT, 'mon_winter_cracker_attack');
        return true;
      },
    },

    // -------------------------------------------------------- Злая Ёлка
    winter_tree: {
      init(m) { m.giftN = 0; label(m, 'Подбей зелёный подарок рядом с ней', '#a8f0a0'); },
      hurt(m, amount) { return m.scene._giftNow ? GIFT_HIT : amount; },
      act(m) {
        const s = m.scene, t = nearest(m);
        if (!t || !roundEnds(m)) return false;
        const live = s.monsters.filter((x) => x.alive && x.kind === 'winter_gift');
        m.giftN += 1;
        const own = m.giftN % 2 === 1;
        if (live.length < 4) this.put(m, own ? m : t, own);
        lob(m, t, BAUBLE, 'mon_winter_tree_attack');
        return true;
      },
      /** Подарок у босса (own) или у бойца: первое свободное место рядом. */
      put(m, near, own) {
        const s = m.scene;
        for (const d of own ? [78, -78, 66, -66, 90, -90] : [44, -44, 30, -30, 58, -58]) {
          const x = Math.round(near.x + d);
          if (x < 30 || x > s.terrain.width - 30) continue;
          if (s.monsters.some((g) => g.alive && g.kind === 'winter_gift' && Math.abs(g.x - x) < 34 && Math.abs(g.y - near.y) < 60)) continue;
          const y = footing(s.terrain, x, near.y, 60, 14, 30);
          if (y === null) continue;
          const g = s.addMonster('winter_gift', x, y);
          g.giftFor = own ? m : null;
          g.brain.paint(g);
          return g;
        }
        return null;
      },
      onDie(m) { for (const g of m.scene.monsters) if (g.alive && g.kind === 'winter_gift') { g.giftQuiet = true; g.die(); } },
    },

    /** Подарок: сам не ходит, считает круги. */
    winter_gift: {
      init(g) { g.fuse = GIFT_FUSE; g.bornAt = g.scene.turn?.turnNumber; this.paint(g); },
      paint(g) {
        const own = Boolean(g.giftFor);
        label(g, own ? `+${GIFT_HEAL} через ${g.fuse}` : `рванёт через ${g.fuse}`, own ? '#a8f0a0' : '#ff9a8a');
        this.dress(g);
      },
      /** Свой рисунок: коробка с бантом — зелёная у Ёлки, красная у бойца. */
      dress(g) {
        const s = g.scene, key = g.giftFor ? 'ny-gift-g' : 'ny-gift-r';
        if (s.fastForward || !s.textures?.createCanvas) return;
        const art = g.giftFor ? 'mon_winter_gift_green' : 'mon_winter_gift';
        const use = has(s, art) ? art : giftTexture(s, key, g.giftFor ? '#3fae4e' : '#e0404a');
        if (g.view?.texture?.key === use) return;
        g.view?.destroy();
        g.view = s.rig.world(s.add.image(g.x, g.y, use).setOrigin(0.5, 1).setDepth(DEPTH.WORM));
        g.view.setScale(fitScale(s, use, g.def.size));
        g.baseScale = g.view.scaleX;
      },
      act(g) {
        const s = g.scene;
        if (g.bornAt === s.turn?.turnNumber || !roundEnds(g)) return false;
        g.fuse -= 1;
        if (g.fuse > 0) { this.paint(g); return false; }
        if (g.giftFor) {
          const m = g.giftFor;
          if (m.alive) { m.hp = Math.min(m.maxHp, m.hp + GIFT_HEAL); s.fx.pickup?.(m.x, m.top - 10, `+${GIFT_HEAL}`, '#a8f0a0'); }
          g.giftQuiet = true;
        }
        g.die();
        return true;
      },
      onDie(g) {
        const s = g.scene;
        if (g.giftQuiet) { s.fx.puff?.(g.x, g.centerY); return; }
        const was = s._giftNow;
        s._giftNow = true;
        s.explode(g.x, g.centerY, GIFT_BOOM, null);
        s._giftNow = was;
      },
    },

    // ---------------------------------------------------- Дед Отморозок
    winter_frost: {
      init(m) {
        const s = m.scene;
        m.fires = (s.match.fires ?? []).map((p) => ({ x: p.x, y: p.y, lit: true, views: [] }));
        for (const f of m.fires) { this.settle(m, f); this.light(m, f); }
        m.cold = STORM_EVERY;
        this.tell(m);
      },
      /** Костёр стоит на земле под своей точкой: срыли — опускается, утонул — погас. */
      settle(m, f) {
        const y = m.scene.terrain.surfaceYAt(Math.round(f.x), f.y - 60);
        if (y === null || y > CFG.DROWN_Y) this.out(m, f); else f.y = y;
        for (const v of f.views) v.setY(f.y - (v.lift ?? 0));
      },
      light(m, f) {
        const s = m.scene;
        if (s.fastForward || !f.lit) return;
        const ring = s.rig.world(s.add.circle(f.x, f.y, FIRE_R, 0xffa040, 0.07).setStrokeStyle(2, 0xffc060, 0.45).setDepth(DEPTH.WORM - 2));
        const art = has(s, 'fx_winter_fire') ? 'fx_winter_fire' : has(s, 'emoji_fire') ? 'emoji_fire' : null;
        const fire = art
          ? s.add.image(f.x, f.y, art).setOrigin(0.5, 0.95).setScale(fitScale(s, art, 54))
          : s.add.text(f.x, f.y, '🔥', font(34)).setOrigin(0.5, 0.95);
        s.rig.world(fire.setDepth(DEPTH.WORM - 1));
        s.tweens.add({ targets: fire, scaleY: fire.scaleY * 1.12, scaleX: fire.scaleX * 0.95, yoyo: true, repeat: -1, duration: 260 });
        f.views = [ring, fire];
      },
      out(m, f) {
        f.lit = false;
        for (const v of f.views) { m.scene.tweens.killTweensOf(v); v.destroy(); }
        f.views = [];
      },
      warm(m, w) { return m.fires.some((f) => f.lit && Math.hypot(w.x - f.x, w.centerY - f.y) <= FIRE_R); },
      act(m) {
        const s = m.scene, t = nearest(m);
        if (!t || !roundEnds(m)) return false;
        for (const f of m.fires) if (f.lit) this.settle(m, f);
        m.cold -= 1;
        if (m.cold > 0) {
          lob(m, t, ICE, 'mon_winter_frost_attack');
          // Злой — второй ком в самого дальнего
          const far = m.hp * 2 <= m.maxHp ? side(s).reduce((a, b) => (Math.abs(b.x - m.x) > Math.abs(a.x - m.x) ? b : a), t) : t;
          if (far !== t) lob(m, far, ICE, null);
          this.tell(m);
          return true;
        }
        m.cold = STORM_EVERY;
        s.fx.banner('СТУЖА!', '#bfe8ff', 1300);
        m._pose('mon_winter_frost_storm', 1100);
        this.blow(s);
        const prev = s._blastBy;
        s._blastBy = 'env';   // урон «от места», как проклятие тотема
        for (const w of side(s)) {
          if (this.warm(m, w)) { s.fx.pickup?.(w.x, w.y - 44, 'тепло', '#ffc060'); continue; }
          w.damage(STORM_DAMAGE, 'взрыв');
        }
        s._blastBy = prev;
        const lit = m.fires.filter((f) => f.lit);
        if (m.hp * 3 <= m.maxHp * 2 && lit.length > 1) {
          const crowd = (f) => side(s).filter((w) => Math.hypot(w.x - f.x, w.centerY - f.y) <= FIRE_R).length;
          const f = lit.reduce((a, b) => (crowd(b) > crowd(a) ? b : a));
          this.out(m, f);
          m.cold += 1;   // костёр погас — ход форы, чтобы успеть к другому
          s.fx.banner('Отморозок задул костёр!', '#ff9a8a', 1500);
        }
        this.tell(m);
        return true;
      },
      /** Порыв снега по экрану: только картинка. */
      blow(s) {
        if (s.fastForward) return;
        const veil = s.rig.ui(s.add.rectangle(CFG.VIEW_W / 2, CFG.VIEW_H / 2, CFG.VIEW_W, CFG.VIEW_H, 0xdff4ff, 0.45)
          .setScrollFactor(0).setDepth(DEPTH.HUD - 1));
        s.tweens.add({ targets: veil, alpha: 0, duration: 900, onComplete: () => veil.destroy() });
        s.fx.burst(-10, CFG.VIEW_H * 0.35, {
          count: 60, colors: [0xffffff, 0xcfefff], speed: [500, 1100], angle: [-25, 25], gravity: 90,
          life: [700, 1500], scale: [1, 0.3], ui: true, depth: DEPTH.HUD - 1,
        });
      },
      tell(m) { label(m, m.cold === 1 ? 'Стужа сейчас! К костру!' : `Стужа через ${m.cold} · грейся у костра`, m.cold === 1 ? '#ff9a8a' : '#bfe8ff'); },
      onDie(m) { for (const f of m.fires) this.out(m, f); },
    },
  };
}

/** Коробка с бантом 64×64: пока нет рисунка mon_winter_gift. */
function giftTexture(scene, key, color) {
  if (scene.textures.exists(key)) return key;
  const t = scene.textures.createCanvas(key, 64, 64), c = t.getContext();
  c.lineWidth = 4; c.strokeStyle = '#1a1420'; c.lineJoin = 'round';
  const box = (x, y, w, h, fill) => { c.fillStyle = fill; c.beginPath(); c.roundRect(x, y, w, h, 4); c.fill(); c.stroke(); };
  box(8, 28, 48, 34, color);
  box(4, 18, 56, 13, color);
  c.fillStyle = '#ffe08a'; c.fillRect(27, 20, 10, 40);
  for (const d of [-1, 1]) { c.beginPath(); c.ellipse(32 + d * 11, 11, 10, 7, d * 0.4, 0, Math.PI * 2); c.fill(); c.stroke(); }
  t.refresh();
  return key;
}
