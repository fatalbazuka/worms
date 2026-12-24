/**
 * Запись хода («трек») — формат: как ходивший пишет свой ход кадрами и
 * событиями, а зритель читает их обратно. Чистые функции и классы без
 * сцены и сети: считаются и в node (tests/match.mjs).
 *
 * Зачем. Раньше зритель пересчитывал чужой ход своей физикой по приказам,
 * и показ расходился с тем, что было у ходившего (на пару пикселей — и
 * урон 52 вместо 50, мина под идущим бойцом срабатывала у зрителя сама).
 * Теперь ходивший пишет, что у него было, а зритель проигрывает это как
 * видео (net/trackPlay.js) и сам ничего не считает. Снимок конца хода
 * (protocol.applyState) по-прежнему авторитетен и после трека совпадает.
 *
 * Кадр — состояние в миг t (мс от начала записи):
 *   w[i] = [x, y, hp, flags, pose, ax, ay] — каждый боец (WF — биты flags,
 *          pose — индекс в POSES или -1, ax/ay — точка троса при WF.ZIP);
 *   b    = Map id → {x, y, f, g, a, info} — тела: снаряды, мины, ящики,
 *          батуты, газ, огонь, чудища «Пати на босса» (f — фитиль в десятых секунды,
 *          у чудищ — здоровье; g — биты вида; a — число вида: заряды батута, ходы
 *          газа и огня, память чудища — core/raid.js packMem; info — при рождении);
 *   h    = [aim×1000, заряд×100, оружие, секунды хода, ST + отход] — HUD;
 *   ev   — события этого мига (воронки, эффекты, звуки, гибель…);
 *   nb/db — какие тела в этом кадре родились и пропали; key — опорный;
 *   idle — кадр без перемен: «до сих пор всё стояло» (опора перед
 *          движением после затишья; показ может перескочить к нему).
 * Записываются кадры только когда что-то поменялось (не чаще TRACK_STEP)
 * и в миг каждого события — позиции в событии точные.
 *
 * Поток операций (плоский JSON-массив целых, события — вложенным массивом):
 *   0 dt                  — новый кадр через dt мс после прошлого;
 *   7                     — опорный кадр: дальше всё целиком, тела заново;
 *   1 i mask …            — боец i: 1 dx, 2 dy, 4 hp, 8 flags, 16 pose, 32 ax ay;
 *   2 id mask …           — тело: 1 dx, 2 dy, 4 f, 8 g, 16 a;
 *   3 id x y f g a [info] — тело родилось;  4 id — пропало;
 *   5 mask …              — HUD: 1 aim, 2 заряд, 4 оружие, 8 секунды, 16 ST;
 *   6 [событие]           — событие текущего кадра.
 * Координаты целые (как в снимке), x/y — разностью от прошлого кадра.
 *
 * Экспорты: TRACK_V, TRACK_STEP, OP, WF, ST, POSES, TrackWriter,
 * TrackReader, sameState, encodeSamples, fitTrack.
 * Кто зовёт: net/trackRec.js (пишет), net/trackPlay.js и net/playback.js
 * (читают), net/duel.js (запись хода дуэли {k:'track', v, n, d}).
 *
 * Подводные камни: формат уходит в сеть и в историю дуэлей на сервере —
 * менять только с новой TRACK_V (и COMPAT, net/compat.js); POSES — только
 * дописывать. Данные приходят от другого клиента: читатель не верит им
 * (неизвестная операция — конец разбора), а показ зовёт только методы из
 * белого списка (trackPlay.js).
 */

/** Версия формата записи. */
export const TRACK_V = 1;
/** Не чаще одного кадра за столько мс (события — в свой миг). */
export const TRACK_STEP = 50;

export const OP = { FRAME: 0, WORM: 1, BODY: 2, BORN: 3, GONE: 4, HUD: 5, EV: 6, KEY: 7 };

/** Биты flags бойца. Висит: (flags >> HANG_SHIFT) & 3 — 1 потолок, 2 стена слева, 3 справа. */
export const WF = {
  RIGHT: 1, GROUND: 2, ALIVE: 4, CHUTE: 8, GUARD: 16, FROZEN: 32, MARKER: 64, HELD: 128, ZIP: 256,
  // биты 9–10 — висит (HANG_SHIFT); дальше — только дописывать
  BUBBLE: 2048,
  KO: 4096,          // «Пати на босса»: сбит, ждёт друга
};
export const HANG_SHIFT = 9;
export const HANGS = [null, 'ceil', 'left', 'right'];

/** Состояние хода (h[4] & 3) и бит отхода (h[4] & ST.RETREAT). */
export const ST = { aim: 0, flying: 1, resolve: 2, over: 3, RETREAT: 4 };

/** Позы бойца (анимации WormView) — индекс в записи. Только дописывать. */
export const POSES = [
  'worm_idle', 'worm_walk', 'worm_aim', 'worm_fall', 'worm_fly', 'worm_hurt', 'worm_dizzy',
  'worm_surprised', 'worm_win', 'worm_cry',
];

const BODY_KEYS = ['x', 'y', 'f', 'g', 'a'];

/**
 * Пишет кадры в поток операций, разностью от прошлого кадра. Один на
 * запись: у живого боя поток идёт кусками, и разность тянется через куски.
 */
export class TrackWriter {
  constructor() {
    this.prev = null;   // прошлый записанный кадр {w, b, h}; null — следующий опорный
    this.t = 0;
  }

  /** Следующий кадр — опорный (всё целиком): с него можно начать читать. */
  key() { this.prev = null; }

  /**
   * Кадр в поток out. s — {w, b, h} (как в шапке), ev — события.
   * @returns {boolean} был ли кадр опорным
   */
  frame(out, t, s, ev = []) {
    out.push(OP.FRAME, Math.max(0, Math.round(t - this.t)));
    this.t = t;
    const p = this.prev;
    if (!p) out.push(OP.KEY);
    s.w.forEach((c, i) => {
      const q = p?.w[i];
      let mask = 0;
      const v = [];
      if (!q || c[0] !== q[0]) { mask |= 1; v.push(c[0] - (q?.[0] ?? 0)); }
      if (!q || c[1] !== q[1]) { mask |= 2; v.push(c[1] - (q?.[1] ?? 0)); }
      if (!q || c[2] !== q[2]) { mask |= 4; v.push(c[2]); }
      if (!q || c[3] !== q[3]) { mask |= 8; v.push(c[3]); }
      if (!q || c[4] !== q[4]) { mask |= 16; v.push(c[4]); }
      if (!q || c[5] !== q[5] || c[6] !== q[6]) { mask |= 32; v.push(c[5], c[6]); }
      if (mask) out.push(OP.WORM, i, mask, ...v);
    });
    for (const [id, c] of s.b) {
      const q = p?.b.get(id);
      if (!q) { out.push(OP.BORN, id, c.x, c.y, c.f, c.g, c.a, c.info ?? null); continue; }
      let mask = 0;
      const v = [];
      BODY_KEYS.forEach((k, j) => {
        if (c[k] === q[k]) return;
        mask |= 1 << j;
        v.push(j < 2 ? c[k] - q[k] : c[k]);
      });
      if (mask) out.push(OP.BODY, id, mask, ...v);
    }
    if (p) for (const id of p.b.keys()) if (!s.b.has(id)) out.push(OP.GONE, id);
    let mask = 0;
    const v = [];
    s.h.forEach((x, j) => { if (!p || x !== p.h[j]) { mask |= 1 << j; v.push(x); } });
    if (mask) out.push(OP.HUD, mask, ...v);
    for (const e of ev) out.push(OP.EV, e);
    this.prev = s;
    return !p;
  }
}

const num = (v) => (Number.isFinite(v) ? v : 0);

/**
 * Читает поток операций в кадры. Живой бой — кусками (push на каждый), с
 * сохранением разности между кусками. Кадры неизменяемы: неизменившийся
 * боец или тело — тот же объект, что в прошлом кадре.
 */
export class TrackReader {
  constructor() {
    this.w = [];
    this.b = new Map();
    this.h = [0, 0, 0, 0, 0];
    this.t = 0;
    this.started = false;   // был ли опорный кадр (без него разность не от чего считать)
  }

  /** Куски операций → новые кадры [{t, key, idle, w, b, h, ev, nb, db}]. */
  push(ops) {
    const out = [];
    if (!Array.isArray(ops)) return out;
    let fr = null;
    const close = () => {
      if (!fr) return;
      if (this.started) out.push({ ...fr, w: this.w.slice(), b: new Map(this.b), h: this.h.slice() });
      fr = null;
    };
    let i = 0;
    const next = () => num(ops[i++]);
    while (i < ops.length) {
      const op = ops[i++];
      if (op === OP.FRAME) {
        close();
        this.t += Math.max(0, next());
        fr = { t: this.t, key: false, idle: true, ev: [], nb: [], db: [] };
        continue;
      }
      if (!fr) break;
      fr.idle = false;
      if (op === OP.KEY) {
        fr.key = true;
        this.started = true;
        this.w = [];
        this.b = new Map();
        this.h = [0, 0, 0, 0, 0];
      } else if (op === OP.WORM) {
        const n = next(), mask = next();
        if (n < 0 || n > 15) break;
        const a = (this.w[n] ?? [0, 0, 0, 0, -1, 0, 0]).slice();
        if (mask & 1) a[0] += next();
        if (mask & 2) a[1] += next();
        if (mask & 4) a[2] = next();
        if (mask & 8) a[3] = next();
        if (mask & 16) a[4] = next();
        if (mask & 32) { a[5] = next(); a[6] = next(); }
        this.w[n] = a;
      } else if (op === OP.BODY) {
        const id = next(), mask = next();
        const q = this.b.get(id);
        const c = { ...(q ?? { x: 0, y: 0, f: 0, g: 0, a: 0, info: null }) };
        BODY_KEYS.forEach((k, j) => {
          if (!(mask & (1 << j))) return;
          c[k] = j < 2 ? c[k] + next() : next();
        });
        if (q) this.b.set(id, c);
      } else if (op === OP.BORN) {
        const id = next();
        const c = { x: next(), y: next(), f: next(), g: next(), a: next(), info: Array.isArray(ops[i]) ? ops[i] : null };
        i++;
        this.b.set(id, c);
        fr.nb.push(id);
      } else if (op === OP.GONE) {
        const id = next();
        if (this.b.delete(id)) fr.db.push(id);
      } else if (op === OP.HUD) {
        const mask = next();
        for (let j = 0; j < 5; j++) if (mask & (1 << j)) this.h[j] = next();
      } else if (op === OP.EV) {
        if (Array.isArray(ops[i])) fr.ev.push(ops[i]);
        i++;
      } else break;   // чужое или битое — дальше не читаем
    }
    close();
    return out;
  }
}

/** Одинаковы ли два кадра (что видно зрителю; info тел не сравнивается). */
export function sameState(a, b) {
  if (!a || !b || a.w.length !== b.w.length || a.b.size !== b.b.size) return false;
  for (let i = 0; i < a.w.length; i++) {
    const p = a.w[i], q = b.w[i];
    for (let j = 0; j < 7; j++) if (p[j] !== q[j]) return false;
  }
  for (const [id, p] of a.b) {
    const q = b.b.get(id);
    if (!q || BODY_KEYS.some((k) => p[k] !== q[k])) return false;
  }
  for (let j = 0; j < 5; j++) if (a.h[j] !== b.h[j]) return false;
  return true;
}

/**
 * Записанные кадры (TrackRecorder.samples: {t, s, ev, keep}) → поток.
 * stride > 1 — проредить: остаются каждый stride-й кадр, а также первый,
 * последний и все, где есть события, рождение или гибель тела и опоры
 * перед движением (keep). Разность считается от прошлого оставленного.
 */
export function encodeSamples(samples, stride = 1) {
  const w = new TrackWriter();
  const out = [];
  let skipped = 0;
  samples.forEach((sm, i) => {
    const must = i === 0 || i === samples.length - 1 || sm.keep || sm.ev.length > 0;
    if (!must && stride > 1 && ++skipped % stride) return;
    w.frame(out, sm.t, sm.s, sm.ev);
  });
  return out;
}

/**
 * Поток, который влезает в maxBytes (JSON): сперва целиком, потом всё
 * реже. Не влезло и через 8 — null (ход уйдёт старой записью шагов).
 */
export function fitTrack(samples, maxBytes) {
  for (const stride of [1, 2, 3, 4, 6, 8]) {
    const d = encodeSamples(samples, stride);
    if (JSON.stringify(d).length <= maxBytes) return d;
  }
  return null;
}
