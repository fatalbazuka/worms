/**
 * HTML-окна поверх игры: общая основа для кабинета, турниров, полей ввода.
 *
 * Обычный HTML, а не Phaser: настоящие поля — это экранная клавиатура на
 * телефоне, вставка из буфера, менеджер паролей и автозаполнение. Окно
 * одно на всю игру: открытие нового закрывает предыдущее (и зовёт его closed).
 *
 * Пока окно открыто, ввод игры спит (window.__WORMS__.input), события окна
 * наружу не уходят, Esc и клик мимо окна его закрывают. Обе сцены зовут
 * closeOverlay() при выходе.
 *
 * Экспорт: openOverlay, closeOverlay, closeButton, askText (замена
 * window.prompt), el (сборщик DOM — им пользуются и SiteAuth, MenuScene),
 * isOverlayOpen, ART_CSS. Зовут: AccountDialog, Tournaments, MenuScene,
 * GameScene.
 *
 * CSS: классы acc-* (родом из окна аккаунта) — у всех окон, ov-* — списки,
 * сетка турнира, карточки. Тесты выбирают .acc-box, .acc-btn, .acc-btn.primary,
 * .acc-name, .acc-stat span, .acc-err, .ov-row, .ov-empty — не переименовывать.
 * Два слоя стилей: тёмная основа (CSS) и рисованный вид поверх (ART_CSS),
 * который перекрывает почти все её цвета. Запасного вида на случай, если
 * картинки assets/ui не загрузились, нет. Цвета и вставки border-image —
 * ручные копии палитры и ART из theme.js (и уже разошлись с ними в оттенках).
 */

const CSS = `
.acc-shade { position: fixed; inset: 0; z-index: 40; display: flex; align-items: center;
  justify-content: center; background: rgba(5, 8, 16, 0.72); padding: 16px;
  -webkit-user-select: text; user-select: text; touch-action: auto; }
.acc-box { position: relative; width: min(420px, 100%); max-height: calc(100dvh - 32px); overflow: auto;
  background: linear-gradient(#3a4150, #262b36); border: 2px solid #12151c; border-radius: 16px;
  box-shadow: 0 12px 40px rgba(0,0,0,0.55); padding: 22px 22px 18px; color: #f4ece0;
  font-family: 'Worms UI', system-ui, sans-serif; font-weight: 700; }
.acc-box h2 { margin: 0 0 6px; font-size: 22px; font-weight: 800; color: #ffc247; letter-spacing: 0.5px; }
.acc-note { margin: 0 0 16px; font-size: 14px; color: #a9b3c4; line-height: 1.45; }
.acc-box label { display: block; font-size: 14px; color: #a9b3c4; margin: 10px 0 4px; }
.acc-box input { width: 100%; box-sizing: border-box; padding: 11px 12px; font: inherit; font-size: 16px;
  color: #f4ece0; background: #161a22; border: 2px solid #12151c; border-radius: 10px; outline: none; }
.acc-box input:focus { border-color: #ffc247; }
.acc-box input[aria-invalid="true"] { border-color: #ff6b6b; }
.acc-err { min-height: 18px; margin: 10px 0 2px; font-size: 14px; color: #ff9a9a; }
.acc-row { display: flex; gap: 10px; margin-top: 10px; flex-wrap: wrap; }
.acc-form { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
.acc-form[hidden] { display: none; }
.acc-form input { padding: 11px 12px; border-radius: 10px; border: 2px solid #2a3550; background: #141b30; color: #fff; font: inherit; font-size: 15px; }
.acc-auth { margin: 8px 0 14px; }
.acc-btn { flex: 1 1 140px; padding: 12px 14px; font: inherit; font-size: 15px; font-weight: 800;
  color: #f4ece0; background: linear-gradient(#4a5263, #343a47); border: 2px solid #12151c;
  border-radius: 10px; cursor: pointer; }
.acc-btn.primary { background: linear-gradient(#e0574f, #a8302b); }
.acc-btn:disabled { opacity: 0.55; cursor: default; }
.acc-btn:not(:disabled):hover { filter: brightness(1.12); }
.acc-close { position: absolute; top: 10px; right: 12px; width: 48px; height: 48px; font-size: 28px;
  line-height: 1; color: #a9b3c4; background: none; border: 0; cursor: pointer; }
.acc-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 14px 0 6px; }
.acc-stat { background: #161a22; border-radius: 10px; padding: 9px 12px; }
.acc-stat b { display: block; font-size: 20px; font-weight: 800; }
.acc-stat span { font-size: 14px; color: #a9b3c4; }
.acc-name { font-size: 24px; font-weight: 800; margin: 2px 0 2px; word-break: break-word; }
.acc-box.wide { width: min(560px, 100%); }
.ov-head { display: flex; align-items: center; gap: 12px; margin-bottom: 4px; }
.ov-ava { width: 52px; height: 52px; border-radius: 50%; object-fit: cover; flex: 0 0 auto;
  background: #161a22; display: flex; align-items: center; justify-content: center; font-size: 22px; font-weight: 800; color: #ffc247; }
.ov-ava.sm { width: 28px; height: 28px; font-size: 14px; }
.ov-sec { margin: 16px 0 6px; font-size: 14px; color: #ffc247; text-transform: uppercase; letter-spacing: 0.6px; }
.ov-list { display: flex; flex-direction: column; gap: 6px; }
.ov-row { display: flex; align-items: center; gap: 10px; background: #161a22; border-radius: 10px; padding: 9px 12px;
  font-size: 14px; }
.ov-row.click { cursor: pointer; min-height: 48px; box-sizing: border-box; }
.ov-row.click:hover { filter: brightness(1.2); }
.ov-row .grow { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ov-row .sub { display: block; font-size: 14px; color: #a9b3c4; font-weight: 700; }
.ov-pill { flex: 0 0 auto; padding: 3px 9px; border-radius: 999px; font-size: 14px; background: #2b3242; color: #dfe6f3; }
.ov-pill.ok { background: #1f5a33; color: #c8f5d6; }
.ov-pill.bad { background: #5a1f24; color: #ffd0d4; }
.ov-pill.gold { background: #6b4b10; color: #ffe2a6; }
.ov-card { background: #1d2230; border: 2px solid #ffc247; border-radius: 12px; padding: 12px 14px; margin: 12px 0; }
.ov-card b { font-size: 17px; }
.ov-bracket { display: flex; gap: 10px; overflow-x: auto; padding-bottom: 6px; }
.ov-round { flex: 0 0 150px; display: flex; flex-direction: column; gap: 6px; }
.ov-round-matches { flex: 1 1 auto; display: flex; flex-direction: column; justify-content: space-around; gap: 8px; }
.ov-round h4 { margin: 0; font-size: 14px; color: #a9b3c4; text-align: center; }
.ov-match { background: #161a22; border-radius: 8px; padding: 6px 8px; font-size: 14px; }
.ov-match div { display: flex; justify-content: space-between; gap: 6px; padding: 2px 0;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: #a9b3c4; }
.ov-match div.win { color: #f4ece0; font-weight: 800; }
.ov-match.mine { outline: 2px solid #ffc247; }
.ov-empty { color: #a9b3c4; font-size: 14px; padding: 10px 0; }
.ov-back { background: none; border: 0; color: #a9b3c4; font: inherit; font-size: 16px; cursor: pointer; padding: 10px 18px 14px 0; }
.acc-badge { display: inline-block; margin-left: 6px; padding: 2px 8px; border-radius: 8px; font-size: 14px;
  vertical-align: middle; background: #2b5d8a; color: #dff0ff; }
`;

/**
 * Рисованный вид окон — те же детали, что в игре (assets/ui): пергамент в
 * деревянной рамке, кнопки-дощечки. CSS border-image режет картинку
 * «девяткой», как ensureArt в игре. Текст на пергаменте — тёмный.
 */
export const ART_CSS = `
.acc-box { background: none; border: 26px solid transparent; border-radius: 0; padding: 4px 6px 2px;
  border-image: url(assets/ui/ui_panel.png) 48 50 48 50 fill / 26px stretch;
  box-shadow: none; filter: drop-shadow(0 12px 28px rgba(0,0,0,0.55)); color: #3b2410; }
.acc-box h2 { color: #8a3a0c; }
.acc-note, .acc-box label, .acc-stat span, .ov-row .sub, .ov-round h4, .ov-empty, .ov-back, .ov-match div { color: #7a5a36; }
.acc-close { color: #7a5a36; top: -14px; right: -12px; }
.acc-err { color: #b3261e; }
.acc-box input, .acc-form input { color: #2b1a10; background: #fffaf0; border: 2px solid #c9a575; }
.acc-box input:focus, .acc-form input:focus { border-color: #e08a1e; }
.acc-btn { border: 16px solid transparent; border-radius: 0; padding: 0 6px; min-height: 52px;
  border-image: url(assets/ui/ui_btn_wood.png) 40 46 44 46 fill / 14px 16px 16px 16px stretch;
  background: none; color: #fff;
  text-shadow: 0 2px 0 #3b2410, 1px 0 0 #3b2410, -1px 0 0 #3b2410, 0 -1px 0 #3b2410; }
.acc-btn.primary { border-image-source: url(assets/ui/ui_btn_orange.png); background: none; }
.acc-btn.blue { border-image-source: url(assets/ui/ui_btn_blue.png); }
.acc-btn.green { border-image-source: url(assets/ui/ui_btn_green.png); }
.acc-stat, .ov-row, .ov-match { background: rgba(122, 82, 40, 0.13); border: 1px solid rgba(90, 55, 25, 0.22); }
.acc-stat b, .ov-match div.win { color: #2b1a10; }
.ov-sec { color: #a04a10; }
.ov-ava { background: #e9d3a8; color: #8a3a0c; }
.ov-card { background: rgba(255, 210, 120, 0.25); border-color: #c07b20; }
.ov-pill { background: #e2c99c; color: #3b2410; }
.ov-pill.ok { background: #2f7a3a; color: #eaffef; }
.ov-pill.bad { background: #a8322f; color: #fff0f0; }
.ov-pill.gold { background: #c07b20; color: #fff6e0; }
.ov-match.mine { outline-color: #e08a1e; }
.acc-badge { background: #2b6fa8; }
`;

let open = null;
let onClose = null;

// Esc закрывает окно, где бы ни был фокус: после входа форма пересобирается,
// и фокус остаётся на body, а не внутри окна
function onEsc(e) {
  if (e.key === 'Escape' && open) { e.stopPropagation(); closeOverlay(); }
}

/**
 * Элемент DOM: el('button', { class: 'acc-btn', onclick: fn, hidden: true }, 'текст', узел…).
 * Атрибуты on* — слушатели; false и null/undefined — атрибута нет; true — пустой.
 * Дети null/undefined пропускаются.
 */
export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children) if (c != null) e.append(c);
  return e;
}

/**
 * Пока окно открыто, ввод игры спит. Клавиатура Phaser ловит пробел и
 * стрелки, а мышь и касания Phaser слушает на всём окне браузера: без
 * этого клик по кнопке формы доходил и до кнопки меню под ней.
 */
function gameInput(on) {
  const input = globalThis.__WORMS__?.input;
  if (!input) return;
  input.enabled = on;
  if (input.keyboard) input.keyboard.enabled = on;
}

const SWALLOW = ['pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'mousemove',
  'touchstart', 'touchmove', 'touchend', 'wheel', 'keydown', 'keyup'];

/** Открыто ли сейчас какое-нибудь окно. */
export function isOverlayOpen() { return Boolean(open); }

export function closeOverlay() {
  if (!open) return;
  open.remove();
  open = null;
  document.removeEventListener('keydown', onEsc, true);
  gameInput(true);
  const cb = onClose;
  onClose = null;
  cb?.();
}

/**
 * Открыть пустое окно. Возвращает коробку, которую наполняет вызывающий.
 * closed — вызовется, когда окно закроют любым способом.
 */
export function openOverlay({ closed = null } = {}) {
  closeOverlay();
  if (!document.getElementById('acc-css')) {
    document.head.append(el('style', { id: 'acc-css' }, CSS + ART_CSS));
  }
  const box = el('div', { class: 'acc-box', role: 'dialog', 'aria-modal': 'true' });
  const shade = el('div', { class: 'acc-shade' }, box);
  // Закрытие по клику, а не по нажатию: отпускание кнопки тогда тоже
  // достаётся окну и не нажимает кнопку меню под ним
  shade.addEventListener('click', (e) => { if (e.target === shade) closeOverlay(); });
  // События окна дальше него не идут — до слушателей игры на window
  for (const type of SWALLOW) shade.addEventListener(type, (e) => e.stopPropagation());
  document.body.append(shade);
  open = shade;
  onClose = closed;
  document.addEventListener('keydown', onEsc, true);
  gameInput(false);
  return { box, shade, isOpen: () => open === shade };
}

/** Крестик в углу окна (класс acc-close). */
export function closeButton() {
  return el('button', { class: 'acc-close', 'aria-label': 'Закрыть', onclick: closeOverlay }, '×');
}

/**
 * Спросить строку — замена window.prompt. Тот в Telegram на телефоне
 * работает через раз и выглядит чужеродно.
 *
 * @returns {Promise<string|null>} введённое (обрезанное) или null — передумали
 */
export function askText({
  title, note = '', label = '', value = '', placeholder = '', maxLength = 40, okText = 'Готово',
  upper = false, validate = null,
} = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const finish = (v) => { if (!answered) { answered = true; resolve(v); } };
    const { box } = openOverlay({ closed: () => finish(null) });
    const input = el('input', {
      id: 'ask-input', value, placeholder, maxlength: String(maxLength), autocomplete: 'off',
      autocapitalize: upper ? 'characters' : 'off', spellcheck: 'false',
    });
    if (upper) input.addEventListener('input', () => { input.value = input.value.toUpperCase(); });
    const err = el('div', { class: 'acc-err', role: 'alert' });
    const form = el('form', { novalidate: true },
      label ? el('label', { for: 'ask-input' }, label) : null, input, err,
      el('div', { class: 'acc-row' },
        el('button', { class: 'acc-btn primary', type: 'submit' }, okText),
        el('button', { class: 'acc-btn', type: 'button', onclick: closeOverlay }, 'Отмена')));
    let busy = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      const v = input.value.trim();
      // Проверка может спросить сервер — тогда ждём её, окно не закрываем
      busy = true;
      let problem = null;
      try { problem = await validate?.(v); } finally { busy = false; }
      if (problem) { err.textContent = problem; input.setAttribute('aria-invalid', 'true'); return; }
      finish(v);
      closeOverlay();
    });
    box.append(closeButton(), el('h2', {}, title), note ? el('p', { class: 'acc-note' }, note) : null, form);
    setTimeout(() => { input.focus(); input.select(); }, 30);
  });
}
