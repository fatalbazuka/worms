/**
 * «Островки» — карта дуэлей по переписке (правила 6, net/duel.js): внизу
 * широкая земля во всю ширину с холмами и ямками, над ней четыре яруса
 * парящих островков — к верху реже и меньше. Обе команды стартуют на
 * земле, по разные стороны (pickIslandStarts); вода поднимается (правило
 * flood с death, scenes/game/world.js applyFlood), и бой уходит наверх.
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
 * Ярусы снизу вверх: сколько островков и какой ширины (px). Шаг между
 * ярусами — TIER_GAP: вдвое меньше троса (CFG.HOOK_RANGE 560), так что с
 * яруса на ярус хватает одного броска даже наискосок.
 */
const TIERS = [
  { n: 5, w: [190, 280] },
  { n: 4, w: [170, 240] },
  { n: 3, w: [150, 210] },
  { n: 2, w: [130, 175] },
];
const TIER_GAP = 235;
/** Нижняя земля: на сколько px её средняя линия выше низа мира. */
const GROUND_FROM_BOTTOM = 210;
/** Поля по краям, в которых островков нет (px). */
const SIDE = 70;
/** Самый низкий край островка — не ближе этого к нижней земле (px). */
const GROUND_CLEAR = 90;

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
    const belly = depth * Math.sin(Math.PI * u) ** 1.4 + Math.sin(x * f2 * 2.3 + p1) * 6;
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
    // Края уходят под воду: сбить за борт — можно
    const e = smooth(Math.min(1, Math.min(x, W - x) / 110));
    return y + (CFG.WATER_Y + 50 - y) * (1 - e);
  };
  const ground = [[0, H]];
  for (let x = 0; x <= W; x += 6) ground.push([x, groundAt(x)]);
  ground.push([W, H]);
  fill(ground);
  terrain.groundY = baseY;
  terrain.islands = [];

  // ---- Ярусы островков. Ряд — по слотам во всю ширину; соседние ярусы
  // сдвинуты сами собой (слотов разное число), так что над каждым
  // островком наискосок есть, за что зацепиться
  const groundPiece = pieces.list[0];
  // Над землёй — простор: островок с холмом не срастается и не нависает
  // ниже GROUND_CLEAR (под ним ходят и прыгают, а не застревают)
  const clear = (pts) => pts.every(([x, y]) => y <= groundAt(Math.max(0, Math.min(W, x))) - GROUND_CLEAR);
  const moves = nudges(48, 30, 8);
  TIERS.forEach(({ n, w }, k) => {
    const tierY = baseY - TIER_GAP * (k + 1) + r(-12, 12);
    const slot = (W - SIDE * 2) / n;
    const top = k === TIERS.length - 1;
    for (let i = 0; i < n; i++) {
      const cx = SIDE + slot * (i + 0.5) + r(-0.16, 0.16) * slot;
      const half = r(w[0], w[1]) / 2;
      const y = tierY + r(-22, 22);
      const thick = r(34, 44);
      const depth = Math.min(100, half * r(0.45, 0.75));
      const wave = [r(0.018, 0.03), r(0.05, 0.08), r(0, 6.3), r(0, 6.3)];
      const plan = (dx, dy, dk = 1) => islandOutline(
        Math.max(SIDE * 0.5, cx - half + dx), Math.min(W - SIDE * 0.5, cx + half + dx), y + dy, thick, depth * dk, wave);
      // Валун на островке — укрытие и зацеп для троса сбоку. Розыгрыш —
      // сразу, ставится — если встанет без щелей. На верхнем ярусе валун
      // всегда: над ним зацепиться больше не за что, и без валуна (или
      // предмета Props) на островок было не забраться — только повиснуть снизу
      const roll = rng();
      const rock = { u: r(0.2, 0.8), h: r(34, 58), w: r(34, 50) };
      // Место — ближайший сдвиг, где островок встаёт; над холмом не
      // влез — то же с брюхом вдвое мельче (dk)
      const at = [1, 0.5].flatMap((dk) => moves.map(([dx, dy]) => [dx, dy, dk])).find(([dx, dy, dk]) => {
        const pts = plan(dx, dy, dk);
        return clear(pts) && pieces.fits(pts, [groundPiece]);
      });
      if (!at) continue;
      const pts = plan(...at);
      fill(pts);
      const x0 = pts[0][0], x1 = pts[Math.floor(pts.length / 2) - 1][0];
      const yTop = y + at[1];
      terrain.islands.push({ tier: k + 1, x0, x1, y: yTop });
      if (roll >= 0.5 && !top) continue;
      // К островку прирастает, с остальными — проход. Не встал — ближе к середине
      for (const u of [rock.u, 0.5, 0.35, 0.65]) {
        const rp = spikeOutline(x0 + (x1 - x0) * u, yTop + 14, yTop - rock.h, rock.w);
        if (pieces.fits(rp)) { fill(rp); break; }
      }
    }
  });
}

/**
 * Старты на нижней земле: команда 0 — в левой трети, остальные — в
 * правой (2 команды в дуэли), свои — не ближе 120 px. spots — точки
 * terrain.standSpots(), уже перемешанные от зерна (spawn.js), order —
 * [{team}] по очереди появления. Без генератора: выбор — первая
 * подходящая точка по порядку spots, поэтому у обоих игроков одинаков.
 * @returns {{x:number, y:number}[]|null} null — не нашлось (берите запасной)
 */
export function pickIslandStarts(terrain, spots, order) {
  const W = terrain.width;
  const floor = (terrain.groundY ?? CFG.GROUND_BASE) - ISLANDS_GROUND;
  const ground = spots.filter((p) => p.y > floor);
  const zone = (team, p) => (team === 0 ? p.x > W * 0.06 && p.x < W * 0.34 : p.x > W * 0.66 && p.x < W * 0.94);
  const picked = [];
  for (const { team } of order) {
    const p = ground.find((q) => zone(team, q) && !picked.some((o) => o.p === q)
      && picked.every((o) => o.team !== team || Math.abs(o.p.x - q.x) >= 120));
    if (!p) return null;
    picked.push({ p, team });
  }
  return picked.map((o) => o.p);
}
