/**
 * Рисованные иконки интерфейса: одна толщина линии и один цвет (UI.text).
 * Юникодные значки системного шрифта давали разный вес и размер.
 *
 * Экспорт: ensureIcon(scene, name, size) → ключ текстуры `icon-<name>-<size>`
 * или null, если такой иконки нет. Публичный путь — через theme.js
 * (`import { ensureIcon } from './theme.js'`): так импортируют Hud и MenuScene.
 *
 * Подводные камни:
 * - Имена иконок — строковые литералы у вызывающих (Hud: _plate/_tap/_hold,
 *   MenuScene: _iconButton, запасные значки вкладок, 'shop'). Переименуешь
 *   ключ ICONS — кнопка молча останется без значка (ensureIcon → null, а
 *   MenuScene._iconButton передаст null прямо в add.image).
 * - Модуль и theme.js импортируют друг друга (UI отсюда, ensureIcon оттуда).
 *   Это безопасно, пока UI читается только внутри функций рисования, а не
 *   при загрузке модуля: на верхнем уровне UI.* не трогать.
 */
import { UI, roundRect } from './theme.js';

const ICONS = {
  // --- HUD: ходьба, прицел, прыжок ---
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

  // --- HUD: камера ---
  // Мишень с рисками: камера к бойцу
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
  overview: (ctx, s) => corners(ctx, s, false),
  fullscreen: (ctx, s) => corners(ctx, s, true),

  // --- HUD: служебные кнопки, эмоции, арсенал ---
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
  // Жук: «Сообщить о баге» (src/platform/report.js)
  bug: (ctx, s) => {
    stroke(ctx, s);
    ctx.lineCap = 'round';
    const c = s / 2;
    ctx.beginPath();
    ctx.ellipse(c, c + s * 0.06, s * 0.15, s * 0.2, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(c, c - s * 0.2, s * 0.08, Math.PI, 0);
    ctx.moveTo(c, c - s * 0.14);
    ctx.lineTo(c, c + s * 0.26);
    for (const y of [-0.04, 0.08, 0.2]) {
      ctx.moveTo(c - s * 0.15, c + s * y);
      ctx.lineTo(c - s * 0.3, c + s * (y - 0.05));
      ctx.moveTo(c + s * 0.15, c + s * y);
      ctx.lineTo(c + s * 0.3, c + s * (y - 0.05));
    }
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
  // Сетка 2×2: весь арсенал (последний кружок ленты оружия). Залита чисто
  // белым, а не UI.text, — как и «⋯»
  arsenal: (ctx, s) => {
    const c = s * 0.18, w = s * 0.26, g = s * 0.1;
    ctx.fillStyle = '#ffffff';
    // Свой roundRect, не ctx.roundRect: нативного нет в Safari < 16 (iOS 15),
    // и HUD арены с крюком там не собирался вовсе
    for (const [x, y] of [[c, c], [c + w + g, c], [c, c + w + g], [c + w + g, c + w + g]]) {
      roundRect(ctx, x, y, w, w, s * 0.05); ctx.fill();
    }
  },
  // Три точки: редкие кнопки спрятаны под одной
  more: (ctx, s) => {
    ctx.fillStyle = '#ffffff';
    for (const k of [0.28, 0.5, 0.72]) {
      ctx.beginPath(); ctx.arc(s * k, s / 2, s * 0.075, 0, Math.PI * 2); ctx.fill();
    }
  },

  // --- Меню: запасные значки вкладок (если нет рисованных ui_tab_*) и магазин ---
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
};

/** Динамик с волнами — звук включён; с крестом — выключен. */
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

/** Общее перо: цвет текста, толщина от размера, скруглённые концы. */
function stroke(ctx, s) {
  ctx.strokeStyle = UI.text;
  ctx.lineWidth = Math.max(2, s * 0.09);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

/** Залитый треугольник остриём по углу rot (0 — вправо). */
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

/** Четыре уголка рамки (обзор); cross — ещё и диагональный крест (полный экран). */
function corners(ctx, s, cross) {
  stroke(ctx, s);
  const a = s * 0.24, b = s * 0.76, k = s * 0.16;
  const seg = (x, y, dx, dy) => {
    ctx.beginPath();
    ctx.moveTo(x + dx * k, y); ctx.lineTo(x, y); ctx.lineTo(x, y + dy * k);
    ctx.stroke();
  };
  seg(a, a, 1, 1); seg(b, a, -1, 1); seg(a, b, 1, -1); seg(b, b, -1, -1);
  if (cross) {
    ctx.beginPath();
    ctx.moveTo(a + k, a + k); ctx.lineTo(b - k, b - k);
    ctx.moveTo(b - k, a + k); ctx.lineTo(a + k, b - k);
    ctx.stroke();
  }
}

/**
 * Текстура иконки name со стороной size. Размер — в ключе, текстура
 * рисуется один раз на игру. Неизвестное имя → null.
 */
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
