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
  .site-auth .sa-tabs button { width: auto; }
  .site-auth .sa-tg { display: flex; justify-content: center; min-height: 44px; }
  .site-auth .sa-or { color: #9aa6c8; font-size: 14px; text-align: center; margin-top: 4px; }
  .site-auth .sa-tabs { display: flex; gap: 6px; }
  .site-auth .sa-tab { flex: 1; padding: 10px; border: 2px solid #5a3519; border-radius: 10px; background: #3a2412;
    color: #e8cfa8; font: 800 15px 'Worms UI', system-ui, sans-serif; cursor: pointer; }
  .site-auth .sa-tab.on { background: linear-gradient(#e9a23a, #c07b20); color: #2a1606; border-color: #2b1a10; }
  .site-auth .sa-form { display: flex; flex-direction: column; gap: 10px; }
  .site-auth .sa-form[hidden] { display: none !important; }
  .site-auth input { padding: 12px 14px; border-radius: 10px; border: 2px solid #2a3550; background: #141b30;
    color: #fff; font: 700 16px 'Worms UI', system-ui, sans-serif; }
  .site-auth .sa-main { padding: 14px; border: 0; border-radius: 12px; background: linear-gradient(#ffd166, #e09a2a);
    color: #2a1c06; font: 800 17px 'Worms UI', system-ui, sans-serif; cursor: pointer; }
  .site-auth button:disabled { opacity: 0.6; }
  .site-auth .sa-error { color: #ff9a9a; min-height: 1.2em; text-align: center; }
  .site-auth .sa-guest { padding: 12px; border: 2px solid #6a7aa8; border-radius: 12px; background: transparent;
    color: #dfe6ff; font: 800 16px 'Worms UI', system-ui, sans-serif; cursor: pointer; }
  .site-auth .sa-note { color: #8f9bbd; font-size: 13px; text-align: center; line-height: 1.4; }
  `;
  document.head.append(css);
}
