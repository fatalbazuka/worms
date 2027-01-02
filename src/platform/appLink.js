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
 *   попадает. Код должен попасть в адрес иконки: он в start_url манифеста
 *   (/api/app.webmanifest), а canonical и og:url убраны (index.html). Поэтому
 *   адрес в Safari не чистим никогда. Запас на случай, если iPhone всё же
 *   запомнит адрес без кода: код короткий, показан на странице, и его можно
 *   ввести на экране входа иконки (ui/SiteAuth.js).
 * - Android: хранилище у иконки и Chrome общее — входим сразу в браузере.
 * - Код живёт час (server/auth.mjs). Иконка на iPhone хранит его всегда, но
 *   после первого входа он больше не нужен.
 */
import { appLogin, appLinkCode, loggedIn } from '../net/server.js';
import { inTelegram, tgApi } from './telegram.js';
import { el } from '../ui/Overlay.js';

const code = () => new URLSearchParams(location.search).get('app');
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
  const url = new URL(location.href);
  url.searchParams.delete('app');
  history.replaceState(null, '', url.href);
}

/** Войти по коду из адреса и, если игра во вкладке телефона, показать, как поставить иконку. */
export async function enterByAppLink() {
  const c = code();
  if (!c || inTelegram()) return;
  const phonePage = !standalone() && (isIphone() || isAndroid());
  const enter = async () => {
    if (!loggedIn()) await appLogin(c);
  };
  // Открыто в Safari: код бережём для иконки
  if (phonePage && isIphone()) { globalThis.__BOOT?.cancel(); await installPage(enter); return; }
  let error = '';
  try { await enter(); } catch (e) { error = e.message; }
  // Код из адреса убираем и при неудаче: экран входа отдаёт адрес страницы виджету Telegram
  dropCode();
  if (error || phonePage) { globalThis.__BOOT?.cancel(); await installPage(null, error); }
}

/**
 * Страница «Поставь иконку». Ждёт «Играть здесь».
 * @param {(() => Promise<void>)|null} enter вход, если ещё не вошли (iPhone)
 */
function installPage(enter, error = '') {
  return new Promise((resolve) => {
    const err = el('div', { class: 'app-err', role: 'alert' }, error);
    const step = (n, text) => el('div', { class: 'app-step' }, el('b', {}, String(n)), el('span', {}, text));
    const steps = el('div', {});
    const draw = () => {
      steps.replaceChildren(...(error ? [] : isIphone() ? [
        step(1, 'Нажми «Поделиться» — квадрат со стрелкой внизу или вверху экрана'),
        step(2, 'Выбери «На экран „Домой“»'),
        step(3, 'Открой игру с новой иконки: вход сработает сам'),
        el('p', {}, 'Нет такого пункта? Открой эту страницу в Safari. Иконку нужно открыть в течение часа.'),
        el('p', { class: 'app-lead' }, 'Если иконка попросит войти, введи код:'),
        el('div', { class: 'app-code' }, code()),
      ] : installPrompt ? [
        el('button', { type: 'button', class: 'app-btn', onclick: () => { installPrompt?.prompt(); installPrompt = null; draw(); } }, 'Установить'),
      ] : [
        step(1, 'Открой меню браузера — три точки'),
        step(2, 'Выбери «Добавить на главный экран» или «Установить»'),
        el('p', {}, 'Ты уже в своём аккаунте. Нет такого пункта? Открой ссылку в Chrome.'),
      ]));
    };
    draw();
    onPrompt = draw;
    const page = el('div', { id: 'app-page' },
      el('style', {}, CSS),
      el('img', { src: 'assets/promo/icon-192.png', alt: '' }),
      el('h1', {}, 'SMILES'),
      el('p', { class: 'app-lead' }, error ? 'Войти не получилось' : 'Поставь иконку — игра будет открываться сразу, без Telegram'),
      steps, err,
      error ? null : el('p', {}, 'Код и адрес этой страницы — ключ к твоему аккаунту. Никому их не отправляй.'),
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
  #app-page .app-step { display: flex; align-items: center; gap: 12px; text-align: left; max-width: 340px; margin: 10px auto; }
  #app-page .app-step b { flex: none; width: 34px; height: 34px; line-height: 34px; text-align: center; border-radius: 50%;
    background: #ffc247; color: #3b2410; }
  #app-page .app-btn { min-height: 54px; min-width: 240px; padding: 0 22px; border: 0; border-radius: 14px;
    background: #ffc247; color: #3b2410; font: inherit; font-weight: 800; }
  #app-page .app-btn.alt { background: #26304d; color: #fff; }
  #app-page .app-code { padding: 8px 18px; border-radius: 12px; border: 2px dashed #ffc247; color: #ffc247;
    font-size: 28px; font-weight: 800; letter-spacing: 3px; user-select: text; -webkit-user-select: text; max-width: 300px; margin: 0 auto; }
  #app-page .app-err { color: #ff9a9a; }
  #app-page .app-err:empty { display: none; }
`;
