/**
 * Цветной контур команды у бойца: белое свечение вокруг каждого кадра листа
 * скина, испечённое один раз на холсте, за бойцом — под цвет команды (tint).
 *
 * Раньше контур рисовал эффект Phaser (preFX.addGlow): он на каждого бойца
 * каждый кадр трижды переключал экранный буфер и читал текстуру 71 раз на
 * пиксель — весь бой, даже когда никто не ходит. Испечённый стоит столько
 * же, сколько обычная картинка, и одинаков на всех телефонах.
 *
 * Экспорт: addHalo(scene, sheet, color), syncHalo(halo, view).
 * Зовёт WormView (_buildView, _syncView). Только вид, на бой не влияет.
 */
import { DEPTH } from '../config.js';

/** Мельче кадра во столько раз: боец на экране вдвое меньше кадра, а свечение и так размыто. */
const SIZE = 0.6;
const PAD = 9;

/** Текстура свечения листа (по кадру на кадр) — собрать при первой нужде. @returns {string} ключ */
function haloTexture(scene, sheet) {
  const key = `halo_${sheet}`;
  if (scene.textures.exists(key)) return key;
  const src = scene.textures.get(sheet);
  const names = src.getFrameNames();
  const f0 = src.get(names[0]);
  const w = Math.ceil(f0.cutWidth * SIZE), h = Math.ceil(f0.cutHeight * SIZE);
  const cw = w + PAD * 2, ch = h + PAD * 2, cols = 4;
  const canvas = document.createElement('canvas');
  canvas.width = cw * cols;
  canvas.height = ch * Math.ceil(names.length / cols);
  const ctx = canvas.getContext('2d');
  ctx.shadowColor = '#ffffff';
  const img = src.getSourceImage();
  const cells = names.map((name, i) => ({ name, x: (i % cols) * cw, y: Math.floor(i / cols) * ch }));
  for (const c of cells) {
    const f = src.get(c.name);
    // Дважды: плотная кромка у тела и мягкое свечение вокруг
    for (const blur of [3, 9]) {
      ctx.shadowBlur = blur;
      ctx.drawImage(img, f.cutX, f.cutY, f.cutWidth, f.cutHeight, c.x + PAD, c.y + PAD, w, h);
    }
  }
  // Сам боец на холсте не нужен — только его белая тень
  ctx.shadowColor = 'transparent';
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const tex = scene.textures.addCanvas(key, canvas);
  for (const c of cells) tex.add(c.name, 0, c.x, c.y, cw, ch);
  return key;
}

/** Контур за бойцом. */
export function addHalo(scene, sheet, color) {
  const f0 = scene.textures.get(sheet).get(0);
  const halo = scene.rig.world(scene.add.image(0, 0, haloTexture(scene, sheet), 0)
    .setTint(color).setDepth(DEPTH.WORM - 0.1));
  halo.frameH = f0.cutHeight * SIZE;
  return halo;
}

/** Каждый кадр: контур повторяет вид бойца — кадр, место, поворот, сплющивание. */
export function syncHalo(halo, view) {
  if (halo.frame.name !== view.frame.name) halo.setFrame(view.frame.name, false, false);
  halo.setOrigin(0.5, (view.originY * halo.frameH + PAD) / (halo.frameH + PAD * 2))
    .setPosition(view.x, view.y).setRotation(view.rotation)
    .setScale(view.scaleX / SIZE, view.scaleY / SIZE).setFlip(view.flipX, view.flipY)
    .setAlpha(view.alpha).setVisible(view.visible);
}
