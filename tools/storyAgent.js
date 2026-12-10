/**
 * Агент «Истории» внутри страницы игры (грузит tools/story.mjs после
 * tools/sim/agent.js — время виртуальное, бой шагается его window.__sim).
 *
 * window.__story:
 *   seat()        — после __sim.start: за игрока садится StoryBot — «Снайпер»
 *                   (точный бот), который ещё и умеет оружие миссий, которым
 *                   обычный бот не стреляет: призрак (дуга без земли и ветра),
 *                   цепную молнию (считает всю цепь), куклу вуду (делит
 *                   здоровье с самым здоровым врагом), ледышку (морозит
 *                   самого здорового, когда врагов больше);
 *   opening()     — что на старте: бойцы (команда, место, здоровье, в земле
 *                   ли, ниже воды ли), монстры, аффикс, вода — для --check.
 *
 * Обычный браузерный модуль: пути от корня сайта.
 */
const g = window.__WORMS__;
const [{ Bot, BOT_LEVELS }, { WEAPONS }, { CFG }, { muzzle }] = await Promise.all([
  import('/src/ai/Bot.js'),
  import('/src/weapons/index.js'),
  import('/src/config.js'),
  import('/src/ai/ballistics.js'),
]);
const IDX = Object.fromEntries(WEAPONS.map((w, i) => [w.id, i]));

// Точность «Снайпера», стволы — его и оружие миссий
BOT_LEVELS.sim_story = {
  ...BOT_LEVELS.sniper, id: 'sim_story', name: 'Игрок «Истории»',
  weapons: [...BOT_LEVELS.sniper.weapons, 'chain', 'voodoo', 'icicle', 'drill', 'ghost'],
};

function game() {
  const s = g.scene.getScene('Game');
  return s && g.scene.isActive('Game') && s.turn ? s : null;
}

/** Угол в системе прицела (0 — горизонт, +π/2 — вверх) и сторона → вектор. */
const dirOf = (angle, facing) => ({ dx: Math.cos(angle) * facing, dy: -Math.sin(angle) });

class StoryBot extends Bot {
  bestShot(worm, maxTargets = 2, opts = {}) {
    const real = super.bestShot(worm, maxTargets, opts);
    if (opts.weapons) return real;     // прикидка с чужой точки — только дешёвое
    const s = this.scene;
    // Бойцы и тотемы Шамана (в бункере их берёт только призрак)
    const foes = this.foes(worm).filter((f) => !f.monster || f.monster.kind === 'totem');
    let best = real;
    const take = (shot) => { if (shot && (!best || shot.score < best.score)) best = shot; };
    const has = (id) => IDX[id] != null && s.turn.ammoOf(IDX[id]) > 0;
    for (const f of foes.slice(0, 3)) {
      if (has('ghost')) take(this.ghostShot(worm, f));
      if (f.monster) continue;
      if (has('chain')) take(this.chainShot(worm, f));
      if (has('voodoo')) take(this.voodooShot(worm, f));
    }
    if (has('icicle')) take(this.iceShot(worm, foes.filter((f) => !f.monster)));
    return best;
  }

  /** Призрак: дуга с половинной тяжестью, без ветра и земли; рвётся о бойца. */
  ghostShot(worm, f) {
    const wi = IDX.ghost, w = WEAPONS[wi];
    const gy = CFG.GRAVITY * (w.projectile.gravityScale ?? 1);
    const facing = f.x >= worm.x ? 1 : -1;
    let best = null;
    for (let a = -1.2; a <= 1.35; a += 0.02) {
      const { dx, dy } = dirOf(a, facing);
      const m = muzzle(this.scene, worm, dx, dy);
      for (let p = 0.25; p <= 1.0001; p += 0.025) {
        const v = p * CFG.AIM_MAX_POWER;
        let d = Infinity;
        for (let t = 0; t < (w.projectile.fuse ?? 4); t += 1 / 60) {
          const x = m.x + dx * v * t, y = m.y + dy * v * t + 0.5 * gy * t * t;
          d = Math.min(d, Math.hypot(x - f.x, y - f.centerY));
          if (y > CFG.WATER_Y) break;
        }
        if (!best || d < best.d) best = { d, angle: a, power: p };
      }
    }
    if (!best || best.d > 14) return null;
    // Цель за землёй — призрак лучше всего остального
    const behind = this.scene.terrain.raycast(worm.x, worm.centerY, f.x, f.centerY).hit;
    return { angle: best.angle, power: best.power, facing, weapon: wi, score: behind ? -25 : 10 };
  }

  /** Цепная молния: луч до цели, дальше вся цепь — по её же правилу. */
  chainShot(worm, f) {
    const wi = IDX.chain, w = WEAPONS[wi];
    const shot = this.solveBeam(worm, f, wi);
    if (!shot) return null;
    const { dx, dy } = dirOf(shot.angle, shot.facing);
    const m = muzzle(this.scene, worm, dx, dy);
    const hit = this.beamHit(m.x, m.y, dx, dy, w.range, worm);
    if (!hit.worm || this.isOwn(hit.worm, worm)) return null;
    let gain = 0;
    for (const { worm: x, dmg } of w.chain(this.scene, hit.worm, worm)) {
      if (this.isOwn(x, worm)) gain -= dmg * 3;
      else gain += Math.min(dmg, x.health) + (dmg >= x.health ? 20 : 0);
    }
    return { ...shot, score: 50 - gain };
  }

  /** Кукла вуду: со своим малым здоровьем — к самому здоровому врагу. */
  voodooShot(worm, f) {
    const wi = IDX.voodoo, w = WEAPONS[wi];
    if (f.health - worm.health < 30) return null;
    const shot = this.solveBeam(worm, f, wi);
    if (!shot) return null;
    const { dx, dy } = dirOf(shot.angle, shot.facing);
    const m = muzzle(this.scene, worm, dx, dy);
    const hit = this.beamHit(m.x, m.y, dx, dy, w.range, worm);
    if (hit.worm !== f) return null;
    return { ...shot, score: 50 - (f.health - worm.health) };
  }

  /** Ледышка: врагов больше, чем своих, — морозим самого здорового незамёрзшего. */
  iceShot(worm, foes) {
    const mine = this.scene.worms.filter((x) => x.alive && this.isOwn(x, worm)).length;
    if (foes.length <= mine) return null;
    const f = foes.filter((x) => !x.iced).sort((a, b) => b.health - a.health)[0];
    if (!f) return null;
    const shot = this.solve(worm, f, IDX.icicle);
    if (!shot || shot.score > 45) return null;
    return { ...shot, score: Math.min(shot.score, 30) - 18 };
  }
}

window.__story = {
  seat() {
    const s = game();
    if (!s) return false;
    s.bots[0] = new StoryBot(s, 'sim_story');
    return true;
  },

  opening() {
    const s = game();
    if (!s) return null;
    return {
      water: CFG.WATER_Y,
      worms: s.worms.map((w) => ({
        team: w.team, x: Math.round(w.x), y: Math.round(w.y), hp: w.health,
        inGround: !w.bodyClear(w.x, w.y), wet: w.y > CFG.WATER_Y - 4, grounded: w.grounded,
      })),
      monsters: s.monsters.map((m) => ({ kind: m.kind, x: Math.round(m.x), y: Math.round(m.y), boss: Boolean(m.def.boss) })),
      affix: s.battleAffix?.id ?? null, layout: s.isleLayout?.id ?? null, variant: s.variant?.id ?? null,
    };
  },
};
