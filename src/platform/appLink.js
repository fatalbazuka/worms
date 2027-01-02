/**
 * Игра отдельной иконкой, без Telegram (и без VPN там, где Telegram закрыт).
 *
 * Кнопка в настройках профиля (ui/AccountDialog.js) берёт код (POST
 * /api/me/app-link) и открывает браузер телефона: <сайт>/?app=КОД. По коду браузер входит
 * в тот же аккаунт (POST /api/app-login), дальше игра живёт на своём токене.
 *
 * Экспорт: enterByAppLink() — из main.js до экрана входа; canAddToPhone(),
 * openInBrowser() — для кнопки.
 *
 * Подводные камни:
 * - iPhone: у иконки с экрана «Домой» СВОЁ хранилище, вход из Safari туда не
 *   попадает. Копируются только куки (iOS 17.2+), в момент «На экран „Домой“»:
 *   код кладёт в куку index.html, иконка входит по ней. Запас: код показан на
 *   странице, его можно ввести на экране входа иконки, а ещё там есть «Войти
 *   через Telegram» (ui/SiteAuth.js).
 * - Код в start_url манифеста НЕ класть: с таким манифестом иконка на iPhone
 *   открывала чёрный, потом белый экран и до сервера не доходила (январь 2027).
 *   Иконка открывает простой «./», как и до этого.
 * - Android: хранилище у иконки и Chrome общее — входим сразу в браузере.
 * - Код живёт сутки (server/auth.mjs), кука — столько же.
 */
import { appLogin, appLinkCode, loggedIn } from '../net/server.js';
import { inTelegram, tgApi } from './telegram.js';
import { el } from '../ui/Overlay.js';

const code = () => new URLSearchParams(location.search).get('app');
/** Код, который иконка iPhone получила в куке от страницы установки. */
const cookieCode = () => /(?:^|;\s*)smiles_app=([A-Za-z0-9-]+)/.exec(document.cookie)?.[1] ?? null;
const isIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isAndroid = () => /Android/.test(navigator.userAgent);
/** Игра запущена с иконки, а не во вкладке. */
export const standalone = () => navigator.standalone === true
  || ['standalone', 'fullscreen'].some((m) => globalThis.matchMedia?.(`(display-mode: ${m})`).matches);

/** Показывать ли кнопку «На экран „Домой“»: игра в Telegram на телефоне. */
export const canAddToPhone = () => inTelegram() && (isIphone() || isAndroid());

/** Открыть игру в браузере телефона со входом в этот же аккаунт. Бросает ApiError. */
export async function openInBrowser() {
  const c = await appLinkCode();
  const url = new URL('./', location.href);
  url.hash = '';
  url.search = `?app=${c}`;
  const tg = tgApi();
  if (tg?.openLink) tg.openLink(url.href, { try_browser: isIphone() ? 'safari' : 'chrome' });
  else globalThis.open(url.href, '_blank');
}

// Android: родное предложение «Установить» приходит само и раньше, чем спросим
let installPrompt = null;
let onPrompt = null;
globalThis.addEventListener?.('beforeinstallprompt', (e) => {
  if (!code()) return;
  e.preventDefault();
  installPrompt = e;
  onPrompt?.();
});

function dropCode() {
  document.cookie = `smiles_app=; path=${location.pathname.replace(/[^/]*$/, '')}; max-age=0`;
  const url = new URL(location.href);
  url.searchParams.delete('app');
  history.replaceState(null, '', url.href);
}

/** Войти по коду из адреса и, если игра во вкладке телефона, показать, как поставить иконку. */
export async function enterByAppLink() {
  if (inTelegram()) return;
  const c = code() ?? (standalone() && !loggedIn() ? cookieCode() : null);
  if (!c) return;
  const phonePage = !standalone() && (isIphone() || isAndroid());
  const enter = async () => {
    // Обрыв связи на первом запуске — не повод показывать экран входа; но и
    // держать на заставке дольше 15 секунд нельзя
    for (let i = 0; !loggedIn(); i++) {
      try { await appLogin(c, 7000); } catch (e) { if (e.status !== 0 || i) throw e; }
    }
  };
  // Открыто в Safari: код бережём для иконки
  if (phonePage && isIphone()) { globalThis.__BOOT?.cancel(); await installPage(enter); return; }
  let error = '';
  try { await enter(); } catch (e) {
    // С иконки: код устарел — сразу экран входа, там есть все способы; нет
    // связи — код пригодится в следующий запуск
    if (standalone()) { if ([401, 403].includes(e.status)) dropCode(); return; }
    error = e.message;
  }
  dropCode();
  if (error || phonePage) { globalThis.__BOOT?.cancel(); await installPage(null, error); }
}

/** Знаки тех кнопок Safari, которые надо найти: «Поделиться» и «На экран „Домой“». */
const SHARE = 'M12 15V3M8 6.5 12 2.5l4 4M8 10H5.5v11.5h13V10H16';
const PLUS = 'M5.5 3.5h13a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2zM12 8v8M8 12h8';
function icon(path) {
  const box = document.createElement('i');
  box.innerHTML = `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  return box;
}
/** Chrome, Яндекс и прочие на iPhone: кука с кодом в иконку переедет только из Safari. */
const notSafari = () => /CriOS|FxiOS|EdgiOS|YaBrowser|OPiOS|OPT\/|GSA\//.test(navigator.userAgent);

/**
 * Страница «Поставь иконку»: на iPhone сам сайт иконку поставить не может, поэтому
 * два шага с теми же знаками, что у кнопок Safari. Код — запас, спрятан. Ждёт «Играть здесь».
 * @param {(() => Promise<void>)|null} enter вход, если ещё не вошли (iPhone)
 */
function installPage(enter, error = '') {
  return new Promise((resolve) => {
    const err = el('div', { class: 'app-err', role: 'alert' }, error);
    const step = (sign, text, note) => el('div', { class: 'app-step' }, el('b', {}, sign),
      el('span', {}, text, note ? el('small', {}, note) : ''));
    const steps = el('div', {});
    const draw = () => {
      steps.replaceChildren(...(error ? [] : isIphone() ? [
        notSafari() ? el('p', { class: 'app-lead' }, 'Открой эту страницу в Safari') : null,
        step(icon(SHARE), 'Поделиться', 'внизу экрана или под «…»'),
        step(icon(PLUS), 'На экран „Домой“', 'и «Добавить» — готово'),
        el('details', {}, el('summary', {}, 'Иконка просит войти?'),
          el('p', {}, 'Введи там этот код. Он действует сутки.'),
          el('div', { class: 'app-code' }, code())),
      ].filter(Boolean) : installPrompt ? [
        el('button', { type: 'button', class: 'app-btn', onclick: () => { installPrompt?.prompt(); installPrompt = null; draw(); } }, 'Установить'),
      ] : [
        step('1', 'Открой меню браузера — три точки'),
        step('2', 'Выбери «Добавить на главный экран» или «Установить»'),
        el('p', {}, 'Ты уже в своём аккаунте. Нет такого пункта? Открой ссылку в Chrome.'),
      ]));
    };
    draw();
    onPrompt = draw;
    const page = el('div', { id: 'app-page' },
      el('style', {}, CSS),
      el('img', { src: 'assets/promo/icon-192.png', alt: '' }),
      el('h1', {}, 'SMILES'),
      el('p', { class: 'app-lead' }, error ? 'Войти не получилось' : 'Игра иконкой, без Telegram'),
      steps, err,
      // На Android код из адреса уже убран (dropCode)
      enter ? el('p', {}, 'Ссылку на эту страницу никому не отправляй: она открывает твой аккаунт') : '',
      el('button', { type: 'button', class: 'app-btn alt', onclick: async () => {
        try { await enter?.(); } catch (e) { err.textContent = e.message; return; }
        onPrompt = null;
        page.remove();
        resolve();
      } }, error ? 'Дальше' : 'Играть здесь'));
    document.body.append(page);
  });
}

const CSS = `
  #app-page { position: fixed; inset: 0; z-index: 90000; overflow: auto; box-sizing: border-box;
    display: flex; flex-direction: column; align-items: center; gap: 14px; text-align: center;
    padding: max(28px, env(safe-area-inset-top)) 22px max(28px, env(safe-area-inset-bottom));
    background: #0b1021; color: #fff; font: 700 17px/1.4 "Worms UI", system-ui, sans-serif; }
  #app-page img { width: 112px; height: 112px; border-radius: 24px; }
  #app-page h1 { margin: 0; font-size: 34px; font-weight: 800; color: #ffc247; letter-spacing: 2px; }
  #app-page p { margin: 6px auto; max-width: 340px; color: #aeb9cf; font-size: 15px; }
  #app-page .app-lead { color: #fff; font-size: 18px; }
  #app-page .app-step { display: flex; align-items: center; gap: 16px; text-align: left; width: 300px; max-width: 100%; margin: 14px auto; font-size: 21px; }
  #app-page .app-step b { flex: none; display: grid; place-items: center; width: 52px; height: 52px; border-radius: 14px;
    background: #ffc247; color: #3b2410; }
  #app-page .app-step svg { display: block; }
  #app-page .app-step small { display: block; color: #aeb9cf; font-size: 15px; }
  #app-page summary { padding: 12px; color: #aeb9cf; font-size: 15px; text-decoration: underline; }
  #app-page .app-btn { min-height: 54px; min-width: 240px; padding: 0 22px; border: 0; border-radius: 14px;
    background: #ffc247; color: #3b2410; font: inherit; font-weight: 800; }
  #app-page .app-btn.alt { background: #26304d; color: #fff; }
  #app-page .app-code { padding: 8px 18px; border-radius: 12px; border: 2px dashed #ffc247; color: #ffc247;
    font-size: 28px; font-weight: 800; letter-spacing: 3px; user-select: text; -webkit-user-select: text; max-width: 300px; margin: 0 auto; }
  #app-page .app-err { color: #ff9a9a; }
  #app-page .app-err:empty { display: none; }
`;
