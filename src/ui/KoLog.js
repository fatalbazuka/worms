/**
 * Журнал хода: кто выбыл и почему — строкой в правом верхнем углу, пока свежо.
 * Выкрик над бойцом можно прозевать (камера ушла за снарядом), а строка
 * висит несколько секунд. Не больше четырёх строк: старые уходят первыми.
 *
 * Экспорт: KoLog (GameScene: add(team, text) при выбывании, clear() на итоге).
 * Место считается от TOP_H на каждом add(): строки, уже показанные до
 * поворота экрана, остаются где были.
 */
import { CFG, DEPTH, TEAM_COLORS } from '../config.js';
import { TOP_H } from './hud/layout.js';
import { font, cssColor } from './theme.js';

const LIFE = 5200;
const MAX = 4;
const SIZE = 22;   // на телефоне это 12 CSS-пикселей: 18 (10) в бою не читались

export class KoLog {
  constructor(scene) {
    this.scene = scene;
    this.rows = [];
  }

  /** Справа под лентой оружия и строкой подсказки: слева — плашки достижений. */
  _place() {
    const W = CFG.VIEW_W;
    const top = TOP_H + 150;
    return { x: W - 16 - (CFG.CORNER || 0), y: top };
  }

  /** Новая строка сверху; text — по-русски (переведёт Text.setText), «✖ » добавляется здесь. */
  add(team, text) {
    const s = this.scene;
    const color = cssColor(TEAM_COLORS[team] ?? 0xffffff);
    const t = s.rig.ui(s.add.text(0, 0, `✖ ${text}`, font(SIZE, 800, color))
      .setOrigin(1, 0).setScrollFactor(0).setDepth(DEPTH.HUD + 4).setStroke('#10131a', 5).setAlpha(0)
      .setPadding(10, 3, 10, 4).setBackgroundColor('rgba(16,19,26,0.62)'));
    this.rows.unshift(t);
    while (this.rows.length > MAX) this.rows.pop().destroy();
    this._layout();
    s.tweens.add({ targets: t, alpha: 1, duration: 200 });
    s.time.delayedCall(LIFE, () => {
      if (!t.active) return;
      s.tweens.add({
        targets: t, alpha: 0, duration: 400,
        onComplete: () => { this.rows = this.rows.filter((r) => r !== t); t.destroy(); },
      });
    });
  }

  _layout() {
    const p = this._place();
    this.rows.forEach((t, i) => t.setPosition(p.x, p.y + i * 40));
  }

  clear() {
    for (const t of this.rows) t.destroy();
    this.rows = [];
  }
}
