/**
 * Оформление интерфейса: палитра, кнопки и иконки.
 *
 * Всё рисуется в canvas-текстуры один раз и дальше используется как обычные
 * картинки. Через Phaser.Graphics так не сделать: нужны градиенты, скругления
 * и тени, а Graphics их не умеет.
 *
 * Стиль — под оригинал: тёплая тёмная плашка с фаской, светлая кромка сверху,
 * тень снизу, янтарный акцент. Юникодные значки заменены на рисованные
 * иконки одной толщины: системный шрифт давал разный вес и размер.
 */

export const UI = {
  panelTop: '#4b5265',
  panelBottom: '#252a35',
  panelBorder: '#0d1015',
  highlight: 'rgba(255,255,255,0.22)',
  shadow: 'rgba(0,0,0,0.45)',

  primaryTop: '#d8544e',
  primaryBottom: '#7d2020',
  primaryBorder: '#2a0d0d',

  activeTop: '#f0b04a',
  activeBottom: '#9a6410',

  text: '#f4ece0',
  textDim: '#a9b0c0',
  accent: '#ffc247',
  bar: '#161a22',

  radius: 12,
  fontFamily: '"Worms UI", "Trebuchet MS", system-ui, sans-serif',
};

/** Шрифт интерфейса: размер + начертание, остальное одинаково. */
export function font(size, weight = 800, color = UI.text) {
  return {
    fontFamily: UI.fontFamily,
    fontSize: `${size}px`,
    fontStyle: `${weight}`,
    color,
    stroke: '#141821',
    strokeThickness: Math.max(2, Math.round(size / 7)),
  };
}

/**
 * Цвет текста — только если он другой. В Phaser setColor всегда заново
 * рисует надпись на её холсте и перезаливает текстуру, даже с тем же
 * цветом: в HUD это делалось каждый кадр (таймер, «чей ход», метки бойцов
 * за краем экрана) и на слабом телефоне съедало заметную часть кадра.
 */
export function setTextColor(text, color) {
  if (text.style.color !== color) text.setColor(color);
  return text;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Рисованные детали (assets/ui, docs/ui-art-prompts.md) и их «девятка»:
 * сколько пикселей картинки слева, сверху, справа и снизу — неизменяемые
 * углы и края; середина тянется.
 */
export const ART = {
  wood: ['ui_btn_wood', [46, 40, 46, 44]],
  orange: ['ui_btn_orange', [46, 40, 46, 44]],
  blue: ['ui_btn_blue', [46, 40, 46, 44]],
  red: ['ui_btn_red', [46, 40, 46, 44]],
  green: ['ui_btn_green', [46, 40, 46, 44]],
  panel: ['ui_panel', [50, 48, 50, 48]],
  chip: ['ui_chip', [44, 34, 44, 36]],
  groove: ['ui_progress', [34, 30, 34, 30]],
  fill: ['ui_progress_fill', [26, 24, 26, 24]],
  shelf: ['ui_tabbar', [70, 44, 70, 34]],
  bubble: ['ui_feed', [44, 34, 44, 50]],
  // Лента с флажком: тянется только середина, по высоте — целиком
  ribbon: ['ui_season', [96, 0, 70, 0]],
};

/**
 * Старые названия вида кнопки — на цвет дощечки. 'flat' — без картинки:
 * тёмная плашка под крупные панели в бою (арсенал), где дерево
 * во весь экран спорит с полем боя.
 */
const VARIANT_ART = { normal: 'wood', active: 'orange', primary: 'red' };

/** Есть ли рисованная деталь для вида (картинка могла не загрузиться). */
export function hasArt(scene, variant) {
  const a = ART[VARIANT_ART[variant] ?? variant];
  return Boolean(a && scene.textures.exists(a[0]));
}

/**
 * Нарисовать деталь «девяткой» в прямоугольник x, y, w, h. Масштаб углов k
 * — от высоты: на низкой кнопке углы и заклёпки мельче, на высокой — не
 * больше maxK, чтобы рамка не раздувалась.
 */
export function drawNine(ctx, scene, variant, x, y, w, h, maxK = 0.6) {
  const [key, [l, t, r, b]] = ART[VARIANT_ART[variant] ?? variant];
  const img = scene.textures.get(key).getSourceImage();
  const sw = img.width, sh = img.height;
  const k = Math.min(maxK, h / sh, w / (l + r + 8));
  const dl = l * k, dr = r * k, dt = t * k, db = b * k;
  const sx = [0, l, sw - r, sw], sy = [0, t, sh - b, sh];
  const dx = [x, x + dl, x + w - dr, x + w], dy = [y, y + dt, y + h - db, y + h];
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const cw = sx[i + 1] - sx[i], ch = sy[j + 1] - sy[j];
      const ow = dx[i + 1] - dx[i], oh = dy[j + 1] - dy[j];
      if (cw <= 0 || ch <= 0 || ow <= 0 || oh <= 0) continue;
      // +0.5: без нахлёста между кусками видны тонкие щели
      ctx.drawImage(img, sx[i], sy[j], cw, ch, dx[i], dy[j], ow + (i < 2 ? 0.5 : 0), oh + (j < 2 ? 0.5 : 0));
    }
  }
}

/** Текстура из рисованной детали: тот же отступ 6, что у обычной кнопки. */
export function ensureArt(scene, key, w, h, variant, maxK = 0.6) {
  if (scene.textures.exists(key)) return key;
  const pad = 6;
  const tex = scene.textures.createCanvas(key, Math.ceil(w + pad * 2), Math.ceil(h + pad * 2));
  drawNine(tex.getContext(), scene, variant, pad, pad, w, h, maxK);
  tex.refresh();
  return key;
}

/**
 * Текстура кнопки: нарисованная дощечка (дерево, оранжевая, синяя, красная,
 * зелёная). Пока картинок нет — прежняя плашка с градиентом, тёмной
 * обводкой, светлой кромкой сверху и падающей тенью.
 */
export function ensureButton(scene, key, w, h, variant = 'normal') {
  if (scene.textures.exists(key)) return key;
  if (hasArt(scene, variant)) return ensureArt(scene, key, w, h, variant);

  const pad = 6;
  const tex = scene.textures.createCanvas(key, w + pad * 2, h + pad * 2);
  const ctx = tex.getContext();
  const x = pad, y = pad;

  const tops = { normal: UI.panelTop, primary: UI.primaryTop, active: UI.activeTop };
  const bottoms = { normal: UI.panelBottom, primary: UI.primaryBottom, active: UI.activeBottom };
  const borders = { normal: UI.panelBorder, primary: UI.primaryBorder, active: UI.panelBorder };

  // Тень
  ctx.save();
  ctx.shadowColor = UI.shadow;
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = borders[variant] ?? UI.panelBorder;
  roundRect(ctx, x, y, w, h, UI.radius);
  ctx.fill();
  ctx.restore();

  // Тело
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, tops[variant] ?? UI.panelTop);
  g.addColorStop(1, bottoms[variant] ?? UI.panelBottom);
  ctx.fillStyle = g;
  roundRect(ctx, x + 2, y + 2, w - 4, h - 4, UI.radius - 2);
  ctx.fill();

  // Светлая кромка сверху — она и даёт ощущение объёма
  ctx.strokeStyle = UI.highlight;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + UI.radius, y + 3);
  ctx.lineTo(x + w - UI.radius, y + 3);
  ctx.stroke();

  tex.refresh();
  return key;
}

/** Круглая кнопка — под «Огонь». */
export function ensureRoundButton(scene, key, r, variant = 'primary') {
  if (scene.textures.exists(key)) return key;

  const pad = 8;
  const size = r * 2 + pad * 2;
  const tex = scene.textures.createCanvas(key, size, size);
  const ctx = tex.getContext();
  const c = size / 2;

  ctx.save();
  ctx.shadowColor = UI.shadow;
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = variant === 'primary' ? UI.primaryBorder : UI.panelBorder;
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const g = ctx.createLinearGradient(0, c - r, 0, c + r);
  g.addColorStop(0, variant === 'primary' ? UI.primaryTop : UI.panelTop);
  g.addColorStop(1, variant === 'primary' ? UI.primaryBottom : UI.panelBottom);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(c, c, r - 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = UI.highlight;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(c, c, r - 5, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();

  tex.refresh();
  return key;
}

/** Иконки одной толщины: юникодные значки давали разный вес и размер. */
const ICONS = {
  left: (ctx, s) => tri(ctx, s, Math.PI),
  right: (ctx, s) => tri(ctx, s, 0),
  up: (ctx, s) => chevron(ctx, s, 1),
  down: (ctx, s) => chevron(ctx, s, -1),
  jump: (ctx, s) => {
    stroke(ctx, s);
    const c = s / 2;
    ctx.beginPath();
    ctx.moveTo(c, s * 0.72); ctx.lineTo(c, s * 0.26);
    ctx.moveTo(c - s * 0.17, s * 0.43); ctx.lineTo(c, s * 0.26);
    ctx.lineTo(c + s * 0.17, s * 0.43);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(c - s * 0.22, s * 0.82); ctx.lineTo(c + s * 0.22, s * 0.82);
    ctx.stroke();
  },
  focus: (ctx, s) => {
    stroke(ctx, s);
    const c = s / 2, r = s * 0.22;
    ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(c, c - r - s * 0.14); ctx.lineTo(c, c - r + s * 0.02);
    ctx.moveTo(c, c + r - s * 0.02); ctx.lineTo(c, c + r + s * 0.14);
    ctx.moveTo(c - r - s * 0.14, c); ctx.lineTo(c - r + s * 0.02, c);
    ctx.moveTo(c + r - s * 0.02, c); ctx.lineTo(c + r + s * 0.14, c);
    ctx.stroke();
  },
  overview: (ctx, s) => corners(ctx, s, true),
  fullscreen: (ctx, s) => corners(ctx, s, false),
  // Домик: выход в меню
  home: (ctx, s) => {
    stroke(ctx, s);
    const c = s / 2, w = s * 0.26, h = s * 0.2;
    ctx.beginPath();
    ctx.moveTo(c - w - s * 0.05, c - h * 0.1);
    ctx.lineTo(c, c - h - s * 0.14);
    ctx.lineTo(c + w + s * 0.05, c - h * 0.1);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(c - w, c - h * 0.05);
    ctx.lineTo(c - w, c + h + s * 0.06);
    ctx.lineTo(c + w, c + h + s * 0.06);
    ctx.lineTo(c + w, c - h * 0.05);
    ctx.stroke();
  },

  // Два звена цепи: приглашение по ссылке
  link: (ctx, s) => {
    stroke(ctx, s);
    const c = s / 2, r = s * 0.15, d = s * 0.17;
    for (const k of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(c + d * k, c - d * k, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(c - d * 0.55, c + d * 0.55);
    ctx.lineTo(c + d * 0.55, c - d * 0.55);
    ctx.stroke();
  },
  // Динамик с волнами — звук включён; с крестом — выключен
  // --- вкладки меню ---
  // Скрещённые клинки: бой
  battle: (ctx, s) => {
    stroke(ctx, s);
    ctx.beginPath();
    ctx.moveTo(s * 0.24, s * 0.76); ctx.lineTo(s * 0.76, s * 0.24);
    ctx.moveTo(s * 0.76, s * 0.76); ctx.lineTo(s * 0.24, s * 0.24);
    ctx.moveTo(s * 0.24, s * 0.58); ctx.lineTo(s * 0.42, s * 0.76);
    ctx.moveTo(s * 0.76, s * 0.58); ctx.lineTo(s * 0.58, s * 0.76);
    ctx.stroke();
  },
  // Кубок: турниры
  trophy: (ctx, s) => {
    stroke(ctx, s);
    ctx.beginPath();
    ctx.moveTo(s * 0.32, s * 0.22); ctx.lineTo(s * 0.68, s * 0.22);
    ctx.lineTo(s * 0.66, s * 0.4);
    ctx.quadraticCurveTo(s * 0.62, s * 0.58, s * 0.5, s * 0.58);
    ctx.quadraticCurveTo(s * 0.38, s * 0.58, s * 0.34, s * 0.4);
    ctx.closePath();
    ctx.moveTo(s * 0.5, s * 0.58); ctx.lineTo(s * 0.5, s * 0.72);
    ctx.moveTo(s * 0.36, s * 0.78); ctx.lineTo(s * 0.64, s * 0.78);
    ctx.moveTo(s * 0.32, s * 0.28); ctx.quadraticCurveTo(s * 0.18, s * 0.3, s * 0.3, s * 0.44);
    ctx.moveTo(s * 0.68, s * 0.28); ctx.quadraticCurveTo(s * 0.82, s * 0.3, s * 0.7, s * 0.44);
    ctx.stroke();
  },
  // Список с галочкой: задания
  tasks: (ctx, s) => {
    stroke(ctx, s);
    ctx.beginPath();
    ctx.moveTo(s * 0.2, s * 0.32); ctx.lineTo(s * 0.28, s * 0.4); ctx.lineTo(s * 0.4, s * 0.24);
    ctx.moveTo(s * 0.5, s * 0.32); ctx.lineTo(s * 0.8, s * 0.32);
    ctx.moveTo(s * 0.2, s * 0.68); ctx.lineTo(s * 0.4, s * 0.68);
    ctx.moveTo(s * 0.5, s * 0.68); ctx.lineTo(s * 0.8, s * 0.68);
    ctx.stroke();
  },
  // Пьедестал: рейтинг
  podium: (ctx, s) => {
    ctx.fillStyle = UI.text;
    ctx.fillRect(s * 0.4, s * 0.24, s * 0.2, s * 0.54);
    ctx.fillRect(s * 0.18, s * 0.42, s * 0.2, s * 0.36);
    ctx.fillRect(s * 0.62, s * 0.52, s * 0.2, s * 0.26);
  },
  // Сумка с ручкой: магазин
  shop: (ctx, s) => {
    stroke(ctx, s);
    ctx.beginPath();
    ctx.moveTo(s * 0.22, s * 0.38); ctx.lineTo(s * 0.78, s * 0.38);
    ctx.lineTo(s * 0.72, s * 0.82); ctx.lineTo(s * 0.28, s * 0.82); ctx.closePath();
    ctx.moveTo(s * 0.37, s * 0.38); ctx.lineTo(s * 0.37, s * 0.3);
    ctx.quadraticCurveTo(s * 0.37, s * 0.16, s * 0.5, s * 0.16);
    ctx.quadraticCurveTo(s * 0.63, s * 0.16, s * 0.63, s * 0.3);
    ctx.lineTo(s * 0.63, s * 0.38);
    ctx.stroke();
  },
  // Свиток: дуэли по переписке
  scroll: (ctx, s) => {
    stroke(ctx, s);
    ctx.beginPath();
    ctx.moveTo(s * 0.3, s * 0.2); ctx.lineTo(s * 0.74, s * 0.2);
    ctx.quadraticCurveTo(s * 0.84, s * 0.2, s * 0.84, s * 0.3);
    ctx.quadraticCurveTo(s * 0.84, s * 0.38, s * 0.74, s * 0.38);
    ctx.moveTo(s * 0.3, s * 0.2); ctx.quadraticCurveTo(s * 0.22, s * 0.2, s * 0.22, s * 0.3);
    ctx.lineTo(s * 0.22, s * 0.72);
    ctx.quadraticCurveTo(s * 0.22, s * 0.82, s * 0.32, s * 0.82); ctx.lineTo(s * 0.74, s * 0.82);
    ctx.moveTo(s * 0.74, s * 0.2); ctx.lineTo(s * 0.74, s * 0.82);
    ctx.moveTo(s * 0.34, s * 0.44); ctx.lineTo(s * 0.62, s * 0.44);
    ctx.moveTo(s * 0.34, s * 0.58); ctx.lineTo(s * 0.62, s * 0.58);
    ctx.moveTo(s * 0.34, s * 0.7); ctx.lineTo(s * 0.52, s * 0.7);
    ctx.stroke();
  },
  // Футболка: скины
  shirt: (ctx, s) => {
    stroke(ctx, s);
    ctx.beginPath();
    ctx.moveTo(s * 0.38, s * 0.2); ctx.quadraticCurveTo(s * 0.5, s * 0.3, s * 0.62, s * 0.2);
    ctx.lineTo(s * 0.84, s * 0.32); ctx.lineTo(s * 0.76, s * 0.46); ctx.lineTo(s * 0.68, s * 0.42);
    ctx.lineTo(s * 0.68, s * 0.82); ctx.lineTo(s * 0.32, s * 0.82); ctx.lineTo(s * 0.32, s * 0.42);
    ctx.lineTo(s * 0.24, s * 0.46); ctx.lineTo(s * 0.16, s * 0.32); ctx.closePath();
    ctx.stroke();
  },
  // Голова и плечи: профиль
  profile: (ctx, s) => {
    stroke(ctx, s);
    ctx.beginPath();
    ctx.arc(s * 0.5, s * 0.36, s * 0.14, 0, Math.PI * 2);
    ctx.moveTo(s * 0.24, s * 0.8);
    ctx.quadraticCurveTo(s * 0.26, s * 0.56, s * 0.5, s * 0.56);
    ctx.quadraticCurveTo(s * 0.74, s * 0.56, s * 0.76, s * 0.8);
    ctx.stroke();
  },
  // Смайлик: эмоции в бою
  emote: (ctx, s) => {
    stroke(ctx, s);
    const c = s / 2;
    ctx.beginPath(); ctx.arc(c, c, s * 0.3, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = UI.text;
    ctx.beginPath(); ctx.arc(c - s * 0.1, c - s * 0.07, s * 0.035, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(c + s * 0.1, c - s * 0.07, s * 0.035, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(c, c + s * 0.02, s * 0.15, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke();
  },
  // Три точки: редкие кнопки спрятаны под одной
  arsenal: (ctx, s) => {
    const c = s * 0.18, w = s * 0.26, g = s * 0.1;
    ctx.fillStyle = '#ffffff';
    // Свой roundRect, не ctx.roundRect: нативного нет в Safari < 16 (iOS 15),
    // и HUD арены с крюком там не собирался вовсе
    for (const [x, y] of [[c, c], [c + w + g, c], [c, c + w + g], [c + w + g, c + w + g]]) {
      roundRect(ctx, x, y, w, w, s * 0.05); ctx.fill();
    }
  },
  more: (ctx, s) => {
    ctx.fillStyle = '#ffffff';
    for (const k of [0.28, 0.5, 0.72]) {
      ctx.beginPath(); ctx.arc(s * k, s / 2, s * 0.075, 0, Math.PI * 2); ctx.fill();
    }
  },
  sound: (ctx, s) => speaker(ctx, s, false),
  mute: (ctx, s) => speaker(ctx, s, true),
  music: (ctx, s) => note(ctx, s, false),
  'music-off': (ctx, s) => note(ctx, s, true),
  help: (ctx, s) => {
    stroke(ctx, s);
    ctx.lineCap = 'round';
    const c = s / 2;
    ctx.beginPath();
    ctx.arc(c, c - s * 0.09, s * 0.16, Math.PI * 0.9, Math.PI * 2.25);
    ctx.lineTo(c, c + s * 0.16);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(c, c + s * 0.32, s * 0.045, 0, Math.PI * 2);
    ctx.fillStyle = UI.text;
    ctx.fill();
  },
};

function speaker(ctx, s, muted) {
  stroke(ctx, s);
  const c = s / 2;
  ctx.fillStyle = UI.text;
  ctx.beginPath();
  ctx.moveTo(s * 0.2, c - s * 0.09);
  ctx.lineTo(s * 0.32, c - s * 0.09);
  ctx.lineTo(s * 0.47, c - s * 0.23);
  ctx.lineTo(s * 0.47, c + s * 0.23);
  ctx.lineTo(s * 0.32, c + s * 0.09);
  ctx.lineTo(s * 0.2, c + s * 0.09);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  if (muted) {
    ctx.moveTo(s * 0.58, c - s * 0.12); ctx.lineTo(s * 0.8, c + s * 0.12);
    ctx.moveTo(s * 0.8, c - s * 0.12); ctx.lineTo(s * 0.58, c + s * 0.12);
  } else {
    ctx.arc(s * 0.5, c, s * 0.14, -Math.PI / 4, Math.PI / 4);
    ctx.moveTo(s * 0.5 + Math.cos(-Math.PI / 4) * s * 0.27, c + Math.sin(-Math.PI / 4) * s * 0.27);
    ctx.arc(s * 0.5, c, s * 0.27, -Math.PI / 4, Math.PI / 4);
  }
  ctx.stroke();
}

/** Две восьмые под ребром — значок музыки; off — перечёркнут. */
function note(ctx, s, off) {
  stroke(ctx, s);
  ctx.fillStyle = UI.text;
  const r = s * 0.1;
  const heads = [[s * 0.32, s * 0.7], [s * 0.7, s * 0.62]];
  for (const [x, y] of heads) {
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.25, r, -0.35, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(heads[0][0] + r * 1.1, heads[0][1]);
  ctx.lineTo(heads[0][0] + r * 1.1, s * 0.26);
  ctx.lineTo(heads[1][0] + r * 1.1, s * 0.18);
  ctx.lineTo(heads[1][0] + r * 1.1, heads[1][1]);
  ctx.stroke();
  if (off) {
    ctx.beginPath();
    ctx.moveTo(s * 0.18, s * 0.18);
    ctx.lineTo(s * 0.82, s * 0.82);
    ctx.stroke();
  }
}

function stroke(ctx, s) {
  ctx.strokeStyle = UI.text;
  ctx.lineWidth = Math.max(2, s * 0.09);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

function tri(ctx, s, rot) {
  const c = s / 2, r = s * 0.28;
  ctx.save();
  ctx.translate(c, c);
  ctx.rotate(rot);
  ctx.fillStyle = UI.text;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(-r * 0.75, -r * 0.95);
  ctx.lineTo(-r * 0.75, r * 0.95);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** dir = 1 — «крышей» вверх, dir = -1 — вниз. */
function chevron(ctx, s, dir) {
  stroke(ctx, s);
  const c = s / 2, w = s * 0.26, h = s * 0.15;
  ctx.beginPath();
  ctx.moveTo(c - w, c + h * dir);
  ctx.lineTo(c, c - h * dir);
  ctx.lineTo(c + w, c + h * dir);
  ctx.stroke();
}

function corners(ctx, s, inward) {
  stroke(ctx, s);
  const a = s * 0.24, b = s * 0.76, k = s * 0.16;
  const seg = (x, y, dx, dy) => {
    ctx.beginPath();
    ctx.moveTo(x + dx * k, y); ctx.lineTo(x, y); ctx.lineTo(x, y + dy * k);
    ctx.stroke();
  };
  if (inward) {
    seg(a, a, 1, 1); seg(b, a, -1, 1); seg(a, b, 1, -1); seg(b, b, -1, -1);
  } else {
    seg(a, a, 1, 1); seg(b, a, -1, 1); seg(a, b, 1, -1); seg(b, b, -1, -1);
    ctx.beginPath();
    ctx.moveTo(a + k, a + k); ctx.lineTo(b - k, b - k);
    ctx.moveTo(b - k, a + k); ctx.lineTo(a + k, b - k);
    ctx.stroke();
  }
}

export function ensureIcon(scene, name, size) {
  const key = `icon-${name}-${size}`;
  if (scene.textures.exists(key)) return key;
  const draw = ICONS[name];
  if (!draw) return null;
  const tex = scene.textures.createCanvas(key, size, size);
  const ctx = tex.getContext();
  draw(ctx, size);
  tex.refresh();
  return key;
}
