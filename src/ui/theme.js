/**
 * Оформление интерфейса Phaser: палитра, шрифт, текстуры кнопок и панелей.
 *
 * Экспорт: UI (палитра), font(), setTextColor(), cssColor(), drawHintCard(),
 * roundRect(), ART/hasArt/drawNine/ensureArt (рисованные детали assets/ui
 * «девяткой»), ensureButton/ensureRoundButton (плашки), ensureIcon (иконки,
 * живут в icons.js). Зовут: весь src/ui, MenuScene, GameScene.
 *
 * Всё рисуется в canvas-текстуры один раз и дальше используется как обычные
 * картинки. Через Phaser.Graphics так не сделать: нужны градиенты, скругления
 * и тени, а Graphics их не умеет. Phaser здесь не импортируется и других
 * зависимостей нет — модуль можно подключать откуда угодно.
 *
 * Стиль — под оригинал: тёплая тёмная плашка с фаской, светлая кромка сверху,
 * тень снизу, янтарный акцент. Есть картинки assets/ui — кнопки из них.
 *
 * Правило кэша текстур: TextureManager один на всю игру (все сцены), а
 * ensure* возвращают готовый ключ, НЕ проверяя его размер. Поэтому в ключе
 * должно быть всё, что меняет пиксели: ширина, высота, вид, радиус
 * (`ui-sq-${size}`, `ui-help-${w}x${h}`). Ключ без размера — только у
 * текстур, чей размер в коде постоянный.
 *
 * HTML-окна (Overlay.js, SiteAuth.js) повторяют палитру и «девятку» ART в
 * CSS вручную: поменял вставки ART или цвет — проверь и их.
 *
 * Виды дощечек: wood (normal), orange (active), red (primary), blue, green
 * — картинки; purple и yellow — их перекраска на лету (DERIVED).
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

  // Жёлтая карточка подсказки с тёмными чернилами: Tips, Coach, строка
  // подсказки HUD, «коснись» у точек троса (drawHintCard — то же числами)
  hint: '#ffe27a',
  ink: '#1a1408',

  radius: 12,
  fontFamily: '"Worms UI", "Trebuchet MS", system-ui, sans-serif',
};

/** Тёмный ли цвет надписи ('#rrggbb'): такие пишут только по светлой плашке. */
function isInk(color) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return false;
  const n = parseInt(color.slice(1), 16);
  return (n >> 16) * 0.3 + (n >> 8 & 255) * 0.59 + (n & 255) * 0.11 < 90;
}

/**
 * Шрифт интерфейса: размер + начертание, остальное одинаково. Тёмному тексту
 * обводка не нужна: она тоже тёмная, съедает просветы в буквах, и строка на
 * жёлтом читалась пятном.
 */
export function font(size, weight = 800, color = UI.text) {
  return {
    fontFamily: UI.fontFamily,
    fontSize: `${size}px`,
    fontStyle: `${weight}`,
    color,
    stroke: '#141821',
    strokeThickness: isInk(color) ? 0 : Math.max(2, Math.round(size / 7)),
  };
}

/** Чернила на светлой плашке: подсказки, «Понятно», плашка ствола. */
export function inkFont(size, weight = 800, color = UI.ink) {
  return font(size, weight, color);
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

/** Цвет числом (0xRRGGBB, как в Phaser.Graphics) → CSS-строка '#rrggbb'. */
export function cssColor(n) {
  return `#${n.toString(16).padStart(6, '0')}`;
}

/**
 * Жёлтая карточка подсказки на Graphics: заливка UI.hint, обводка UI.ink.
 * alpha — прозрачность заливки (Coach приглушает её в чужой ход).
 */
export function drawHintCard(g, x, y, w, h, r, alpha = 0.97) {
  g.fillStyle(0xffe27a, alpha).fillRoundedRect(x, y, w, h, r);
  g.lineStyle(3, 0x1a1408, 0.9).strokeRoundedRect(x, y, w, h, r);
  return g;
}

/**
 * Путь прямоугольника со скруглёнными углами (beginPath…closePath, без
 * заливки). Свой, а не ctx.roundRect: того нет в Safari < 16.
 */
export function roundRect(ctx, x, y, w, h, r) {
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
 * углы и края; середина тянется. Числа должны совпадать с PNG; для panel и
 * btn_* они же вручную стоят в CSS border-image (Overlay.js ART_CSS,
 * SiteAuth.js) — там в порядке CSS: сверху, справа, снизу, слева.
 */
export const ART = {
  wood: ['ui_btn_wood', [46, 40, 46, 44]],
  orange: ['ui_btn_orange', [46, 40, 46, 44]],
  blue: ['ui_btn_blue', [46, 40, 46, 44]],
  red: ['ui_btn_red', [46, 40, 46, 44]],
  green: ['ui_btn_green', [46, 40, 46, 44]],
  // Фиолетовая и жёлтая — не отдельные PNG, а перекраска синей и оранжевой
  // (DERIVED ниже): карточкам главного нужно больше цветов, чем нарисовано
  purple: ['ui_btn_purple', [46, 40, 46, 44]],
  yellow: ['ui_btn_yellow', [46, 40, 46, 44]],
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
 * Старые названия вида кнопки — на цвет дощечки: на это соответствие
 * полагаются MenuScene, GameScene (_overButton) и Hud. 'flat' — без
 * картинки: тёмная плашка под крупные панели в бою (арсенал), где дерево
 * во весь экран спорит с полем боя.
 */
const VARIANT_ART = { normal: 'wood', active: 'orange', primary: 'red' };

/**
 * Дощечки-перекраски: ключ → [исходная картинка, середина оттенка исходной
 * (градусы), сдвиг оттенка, множитель яркости]. Перекрашиваются только
 * пиксели около исходного оттенка — золотые заклёпки и тёмная кайма
 * остаются как есть. Пиксели — вручную, без ctx.filter: его нет в старом
 * Safari (Telegram на iPhone).
 */
const DERIVED = {
  ui_btn_purple: ['ui_btn_blue', 190, 88, 0.92],
  ui_btn_yellow: ['ui_btn_orange', 30, 16, 1.1],
};

/** Собрать перекрашенную дощечку один раз (DERIVED). @returns {boolean} есть ли она */
function ensureDerived(scene, key) {
  if (scene.textures.exists(key)) return true;
  const d = DERIVED[key];
  if (!d || !scene.textures.exists(d[0])) return false;
  const [from, hue, shift, light] = d;
  const img = scene.textures.get(from).getSourceImage();
  const tex = scene.textures.createCanvas(key, img.width, img.height);
  const ctx = tex.getContext();
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, img.width, img.height);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    if (!px[i + 3]) continue;
    const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), c = max - min;
    if (c < 0.08) continue;
    let h = max === r ? ((g - b) / c) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4;
    h = (h * 60 + 360) % 360;
    const off = Math.abs(((h - hue + 540) % 360) - 180);
    if (off > 40) continue;
    // HSV → HSV со сдвигом оттенка и яркостью
    const v = Math.min(1, max * light), s = c / max;
    const nh = ((h + shift) % 360) / 60;
    const k = (n) => (n + nh) % 6;
    const f = (n) => v - v * s * Math.max(0, Math.min(k(n), 4 - k(n), 1));
    px[i] = Math.round(f(5) * 255);
    px[i + 1] = Math.round(f(3) * 255);
    px[i + 2] = Math.round(f(1) * 255);
  }
  ctx.putImageData(data, 0, 0);
  tex.refresh();
  return true;
}

/** Есть ли рисованная деталь для вида (картинка могла не загрузиться). */
export function hasArt(scene, variant) {
  const a = ART[VARIANT_ART[variant] ?? variant];
  return Boolean(a && (scene.textures.exists(a[0]) || ensureDerived(scene, a[0])));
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
 *
 * Текстура на 12 px больше кнопки (поле 6 px под тень), центр картинки —
 * центр кнопки. Ключ уже есть — вернётся как есть, без проверки размера.
 */
export function ensureButton(scene, key, w, h, variant = 'normal') {
  if (scene.textures.exists(key)) return key;
  if (hasArt(scene, variant)) return ensureArt(scene, key, w, h, variant);

  const pad = 6;
  const tex = scene.textures.createCanvas(key, w + pad * 2, h + pad * 2);
  const ctx = tex.getContext();
  const x = pad, y = pad;

  const tops = { normal: UI.panelTop, primary: UI.primaryTop, active: UI.activeTop, purple: '#b07cf5', yellow: '#ffd84a' };
  const bottoms = { normal: UI.panelBottom, primary: UI.primaryBottom, active: UI.activeBottom, purple: '#5b2fae', yellow: '#c98a0c' };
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

/** Круглая кнопка — под «Огонь». Текстура r·2 + 16 (поле 8 px под тень). */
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

// Иконки — в icons.js; путь импорта для всех остальных — этот файл
export { ensureIcon } from './icons.js';
