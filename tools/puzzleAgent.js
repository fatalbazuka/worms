/**
 * Агент «Задач дня» внутри страницы игры: строит позицию задачи настоящей
 * сценой боя, ищет выстрелы баллистикой бота и проверяет их настоящим
 * движком. Грузится из tools/puzzles.mjs через import('/tools/puzzleAgent.js')
 * (страница — openWorker там же), поэтому обычный
 * браузерный модуль с путями от корня сайта.
 *
 * window.__pz:
 *   spots(base)          — (async) поднять сцену задачи base (без бойцов
 *                          задачи — двое «для вида») и вернуть точки, где
 *                          можно стоять, и раскладку островков;
 *   scan(cand, opts)     — (async) поднять позицию cand и баллистикой бота
 *                          (ai/ballistics.js — то, чем бот выбирает выстрел)
 *                          перебрать углы и силы выданного оружия; вернуть
 *                          выстрелы, чей взрыв ложится у целей;
 *   botShots(cand)       — (async) выстрелы, которые предложит бот
 *                          («Снайпер» без промаха), лучшие первыми;
 *   shoot(cand, shot, o) — (async) поднять позицию заново, выстрелить
 *                          (shot: {w, vx, vy}) и прокрутить до итога;
 *                          {ok, why, ms} — итог задачи (scene._pzResult).
 *
 * Время виртуальное (как tools/sim/agent.js): цикл Phaser усыплён,
 * performance.now подменён, кадры шагаем сами — шагом 1/fps: решение
 * проверяется на разной частоте кадров, физика у игрока идёт по его dt.
 */
const realNow = performance.now.bind(performance);
let virt = realNow();
performance.now = () => virt;
const g = window.__WORMS__;
g.loop.sleep();

const [{ WEAPONS }, { CFG }, M, { STATE }, { simulateFlight, muzzle }, { Bot }] = await Promise.all([
  import('/src/weapons/index.js'),
  import('/src/config.js'),
  import('/src/core/match.js'),
  import('/src/core/TurnManager.js'),
  import('/src/ai/ballistics.js'),
  import('/src/ai/Bot.js'),
]);

function step(dt) {
  virt += dt;
  g.headlessStep(virt, dt);
}

function game() {
  const s = g.scene.getScene('Game');
  return s && g.scene.isActive('Game') && s.turn ? s : null;
}

/** Поднять сцену по описанию партии и дождаться первого хода (состояние AIM). */
async function open(match, fps = 60) {
  if (g.scene.isActive('Game')) {
    g.scene.getScene('Game').scene.start('Menu');
    for (let i = 0; i < 4; i++) step(1000 / 60);
  }
  Math.random = mulberry(match.seed);
  g.scene.getScene('Menu').start(match);
  const t0 = realNow();
  for (let i = 0; i < 3 && !game(); i++) step(1000 / 60);
  while (!game() && realNow() - t0 < 20000) {
    await new Promise((r) => setTimeout(r, 10));
    step(1000 / 60);
  }
  const s = game();
  if (!s) throw new Error('сцена боя не поднялась');
  for (let i = 0; i < 400 && !(s.turn.state === STATE.AIM && s.canAct()); i++) step(1000 / fps);
  return s;
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

window.__pz = {
  async spots(base) {
    const s = await open(M.puzzleMatchOf(base));
    const spots = s.terrain.standSpots(6, 60).map((p) => ({ x: p.x, y: p.y }));
    return {
      spots, layout: s.isleLayout?.id ?? null, variant: s.variant?.id ?? null, biome: s.terrain.biome?.id ?? null,
      water: CFG.WATER_Y, power: CFG.AIM_MAX_POWER, W: s.terrain.width, H: s.terrain.height,
    };
  },

  /**
   * Перебор баллистикой: для каждого ствола — углы через stepDeg по обе
   * стороны и силы через stepP; оставить выстрелы, чей итог (точка взрыва
   * или фитиль) ближе near px к какой-нибудь цели. Возвращает их
   * с расстоянием и ещё сколько всего перебрано.
   */
  async scan(cand, { stepDeg = 1, stepP = 0.02, near = 60 } = {}) {
    const s = await open(M.puzzleMatchOf(cand));
    const worm = s.turn.activeWorm;
    const foes = s.worms.filter((w) => w.team !== 0);
    const out = [];
    let total = 0;
    for (const id of Object.keys(cand.weapons)) {
      const weapon = WEAPONS.find((w) => w.id === id);
      for (let deg = -89; deg <= 269; deg += stepDeg) {
        const a = (deg * Math.PI) / 180;
        const dx = Math.cos(a), dy = -Math.sin(a);
        const m = muzzle(s, worm, dx, dy);
        for (let p = 0.12; p <= 1.0001; p += stepP) {
          const sp = p * CFG.AIM_MAX_POWER;
          const vx = Math.round(dx * sp), vy = Math.round(dy * sp);
          total++;
          const r = simulateFlight(s, m.x, m.y, vx, vy, weapon, worm);
          if (r.kind === 'out') continue;
          let d = Infinity;
          for (const f of foes) d = Math.min(d, Math.hypot(r.x - f.x, r.y - f.centerY));
          if (d <= near) out.push({ w: id, vx, vy, d: Math.round(d), deg, p: Math.round(p * 100) / 100 });
        }
      }
    }
    return { shots: out, total };
  },

  /**
   * Что предложит бот: «Снайпер» без промаха (Bot.solve — его решатель по
   * каждой цели и каждому выданному стволу), лучшие по его оценке первыми.
   * Выстрел — в тех же vx, vy, что дал бы его заряд (Input.releaseCharge).
   */
  async botShots(cand) {
    const s = await open(M.puzzleMatchOf(cand));
    const worm = s.turn.activeWorm;
    const bot = new Bot(s, 'sniper');
    const out = [];
    for (const target of s.worms.filter((w) => w.alive && w.team !== worm.team)) {
      for (const id of Object.keys(cand.weapons)) {
        const wi = WEAPONS.findIndex((w) => w.id === id);
        const r = bot.solve(worm, target, wi);
        if (!r) continue;
        const sp = r.power * CFG.AIM_MAX_POWER;
        out.push({
          w: id, vx: Math.round(Math.cos(r.angle) * r.facing * sp), vy: Math.round(-Math.sin(r.angle) * sp),
          score: Math.round(r.score * 10) / 10,
        });
      }
    }
    return out.sort((a, b) => a.score - b.score);
  },

  async shoot(cand, shot, { fps = 60, render = false } = {}) {
    const t0 = realNow();
    const s = await open(M.puzzleMatchOf(cand), fps);
    const i = WEAPONS.findIndex((w) => w.id === shot.w);
    s.turn.setWeaponIndex(i);
    if (s.turn.weaponIndex !== i) return { ok: false, why: 'нет ствола', ms: 0 };
    s.fireActiveWorm(shot.vx, shot.vy);
    const dt = 1000 / fps;
    for (let k = 0; k < fps * 40 && !s.gameOverUi; k++) {
      virt += dt;
      if (render && k % 4 === 0) g.step(virt, dt); else g.headlessStep(virt, dt);
    }
    const r = s._pzResult;
    return {
      ok: Boolean(r?.ok), why: r?.why ?? 'нет итога', ms: Math.round(realNow() - t0),
      hp: s.worms.map((w) => (w.alive ? w.health : 0)),
    };
  },
};
