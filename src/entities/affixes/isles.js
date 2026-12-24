import { DEPTH } from '../../config.js';
import { has, fitScale } from '../../core/assets.js';

/**
 * «Плывущие острова»: несколько парящих островков ездят туда-обратно по
 * своей дорожке — шаг STEP за ход, не дальше RANGE от места. Едут в фазе
 * конца хода (не в полёте снаряда — так проще и честно); бойцы, мины,
 * ящики, батуты, ломкие предметы, метки «Маяка» (и чудища в «Истории») на островке едут с ним. Упёрся в чужую
 * землю, бойца, предмет или край дорожки — разворачивается; не может и
 * назад — стоит. Под островком — рельс дорожки, сбоку — стрелка «куда
 * дальше»: видно заранее, куда тебя увезёт и куда приедет соперник.
 *
 * Земля — Terrain.findIsles/moveIsle (core/terrainIsles.js): перенос куска
 * целиком, абсолютным сдвигом. Журнал хода получает {isle, ox} — так
 * соперник и запись дуэли собирают ту же землю (net/protocol.applyState);
 * направление каждого — в снимке (capture/restore).
 *
 * Только на карте с парящими островками (core/battleAffix.js isles: true).
 */
const STEP = 56;
const RANGE = 168;
/** Сколько островков ездит (если столько нашлось годных). */
const MOVERS = 4;
/** Сдвиг — по SUBSTEP px за SUB_MS мс: видно, как едет. */
const SUBSTEP = 8;
const SUB_MS = 30;

export const isles = {
  setup(ba) {
    const s = ba.scene, t = s.terrain;
    t.findIsles(t.islands ?? []);
    // Кто ездит: годные по порядку карты, перемешанные своим потоком;
    // самые верхние ярусы — не в первую очередь (там и так тесно)
    const r = ba.rng(0, 1);
    const ids = t.isles.map((_, i) => i);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    ba.data.movers = ids.slice(0, MOVERS).sort((a, b) => a - b).map((i) => ({ i, dir: r() < 0.5 ? -1 : 1 }));
    // Ломкие предметы на островке — его (едут с ним, Terrain.onIsleMove)
    for (const it of s.props?.items ?? []) {
      const k = t.isles.findIndex((z) => it.x >= z.zx && it.x <= z.zx + z.zw && it.y >= z.zy && it.y <= z.y + z.h);
      if (k >= 0) { it.isle = k; it.rel = it.x - t.isles[k].bx; }
    }
    // Место — от bx (рамка при выборе): насыпь растит рамку (growIsles), x меняется
    t.onIsleMove = (i) => {
      const z = t.isles[i];
      for (const it of s.props?.items ?? []) {
        if (it.isle !== i || !it.alive || it.vy) continue;
        it.x = z.bx + z.ox + it.rel;
        it.img?.setX(it.x);
      }
      // Метки «Маяка» на островке (game/novel.js addMark) — едут с ним
      for (const m of s.marks ?? []) {
        if (m.isle === i && m.alive) m.x = z.bx + z.ox + m.rel;
      }
    };
    this._draw(ba);
  },

  /**
   * Фаза конца хода: ездящие — по одному, каждый на шаг (или разворот).
   * Строго по очереди: следующий решает и едет по земле, где предыдущий
   * уже стоит, — тогда журнал ({isle, ox} в порядке окончания) у зрителя
   * собирает ту же землю, что у ходившего. Одновременные сдвиги двух
   * соседей могли перекрыть рамки R и разъехаться с повтором.
   */
  endTurn(ba, n) {
    if (n < 1 || !ba.data.movers.length) return false;
    ba.pending += 1;
    const go = (k) => {
      if (ba._dead) return;
      if (k >= ba.data.movers.length) { this._draw(ba); ba.pending -= 1; return; }
      if (!this._step(ba, ba.data.movers[k], () => go(k + 1))) go(k + 1);
    };
    go(0);
    return true;
  },

  /** Решить и начать сдвиг одного ездящего; false — стоит. */
  _step(ba, m, then) {
    const t = ba.scene.terrain;
    const z = t.isles[m.i];
    let dir = m.dir;
    if (Math.abs(z.ox + STEP * dir) > RANGE) dir = -dir;
    const riders = this._riders(ba, m.i);
    const ok = (d) => !t.isleBlocked(m.i, STEP * d) && !this._bumps(ba, m.i, STEP * d, riders);
    if (!ok(dir)) {
      dir = -dir;
      if (Math.abs(z.ox + STEP * dir) > RANGE || !ok(dir)) { m.dir = dir; return false; }
    }
    m.dir = dir;
    // Следующий шаг упрётся в край дорожки — стрелка уже показывает обратно
    if (Math.abs(z.ox + STEP * dir * 2) > RANGE) m.dir = -dir;
    this._slide(ba, m.i, STEP * dir, riders, then);
    return true;
  },

  /** Кто едет на островке i: стоит ногами в его зоне. */
  _riders(ba, i) {
    const s = ba.scene;
    const z = s.terrain.isleRect(i);
    const inZone = (x, y) => x >= z.zx && x <= z.zx + z.zw && y >= z.zy && y <= z.y + z.h;
    const worms = s.worms.filter((w) => w.alive && !w.zip && inZone(w.x, w.y));
    const things = [...(s.mines ?? []), ...(s.crates ?? []), ...(s.springs ?? []), ...this._monsters(s)]
      .filter((o) => o.alive && inZone(o.x, o.y));
    return { worms, things };
  },

  /**
   * Чудища едут и упираются наравне с предметами — только в «Истории»
   * (босс на плывущих островах, campaign/story.js). В прочих режимах
   * чудищ с этим аффиксом не бывает, а гейт держит их бой побитно прежним.
   */
  _monsters(s) {
    return s.match?.mode === 'story' ? (s.monsters ?? []) : [];
  },

  /** Упрётся ли в бойца или предмет, который не едет с ним. */
  _bumps(ba, i, dx, riders) {
    const s = ba.scene;
    const z = s.terrain.isleRect(i);
    const x0 = Math.min(z.zx, z.zx + dx), x1 = Math.max(z.zx, z.zx + dx) + z.zw;
    const y0 = z.zy, y1 = z.y + z.h;
    const hit = (x, y, hw, hh) => x + hw >= x0 && x - hw <= x1 && y >= y0 && y - hh <= y1;
    for (const w of s.worms) {
      if (w.alive && !riders.worms.includes(w) && hit(w.x, w.y, 12, 32)) return true;
    }
    for (const o of [...(s.mines ?? []), ...(s.crates ?? []), ...(s.springs ?? []), ...this._monsters(s)]) {
      if (o.alive && !riders.things.includes(o) && hit(o.x, o.y, 10, 16)) return true;
    }
    return false;
  },

  /** Сдвиг по шажкам: земля, бойцы и предметы — вместе; в журнал — итог. */
  _slide(ba, i, dx, riders, then) {
    const s = ba.scene, t = s.terrain;
    const from = t.isles[i].ox;
    const n = Math.ceil(Math.abs(dx) / SUBSTEP);
    let done = 0;
    if (!s.fastForward) s.fx?.sound('creak');
    const step = () => {
      if (ba._dead) return;
      done += 1;
      const ox = done >= n ? from + dx : from + Math.round((dx * done) / n);
      const d = ox - t.isles[i].ox;
      t.moveIsle(i, ox);
      for (const w of riders.worms) {
        if (!w.alive) continue;
        w.x += d;
        w.fallStartY = w.y;
      }
      for (const o of riders.things) if (o.alive) o.x += d;
      if (done < n) { s.time.delayedCall(SUB_MS, step); return; }
      s.explosionLog.push({ isle: i, ox });
      s.explosionHistory.push({ isle: i, ox });
      then();
    };
    step();
  },

  capture(ba) {
    return { isles: ba.data.movers.map((m) => [m.i, m.dir, ba.scene.terrain.isles[m.i].ox]) };
  },

  restore(ba, st) {
    const t = ba.scene.terrain;
    for (const [i, dir, ox] of st.isles ?? []) {
      const m = ba.data.movers.find((q) => q.i === i);
      if (m) m.dir = dir === -1 ? -1 : 1;
      if (t.isles?.[i]) t.moveIsle(i, ox);
    }
    this._draw(ba);
  },

  /** Рельс дорожки под каждым ездящим и стрелка «куда дальше». */
  _draw(ba) {
    const s = ba.scene, t = s.terrain;
    for (const o of ba.views) o.destroy();
    ba.views = [];
    if (ba._dead) return;
    const g = s.rig.world(s.add.graphics().setDepth(DEPTH.WORM - 3));
    ba.views.push(g);
    for (const m of ba.data.movers) {
      const z = t.isles[m.i];
      const r = t.isleRect(m.i);
      // Рельс: от левого до правого края пути, пунктиром
      const ry = r.y + r.h + 8;
      const a = z.x - RANGE, b = z.x + z.w + RANGE;
      g.fillStyle(0xffffff, 0.28);
      for (let x = a; x < b; x += 16) g.fillRect(x, ry, 9, 3);
      g.fillStyle(0xffffff, 0.5).fillRect(a - 2, ry - 5, 3, 13).fillRect(b - 1, ry - 5, 3, 13);
      // Стрелка — сбоку, в сторону следующего шага
      const ax = m.dir > 0 ? r.x + r.w + 10 : r.x - 10;
      const ay = r.y + Math.min(40, r.h * 0.45);
      const d = m.dir;
      // Рисованная золотая стрелка; нет картинки — треугольник
      const key = d > 0 ? 'fx_arrow_r' : 'fx_arrow_l';
      if (has(s, key)) {
        const img = s.rig.world(s.add.image(ax + d * 6, ay, key).setScale(fitScale(s, key, 36)).setDepth(DEPTH.WORM - 3));
        ba.views.push(img);
        continue;
      }
      g.fillStyle(0x10131a, 0.7).fillTriangle(ax - d * 2, ay - 15, ax + d * 22, ay, ax - d * 2, ay + 15);
      g.fillStyle(0xffe27a, 0.95).fillTriangle(ax, ay - 11, ax + d * 18, ay, ax, ay + 11);
      g.fillStyle(0xffe27a, 0.95).fillRect(d > 0 ? ax - 12 : ax, ay - 4, 12, 8);
    }
  },

  destroy(ba) {
    if (ba.scene.terrain) ba.scene.terrain.onIsleMove = null;
  },
};
