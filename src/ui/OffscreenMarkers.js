/**
 * Указатели на бойцов, оказавшихся за краем экрана.
 *
 * Карта втрое шире вида, и без этого противник просто теряется: игрок не
 * знает, куда вести камеру. Стрелка прижимается к краю экрана в направлении
 * бойца, красится в цвет команды, рядом — расстояние в метрах (32 px = 1 м,
 * как в оригинале) и здоровье.
 *
 * Экспорт: OffscreenMarkers (GameScene: update() каждый кадр, destroy()).
 * Обычная карта — столбики у левого и правого края; высокая арена
 * (scene.sling, башня) — стрелка по всему периметру (_around).
 * Подписи — пул по номеру: лишние прячутся каждый кадр.
 */
import { CFG, DEPTH, TEAM_COLORS } from '../config.js';
import { font, setTextColor, cssColor } from './theme.js';
import { TOP_H } from './hud/layout.js';

const BOSS_COLOR = 0xffb84a;
const colorOf = (w) => (w.isMonster ? BOSS_COLOR : TEAM_COLORS[w.team % TEAM_COLORS.length]);

export class OffscreenMarkers {
  constructor(scene) {
    this.scene = scene;
    this.gfx = scene.rig.ui(scene.add.graphics().setScrollFactor(0).setDepth(DEPTH.HUD - 1));
    this.labels = [];
  }

  /** На кого показываем: бойцы и боссы (мелких монстров — нет). */
  _who() {
    const bosses = (this.scene.monsters ?? []).filter((m) => m.def.boss);
    return bosses.length ? [...this.scene.worms, ...bosses] : this.scene.worms;
  }

  update() {
    const scene = this.scene;
    const m = CFG.CAM_EDGE_MARGIN;
    this.gfx.clear();
    // Высокая арена: бойцы прячутся и сверху, и снизу — там свои указатели
    if (scene.sling) { this._around(); return; }

    // Раскладываем по столбикам у краёв. Класть указатель на высоту бойца
    // нельзя: бойцы стоят примерно на одном уровне, и метки слипаются.
    const left = [];
    const right = [];
    for (const w of this._who()) {
      if (!w.alive) continue;
      const sx = scene.rig.uiX(w.x);
      if (sx < m) left.push(w);
      else if (sx > CFG.VIEW_W - m) right.push(w);
    }

    const from = scene.turn.activeWorm;
    let used = 0;
    used = this._column(left, true, from, used);
    used = this._column(right, false, from, used);
    for (let i = used; i < this.labels.length; i++) this.labels[i].setVisible(false);
  }

  _column(worms, isLeft, from, used) {
    const dir = isLeft ? -1 : 1;
    const x = isLeft ? 30 : CFG.VIEW_W - 30;
    let y = 96;

    for (const w of worms) {
      const color = colorOf(w);
      const active = w === this.scene.turn.activeWorm;

      // Треугольник остриём в сторону бойца
      this.gfx.fillStyle(color, active ? 1 : 0.85);
      this.gfx.beginPath();
      this.gfx.moveTo(x + dir * 13, y);
      this.gfx.lineTo(x - dir * 8, y - 11);
      this.gfx.lineTo(x - dir * 8, y + 11);
      this.gfx.closePath();
      this.gfx.fillPath();
      if (active) {
        this.gfx.lineStyle(2, 0xffffff, 0.9);
        this.gfx.strokePath();
      }

      // Расстояние считаем от того, кто ходит: это и есть нужная игроку цифра.
      // 32 px = 1 метр, как в оригинале.
      const dist = from ? Math.round(Math.abs(w.x - from.x) / 32) : 0;
      const text = from && w !== from ? `${w.health} · ${dist}м` : `${w.health}`;
      this._label(used++, x - dir * 24, y, text, color, isLeft ? 0 : 1);
      y += 30;
    }
    return used;
  }

  /**
   * Указатели по всему периметру: стрелка стоит на краю экрана там, где
   * луч от центра к бойцу его пересекает, и смотрит на бойца.
   */
  _around() {
    const scene = this.scene;
    const rig = scene.rig;
    const W = CFG.VIEW_W, H = CFG.VIEW_H;
    // Сверху интерфейс закрывает не только панель (TOP_H): в свой ход под
    // ней ещё лента оружия (до hud.stripBottom). Боец под лентой не виден, а
    // стрелка на высоте TOP_H + 26 рисовалась бы под самой лентой — враги
    // с верхнего этажа пропадали без следа
    const hud = scene.hud;
    const strip = Boolean(hud?.strip?.shown && hud.stripBottom);
    const top = strip ? hud.stripBottom : TOP_H;
    // Снизу — запас под кнопки и рычаг HUD, сверху — под верхнюю панель (под
    // лентой — ещё и под строку подсказки hintText, она на TOP_H + 96)
    const x0 = 36, x1 = W - 36, y0 = top + (strip ? 84 : 40), y1 = H - 180;
    let used = 0;
    const placed = [];
    for (const w of this._who()) {
      if (!w.alive) continue;
      const sx = rig.uiX(w.x);
      const sy = rig.uiY(w.centerY);
      if (sx >= 0 && sx <= W && sy >= top && sy <= H) continue;
      let x = Phaser.Math.Clamp(sx, x0, x1), y = Phaser.Math.Clamp(sy, y0, y1);
      // Соседи за одним краем вставали друг на друга: встаём рядом, вдоль края
      const along = x === x0 || x === x1 ? 'y' : 'x';
      const step = (along === 'y' ? y > (y0 + y1) / 2 : x > W / 2) ? -54 : 54;
      while (placed.some((p) => Math.hypot(p.x - x, p.y - y) < 52)) {
        if (along === 'y') y += step; else x += step;
      }
      placed.push({ x, y });
      const a = Math.atan2(sy - y, sx - x);
      const color = colorOf(w);
      const c = Math.cos(a), sn = Math.sin(a);
      // Кружок с числом и остриё наружу: голая стрелка с цифрой в 13 точек
      // (7 CSS-пикселей) терялась на пёстрой карте
      const bx = x - c * 14, by = y - sn * 14, r = 24;
      const tip = (px, py) => [bx + c * px - sn * py, by + sn * px + c * py];
      this.gfx.fillStyle(color, 1).fillTriangle(...tip(r + 16, 0), ...tip(r - 5, 15), ...tip(r - 5, -15));
      this.gfx.fillStyle(0x10131a, 0.88).fillCircle(bx, by, r);
      this.gfx.lineStyle(4, w === scene.turn.activeWorm ? 0xffffff : color, 1).strokeCircle(bx, by, r);
      this._label(used++, bx, by, `${Math.ceil(w.health)}`, 0xffffff, 0.5, 20);
    }
    for (let i = used; i < this.labels.length; i++) this.labels[i].setVisible(false);
  }

  _label(i, x, y, text, color, originX, size = 13) {
    if (!this.labels[i]) {
      this.labels[i] = this.scene.add.text(0, 0, '', font(size, 800))
        .setScrollFactor(0).setDepth(DEPTH.HUD - 1);
      this.scene.rig.ui(this.labels[i]);
    }
    const l = this.labels[i];
    l.setOrigin(originX, 0.5);
    l.setVisible(true).setPosition(x, y).setText(text);
    setTextColor(l, cssColor(color));
  }

  destroy() {
    this.gfx.destroy();
    for (const l of this.labels) l.destroy();
  }
}
