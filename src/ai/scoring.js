import { ClusterWeapon, MagnetWeapon, GasWeapon } from '../weapons/Weapon.js';
import { BeaconWeapon, IceWeapon } from '../weapons/novel.js';
import { ARM_DIST } from '../entities/Projectile.js';
import { storyTargets } from '../core/storyTargets.js';
import { PRO } from './pro.js';

/**
 * Оценка выстрела ботом: во что обходится исход полёта. Меньше — лучше.
 *
 * Экспорты: SCORE (шкала), scoringMethods — методы, которые Bot.js кладёт
 * на Bot.prototype (scoreShot, foesWith, scoreImpacts, scoreBoomerang,
 * scoreMine). Оценки магнита, маяка, газа, пчёл и ледышки — в special.js,
 * scoreShot только разводит по ним. this — экземпляр Bot: нужны this.scene и this.level.
 *
 * Шкала (на неё рассчитаны пороги в Bot.decide/bestShot/secondShot/
 * worthTrying — 12, 14, 30, 40, 60, 110, 150 — и в teleportShot):
 *   ~50  — промах рядом (ничего не задели — растёт с расстоянием до цели);
 *   ~0   — прямое попадание базукой;
 *   < 0  — сильнее базуки или сразу по нескольким;
 *   4000 — попал в своего; 5000 — снаряд ушёл за край мира или ничего не задел.
 * Менять числа — значит менять силу бота (docs/ascent-curve.md перемерять).
 */
export const SCORE = {
  BASE: 50,         // оценка без урона: от неё вычитается ожидаемый урон
  KILL: 20,         // премия за добивание
  OWN_HIT: 4000,    // прямое попадание в своего
  OUT: 5000,        // за край мира / ни одного взрыва
};

export const scoringMethods = {
  /**
   * Оценка результата полёта (simulateFlight): прямое попадание, сплит,
   * бумеранг, мина или взрыв в точке. На близких попаданиях шкала та же, что
   * у прежней «дистанции до цели»: пороги в decide рассчитаны на неё.
   */
  scoreShot(res, target, self, weapon) {
    if (res.kind === 'out') return SCORE.OUT;
    if (res.kind === 'worm' && this.isOwn(res.worm, self)) return SCORE.OWN_HIT;
    if (res.kind === 'split') return this.scoreImpacts(res.parts, target, self, weapon.projectile.split.explosion);
    if (res.kind === 'boomerang') return this.scoreBoomerang(res, target, self, weapon);
    if (res.kind === 'mine') return this.scoreMine(res, target, self, weapon);
    // Оружие, у которого главное — не взрыв в точке (ai/special.js)
    if (weapon instanceof MagnetWeapon) return this.scoreMagnet(res, target, self, weapon);
    if (weapon instanceof BeaconWeapon) return this.scoreBeacon(res, target, self, weapon);
    if (weapon instanceof GasWeapon) return this.scoreGas(res, target, self, weapon);
    if (weapon instanceof ClusterWeapon && weapon.bombletWeapon.projectile.homing) return this.scoreBees(res, target, self, weapon);
    // Снежный ком бьёт тем сильнее, чем дольше летел и катился
    let score = this.scoreImpacts([res], target, self, weapon.blastAt ? weapon.blastAt(res.time) : weapon.explosion);
    // Ледышка: к щелчку взрыва — цена пропущенного хода замёрзших
    if (weapon instanceof IceWeapon) {
      const ice = this.scoreFreeze(res, self, weapon);
      return ice < 0 ? Math.min(score, SCORE.BASE) + ice : score + ice;
    }
    // Бур прошивает и свой пол: взрыв под своим бойцом — значит, яма у него
    // под ногами и падение (по замеру боёв бот-бот — до 55 себе за выстрел)
    if (weapon.projectile.pierceTimes > 1) {
      for (const w of this.scene.worms) {
        if (!w.alive || !this.isOwn(w, self)) continue;
        if (Math.abs(res.x - w.x) < 34 && res.y > w.y - 6) score += this.level.selfRisk * 3;
      }
    }
    // Перчик: вокруг взрыва горит земля — ожог стоящим рядом (раз за ход;
    // в полторы цены: жжёт и следующий ход, если не уйдёт)
    if (weapon.flames) {
      const f = weapon.flames;
      const reach = ((f.patches - 1) / 2) * f.step + f.r + 10;
      for (const w of this.foesWith(self, target)) {
        if (Math.abs(res.x - w.x) < reach && Math.abs(res.y - w.y) < 50) score -= f.damage * 1.5;
      }
      for (const w of this.scene.worms) {
        if (!w.alive || !this.isOwn(w, self)) continue;
        if (Math.abs(res.x - w.x) < reach && Math.abs(res.y - w.y) < 50) score += this.level.selfRisk * 2;
      }
    }
    // Кассета: бомблеты сыплются веером вокруг точки разрыва
    if (weapon instanceof ClusterWeapon) {
      const b = weapon.bombletWeapon.explosion;
      for (const w of this.foesWith(self, target)) {
        const d = Math.hypot(res.x - w.x, res.y - w.centerY);
        score -= Math.min(w.health ?? 100, weapon.clusterCount * b.damage * 0.3) * Math.max(0, 1 - d / 120);
      }
      for (const w of this.scene.worms) {
        if (!w.alive || !this.isOwn(w, self)) continue;
        const d = Math.hypot(res.x - w.x, res.y - w.centerY);
        if (d < 120) score += (1 - d / 120) * this.level.selfRisk * 4;
      }
    }
    return score;
  },

  /** Враги плюс сама цель, если она не боец (монстр в бою с боссом — SimBot). */
  foesWith(self, target) {
    const out = this.scene.worms.filter((w) => w.alive && (!self || !this.isOwn(w, self)));
    if (target && !out.includes(target)) out.push(target);
    return out;
  },

  /**
   * Сумма по взрывам: ожидаемый урон чужим (не больше их здоровья, с
   * премией за добивание) против урона своим. Ничего не задели — оценка
   * растёт с расстоянием до цели, чтобы перебору было куда сходиться.
   * placer — кто кладёт заряд под ноги: он уходит, его не считаем.
   */
  scoreImpacts(impacts, target, self, ex, placer = null) {
    const me = self ?? placer;
    const foes = this.foesWith(me, target);
    const story = storyTargets(this.scene);
    const got = new Map();
    let miss = Infinity;
    let any = false;
    for (const r of impacts) {
      if (!r || r.kind === 'out') continue;
      any = true;
      for (const w of foes) {
        if (w.monster && story.includes(w.monster)) {
          // В бою урон монстру берётся с учётом его размера, но без
          // бонуса прямого попадания по бойцу и без штрафа за взведение.
          const d = Math.max(0, Math.hypot(r.x - w.x, r.y - w.centerY) - w.monster.def.w / 4);
          if (w === target) miss = Math.min(miss, d + (r.kind === 'water' ? 300 : 0));
          if (d < ex.damageRadius) got.set(w, (got.get(w) ?? 0) + Math.round(ex.damage * (1 - d / ex.damageRadius)));
          continue;
        }
        const direct = r.kind === 'worm' && r.worm === w;
        const d = direct ? 0 : Math.hypot(r.x - w.x, r.y - w.centerY);
        if (w === target) miss = Math.min(miss, d + (r.kind === 'water' ? 300 : 0));
        if (this.level.pro) { got.set(w, (got.get(w) ?? 0) + this.proHit(r, w, ex, me)); continue; }
        if (d >= ex.damageRadius) continue;
        // Тактика: вплотную ракета не взводится, прямое — сильнее, окопавшемуся вдвое меньше
        let mul = 1;
        if (this.scene.tactics && me && !placer) {
          if (Math.hypot(r.x - me.x, r.y - me.centerY) < ARM_DIST + 10) mul = 0.3;
          else if (direct) mul = 1.4;
        }
        if (w.guard) mul *= 0.5;
        got.set(w, (got.get(w) ?? 0) + ex.damage * (1 - d / ex.damageRadius) * mul);
      }
    }
    if (!any) return SCORE.OUT;
    if (this.level.pro) this.proShove(got, impacts, ex, me);
    const kill = this.level.pro ? PRO.KILL : SCORE.KILL;
    let gain = 0;
    for (const [w, dmg] of got) {
      const hp = Math.max(1, (w.monster && story.includes(w.monster) ? w.monster.hp : w.health) ?? 100);
      gain += Math.min(dmg, hp) + (dmg >= hp ? kill : 0);
    }
    if (this.level.pro && me) {
      const killed = [...got].filter(([w, dmg]) => !w.monster && dmg >= w.health).map(([w]) => w);
      if (killed.length) gain -= this.proDeluge(killed, me);
    }
    let score = SCORE.BASE - gain;
    if (!gain) score += Math.max(0, miss - ex.damageRadius);
    // Самоподрыв: попадание рядом со своими хуже промаха. Святая своих не
    // ранит (ex.spareOwn) — ей и рядом со своими можно
    if (ex.spareOwn) return score;
    const R = ex.damageRadius;
    const k = this.level.selfRisk * 10 * Math.max(0.5, ex.damage / 45);
    for (const w of this.scene.worms) {
      if (!w.alive || !me || !this.isOwn(w, me) || w === placer) continue;
      if (this.scene.raid && w !== me) continue;      // в пати взрыв друга не ранит
      for (const r of impacts) {
        if (!r || r.kind === 'out') continue;
        const d = Math.hypot(r.x - w.x, r.y - w.centerY);
        if (d < R) score += (1 - d / R) * k;
      }
    }
    return score;
  },

  /**
   * Бумеранг: урон каждому, кого задел на пути туда и обратно. Обратный
   * удар — в треть цены: первый удар отбрасывает цель, и на обратном пути
   * бумеранг чаще всего проходит мимо.
   */
  scoreBoomerang(res, target, self, weapon) {
    const wp = weapon.projectile;
    const dmg = wp.hitDamage || 25;
    const got = new Map();
    const struck = new Set();
    let selfPen = 0;
    for (const h of res.hits) {
      if (this.isOwn(h.worm, self)) { selfPen += this.level.selfRisk * 4; continue; }
      // Обратный путь бьёт сильнее (backMul); второй удар по тому же — в треть цены:
      // первый его отбросил, и обратно бумеранг может пройти мимо
      const d0 = h.back ? dmg * (wp.backMul ?? 1) : dmg;
      const d = struck.has(h.worm) ? d0 / 3 : d0;
      struck.add(h.worm);
      got.set(h.worm, (got.get(h.worm) ?? 0) + d);
    }
    let gain = 0;
    for (const [w, d] of got) gain += Math.min(d, w.health) + (d >= w.health ? SCORE.KILL : 0);
    // Никого не задел — бросок впустую: раньше оценка «промах» (110) делала
    // бумеранг запасным выбором бота, и 99% его бросков были пустыми
    if (!gain) return SCORE.OUT;
    // Вернулся в руки — патрон цел: бросок почти даром
    return SCORE.BASE - gain + selfPen - (res.caught ? this.ammoCost(weapon) : 0);
  },

  /**
   * Магнитная мина: легла — взводится и ползёт к врагу, если тот ближе
   * 190 px. Урон отложенный и не наверняка, поэтому ценится в полцены.
   */
  scoreMine(res, target, self, weapon) {
    const ex = weapon.explosion;
    let gain = 0;
    let miss = Infinity;
    for (const w of this.foesWith(self, target)) {
      const dx = Math.abs(w.x - res.x), dy = Math.abs(w.y - res.y);
      if (w === target) miss = Math.min(miss, Math.hypot(dx, dy));
      if (dy > 40 || dx > 180) continue;
      gain += Math.min(w.health ?? 100, ex.damage) * 0.6 * (1 - dx / 260);
    }
    let score = SCORE.BASE - gain;
    if (!gain) score += Math.max(0, miss - 60);
    for (const w of this.scene.worms) {
      if (!w.alive || !this.isOwn(w, self)) continue;
      const d = Math.hypot(res.x - w.x, res.y - w.y);
      if (d < 200) score += (1 - d / 200) * this.level.selfRisk * 6;
    }
    return score;
  },
};
