/**
 * Разрушаемый ландшафт: генерация, впечатывание укрытий, воронки и
 * пиксельные запросы физики. Видимая текстура — terrainPaint.js
 * (примешана к Terrain.prototype).
 *
 * Два представления земли:
 *   solid      — Uint8Array width x height, индекс y * width + x, 1 —
 *                твердь. После генерации это и есть земля: по ней ходят
 *                бойцы и летят снаряды, её читают ai/ballistics.js,
 *                свёртки (hash здесь, net/duel.turnHash — каждый 8-й
 *                столбец) и тесты;
 *   maskCanvas — альфа-холст, на котором земля рисуется при генерации и
 *                впечатывании (alpha > 8 — твердь). solid берётся из него
 *                целиком только в конце generate (_syncSolidFromMask) и
 *                кусками в stamp().
 * Дальше они расходятся нарочно: destroyCircle режет маску сглаженной
 * дугой, а solid — точной целой арифметикой, поэтому на краях воронок
 * маска и solid отличаются на пиксель. Отсюда два правила: solid из маски
 * после первого взрыва не пересобирать, и stamp() (укрытия Props) звать до
 * первого взрыва — иначе сглаженные края воронок снова станут твердью.
 *
 * Показ чужого хода режет землю под точкой отката (checkpoint/rollback):
 * итог земли всё равно приносит снимок.
 *
 * Плывущие островки (аффикс боя) — terrainIsles.js: перенос куска земли
 * целиком, с откатом и записью в журнал хода.
 *
 * Висящие в воздухе куски после взрыва НЕ падают — как в оригинале.
 * Единицы — пиксели мира, y растёт вниз; за краем мира — пусто.
 *
 * Снаружи до generate() ставят поля layout, walls (вид башни), look и
 * decorSeed (детали места) — GameScene._buildTerrain и tools/passability.
 * tools/passability.mjs гоняет этот класс без браузера с холстом-заглушкой
 * (MaskCtx): на маске можно звать только то, что заглушка умеет — пути
 * (moveTo/lineTo/quadraticCurveTo/rect/ellipse/arc), fill/stroke,
 * clearRect, getImageData, режимы source-over/destination-out, lineWidth и
 * lineCap. После правок генерации: node tools/passability.mjs.
 */
import { CFG } from '../config.js';
import { makeNoise1D } from './rng.js';
import { mixin } from './mixin.js';
import { TerrainPaint } from './terrainPaint.js';
import { TerrainIsles } from './terrainIsles.js';

/** Ширина одного чанка видимой текстуры, px (см. this.chunks). */
const CHUNK_W = 640;

export class Terrain {
  constructor(width, height, biome, rng) {
    this.width = width;
    this.height = height;
    this.biome = biome;
    this.rng = rng;

    this.maskCanvas = document.createElement('canvas');
    this.maskCanvas.width = width;
    this.maskCanvas.height = height;
    this.maskCtx = this.maskCanvas.getContext('2d', { willReadFrequently: true });

    // Видимая текстура нарезана на вертикальные чанки: после взрыва в GPU
    // заливается только задетый кусок, а не все 3200x720 (важно для мобилок).
    this.chunkW = CHUNK_W;
    this.chunks = [];
    for (let x0 = 0; x0 < width; x0 += CHUNK_W) {
      const w = Math.min(CHUNK_W, width - x0);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = height;
      this.chunks.push({ x0, w, canvas, ctx: canvas.getContext('2d'), pattern: null });
    }
    this.dirtyChunks = new Set();

    this.solid = new Uint8Array(width * height);
    // y верха земли в столбце на момент генерации (у башни — первый «верх»
    // сверху, _findTops). После взрывов не обновляется — живую поверхность
    // даёт surfaceYAt
    this.surface = new Float32Array(width);
  }

  /** Чанки, пересекающие горизонтальный интервал [x0, x1]. */
  _chunksIn(x0, x1) {
    const a = Math.max(0, Math.floor(x0 / this.chunkW));
    const b = Math.min(this.chunks.length - 1, Math.floor(x1 / this.chunkW));
    const out = [];
    for (let i = a; i <= b; i++) out.push(i);
    return out;
  }

  // ---------------------------------------------------------------- генерация

  /**
   * Построить землю. Порядок вызовов основного потока (this.rng) для
   * обычной карты: фазы синусоид (по числу октав), makeNoise1D
   * (ceil(w / cell) + 2 числа), пещеры (по 5 на каждую) — от него зависят
   * все дальнейшие старты, поэтому лишний или пропавший вызов сдвигает
   * всю партию. Башня (shape.build) основной поток не трогает вовсе.
   * @param shape  форма карты (core/shapes.js) или null — обычный остров
   * @param srng   генератор формы: свой поток, основной не трогается
   */
  generate(shape = null, srng = null) {
    const { width: w, height: h, rng } = this;
    const gen = this.biome.gen;

    // Форма рисует карту сама (башня): профиля поверхности у неё нет,
    // «верхов» в каждом столбце несколько — по этажу на каждый
    if (shape?.build && srng) {
      shape.build(this, srng);
      if (this.walls) this._addWalls();
      this._syncSolidFromMask();
      this._findTops();
      this._paintTexture();
      return;
    }

    // Фазы синусоид — свои на каждой карте
    const phases = gen.octaves.map(() => rng() * Math.PI * 2);
    const noise = makeNoise1D(rng, w, gen.noiseCell);

    for (let x = 0; x < w; x++) {
      let hh = gen.baseH;
      for (let i = 0; i < gen.octaves.length; i++) {
        const [freq, amp] = gen.octaves[i];
        hh += Math.sin(x * freq + phases[i]) * amp;
      }
      hh += noise(x) * gen.noiseAmp;
      hh *= islandWindow(x / w, gen.edge); // края уходят под воду -> остров
      this.surface[x] = CFG.GROUND_BASE - hh;
    }
    if (shape?.profile && srng) shape.profile(this.surface, { rng: srng, width: w, height: h });

    this._paintMask();
    if (gen.caves > 0) this._carveCaves(gen.caves);
    if (shape?.carve && srng) shape.carve(this, srng);
    this._syncSolidFromMask();
    this._paintTexture();
  }

  /**
   * Каменные стены по краям башни (Ледник, Жерло): видимый край вместо
   * невидимого. Неровные, без ГПСЧ — у обоих игроков одинаковые; за них
   * цепляется трос, взрыв выгрызает в них дыры.
   */
  _addWalls() {
    const ctx = this.maskCtx, w = this.width, h = this.height;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#ffffff';
    for (const side of [0, 1]) {
      ctx.beginPath();
      ctx.moveTo(side ? w : 0, 0);
      for (let y = 0; y <= h; y += 8) {
        const d = wallEdge(y, side);
        ctx.lineTo(side ? w - d : d, y);
      }
      ctx.lineTo(side ? w : 0, h);
      ctx.closePath();
      ctx.fill();
    }
  }

  _paintMask() {
    const ctx = this.maskCtx;
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, this.height);
    for (let x = 0; x < this.width; x++) ctx.lineTo(x, Math.round(this.surface[x]));
    ctx.lineTo(this.width, this.height);
    ctx.closePath();
    ctx.fill();
  }

  _carveCaves(count) {
    const ctx = this.maskCtx;
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < count; i++) {
      const x = this.rng.range(this.width * 0.18, this.width * 0.82);
      const top = this.surface[Math.floor(x)];
      const y = this.rng.range(top + 70, Math.min(this.height - 40, top + 210));
      const rx = this.rng.range(45, 110);
      const ry = this.rng.range(24, 55);
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, this.rng.range(-0.4, 0.4), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  /**
   * Все «верхи» в каждом столбце: где сверху вниз воздух сменяется землёй.
   * Нужны многоэтажной карте — трава рисуется на каждом этаже, а не только
   * на самой верхней кромке. Вместе с верхом запоминается толщина земли
   * под ним: полоса травы не должна свисать ниже тонкой плиты.
   */
  _findTops() {
    const { width: w, height: h, solid } = this;
    this.tops = new Array(w);
    for (let x = 0; x < w; x++) {
      const list = [];
      let prev = 0, start = -1;
      for (let y = 0; y < h; y++) {
        const v = solid[y * w + x];
        if (v && !prev) start = y;
        if (!v && prev && start >= 0) { list.push([start, y - start]); start = -1; }
        prev = v;
      }
      if (prev && start >= 0) list.push([start, h - start]);
      this.tops[x] = list;
      this.surface[x] = list.length ? list[0][0] : h;
    }
  }

  /** Полная перезапись solid[] из маски (alpha > 8 — порог тот же, что в stamp). Дорого — только при генерации. */
  _syncSolidFromMask() {
    const img = this.maskCtx.getImageData(0, 0, this.width, this.height).data;
    const solid = this.solid;
    for (let i = 0, p = 3; i < solid.length; i++, p += 4) {
      solid[i] = img[p] > 8 ? 1 : 0;
    }
  }

  // ------------------------------------------------------------- предметы

  /**
   * Впечатать предмет в землю: дерево, камень, ящик становятся частью
   * ландшафта — ловят снаряды, на них можно встать, взрыв выгрызает из них
   * куски, как из земли.
   *
   * Твердь — простой силуэт (shapes: прямоугольники и овалы в целых
   * координатах), а не альфа картинки: растр SVG в разных браузерах может
   * разойтись на пиксель, а земля у двух игроков по сети обязана совпадать.
   * Картинка рисуется поверх, в видимой текстуре, и откусывается взрывами
   * вместе с ней.
   *
   * solid пересчитывается из маски в задетом прямоугольнике, поэтому
   * звать только до первого взрыва (см. шапку файла) — Props так и делает.
   *
   * @param shapes [{kind:'rect'|'ellipse', x, y, w, h}] — мировые координаты
   * @param image  что нарисовать (необязательно) и где: {src, x, y, w, h}
   */
  stamp(shapes, image = null) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const ctx = this.maskCtx;
    ctx.fillStyle = '#fff';
    for (const s of shapes) {
      const x = Math.round(s.x), y = Math.round(s.y), w = Math.round(s.w), h = Math.round(s.h);
      ctx.beginPath();
      if (s.kind === 'ellipse') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      else ctx.rect(x, y, w, h);
      ctx.fill();
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h);
    }
    // solid[] — по маске в задетом прямоугольнике
    x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1);
    x1 = Math.min(this.width, x1 + 1); y1 = Math.min(this.height, y1 + 1);
    if (x1 > x0 && y1 > y0) {
      const img = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
      for (let y = y0, p = 3; y < y1; y++) {
        const row = y * this.width;
        for (let x = x0; x < x1; x++, p += 4) if (img[p] > 8) this.solid[row + x] = 1;
      }
    }
    if (image?.src) {
      for (const i of this._chunksIn(image.x, image.x + image.w)) {
        const chunk = this.chunks[i];
        chunk.ctx.setTransform(1, 0, 0, 1, -chunk.x0, 0);
        chunk.ctx.globalCompositeOperation = 'source-over';
        chunk.ctx.drawImage(image.src, image.x, image.y, image.w, image.h);
        this.dirtyChunks.add(i);
      }
    }
  }

  // ------------------------------------------------------------- разрушение

  /**
   * Вырезать круг из ландшафта: картинка (_paintCrater), маска
   * (destination-out) и `solid` — точной целой арифметикой
   * (_clearSolidCircle, dx² + dy² <= r²). Воронки, которые соперник и
   * дуэль восстанавливают из журнала, передавать с целым центром (так
   * делают GameScene.explode и Projectile._carve), иначе край круга
   * разъедется на пиксель.
   */
  destroyCircle(cx, cy, radius) {
    // Идёт показ чужого хода — сперва запомнить, что сейчас сотрём (checkpoint)
    if (this._undo) this._keep(cx - radius - 8, cx + radius + 8);
    this._paintCrater(cx, cy, radius);

    // Маска — для картинки и впечатывания; физика — по solid ниже
    this.maskCtx.globalCompositeOperation = 'destination-out';
    this.maskCtx.beginPath();
    this.maskCtx.arc(cx, cy, radius, 0, Math.PI * 2);
    this.maskCtx.fill();
    this.maskCtx.globalCompositeOperation = 'source-over';

    this._clearSolidCircle(cx, cy, radius);
  }

  /**
   * Насыпать круг земли — обратное destroyCircle (оружие «Ком земли»,
   * weapons/novel.js): картинка (_paintFill), маска (source-over) и solid
   * той же целой арифметикой. В журнале хода такая запись — {x, y, r, f: 1}
   * (net/protocol.applyState различает по f), центр — целый. Под точкой
   * отката показа — как воронка (_keep).
   */
  fillCircle(cx, cy, radius) {
    if (this._undo) this._keep(cx - radius - 8, cx + radius + 8);
    this._paintFill(cx, cy, radius);
    this.maskCtx.globalCompositeOperation = 'source-over';
    this.maskCtx.fillStyle = '#fff';
    this.maskCtx.beginPath();
    this.maskCtx.arc(cx, cy, radius, 0, Math.PI * 2);
    this.maskCtx.fill();
    const r2 = radius * radius;
    const x0 = Math.max(0, Math.floor(cx - radius)), x1 = Math.min(this.width - 1, Math.ceil(cx + radius));
    const y0 = Math.max(0, Math.floor(cy - radius)), y1 = Math.min(this.height - 1, Math.ceil(cy + radius));
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy, row = y * this.width;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        if (dx * dx + dy * dy <= r2) this.solid[row + x] = 1;
      }
    }
    // Задела плывущий островок — стала его землёй (terrainIsles.js)
    this.growIsles?.(cx, cy, radius);
  }

  // ------------------------------------------------------- откат показа

  /**
   * Точка отката: показ чужого хода (net/protocol.applyCommand) режет землю
   * по-настоящему — воронки видны в миг взрыва, бойцы и предметы падают в
   * них, — но итог земли приносит снимок (applyState → rollback, потом его
   * воронки). Воронки зрителя могли лечь на пиксель-другой иначе, чем у
   * ходившего, и без отката остались бы лишними дырами.
   *
   * Запоминается лениво, в destroyCircle перед первой правкой: solid —
   * копией целиком (3200×720 байт — дёшево), картинка и маска — только
   * задетых чанков. Повторный вызов при активной точке ничего не делает
   * (второй выстрел дробовика в том же ходу).
   */
  checkpoint() {
    if (!this._undo) this._undo = { solid: null, chunks: new Map() };
  }

  /** Есть ли незакрытая точка отката. */
  get hasCheckpoint() {
    return Boolean(this._undo);
  }

  /** Сохранить чанки в [x0, x1] (картинку и маску), если ещё не сохранены. */
  _keep(x0, x1) {
    const u = this._undo;
    if (!u.solid) {
      u.solid = this.solid.slice();
      // Сдвиги плывущих островков (terrainIsles.js) — тоже к точке отката
      // (рамки целиком: насыпь их растит — growIsles)
      u.isles = this.isles?.map((s) => ({ ...s })) ?? null;
    }
    for (const i of this._chunksIn(x0, x1)) {
      if (u.chunks.has(i)) continue;
      const ch = this.chunks[i];
      const pic = document.createElement('canvas');
      pic.width = ch.w;
      pic.height = this.height;
      pic.getContext('2d').drawImage(ch.canvas, 0, 0);
      // Маска — байт в байт: по ней режутся следующие воронки
      const mask = this.maskCtx.getImageData(ch.x0, 0, ch.w, this.height);
      u.chunks.set(i, { pic, mask });
    }
  }

  /**
   * Вернуть землю к точке отката (solid, маску и картинку задетых чанков)
   * и закрыть её. Точки нет — ничего.
   * @returns {boolean} было ли что откатывать
   */
  rollback() {
    const u = this._undo;
    this._undo = null;
    if (!u) return false;
    if (u.solid) this.solid.set(u.solid);
    for (const [i, { pic, mask }] of u.chunks) {
      const ch = this.chunks[i];
      const ctx = ch.ctx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, ch.w, this.height);
      ctx.drawImage(pic, 0, 0);
      this.maskCtx.putImageData(mask, ch.x0, 0);
      this.dirtyChunks.add(i);
    }
    if (u.isles) {
      u.isles.forEach((was, i) => { Object.assign(this.isles[i], was); });
      this.isles.forEach((_, i) => this.onIsleMove?.(i));
    }
    return Boolean(u.solid);
  }

  /**
   * Закрыть точку отката, оставив землю как есть: показ чужого хода по
   * записи оборвался, и ход дальше ведёт это устройство («Лобби»: бот
   * старшего доигрывает за ушедшего — game/track.js trackAdopt).
   */
  commit() {
    this._undo = null;
  }

  _clearSolidCircle(cx, cy, radius) {
    const r2 = radius * radius;
    const x0 = Math.max(0, Math.floor(cx - radius));
    const x1 = Math.min(this.width - 1, Math.ceil(cx + radius));
    const y0 = Math.max(0, Math.floor(cy - radius));
    const y1 = Math.min(this.height - 1, Math.ceil(cy + radius));
    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      const row = y * this.width;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        if (dx * dx + dy * dy <= r2) this.solid[row + x] = 0;
      }
    }
  }

  // ------------------------------------------------------------ запросы

  /**
   * Твердь ли пиксель. За пределами мира с любой стороны — пусто (стен
   * нет: за краем падают). Координаты усекаются `| 0` — к нулю, поэтому
   * x из (-1, 0) ещё попадает в столбец 0.
   */
  solidAt(x, y) {
    const ix = x | 0, iy = y | 0;
    if (ix < 0 || ix >= this.width) return false;
    if (iy < 0 || iy >= this.height) return false;
    return this.solid[iy * this.width + ix] === 1;
  }

  /** Есть ли твердь в горизонтальном отрезке строки y. */
  solidInRow(x0, x1, y) {
    const iy = y | 0;
    if (iy < 0 || iy >= this.height) return false;
    const a = Math.max(0, x0 | 0);
    const b = Math.min(this.width - 1, x1 | 0);
    const row = iy * this.width;
    for (let x = a; x <= b; x++) if (this.solid[row + x] === 1) return true;
    return false;
  }

  /** Есть ли твердь в прямоугольнике. */
  solidInRect(x0, y0, x1, y1) {
    const ax = Math.max(0, x0 | 0), bx = Math.min(this.width - 1, x1 | 0);
    const ay = Math.max(0, y0 | 0), by = Math.min(this.height - 1, y1 | 0);
    for (let y = ay; y <= by; y++) {
      const row = y * this.width;
      for (let x = ax; x <= bx; x++) if (this.solid[row + x] === 1) return true;
    }
    return false;
  }

  /** Первый твёрдый пиксель сверху вниз в столбце x. null — земли нет. */
  surfaceYAt(x, fromY = 0) {
    const ix = x | 0;
    if (ix < 0 || ix >= this.width) return null;
    for (let y = Math.max(0, fromY | 0); y < this.height; y++) {
      if (this.solid[y * this.width + ix] === 1) return y;
    }
    return null;
  }

  /**
   * Трассировка отрезка по пикселям (шаг 1px) — это и есть защита
   * от «проскока» сквозь тонкую землю внутри подшага.
   * @returns {{hit:boolean, x, y, freeX, freeY}} точка первого касания
   *   (x, y) и последняя свободная перед ней (freeX, freeY); без касания —
   *   обе равны концу отрезка
   */
  raycast(x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(dist));
    const sx = dx / steps, sy = dy / steps;
    let px = x0, py = y0;
    for (let i = 1; i <= steps; i++) {
      const x = x0 + sx * i;
      const y = y0 + sy * i;
      if (this.solidAt(x, y)) {
        return { hit: true, x, y, freeX: px, freeY: py };
      }
      px = x; py = y;
    }
    return { hit: false, x: x1, y: y1, freeX: x1, freeY: y1 };
  }

  /**
   * Нормаль поверхности в точке: усреднённое направление «в сторону воздуха».
   * Нужна для отскока гранаты.
   */
  normalAt(x, y, r = 4) {
    let nx = 0, ny = 0;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx === 0 && dy === 0) continue;
        if (this.solidAt(x + dx, y + dy)) { nx -= dx; ny -= dy; }
      }
    }
    const len = Math.hypot(nx, ny);
    if (len < 1e-4) return { x: 0, y: -1 };
    return { x: nx / len, y: ny / len };
  }

  /**
   * Короткая свёртка геометрии — для сверки карты между игроками (входит
   * в снимок и stateHash): FNV по верху земли в каждом 16-м столбце.
   * Формулу и шаг не менять — у соперника старая версия считает так же.
   */
  hash() {
    let h = 2166136261;
    for (let x = 0; x < this.width; x += 16) {
      const y = this.surfaceYAt(x, 0) ?? -1;
      h ^= y | 0;
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16);
  }

  /**
   * Места, где боец может стоять, на всех этажах: [{x, y}], y — ноги.
   * Обычной карте хватает isSpawnable (одна поверхность на столбец).
   */
  standSpots(step = 8, margin = 50) {
    const out = [];
    if (!this.tops) return out;
    for (let x = margin; x < this.width - margin; x += step) {
      for (const [top] of this.tops[x]) {
        if (top < 60 || top > CFG.DROWN_Y - 70) continue;
        // Над головой должно быть свободно, под ногами — ровно: край плиты
        // и клин у её конца не годятся
        if (this.solidInRect(x - 14, top - 46, x + 14, top - 5)) continue;
        if (!this.solidAt(x - 12, top + 6) || !this.solidAt(x + 12, top + 6)) continue;
        out.push({ x, y: top - 1 });
      }
    }
    return out;
  }

  /** Свободна ли колонка сверху — для выбора точек спавна. */
  isSpawnable(x) {
    const top = this.surfaceYAt(x, 0);
    if (top === null) return false;
    if (top > CFG.DROWN_Y - 60) return false;      // слишком близко к воде
    if (this.solidInRect(x - 14, top - 40, x + 14, top - 4)) return false; // низкий потолок
    return true;
  }
}

mixin(Terrain, TerrainPaint, TerrainIsles);

/**
 * Толщина каменной стены башни на высоте y (side: 0 — левая, 1 — правая).
 * Нужна и генерации этажей (shapes.js): к стене либо прирастают, либо
 * оставляют просвет, в который пролезет боец.
 */
export function wallEdge(y, side) {
  const k = side * 3.1;
  return 22 + Math.sin(y / 41 + k) * 7 + Math.sin(y / 13 + k * 2) * 3;
}

/** Оконная функция острова: 1 в центре, плавно к 0 у краёв. */
function islandWindow(t, edge) {
  const e = Math.min(t, 1 - t) / edge;
  if (e >= 1) return 1;
  if (e <= 0) return 0;
  return e * e * (3 - 2 * e);
}
