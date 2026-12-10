import { CFG } from '../../config.js';
import { Mine } from '../Mine.js';
import { WEAPONS_BY_ID } from '../../weapons/index.js';

/**
 * «Минное поле»: с начала боя на карте лежат взведённые мины — COUNT на
 * двоих и ещё по две на каждую лишнюю команду. Места — из точек, где можно
 * стоять (Terrain.standSpots, у обычной карты — верх земли), своим потоком
 * от зерна: не ближе SAFE к бойцу и GAP друг к другу, выше воды. Дальше
 * это обычные мины: едут в снимке, бот их видит как все.
 */
const COUNT = 6;
const SAFE = 150;
const GAP = 100;

export const mines = {
  setup(ba) {
    const s = ba.scene, t = s.terrain;
    const r = ba.rng(0, 3);
    let spots = t.tops ? t.standSpots(12, 60) : [];
    if (!spots.length) {
      for (let x = 60; x < t.width - 60; x += 12) {
        const y = t.surfaceYAt(x, 0);
        if (y !== null) spots.push({ x, y: y - 1 });
      }
    }
    spots = spots.filter((p) => p.y < CFG.WATER_Y - 80);
    for (let i = spots.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [spots[i], spots[j]] = [spots[j], spots[i]];
    }
    const want = COUNT + 2 * Math.max(0, CFG.TEAMS - 2);
    const put = [];
    for (const p of spots) {
      if (put.length >= want) break;
      if (s.worms.some((w) => Math.hypot(w.x - p.x, w.y - p.y) < SAFE)) continue;
      if (put.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < GAP)) continue;
      put.push(p);
    }
    for (const p of put) {
      const m = new Mine(s, p.x, p.y, WEAPONS_BY_ID.mine, null);
      m.armed = true;
      m.armTimer = 0;
      m._armView?.();
      s.mines.push(m);
    }
    ba.data.count = put.length;
  },
};
