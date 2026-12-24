import { Projectile } from '../entities/Projectile.js';
import { Mine } from '../entities/Mine.js';
import { Crate } from '../entities/Crate.js';
import { Spring } from '../entities/Spring.js';
import { GasCloud } from '../entities/Gas.js';
import { FirePatch } from '../entities/Fire.js';
import { WEAPONS, WEAPONS_BY_ID } from '../weapons/index.js';
import { RAID_SHOTS } from '../weapons/raidShots.js';
import { KO_ROUNDS, unpackMem } from '../core/raid.js';
import { voice } from '../audio/Voice.js';
import { WF, HANG_SHIFT, HANGS, ST, POSES } from './track.js';
import { TAPS, VOICES } from './trackRec.js';

/**
 * Показ чужого хода по записи (TrackPlayer): зритель проигрывает трек
 * ходившего (net/track.js) как видео и сам ничего не считает.
 *
 * Пока показ идёт (scene.trackShow), GameScene.update не двигает бойцов,
 * снаряды, мины, ящики и батуты — их ставит показ: позиции — по прямой
 * между кадрами, по часам (performance.now), а не по кадрам сцены: на
 * слабом телефоне длинный кадр просто перескакивает дальше. События
 * кадра (воронки, цифры урона, взрывы, выкрики, звук) срабатывают в его
 * миг, даже если кадр перескочен; перед ними бойцы встают ровно на места
 * кадра. Снаряды — «призраки» (Projectile с ghost, без физики) в
 * scene.projectiles: их видят камера, метки за краем и взгляд бойцов.
 *
 * Как у показа приказом (protocol.applyCommand): scene.replaying поднят
 * (гибели нет, счётчики зрителя не трогаются), земля — под точкой отката
 * (Terrain.checkpoint); гибель — вид в её миг (Worm._downInShow без своей
 * воронки: она в записи), kill — по снимку. Снимок в конце (applyState)
 * откатывает землю, режет воронки снимка и ставит всех по местам — после
 * трека это те же места и те же дыры, скачка нет.
 *
 * Два режима:
 *   • дуэль (load): запись целиком; затишья короче maxGap, дорога до
 *     выстрела — не дольше maxWalk (соперник мог думать минуту), выстрел и
 *     всё после — в настоящем темпе; done/finished — конец;
 *   • живой бой (push/end): куски по сети (net/playback.js TrackStream),
 *     показ отстаёт от последнего кадра на запас (40–300 мс, растёт, когда
 *     кусок опоздал) — на неровную сеть; отстал больше — догоняет быстрее;
 *     кадр затишья — перескок.
 *     end(t, cb) — пришёл снимок: доиграть до t и отдать cb (не дольше
 *     END_WAIT, если кусок потерялся).
 *
 * Кто зовёт: сцена (game/track.js: playTrack, trackStop, _tickTrack),
 * net/playback.js, net/duel.js (через сцену).
 *
 * Подводные камни: запись пришла от другого клиента — методы зовутся
 * только из белого списка TAPS (trackRec.js), числа проверяются; мины,
 * ящики, батуты, газ и огонь — настоящие объекты сцены (опорный кадр берёт уже
 * стоящие, лишние убирает), после stop() их пересобирает снимок.
 */

/**
 * Живой бой: запас показа от последнего кадра, мс — от LAG_MIN; показ
 * упёрся в последний кадр, а соперник двигался (кусок опоздал) — запас
 * растёт до LAG_MAX, потом тает. Ждать конца после снимка — не дольше END_WAIT.
 */
const LAG_MIN = 40;
const LAG_MAX = 300;
const END_WAIT = 3000;
/** Между кадрами дальше этого — не тянуть, а ждать и тянуть только хвост (мс). */
const MAX_LERP = 300;
/** Скачок дальше этого за кадр — телепорт, не тянуть (px). */
const JUMP = 120;

let BY_ID = null;
/** Оружие снаряда по id — и подснаряды (бомблет, осколок, пчела, поле магнита). */
function weaponById(id) {
  if (!BY_ID) {
    BY_ID = new Map();
    const add = (w) => {
      if (!w?.projectile || !w.id || BY_ID.has(w.id)) return;
      BY_ID.set(w.id, w);
      for (const v of Object.values(w)) if (v?.projectile) add(v);
      add(w.projectile.split);
    };
    WEAPONS.forEach(add);
    Object.values(RAID_SHOTS).forEach(add);     // снаряды боссов пати
  }
  return BY_ID.get(id) ?? WEAPONS[0];
}

const LISTS = { m: 'mines', c: 'crates', s: 'springs', g: 'gas', f: 'fire', o: 'monsters' };

export class TrackPlayer {
  /** @param opts.live — живой бой; opts.turn — чей ход (номер) */
  constructor(scene, { live = false, turn = 0 } = {}) {
    this.scene = scene;
    this.live = live;
    this.turn = turn;
    this.frames = [];
    this.st = null;         // дуэль: время показа каждого кадра
    this.i = -1;            // последний показанный кадр
    this.c = 0;             // часы показа (дуэль — время показа, живой — время записи)
    this.objs = new Map();  // id тела записи → объект сцены
    this.active = true;
    this.done = false;
    this.endT = null;
    this.onEnd = null;
    this.recvAt = 0;
    this.lag = LAG_MIN;
    this.lastNow = performance.now();
    this._h = null;
    this.finished = new Promise((r) => { this._resolve = r; });
    // Показ: гибели нет, счётчики молчат, земля — под точкой отката
    if (!scene.replaying) scene.replayId = (scene.replayId ?? 0) + 1;
    scene.replaying = true;
    scene.terrain.checkpoint?.();
    scene.followMove?.(null);
    // Что летит — приходит записью; своё у зрителя здесь лишнее
    for (const p of scene.projectiles) p.destroy();
    scene.projectiles.length = 0;
  }

  /** Ждём ли конца после снимка (живой бой). */
  get ending() { return this.onEnd != null; }

  /**
   * Дуэль: запись целиком. Затишья — не дольше maxGap, всё до выстрела
   * (первое событие fire) — не дольше maxWalk; дальше — настоящий темп.
   */
  load(frames, { maxGap = 1200, maxWalk = 8000 } = {}) {
    this.frames = frames;
    const fire = frames.findIndex((f) => f.ev.some((e) => e[0] === 'fire'));
    const upto = fire < 0 ? frames.length : fire + 1;
    const gaps = frames.map((f, j) => (j ? Math.min(maxGap, Math.max(0, f.t - frames[j - 1].t)) : 0));
    const walk = gaps.slice(0, upto).reduce((a, b) => a + b, 0);
    const k = walk > maxWalk ? maxWalk / walk : 1;
    let acc = 0;
    this.st = gaps.map((g, j) => (acc += g * (j < upto ? k : 1)));
    this.total = acc;
  }

  /** Дуэль: сколько ещё смотреть, мс. */
  remaining() { return this.st ? Math.max(0, this.total - this.c) : 0; }

  /** Живой бой: новые кадры (TrackReader). */
  push(frames) {
    if (!this.active || !frames.length) return;
    if (!this.frames.length) this.c = frames[0].t;
    // Показ стоял на последнем кадре, а кусок — не после затишья: сеть
    // опоздала, запас побольше
    else if (this.c >= this.frames.at(-1).t - 1 && !frames[0].idle) this.lag = Math.min(LAG_MAX, this.lag + 40);
    this.frames.push(...frames);
    this.recvAt = performance.now();
  }

  /** Живой бой: ход повёл другой (новая запись) — время и номера тел заново. */
  rebase() {
    // Недосмотренное из прежней записи — сразу: воронки, гибели и выстрел не теряются
    while (this.active && this.i + 1 < this.frames.length) this._enter(this.frames[++this.i]);
    for (const o of this.objs.values()) if (o.ghost) o.destroy();
    this.objs.clear();
    this.frames = [];
    this.i = -1;
    this.c = 0;
    this._h = null;
  }

  /** Живой бой: пришёл снимок — доиграть до t (время записи) и позвать cb. */
  end(t, cb) {
    this.endT = Number.isFinite(t) ? t : (this.frames.at(-1)?.t ?? 0);
    this.onEnd = cb;
    this.endAt = performance.now();
    this._checkEnd();
  }

  /** Доиграть сразу (пришёл следующий снимок, а этот ещё ждал). */
  finishNow() {
    if (this.ending) this._finish();
  }

  /** Раз в кадр сцены. */
  tick() {
    if (!this.active) return;
    const now = performance.now();
    const dt = Math.min(1000, Math.max(0, now - this.lastNow));
    this.lastNow = now;
    if (this.frames.length) {
      if (this.live) this._liveClock(dt, now);
      else this.c += dt;
      const tt = (j) => (this.st ? this.st[j] : this.frames[j].t);
      while (this.i + 1 < this.frames.length && tt(this.i + 1) <= this.c) {
        this.i++;
        this._enter(this.frames[this.i]);
        if (!this.active) return;
      }
      if (this.i >= 0) this._render(dt, tt);
    }
    this._checkEnd();
  }

  /** Живой бой: отставать от последнего кадра на запас (lag), догонять, перескакивать затишье. */
  _liveClock(dt, now) {
    const newest = this.frames.at(-1).t;
    this.lag = Math.max(LAG_MIN, this.lag - dt * 0.01);
    // Кадров давно не было — соперник стоит: показ доходит до последнего
    const tgt = this.endT != null ? newest : Math.min(newest, newest - this.lag + (now - this.recvAt));
    // Кадр затишья («до сих пор всё стояло») — сразу к нему: движение после
    // паузы начинается без запаса
    const nx = this.frames[this.i + 1];
    if (nx?.idle) this.c = Math.max(this.c, nx.t);
    const behind = tgt - this.c;
    const rate = behind > 300 ? Math.min(3, 1 + behind / 500) : 1;
    this.c = Math.max(this.c, Math.min(tgt, this.c + dt * rate));
  }

  _checkEnd() {
    if (this.done || !this.active) return;
    const last = this.frames.length - 1;
    if (!this.live) {
      if (this.frames.length && this.i >= last) this._finish();
      return;
    }
    if (this.endT == null) return;
    const reached = this.i >= last && (last < 0 || this.frames[last].t >= this.endT - 1);
    if (reached || last < 0 || performance.now() - this.endAt > END_WAIT) this._finish();
  }

  _finish() {
    if (this.done) return;
    this.done = true;
    const cb = this.onEnd;
    this.onEnd = null;
    this._resolve();
    cb?.();
  }

  /** Кадр наступил: тела родились, бойцы — на места кадра, события, тела пропали, HUD. */
  _enter(fr) {
    const s = this.scene;
    if (fr.key) this._rekey(fr);
    else for (const id of fr.nb) this._born(id, fr.b.get(id), false);
    fr.w.forEach((v, n) => {
      const o = s.worms[n];
      if (v && o?.alive && !o.down && (v[3] & WF.ALIVE)) { o.x = v[0]; o.y = v[1]; }
    });
    for (const e of fr.ev) {
      this._event(e);
      if (!this.active) return;
    }
    for (const id of fr.db) {
      this.objs.get(id)?.destroy();
      this.objs.delete(id);
    }
    if (fr.db.length) {
      s.gas = (s.gas ?? []).filter((g) => g.alive);
      s.fire = (s.fire ?? []).filter((f) => f.alive);
      if (s.raid) s.monsters = s.monsters.filter((m) => m.alive);
    }
    const h = fr.h, t = s.turn;
    if (h[2] !== this._h?.[2] && WEAPONS[h[2]]) {
      t.weaponIndex = h[2];
      s.hud.setWeaponIndex(h[2]);
    }
    if (h[3] !== this._h?.[3]) t.timeLeft = h[3];
    s.remoteAim = (h[4] & 3) === ST.aim && !(h[4] & ST.RETREAT);
    s.trackFlying = (h[4] & 3) === ST.flying;
    this._h = h;
  }

  /** Опорный кадр: тела — ровно как у ходившего; уже стоящие у зрителя берутся, лишние — долой. */
  _rekey(fr) {
    const s = this.scene;
    const keep = new Set();
    const mapped = new Set([...fr.b.keys()].map((id) => this.objs.get(id)).filter((o) => o?.alive));
    for (const [id, v] of fr.b) {
      let o = this.objs.get(id);
      if (!o?.alive) o = this._born(id, v, true, mapped);
      if (o) { keep.add(o); mapped.add(o); }
    }
    for (const [id, o] of this.objs) if (!keep.has(o)) { o.destroy(); this.objs.delete(id); }
    for (const name of ['projectiles', ...Object.values(LISTS)]) {
      if (name === 'monsters' && !s.raid) continue;    // чудища в записи — только у «Пати на босса»
      for (const o of s[name] ?? []) if (o.alive && !keep.has(o)) o.destroy();
      if (s[name]) s[name] = s[name].filter((o) => o.alive);
    }
  }

  /**
   * Тело родилось у ходившего. В опорном кадре (adopt) мина, ящик, батут
   * или газ, уже стоящие у зрителя (из снимка), берутся — ближайший того
   * же вида; иначе — новый объект сцены. Снаряд — всегда призрак.
   */
  _born(id, v, adopt, mapped = new Set()) {
    const info = v?.info;
    if (!Array.isArray(info)) return null;
    const s = this.scene;
    const [kind] = info;
    const own = (o) => (o && !mapped.has(o) ? o : null);
    const near = (list, same) => {
      let best = null, bd = 100;
      for (const o of s[list] ?? []) {
        if (!o.alive || mapped.has(o) || !same(o)) continue;
        const d = Math.hypot(o.x - v.x, o.y - v.y);
        if (d < bd) { bd = d; best = o; }
      }
      return adopt ? own(best) : null;
    };
    let o = null;
    if (kind === 'p') {
      o = new Projectile(s, v.x, v.y, 0, 0, weaponById(String(info[1])), s.worms[info[2]] ?? null);
      o.ghost = true;
      o.insideGround = false;
      s.projectiles.push(o);
    } else if (kind === 'm') {
      const weapon = WEAPONS_BY_ID[info[1]] ?? WEAPONS_BY_ID.mine;
      o = near('mines', (m) => m.weapon === weapon);
      if (!o) { o = new Mine(s, v.x, v.y, weapon, s.worms[info[2]] ?? null, { magnetic: Boolean(info[3]) }); s.mines.push(o); }
      if ((v.g & 1) && !o.armed) { o.armed = true; o.armTimer = 0; o._armView(); }
    } else if (kind === 'c') {
      const ck = info[1] === 'health' ? 'health' : 'weapon';
      const wi = Number.isInteger(info[2]) && WEAPONS[info[2]] ? info[2] : null;
      const xi = Number.isInteger(info[4]) && WEAPONS[info[4]] ? info[4] : null;
      o = near('crates', (c) => c.kind === ck && (c.weaponIndex ?? null) === wi);
      if (!o) { o = new Crate(s, v.x, ck, wi, typeof info[3] === 'string' && info[3] ? info[3] : null, xi); s.crates.push(o); }
      o.y = v.y;
      if ((v.g & 1) && !o.landed) o._land();
    } else if (kind === 's') {
      o = near('springs', () => true);
      if (!o) {
        o = new Spring(s, v.x, v.y, null, info[3] ? { vx: Number(info[1]) || 0, vy: Number(info[2]) || 0 } : null);
        s.springs.push(o);
      }
      o.uses = v.a;
    } else if (kind === 'g') {
      o = near('gas', () => true);
      if (!o) {
        o = new GasCloud(s, v.x, v.y, { radius: Number(info[1]) || 72, turns: Number(info[2]) || 1, damage: Number(info[3]) || 0 },
          s.worms[info[4]] ?? null);
        s.gas.push(o);
      }
    } else if (kind === 'f') {
      o = near('fire', () => true);
      if (!o) {
        o = new FirePatch(s, v.x, v.y, { r: Number(info[1]) || 14, turns: Number(info[2]) || 1, damage: Number(info[3]) || 0 },
          s.worms[info[4]] ?? null);
        (s.fire ??= []).push(o);
      }
    } else if (kind === 'o') {
      o = s._raidTrackBorn?.(info, v);
      if (!o) return null;
      o.trackMem = null;
    } else return null;
    o.trackKind = kind;
    this.objs.set(id, o);
    return o;
  }

  /** Событие кадра: подслушанный у ходившего вызов (только из TAPS) или своё. */
  _event(e) {
    if (!Array.isArray(e)) return;
    const s = this.scene;
    const [kind] = e;
    if (Object.prototype.hasOwnProperty.call(TAPS, kind)) {
      const name = e[1];
      if (!TAPS[kind].includes(name)) return;
      const obj = kind === 'scene' ? s : s[kind];
      if (typeof obj?.[name] !== 'function') return;
      const args = e.slice(2);
      // Осколки предметов — да, цепочку бочек — нет: их взрывы уже в записи
      if (kind === 'props') args[3] = false;
      try { obj[name](...args); } catch (err) { console.warn('[track] событие не показано', kind, name, err?.message); }
      return;
    }
    const o = s.worms[e[1]];
    switch (kind) {
      case 'v':
        if (VOICES.has(e[1])) voice.say(e[1], { team: Number(e[2]) || 0 });
        break;
      case 'die':
        // Гибель — в её миг и на её месте; воронка и выкрик — событиями записи
        if (o?.alive && !o.down) {
          if (Number.isFinite(e[3]) && Number.isFinite(e[4])) { o.x = e[3]; o.y = e[4]; }
          o._syncView();
          o._downInShow(String(e[2] || 'взрыв'), { quiet: true });
          s.hapticHurt?.(o);
        }
        break;
      case 'h':
        if (o?.alive) { o.flashUntil = s.time.now + 110; s.hapticHurt?.(o); }
        break;
      case 'st':
        o?.startle?.();
        break;
      case 'q':
        if (o?.alive) o.squash = (Number(e[2]) || 0) / 100;
        break;
      case 'fire':
        // Выстрел (крючок тестов, как у ходившего — GameScene.onShot)
        s.onShot?.(null);
        break;
      default:
        break;
    }
  }

  /** Между кадрами i и i+1: бойцы, тела и прицел — по прямой, вид — по кадру i. */
  _render(dt, tt) {
    const s = this.scene;
    const a = this.frames[this.i], b = this.frames[this.i + 1];
    let k = 0, span = 0;
    if (b) {
      const t0 = tt(this.i), t1 = tt(this.i + 1);
      span = b.t - a.t;
      const from = Math.max(t0, t1 - MAX_LERP);
      if (t1 > from) k = Math.min(1, Math.max(0, (this.c - from) / (t1 - from)));
    }
    const lerp = (x, y) => x + (y - x) * k;
    a.w.forEach((v, n) => {
      const o = s.worms[n];
      if (!v || !o?.alive || o.down || !(v[3] & WF.ALIVE)) return;
      const u = b?.w[n];
      let x = v[0], y = v[1];
      if (u && (u[3] & WF.ALIVE) && Math.hypot(u[0] - x, u[1] - y) < JUMP) {
        x = lerp(x, u[0]);
        y = lerp(y, u[1]);
        if (span > 0) { o.vx = ((u[0] - v[0]) * 1000) / span; o.vy = ((u[1] - v[1]) * 1000) / span; }
      } else { o.vx = 0; o.vy = 0; }
      this._worm(o, v, x, y);
    });
    for (const [id, v] of a.b) {
      const o = this.objs.get(id);
      if (!o?.alive) continue;
      const u = b?.b.get(id);
      let x = v.x, y = v.y;
      if (u && Math.hypot(u.x - x, u.y - y) < JUMP * 2) { x = lerp(x, u.x); y = lerp(y, u.y); }
      this._body(o, v, u, x, y, span, dt);
    }
    if (b) {
      s.aimAngle = lerp(a.h[0], b.h[0]) / 1000;
      s.remoteCharge = lerp(a.h[1], b.h[1]) / 100;
    } else {
      s.aimAngle = a.h[0] / 1000;
      s.remoteCharge = a.h[1] / 100;
    }
  }

  /** Боец по кадру: место, взгляд, трос, повис, парашют, щит, лёд, поза, стрелка, оружие в руках. */
  _worm(o, v, x, y) {
    const f = v[3];
    o.x = x;
    o.y = y;
    o.fallStartY = y;
    o.health = v[2];
    o.facing = f & WF.RIGHT ? 1 : -1;
    o.grounded = Boolean(f & WF.GROUND);
    o.hang = HANGS[(f >> HANG_SHIFT) & 3] ?? null;
    o.zip = f & WF.ZIP ? { ax: v[5], ay: v[6], budget: 0 } : null;
    if (f & WF.CHUTE) { if (!o.parachuting) o.deployChute(); } else if (o.parachuting) o.foldChute();
    o.guard = Boolean(f & WF.GUARD);
    // Именно iced: его приводит к правде снимок (applyNovel), а frozen в живом
    // бою не снял бы никто — и боец вечно «пропускал бы ход»
    o.iced = Boolean(f & WF.FROZEN);
    // В пузыре — только вид: физики у зрителя нет (shown — снять в stop)
    if (f & WF.BUBBLE) o.bubble ??= { t: 0, time: 1e9, rise: 0, drift: 0, shown: true };
    else if (o.bubble) o.bubble = null;
    // Сбит: сколько кругов осталось — в снимке, в миг падения — все
    o.ko = f & WF.KO ? o.ko || KO_ROUNDS : 0;
    o.posed = POSES[v[4]] ?? null;
    o._syncView();
    o.marker?.setVisible(Boolean(f & WF.MARKER));
    if (!(f & WF.HELD)) o.held?.setVisible(false);
  }

  /** Тело по кадру: снаряд-призрак, мина, ящик, батут, газ. */
  _body(o, v, u, x, y, span, dt) {
    switch (o.trackKind) {
      case 'p': {
        const moved = x !== o.x || y !== o.y;
        if (u && span > 0 && (u.x !== v.x || u.y !== v.y)) {
          o.vx = ((u.x - v.x) * 1000) / span;
          o.vy = ((u.y - v.y) * 1000) / span;
        }
        o.x = x;
        o.y = y;
        o.age += dt / 1000;
        o.fuseLeft = v.f / 10;
        o.walking = Boolean(v.g & 1);
        o.dir = v.g & 2 ? 1 : -1;
        o.air = Boolean(v.g & 4);
        o.resting = Boolean(v.g & 8);
        o.stuck = Boolean(v.g & 16);
        o.cruiseLeft = v.g & 32 ? 1 : 0;
        if (moved) o._pushTrail();
        o._syncView();
        if (v.g & 64) o.view.setAlpha(0.5);
        break;
      }
      case 'm':
        o.x = x;
        o.y = y;
        if ((v.g & 1) && !o.armed) { o.armed = true; o.armTimer = 0; o._armView(); }
        o.fuse = v.g & 2 ? 1 : 0;
        o.view.setAlpha(v.g & 2 && Math.sin(performance.now() / 50) <= 0 ? 0.35 : 1);
        o.view.setPosition(Math.round(x), Math.round(y));
        break;
      case 'c':
        o.x = x;
        o.y = y;
        if ((v.g & 1) && !o.landed) o._land();
        o._syncView();
        break;
      case 's':
        o.x = x;
        o.y = y;
        if (v.a < o.uses) o._bounceView();
        o.uses = v.a;
        o.view.setPosition(Math.round(x), Math.round(y));
        break;
      case 'g':
        o.x = x;
        o.y = y;
        if (v.a !== o.turns) {
          o.turns = v.a;
          for (const p of o.puffs) p.v.setAlpha(0.2 + 0.12 * o.turns);
        }
        break;
      case 'f':
        o.x = x;
        o.y = y;
        o.turns = v.a;
        break;
      case 'o':
        // Место и полоску ставит кадр сцены (Monster._sync), подпись и позу — память
        o.x = x;
        o.y = y;
        o.hp = v.f;
        o.facing = v.g & 1 ? 1 : -1;
        if (v.a !== o.trackMem) {
          o.trackMem = v.a;
          o.mem = unpackMem(o.brain?.pack ?? [], v.a, o.mem ?? {});
          o.brain?.sync?.(o);
        }
        break;
      default:
        break;
    }
  }

  /**
   * Показ кончился или брошен: призраки — долой, позы и прицел соперника —
   * сняты. replaying и точку отката земли снимает снимок (applyState) —
   * его кладут сразу после.
   */
  stop() {
    if (!this.active) return;
    this.active = false;
    const s = this.scene;
    for (const p of s.projectiles) if (p.ghost) p.destroy();
    s.projectiles = s.projectiles.filter((p) => p.alive);
    for (const w of s.worms) {
      w.posed = null;
      if (w.bubble?.shown) w.bubble = null;
    }
    s.remoteAim = false;
    s.remoteCharge = 0;
    s.trackFlying = false;
    this.onEnd = null;
    if (!this.done) { this.done = true; this._resolve(); }
  }
}
