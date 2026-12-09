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
 *   isles[i] = { x, y, w, h, zx, zy, zw, zh, ox } — R и Z при ox = 0,
 *              ox — текущий сдвиг по x (целый).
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
      const isle = { x, y, w, h, zx: x - ZONE_SIDE, zy: y - ZONE_UP, zw: w + 2 * ZONE_SIDE, zh: h + ZONE_UP, ox: 0 };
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
