import { CFG } from '../../config.js';
import { METEOR, skyDrop } from '../Affixes.js';

/**
 * «Метеориты» (из «Подъёма», entities/Affixes.js — тот же снаряд METEOR и
 * skyDrop): каждые EVERY ходов на карте появляются COUNT меток ⚠️ — у
 * случайных бойцов (своих и чужих), с разбросом; через круг (каждая
 * команда сходит) туда падают метеориты — отвесно: наискосок на ярусах
 * островков метеорит цеплял чужой островок по дороге и ложился мимо метки.
 * Метка — там, куда снаряд ляжет: на верхнюю твердь в этом столбце. Урон умеренный (22 в
 * центре), отойти можно — бот тоже отходит (BattleAffix.danger).
 */
const EVERY = 3;
const COUNT = 2;
const SPREAD = 140;

export const meteors = {
  endTurn(ba, n) {
    if (n < EVERY || n % EVERY !== 0 || ba.plans.some((p) => p.k === 'meteor')) return false;
    const s = ba.scene, t = s.terrain;
    const alive = s.worms.filter((w) => w.alive);
    if (!alive.length) return false;
    const r = ba.rng(n, 1);
    for (let i = 0; i < COUNT; i++) {
      const w = alive[Math.floor(r() * alive.length)];
      const x = Math.round(Math.max(40, Math.min(t.width - 40, w.x + (r() - 0.5) * SPREAD)));
      const y = t.surfaceYAt(x, 0) ?? CFG.WATER_Y;
      ba.plan({ k: 'meteor', x, y, r: 60, harm: 22 });
    }
    if (!s.fastForward) s.fx.banner('Метеориты! Метки ⚠️ — куда упадут', '#c9b8ff', 1600);
    return true;
  },

  strike(ba, p) {
    const s = ba.scene;
    // Падает в то, что сейчас выше всех в этом столбце (могли и срыть)
    const y = s.terrain.surfaceYAt(p.x, 0) ?? p.y;
    ba.data.fall = (ba.data.fall ?? 0) + 1;
    ba.pending += 1;
    s.time.delayedCall(ba.data.fall * 300, () => {
      ba.pending -= 1;
      ba.data.fall -= 1;
      if (ba._dead || !s.sys.isActive()) return;
      s.fx.sound('meteor');
      skyDrop(s, METEOR, p.x, y, 0);
    });
  },
};
