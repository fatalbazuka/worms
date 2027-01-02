/**
 * Вход с сайта: «Войти через Telegram», вход по почте и регистрация.
 *
 * Один и тот же блок стоит на экране входа (index.html, #gate — main.js) и в
 * кабинете гостя (AccountDialog). После входа страница перезагружается:
 * игра поднимется уже с аккаунтом, а прогресс гостя сведётся с серверной
 * копией сам (platform/cloud.js) — сыгранное без входа не пропадает.
 *
 * Экспорт: mountSiteAuth(root, {guest, done}), siteAuthStyles() — стили
 * блока, один раз на страницу; collectLoginAsk() — забрать вход при запуске.
 * Убрали блок со страницы — он сам перестаёт спрашивать сервер.
 *
 * Подводные камни:
 * - «Войти через Telegram» — подтверждение в боте (server/loginask.mjs), а не
 *   виджет telegram.org: тому нужны привязка домена в @BotFather и telegram.org
 *   в браузере, которого без VPN у многих нет.
 * - Тесты (tgapp) ищут '#gate .sa-form:not([hidden]) input[name=login|password]'
 *   и '#gate .sa-error': имена полей и классы не менять.
 * - Тексты по-русски: на английском их переводит наблюдатель DOM из
 *   installI18n (main.js ставит его раньше, чем блок входа).
 * - CSS дощечек повторяет «девятку» ART из theme.js вручную (border-image).
 */
import { appLogin, passwordLogin, registerEmail, loginAsk, loginAskPoll } from '../net/server.js';
import { standalone } from '../platform/appLink.js';
import { el } from './Overlay.js';

const ASK_KEY = 'worms.loginask.v1';
const ASK_LIFE = 9 * 60_000;   // сервер держит заявку 10 минут (server/loginask.mjs)
const POLL_EVERY = 2000;
const WAIT_TEXT = 'В Telegram нажми «Запустить», потом своё число. Игра войдёт сама.';

/**
 * «Войти через Telegram»: кнопка открывает бота, там подтверждают вход, а
 * страница спрашивает сервер, подтвердили ли. Заявка лежит в localStorage:
 * пока игрок в Telegram, iPhone может выгрузить игру, и вход должен
 * сработать после возвращения. Ссылка готова заранее: адрес tg:// iPhone
 * открывает только прямо по нажатию.
 */
function telegramBlock(done) {
  const box = el('div', { class: 'sa-tg', hidden: '' });
  // Своя строка ошибки и вне блока: сервер занят — блок прячется, а причина видна
  const oops = el('div', { class: 'sa-tg-error', role: 'alert' });
  const whole = el('div', {}, box, oops);
  const link = el('a', { class: 'sa-main' }, 'Войти через Telegram');
  const num = el('b', {});
  const wait = el('div', { class: 'sa-note' });
  const web = el('a', { class: 'sa-alt', target: '_blank', rel: 'noopener' }, 'Telegram не открылся?');
  box.append(link, el('div', { class: 'sa-note' }, el('span', {}, 'Бот покажет три числа. Твоё:'), ' ', num), wait, web);
  let ask = null;
  let timer = 0;
  let polling = false;
  let retryAt = Infinity;
  let fails = 0;
  let sentAt = 0;
  let polledAt = 0;

  const store = () => { try { localStorage.setItem(ASK_KEY, JSON.stringify(ask)); } catch { /* инкогнито */ } };
  const forget = () => { ask = null; try { localStorage.removeItem(ASK_KEY); } catch { /* — */ } };
  async function prepare() {
    try { ask = JSON.parse(localStorage.getItem(ASK_KEY) ?? 'null'); } catch { ask = null; }
    if (!ask?.id || Date.now() - ask.at > ASK_LIFE) {
      ask = null;
      // Нет связи, сервер перезапускается — спросим ещё раз, всё реже; пока есть остальные способы
      try { ask = { ...await loginAsk(), at: Date.now() }; } catch (e) {
        box.hidden = true;
        retryAt = e.status === 0 || e.status >= 429 ? Date.now() + Math.min(60_000, 8000 * 2 ** fails++) : Infinity;
        return;
      }
      fails = 0;
      store();
    }
    link.href = `tg://resolve?domain=${ask.bot}&start=login_${ask.key}`;
    web.href = `https://t.me/${ask.bot}?start=login_${ask.key}`;
    num.textContent = ask.n;
    box.hidden = false;
  }
  async function poll() {
    if (polling || !ask?.sent || document.hidden) return;
    if (!box.isConnected) { stop(); return; }
    polling = true;
    polledAt = Date.now();
    try {
      if (await loginAskPoll(ask.id)) { stop(); forget(); done(); return; }
    } catch (e) {
      // Отказались или вышел срок — новая заявка; нет связи — спросим ещё раз
      if ([403, 404, 410].includes(e.status)) { forget(); wait.textContent = ''; oops.textContent = e.message; await prepare(); }
    } finally { polling = false; }
  }
  function stop() {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', poll);
    globalThis.removeEventListener('pageshow', poll);
  }
  const sent = () => {
    if (!ask) return;
    ask.sent = true;
    sentAt = Date.now();
    store();
    oops.textContent = '';
    wait.textContent = WAIT_TEXT;
  };
  link.addEventListener('click', sent);
  web.addEventListener('click', sent);
  timer = setInterval(() => {
    if (!box.isConnected) { stop(); return; }
    const stale = ask && !ask.sent && Date.now() - ask.at > ASK_LIFE;   // долго стояли на экране входа
    const again = !ask && Date.now() > retryAt;
    if (stale || again) { retryAt = Infinity; prepare(); }
    // Долго не отвечают — спрашиваем реже; вернулись из Telegram — сразу (события ниже)
    if (Date.now() - sentAt < 60_000 || Date.now() - polledAt > 5000) poll();
  }, POLL_EVERY);
  document.addEventListener('visibilitychange', poll);
  globalThis.addEventListener('pageshow', poll);
  prepare().then(() => { if (ask?.sent) { wait.textContent = WAIT_TEXT; poll(); } });
  return whole;
}

/**
 * Вход подтвердили, пока игра была выгружена, — забрать его при запуске (main.js,
 * до экрана входа). Иначе гость, вошедший из кабинета, открыл бы игру гостем.
 */
export async function collectLoginAsk() {
  let ask = null;
  try { ask = JSON.parse(localStorage.getItem(ASK_KEY) ?? 'null'); } catch { /* — */ }
  if (!ask?.sent || Date.now() - ask.at > ASK_LIFE) return;
  // Не вышло — блок входа спросит снова и сам скажет, в чём дело
  try { if (await loginAskPoll(ask.id, 5000)) localStorage.removeItem(ASK_KEY); } catch { /* — */ }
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
  const tg = telegramBlock(done);
  // С иконки — ещё и код со страницы установки (platform/appLink.js)
  const byCode = standalone() ? codeForm(done, fail, busy, err) : null;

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
    root.append(err);   // могла остаться под формой кода
    busy(login, true);
    try { await passwordLogin(login.login.value.trim(), login.password.value); done(); } catch (ex) { fail(ex); busy(login, false); }
  });
  reg.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    root.append(err);   // могла остаться под формой кода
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
  root.prepend(tg, ...(byCode ? [byCode] : []));
  root.append(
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
  .site-auth .sa-tg { display: flex; flex-direction: column; gap: 6px; }
  .site-auth .sa-tg[hidden] { display: none; }
  .site-auth a.sa-main { display: flex; align-items: center; justify-content: center; text-decoration: none; }
  .site-auth .sa-tg b { color: #2b1a10; font-size: 22px; letter-spacing: 1px; }
  .site-auth .sa-tg .sa-note:empty { display: none; }
  .site-auth .sa-alt { color: #7a5a36; font-size: 14px; text-align: center; }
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
  .site-auth .sa-tg-error { color: #b3261e; text-align: center; }
  .site-auth .sa-note { color: #7a5a36; font-size: 14px; text-align: center; line-height: 1.4; }
  `;
  document.head.append(css);
}
