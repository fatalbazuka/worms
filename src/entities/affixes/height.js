import { DEPTH } from '../../config.js';
import { font } from '../../ui/theme.js';

/**
 * «Сила высоты»: взрыв по бойцу, стоящему заметно ниже стрелка (на LIFT px
 * и больше — два роста бойца), бьёт на +25%. Высота стрелка — с
 * мига выстрела (BattleAffix.onFire), а не с конца полёта: отошёл после
 * выстрела — бонус не теряется. Пока игрок целится, над теми, кого он
 * так достанет, — «⬇+25%»: видно, ради чего лезть наверх.
 * Урон — целым (Math.round), и только у ходившего: зритель берёт снимок.
 */
const LIFT = 70;
const BONUS = 1.25;

export const height = {
  blastDamage(ba, dmg, w, owner) {
    if (!owner || dmg <= 0 || w === owner) return dmg;
    const y = ba.shot?.worm === owner ? ba.shot.y : owner.y;
    if (w.y - y < LIFT) return dmg;
    const s = ba.scene;
    if (!s.fastForward) s.fx.callout(w.x, w.y - 64, 'Сверху! +25%', '#ffe27a', 26);
    return Math.round(dmg * BONUS);
  },

  /** Метки «⬇+25%» над теми, кто ниже стрелка, — пока свой ход и целимся. */
  frame(ba) {
    const s = ba.scene;
    const me = s.turn?.activeWorm;
    const on = me?.alive && s.canPlayerAct?.() && !s.turn.retreating;
    const list = on ? s.worms.filter((w) => w.alive && w.team !== me.team && w.y - me.y >= LIFT) : [];
    ba.data.tags ??= [];
    while (ba.data.tags.length < list.length) {
      const t = s.rig.world(s.add.text(0, 0, '⬇+25%', font(18, 800, '#ffe27a')).setOrigin(0.5).setStroke('#1a1408', 5)
        .setDepth(DEPTH.FX + 2));
      ba.data.tags.push(t);
      ba.views.push(t);
    }
    ba.data.tags.forEach((t, i) => {
      const w = list[i];
      t.setVisible(Boolean(w));
      if (w) t.setPosition(w.x, w.y - 74);
    });
  },
};
