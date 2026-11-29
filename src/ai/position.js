import { CFG } from '../config.js';

/**
 * Куда бот может переместиться за ход: ногами (walkableSpots) и тросом
 * (hookSpots). Только геометрия — оценку выстрела с новой точки делает
 * Bot.decide.
 *
 * Экспорт: positionMethods — методы, которые Bot.js кладёт на Bot.prototype.
 * this — экземпляр Bot (нужен this.scene).
 *
 * Подводные камни: точки считаются от worm.x / worm.y / worm.centerY на
 * момент вызова. Bot.decide на время прикидки двигает бойца по точкам
 * ходьбы и зовёт hookSpots до возврата — см. там.
 * Нужно от бойца: footYAt, bodyClear, zipEnd, centerY; от сцены —
 * hookAnchor (тот же луч, что у тапа игрока), terrain.width.
 */
export const positionMethods = {
  /**
   * Куда можно подтянуться: лучи по кругу, сначала вверх. Близкие друг к
   * другу конечные точки сливаются — считать выстрел дважды с одного места
   * незачем. Не больше восьми: каждая точка — это полный перебор выстрелов.
   * wide — спасение от воды: лучей больше, точек до двенадцати.
   * @returns {{anchor:{x,y}, end:{x,y,grounded,hang}}[]}
   */
  hookSpots(worm, wide = false) {
    const scene = this.scene;
    const out = [];
    for (let k = 0; k < (wide ? 32 : 20) && out.length < (wide ? 12 : 8); k++) {
      // -90° (вверх), затем веером в обе стороны до горизонта и чуть ниже
      const off = Math.ceil(k / 2) * (Math.PI / 16) * (k % 2 ? 1 : -1);
      const a = -Math.PI / 2 + off;
      const anchor = scene.hookAnchor(worm,
        worm.x + Math.cos(a) * 200, worm.centerY + Math.sin(a) * 200);
      if (!anchor) continue;
      const end = worm.zipEnd(anchor.x, anchor.y);
      if (!end.grounded && !end.hang) continue;                 // сорвётся
      if (end.y > CFG.DROWN_Y - 30) continue;
      if (Math.hypot(end.x - worm.x, end.y - worm.y) < 60) continue;
      if (out.some((o) => Math.hypot(o.end.x - end.x, o.end.y - end.y) < 50)) continue;
      out.push({ anchor, end });
    }
    return out;
  },

  /**
   * Точки по обе стороны, куда реально дойти: идём по профилю так же, как
   * ходит боец (подъём не круче шага, без обрывов и воды). marks — на
   * каком расстоянии ставить точки.
   * @returns {{x:number, y:number}[]}
   */
  walkableSpots(worm, reach = 120, marks = [45, 90, 120]) {
    const out = [];
    for (const dir of [-1, 1]) {
      let x = worm.x, y = worm.y;
      for (let d = 3; d <= reach; d += 3) {
        const nx = worm.x + dir * d;
        if (nx < 30 || nx > this.scene.terrain.width - 30) break;
        const ny = worm.footYAt(nx, y);
        if (ny === null || !worm.bodyClear(nx, ny) || ny > CFG.DROWN_Y - 30) break;
        x = nx; y = ny;
        if (marks.includes(d)) out.push({ x, y });
      }
    }
    return out;
  },
};
