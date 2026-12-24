import { CFG, DEPTH } from '../../config.js';
import { font } from '../../ui/theme.js';
import { animSprite } from '../../core/assets.js';

/**
 * «Источник»: две точки на карте — слева и справа от середины, на ярусе
 * над нижней землёй (у башни — на средних этажах). Боец, закончивший свой
 * ход в RADIUS px от источника, лечится на HEAL. Источник под водой не
 * лечит. Точки — от земли сразу после генерации, у всех одни.
 * Бот знает про источник (BattleAffix.danger < 0 — туда стоит дойти).
 */
const RADIUS = 56;
const HEAL = 12;

export const source = {
  setup(ba) {
    const s = ba.scene, t = s.terrain;
    const W = t.width;
    let spots;
    if (t.islands?.length) {
      // «Островки»: верх островка нижних ярусов
      spots = t.islands.filter((it) => it.tier <= 2)
        .map((it) => ({ x: Math.round((it.x0 + it.x1) / 2), y: Math.round(it.y) }));
    } else {
      spots = t.standSpots(16, 60).filter((p) => p.y < CFG.WATER_Y - 160);
    }
    if (!spots.length) {
      spots = [0.3, 0.7].map((k) => {
        const x = Math.round(W * k);
        return { x, y: t.surfaceYAt(x, 0) ?? CFG.WATER_Y - 200 };
      });
    }
    const ys = spots.map((p) => p.y).sort((a, b) => a - b);
    const midY = ys[Math.floor(ys.length / 2)];
    const pick = (k) => spots.reduce((a, b) =>
      (Math.abs(b.x - W * k) + Math.abs(b.y - midY) * 0.6 < Math.abs(a.x - W * k) + Math.abs(a.y - midY) * 0.6 ? b : a));
    const a = pick(0.3), b = pick(0.7);
    ba.data.src = a === b ? [a] : [a, b];
    this._draw(ba);
  },

  _near(p, w) {
    return Math.hypot(w.x - p.x, w.y - p.y) <= RADIUS;
  },

  endTurn(ba) {
    const s = ba.scene;
    const w = s.turn.activeWorm;
    if (!w?.alive || w.health >= CFG.MAX_HEALTH) return false;
    const p = ba.data.src.find((q) => q.y < CFG.WATER_Y && this._near(q, w));
    if (!p) return false;
    const before = w.health;
    w.heal(HEAL);
    const got = w.health - before;
    if (!s.fastForward) {
      s.fx.callout(w.x, w.y - 60, `+${got}`, '#8dff9a', 34);
      s.fx.healGlow?.(w.x, w.centerY);
      s.fx.sound('heal');
    }
    return true;
  },

  danger(ba, x, y) {
    return ba.data.src.some((p) => p.y < CFG.WATER_Y && Math.hypot(x - p.x, y - p.y) <= RADIUS) ? -18 : 0;
  },

  _draw(ba) {
    const s = ba.scene;
    for (const p of ba.data.src) {
      const g = s.rig.world(s.add.graphics().setDepth(DEPTH.WORM - 2));
      g.fillStyle(0x6dff8a, 0.16).fillEllipse(p.x, p.y - 4, RADIUS * 2, 30);
      g.lineStyle(2, 0x8dff9a, 0.7).strokeEllipse(p.x, p.y - 4, RADIUS * 2, 30);
      ba.views.push(g);
      s.tweens.add({ targets: g, alpha: 0.55, yoyo: true, repeat: -1, duration: 900 });
      // Рисованный источник с бьющей струйкой (anim_spring), нет его — 🌿
      const a = animSprite(s, 'anim_spring', p.x, p.y + 2, { size: 52 });
      const e = a ? s.rig.world(a.setOrigin(0.5, 1).setDepth(DEPTH.WORM - 1))
        : ba.emoji('herb', p.x, p.y - 22, 38, DEPTH.WORM - 1);
      if (e) ba.views.push(e);
      const t = s.rig.world(s.add.text(p.x, p.y + 16, `+${HEAL}`, font(18, 800, '#8dff9a')).setOrigin(0.5)
        .setStroke('#10200f', 5).setDepth(DEPTH.WORM - 1));
      ba.views.push(t);
    }
  },
};
