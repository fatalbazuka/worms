/**
 * Геометрия кусков башни: контуры плит, столбиков и стен и проверка
 * просветов между ними (Pieces). Случайности здесь нет — её берут
 * вызывающие (towerLayouts.js) и передают готовые числа.
 *
 * Главное правило — PASS: новый кусок земли с каждым соседом либо
 * срастается, либо оставляет просвет не уже PASS, в который пролезает
 * боец. Уже — щель: её видно, а пройти нельзя. Держится это правило
 * здесь, а проверяется tools/passability.mjs и tests/terrain.mjs.
 *
 * Единицы — пиксели мира; контур — массив точек [[x, y], …], замкнутый
 * неявно (последняя точка соединяется с первой).
 */
import { CFG } from '../config.js';
import { wallEdge } from './Terrain.js';

/**
 * Просвет между кусками земли, в который боец пролезает с запасом: корпус
 * CFG.WORM_W x CFG.WORM_H (Worm.bodyClear) и ещё десяток пикселей. Уже —
 * щель: её видно, а пройти нельзя, и боец на этаже застревает.
 * Им же пользуются Props (место под укрытие) и пещеры (ширина хода).
 */
export const PASS = CFG.WORM_H + 12;

/**
 * Контур плиты: верх волнистый, но пологий (по нему ходят), низ грубее,
 * к краям — клин. wave — [f1, f2, p1, p2]: частоты (рад/px) и фазы,
 * разыгранные заранее (slabPlan в towerLayouts.js).
 */
export function slabOutline(x0, x1, yTop, thick, [f1, f2, p1, p2]) {
  const top = [], bottom = [];
  for (let x = x0; x <= x1; x += 8) {
    const edge = Math.min(1, Math.min(x - x0, x1 - x) / 34);
    const k = edge * edge * (3 - 2 * edge);
    const wave = Math.sin(x * f1 + p1) * 6 + Math.sin(x * f2 + p2) * 2;
    const mid = yTop + thick / 2;
    top.push([x, mid - (thick / 2 - wave) * k - 3]);
    bottom.push([x, mid + (thick / 2 + Math.sin(x * f2 * 1.7 + p1) * 7) * k + 3]);
  }
  return [...top, ...bottom.reverse()];
}

/** Контур столбика от y0 к кончику y1 шириной w у основания; закруглённый кончик — тремя точками. */
export function spikeOutline(x, y0, y1, w) {
  const s = Math.sign(y1 - y0);
  return [[x - w / 2, y0], [x + w / 2, y0], [x + w * 0.28, y1], [x + w * 0.14, y1 + s * 4.5],
    [x, y1 + s * 6], [x - w * 0.14, y1 + s * 4.5], [x - w * 0.28, y1]];
}

/** Контур каменной стены (Terrain._addWalls) — с ней тоже не оставляем щелей. */
export function wallOutline(W, H, side) {
  const pts = [[side ? W : 0, 0]];
  for (let y = 0; y <= H; y += 8) pts.push([side ? W - wallEdge(y, side) : wallEdge(y, side), y]);
  pts.push([side ? W : 0, H]);
  return pts;
}

/** Сдвиги по порядку удалённости: [dx, dy] в пределах ±mx, ±my с шагом step. */
export function nudges(mx, my, step) {
  const out = [];
  for (let dx = -mx; dx <= mx; dx += step) for (let dy = -my; dy <= my; dy += step) out.push([dx, dy]);
  return out.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
}

function bbox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

function boxGap(a, b) {
  return Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]));
}

function pointSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function segDist(ax, ay, bx, by, cx, cy, dx, dy) {
  const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
  const d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  if (((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0))) return 0;
  return Math.min(pointSeg(ax, ay, cx, cy, dx, dy), pointSeg(bx, by, cx, cy, dx, dy),
    pointSeg(cx, cy, ax, ay, bx, by), pointSeg(dx, dy, ax, ay, bx, by));
}

function inside(px, py, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Расстояние между контурами (0 — пересекаются); дальше cap не считаем. */
function polyDist(a, b, cap = PASS) {
  if (boxGap(a.box, b.box) >= cap) return cap;
  if (inside(a.pts[0][0], a.pts[0][1], b.pts) || inside(b.pts[0][0], b.pts[0][1], a.pts)) return 0;
  let best = cap;
  const A = a.pts, B = b.pts, bb = b.box;
  for (let i = 0; i < A.length; i++) {
    const [ax, ay] = A[i], [bx, by] = A[(i + 1) % A.length];
    if (Math.min(ax, bx) - bb[2] >= best || bb[0] - Math.max(ax, bx) >= best
      || Math.min(ay, by) - bb[3] >= best || bb[1] - Math.max(ay, by) >= best) continue;
    for (let j = 0; j < B.length; j++) {
      const [cx, cy] = B[j], [dx, dy] = B[(j + 1) % B.length];
      const d = segDist(ax, ay, bx, by, cx, cy, dx, dy);
      if (d < best) { best = d; if (!best) return 0; }
    }
  }
  return best;
}

/**
 * Нарисованные куски башни. Новый кусок с каждым соседом либо срастается,
 * либо оставляет просвет не уже PASS. Щель с соседом, к которому кусок
 * прирос через общий третий (две сосульки под одним карнизом, два
 * столбика на полу), — тупик, а не проход: её не считаем. Кроме стены:
 * она волнистая, и за узким устьем у неё бывает ниша, куда видно, а не
 * пролезть, — со стеной только стык или проход.
 */
export class Pieces {
  constructor() { this.list = []; }

  /** Запомнить нарисованный контур. @returns кусок {pts, box, touch} */
  add(pts) {
    const p = { pts, box: bbox(pts), touch: new Set() };
    for (const q of this.list) {
      if (polyDist(p, q, 1) === 0) { p.touch.add(q); q.touch.add(p); }
    }
    this.list.push(p);
    return p;
  }

  /** Куски, с которыми контур соприкасается. */
  touching(pts) {
    const p = { pts, box: bbox(pts) };
    return this.list.filter((q) => polyDist(p, q, 1) === 0);
  }

  /** Встанет ли контур без щелей. apart — куски, к которым и прирастать нельзя (только проход). */
  fits(pts, apart = null) {
    const p = { pts, box: bbox(pts) };
    const touch = [], near = [];
    for (const q of this.list) {
      const d = polyDist(p, q);
      if (d < PASS && apart?.includes(q)) return false;
      if (d === 0) touch.push(q);
      else if (d < PASS) near.push(q);
    }
    return near.every((q) => !q.wall && touch.some((c) => !c.wall && c.touch.has(q)));
  }
}
