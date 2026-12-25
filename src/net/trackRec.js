import { voice } from '../audio/Voice.js';
import { packMem } from '../core/raid.js';
import { TRACK_V, TRACK_STEP, TrackWriter, WF, HANG_SHIFT, HANGS, ST, POSES, sameState, fitTrack } from './track.js';

/**
 * Запись своего хода (TrackRecorder): ходящий пишет, что у него было, —
 * кадрами и событиями (формат — net/track.js), а зритель проигрывает это
 * как видео (net/trackPlay.js). Симуляцию ходящего запись не трогает:
 * только читает сцену и подслушивает эффекты.
 *
 * Кадр — раз в TRACK_STEP мс, если что-то поменялось, и в миг каждого
 * события (позиции в нём точные). Перед движением после затишья — опора
 * (кадр «до сих пор стояли»), иначе зритель тянул бы бойца с прошлого
 * кадра секунды напролёт.
 *
 * События — подслушанные вызовы (TAPS): эффекты fx, тряска камеры, воронки
 * и насыпи (terrain.destroyCircle, fillCircle), сдвиг островка аффикса (terrain.moveIsle), осколки предметов (props.hit), магнит и луч
 * сцены, голос; плюс явные: гибель (died — GameScene.onWormDied), выстрел
 * (fire — fireActiveWorm), вспышка урона, испуг, сплющивание (их ловит
 * tick по полям бойца). Вложенные вызовы (fx.explosion сам зовёт
 * shockwave и rig.punch) не пишутся — их повторит тот же вызов у зрителя.
 *
 * Кто зовёт: сцена (game/track.js) — new на старте своего хода, tick раз в
 * кадр, fire/died, finish в sendState сессии, stop. Живой бой (live) шлёт
 * куски каждые FLUSH_MS через send({turn, src, seq, key, d}), опорный
 * кадр — в начале и каждые KEY_MS (опоздавший зритель подхватит с него);
 * дуэль копит всё и в finish отдаёт запись целиком, прореженную под размер.
 *
 * Подводные камни:
 *   • запись одна на вкладку (REC): подслушка смотрит на неё. Обёртки
 *     ставятся на объект один раз и не снимаются — тест или инструмент,
 *     обернувший метод поверх, не теряет свою обёртку;
 *   • звуки интерфейса (тик часов, выбор оружия) и плашки хода не пишутся:
 *     у зрителя свои; выкрик knockout — тоже: его рисует вид гибели;
 *   • finish зовут уже после передачи очереди (TurnManager.next): HUD и
 *     метки нового хода в последний кадр не берутся.
 */

/** Что подслушивается: цель → методы. Тот же список — белый для показа (trackPlay.js). */
export const TAPS = {
  fx: ['explosion', 'debris', 'shockwave', 'dust', 'sound', 'warp', 'splash', 'damageNumber', 'pickup', 'callout', 'banner', 'flare', 'muzzle'],
  rig: ['shake', 'punch'],
  terrain: ['destroyCircle', 'fillCircle', 'moveIsle'],
  props: ['hit'],
  scene: ['_pullFx', 'drawBeam', 'raidSay'],
};
/** Звуки только для своего экрана: у зрителя они свои или ни к чему. */
const QUIET = new Set(['tick', 'select', 'stretch', 'achievement']);
/** Плашки, которые и зрителю — про ход (остальные: объявление хода, подсказки — свои). */
const BANNERS = /^(Уходи!|Поздно|Время вышло|ещё выстрел|Рикошет|Авиаудар|Лёд|Удар по метке)|повержен!$/;
/** Голоса хода (эмоции идут своим сообщением, итог боя у каждого свой). */
export const VOICES = new Set(['shot', 'hurt', 'laugh']);

/** Живой бой: кусок — не реже, опорный кадр — не реже, мс. */
const FLUSH_MS = 100;
const KEY_MS = 2000;

let REC = null;

// Голос — общий на вкладку: подслушиваем один раз
const say = voice.say;
voice.say = function sayTapped(name, opts) {
  const r = REC;
  if (r && !r.depth && VOICES.has(name)) r.ev(['v', name, opts?.team ?? 0]);
  return say.call(this, name, opts);
};

/** Число для записи: целые как есть, крупные — до целого, мелкие (тряска) — до тысячных. */
function clean(v) {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return 0;
    if (Number.isInteger(v)) return v;
    return Math.abs(v) >= 20 ? Math.round(v) : Math.round(v * 1000) / 1000;
  }
  if (typeof v === 'string') return v.slice(0, 80);
  if (typeof v === 'boolean' || v === null) return v;
  if (v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype) {
    const o = {};
    for (const [k, x] of Object.entries(v)) if (['number', 'string', 'boolean'].includes(typeof x)) o[k] = clean(x);
    return o;
  }
  return undefined;
}

/** Обернуть методы объекта: вызов при идущей записи — событие, вложенные — нет. */
function tap(obj, target, names) {
  if (!obj || obj.__trackTap) return;
  Object.defineProperty(obj, '__trackTap', { value: true });
  for (const name of names) {
    const orig = obj[name];
    if (typeof orig !== 'function') continue;
    obj[name] = function tapped(...args) {
      const r = REC;
      if (!r || r.depth) return orig.apply(this, args);
      r.depth++;
      try {
        r.call(target, name, args);
        return orig.apply(this, args);
      } finally { r.depth--; }
    };
  }
}

export class TrackRecorder {
  /**
   * @param scene  сцена ходящего
   * @param opts.turn  номер хода; opts.send — живой бой: куда слать куски
   */
  constructor(scene, { turn, send = null } = {}) {
    this.scene = scene;
    this.turn = turn;
    this.send = send;
    this.src = Math.random().toString(36).slice(2, 8);   // чья запись (сменился ведущий — другая)
    this.t0 = performance.now();
    this.depth = 0;
    this.ids = new WeakMap();
    this.nextId = 0;
    this.samples = [];     // {t, s, ev, keep}
    this.last = null;      // последний записанный кадр
    this.lastT = -1;
    this.idleT = -1;       // когда последний раз проверили, что ничего не поменялось
    this.seen = scene.worms.map((w) => ({ flash: w.flashUntil, startle: w.startleUntil, sq: w.squash ?? 0 }));
    // Живой бой: что ещё не ушло, разность через куски, опорные кадры
    this.writer = send ? new TrackWriter() : null;
    this.sent = 0;         // сколько кадров уже ушло
    this.seq = 0;
    this.flushT = 0;
    this.keyT = 0;
    REC = this;
    tap(scene.fx, 'fx', TAPS.fx);
    tap(scene.rig, 'rig', TAPS.rig);
    tap(scene.terrain, 'terrain', TAPS.terrain);
    tap(scene.props, 'props', TAPS.props);
    tap(scene, 'scene', TAPS.scene);
    this._sample(0, true);
  }

  get active() { return REC === this; }

  _now() { return Math.round(performance.now() - this.t0); }

  /** Подслушанный вызов → событие ['fx', 'explosion', x, y, r]. */
  call(target, name, args) {
    if (target === 'fx' && name === 'sound' && QUIET.has(args[0])) return;
    if (target === 'fx' && name === 'banner' && !BANNERS.test(String(args[0] ?? ''))) return;
    const a = args.map(clean);
    if (a.includes(undefined)) {
      // Хвостовые undefined — просто нет аргумента; в середине — не пишем
      while (a.length && a.at(-1) === undefined) a.pop();
      if (a.includes(undefined)) return;
    }
    this.ev([target, name, ...a]);
  }

  /** Событие в миг сейчас: кадр этого мига (с позициями) и событие в нём. */
  ev(e) {
    if (!this.active) return;
    const t = this._now();
    let cur = this.samples.at(-1);
    // Кадр этого мига уже ушёл куском (живой бой) — новый, того же времени
    if (!cur || cur.t !== t || this.samples.length <= this.sent) cur = this._sample(t, true);
    cur.ev.push(e);
  }

  /** Выстрел — в свой миг: по нему показ дуэли сжимает дорогу до выстрела. */
  fire() { this.ev(['fire']); }

  /** Боец погиб (GameScene.onWormDied): у зрителя — вид гибели в этот миг, kill — по снимку. */
  died(worm, cause) {
    const i = this.scene.worms.indexOf(worm);
    if (i >= 0) this.ev(['die', i, String(cause ?? '').slice(0, 24), Math.round(worm.x), Math.round(worm.y)]);
  }

  /** Раз в кадр сцены, до физики: вспышки и толчки вида, кадр по шагу, кусок живому зрителю. */
  tick(turboMs = 0) {
    if (!this.active) return;
    this.t0 -= turboMs;
    const s = this.scene;
    s.worms.forEach((w, i) => {
      const seen = this.seen[i];
      if (!seen || !w.alive) return;
      if (w.flashUntil !== seen.flash) { seen.flash = w.flashUntil; this.ev(['h', i]); }
      if (w.startleUntil !== seen.startle) { seen.startle = w.startleUntil; this.ev(['st', i]); }
      // Сплющивание затухает само (×0.82 за кадр); выросло — толчок: прыжок, удар, посадка
      const sq = w.squash ?? 0;
      if (Math.abs(sq) > Math.abs(seen.sq) * 0.82 + 0.05) this.ev(['q', i, Math.round(sq * 100)]);
      seen.sq = sq;
    });
    const t = this._now();
    if (t - this.lastT >= TRACK_STEP) this._sample(t);
    if (this.send && t - this.flushT >= FLUSH_MS) this._flush(t);
  }

  /** Тело сцены → id записи (свой на всё время записи). */
  _id(o) {
    let id = this.ids.get(o);
    if (id === undefined) { id = this.nextId++; this.ids.set(o, id); }
    return id;
  }

  /** Состояние сцены сейчас: {w, b, h} (net/track.js). */
  _state() {
    const s = this.scene;
    const w = s.worms.map((o, i) => this._worm(o, i));
    const b = new Map();
    const known = this.last?.b;
    const add = (list, kind) => {
      for (const o of list ?? []) {
        if (!o.alive || o.ghost) continue;
        const id = this._id(o);
        const v = this._body(o, kind);
        if (!known?.has(id)) v.info = this._info(o, kind);
        b.set(id, v);
      }
    };
    add(s.projectiles, 'p');
    add(s.mines, 'm');
    add(s.crates, 'c');
    add(s.springs, 's');
    add(s.gas, 'g');
    add(s.fire, 'f');
    if (s.raid) add(s.monsters, 'o');
    const t = s.turn;
    const h = [
      Math.round((s.aimAngle ?? 0) * 1000), s.charging ? Math.round((s.charge ?? 0) * 100) : 0,
      t.weaponIndex, Math.max(0, Math.ceil(t.timeLeft ?? 0)), (ST[t.state] ?? 0) + (t.retreating ? ST.RETREAT : 0),
    ];
    return { w, b, h };
  }

  _worm(o, i) {
    if (!o.alive) {
      // Погибший больше не движется: место гибели, вид — от последнего кадра
      const p = this.last?.w[i];
      return [Math.round(o.x), Math.round(o.y), 0, (p?.[3] ?? 0) & ~WF.ALIVE, p?.[4] ?? -1, p?.[5] ?? 0, p?.[6] ?? 0];
    }
    const hang = Math.max(0, HANGS.indexOf(o.hang ?? null));
    const flags = (o.facing > 0 ? WF.RIGHT : 0) | (o.grounded ? WF.GROUND : 0) | WF.ALIVE
      | (o.parachuting ? WF.CHUTE : 0) | (o.guard ? WF.GUARD : 0) | (o.frozen || o.iced ? WF.FROZEN : 0)
      | (o.marker?.visible ? WF.MARKER : 0) | (o.held?.visible ? WF.HELD : 0) | (o.zip ? WF.ZIP : 0)
      | (hang << HANG_SHIFT) | (o.bubble ? WF.BUBBLE : 0) | (o.ko ? WF.KO : 0);
    // Поза — анимация вида, без листа скина (у зрителя он может быть другим)
    const a = String(o.anim ?? '');
    const anim = a ? `worm_${o.smiley && a.startsWith(`${o.sheet}_`) ? a.slice(o.sheet.length + 1) : a.replace(/^worm_/, '')}` : null;
    return [
      Math.round(o.x), Math.round(o.y), Math.round(o.health), flags, anim ? POSES.indexOf(anim) : -1,
      o.zip ? Math.round(o.zip.ax) : 0, o.zip ? Math.round(o.zip.ay) : 0,
    ];
  }

  _body(o, kind) {
    const v = { x: Math.round(o.x), y: Math.round(o.y), f: 0, g: 0, a: 0 };
    if (kind === 'p') {
      v.f = o.fuseLeft > 0 ? Math.ceil(o.fuseLeft * 10) : 0;
      v.g = (o.walking ? 1 : 0) | (o.dir > 0 ? 2 : 0) | (o.air ? 4 : 0) | (o.resting ? 8 : 0)
        | (o.stuck ? 16 : 0) | (o.cruiseLeft > 0 ? 32 : 0) | (o.armY != null ? 64 : 0);
    } else if (kind === 'm') {
      v.g = (o.armed ? 1 : 0) | (o.fuse > 0 ? 2 : 0);
    } else if (kind === 'c') {
      v.g = o.landed ? 1 : 0;
    } else if (kind === 's') {
      v.a = o.uses ?? 0;
    } else if (kind === 'g' || kind === 'f') {
      v.a = o.turns ?? 0;
    } else if (kind === 'o') {
      v.f = o.hp;
      v.g = o.facing > 0 ? 1 : 0;
      v.a = packMem(o.brain?.pack ?? [], o.mem);
    }
    return v;
  }

  _info(o, kind) {
    const owner = this.scene.worms.indexOf(o.owner);
    if (kind === 'p') return ['p', o.weapon?.id ?? '', owner];
    if (kind === 'o') return ['o', o.kind, o.maxHp, o.rid ?? 0];
    if (kind === 'm') return ['m', o.weapon?.id ?? 'mine', owner, o.magnetic ? 1 : 0];
    if (kind === 'c') return ['c', o.kind, o.weaponIndex ?? -1, o.rarity ?? '', o.extraIndex ?? -1];
    if (kind === 's') return ['s', o.launch ? Math.round(o.launch.vx) : 0, o.launch ? Math.round(o.launch.vy) : 0, o.launch ? 1 : 0];
    if (kind === 'f') return ['f', o.r, o.turns, o.dmg, owner];
    return ['g', o.r, o.turns, o.dmg, owner];
  }

  /**
   * Снять кадр в миг t. Без перемен (и не force) — только отметка «тихо
   * до t»; с переменами после тишины — сперва опора в миг тишины.
   * @returns {object|null} записанный кадр
   */
  _sample(t, force = false, s = this._state()) {
    if (!force && sameState(s, this.last)) { this.idleT = t; return null; }
    const born = !this.last || [...s.b.keys()].some((id) => !this.last.b.has(id))
      || [...this.last.b.keys()].some((id) => !s.b.has(id));
    if (this.last && this.idleT > this.lastT && this.idleT < t) {
      this.samples.push({ t: this.idleT, s: this.last, ev: [], keep: true });
    }
    const sm = { t, s, ev: [], keep: born };
    this.samples.push(sm);
    this.last = s;
    this.lastT = t;
    return sm;
  }

  /** Живой бой: всё, что записано, — куском; раз в KEY_MS кусок начинается опорным кадром. */
  _flush(t) {
    this.flushT = t;
    if (this.sent >= this.samples.length) return;
    if (t - this.keyT >= KEY_MS) { this.writer.key(); this.keyT = t; }
    const d = [];
    // Опорный — только первый кадр куска: с него зритель и начнёт
    let key = null;
    for (const sm of this.samples.slice(this.sent)) {
      const k = this.writer.frame(d, sm.t, sm.s, sm.ev);
      key ??= k;
    }
    this.sent = this.samples.length;
    // Живому — только хвост: всё нужное уже ушло, дуэли тут не будет
    if (this.samples.length > 4) { this.samples = this.samples.slice(-2); this.sent = this.samples.length; }
    this.send({ turn: this.turn, src: this.src, seq: this.seq++, key: Boolean(key), d });
  }

  /**
   * Ход кончился (сессия, sendState — очередь уже передана). Последний кадр
   * — только бойцы и уже известные тела: место, здоровье, жив ли; HUD и
   * метки — от последнего кадра хода, тела нового хода (ящик) не берутся.
   * @param {number} budget — дуэль: сколько байт можно занять (JSON)
   * @returns {{track?: object|null, end: number}} track — дуэль: {v, n, d}
   *   или null (не влезло); end — время последнего кадра
   */
  finish({ budget = Infinity } = {}) {
    if (!this.active) return { track: null, end: 0 };
    const t = this._now();
    const s = this._state();
    const last = this.last;
    if (last) {
      s.h = last.h;
      s.w = s.w.map((c, i) => {
        const p = last.w[i];
        if (!p) return c;
        const alive = c[3] & WF.ALIVE;
        return [c[0], c[1], c[2], (p[3] & ~WF.ALIVE) | alive, p[4], p[5], p[6]];
      });
      for (const id of [...s.b.keys()]) if (!last.b.has(id)) s.b.delete(id);
    }
    this._sample(t, true, s);
    REC = null;
    if (this.send) {
      this.flushT = -Infinity;
      this._flush(t);
      return { end: t };
    }
    const d = fitTrack(this.samples, budget);
    return { track: d ? { v: TRACK_V, n: this.scene.worms.length, d } : null, end: t };
  }

  /** Бросить запись (ход ушёл другому ведущему, сцена закрылась). */
  stop() {
    if (REC === this) REC = null;
  }
}
