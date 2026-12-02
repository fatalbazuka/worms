/**
 * «Островки» — карта дуэлей по переписке (правила 6, net/duel.js): внизу
 * широкая земля во всю ширину с холмами и ямками, над ней ярусы парящих
 * островков — к верху реже и меньше (четыре раскладки, LAYOUTS). Обе
 * команды стартуют на земле, по разные стороны (pickIslandStarts); вода
 * поднимается (правило flood с death, scenes/game/world.js applyFlood), и
 * бой уходит наверх.
 *
 * buildIslands — это SHAPES.islands.build (shapes.js): его зовёт
 * Terrain.generate с генератором формы shapeRng(seed). Основной поток
 * карты (terrain.rng) не трогает.
 *
 * ГЛАВНОЕ: каждый вызов rng() — шаг одного потока, и порядок вызовов и
 * есть карта: обе стороны дуэли строят её от зерна. Переставить строки или
 * добавить вызов — значит поменять карты всех начатых дуэлей на правилах 6.
 * После правки сверять: node tools/passability.mjs --only islands.
 *
 * Рисуется контурами в маску (только операции холста-заглушки
 * tools/passability.mjs) и кладётся в Pieces: кусок с соседом либо
 * срастается, либо оставляет просвет не уже PASS (shapeGeometry.js).
 *
 * Проходимость держится тремя правилами (без них проверка находила
 * островки, на которые не встать): над землёй простор GROUND_CLEAR;
 * верхний островок не висит прямо над нижним (ROOM); на каждом островке
 * без «крыши» — валун со стороны, где ярусом ниже есть место встать.
 *
 * Раскладка — terrain.layout (LAYOUTS: mixed, small, large, stairs; ставит
 * сцена по shapes.js islandLayout до generate), без неё — mixed.
 *
 * Что карта оставляет на terrain (читают spawn.js и tools/passability.mjs):
 *   groundY — средняя линия нижней земли (px мира);
 *   islands — [{tier, x0, x1, y}] островки по ярусам (1 — нижний), y — верх.
 *
 * Экспорты: buildIslands, pickIslandStarts, ISLANDS_GROUND (запас над
 * линией земли, в котором ещё «земля», а не ярус).
 */
import { CFG } from '../config.js';
import { Pieces, spikeOutline, nudges } from './shapeGeometry.js';

/** Сколько px выше groundY ещё считается нижней землёй (холмы), а не ярусом. */
export const ISLANDS_GROUND = 150;

/**
 * Раскладки островков (terrain.layout; выбор от зерна — shapes.js
 * islandLayout, названия там же). Ярусы снизу вверх: n — сколько
 * островков, w — ширина (px), at — где центры (доли ширины, по умолчанию
 * поровну по слотам). gap — шаг между ярусами: меньше половины троса
 * (CFG.HOOK_RANGE 560), так что с яруса на ярус хватает одного броска даже
 * наискосок. thick — толщина плиты, belly — доля полуширины под «брюхо» (не
 * глубже depth), jit — разброс высоты в ярусе. Верхний ярус — от ~260 до
 * ~390 px: при подъёме воды по 80 px он уходит под воду за 13–15 ходов.
 */
const LAYOUTS = {
  // Смешанные: 5-4-3-2 островка средней ширины
  mixed: {
    gap: 235, thick: [34, 44], belly: [0.45, 0.75], depth: 100, jit: 22,
    tiers: [{ n: 5, w: [190, 280] }, { n: 4, w: [170, 240] }, { n: 3, w: [150, 210] }, { n: 2, w: [130, 175] }],
  },
  // Мелкие: много маленьких островков, ярусы чаще — прыгать и цепляться
  small: {
    gap: 190, thick: [26, 34], belly: [0.4, 0.7], depth: 60, jit: 16,
    tiers: [{ n: 7, w: [100, 145] }, { n: 6, w: [95, 135] }, { n: 5, w: [90, 130] }, { n: 4, w: [90, 125] }, { n: 3, w: [110, 140] }],
  },
  // Крупные: мало широких плато, ярусы реже — на плато есть где воевать
  large: {
    gap: 300, thick: [50, 64], belly: [0.25, 0.4], depth: 120, jit: 18,
    // Верхние два — ближе к середине, не над нижними плато: со стоящего
    // прямо под островком на него не забраться (трос упирается в брюхо)
    tiers: [{ n: 3, w: [400, 500] }, { n: 2, w: [400, 480] }, { n: 2, w: [260, 330], at: [0.36, 0.64] }],
  },
  // Лестница: ступени наискосок к одному краю (какому — от зерна), снизу
  // у другого края — пара островков, чтобы с той стороны было с чего начать
  stairs: {
    gap: 205, thick: [36, 46], belly: [0.4, 0.7], depth: 90, jit: 12, stairs: true,
    tiers: [
      { n: 2, w: [200, 260], at: [0.15, 0.72] },
      { n: 2, w: [200, 250], at: [0.325, 0.88] },
      { n: 1, w: [190, 240], at: [0.5] },
      { n: 1, w: [180, 230], at: [0.675] },
      { n: 1, w: [170, 210], at: [0.85] },
    ],
  },
};

/** Нижняя земля: на сколько px её средняя линия выше низа мира. */
const GROUND_FROM_BOTTOM = 210;
/** Поля по краям, в которых островков нет (px). */
const SIDE = 70;
/** Самый низкий край островка — не ближе этого к нижней земле (px). */
const GROUND_CLEAR = 90;
/** Верхнему островку — столько px островка ярусом ниже в стороне от его края (room). */
const ROOM = 100;

const smooth = (t) => t * t * (3 - 2 * t);

/**
 * Контур островка: плоский волнистый верх (по нему ходят), к краям клин,
 * снизу — свисающее «брюхо» глубиной depth с неровным краем.
 */
function islandOutline(x0, x1, yTop, thick, depth, [f1, f2, p1, p2]) {
  const top = [], bottom = [];
  const n = Math.max(2, Math.ceil((x1 - x0) / 8));
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    const u = (x - x0) / (x1 - x0);
    const k = smooth(Math.min(1, Math.min(x - x0, x1 - x) / 30));
    const wave = Math.sin(x * f1 + p1) * 5 + Math.sin(x * f2 + p2) * 2;
    const mid = yTop + thick / 2;
    top.push([x, mid - (thick / 2 - wave) * k - 3]);
    const belly = depth * Math.sin(Math.PI * u) ** 1.4 + Math.sin(x * f2 * 0.8 + p1) * 7;
    bottom.push([x, mid + (thick / 2 + belly) * k + 3]);
  }
  return [...top, ...bottom.reverse()];
}

/**
 * Нарисовать карту «Островки» в маску terrain (terrain.width x height).
 */
export function buildIslands(terrain, rng) {
  const ctx = terrain.maskCtx;
  const W = terrain.width, H = terrain.height;
  const r = (a, b) => a + rng() * (b - a);
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#ffffff';
  const pieces = new Pieces();
  const fill = (pts) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fill();
    pieces.add(pts);
  };

  // ---- Нижняя земля: две волны, холмы (укрытия) и ямки; края — обрыв в воду
  const baseY = H - GROUND_FROM_BOTTOM;
  const f1 = r(0.0035, 0.006), p1 = r(0, 6.3), f2 = r(0.013, 0.02), p2 = r(0, 6.3);
  const bumps = [];
  for (let i = 0; i < 3; i++) bumps.push({ cx: r(0.12, 0.88) * W, h: -r(40, 72), half: r(90, 150) });
  for (let i = 0; i < 2; i++) bumps.push({ cx: r(0.15, 0.85) * W, h: r(30, 48), half: r(45, 70) });
  const groundAt = (x) => {
    let y = baseY + Math.sin(x * f1 + p1) * 26 + Math.sin(x * f2 + p2) * 8;
    for (const b of bumps) {
      const t = Math.abs(x - b.cx) / b.half;
      if (t < 1) y += b.h * smooth(1 - t);
    }
    // Края уходят под воду круто, подножие обрыва — под водой: сбить за
    // борт можно, а застрять на уступе у самой воды (откуда не выбраться) — нет
    const e = smooth(Math.min(1, Math.min(x, W - x) / 110));
    return y + (CFG.WATER_Y + 140 - y) * (1 - e);
  };
  const ground = [[0, H]];
  for (let x = 0; x <= W; x += 6) ground.push([x, groundAt(x)]);
  ground.push([W, H]);
  fill(ground);
  terrain.groundY = baseY;
  terrain.islands = [];

  // ---- Ярусы островков. По умолчанию ряд — по слотам во всю ширину;
  // соседние ярусы сдвинуты сами собой (слотов разное число), так что над
  // каждым островком наискосок есть, за что зацепиться
  const L = LAYOUTS[terrain.layout] ?? LAYOUTS.mixed;
  // Лестница — к правому краю или к левому (зеркало)
  const flip = L.stairs && rng() < 0.5;
  const groundPiece = pieces.list[0];
  // Над землёй — простор: островок с холмом не срастается и не нависает
  // ниже GROUND_CLEAR (под ним ходят и прыгают, а не застревают)
  const clear = (pts) => pts.every(([x, y]) => y <= groundAt(Math.max(0, Math.min(W, x))) - GROUND_CLEAR);
  const moves = nudges(48, 30, 8);
  // Верхний ярус двигается дальше: ему нужно место в стороне от нижних
  const movesTop = nudges(200, 30, 8);
  // Сколько ширины островков яруса tier — в полосе 120…420 px за краем
  // [x0, x1] (side 1 — справа): там можно встать и бросить трос в обход
  // края (ближе к краю луч до валуна упирается в брюхо островка)
  const room = (x0, x1, side, tier) => Math.max(0, ...terrain.islands
    .filter((q) => q.tier === tier)
    .map((q) => (side > 0 ? Math.min(q.x1, x1 + 420) - Math.max(q.x0, x1 + 120) : Math.min(q.x1, x0 - 120) - Math.max(q.x0, x0 - 420))));
  const rocks = [];
  L.tiers.forEach(({ n, w, at }, k) => {
    const tierY = baseY - L.gap * (k + 1) + r(-12, 12);
    const slot = (W - SIDE * 2) / n;
    const top = k === L.tiers.length - 1;
    for (let i = 0; i < n; i++) {
      const jx = r(-0.16, 0.16);
      const base = at ? W * (flip ? 1 - at[i] : at[i]) + jx * 120 : SIDE + slot * (i + 0.5) + jx * slot;
      const half = r(w[0], w[1]) / 2;
      const cx = Math.max(SIDE + half, Math.min(W - SIDE - half, base));
      const y = tierY + r(-L.jit, L.jit);
      const thick = r(L.thick[0], L.thick[1]);
      const depth = Math.min(L.depth, half * r(L.belly[0], L.belly[1]));
      const wave = [r(0.018, 0.03), r(0.05, 0.08), r(0, 6.3), r(0, 6.3)];
      const plan = (dx, dy, dk = 1) => islandOutline(
        Math.max(SIDE * 0.5, cx - half + dx), Math.min(W - SIDE * 0.5, cx + half + dx), y + dy, thick, depth * dk, wave);
      // Валун на островке — укрытие и зацеп для троса сбоку. Розыгрыш —
      // сразу, ставится — после всех островков (ниже)
      const roll = rng();
      const rock = { u: r(0.2, 0.8), h: r(34, 58), w: r(34, 50) };
      // Место — ближайший сдвиг, где островок встаёт; над холмом не
      // влез — то же с брюхом вдвое мельче (dk). Верхний островок не висит
      // прямо над нижним: в стороне от него ярусом ниже — место встать
      // (ROOM px), иначе на него не забраться
      const spot = [1, 0.5].flatMap((dk) => (top ? movesTop : moves).map(([dx, dy]) => [dx, dy, dk])).find(([dx, dy, dk]) => {
        const pts = plan(dx, dy, dk);
        const a = pts[0][0], b = pts[Math.floor(pts.length / 2) - 1][0];
        return clear(pts) && (!top || Math.max(room(a, b, 1, k), room(a, b, -1, k)) >= ROOM)
          && pieces.fits(pts, [groundPiece]);
      });
      if (!spot) continue;
      const pts = plan(...spot);
      fill(pts);
      const x0 = pts[0][0], x1 = pts[Math.floor(pts.length / 2) - 1][0];
      const yTop = y + spot[1];
      terrain.islands.push({ tier: k + 1, x0, x1, y: yTop });
      rocks.push({ ...rock, isle: terrain.islands.at(-1), want: roll < 0.5 || top });
    }
  });

  // ---- Валуны — когда стоят все островки: на островок, над которым ничего
  // нет (верхний ярус или в стороне от яруса выше), без валуна не
  // забраться — трос только подвешивает под брюхом. Валун — с той стороны,
  // где ярусом ниже больше места за краем: стоять надо не под островком, а
  // в стороне, чтобы трос до валуна прошёл в обход края. Островку под
  // другим (крыша шире 60 px с каждой стороны) — как выпало (roll). К
  // островку прирастает, с остальными — проход; не встал — ближе к середине
  for (const { isle, u, h, w, want } of rocks) {
    const { x0, x1, y: yTop, tier } = isle;
    const roof = terrain.islands.some((q) => q.tier === tier + 1 && q.x0 < x1 - 60 && q.x1 > x0 + 60);
    if (!want && roof) continue;
    const lo = tier - 1;
    const rr = room(x0, x1, 1, lo), rl = room(x0, x1, -1, lo);
    const right = lo ? rr > rl || (rr === rl && x0 + x1 < W) : x0 + x1 < W;
    const side = right ? 0.62 + (u - 0.2) * 0.3 : 0.2 + (u - 0.2) * 0.3;
    for (const at of [roof ? u : side, 0.5, 0.35, 0.65]) {
      const rp = spikeOutline(x0 + (x1 - x0) * at, yTop + 14, yTop - h, w);
      if (pieces.fits(rp)) { fill(rp); break; }
    }
  }
}

/**
 * Старты на нижней земле: вдвоём (дуэль, живой бой) команда 0 — в левой
 * трети, соперник — в правой; в «Лобби» на 3–4 команды земля делится на
 * равные полосы слева направо, по одной на команду. Свои — не ближе
 * 120 px. Ветка на двоих — прежняя дословно: по ней строятся записанные
 * дуэли. spots — точки
 * terrain.standSpots(), уже перемешанные от зерна (spawn.js), order —
 * [{team}] по очереди появления. Без генератора: выбор — первая
 * подходящая точка по порядку spots, поэтому у обоих игроков одинаков.
 * @returns {{x:number, y:number}[]|null} null — не нашлось (берите запасной)
 */
export function pickIslandStarts(terrain, spots, order) {
  const W = terrain.width;
  const floor = (terrain.groundY ?? CFG.GROUND_BASE) - ISLANDS_GROUND;
  const ground = spots.filter((p) => p.y > floor);
  const teams = Math.max(...order.map((o) => o.team)) + 1;
  if (teams <= 2) {
    return pickIn(ground, order, 120,
      (team, p) => (team === 0 ? p.x > W * 0.06 && p.x < W * 0.34 : p.x > W * 0.66 && p.x < W * 0.94));
  }
  // 3–4 команды: полоса команды с отступом от соседних (соперники не
  // стартуют вплотную); земля в полосе занята камнями — отступ меньше,
  // потом свои поближе
  const band = 0.88 / teams;
  for (const [pad, near] of [[0.15, 120], [0.15, 70], [0.08, 70]]) {
    const got = pickIn(ground, order, near,
      (team, p) => p.x > W * (0.06 + band * (team + pad)) && p.x < W * (0.06 + band * (team + 1 - pad)));
    if (got) return got;
  }
  return null;
}

/** Первая подходящая точка каждому по порядку; свои — не ближе near px. */
function pickIn(ground, order, near, zone) {
  const picked = [];
  for (const { team } of order) {
    const p = ground.find((q) => zone(team, q) && !picked.some((o) => o.p === q)
      && picked.every((o) => o.team !== team || Math.abs(o.p.x - q.x) >= near));
    if (!p) return null;
    picked.push({ p, team });
  }
  return picked.map((o) => o.p);
}
