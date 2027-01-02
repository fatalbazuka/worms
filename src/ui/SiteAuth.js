/**
 * Вход с сайта: «Войти через Telegram», вход по почте и регистрация.
 *
 * Один и тот же блок стоит на экране входа (index.html, #gate — main.js) и в
 * кабинете гостя (AccountDialog). После входа страница перезагружается:
 * игра поднимется уже с аккаунтом, а прогресс гостя сведётся с серверной
 * копией сам (platform/cloud.js) — сыгранное без входа не пропадает.
 *
 * Экспорт: mountSiteAuth(root, {guest, done}), siteAuthStyles() — стили
 * блока, один раз на страницу.
 *
 * Подводные камни:
 * - Кнопка Telegram — официальный виджет telegram.org. Он работает только
 *   на домене, который привязан к боту в @BotFather (/setdomain). Ответ
 *   приходит в глобальный __wormsTgAuth: каждый mountSiteAuth его
 *   перезаписывает и ставит ещё один скрипт виджета — получает последний блок.
 * - Тесты (tgapp) ищут '#gate .sa-form:not([hidden]) input[name=login|password]'
 *   и '#gate .sa-error': имена полей и классы не менять.
 * - Тексты по-русски: на английском их переводит наблюдатель DOM из
 *   installI18n (main.js ставит его раньше, чем блок входа).
 * - CSS дощечек повторяет «девятку» ART из theme.js вручную (border-image).
 */
import { appLogin, passwordLogin, registerEmail, telegramWidgetLogin, apiBase } from '../net/server.js';
import { botLink } from '../platform/telegram.js';
import { standalone } from '../platform/appLink.js';
import { el } from './Overlay.js';

/** Имя бота для виджета: из ссылки на бота или с сервера (/api/config). */
async function botName() {
  const m = /t\.me\/([A-Za-z0-9_]+)/.exec(botLink() ?? '');
  if (m) return m[1];
  try {
    const res = await fetch(new URL(`${apiBase()}/config`, document.baseURI));
    return (await res.json())?.bot ?? null;
  } catch { return null; }
}

/**
 * Собрать блок входа в контейнер.
 * @param {HTMLElement} root
 * @param {{guest?: () => void, done?: () => void}} opts guest — «играть без
 *   входа» (на экране входа), done — после входа (по умолчанию перезагрузка)
 */
export function mountSiteAuth(root, { guest = null, done = () => location.reload() } = {}) {
  root.classList.add('site-auth');
  const err = el('div', { class: 'sa-error', role: 'alert' });
  const fail = (e) => { err.textContent = e?.message || 'не вышло'; };
  const busy = (form, on) => form.querySelectorAll('button, input').forEach((x) => { x.disabled = on; });

  // --- Telegram ---
  const tg = el('div', { class: 'sa-tg' });
  // С иконки: вход по коду из Telegram, а виджет не нужен (ему самому нужен Telegram)
  const icon = standalone();
  const byCode = icon ? codeForm(done, fail, busy, err) : null;
  if (icon) tg.remove();
  else botName().then((name) => {
    if (!name) { tg.remove(); return; }
    globalThis.__wormsTgAuth = async (user) => {
      err.textContent = '';
      try { await telegramWidgetLogin(user); done(); } catch (e) { fail(e); }
    };
    const s = document.createElement('script');
    s.async = true;
    s.src = 'https://telegram.org/js/telegram-widget.js?22';
    s.setAttribute('data-telegram-login', name);
    s.setAttribute('data-size', 'large');
    s.setAttribute('data-radius', '12');
    s.setAttribute('data-onauth', '__wormsTgAuth(user)');
    s.setAttribute('data-request-access', 'write');
    tg.append(s);
  });

  // --- вкладки: вход / регистрация ---
  const login = el('form', { class: 'sa-form', autocomplete: 'on' },
    el('input', { name: 'login', placeholder: 'почта или логин', autocomplete: 'username', autocapitalize: 'off', spellcheck: 'false', required: '' }),
    el('input', { name: 'password', type: 'password', placeholder: 'пароль', autocomplete: 'current-password', required: '' }),
    el('button', { type: 'submit', class: 'sa-main' }, 'Войти'));
  const reg = el('form', { class: 'sa-form', autocomplete: 'on', hidden: '' },
    el('input', { name: 'name', placeholder: 'имя в игре', autocomplete: 'nickname', maxlength: '24', required: '' }),
    el('input', { name: 'email', type: 'email', placeholder: 'почта', autocomplete: 'email', autocapitalize: 'off', spellcheck: 'false', required: '' }),
    el('input', { name: 'password', type: 'password', placeholder: 'пароль, от 6 знаков', autocomplete: 'new-password', minlength: '6', required: '' }),
    el('button', { type: 'submit', class: 'sa-main' }, 'Зарегистрироваться'));

  const tabLogin = el('button', { type: 'button', class: 'sa-tab on' }, 'Вход');
  const tabReg = el('button', { type: 'button', class: 'sa-tab' }, 'Регистрация');
  const show = (which) => {
    login.hidden = which !== 'login';
    reg.hidden = which !== 'reg';
    tabLogin.classList.toggle('on', which === 'login');
    tabReg.classList.toggle('on', which === 'reg');
    err.textContent = '';
  };
  tabLogin.addEventListener('click', () => show('login'));
  tabReg.addEventListener('click', () => show('reg'));

  login.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    busy(login, true);
    try { await passwordLogin(login.login.value.trim(), login.password.value); done(); } catch (ex) { fail(ex); busy(login, false); }
  });
  reg.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    busy(reg, true);
    try {
      await registerEmail(reg.email.value.trim(), reg.password.value, reg.name.value.trim());
      done();
    } catch (ex) { fail(ex); busy(reg, false); }
  });

  if (guest) {
    root.append(el('button', { type: 'button', class: 'sa-guest', onclick: guest }, 'Играть без входа'),
      el('div', { class: 'sa-note' }, 'Без входа — бои с ботом и кампания. Дуэли, рейтинг и покупки — после входа; сыгранное перенесётся.'));
  }
  if (byCode) root.prepend(byCode);
  root.append(
    ...(icon ? [] : [tg]),
    el('div', { class: 'sa-or' }, guest ? 'Войти, чтобы играть по сети' : 'или по почте'),
    el('div', { class: 'sa-tabs' }, tabLogin, tabReg),
    login, reg, err,
  );
  return root;
}

/** Вход с иконки по коду, который показала страница установки (platform/appLink.js). */
function codeForm(done, fail, busy, err) {
  const form = el('form', { class: 'sa-form sa-code', autocomplete: 'off' },
    el('div', { class: 'sa-note' }, 'Уже играешь в Telegram? Профиль → «Добавить на экран „Домой“» — там будет код.'),
    el('input', { name: 'code', placeholder: 'код из Telegram', autocomplete: 'one-time-code', autocapitalize: 'characters',
      spellcheck: 'false', maxlength: '12', required: '' }),
    el('button', { type: 'submit', class: 'sa-main' }, 'Войти по коду'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    busy(form, true);
    try { await appLogin(form.code.value.trim()); done(); } catch (ex) { form.append(err); fail(ex); busy(form, false); }
  });
  return form;
}

/** Стили блока — один раз на страницу (экран входа и кабинет). */
export function siteAuthStyles() {
  if (document.getElementById('site-auth-css')) return;
  const css = document.createElement('style');
  css.id = 'site-auth-css';
  css.textContent = `
  .site-auth { display: flex; flex-direction: column; align-items: stretch; gap: 10px; width: 100%; max-width: 340px; margin: 0 auto; box-sizing: border-box; }
  .site-auth * { box-sizing: border-box; }
  .site-auth input, .site-auth button { width: 100%; }
  .site-auth .sa-tg { display: flex; justify-content: center; min-height: 44px; }
  .site-auth .sa-or { color: #7a5a36; font-size: 14px; text-align: center; margin-top: 2px; }
  .site-auth .sa-tabs { display: flex; gap: 6px; }
  /* Дощечки из рисованного листа (assets/ui), режутся «девяткой» */
  .site-auth .sa-tab, .site-auth .sa-main, .site-auth .sa-guest {
    border: 16px solid transparent; border-radius: 0; background: none; padding: 0 6px; min-height: 54px;
    border-image: url(assets/ui/ui_btn_wood.png) 40 46 44 46 fill / 14px 16px 16px 16px stretch;
    color: #fff; font: 800 16px 'Worms UI', system-ui, sans-serif; cursor: pointer;
    text-shadow: 0 2px 0 #3b2410, 1px 0 0 #3b2410, -1px 0 0 #3b2410, 0 -1px 0 #3b2410; }
  .site-auth .sa-tabs .sa-tab { flex: 1; width: auto; min-height: 50px; }
  .site-auth .sa-tab:not(.on) { filter: saturate(0.7) brightness(0.92); }
  .site-auth .sa-tab.on, .site-auth .sa-main { border-image-source: url(assets/ui/ui_btn_orange.png); }
  .site-auth .sa-main { min-height: 62px; font-size: 19px; }
  .site-auth .sa-guest { border-image-source: url(assets/ui/ui_btn_blue.png); min-height: 58px; font-size: 17px; }
  .site-auth .sa-form { display: flex; flex-direction: column; gap: 10px; }
  .site-auth .sa-form[hidden] { display: none !important; }
  .site-auth input { padding: 12px 14px; border-radius: 10px; border: 2px solid #c9a575; background: #fffaf0;
    color: #2b1a10; font: 700 16px 'Worms UI', system-ui, sans-serif; }
  .site-auth input:focus { outline: none; border-color: #e08a1e; }
  .site-auth button:disabled { opacity: 0.6; }
  .site-auth .sa-error { color: #b3261e; min-height: 1.2em; text-align: center; }
  .site-auth .sa-note { color: #7a5a36; font-size: 14px; text-align: center; line-height: 1.4; }
  `;
  document.head.append(css);
}
