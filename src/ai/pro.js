import { CFG } from '../config.js';
import { WEAPONS } from '../weapons/index.js';
import { LUNGE } from '../weapons/instant.js';
import { ARM_DIST } from '../entities/Projectile.js';
import { kindOf } from './levels.js';
import { SCORE } from './scoring.js';

/**
 * «Профи» — сильнейший соперник (BOT_LEVELS.pro, level.pro). Остальные уровни
 * довольствуются первым приличным выстрелом с места; этот ищет лучший ход:
 *
 *   — примеряет весь арсенал по всем врагам с каждой точки, куда дойдёт или
 *     подтянется тросом: сперва грубо, лучшие точки — начисто (proSteps);
 *   — видит, куда взрыв отбросит врага: в воду — это добивание, с обрыва —
 *     урон падения (proShove; считает физика самого бойца, proFate);
 *   — помнит про потоп: после первой гибели вода каждый ход поднимается, а
 *     боец ходит раз в два-четыре хода. Место в конце хода оценивает proStay
 *     (дотянет ли сюда вода, видно ли врагам, столкнут ли), первое добивание —
 *     proDeluge (кто утонет следом — свои или чужие);
 *   — жмёт на спуск ровно (levels.js: промаха нет; Bot._charge), а после
 *     выстрела уходит на лучшее место: ногами или тросом, если остался (proLeave).
 *
 * Экспорт: proMethods — методы Bot.prototype (Bot.js, mixin), PRO — веса. Кто
 * зовёт: decideSteps — proSteps, scoreImpacts — proHit, proShove и proDeluge,
 * отход после выстрела (Bot.update) — proLeave. Играет им только соперник в
 * дуэли (net/duel.js RELAY_AI, k = 5), в меню и кампаниях его нет.
 *
 * Замер на «Островках», 2 на 2, поровну за обе стороны: против «Аса» — около
 * 85% побед (урон за ход 41 против 31), против «Снайпера» и «Бойца» — 90%.
 *
 * Подводные камни: всё — по живому состоянию сцены и без случайности, сцену не
 * трогает: боец для прикидки — тень (Object.create), воронка — тень земли.
 * proFate дорог (до 2 мс), поэтому ответы помнит до конца раздумья (_fates).
 */

/** Докуда идти ногами и где примеряться, px. */
const REACH = 210, MARKS = [30, 60, 90, 120, 150, 180, 210];
/** Сетка грубого прохода по точкам (вместо level.coarse и refine) и сколько точек считать начисто. */
const ROUGH = { coarse: 9, refine: 1 }, FINALISTS = 3;
/** Дольше этого новые места не примеряет, мс (слабый телефон): берёт лучшее из просмотренных. */
const THINK_MAX = 4000;
/** Сколько мс за кадр выбирает, куда уйти после выстрела. */
const LOOK_MS = 12;
/** Толчок слабее этой доли не считаем; обычный толчок от попадания, px/с (proShaky). */
const WEAK = 0.12, PUSH = { x: 230, y: -190 };

/** Веса, в очках оценки (как урон): меньше — лучше. */
export const PRO = {
  WALK: 3, HOOK: 5,          // ради чего сходить с места: ногами, тросом
  DROWNS: 90, NEAR: 5,       // утонет, не дождавшись своего хода; каждая ступень воды ближе запаса SPARE
  SPARE: 4,
  SOON: 0.35, LATER: 0.6,    // насколько верим в скорый потоп, пока все живы: в первые ходы и дальше
  SEEN: 9, ROOF: 4,          // место на виду у врага; под навесом
  SHOVED: 30, DROP: 0.3,     // обычное попадание столкнёт отсюда под воду; доля урона от падения
  KILL: 45, WIN: 150,        // добивание; враги кончились
  THREAT: 0.7,               // доля урона, которым враг ответит с нынешнего места (proThreat)
};

const none = () => {};

/** Земля с уже вырванной воронкой: только то, что спрашивает физика бойца. */
function holed(t, x, y, r) {
  const g = Object.create(t), rr = r * r;
  g.solidInRow = (x0, x1, yy) => g.solidInRect(x0, yy, x1, yy);
  g.solidInRect = (x0, y0, x1, y1) => {
    const ax = Math.max(0, x0 | 0), bx = Math.min(t.width - 1, x1 | 0);
    const ay = Math.max(0, y0 | 0), by = Math.min(t.height - 1, y1 | 0);
    for (let j = ay; j <= by; j++) {
      const row = j * t.width, dy = (j - y) * (j - y);
      for (let i = ax; i <= bx; i++) if (t.solid[row + i] === 1 && (i - x) * (i - x) + dy > rr) return true;
    }
    return false;
  };
  return g;
}

export const proMethods = {
  /**
   * План хода профи или null — ниоткуда никого не задеть: тогда думает общий
   * decideSteps (подобраться тросом, телепорт, окопаться).
   */
  * proSteps(worm, allowMove) {
    this._fates = new Map();
    this._ropes = new Map();
    this._shaky = new Map();
    this.grid = null;                                        // прошлое раздумье могли оборвать на грубой сетке
    const late = performance.now() + THINK_MAX;
    const risk = (x, y) => this.scene.battleAffix?.danger(x, y) ?? 0;
    const x0 = worm.x, y0 = worm.y, hooks = !this.noHook && this.scene.canHook?.() ? this.scene.hooksLeft : 0;
    // Ход — это выстрел и место, где он кончится; нет выстрела — остаётся место
    const worth = (shot) => (shot && shot.score < SCORE.BASE ? shot.score : SCORE.BASE + 5);
    this._ropesLeft = hooks;
    const here = yield* this.proShot(worm);
    let best = { shot: worth(here) < SCORE.BASE ? here : null, s: worth(here) + risk(x0, y0) + this.proEnd(worm, hooks) };
    if (allowMove) {
      const walk = Number.isFinite(this.scene.walkLeft) ? this.scene.walkLeft : REACH;
      const spots = this.noWalk || walk < 30 ? [] : this.walkableSpots(worm, Math.min(REACH, walk), MARKS)
        .map((p) => ({ x: p.x, y: p.y, gain: PRO.WALK, left: hooks, to: { moveTo: p.x } }));
      if (hooks > 0) {
        for (const h of this.proRopes(worm)) spots.push({ x: h.end.x, y: h.end.y, gain: PRO.HOOK, left: hooks - 1, to: { hookTo: h.anchor } });
      }
      const seen = [];
      this.grid = ROUGH;
      for (const p of spots) {
        if (performance.now() > late) break;
        worm.x = p.x; worm.y = p.y; this._ropesLeft = p.left;
        const shot = yield* this.proShot(worm);
        const place = risk(p.x, p.y) + p.gain + this.proEnd(worm, p.left);
        seen.push({ ...p, place, s: worth(shot) + place });
      }
      this.grid = null;
      seen.sort((a, b) => a.s - b.s);
      for (const p of seen.slice(0, FINALISTS)) {
        worm.x = p.x; worm.y = p.y; this._ropesLeft = p.left;
        const shot = yield* this.proShot(worm);
        const s = worth(shot) + p.place;
        if (s < best.s) best = { shot: worth(shot) < SCORE.BASE ? shot : null, s, to: p.to };
      }
      worm.x = x0; worm.y = y0;
    }
    return best.shot || best.to ? { ...this.withError(best.shot), ...best.to } : null;
  },

  /** hookSpots отсюда — с памятью на одно раздумье: лучей много, а спрашивают их часто. */
  proRopes(worm) {
    const key = `${Math.round(worm.x)},${Math.round(worm.y)}`, memo = (this._ropes ??= new Map());
    if (!memo.has(key)) memo.set(key, this.hookSpots(worm, true));
    return memo.get(key);
  },

  /** Где лучше всего кончить ход, стоя сейчас здесь: тут же или там, куда ещё подтянет трос. flooding — вода уже пошла. */
  proEnd(worm, hooks, flooding = false) {
    let c = this.proStay(worm, worm.x, worm.y, flooding);
    if (hooks > 0) for (const h of this.proRopes(worm)) c = Math.min(c, this.proStay(worm, h.end.x, h.end.y, flooding) + 1);
    return c;
  },

  /** Чем плохо встретить чужие ходы в точке (x, y): вода, взгляды врагов, край, мины. В очках оценки. */
  proStay(worm, x, y, flooding = false) {
    const s = this.scene, flood = s.rules?.flood;
    let c = (s.battleAffix?.danger(x, y) ?? 0);
    let deep = CFG.DROWN_Y, sooner = 0;                     // где будет вода к его следующему ходу и насколько в это верим
    if (flood) {
      const dead = s.worms.some((w) => !w.alive), turn = s.turn.turnNumber;
      const sure = flooding || (s.floodLevel ?? 0) > 0 || (flood.death && dead) || turn >= flood.after - 2;
      const p = sure ? 1 : (turn < 3 ? PRO.SOON : PRO.LATER);
      // Боец снова сходит через круг: команды по очереди, в команде — по одному
      const wait = s.match.teams.length * s.worms.filter((w) => w.alive && w.team === worm.team).length;
      const steps = (CFG.DROWN_Y - y) / flood.step;           // сколько подъёмов воды до ног
      deep -= wait * flood.step;
      sooner = p;
      if (steps < wait) c += PRO.DROWNS * p;
      c += Math.max(0, wait + PRO.SPARE - steps) * PRO.NEAR * p;
    }
    for (const f of this.foes(worm).slice(0, 4)) if (!s.terrain.raycast(f.x, f.centerY - 4, x, y - 14).hit) c += PRO.SEEN;
    if (s.terrain.raycast(x, y - 24, x, y - 170).hit) c -= PRO.ROOF;
    for (const f of this.proShaky(worm, x, y)) {
      c += f.gone ? PRO.SHOVED : f.fall * PRO.DROP + (f.y > deep && y <= deep ? PRO.SHOVED * sooner : 0);
    }
    for (const w of s.worms) if (w !== worm && w.alive && this.isOwn(w, worm) && Math.hypot(w.x - x, w.y - y) < 70) c += PRO.SEEN;
    for (const m of s.mines ?? []) if (m.alive !== false && Math.hypot(m.x - x, m.y - y) < 90) c += PRO.DROWNS / 2;
    return c;
  },

  /** Насколько шаткое место: куда улетит от обычного попадания слева и справа. */
  proShaky(worm, x, y) {
    const key = `${Math.round(x / 6)},${Math.round(y / 6)}`, memo = (this._shaky ??= new Map());
    if (memo.has(key)) return memo.get(key);
    const at = Object.create(worm, { x: { value: x, writable: true }, y: { value: y, writable: true } });
    const out = [-1, 1].map((dir) => this.proFly(at, dir * PUSH.x, PUSH.y, worm.terrain));
    memo.set(key, out);
    return out;
  },

  /**
   * После выстрела (_afterShot, отход тактики): уйти на лучшее место — тросом,
   * пока он есть, потом ногами. true — ещё занят, false — пора кончать ход.
   */
  proLeave(worm, walkDt) {
    if (worm.zip || (!worm.grounded && !worm.hang)) return true;
    if (this.coverTo != null && Math.abs(this.coverTo - worm.x) > 3 && worm.grounded && worm.walk(this.coverTo > worm.x ? 1 : -1, walkDt)) return true;
    if (!this.looking) {
      if (this.leaving >= 3) return false;
      this.leaving = (this.leaving ?? 0) + 1;
      this.coverTo = null;
      this._ropes = this._shaky = null;                      // взрыв мог сменить землю
      this.looking = this.proLook(worm);
    }
    // По LOOK_MS за кадр, как и раздумье (Bot._tickPlan)
    const until = performance.now() + LOOK_MS;
    let r;
    do r = this.looking.next(); while (!r.done && performance.now() < until);
    if (!r.done) return true;
    this.looking = null;
    if (r.value.at) return this.scene.tryHook(r.value.at.x, r.value.at.y);
    if (!r.value.walk) return false;
    this.coverTo = r.value.x;
    return true;
  },

  /** Лучшее место, чтобы встретить чужой ход: остаться, трос или ноги. По кусочкам. */
  * proLook(worm) {
    const all = [{ x: worm.x, y: worm.y, c: 0 }];
    if (this.scene.canHook?.()) for (const h of this.proRopes(worm)) all.push({ x: h.end.x, y: h.end.y, c: 1, at: h.anchor });
    if (worm.grounded) for (const p of this.walkableSpots(worm, 120, [30, 60, 90, 120])) all.push({ ...p, c: 0, walk: true });
    for (const p of all) { p.c += this.proStay(worm, p.x, p.y); yield; }
    const near = all.sort((a, b) => a.c - b.c).slice(0, 6);
    for (const p of near) { p.c += PRO.THREAT * this.proThreat(worm, p.x, p.y); yield; }
    return near.reduce((best, p) => (p.c < best.c ? p : best));
  },

  /** Каким уроном ответят враги, если встретить их ход в точке (x, y): лучший выстрел базукой с их нынешних мест. */
  proThreat(worm, x, y) {
    const at = { x: worm.x, y: worm.y }, bazooka = WEAPONS.findIndex((w) => w.id === 'bazooka');
    let most = 0;
    worm.x = x; worm.y = y;
    this.grid = ROUGH;
    this._proj = WEAPONS[bazooka].projectile;
    this._asFoe = true;
    try {
      for (const f of this.foes(worm).slice(0, 2)) {
        const shot = this.solve(f, worm, bazooka);
        if (shot) most = Math.max(most, SCORE.BASE - shot.score);
      }
    } finally { worm.x = at.x; worm.y = at.y; this.grid = null; this._asFoe = false; }
    return most;
  },

  /**
   * Поправка за добивание killed: кончились враги — победа; первая гибель
   * пускает воду, и до своего хода могут не дожить остальные — и враги, и свои.
   */
  proDeluge(killed, me) {
    if (this._asFoe) return 0;
    const s = this.scene, flood = s.rules?.flood;
    const rest = s.worms.filter((w) => w.alive && !killed.includes(w) && !this.isOwn(w, me));
    if (!rest.length) return -PRO.WIN;
    if (!flood?.death || (s.floodLevel ?? 0) > 0 || s.worms.some((w) => !w.alive)) return 0;
    const cost = (w) => w.health + PRO.KILL, under = (y, turns) => y > CFG.DROWN_Y - flood.step * turns;
    const mates = s.worms.filter((w) => w.alive && w !== me && this.isOwn(w, me));
    let c = 0;
    for (const w of rest) if (under(w.y, 1)) c -= cost(w);
    // Товарищ сходит через ход — если доживёт; а мне ещё уходить, пока есть трос
    const lost = mates.filter((w) => under(w.y, 2));
    const top = Math.min(me.y, ...((this._ropesLeft ?? 0) > 0 ? this.proRopes(me).map((h) => h.end.y) : []));
    if (under(top, mates.length > lost.length ? 4 : 2)) lost.push(me);
    for (const w of lost) c += cost(w);
    return lost.length > mates.length ? c + PRO.WIN : c;
  },

  /** Лучший выстрел с этой точки: весь арсенал по всем врагам. */
  * proShot(worm) {
    let best = null;
    for (const target of this.foes(worm).slice(0, 4)) {
      const ctx = this.situation(worm, target);
      for (const wi of this.weaponChoices()) {
        if (!this.proCan(WEAPONS[wi], ctx)) continue;
        this._proj = kindOf(WEAPONS[wi]) === 'beam' ? null : WEAPONS[wi].projectile;
        const shot = this.solve(worm, target, wi);
        yield;
        if (!shot || (best && shot.score >= SCORE.BASE && this._sparesAmmo(WEAPONS[wi]))) continue;
        if (!best || shot.score < best.score) best = shot;
      }
    }
    return best;
  },

  /** Достанет ли ствол в принципе — дешёвая проверка до решателя. */
  proCan(w, ctx) {
    switch (kindOf(w)) {
      case 'beam': return ctx.los && ctx.dist < w.range;
      case 'bat': return ctx.dist < w.range + LUNGE;
      case 'placed': return ctx.dist < 130;
      case 'chain': case 'voodoo': return ctx.los && ctx.dist < w.range;
      case 'air': return ctx.openSky;
      case 'teleport': return false;
      default: return true;
    }
  },

  /** Множитель тактики — как Projectile._blastMul: невзведённая 0.3, прямое 1.4, фитиль, липучка и овца — 1. */
  proMul(r, me) {
    const p = this._proj;
    if (!this.scene.tactics || !me || !p || p.fuse > 0 || p.sticky || p.walker || p.armless) return 1;
    if (Math.hypot(r.x - me.x, r.y - me.centerY) < ARM_DIST + 10) return 0.3;
    return r.kind === 'worm' ? 1.4 : 1;
  },

  /** Урон взрыва r бойцу w — ровно как в бою (game/combat.js _blastWorms). */
  proHit(r, w, ex, me) {
    const f = 1 - Math.hypot(r.x - w.x, r.y - w.centerY) / ex.damageRadius;
    if (f <= 0) return 0;
    let dmg = Math.round(ex.damage * f * this.proMul(r, me));
    if (this.scene.battleAffix) dmg = this.scene.battleAffix.blastDamage(dmg, w, me, true);
    return w.guard ? dmg * 0.5 : dmg;
  },

  /**
   * К урону взрывов got добавить толчок: улетел в воду или за край — весь
   * запас здоровья, упал с высоты — урон падения.
   */
  proShove(got, impacts, ex, me) {
    if (!(ex.knockback > 0) || ex.pull) return;
    for (const [w, dmg] of got) {
      if (w.monster || typeof w.applyImpulse !== 'function' || dmg >= w.health) continue;
      // Из пачки взрывов (пчёлы, дробь) — самый сильный толчок: они не разом
      let ix = 0, iy = 0, hole = null, top = WEAK;
      for (const r of impacts) {
        if (!r || r.kind === 'out') continue;
        const dx = w.x - r.x, dy = w.centerY - r.y, d = Math.hypot(dx, dy);
        const f = 1 - d / ex.damageRadius;
        if (f < top) continue;
        top = f;
        // Как в game/combat.js _blastWorms: отброс в тактике слабее, невзведённая ракета еле толкает
        const k = ex.knockback * f * (this.scene.tactics ? 0.7 : 1) * Math.min(1, this.proMul(r, me));
        ix = d < 1 ? 0 : (dx / d) * k;
        iy = (d < 1 ? -1 : dy / d) * k - 70 * k / ex.knockback;
        hole = r;
      }
      if (!hole) continue;
      const fate = this.proFate(w, ix, iy, hole, ex.radius);
      // Потоп уже идёт — утонет и тот, кто останется ниже следующей воды
      const deep = CFG.DROWN_Y - ((this.scene.floodLevel ?? 0) > 0 ? this.scene.rules.flood.step : 0);
      got.set(w, fate.gone || fate.y > deep ? Math.max(dmg, w.health) : dmg + fate.fall);
    }
  },

  /** Куда улетит боец от толчка: { gone — утонет, fall — урон падения, y — где встанет }. */
  proFate(w, ix, iy, hole, radius) {
    const memo = (this._fates ??= new Map());
    const key = [this.scene.worms.indexOf(w), w.x, w.y, ix / 16, iy / 16, hole.x / 8, hole.y / 8, radius].map(Math.round).join();
    if (memo.has(key)) return memo.get(key);
    const out = this.proFly(w, ix, iy, radius > 0 ? holed(w.terrain, hole.x, hole.y, radius) : w.terrain);
    memo.set(key, out);
    return out;
  },

  /** Полёт тени бойца w от толчка по земле terrain — физика самого Worm. */
  proFly(w, ix, iy, terrain) {
    const g = Object.create(w);
    Object.assign(g, {
      scene: { rules: this.scene.rules, fx: null }, bubble: null, terrain, grounded: true, hang: null, zip: null, vx: 0, vy: 0,
      _syncView: none, foldChute: none, _chuteView: none, hurt: 0,
      damage(n) { this.hurt += n; },
      _drown() { this.alive = false; },
    });
    g.applyImpulse(ix, iy);
    for (let i = 0; i < 260 && g.alive && !(g.grounded && !g.vx); i++) g.update(1 / 60);
    return { gone: !g.alive || g.y > CFG.DROWN_Y, fall: g.hurt, y: g.y };
  },
};
