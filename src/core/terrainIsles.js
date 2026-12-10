/**
 * Плывущие островки — методы Terrain, примешанные к Terrain.prototype
 * (Terrain.js). Аффикс боя «Плывущие острова» (entities/affixes/isles.js)
 * двигает целые парящие островки между ходами.
 *
 * Островок — прямоугольник R (вокруг связного куска тверди) и «зона» Z:
 * R с запасом вверх (на рост бойца) и в стороны (на полбойца). В зоне нет
 * чужой тверди — это проверяется при выборе (findIsles) и держится при
 * каждом сдвиге (isleBlocked): островок не въезжает туда, где в новой зоне
 * есть твердь не из него. Поэтому сдвиг — простой перенос всего, что лежит
 * в R: solid (целыми, по строкам), маска и картинка (чанки), без
 * пиксельной заливки на каждом ходу. Воронки на островке едут с ним.
 *
 *   isles[i] = { x, y, w, h, zx, zy, zw, zh, ox, bx } — R и Z при ox = 0,
 *              ox — текущий сдвиг по x (целый), bx — x рамки при выборе
 *              (не меняется: от него меряют место предметов и меток).
 *
 * Насыпь «Кома земли» (Terrain.fillCircle → growIsles), задевшая рамку R,
 * становится землёй островка: R (и Z) растёт до рамки круга, и насыпь едет
 * с ним целиком, а не режется по старой рамке. Если в выросшей рамке
 * оказалась бы чужая твердь (насыпь приварила островок к соседней земле) —
 * рамка не растёт: остаток насыпи — чужая твердь в зоне, островок в неё
 * упирается (isleBlocked) и стоит. Насыпь рядом, не задевшая R, — просто
 * чужая твердь: островок перед ней разворачивается. Рост — в том же порядке
 * журнала, что и сдвиги, поэтому повтор (applyState) собирает ту же рамку;
 * точка отката помнит рамки целиком (Terrain._keep).
 *
 * moveIsle(i, ox) ставит островок на АБСОЛЮТНЫЙ сдвиг: повтор той же записи
 * журнала ничего не меняет (полный снимок вернувшемуся, повтор показа). Её
 * пишет журнал хода ({isle, ox}, net/protocol.applyState) и подслушивает
 * запись хода (net/trackRec.js TAPS.terrain) — зритель видит сдвиг в его
 * миг. Точка отката (Terrain.checkpoint) помнит и сдвиги (_keep, rollback).
 * onIsleMove(i) — крючок сцены: ломкие предметы на островке едут с ним.
 *
 * ДЕТЕРМИНИЗМ: findIsles — от земли сразу после генерации и укрытий (до
 * первого взрыва), обход островков по порядку terrain.islands; всё целое.
 */
/** Запас R вокруг куска: сверху — трава над кромкой, по бокам и снизу — край картинки. */
const PAD_UP = 16, PAD = 3;
/** Зона над R — на рост бойца, в стороны — на полбойца. */
const ZONE_UP = 44, ZONE_SIDE = 14;

export const TerrainIsles = {
  /**
   * Найти островки, которые можно двигать: из списка карты (islands —
   * [{x0, x1, y}], y — верх) — те, чья зона свободна от чужой тверди.
   * @returns {number} сколько найдено (this.isles)
   */
  findIsles(list) {
    this.isles = [];
    for (const it of list ?? []) {
      const cx = Math.round((it.x0 + it.x1) / 2);
      let sy = null;
      for (let y = Math.max(0, Math.round(it.y) - 6); y < Math.round(it.y) + 30; y++) {
        if (this.solidAt(cx, y)) { sy = y; break; }
      }
      if (sy === null) continue;
      const box = this._isleComponent(cx, sy, Math.round(it.x0) - 80, Math.round(it.x1) + 80,
        Math.round(it.y) - 90, Math.round(it.y) + 320);
      if (!box) continue;
      const x = box.x0 - PAD, y = box.y0 - PAD_UP, w = box.x1 - box.x0 + 1 + 2 * PAD, h = box.y1 - box.y0 + 1 + PAD_UP + PAD;
      const isle = { x, y, w, h, zx: x - ZONE_SIDE, zy: y - ZONE_UP, zw: w + 2 * ZONE_SIDE, zh: h + ZONE_UP, ox: 0, bx: x };
      // В зоне — только этот кусок
      if (isle.zx < 0 || isle.zx + isle.zw > this.width || isle.zy < 0) continue;
      if (this._foreignIn(isle, isle.zx, box.cells)) continue;
      this.isles.push(isle);
    }
    return this.isles.length;
  },

  /**
   * Связный кусок тверди от (sx, sy) (4 соседа) в рамке [x0, x1]×[y0, y1].
   * Дошёл до рамки — кусок не отдельный (null).
   */
  _isleComponent(sx, sy, x0, x1, y0, y1) {
    const W = this.width;
    const seen = new Set();
    const stack = [sy * W + sx];
    seen.add(stack[0]);
    let bx0 = sx, bx1 = sx, by0 = sy, by1 = sy;
    while (stack.length) {
      const k = stack.pop();
      const x = k % W, y = (k - x) / W;
      if (x <= x0 || x >= x1 || y <= y0 || y >= y1) return null;
      if (x < bx0) bx0 = x; if (x > bx1) bx1 = x;
      if (y < by0) by0 = y; if (y > by1) by1 = y;
      for (const n of [k - 1, k + 1, k - W, k + W]) {
        if (!seen.has(n) && this.solid[n] === 1) { seen.add(n); stack.push(n); }
      }
      if (seen.size > 200000) return null;
    }
    return { x0: bx0, x1: bx1, y0: by0, y1: by1, cells: seen };
  },

  /**
   * Есть ли в зоне островка, сдвинутой к zx, твердь не из него. own —
   * набор клеток куска (при выборе) или null: тогда «своё» — всё, что
   * сейчас лежит в его R.
   */
  _foreignIn(isle, zx, own = null) {
    const W = this.width;
    const rx0 = isle.x + isle.ox, rx1 = rx0 + isle.w - 1, ry0 = isle.y, ry1 = isle.y + isle.h - 1;
    const y1 = Math.min(this.height - 1, isle.zy + isle.zh - 1);
    for (let y = Math.max(0, isle.zy); y <= y1; y++) {
      const row = y * W;
      for (let x = Math.max(0, zx); x < Math.min(W, zx + isle.zw); x++) {
        if (this.solid[row + x] !== 1) continue;
        if (own ? own.has(row + x) : (x >= rx0 && x <= rx1 && y >= ry0 && y <= ry1)) continue;
        return true;
      }
    }
    return false;
  },

  /** Упрётся ли островок i, сдвинувшись ещё на dx: край мира или чужая твердь в новой зоне. */
  isleBlocked(i, dx) {
    const isle = this.isles?.[i];
    if (!isle) return true;
    const zx = isle.zx + isle.ox + dx;
    if (zx < 0 || zx + isle.zw > this.width) return true;
    return this._foreignIn(isle, zx);
  },

  /**
   * Чей островок под точкой (x, y): в его зоне по ширине, не ниже низа R.
   * Тот же признак, что у ломких предметов и седоков (entities/affixes/isles.js).
   * @returns {number} индекс или -1
   */
  isleAt(x, y) {
    if (!this.isles?.length) return -1;
    return this.isles.findIndex((s) => {
      const zx = s.zx + s.ox;
      return x >= zx && x <= zx + s.zw && y >= s.zy && y <= s.y + s.h;
    });
  },

  /**
   * Насыпь (cx, cy, radius) — Terrain.fillCircle, уже в solid: островок,
   * чью рамку R она задела, забирает её себе (рамка и зона растут). Не
   * растёт, если в новой рамке есть твердь не из старой R и не из круга
   * или рамка налезла бы на рамку другого островка. Всё целое.
   */
  growIsles(cx, cy, radius) {
    if (!this.isles?.length) return;
    const W = this.width, r2 = radius * radius;
    const bx0 = Math.floor(cx - radius) - PAD, bx1 = Math.ceil(cx + radius) + PAD;
    const by0 = Math.floor(cy - radius) - PAD, by1 = Math.ceil(cy + radius) + PAD;
    this.isles.forEach((s, i) => {
      const rx0 = s.x + s.ox, rx1 = rx0 + s.w - 1, ry0 = s.y, ry1 = s.y + s.h - 1;
      // Круг задел R: ближняя к центру точка R — в круге
      const nx = Math.max(rx0, Math.min(rx1, cx)), ny = Math.max(ry0, Math.min(ry1, cy));
      if ((nx - cx) * (nx - cx) + (ny - cy) * (ny - cy) > r2) return;
      const x0 = Math.max(0, Math.min(rx0, bx0)), x1 = Math.min(W - 1, Math.max(rx1, bx1));
      const y0 = Math.max(0, Math.min(ry0, by0)), y1 = Math.min(this.height - 1, Math.max(ry1, by1));
      if (x0 === rx0 && x1 === rx1 && y0 === ry0 && y1 === ry1) return;
      // Чужие рамки — не трогать
      for (let k = 0; k < this.isles.length; k++) {
        const o = this.isles[k];
        if (k === i) continue;
        const ox0 = o.x + o.ox;
        if (x0 <= ox0 + o.w - 1 && x1 >= ox0 && y0 <= o.y + o.h - 1 && y1 >= o.y) return;
      }
      // Чужая твердь в новой рамке — приварено, рамка как есть
      for (let y = y0; y <= y1; y++) {
        const row = y * W, dy = y - cy;
        for (let x = x0; x <= x1; x++) {
          if (this.solid[row + x] !== 1) continue;
          if (x >= rx0 && x <= rx1 && y >= ry0 && y <= ry1) continue;
          if ((x - cx) * (x - cx) + dy * dy <= r2) continue;
          return;
        }
      }
      s.x = x0 - s.ox;
      s.y = y0;
      s.w = x1 - x0 + 1;
      s.h = y1 - y0 + 1;
      s.zx = s.x - ZONE_SIDE;
      s.zy = s.y - ZONE_UP;
      s.zw = s.w + 2 * ZONE_SIDE;
      s.zh = s.h + ZONE_UP;
    });
  },

  /** Где сейчас R и Z островка i (мировые px). */
  isleRect(i) {
    const s = this.isles?.[i];
    if (!s) return null;
    return { x: s.x + s.ox, y: s.y, w: s.w, h: s.h, zx: s.zx + s.ox, zy: s.zy, zw: s.zw, zh: s.zh };
  },

  /**
   * Поставить островок i на сдвиг ox (абсолютный, целый): solid, маска,
   * картинка. Проверки здесь нет — её делает тот, кто решает двигать
   * (isleBlocked); повтор из журнала двигает туда, где островок уже стоял.
   */
  moveIsle(i, ox) {
    const s = this.isles?.[i];
    ox = Math.round(Number(ox));
    if (!s || !Number.isFinite(ox)) return;
    const dx = ox - s.ox;
    if (!dx) return;
    const x0 = s.x + s.ox, y0 = s.y, w = s.w, h = s.h;
    const nx = x0 + dx;
    // Показ чужого хода — запомнить землю до правки (Terrain.checkpoint)
    if (this._undo) this._keep(Math.min(x0, nx) - 2, Math.max(x0, nx) + w + 2);
    // solid — по строкам: снять кусок R, обнулить, положить со сдвигом
    const W = this.width;
    const buf = new Uint8Array(w);
    for (let y = y0; y < y0 + h; y++) {
      if (y < 0 || y >= this.height) continue;
      const row = y * W;
      for (let k = 0; k < w; k++) {
        const x = x0 + k;
        buf[k] = x >= 0 && x < W ? this.solid[row + x] : 0;
        if (x >= 0 && x < W) this.solid[row + x] = 0;
      }
      for (let k = 0; k < w; k++) {
        const x = nx + k;
        if (buf[k] && x >= 0 && x < W) this.solid[row + x] = 1;
      }
    }
    // Маска — байт в байт
    const img = this.maskCtx.getImageData(x0, y0, w, h);
    this.maskCtx.clearRect(x0, y0, w, h);
    this.maskCtx.putImageData(img, nx, y0);
    // Картинка: кусок со всех задетых чанков — на временный холст и обратно
    this._movePicture(x0, y0, w, h, dx);
    s.ox = ox;
    this.onIsleMove?.(i);
  },

  _movePicture(x0, y0, w, h, dx) {
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const tctx = tmp.getContext('2d');
    for (const i of this._chunksIn(x0, x0 + w)) {
      const ch = this.chunks[i];
      tctx.drawImage(ch.canvas, ch.x0 - x0, -y0);
    }
    for (const i of this._chunksIn(Math.min(x0, x0 + dx), Math.max(x0, x0 + dx) + w)) {
      const ch = this.chunks[i];
      const ctx = ch.ctx;
      ctx.setTransform(1, 0, 0, 1, -ch.x0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(x0, y0, w, h);
      ctx.drawImage(tmp, x0 + dx, y0);
      this.dirtyChunks.add(i);
    }
  },
};
