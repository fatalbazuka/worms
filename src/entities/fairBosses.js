/**
 * Боссы пятой главы «Ночная ярмарка» (campaign/story.js, cm-18 – cm-21).
 * У каждого одна своя механика; тело, физика и урон — Monster.js, решения
 * — здесь. makeFairBrains зовёт storyBosses.js и кладёт мозги в BRAINS.
 *
 *   fair_mole   — «Землеед»: каждый круг выкапывается в новом месте. Метка
 *                 ⚠️ под ближайшим бойцом ставится за круг; через круг он
 *                 вылезает ровно там — взрыв снизу, яма. Уйди с метки;
 *                 мина или липучка на метке встретят его;
 *   fair_mirror — «Отражатель»: кто его ударил, получает ответ ТЕМ ЖЕ
 *                 оружием (числа снаряда и взрыва — копия, урон не больше
 *                 MIRROR_CAP), а сам он перед ответом телепортируется
 *                 подальше. Не били — пускает слабый осколок;
 *   fair_flyer  — «Беглец»: снизу идёт вода, а он каждый круг улетает на
 *                 ярус выше. Снял за круг FLYER_STUN и больше — оглушён и
 *                 круг не летит. Выше некуда — бьёт двумя снарядами;
 *   fair_spray  — «Кукловод» (по рисунку; механика метателя): залп веером в одну сторону, в другую или во
 *                 все — что будет и сколько шаров, подписано над ним заранее.
 *                 Каждый его ход шаров вдвое больше прошлого (sprayCount):
 *                 летят очередью, волна за волной (step), почти прямо, и
 *                 выгрызают землю — насыпь держит первые залпы, дальше
 *                 только успеть добить.
 *
 * ДЕТЕРМИНИЗМ: ГПСЧ не тратится — всё от положения, здоровья и счётчиков
 * (места — Terrain.standSpots по порядку, выбор — по расстоянию). «История»
 * офлайн. Позы — mon_fair_<id>_attack, особая (_hide, _shields, _fly, _rage) и
 * _down (core/assets.js FAIR_BOSSES); нет картинки — тролль в цвете босса.
 * Русские строки — ключи src/i18n/en.js.
 */
import { CFG, DEPTH } from '../config.js';
import { has } from '../core/assets.js';
import { Projectile } from './Projectile.js';
import { Weapon } from '../weapons/Weapon.js';

const MOLE_POP = { radius: 44, damageRadius: 82, damage: 24, knockback: 330, shake: 0.012 };
const MIRROR_CAP = 45;
const FLYER_STUN = 30;

const SHARD = new Weapon({
  id: 'mirror_shard', name: 'Осколок', color: 0xbfe8ff,
  projectile: { radius: 7, windScale: 0.1, gravityScale: 1, pointed: true },
  explosion: { radius: 22, damageRadius: 54, damage: 14, knockback: 200, shake: 0.004 },
});
const CLOD = new Weapon({
  id: 'mole_clod', name: 'Ком', color: 0x8a6a4a, shotKey: 'shot_rock',
  projectile: { radius: 8, windScale: 0.1, gravityScale: 1 },
  explosion: { radius: 28, damageRadius: 62, damage: 18, knockback: 240, shake: 0.006 },
});
const FEATHER = new Weapon({
  id: 'flyer_bolt', name: 'Огонёк', color: 0xffa040,
  projectile: { radius: 8, windScale: 0.1, gravityScale: 1, pointed: true },
  explosion: { radius: 30, damageRadius: 66, damage: 20, knockback: 280, shake: 0.006 },
});
/** Залп Метателя: лёгкий (почти прямо), воронка маленькая — стена держит. */
const SPRAY_GRAVITY = 0.3;
const SPRAY = new Weapon({
  id: 'spray_shot', name: 'Шар', color: 0xff6ad5,
  projectile: { radius: 7, windScale: 0, gravityScale: SPRAY_GRAVITY },
  explosion: { radius: 16, damageRadius: 46, damage: 15, knockback: 220, shake: 0.004 },
});
const SPRAY_SPEED = 620;
/** Первый залп и потолок (седьмой): до него и так почти никто не доживает, а слабому телефону хватит. */
const SPRAY_FIRST = 5, SPRAY_MAX = 320;
/**
 * Волна очереди: шаров в одну сторону, секунд до следующей и на весь залп —
 * большой летит чаще, а не дольше: ход ждёт не больше CFG.RESOLVE_TIMEOUT.
 */
const SPRAY_WAVE = 5, SPRAY_GAP = 0.08, SPRAY_SPAN = 2;
/** Сколько шаров в залпе n (с нуля): каждый следующий вдвое больше. */
export const sprayCount = (n) => Math.min(SPRAY_MAX, SPRAY_FIRST * 2 ** Math.max(0, n));

/** Место, где боссу хватает простора над головой. */
function roomySpots(t) {
  return (t.standSpots?.(10, 40) ?? []).filter((p) => !t.solidInRect(p.x - 46, p.y - 104, p.x + 46, p.y - 6));
}

/** Дно под бойцом по живой земле (ямы тоже); тонко или пропасть — null. */
function floorUnder(t, w) {
  const x = Math.round(w.x);
  const y = t.surfaceYAt(x, w.y - 12);
  if (y === null || y - w.y > 160 || y > CFG.DROWN_Y - 90) return null;   // воронка ~50 px: ниже — утонет сам
  for (let d = 10; d <= 70; d += 10) if (!t.solidAt(x, y + d)) return null;
  return { x, y: y - 1 };
}

/** Ближайшее к точке место для босса (или null). */
function spotNear(t, x, y) {
  let best = null, bd = Infinity;
  for (const p of roomySpots(t)) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

/** Копия оружия игрока для ответа: только числа снаряда и взрыва. */
function mirrorOf(w) {
  const e = w?.explosion;
  if (!e || !(e.damage > 0)) return null;
  const full = e.damage * (w.pellets ?? 1);   // дробь — вся разом
  const dmg = Math.min(MIRROR_CAP, full);
  return new Weapon({
    id: `mirror_${w.id}`, name: w.name, color: w.color ?? 0xbfe8ff, shotKey: w.shotKey,
    projectile: { radius: w.projectile?.radius ?? 8, windScale: 0.1, gravityScale: 1, pointed: Boolean(w.projectile?.pointed) },
    explosion: {
      radius: Math.min(e.radius ?? 30, 50), damageRadius: Math.min(e.damageRadius ?? 60, 100),
      damage: Math.round(dmg), knockback: Math.min(e.knockback ?? 250, 400), shake: e.shake ?? 0.006,
    },
  });
}

export function makeFairBrains({ nearest, lob, label, roundEnds, warnMark }) {
  const dropMark = (m) => { for (const v of m.moleMark?.views ?? []) v?.destroy(); m.moleMark = null; };
  /** Метка Землееда: дрожащая кочка и ⚠️ над ней (нет кочки — одна ⚠️). */
  const moleMark = (s, x, y) => {
    if (s.fastForward) return [];
    const views = [];
    if (has(s, 'fx_fair_mound')) {
      const mound = s.rig.world(s.add.image(x, y + 6, 'fx_fair_mound').setOrigin(0.5, 0.9)
        .setScale(0.8).setDepth(DEPTH.FX));
      s.tweens.add({ targets: mound, angle: { from: -3, to: 3 }, yoyo: true, repeat: -1, duration: 120 });
      views.push(mound);
    }
    views.push(warnMark(s, x, y - (views.length ? 34 : 0)));
    return views;
  };
  return {
    // ------------------------------------------------------------ Землеед
    fair_mole: {
      // Свой же взрыв из-под земли его не ранит
      hurt(m, amount) { return m.molePop ? 0 : amount; },
      init(m) { m.moleMark = null; m.moleN = 0; m.molePop = false; label(m, 'Выкопается под меткой ⚠️', '#e0b98a'); },
      act(m) {
        const s = m.scene, t = nearest(m);
        if (!t || !roundEnds(m)) return false;
        m.moleN += 1;
        const mark = m.moleMark;
        if (mark) {
          dropMark(m);
          // Вылез: сперва взрыв из-под земли, потом встал в яму
          m.molePop = true;
          s.explode(mark.x, mark.y + 4, MOLE_POP, null);
          m.molePop = false;
          if (!m.alive) return true;
          s.fx.puff?.(m.x, m.centerY);
          m.x = mark.x; m.y = mark.y; m.vy = 0;
          m._pose('mon_fair_mole_attack', 900);
          s.fx.banner('Землеед выкопался!', '#e0b98a', 1100);
        }
        // Следующая метка — под ближайшим бойцом (уже после вылезания)
        const aim = nearest(m) ?? t;
        const p = floorUnder(s.terrain, aim) ?? spotNear(s.terrain, aim.x, aim.y);
        if (p) m.moleMark = { x: p.x, y: p.y, views: moleMark(s, p.x, p.y) };
        // Под бойцом не вырыть (у самой воды, тонкая земля) — достаёт его комом
        const out = !p || Math.hypot(p.x - aim.x, p.y - aim.y) > 60;
        if (out) lob(m, aim, CLOD, null, Boolean(mark));
        // Злой — ещё и ком земли в дальнего
        if (m.hp * 2 <= m.maxHp) {
          let far = null, fd = -1;
          for (const w of s.worms) {
            if (!w.alive) continue;
            const d = Math.hypot(w.x - m.x, w.y - m.y);
            if (d > fd) { fd = d; far = w; }
          }
          if (far && !(out && far === aim)) lob(m, far, CLOD, null, Boolean(mark));
        } else if (!mark && !out) m._squish();
        label(m, !p ? 'Ищет, где выкопаться' : m.hp * 2 <= m.maxHp ? 'Злой: ещё и комья земли' : 'Выкопается под меткой ⚠️', '#e0b98a');
        return true;
      },
      onDie(m) { dropMark(m); },
    },

    // ---------------------------------------------------------- Отражатель
    fair_mirror: {
      init(m) { m.mirrorHit = null; label(m, 'Ответит тем же оружием', '#bfe8ff'); },
      hurt(m, amount, src) {
        const who = src?.owner;
        const weapon = src?.weapon;   // чем ударило: мина прошлого хода — мина, а не то, что в руке
        // Запоминает самый сильный удар бойца за круг: им и ответит
        if (who && Number.isInteger(who.team) && weapon && amount > (m.mirrorHit?.amount ?? 0)) {
          m.mirrorHit = { amount, weapon, who };
          m.showPose('mon_fair_mirror_shields', null);   // зарядился ответом — видно
        }
        return amount;
      },
      act(m) {
        const s = m.scene;
        if (!nearest(m) || !roundEnds(m)) return false;
        const hit = m.mirrorHit;
        m.mirrorHit = null;
        m.showPose(null, null);
        const copy = hit && mirrorOf(hit.weapon);
        if (copy) {
          this.blink(m);
          const t = hit.who.alive ? hit.who : nearest(m);
          if (t) lob(m, t, copy, 'mon_fair_mirror_attack');
          s.fx.banner(`Отражатель вернул удар: ${hit.weapon.name}`, '#bfe8ff', 1400);
          label(m, 'Ответит тем же оружием', '#bfe8ff');
        } else {
          lob(m, nearest(m), SHARD, 'mon_fair_mirror_attack');
          label(m, 'Ответит тем же оружием', '#bfe8ff');
        }
        return true;
      },
      /** Телепорт: подальше от ближайшего бойца, но не дальше 800 px, и не на месте. */
      blink(m) {
        const s = m.scene;
        let best = null, bs = -1;
        for (const p of roomySpots(s.terrain)) {
          if (Math.hypot(p.x - m.x, p.y - m.y) < 260) continue;
          let d = Infinity;
          for (const w of s.worms) if (w.alive) d = Math.min(d, Math.hypot(w.x - p.x, w.y - p.y));
          if (d > bs && d < 800) { bs = d; best = p; }
        }
        if (!best) return;
        s.fx.puff?.(m.x, m.centerY);
        m.x = best.x; m.y = best.y; m.vy = 0;
        s.fx.puff?.(m.x, m.centerY);
      },
    },

    // -------------------------------------------------------------- Беглец
    fair_flyer: {
      init(m) { m.flyHurt = 0; m.flyTop = false; label(m, 'Оглуши: 30 урона за круг', '#ffc27a'); },
      hurt(m, amount) { m.flyHurt += amount; return amount; },
      act(m) {
        const s = m.scene, t = nearest(m);
        if (!t || !roundEnds(m)) return false;
        const stunned = m.flyHurt >= FLYER_STUN;
        m.flyHurt = 0;
        if (stunned) {
          s.fx.banner('Беглец оглушён — не улетел!', '#ffe27a', 1300);
        } else if (!m.flyTop) {
          // Ярус выше: место на 70–330 px выше, ближнее по прямой
          let best = null, bd = Infinity;
          for (const p of roomySpots(s.terrain)) {
            if (p.y > m.y - 70 || p.y < m.y - 330) continue;
            const d = Math.hypot(p.x - m.x, p.y - m.y);
            if (d < bd) { bd = d; best = p; }
          }
          if (best) {
            s.fx.puff?.(m.x, m.centerY);
            m.x = best.x; m.y = best.y; m.vy = 0;
            m._pose('mon_fair_flyer_fly', 700);
            s.fx.banner('Беглец улетел выше!', '#ffc27a', 1100);
          } else {
            m.flyTop = true;
            s.fx.banner('Беглецу выше некуда — бьёт вдвое!', '#ff7a5a', 1500);
          }
        }
        const flew = !stunned && !m.flyTop;
        lob(m, t, FEATHER, flew ? null : 'mon_fair_flyer_attack', flew);
        const two = m.flyTop && !stunned ? nearest(m, t) : null;
        if (two) {
          lob(m, two, FEATHER, null, true);
        }
        label(m, stunned ? 'Оглушён' : m.flyTop ? (two ? 'На вершине: два снаряда' : 'На вершине') : 'Оглуши: 30 урона за круг',
          stunned ? '#ffe27a' : '#ffc27a');
        return true;
      },
      // Вершина — красным только у запасной картинки: свою красить незачем
      tint(m) { return m.flyTop && m.imageKey === 'mon_boss' ? 0xff7a5a : null; },
    },

    // ------------------------------------------------------------ Кукловод
    fair_spray: {
      init(m) { m.sprayN = 0; m.sprayLeft = null; this.tell(m); },
      /** Залп круга n: 0 — влево, 1 — вправо, 2 — во все стороны; злой — всегда во все. */
      side(m, n) { return m.hp * 2 <= m.maxHp ? 2 : n % 3; },
      /** Объявить залп: что сказано над ним, то и вылетит, даже если его разозлили. */
      tell(m) {
        const k = this.side(m, m.sprayN), count = sprayCount(m.sprayN);
        m.sprayPlan = { k, count };
        label(m, k === 0 ? `Залп влево ← · шаров: ${count}` : k === 1 ? `Залп вправо → · шаров: ${count}` : `Залп во все стороны! Шаров: ${count}`,
          count > 20 ? '#ff7a5a' : '#ff9ae6');
        // Злой — своя поза (красные нити) на весь остаток боя
        if (m.hp * 2 <= m.maxHp) m.showPose('mon_fair_spray_rage', null);
      },
      act(m) {
        const s = m.scene;
        if (!nearest(m) || !roundEnds(m)) return false;
        const { k, count } = m.sprayPlan;
        const dirs = k === 0 ? [-1] : k === 1 ? [1] : [-1, 1];
        // Поровну на стороны; нечётный шар — туда, где ближний боец
        const near = Math.sign(nearest(m).x - m.x) || 1;
        m.sprayLeft = dirs.map((dir) => ({ dir, n: Math.floor(count / dirs.length) + (dirs.length > 1 && dir === near ? count % 2 : 0) }));
        m.sprayGap = Math.min(SPRAY_GAP, SPRAY_SPAN / Math.ceil(Math.max(...m.sprayLeft.map((side) => side.n)) / SPRAY_WAVE));
        m.sprayWait = 0;
        m.sprayWave = 0;
        m.busy = true;                       // ход ждёт, пока не вылетит последний
        m.sprayN += 1;
        if (has(s, 'mon_fair_spray_attack')) m._pose('mon_fair_spray_attack', 650); else m._squish();
        return true;
      },
      /** Очередь: волна каждые sprayGap секунд игрового времени, пока залп не кончится. */
      step(m, dt) {
        if (!m.sprayLeft) return;
        m.sprayWait -= dt;
        while (m.sprayLeft && m.sprayWait <= 0) {
          m.sprayWait += m.sprayGap;
          for (const side of m.sprayLeft) {
            const n = Math.min(SPRAY_WAVE, side.n);
            if (n) this.fan(m, side.dir, n, m.sprayWave);
            side.n -= n;
          }
          m.sprayWave += 1;
          m.scene.fx.sound('shot');
          if (m.sprayLeft.every((side) => !side.n)) { m.sprayLeft = null; m.busy = false; this.tell(m); }
        }
      },
      /**
       * Веер в сторону dir: середина — на ближнего бойца с той стороны (с
       * поправкой на падение), нет такого — 25° вверх; лучи через 11°. Каждая
       * волна очереди (wave) чуть повёрнута: щелей между лучами не остаётся.
       */
      fan(m, dir, n, wave) {
        const s = m.scene;
        const x0 = m.x + dir * (m.def.w / 2 + 12), y0 = m.top + 20;
        let t = null, bd = Infinity;
        for (const w of s.worms) {
          if (!w.alive || Math.sign(w.x - m.x) !== dir) continue;
          const d = Math.hypot(w.x - x0, w.centerY - y0);
          if (d < bd) { bd = d; t = w; }
        }
        let mid = (-25 * Math.PI) / 180;   // угол над горизонтом (вверх — минус)
        if (t) {
          const dx = Math.abs(t.x - x0), dy = t.centerY - y0;
          const time = Math.hypot(dx, dy) / SPRAY_SPEED;
          const drop = 0.5 * CFG.GRAVITY * SPRAY_GRAVITY * time * time;
          mid = Math.atan2(dy - drop, dx);
        }
        const step = (11 * Math.PI) / 180;
        for (let i = 0; i < n; i++) {
          const a = mid + (i - (n - 1) / 2) * step + ((wave * 4) % 11 - (wave ? 5 : 0)) * (Math.PI / 180);
          const p = new Projectile(s, x0, y0, dir * SPRAY_SPEED * Math.cos(a), SPRAY_SPEED * Math.sin(a), SPRAY, null);
          s.projectiles.push(p);
        }
        m.facing = dir;
      },
    },
  };
}
