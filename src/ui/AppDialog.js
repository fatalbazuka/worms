/**
 * Окно «Игра без Telegram»: ссылка, по которой браузер телефона входит в тот
 * же аккаунт и ставит отдельную иконку (как — platform/appLink.js). Код в
 * ссылке просим сразу при открытии окна: браузер открывается только по тапу,
 * ждать сервер после него нельзя.
 *
 * Экспорт: openAppDialog(). Зовёт AccountDialog (профиль в Telegram).
 */
import { el, openOverlay, closeButton } from './Overlay.js';
import { appLinkCode } from '../net/server.js';
import { tgApi, canOfferHomeScreen, addToHomeScreen } from '../platform/telegram.js';
import { copyText } from '../net/transport.js';
import { isIphone } from '../platform/appLink.js';

export function openAppDialog() {
  const { box } = openOverlay();
  let url = null;
  const err = el('div', { class: 'acc-err', role: 'alert' });
  const open = el('button', { class: 'acc-btn primary', type: 'button', disabled: true, onclick: () => {
    const tg = tgApi();
    try { tg.openLink(url, { try_browser: isIphone() ? 'safari' : 'chrome' }); } catch { globalThis.open(url, '_blank'); }
  } }, 'Открыть в браузере');
  const copy = el('button', { class: 'acc-btn', type: 'button', disabled: true, onclick: () => {
    if (copyText(url)) copy.textContent = 'Скопировано'; else err.textContent = 'не скопировалось — нажми «Открыть в браузере»';
  } }, 'Скопировать ссылку');
  const row = el('div', { class: 'acc-row' }, open, copy);
  box.append(closeButton(), el('h2', {}, '📲 Игра без Telegram'),
    el('p', { class: 'acc-note' }, 'Иконка на экране телефона будет открывать сразу игру — с твоим аккаунтом, без Telegram и без VPN.'),
    el('p', { class: 'acc-note' }, 'Открой ссылку в браузере: там подсказки, как поставить иконку.'),
    row, err,
    el('p', { class: 'acc-note' }, 'Ссылка — ключ к твоему аккаунту, действует час. Никому её не отправляй.'));
  // Прежний способ: иконка Telegram, которая открывает игру внутри него
  if (canOfferHomeScreen()) {
    box.append(el('div', { class: 'acc-row' },
      el('button', { class: 'acc-btn', type: 'button', onclick: () => addToHomeScreen() }, 'Иконка через Telegram')));
  }
  appLinkCode().then((code) => {
    const u = new URL('./', location.href);
    u.search = `?app=${code}`;
    u.hash = '';
    url = u.href;
    open.disabled = false;
    copy.disabled = false;
  }).catch((e) => { err.textContent = e.message; });
}
