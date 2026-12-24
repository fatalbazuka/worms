/**
 * Поправки к Phaser, которые ничего не меняют на вид, но дёшевы телефону.
 *
 * Экспорт: tunePhaser(Phaser) — один раз, до new Phaser.Game (main.js).
 *
 * 1. Кружок Graphics. Phaser режет любой круг на 101 точку и каждый кадр
 *    разбивает его на треугольники заново: точка следа радиусом 2 px стоила
 *    342 вершины, пунктир прошлого выстрела — до 35 тысяч. Теперь точек
 *    столько, чтобы край не отходил от круга дальше 0,1 px.
 * 2. Текстура-холст. Phaser при создании читает все её пиксели обратно и
 *    держит вторую копию (у карты — 9–12 МБ), хотя никто в игре её не
 *    читает. Копию не заводим; tex.draw()/update() завели бы её сами.
 */
export function tunePhaser(Phaser) {
  const G = Phaser.GameObjects.Graphics.prototype;
  const ring = (g, x, y, r) => {
    const a = Math.acos(1 - Math.min(0.9, 0.1 / Math.max(Math.abs(r), 0.12)));
    const n = Math.max(8, Math.min(64, Math.ceil(Math.PI / a)));
    g.beginPath();
    g.moveTo(x + r, y);
    for (let i = 1; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      g.lineTo(x + Math.cos(t) * r, y + Math.sin(t) * r);
    }
    g.closePath();
  };
  G.fillCircle = function fillCircle(x, y, r) { ring(this, x, y, r); return this.fillPath(); };
  G.strokeCircle = function strokeCircle(x, y, r) { ring(this, x, y, r); return this.strokePath(); };

  const T = Phaser.Textures.TextureManager.prototype;
  const addCanvas = T.addCanvas;
  T.addCanvas = function addCanvasLight(key, source, skipCache) {
    const ctx = source?.getContext?.('2d', { willReadFrequently: true });
    if (!ctx) return addCanvas.call(this, key, source, skipCache);
    ctx.getImageData = () => null;   // конструктор CanvasTexture: копии нет — и не надо
    try {
      return addCanvas.call(this, key, source, skipCache);
    } finally {
      delete ctx.getImageData;
    }
  };
}
