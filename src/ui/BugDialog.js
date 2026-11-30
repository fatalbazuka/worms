/**
 * Окно «Сообщить о баге»: игрок пишет, что случилось, жалоба уходит на
 * сервер (src/platform/report.js sendBug → POST /api/bug) и сразу админу в
 * Telegram. Экран, версия игры и последние ошибки прикладываются сами.
 *
 * Экспорт: openBugDialog() → Promise<boolean> (отправлено ли). Зовут
 * AccountDialog (профиль) и «⋯» в бою (src/ui/hud/service.js).
 */
import { askText, openOverlay, closeOverlay, closeButton, el } from './Overlay.js';
import { sendBug } from '../platform/report.js';

export function openBugDialog() {
  let ok = false;
  return askText({
    title: '🐞 Сообщить о баге',
    note: 'Что случилось и что ты делал перед этим? Экран, версия игры и последние ошибки приложатся сами.',
    label: 'Что не так',
    placeholder: 'например: в дуэли пропал мой ход',
    maxLength: 300,
    okText: 'Отправить',
    validate: async (v) => {
      if (v.length < 3) return 'напиши хоть пару слов: что случилось';
      try { await sendBug(v); ok = true; return null; } catch (e) { return e.message; }
    },
  }).then(() => {
    if (ok) thanks();
    return ok;
  });
}

/** «Спасибо»: жалоба ушла — видно, что не в пустоту. */
function thanks() {
  const { box } = openOverlay();
  box.append(closeButton(), el('h2', {}, '🐞 Спасибо!'),
    el('p', { class: 'acc-note' }, 'Разработчик уже получил твоё сообщение и посмотрит, что случилось.'),
    el('div', { class: 'acc-row' }, el('button', { class: 'acc-btn primary', type: 'button', onclick: closeOverlay }, 'Хорошо')));
}
