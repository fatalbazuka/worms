/**
 * Рисованные кодом детали вокруг боссов: силовой щит, напольная кнопка, круг
 * опасной зоны, стена пламени. Всё — текстуры с объёмом и обводкой, а не
 * голые фигуры Phaser. Есть рисунок (tools/build_raid.py, листы raid_gadgets и
 * raid_glow) — ставится он, код остаётся запасным.
 *
 * Экспорт: gadget (картинка детали), zone (круг или овал зоны), flameWall,
 * bossBarTexture (полоса здоровья босса в интерфейсе).
 * Зовут: raidRobot.js, raidDragon.js, foundryBosses.js, winterBosses.js,
 * scenes/game/raid.js.
 *
 * Подводный камень: зона рисуется ровно по своим радиусам — по этому краю
 * игрок решает, где стоять. Картинкой с неровным краем её не заменять.
 */
import { DEPTH } from '../config.js';
import { has } from '../core/assets.js';
import { RAID_ART, RAID_PX } from '../core/raidArt.js';
import { drawNine, hasArt } from './theme.js';

/** Во сколько раз текстура крупнее экранной — чтобы не мылилась при приближении. */
const K = 3;
const INK = '#1a1410';
const css = (c, a = 1) => `rgba(${c >> 16 & 255},${c >> 8 & 255},${c & 255},${a})`;

function canvas(scene, key, w, h, draw, k = K) {
  if (scene.textures.exists(key)) return key;
  const t = scene.textures.createCanvas(key, Math.ceil(w * k), Math.ceil(h * k)), c = t.getContext();
  c.scale(k, k);
  c.lineJoin = c.lineCap = 'round';
  draw(c, w, h);
  t.refresh();
  return key;
}

/** Щит: стеклянный шар с сотами, яркой кромкой и бликом. */
function drawShield(c, w) {
  const m = w / 2, r = m - 6;
  c.save();
  c.beginPath(); c.arc(m, m, r, 0, Math.PI * 2); c.clip();
  const body = c.createRadialGradient(m, m, r * 0.35, m, m, r);
  body.addColorStop(0, 'rgba(110,205,255,0.03)');
  body.addColorStop(0.7, 'rgba(90,190,255,0.16)');
  body.addColorStop(1, 'rgba(120,225,255,0.62)');
  c.fillStyle = body; c.fillRect(0, 0, w, w);
  // Соты видны к краю: середина чистая, босса не закрывает
  const a = 15, dx = a * Math.sqrt(3);
  c.lineWidth = 1.6;
  for (let row = -1, y = 0; y < w + a; row++, y = row * a * 1.5) {
    for (let x = row % 2 ? dx / 2 : 0; x < w + dx; x += dx) {
      const far = Math.hypot(x - m, y - m) / r;
      if (far < 0.45) continue;
      c.strokeStyle = `rgba(200,244,255,${Math.min(0.6, (far - 0.45) * 0.95).toFixed(2)})`;
      c.beginPath();
      for (let i = 0; i < 6; i++) c.lineTo(x + a * Math.sin(i * Math.PI / 3), y + a * Math.cos(i * Math.PI / 3));
      c.closePath(); c.stroke();
    }
  }
  c.restore();
  for (const [lw, col] of [[9, 'rgba(40,150,255,0.35)'], [5, '#58c8ff'], [2, '#e8fbff']]) {
    c.lineWidth = lw; c.strokeStyle = col;
    c.beginPath(); c.arc(m, m, r, 0, Math.PI * 2); c.stroke();
  }
  c.lineWidth = 7; c.strokeStyle = 'rgba(255,255,255,0.75)';
  c.beginPath(); c.arc(m, m, r - 13, Math.PI * 1.08, Math.PI * 1.36); c.stroke();
  c.beginPath(); c.arc(m, m, r - 13, Math.PI * 1.43, Math.PI * 1.47); c.stroke();
}

/** Трещины поверх щита: одна кнопка из двух уже нажата. */
function drawCracks(c, w) {
  const m = w / 2;
  for (const [lw, col] of [[7, 'rgba(20,70,140,0.55)'], [3, '#ffffff']]) {
    c.lineWidth = lw; c.strokeStyle = col;
    for (const [a, turn] of [[0.7, 1], [2.3, -1], [3.9, 1], [5.4, -1]]) {
      c.beginPath();
      // Ломаная от кромки внутрь, с короткой веткой
      const at = (r, d) => [m + Math.cos(a + d * turn) * r, m + Math.sin(a + d * turn) * r];
      c.moveTo(...at(m - 7, 0)); c.lineTo(...at(m - 24, 0.14)); c.lineTo(...at(m - 36, 0)); c.lineTo(...at(m - 54, 0.2));
      c.moveTo(...at(m - 24, 0.14)); c.lineTo(...at(m - 34, 0.32));
      c.stroke();
    }
  }
}

/** Кнопка на полу: стальная плита с жёлто-чёрной кромкой и шляпка; нажатая — утоплена. */
const drawButton = (down) => (c, w, h) => {
  const m = w / 2, box = (x, y, bw, bh, r) => { c.beginPath(); c.roundRect(x, y, bw, bh, r); };
  const [top, mid, low] = down ? ['#b8ffb0', '#43d65f', '#1c8a3c'] : ['#ffb0a0', '#ff4a3c', '#b01f1f'];
  const lid = down ? 7 : 15, y = h - 15 - lid;
  const glow = c.createRadialGradient(m, h - 14, 4, m, h - 14, m);
  glow.addColorStop(0, down ? 'rgba(90,255,130,0.6)' : 'rgba(255,90,70,0.5)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = glow; c.fillRect(0, 0, w, h);
  c.lineWidth = 3; c.strokeStyle = INK;
  const g = c.createLinearGradient(0, y, 0, h - 12);
  g.addColorStop(0, top); g.addColorStop(0.4, mid); g.addColorStop(1, low);
  c.fillStyle = g;
  c.beginPath(); c.moveTo(m - 21, h - 13); c.lineTo(m - 21, y + 8);
  c.quadraticCurveTo(m - 20, y, m - 10, y); c.lineTo(m + 10, y); c.quadraticCurveTo(m + 20, y, m + 21, y + 8);
  c.lineTo(m + 21, h - 13); c.closePath(); c.fill(); c.stroke();
  c.lineWidth = 2.5; c.strokeStyle = 'rgba(255,255,255,0.8)';
  c.beginPath(); c.moveTo(m - 13, y + 4.5); c.lineTo(m - 2, y + 4.5); c.stroke();
  // Плита
  const s = c.createLinearGradient(0, h - 15, 0, h - 2);
  s.addColorStop(0, '#8d99ad'); s.addColorStop(1, '#4a5468');
  c.fillStyle = s; box(m - 31, h - 15, 62, 13, 5); c.fill();
  c.save(); box(m - 31, h - 9, 62, 7, 3); c.clip();
  c.fillStyle = '#ffc93a'; c.fillRect(0, h - 9, w, 7);
  c.fillStyle = '#2a2420';
  for (let x = m - 40; x < m + 40; x += 12) { c.beginPath(); c.moveTo(x, h); c.lineTo(x + 6, h); c.lineTo(x + 13, h - 10); c.lineTo(x + 7, h - 10); c.fill(); }
  c.restore();
  c.lineWidth = 3; c.strokeStyle = INK; box(m - 31, h - 15, 62, 13, 5); c.stroke();
};

/** Осколок щита — им он и рассыпается, когда нажаты обе кнопки. */
function drawShard(c, w, h) {
  c.beginPath(); c.moveTo(3, h * 0.35); c.lineTo(w * 0.62, 3); c.lineTo(w - 3, h * 0.55); c.lineTo(w * 0.35, h - 3); c.closePath();
  const g = c.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#f0fdff'); g.addColorStop(1, '#4db8ff');
  c.fillStyle = g; c.fill(); c.lineWidth = 2; c.strokeStyle = '#1f5f9a'; c.stroke();
}

/** Деталь: [запасной рисунок, ширина, высота, точка крепления]. */
const GADGETS = {
  fx_raid_shield: [drawShield, 204, 204, [0.5, 0.5]],
  fx_raid_shield_crack: [(c, w) => { drawShield(c, w); drawCracks(c, w); }, 204, 204, [0.5, 0.5]],
  mon_raid_button: [drawButton(false), 84, 40, [0.5, 1]],
  mon_raid_button_down: [drawButton(true), 84, 40, [0.5, 1]],
  fx_raid_shard: [drawShard, 26, 22, [0.5, 0.5]],
};

/** Картинка детали по ключу; рисунка нет — запасная. Вторым вызовом с obj меняет позу. */
export function gadget(scene, key, x, y, { depth = 0, obj = null } = {}) {
  const art = has(scene, key) && RAID_ART[key];
  const [draw, w, h, at] = GADGETS[key] ?? [];
  const tex = art ? key : canvas(scene, `code-${key}`, w, h, draw);
  const o = obj ?? scene.rig.world(scene.add.image(x, y, tex).setDepth(DEPTH.WORM + depth));
  if (obj && o.texture.key !== tex) o.setTexture(tex);
  return o.setPosition(x, y).setOrigin(...(art || at)).setScale(1 / (art ? RAID_PX : K));
}

/**
 * Зона с радиусами rx, ry (в мире): цвет густеет к краю, по краю — чёткий
 * пунктир с тёмной подложкой, на любом фоне видно, где она кончается.
 */
export function zone(scene, x, y, rx, ry, color, depth = DEPTH.FX) {
  const k = Math.min(2, 460 / Math.max(rx, ry)), pad = 6;
  const key = canvas(scene, `code-zone-${color}-${Math.round(rx)}-${Math.round(ry)}`, (rx + pad) * 2, (ry + pad) * 2, (c, w, h) => {
    c.save();
    c.translate(w / 2, h / 2); c.scale(1, ry / rx);
    const g = c.createRadialGradient(0, 0, rx * 0.3, 0, 0, rx);
    g.addColorStop(0, css(color, 0.04)); g.addColorStop(0.75, css(color, 0.14)); g.addColorStop(1, css(color, 0.38));
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, rx, 0, Math.PI * 2); c.fill();
    c.restore();
    // Пунктир — целым числом штрихов, чтобы в месте стыка не слипся
    const len = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
    const n = Math.max(8, Math.round(len / 34));
    c.setLineDash([len / n * 0.6, len / n * 0.4]);
    for (const [lw, col] of [[8, css(0x1a1410, 0.55)], [4.5, css(color, 1)]]) {
      c.lineWidth = lw; c.strokeStyle = col;
      c.beginPath(); c.ellipse(w / 2, h / 2, rx, ry, 0, 0, Math.PI * 2); c.stroke();
    }
  }, k);
  return scene.rig.world(scene.add.image(x, y, key).setScale(1 / k).setDepth(depth));
}

/** Стена пламени: у пасти жарко, к краю карты бледнее. Размер и сторону ставит хозяин (drawBody). */
export function flameWall(scene) {
  const key = canvas(scene, 'code-flamewall', 256, 64, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, css(0xffc04a, 0.95)); g.addColorStop(0.06, css(0xff7a2a, 0.75));
    g.addColorStop(0.45, css(0xff5a1f, 0.42)); g.addColorStop(1, css(0xff3a10, 0.22));
    c.fillStyle = g; c.fillRect(0, 0, w, h);
  }, 1);
  return scene.rig.world(scene.add.image(0, 0, key).setOrigin(0).setDepth(DEPTH.TERRAIN + 1));
}

/** Полоса босса: жёлоб (fill = false) или красная заливка тех же размеров — её обрезает setCrop. */
export function bossBarTexture(scene, w, h, fill) {
  return canvas(scene, `code-bossbar-${w}-${h}-${fill ? 1 : 0}`, w, h, (c) => {
    const box = (d, r) => { c.beginPath(); c.roundRect(d, d, w - d * 2, h - d * 2, r); };
    if (!fill) {
      if (hasArt(scene, 'groove')) { drawNine(c, scene, 'groove', 0, 0, w, h, 0.7); return; }
      c.fillStyle = '#10131a'; box(1, h / 2); c.fill();
      c.lineWidth = 3; c.strokeStyle = '#ffb84a'; box(2, h / 2 - 2); c.stroke();
      return;
    }
    const d = h * 0.2, g = c.createLinearGradient(0, d, 0, h - d);
    g.addColorStop(0, '#ff8a6a'); g.addColorStop(0.45, '#e8392e'); g.addColorStop(1, '#9c1620');
    c.fillStyle = g; box(d, h / 2 - d); c.fill();
    c.lineWidth = 2; c.strokeStyle = 'rgba(60,8,12,0.85)'; box(d, h / 2 - d); c.stroke();
    c.lineWidth = 3; c.strokeStyle = 'rgba(255,255,255,0.5)';
    c.beginPath(); c.moveTo(h * 0.6, d + 5); c.lineTo(w - h * 0.7, d + 5); c.stroke();
  }, 1);
}
