/**
 * Вход с сайта: «Войти через Telegram», вход по почте и регистрация.
 *
 * Один и тот же блок стоит на экране входа (index.html, #gate) и в
 * кабинете гостя (AccountDialog). После входа страница перезагружается:
 * игра поднимется уже с аккаунтом, а прогресс гостя сведётся с серверной
 * копией сам (platform/cloud.js) — сыгранное без входа не пропадает.
 *
 * Кнопка Telegram — официальный виджет telegram.org. Он работает только
 * на домене, который привязан к боту в @BotFather (/setdomain).
 */
import { passwordLogin, registerEmail, telegramWidgetLogin, apiBase } from '../net/server.js';
import { botLink } from '../platform/telegram.js';
import { tr } from '../i18n/index.js';

const T = (s) => tr(s);

/** Имя бота для виджета: из ссылки на бота или с сервера (/api/config). */
async function botName() {
  const m = /t\.me\/([A-Za-z0-9_]+)/.exec(botLink() ?? '');
  if (m) return m[1];
  try {
    const res = await fetch(new URL(`${apiBase()}/config`, document.baseURI));
    return (await res.json())?.bot ?? null;
  } catch { return null; }
}

function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const c of kids) if (c != null) e.append(c);
  return e;
}

/**
 * Собрать блок входа в контейнер.
 * @param {HTMLElement} root
 * @param {{guest?: () => void, done?: () => void}} opts guest — «играть без
 *   входа» (на экране входа), done — после входа (по умолчанию перезагрузка)
 */
export function mountSiteAuth(root, { guest = null, done = () => location.reload() } = {}) {
  root.classList.add('site-auth');
  const err = h('div', { class: 'sa-error', role: 'alert' });
  const fail = (e) => { err.textContent = e?.message || T('не вышло'); };
  const busy = (form, on) => form.querySelectorAll('button, input').forEach((x) => { x.disabled = on; });

  // --- Telegram ---
  const tg = h('div', { class: 'sa-tg' });
  botName().then((name) => {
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
  const login = h('form', { class: 'sa-form', autocomplete: 'on' },
    h('input', { name: 'login', placeholder: T('почта или логин'), autocomplete: 'username', autocapitalize: 'off', spellcheck: 'false', required: '' }),
    h('input', { name: 'password', type: 'password', placeholder: T('пароль'), autocomplete: 'current-password', required: '' }),
    h('button', { type: 'submit', class: 'sa-main' }, T('Войти')));
  const reg = h('form', { class: 'sa-form', autocomplete: 'on', hidden: '' },
    h('input', { name: 'name', placeholder: T('имя в игре'), autocomplete: 'nickname', maxlength: '24', required: '' }),
    h('input', { name: 'email', type: 'email', placeholder: T('почта'), autocomplete: 'email', autocapitalize: 'off', spellcheck: 'false', required: '' }),
    h('input', { name: 'password', type: 'password', placeholder: T('пароль, от 6 знаков'), autocomplete: 'new-password', minlength: '6', required: '' }),
    h('button', { type: 'submit', class: 'sa-main' }, T('Зарегистрироваться')));

  const tabLogin = h('button', { type: 'button', class: 'sa-tab on' }, T('Вход'));
  const tabReg = h('button', { type: 'button', class: 'sa-tab' }, T('Регистрация'));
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

  root.append(
    tg,
    h('div', { class: 'sa-or' }, T('или по почте')),
    h('div', { class: 'sa-tabs' }, tabLogin, tabReg),
    login, reg, err,
  );
  if (guest) {
    root.append(h('button', { type: 'button', class: 'sa-guest', onclick: guest }, T('Играть без входа')),
      h('div', { class: 'sa-note' }, T('Без входа — бои с ботом и кампания. Дуэли, рейтинг и покупки — после входа; сыгранное перенесётся.')));
  }
  return root;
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
  .site-auth .sa-note { color: #7a5a36; font-size: 13px; text-align: center; line-height: 1.4; }
  `;
  document.head.append(css);
}
