/**
 * Личный кабинет (HTML-окно поверх игры, Overlay). Аккаунт — это Telegram:
 * имя и аватар оттуда, входить отдельно не нужно; на сайте — вход по почте
 * или виджетом Telegram (SiteAuth). Здесь статистика, титулы, история боёв,
 * кнопки к турнирам, таблице лидеров, достижениям и настройкам (в том
 * числе «Расширенный интерфейс» главной), музыка и звуки,
 * иконка на рабочий стол, поддержка игры звёздами (Telegram) или выход
 * (сайт), почта и пароль для входа на сайте. Достижения живут на
 * устройстве и без входа — кнопка к ним есть и у гостя.
 *
 * Экспорт: openAccountDialog (MenuScene.openAccount), closeAccountDialog,
 * avatar и fmtDate (их же берёт Tournaments.js).
 *
 * Подводные камни:
 * - Окно рисуется сразу из кэша player(), потом свежий профиль (syncMe) и
 *   история боёв (fetchHistory) заменяют только свои блоки (swapNodes):
 *   форма почты и выбор звёзд не пересоздаются, набранное не теряется.
 * - Тесты (desktop, tgapp) читают тексты .acc-btn, .acc-name, .acc-stat
 *   span, .ov-empty, .ov-row и .acc-err — классы и русские строки не менять
 *   (строки — ключи src/i18n/en.js).
 * - Даты — fmtDate с локалью по языку интерфейса: словарь переводит строки
 *   целиком и «29 нояб.» не узнает.
 */
import {
  loggedIn, syncMe, fetchHistory, donateInvoice, telegramLogin, ApiError, forgetLogin, setEmailLogin,
} from '../net/server.js';
import { mountSiteAuth, siteAuthStyles } from './SiteAuth.js';
import { player } from '../platform/player.js';
import { leagueLabel } from '../platform/league.js';
import {
  inTelegram, canOfferHomeScreen, addToHomeScreen, openInvoice, haptic,
} from '../platform/telegram.js';
import { el, openOverlay, closeOverlay, closeButton } from './Overlay.js';
import { openBugDialog } from './BugDialog.js';
import { music } from '../audio/Music.js';
import { sfx } from '../audio/Sfx.js';
import { achState } from '../platform/achievements.js';
import { LANG } from '../i18n/index.js';
import { assetUrl } from '../core/assets.js';

let current = null;      // открытое окно кабинета (Overlay) или null

/** Закрыть кабинет, если открыт именно он (чужое окно Overlay не трогаем). */
export function closeAccountDialog() {
  if (current) closeOverlay();
}

/** Аватар: фото из Telegram или первая буква имени. */
export function avatar(p, small = false) {
  const cls = `ov-ava${small ? ' sm' : ''}`;
  if (p?.photo) {
    const img = el('img', { class: cls, src: p.photo, alt: '', referrerpolicy: 'no-referrer' });
    img.addEventListener('error', () => img.replaceWith(el('div', { class: cls }, initial(p))));
    return img;
  }
  return el('div', { class: cls }, initial(p));
}

/**
 * Значок титула: у «Мецената» — рисованная медаль (assets/ui/patron.png,
 * tools/build_compat8.py; не загрузилась — 🏆), у остальных — 🏆.
 */
function titleIcon(title) {
  if (title !== 'Меценат') return el('span', {}, '🏆');
  const img = el('img', { src: assetUrl('assets/ui/patron.png'), alt: '', width: 22, height: 22, style: 'vertical-align:middle' });
  img.addEventListener('error', () => img.replaceWith(el('span', {}, '🏆')));
  return img;
}

/** Музыка вкл/выкл — надпись меняется на месте, окно не перерисовываем. */
function musicButton() {
  const label = () => (music.enabled ? '🎵 Музыка: вкл' : '🎵 Музыка: выкл');
  const btn = el('button', {
    class: 'acc-btn', type: 'button',
    onclick: () => { music.toggle(); btn.textContent = label(); },
  }, label());
  return btn;
}

/** Звуки вкл/выкл — как музыка: надпись меняется на месте. */
function soundButton() {
  const label = () => (sfx.muted ? '🔇 Звук: выкл' : '🔊 Звук: вкл');
  const btn = el('button', {
    class: 'acc-btn', type: 'button',
    onclick: () => { sfx.setMuted(!sfx.muted); btn.textContent = label(); },
  }, label());
  return btn;
}

const initial = (p) => (p?.name ?? '?').trim().charAt(0).toUpperCase() || '?';

// Дата — на языке интерфейса: словарь en.js переводит строки целиком, и
// «29 нояб., 14:05» он не узнает (как в MenuScene, витрина достижений)
export const fmtDate = (ms) => (ms ? new Intl.DateTimeFormat(LANG === 'en' ? 'en-GB' : 'ru-RU', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
}).format(new Date(ms)) : '');

/** «🏅 Достижения 5/30» — витрина в меню (раздел рисует меню, окно закрывается). */
function achButton(onAch) {
  const st = achState();
  return el('button', { class: 'acc-btn', type: 'button',
    onclick: () => { closeAccountDialog(); onAch(); } }, `🏅 Достижения ${st.got}/${st.total}`);
}

/**
 * Открыть кабинет. onTop — таблица лидеров, onTours — турниры, onAch —
 * витрина достижений (их меню показывает само); settings — кнопки настроек
 * { advanced: { label, toggle }, aim, lang, ui: { label, go } } (settingsRow).
 */
export function openAccountDialog({ onTop = null, onTours = null, onAch = null, settings = null } = {}) {
  const ov = openOverlay({ closed: () => { current = null; } });
  current = ov;
  const { box } = ov;
  box.classList.add('wide');
  let history = null;
  let view = null;      // блоки профиля на экране: { summary: Node[], history: Node }

  const render = () => {
    box.replaceChildren(closeButton());
    view = null;
    if (!loggedIn()) { guestView(box, render, onAch); box.append(settingsRow(settings)); return; }
    view = profileView(box, { onTop, onTours, onAch, history });
    box.append(settingsRow(settings));
  };
  render();
  if (loggedIn()) {
    // Свежие данные заменяют только свой блок. Полная перерисовка заново
    // создавала форму почты и выбор звёзд: набранное в форме пропадало,
    // стоило истории боёв прийти на секунду позже
    syncMe().then(() => {
      if (!ov.isOpen()) return;
      if (!view || !loggedIn()) { render(); return; }
      view.summary = swapNodes(view.summary, profileSummary(player()));
    });
    const showHistory = () => {
      if (!ov.isOpen()) return;
      if (!view) { render(); return; }
      [view.history] = swapNodes([view.history], [historyBlock(history, loadHistory)]);
    };
    const loadHistory = () => {
      history = null;
      showHistory();
      fetchHistory().then((items) => { history = items; showHistory(); })
        .catch(() => { history = 'error'; showHistory(); });
    };
    fetchHistory().then((items) => { history = items; showHistory(); })
      .catch(() => { history = 'error'; showHistory(); });
  }
}

/** Поставить fresh на место old (подряд идущие узлы) и вернуть fresh. */
function swapNodes(old, fresh) {
  old[0].before(...fresh);
  for (const n of old) n.remove();
  return fresh;
}

/**
 * Настройки — расширенный интерфейс, прицел, язык, управление. Раньше
 * висели плашками на главном экране и мешали «Играть». У переключателя с
 * toggle() окно не закрывается: надпись меняется на месте (toggle
 * возвращает новую).
 */
function settingsRow(settings) {
  const row = el('div', { class: 'acc-row' });
  if (!settings) return row;
  const wrap = el('div', {}, el('div', { class: 'ov-sec' }, 'Настройки'), row);
  for (const key of ['advanced', 'aim', 'lang', 'ui']) {
    const s = settings[key];
    if (!s) continue;
    if (s.toggle) {
      const btn = el('button', { class: 'acc-btn', type: 'button', 'data-set': key,
        onclick: () => { btn.textContent = s.toggle(); } }, s.label);
      row.append(btn);
      continue;
    }
    row.append(el('button', { class: 'acc-btn', type: 'button', onclick: () => { closeAccountDialog(); s.go(); } }, s.label));
  }
  return wrap;
}

function guestView(box, render, onAch) {
  const note = inTelegram()
    ? 'Не получилось войти через Telegram. Проверь связь и попробуй ещё раз.'
    : 'Войди — и будут дуэли, рейтинг, сезоны и турниры. Сыгранное без входа перенесётся в аккаунт.';
  const children = [el('h2', {}, 'Кабинет'), el('p', { class: 'acc-note' }, note)];
  // На сайте — вход через Telegram, по почте или регистрация, прямо здесь
  if (!inTelegram()) {
    siteAuthStyles();
    children.push(mountSiteAuth(el('div', { class: 'acc-auth' })));
  }
  if (inTelegram()) {
    children.push(el('div', { class: 'acc-row' }, el('button', {
      class: 'acc-btn primary', type: 'button',
      onclick: async () => { await telegramLogin(); render(); },
    }, 'Войти ещё раз')));
  }
  const row = el('div', { class: 'acc-row' }, musicButton(), soundButton());
  if (onAch) row.append(achButton(onAch));
  children.push(row);
  box.append(...children);
}

/** Шапка профиля: имя и лига, статистика, титулы. Список узлов подряд. */
function profileSummary(p) {
  const stat = (value, label) => el('div', { class: 'acc-stat' }, el('b', {}, String(value)), el('span', {}, label));
  const winrate = p.wins + p.losses > 0 ? `${Math.round((p.wins / (p.wins + p.losses)) * 100)}%` : '—';
  const nodes = [
    el('div', { class: 'ov-head' }, avatar(p),
      el('div', {}, el('div', { class: 'acc-name' }, p.name),
        el('div', { class: 'acc-note', style: 'margin:0' }, leagueLabel(p.rating)))),
    el('div', { class: 'acc-stats' },
      stat(p.rating, 'рейтинг'),
      stat(p.rank ? `#${p.rank}` : '—', p.rank ? 'место в таблице' : 'сыграй дуэль с другом'),
      stat(`${p.wins} / ${p.losses}`, 'побед / поражений'),
      stat(winrate, 'процент побед'),
      stat(`${p.streak ?? 0}`, `серия · лучшая ${p.bestStreak ?? 0}`),
      stat(p.tourneyWins ?? 0, 'турниров выиграно')),
  ];
  if (p.medals?.length) nodes.push(el('div', { class: 'ov-sec' }, 'Медали сезонов'), medalsRow(p.medals));
  if (p.titles?.length) {
    nodes.push(el('div', { class: 'ov-sec' }, 'Титулы'),
      el('div', { class: 'ov-list' }, ...p.titles.slice(0, 5).map((t) => el('div', { class: 'ov-row' },
        titleIcon(t.title), el('span', { class: 'grow' }, t.title), el('span', { class: 'sub' }, fmtDate(t.at))))));
  }
  return nodes;
}

/**
 * Медали сезонов: картинка уровня (assets/ui/medal_<id>.png, tools/build_medals.py; нет —
 * цветной круг) и номер сезона «S1» поверх. Уровни — server/seasons.mjs MEDALS.
 */
const MEDAL_LOOK = {
  top1: { name: 'Чемпион', color: '#ffcf3f', em: '👑' },
  top3: { name: 'Призёр', color: '#ff8a3d', em: '🏆' },
  diamond: { name: 'Бриллиант', color: '#6fd8ff', em: '💎' },
  gold: { name: 'Золото', color: '#f5b400', em: '🥇' },
  silver: { name: 'Серебро', color: '#c9d3df', em: '🥈' },
  bronze: { name: 'Бронза', color: '#cd7f45', em: '🥉' },
};
function medalsRow(medals) {
  const row = el('div', { style: 'display:flex; flex-wrap:wrap; gap:10px;' });
  for (const m of medals.slice(0, 20)) {
    const look = MEDAL_LOOK[m.medal] ?? MEDAL_LOOK.bronze;
    const img = el('img', { src: assetUrl(`assets/ui/medal_${m.medal}.png`), alt: '', style: 'width:64px; height:64px; display:block;' });
    const badge = el('div', { style: `position:relative; width:64px; height:64px; border-radius:50%; background:${look.color};`
      + 'display:grid; place-items:center; font-size:30px;' }, look.em);
    // Картинки нет — остаётся цветной круг с эмодзи
    img.addEventListener('error', () => img.replaceWith(badge));
    const holder = el('div', { style: 'position:relative; width:64px; height:64px;' }, img,
      el('span', { style: 'position:absolute; left:0; right:0; top:59%; transform:translateY(-50%); text-align:center;'
        + 'font-weight:900; font-size:17px; color:#fff; -webkit-text-stroke:3px #3a1d00; paint-order:stroke fill;' }, `S${m.season}`));
    row.append(el('div', { style: 'display:flex; flex-direction:column; align-items:center; gap:2px; width:72px;' },
      holder, el('span', { style: 'font-size:14px; font-weight:800; text-align:center;' }, look.name)));
  }
  return row;
}

/** Последние бои одним узлом; history === null — ещё грузится. */
function historyBlock(history, onRetry = null) {
  if (history === null) return el('div', { class: 'ov-empty' }, 'загружаю…');
  // Ошибка загрузки — не «пусто»: так и сказать, с повтором
  if (history === 'error') {
    return el('div', { class: 'ov-empty' }, 'Не удалось загрузить бои. ',
      el('button', { class: 'acc-btn', type: 'button', onclick: () => onRetry?.() }, 'Повторить'));
  }
  if (!history.length) return el('div', { class: 'ov-empty' }, 'Дуэлей на рейтинг и турнирных боёв пока нет — позови друга на дуэль.');
  return el('div', { class: 'ov-list' }, ...history.slice(0, 12).map((h) => {
    const pill = h.won === true ? el('span', { class: 'ov-pill ok' }, h.delta != null ? `+${h.delta}` : 'победа')
      : h.won === false ? el('span', { class: 'ov-pill bad' }, h.delta != null ? `${h.delta}` : 'поражение')
        : el('span', { class: 'ov-pill' }, h.kind === 'chess' ? 'ничья' : 'спор');
    return el('div', { class: 'ov-row' }, avatar(h.opponent, true),
      el('span', { class: 'grow' }, h.opponent?.name ?? 'соперник',
        el('span', { class: 'sub' }, `${h.kind === 'tournament' ? h.note : h.kind === 'chess' ? '⚔️ дуэль' : 'бой онлайн'} · ${fmtDate(h.at)}`)),
      pill);
  }));
}

/**
 * Профиль вошедшего. Возвращает блоки, которые обновляются на месте, когда
 * придут свежие данные (openAccountDialog): шапку и историю боёв.
 */
function profileView(box, { onTop, onTours, onAch, history }) {
  const p = player();
  const summary = profileSummary(p);
  const hist = historyBlock(history);
  box.append(...summary, el('div', { class: 'ov-sec' }, 'Последние бои на рейтинг'), hist);

  const err = el('div', { class: 'acc-err', role: 'alert' });
  const row = el('div', { class: 'acc-row' });
  if (onTours) row.append(el('button', { class: 'acc-btn primary', type: 'button',
    onclick: () => { closeAccountDialog(); onTours(); } }, '🏆 Турниры'));
  if (onTop) row.append(el('button', { class: 'acc-btn', type: 'button',
    onclick: () => { closeAccountDialog(); onTop(); } }, 'Таблица лидеров'));
  if (onAch) row.append(achButton(onAch));
  const row2 = el('div', { class: 'acc-row' }, musicButton(), soundButton());
  if (canOfferHomeScreen()) {
    row2.append(el('button', { class: 'acc-btn', type: 'button', onclick: () => addToHomeScreen() }, '📲 На рабочий стол'));
  }
  let donating = false;
  // Звёзды платятся только в Telegram; с сайта по логину — кнопка «Выйти»
  if (inTelegram()) {
    row2.append(el('button', { class: 'acc-btn', type: 'button',
      onclick: () => { if (!donating) { donating = true; donateView(box, err); } } }, '⭐ Поддержать игру'));
  } else {
    row2.append(el('button', { class: 'acc-btn', type: 'button',
      onclick: () => { forgetLogin(); location.reload(); } }, 'Выйти'));
  }
  // Жалоба — сразу разработчику в Telegram (src/ui/BugDialog.js)
  row2.append(el('button', { class: 'acc-btn', type: 'button',
    onclick: () => { closeAccountDialog(); openBugDialog(); } }, '🐞 Сообщить о баге'));
  box.append(err, row, row2, siteLoginSection(p));
  return { summary, history: hist };
}

/**
 * «Вход на сайте»: почта и пароль своего аккаунта — играть с компьютера
 * на fatalbazuka.ru тем же аккаунтом. В Telegram пароль можно задать
 * заново без старого (подтверждает подпись Telegram).
 */
function siteLoginSection(p) {
  const wrap = el('div', {});
  const has = Boolean(p.email || p.login);
  const status = el('p', { class: 'acc-note' }, p.email
    ? `Почта для входа на сайте: ${p.email}`
    : p.login ? `Логин для входа на сайте: ${p.login}` : 'Задай почту и пароль — и играй с компьютера тем же аккаунтом.');
  const msg = el('div', { class: 'acc-err', role: 'alert' });
  const form = el('form', { class: 'acc-form', hidden: '' });
  const email = el('input', { name: 'email', type: 'email', placeholder: 'почта', autocomplete: 'email', value: p.email ?? '' });
  const pass = el('input', { name: 'password', type: 'password', placeholder: 'новый пароль, от 6 знаков', autocomplete: 'new-password' });
  const cur = has && !inTelegram()
    ? el('input', { name: 'current', type: 'password', placeholder: 'текущий пароль', autocomplete: 'current-password' }) : null;
  const save = el('button', { class: 'acc-btn primary', type: 'submit' }, 'Сохранить');
  form.append(email, pass, ...(cur ? [cur] : []), save);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.style.color = '';
    msg.textContent = '';
    save.disabled = true;
    try {
      const pl = await setEmailLogin(email.value.trim(), pass.value, cur?.value || null);
      status.textContent = `Почта для входа на сайте: ${pl.email}`;
      msg.style.color = '#8ef0a0';
      msg.textContent = 'Готово: входи на сайте по этой почте и паролю.';
      form.hidden = true;
      syncMe();
    } catch (ex) {
      msg.textContent = ex instanceof ApiError ? ex.message : 'не вышло';
    }
    save.disabled = false;
  });
  const toggle = el('button', { class: 'acc-btn', type: 'button', onclick: () => { form.hidden = !form.hidden; } },
    has ? 'Сменить почту или пароль' : 'Задать почту и пароль');
  wrap.append(el('div', { class: 'ov-sec' }, 'Вход на сайте'), status, el('div', { class: 'acc-row' }, toggle), form, msg);
  return wrap;
}

/** Поддержка звёздами: 10, 50 или 100 — счёт открывает сам Telegram; за любую — титул «Меценат» (bot/payments.mjs). */
function donateView(box, err) {
  const pick = el('div', { class: 'acc-row' }, ...[10, 50, 100].map((n) => el('button', {
    class: 'acc-btn', type: 'button',
    onclick: async () => {
      err.style.color = '';
      err.textContent = '';
      try {
        const link = await donateInvoice(n);
        const status = await openInvoice(link);
        if (status === 'paid') {
          haptic('win');
          err.style.color = '#8ef0a0';
          err.textContent = `Спасибо за ${n} ⭐! Тебе — титул «Меценат».`;
          // Титул выдаёт бот, когда придёт оплата, — чуть позже окна «оплачено»
          setTimeout(() => { syncMe(); }, 3000);
        }
        else if (status === 'unsupported') err.textContent = 'Оплата звёздами работает в Telegram.';
      } catch (e) {
        err.textContent = e instanceof ApiError ? e.message : 'оплата недоступна';
      }
    },
  }, `${n} ⭐`)));
  box.append(el('div', { class: 'ov-sec' }, 'Поддержать игру звёздами'),
    el('p', { class: 'acc-note', style: 'margin:0 0 8px' }, 'За любую сумму — титул «Меценат» в кабинете.'), pick);
  pick.scrollIntoView?.({ block: 'nearest' });
}
