/**
 * Башня: маска арены целиком — основание-остров, этажи, карнизы, вулкан
 * или астероиды. buildTower — это SHAPES.tower.build (shapes.js), его
 * зовёт Terrain.generate с генератором формы shapeRng(seed).
 *
 * Форма по месту — terrain.layout (из вида башни, TOWER_VARIANTS):
 *   floors    — обычные этажи (без layout: классика, ветреная);
 *   shelves   — Ледник: карнизы от стен зигзагом, сосульки, глыбы;
 *   caldera   — Жерло: вулкан с кратером, выступы, обломки;
 *   asteroids — Космос: маленькое основание и ряды камней.
 *
 * ГЛАВНОЕ: каждый вызов rng()/r() — шаг одного потока, и порядок вызовов
 * и есть карта. Переставить строки, сделать ленивым ранний розыгрыш
 * (волна плиты в slabPlan берётся сразу, а контур — потом) или добавить
 * лишний вызов — значит поменять башни на всех зёрнах: и проверенные
 * бои «Подъёма» и испытаний, и начатые дуэли (обе стороны строят карту
 * от зерна). После правки сверять: node tools/passability.mjs и
 * tests/terrain.mjs.
 *
 * Рисуется контурами в маску (terrain.maskCtx: только операции, которые
 * умеет холст-заглушка tools/passability.mjs) и одновременно кладётся в
 * Pieces — проверку просветов PASS (shapeGeometry.js). Единицы — px мира.
 */
import { CFG } from '../config.js';
import { Pieces, slabOutline, spikeOutline, wallOutline, nudges } from './shapeGeometry.js';

/**
 * Нарисовать башню в маску terrain (terrain.width x terrain.height).
 * Набор инструментов g, общий для всех форм, держит порядок розыгрыша.
 */
export function buildTower(terrain, rng) {
  const ctx = terrain.maskCtx;
  const W = terrain.width, H = terrain.height;
  const r = (a, b) => a + rng() * (b - a);
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#ffffff';

  // Всё нарисованное — контурами: новый кусок к соседу либо прирастает,
  // либо оставляет просвет, в который пролезет боец (см. Pieces)
  const walls = Boolean(terrain.walls);
  const pieces = new Pieces();
  const wallPieces = walls ? [0, 1].map((side) => Object.assign(pieces.add(wallOutline(W, H, side)), { wall: true })) : [];
  const fill = (pts) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fill();
    pieces.add(pts);
  };

  // Плита с неровными краями. Случайность (волна) берётся сразу, а
  // контур — когда спросят, с другим местом и концами: глыбу ставят,
  // когда известен карниз над ней, полочку укорачивают до прохода.
  const slabPlan = (x0, x1, yTop, thick) => {
    const wave = [r(0.018, 0.03), r(0.05, 0.08), r(0, 6.3), r(0, 6.3)];
    return (dx = 0, dy = 0, a = x0 + dx, b = x1 + dx) => slabOutline(a, b, yTop + dy, thick, wave);
  };
  const slab = (x0, x1, yTop, thick) => fill(slabPlan(x0, x1, yTop, thick)());
  // Столбик: сверху вниз от потолка (сталактит) или снизу вверх от пола
  const spike = (x, y0, y1, w) => {
    ctx.beginPath();
    ctx.moveTo(x - w / 2, y0);
    ctx.lineTo(x + w / 2, y0);
    ctx.lineTo(x + w * 0.28, y1);
    ctx.quadraticCurveTo(x, y1 + Math.sign(y1 - y0) * 12, x - w * 0.28, y1);
    ctx.closePath();
    ctx.fill();
    pieces.add(spikeOutline(x, y0, y1, w));
  };
  // Сталактит, сосулька, столбик: если кончик оставляет щель с землёй
  // напротив (боец под ним не пролезет, а просвет видно) — короче; совсем
  // не помещается — не растёт. Дорастать до земли напротив тоже нельзя:
  // сосулька, упёршаяся в глыбу, закрывала карман
  const spikeFit = (x, y0, y1, w) => {
    const s = Math.sign(y1 - y0);
    const roots = pieces.touching(spikeOutline(x, y0, y0 + s * 8, w));
    for (let len = Math.abs(y1 - y0); len >= 20; len -= 5) {
      const pts = spikeOutline(x, y0, y0 + s * len, w);
      if (pieces.fits(pts) && pieces.touching(pts).every((q) => roots.includes(q))) { spike(x, y0, y0 + s * len, w); return; }
    }
  };
  // Поставить кусок туда, где он не оставит щелей: из вариантов
  // (контуров) — первый подходящий; ни один не подошёл — первый
  // (apart — к чему не прирастать; fallback — рисовать ли первый, если ни один)
  const settle = (variants, { apart = null, fallback = true } = {}) => {
    for (const v of variants) {
      const pts = v();
      if (pieces.fits(pts, apart)) { fill(pts); return; }
    }
    if (fallback) fill(variants[0]());
  };
  // levels — этажи формы снизу вверх {y, parts: [[x0, x1]]}: по ним ставятся
  // ступеньки (addSteps). Пишут их не все формы — у вулкана и астероидов
  // и так лесенка из выступов и камней
  const g = { ctx, W, H, r, rng, walls, wallPieces, pieces, fill, slab, slabPlan, spikeFit, settle, levels: [] };

  // Своя форма у места (вид башни задаёт terrain.layout): ледяные
  // карнизы, вулкан, астероиды. Без неё — обычные этажи
  (TOWER_LAYOUTS[terrain.layout] ?? TOWER_LAYOUTS.floors)(g);
  // Ступеньки — правило партии (match.js climb). Строго после формы: поток
  // случайности у формы тот же, и без climb карта по зерну прежняя
  if (terrain.climb) addSteps(g);
}

/** Ступенька: на сколько px её верх ниже верха этажа над ней (прыжок — 68 px). */
const STEP_BELOW = 56;

/**
 * Ступеньки между этажами: на каждый пролёт — короткая плитка у края
 * верхнего этажа, снаружи от него, на STEP_BELOW ниже его верха. С неё
 * на этаж выше запрыгивают, а снизу до неё короткий и верный бросок троса
 * в плоскую площадку, а не в кромку. Так нижний догоняет верхнего за ход,
 * а не за два.
 *
 * Ставится только в пустоте: ни с чем не срастается, до соседей — проход
 * не уже бойца (Pieces.fits), над ней — место встать. Не нашлось места
 * у краёв — пролёт остаётся без ступеньки.
 */
function addSteps(g) {
  const { W, r, rng, pieces, slabPlan, fill, levels } = g;
  const box = (x0, x1, y0, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  for (let i = 1; i < levels.length; i++) {
    const up = levels[i], down = levels[i - 1];
    const y = up.y + STEP_BELOW;
    // Пролёт низкий — ступенька не нужна (и не влезет над нижним)
    if (down.y - y < 70) continue;
    // Края верхнего этажа, у которых снаружи открыто (не у стены)
    const tips = [];
    for (const [a, b] of up.parts) {
      if (a > 60) tips.push({ x: a, dir: -1 });
      if (b < W - 60) tips.push({ x: b, dir: 1 });
    }
    if (rng() < 0.5) tips.reverse();
    const w = r(84, 110), thick = r(24, 30);
    let placed = false;
    for (const tip of tips) {
      for (const off of [44, 64, 88, 116]) {
        const x0 = tip.dir > 0 ? tip.x + off : tip.x - off - w;
        const x1 = x0 + w;
        if (x0 < 24 || x1 > W - 24) continue;
        const pts = slabPlan(x0, x1, y, thick)();
        // Над ступенькой — место встать бойцу (с запасом)
        if (pieces.touching(pts).length || pieces.touching(box(x0, x1, y - 44, y - 2)).length) continue;
        if (!pieces.fits(pts)) continue;
        fill(pts);
        placed = true;
        break;
      }
      if (placed) break;
    }
  }
}

/**
 * Основание башни — остров, края уходят под воду (у стен — до стен).
 * width — доля ширины, lift — горб посередине (px), amp — размах двух
 * волн берега (px). Тянет из rng два числа: частоту и фазу.
 */
function baseIsland({ W, H, r, fill, walls }, { y = H - 245, width = 1, lift = 0, amp = [22, 6] } = {}) {
  const f = r(0.006, 0.011), ph = r(0, 6.3);
  const x0 = (W * (1 - width)) / 2, x1 = W - x0;
  const pts = [[x0, H]];
  for (let x = x0; x <= x1; x += 6) {
    const e = Math.min(1, Math.min(x - x0, x1 - x) / 90);
    // Между стеной и уходящим под воду краем оставалась расщелина до самой
    // воды — узкая, боец в ней застревал. Со стенами остров доходит до них
    const k = walls && width >= 1 ? 1 : e * e * (3 - 2 * e);
    // lift — горб посередине (вулкан начинается с холма)
    const hump = lift * Math.max(0, 1 - Math.abs(x - W / 2) / (W * 0.35)) ** 2;
    const yy = y - hump + Math.sin(x * f + ph) * amp[0] + Math.sin(x * 0.031 + ph * 2) * amp[1];
    pts.push([x, yy + (CFG.WATER_Y + 50 - yy) * (1 - k)]);
  }
  pts.push([x1, H]);
  fill(pts);
}

/**
 * Укороченные варианты плиты plan (slabPlan) — для полочки, которая до
 * соседа либо оставляет проход, либо дотягивается: по 8 px с одного края,
 * пока длина не меньше 60 px. fromLeft — укорачивать левый край.
 */
function shortened(plan, x0, x1, fromLeft) {
  const variants = [];
  for (let cut = 0; cut <= x1 - x0 - 60; cut += 8) {
    variants.push(() => (fromLeft ? plan(0, 0, x0 + cut, x1) : plan(0, 0, x0, x1 - cut)));
  }
  return variants;
}

/**
 * Формы башни по месту. Каждая рисует маску целиком; что встать есть где,
 * проверяет tests/single.mjs (все бои кампании собираются), что щелей
 * уже бойца нет — tools/passability.mjs.
 */
const TOWER_LAYOUTS = {
  /**
   * Обычные этажи: остров-основание и пять уровней. Через один — две
   * плиты с проёмом посередине и одна по центру с полочками у стен.
   * Проёмы друг над другом не стоят: насквозь башню не простреливает,
   * но с этажа на этаж всегда есть куда зацепиться.
   */
  floors(g) {
    const { W, H, r, rng, slab, slabPlan, spikeFit, settle } = g;
    const baseY = H - 245;
    baseIsland(g, { y: baseY, amp: [26, 7] });

    // Полочка у края этажа: до плиты рядом — либо проход шире бойца
    // (полочка короче), либо стык (дотягивается до плиты reach). dir 1 — слева.
    const shelf = (x0, x1, yTop, thick, dir, reach) => {
      const plan = slabPlan(x0, x1, yTop, thick);
      settle([
        ...shortened(plan, x0, x1, dir < 0),
        () => (dir > 0 ? plan(0, 0, x0, reach + 24) : plan(0, 0, reach - 24, x1)),
      ], { fallback: false });
    };

    const levels = 5, gap = 212;
    const floors = [];
    g.levels.push({ y: baseY, parts: [[0, W]] });
    for (let k = 1; k <= levels; k++) {
      const y = baseY - gap * k + r(-14, 14);
      const thick = r(48, 64);
      const split = (k % 2 === 1) !== (rng() < 0.12);
      if (split) {
        const hole = r(150, 200), cx = W / 2 + r(-70, 70);
        const a = [r(20, 60), cx - hole / 2], b = [cx + hole / 2, W - r(20, 60)];
        slab(a[0], a[1], y, thick);
        slab(b[0], b[1], y, thick);
        floors.push({ y, thick, parts: [a, b] });
        g.levels.push({ y, parts: [a, b] });
      } else {
        const half = r(150, 205), cx = W / 2 + r(-50, 50);
        const parts = [[cx - half, cx + half]];
        slab(cx - half, cx + half, y, thick);
        // Полочки у краёв — не всегда: за них цепляются и с них сбивают.
        // Сталактитов под ними нет (узкие), поэтому в parts они не идут
        if (rng() < 0.6) { const w = r(84, 110); shelf(12, 12 + w, y + r(-30, 30), thick * 0.8, 1, cx - half); }
        if (rng() < 0.6) { const w = r(84, 110); shelf(W - 12 - w, W - 12, y + r(-30, 30), thick * 0.8, -1, cx + half); }
        floors.push({ y, thick, parts });
        g.levels.push({ y, parts });
      }
    }
    // Сталактиты под плитами (укрытие и зацеп) и пара столбиков на полу
    for (const fl of floors) {
      for (const [x0, x1] of fl.parts) {
        if (x1 - x0 < 200 || rng() < 0.45) continue;
        const sx = r(x0 + 60, x1 - 60);
        spikeFit(sx, fl.y + fl.thick - 6, fl.y + fl.thick + r(55, 95), r(40, 58));
      }
    }
    for (let i = 0; i < 2; i++) {
      const x = r(120, W - 120);
      spikeFit(x, baseY + 30, baseY - r(45, 75), r(46, 64));
    }
  },

  /**
   * Ледник: карнизы растут поочерёдно от левой и правой стены, зигзагом
   * вверх; снизу свисают сосульки. Посередине — пара ледяных глыб.
   */
  shelves(g) {
    const { W, H, r, rng, slab, slabPlan, spikeFit, settle } = g;
    const baseY = H - 245;
    baseIsland(g, { y: baseY });
    const n = 7, gap = (baseY - 150) / n;
    g.levels.push({ y: baseY, parts: [[0, W]] });
    // Глыба карниза ставится на следующем шаге, когда известен карниз над
    // ней: висела вплотную под ним, и боец на ней не помещался
    let block = null;
    for (let i = 1; i <= n; i++) {
      const y = baseY - gap * i + r(-10, 10);
      const left = i % 2 === 1;
      const len = r(W * 0.5, W * 0.68);
      const [x0, x1] = left ? [-20, len] : [W - len, W + 20];
      const thick = r(40, 52);
      slab(x0, x1, y, thick);
      g.levels.push({ y, parts: [[x0, x1]] });
      if (block) { block(); block = null; }
      // Сосульки под карнизом — укрытие и зацеп
      for (let k = 0; k < 3; k++) {
        if (rng() < 0.35) continue;
        const sx = left ? r(60, len - 50) : r(W - len + 50, W - 60);
        spikeFit(sx, y + thick - 6, y + thick + r(40, 85), r(26, 40));
      }
      // Ледяная глыба по другую сторону — не всегда. Не влезает с проходом
      // нигде рядом — прирастает к стене
      if (rng() < 0.55) {
        const cx = left ? r(W * 0.72, W - 70) : r(70, W * 0.28);
        const bx0 = cx - r(45, 65), bx1 = cx + r(45, 65);
        const plan = slabPlan(bx0, bx1, y + r(-60, -30), r(34, 42));
        const moves = nudges(64, 60, 8);
        block = () => settle([
          ...moves.map(([dx, dy]) => () => plan(dx, dy)),
          ...moves.map(([dx, dy]) => () => (left ? plan(0, dy, bx0 + dx, W + 20) : plan(0, dy, -20, bx1 + dx))),
        ]);
      }
    }
    if (block) block();
  },

  /**
   * Жерло: посередине вулкан — конус с кратером, на склонах выступы; над
   * кратером и по бокам парят обломки скал.
   */
  caldera(g) {
    const { ctx, W, H, r, rng, walls, pieces, slabPlan, settle } = g;
    const baseY = H - 245;
    baseIsland(g, { y: baseY, lift: 40 });
    // Конус: от широкого подножия к кратеру. Шаги — целые: дробный шаг не
    // доходил до подножия справа, и замыкающая линия срезала склон клином
    const peakY = baseY - r(560, 640), rimW = r(130, 170), footW = W * 0.82;
    const cx = W / 2 + r(-30, 30);
    const slope = (s, t) => [cx + s * (footW / 2 - (footW / 2 - rimW / 2) * t - Math.sin(t * 9) * 8),
      baseY + 30 - (baseY + 30 - peakY) * t ** 0.8];
    const ax = cx - rimW / 2 + 18, bx = cx + rimW / 2 - 18;
    ctx.beginPath();
    ctx.moveTo(cx - footW / 2, baseY + 30);
    for (let i = 0; i <= 20; i++) ctx.lineTo(...slope(-1, i / 20));
    // Кратер: впадина между краями
    ctx.lineTo(ax, peakY - 6);
    ctx.quadraticCurveTo(cx, peakY + 46, bx, peakY - 6);
    for (let i = 20; i >= 0; i--) ctx.lineTo(...slope(1, i / 20));
    ctx.closePath();
    ctx.fill();
    // Тот же контур точками — для проверки просветов
    const cone = [[cx - footW / 2, baseY + 30]];
    for (let i = 0; i <= 20; i++) cone.push(slope(-1, i / 20));
    for (let i = 0; i <= 16; i++) {
      const t = i / 16, u = 1 - t;
      cone.push([u * u * ax + 2 * u * t * cx + t * t * bx, (u * u + t * t) * (peakY - 6) + 2 * u * t * (peakY + 46)]);
    }
    for (let i = 20; i >= 0; i--) cone.push(slope(1, i / 20));
    pieces.add(cone);
    // Выступы на склонах — по ним карабкаются. До стены выступ оставляет
    // проход шире бойца (короче): и не щель, и не крышка — приросший к
    // стене выступ закрывал карман между склоном и стеной, а в нём бывал
    // старт. Короче 60 px не бывает — тогда выступа нет
    const ledge = (x0, x1, y, thick, out) => {
      const plan = slabPlan(x0, x1, y, thick);
      settle(shortened(plan, x0, x1, out < 0), { apart: g.wallPieces, fallback: false });
    };
    for (let i = 1; i <= 3; i++) {
      const y = baseY - i * (baseY - peakY) / 4 + r(-12, 12);
      const t = (baseY + 30 - y) / (baseY + 30 - peakY);
      const half = footW / 2 - (footW / 2 - rimW / 2) * t ** 1.25;
      const w = r(90, 130);
      if (rng() < 0.85) ledge(cx - half - w + 30, cx - half + 36, y, r(34, 44), -1);
      if (rng() < 0.85) ledge(cx + half - 36, cx + half + w - 30, y + r(-30, 30), r(34, 44), 1);
    }
    // Обломки над кратером и по бокам: от соседей и стен — на проход
    const rocks = [[0.18, 0.2], [0.82, 0.22], [0.5, 0.1], [0.12, 0.42], [0.88, 0.45]];
    const moves = nudges(64, 48, 8);
    for (const [fx, fy] of rocks) {
      const x = W * fx + r(-30, 30), y = peakY * fy + 120 + r(-30, 30);
      const half = r(55, 85);
      const plan = slabPlan(x - half, x + half, y, r(38, 50));
      const side = walls && (x - half < 90 ? -1 : x + half > W - 90 ? 1 : 0);
      settle([
        ...moves.map(([dx, dy]) => () => plan(dx, dy)),
        ...(side ? moves.map(([, dy]) => () => (side < 0 ? plan(0, dy, -20, x + half) : plan(0, dy, x - half, W + 20))) : []),
      ]);
    }
  },

  /**
   * Космос: маленькое основание и россыпь астероидов — неровные «камни»
   * разного размера рядами, со сдвигом, чтобы между ними было куда лететь.
   */
  asteroids(g) {
    const { W, H, r, rng, settle } = g;
    const baseY = H - 245;
    baseIsland(g, { y: baseY + 30, width: 0.62 });
    // Неровный круг с приплюснутым верхом — на нём можно стоять. Соседи по
    // ряду либо срастаются, либо расходятся на проход
    const moves = nudges(56, 24, 6);
    const rock = (cx, cy, rad) => {
      const n = 22, ph = r(0, 6.3);
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        const rr = rad * (1 + Math.sin(a * 3 + ph) * 0.12 + Math.sin(a * 5 + ph * 2) * 0.06);
        let y = cy + Math.sin(a) * rr * 0.78;
        if (Math.sin(a) < -0.55) y = cy - rad * 0.6;        // плоская макушка
        pts.push([cx + Math.cos(a) * rr, y]);
      }
      // Центр не дальше от края, чем было задумано (70 px), — с запасом в 10
      const ok = moves.filter(([dx]) => cx + dx >= 60 && cx + dx <= W - 60);
      settle(ok.map(([dx, dy]) => () => pts.map(([x, y]) => [x + dx, y + dy])));
    };
    const rows = 6, gap = (baseY - 160) / rows;
    for (let i = 1; i <= rows; i++) {
      const y = baseY - gap * i + r(-15, 15);
      const count = rng() < 0.5 ? 2 : 3;
      for (let k = 0; k < count; k++) {
        const slot = W / count;
        const cx = slot * (k + 0.5) + r(-slot * 0.2, slot * 0.2) + (i % 2 ? 30 : -30);
        rock(Math.max(70, Math.min(W - 70, cx)), y, r(48, 82));
      }
    }
  },
};
