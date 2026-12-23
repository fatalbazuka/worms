/**
 * Новогодний наряд — сам включается 20 декабря и сам снимается 15 января
 * (по часам устройства). Только картинка: ни бой, ни сеть, ни запись дуэли
 * о нём не знают, Math.random здесь не из ГПСЧ симуляции.
 *
 *   dressBackdrop — снег и гирлянда на заднике меню (MenuScene._backdrop);
 *   holidayHat / placeHat — колпак бойцу: в бою (entities/WormView.js) и на
 *     главной (menu/root.js). Только листам без своего головного убора
 *     (HATLESS): королю и пирату он сел бы поверх короны и треуголки;
 *   fireworks — салют к конфетти за победу (scenes/game/result.js).
 *
 * Для проверки: ?holiday=on и ?holiday=off в адресе.
 */

const HAT = 'ny-hat';
const BULBS = [0xff5a5a, 0xffd45a, 0x6ee36e, 0x5aa9ff, 0xff8ad4];
/** Листы, у которых голова свободна. */
const HATLESS = new Set(['smiley', 'skin_ice', 'skin_alien', 'skin_toxic', 'skin_rage', 'skin_bubblegum',
  'skin_zipper', 'skin_penguin']);
/** Лист → макушка каждого кадра {x, y} в пикселях кадра (null — лежит или пусто). */
const crowns = new Map();

/** Праздник ли сейчас. */
export function holidayOn(now = new Date()) {
  const forced = new URLSearchParams(globalThis.location?.search ?? '').get('holiday');
  if (forced) return forced !== 'off';
  const m = now.getMonth(), d = now.getDate();
  return (m === 11 && d >= 20) || (m === 0 && d <= 14);
}

/** Текстура колпака 44×40: красный, с опушкой и помпоном, кончик влево. */
function hatTexture(scene) {
  if (scene.textures.exists(HAT)) return;
  const k = 2;   // рисуем вдвое крупнее — на главной боец большой
  const t = scene.textures.createCanvas(HAT, 44 * k, 40 * k);
  const c = t.getContext();
  c.scale(k, k);
  c.lineWidth = 2.5; c.strokeStyle = '#1a1420'; c.lineJoin = 'round';
  c.fillStyle = '#e3303a';
  c.beginPath(); c.moveTo(38, 31); c.quadraticCurveTo(34, 5, 17, 6); c.quadraticCurveTo(8, 8, 6, 19);
  c.quadraticCurveTo(12, 13, 15, 17); c.lineTo(8, 31); c.closePath(); c.fill(); c.stroke();
  c.fillStyle = '#ffffff';
  c.beginPath(); c.arc(6, 21, 4.6, 0, Math.PI * 2); c.fill(); c.stroke();
  c.beginPath(); c.roundRect(5, 28, 35, 9, 4.5); c.fill(); c.stroke();
  t.refresh();
}

/**
 * Макушки по кадрам листа: верхняя строка с непрозрачными точками. Кадр,
 * где рисунок шире, чем выше (полёт), — без колпака.
 */
function crownsOf(scene, sheet) {
  if (crowns.has(sheet)) return crowns.get(sheet);
  const tex = scene.textures.get(sheet);
  const src = tex.getSourceImage();
  const cv = document.createElement('canvas');
  cv.width = src.width; cv.height = src.height;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, 0, 0);
  const list = [];
  for (let i = 0; tex.has(i); i++) {
    const f = tex.get(i);
    const w = f.cutWidth, h = f.cutHeight;
    const px = ctx.getImageData(f.cutX, f.cutY, w, h).data;
    let top = -1, x0 = w, x1 = 0, y1 = 0, sum = 0, n = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (px[(y * w + x) * 4 + 3] < 128) continue;
        if (top < 0) top = y;
        if (y < top + 4) { sum += x; n++; }
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y1 = y;
      }
    }
    list.push(n && x1 - x0 < (y1 - top) * 1.35 ? { x: sum / n, y: top } : null);
  }
  crowns.set(sheet, list);
  return list;
}

/** Колпак для бойца с листом sheet; не праздник или голова занята — null. */
export function holidayHat(scene, sheet) {
  if (!holidayOn() || !HATLESS.has(sheet)) return null;
  hatTexture(scene);
  return scene.add.image(0, 0, HAT).setOrigin(0.5, 0.86);
}

/** Посадить колпак на текущий кадр бойца: место, поворот, сжатие, прозрачность. */
export function placeHat(scene, hat, view, sheet) {
  const top = crownsOf(scene, sheet)[Number(view.frame.name)];
  hat.setVisible(Boolean(top) && view.visible);
  if (!top) return;
  const mirror = view.flipX ? -1 : 1;
  const x = (top.x - view.originX * view.width) * mirror * view.scaleX;
  const y = (top.y + 9 - view.originY * view.height) * view.scaleY;
  const cos = Math.cos(view.rotation), sin = Math.sin(view.rotation);
  hat.setPosition(view.x + x * cos - y * sin, view.y + x * sin + y * cos)
    // Смотрит влево — кончик колпака сзади, справа
    .setRotation(view.rotation + 0.12 * mirror).setFlipX(!view.flipX)
    .setScale(view.scaleX * 0.62, view.scaleY * 0.62).setAlpha(view.alpha);
}

/** Мягкая точка: снежинка и огонёк гирлянды. */
function dot(scene) {
  const key = 'ny-dot';
  if (!scene.textures.exists(key)) {
    const t = scene.textures.createCanvas(key, 32, 32);
    const c = t.getContext();
    const g = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.95)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, 32, 32);
    t.refresh();
  }
  return key;
}

/**
 * Снег и гирлянда на задник меню размером W×H. Вернуть созданное: меню само
 * убирает это при повороте экрана.
 */
export function dressBackdrop(scene, W, H) {
  if (!holidayOn()) return [];
  const key = dot(scene);
  const snow = scene.add.particles(0, 0, key, {
    x: { min: -40, max: W + 40 }, y: -12,
    speedY: { min: H / 16, max: H / 9 }, speedX: { min: -14, max: 14 },
    lifespan: 16000, frequency: 260, advance: 14000,
    scale: { min: 0.14, max: 0.42 }, alpha: { min: 0.35, max: 0.85 },
  }).setDepth(-9);
  const wire = scene.add.graphics().setDepth(-8);
  wire.lineStyle(3, 0x1d3a2a, 0.9);
  const out = [snow, wire];
  const spans = Math.max(2, Math.round(W / 240)), step = W / spans, sag = 26;
  const yAt = (x) => { const t = (x % step) / step; return 4 + sag * 4 * t * (1 - t); };
  wire.beginPath(); wire.moveTo(0, 4);
  for (let x = 6; x <= W; x += 6) wire.lineTo(x, yAt(x));
  wire.strokePath();
  let i = 0;
  for (let x = step / 10; x < W; x += step / 5, i++) {
    const color = BULBS[i % BULBS.length];
    const y = yAt(x) + 7;
    const glow = scene.add.image(x, y, key).setTint(color).setDepth(-7).setScale(1.5).setAlpha(0.5);
    const bulb = scene.add.ellipse(x, y, 10, 14, color).setStrokeStyle(1.5, 0x141821, 0.8).setDepth(-6);
    // Мигают через один
    scene.tweens.add({ targets: glow, alpha: 0.08, duration: 900, delay: (i % 2) * 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    out.push(glow, bulb);
  }
  return out;
}

/** Салют в верхней половине экрана w×h: fx — ui/Fx.js. */
export function fireworks(scene, fx, w, h, depth) {
  if (!holidayOn()) return;
  for (let i = 0; i < 6; i++) {
    scene.time.delayedCall(250 + i * 420, () => {
      fx.burst(w * (0.15 + Math.random() * 0.7), h * (0.1 + Math.random() * 0.25), {
        count: 30, colors: [BULBS[i % BULBS.length], 0xffffff], speed: [90, 260], gravity: 130,
        life: [700, 1300], scale: [0.7, 0.05], ui: true, depth,
      });
    });
  }
}
