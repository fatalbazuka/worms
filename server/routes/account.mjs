/**
 * Маршруты: вход, профиль, прогресс на сервере, служебное.
 *
 *   POST /api/telegram {initData}              → {token, player}   вход по подписи мини-приложения (без лимита входа)
 *   POST /api/telegram/widget {id, …, hash}    → {token, player}   «Войти через Telegram» на сайте   · лимит login по IP
 *   POST /api/register {email, password, name} → {token, player}   регистрация с сайта по почте      · лимит login по IP
 *   POST /api/login {login, password}          → {token, player}   логин (/web) или почта            · лимит login по IP
 *   POST /api/me/app-link                      → {code}            код входа в браузере («Игра без Telegram»)
 *   GET  /api/app.webmanifest?app=КОД          → манифест иконки iPhone с кодом в start_url
 *   POST /api/app-login {code}                 → {token, player}   вход по нему                      · лимит login по IP
 *   POST /api/me/email {email, password, current?|initData?} → {player}  auth, потом лимит login по IP
 *   GET  /api/me                               → {player}
 *   GET  /api/me/history                       → {items}           бои: по сети, турниры, дуэли
 *   GET  /api/save · PUT /api/save {key, value} → {items} · {ok}   прогресс игры (тело PUT — до 80 КБ)
 *   POST /api/event {name, props}              → {ok}              статистика: open | battle | step
 *   POST /api/guest {step, source}             → {ok}              гость сайта (без входа): счётчик шага за день
 *   POST /api/boot {outcome, stage, …}         → {ok}              журнал запусков, без входа (тело до 8 КБ) · лимит boot по IP
 *   POST /api/report {kind, message, …}        → {ok}              ошибка игры или рассинхрон, без входа · лимит report по IP
 *   POST /api/battle {id, mode, turns, …}      → {ok}              запись боя в журнал (тело до 48 КБ) · лимит battle по IP
 *   POST /api/bug {text, screen, version, …}   → {ok}              жалоба игрока, сразу админу · лимит bug по IP
 *   GET  /api/config                           → {bot}
 *   GET  /api/health                           → {ok: true}
 * Подробности входа — server/auth.mjs.
 */
import { HttpError, readJson } from '../http.mjs';
import { TOO_MANY_TRIES, TOO_OFTEN } from '../router.mjs';

export function accountRoutes({ auth, limits, players, saves, matches, analytics, bootlog, reports, bot, api, battles }) {
  const viewer = (req) => { try { return auth.me(req); } catch { return null; } };
  const tooManyTries = (ip) => limits.check('login', ip, TOO_MANY_TRIES);
  return [
    { method: 'GET', path: '/api/health', run: () => ({ ok: true }) },
    { method: 'GET', path: '/api/config', run: () => ({ bot: bot.username || null }) },

    { method: 'POST', path: '/api/telegram', run: async ({ req }) => auth.telegramLogin(await readJson(req)) },
    { method: 'POST', path: '/api/telegram/widget', run: async ({ req, ip }) => {
      tooManyTries(ip);
      return auth.telegramWidgetLogin(await readJson(req));
    } },
    { method: 'POST', path: '/api/register', run: async ({ req, ip }) => {
      tooManyTries(ip);
      return auth.register(await readJson(req));
    } },
    { method: 'POST', path: '/api/login', run: async ({ req, ip }) => {
      tooManyTries(ip);
      return auth.passwordLogin(await readJson(req));
    } },
    { method: 'POST', path: '/api/me/app-link', run: ({ req }) => auth.appLink(auth.me(req)) },
    // Манифест для иконки на iPhone: код — в адресе запуска
    { method: 'GET', path: '/api/app.webmanifest', run: ({ url }) => {
      const code = String(url.searchParams.get('app') ?? '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 20);
      return { name: 'Smiles', short_name: 'Smiles', start_url: `../?app=${code}`, scope: '../', display: 'standalone',
        background_color: '#0b1021', theme_color: '#0b1021',
        icons: [192, 512].map((n) => ({ src: `../assets/promo/icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png' })) };
    } },
    { method: 'POST', path: '/api/app-login', run: async ({ req, ip }) => {
      tooManyTries(ip);
      return auth.appLogin(await readJson(req));
    } },
    { method: 'POST', path: '/api/me/email', run: async ({ req, ip }) => {
      const me = auth.me(req);
      tooManyTries(ip);
      return auth.setEmailLogin(me, await readJson(req), req);
    } },

    { method: 'GET', path: '/api/me', run: ({ req }) => ({ player: players.view(auth.me(req), { self: true }) }) },
    { method: 'GET', path: '/api/me/history', run: ({ req }) => matches.history(auth.me(req)) },

    { method: 'GET', path: '/api/save', run: ({ req }) => ({ items: saves.all(auth.me(req).id) }) },
    { method: 'PUT', path: '/api/save', run: async ({ req }) => {
      const me = auth.me(req);
      // Значение — до 32 КБ (saves.mjs), в JSON ещё и экранированное
      const { key, value } = await readJson(req, 80 * 1024);
      const err = saves.put(me.id, String(key ?? ''), value);
      if (err) throw new HttpError(400, err);
      return { ok: true };
    } },

    { method: 'POST', path: '/api/event', run: async ({ req }) => {
      const me = auth.me(req);
      const body = await readJson(req);
      return { ok: analytics.record(me, body.name, body.props) };
    } },
    // Гость сайта: входа нет и не нужен — в базе только счётчик дня
    // (analytics.guest). Свой лимит по адресу, сверх него молча не пишется
    { method: 'POST', path: '/api/guest', run: async ({ req, ip }) => {
      const body = await readJson(req, 1024);
      return { ok: limits.guest.hit(ip) && analytics.guest(body.step, body.source) };
    } },
    // Журнал запусков: без входа — застревают как раз до него. Свой лимит
    // по адресу (limits.boot): сверх него отчёт молча не пишется — страница
    // ответ всё равно не читает; тело — несколько килобайт
    { method: 'POST', path: '/api/boot', run: async ({ req, ip }) => {
      const body = await readJson(req, 8 * 1024);
      return { ok: limits.boot.hit(ip) && bootlog.record(body, ip) };
    } },
    // Мониторинг (server/reports.mjs): ошибка игры или рассинхрон — без входа
    // можно, свой лимит по адресу (limits.report), сверх него молча не пишется
    { method: 'POST', path: '/api/report', run: async ({ req, ip }) => {
      const body = await readJson(req, 12 * 1024);
      return { ok: limits.report.hit(ip) && reports.record(body, viewer(req)?.id ?? null) };
    } },
    // Журнал боёв (server/battles.mjs): лимит — отказом, игра дошлёт потом
    { method: 'POST', path: '/api/battle', run: async ({ req, ip }) => {
      const body = await readJson(req, 48 * 1024);
      limits.check('battle', ip, TOO_OFTEN);
      return { ok: battles.record(body, viewer(req)?.id ?? null) };
    } },
    // «Сообщить о баге»: жалоба сразу уходит админу в Telegram
    { method: 'POST', path: '/api/bug', run: async ({ req, ip }) => {
      const body = await readJson(req, 12 * 1024);
      limits.check('bug', ip, 'жалоб слишком много — подожди немного');
      const r = reports.bug(body, viewer(req));
      if (!r.ok) throw new HttpError(400, r.error);
      return { ok: true };
    } },
  ];
}
