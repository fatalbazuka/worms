/**
 * Видимая текстура земли — методы Terrain, примешанные к
 * Terrain.prototype (Terrain.js).
 *
 * Только картинка: тело земли (тайл темы или запасной градиент),
 * обрезанное маской, детали места (terrainDetails.js), тень снизу, блик и
 * тёмная обводка по краю, полоса травы на каждом «верхе», опалённая
 * кромка воронок. Физика по `solid` отсюда не меняется, ГПСЧ не тратится.
 *
 * Текстура нарезана на вертикальные чанки шириной CHUNK_W (Terrain): после
 * взрыва в GPU заливается только задетый кусок (dirtyChunks забирает
 * GameScene). Внутри чанка холст сдвинут так, что рисование идёт в
 * мировых координатах — формулы одни для всех кусков.
 *
 * tools/passability.mjs подменяет _paintTexture пустышкой (без браузера
 * текстура не нужна) — имя не менять.
 */
import { CFG } from '../config.js';
import { planDetails, paintDetails } from './terrainDetails.js';

export const TerrainPaint = {
  /**
   * Подключить текстуры темы: тайл земли и полосу верхнего слоя.
   * Вызывается до generate(); если текстур нет — рисуются запасные цвета.
   */
  setTextures({ soil = null, grass = null } = {}) {
    this.grassImage = grass;
    for (const chunk of this.chunks) {
      chunk.pattern = soil ? chunk.ctx.createPattern(soil, 'repeat') : null;
    }
  },

  /**
   * Перерисовать видимую текстуру во всех чанках (в конце генерации).
   * Читает маску — поэтому только до первого взрыва, пока маска и `solid`
   * совпадают (см. шапку Terrain.js).
   */
  _paintTexture() {
    const b = this.biome;
    const h = this.height;
    const grass = this.grassImage;
    // Насколько полоса травы выступает над линией поверхности. Держим
    // небольшим: визуальная кромка не должна заметно расходиться с той,
    // по которой считается физика, иначе игрок мажет.
    const over = grass ? Math.round(grass.height * (b.grassOver ?? 0.2)) : 0;
    // Детали места (блики льда) — раскладка один раз, своим потоком
    if (this.look && this._details === undefined) this._details = planDetails(this, this.look, this.decorSeed ?? 0);

    for (let i = 0; i < this.chunks.length; i++) {
      const chunk = this.chunks[i];
      const ctx = chunk.ctx;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, chunk.w, h);
      ctx.setTransform(1, 0, 0, 1, -chunk.x0, 0);

      const x0 = chunk.x0, x1 = chunk.x0 + chunk.w;

      // --- тело земли ---
      if (chunk.pattern) {
        ctx.fillStyle = chunk.pattern;
      } else {
        const grad = ctx.createLinearGradient(0, CFG.GROUND_BASE - 340, 0, h);
        grad.addColorStop(0, b.fallback.fill);
        grad.addColorStop(1, b.fallback.fillDark);
        ctx.fillStyle = grad;
      }
      ctx.fillRect(x0, 0, chunk.w, h);

      // Обрезаем тело по маске
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(this.maskCanvas, 0, 0);
      ctx.globalCompositeOperation = 'source-over';

      // Объём и контур — в стиле персонажей: снизу у плит тень, по краю
      // земли тёмная обводка. Только картинка: физика по маске не меняется
      paintDetails(ctx, this._details, x0, x1);
      this._shade(chunk);

      // --- верхний слой (трава / песок / снег) ---
      // Рисуется ПОСЛЕ обрезки, вертикальными срезами по одному пикселю:
      // так полоса точно повторяет рельеф и её кромка торчит над землёй,
      // а не срезается маской.
      if (grass) {
        const gw = grass.width, gh = grass.height;
        for (let x = x0; x < x1; x++) {
          const sx = ((x % gw) + gw) % gw;
          if (this.tops) {
            for (const [y, thick] of this.tops[x]) {
              const hh = Math.min(gh, thick + over);
              ctx.drawImage(grass, sx, 0, 1, hh, x, y - over, 1, hh);
            }
          } else {
            ctx.drawImage(grass, sx, 0, 1, gh, x, this.surface[x] - over, 1, gh);
          }
        }
      } else if (this.tops) {
        ctx.fillStyle = b.fallback.rim;
        for (let x = x0; x < x1; x++) {
          for (const [y, thick] of this.tops[x]) ctx.fillRect(x, y, 1, Math.min(14, thick));
        }
      } else {
        ctx.fillStyle = b.fallback.rim;
        ctx.beginPath();
        ctx.moveTo(x0, this.surface[x0]);
        for (let x = x0; x < x1; x++) ctx.lineTo(x, this.surface[x]);
        for (let x = x1 - 1; x >= x0; x--) ctx.lineTo(x, this.surface[x] + 14);
        ctx.closePath();
        ctx.fill();
      }

      this.dirtyChunks.add(i);
    }
  },

  /**
   * Полоса маски у края: пиксели земли, у которых в (dx, dy) уже пусто
   * (или, если outside, — пустота рядом с землёй). Холст размером с чанк.
   */
  _edgeBand(chunk, offsets, outside = false) {
    const c = this._tmp ??= document.createElement('canvas');
    c.width = chunk.w; c.height = this.height;
    const t = c.getContext('2d');
    t.setTransform(1, 0, 0, 1, -chunk.x0, 0);
    if (outside) {
      // Расширенная маска минус сама маска — кольцо снаружи
      for (const [dx, dy] of offsets) t.drawImage(this.maskCanvas, dx, dy);
      t.globalCompositeOperation = 'destination-out';
      t.drawImage(this.maskCanvas, 0, 0);
    } else {
      t.drawImage(this.maskCanvas, 0, 0);
      t.globalCompositeOperation = 'destination-out';
      for (const [dx, dy] of offsets) t.drawImage(this.maskCanvas, dx, dy);
    }
    t.globalCompositeOperation = 'source-over';
    t.setTransform(1, 0, 0, 1, 0, 0);
    return c;
  },

  /** Залить полосу цветом и положить на чанк. */
  _paintBand(chunk, band, color, alpha) {
    const t = band.getContext('2d');
    t.globalCompositeOperation = 'source-in';
    t.fillStyle = color;
    t.fillRect(0, 0, band.width, band.height);
    t.globalCompositeOperation = 'source-over';
    const ctx = chunk.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = alpha;
    ctx.drawImage(band, 0, 0);
    ctx.restore();
  },

  /** Объём края: тень снизу, светлая грань сбоку, обводка снаружи (3 px). */
  _shade(chunk) {
    const outline = this.biome.outline ?? '#1a1410';
    // Тень у нижнего края: мягкая широкая и плотная узкая
    this._paintBand(chunk, this._edgeBand(chunk, [[0, -16]]), '#000', 0.22);
    this._paintBand(chunk, this._edgeBand(chunk, [[0, -6]]), '#000', 0.25);
    // Светлый край слева и справа — лёгкий блик на гранях
    this._paintBand(chunk, this._edgeBand(chunk, [[5, 0]]), '#fff', 0.08);
    // Обводка снаружи, 3 px
    const ring = [];
    for (let a = 0; a < 16; a++) ring.push([Math.round(Math.cos((a / 16) * 6.283) * 3), Math.round(Math.sin((a / 16) * 6.283) * 3)]);
    this._paintBand(chunk, this._edgeBand(chunk, ring, true), outline, 0.9);
  },

  /**
   * Воронка в видимой текстуре (destroyCircle): опалённая кромка и тёмная
   * обводка по уже существующей земле, потом сама дыра.
   */
  _paintCrater(cx, cy, radius) {
    const scorchR = radius + 7;

    for (const i of this._chunksIn(cx - scorchR, cx + scorchR)) {
      const chunk = this.chunks[i];
      const ctx = chunk.ctx;
      ctx.setTransform(1, 0, 0, 1, -chunk.x0, 0);

      // 1. Опалённая кромка: source-atop красит только по уже существующей
      // земле; поверх — тёмная обводка по краю воронки, как у всей земли
      ctx.globalCompositeOperation = 'source-atop';
      ctx.globalAlpha = 0.6;
      ctx.fillStyle = this.biome.scorch;
      ctx.beginPath();
      ctx.arc(cx, cy, scorchR, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = this.biome.outline ?? '#1a1410';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, radius + 1.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // 2. Сама воронка
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';

      this.dirtyChunks.add(i);
    }
  },

  /**
   * Насыпанная земля в видимой текстуре (Terrain.fillCircle): тело темы
   * (тайл или запасной цвет), светлая шапка сверху и тёмная обводка.
   */
  _paintFill(cx, cy, radius) {
    const b = this.biome;
    for (const i of this._chunksIn(cx - radius - 4, cx + radius + 4)) {
      const chunk = this.chunks[i];
      const ctx = chunk.ctx;
      ctx.setTransform(1, 0, 0, 1, -chunk.x0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = chunk.pattern ?? b.fallback?.fill ?? '#8a5a35';
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
      // Шапка: верхняя треть светлее — видно, что насыпано свежее
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = b.fallback?.rim ?? '#c9a26b';
      ctx.beginPath();
      ctx.arc(cx, cy, radius, Math.PI * 1.15, Math.PI * 1.85);
      ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = b.outline ?? '#1a1410';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, radius - 1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      this.dirtyChunks.add(i);
    }
  },
};
