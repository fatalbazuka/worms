/**
 * Маршруты админки (страница admin/index.html, данные — server/admin.mjs).
 *
 *   POST /api/admin/enter {key}       → {token, player}  одноразовый ключ из бота (/admin) · лимит login по IP
 * Дальше — только с токеном админа (Telegram ID в ADMIN_TG_IDS); у POST тело
 * читается до разбора адреса, неизвестный адрес — 404 после проверки входа:
 *   GET  /api/admin/me                → {player}
 *   GET  /api/admin/overview          → графики по дням, итоги
 *   GET  /api/admin/players?q=        → {players}        поиск по нику, Telegram ID, id
 *   GET  /api/admin/player?id=        → карточка: прогресс, платежи, подарки, бои, события
 *   POST /api/admin/ban {id, ban}     → {ok}
 *   POST /api/admin/gift {id, coins, boxes, skin, note, notify} → {ok, …}
 *   POST /api/admin/accounts {login, name, password?} → {ok, id, login, name, password}  аккаунт для сайта
 *   POST /api/admin/password {id, login?, password?}  → {ok, login, password}
 *   GET  /api/admin/tours · POST /api/admin/tours {name, size, startsAt} · POST …/tours/start|cancel {id}
 *   GET  /api/admin/promos · POST /api/admin/promos {code, …} · POST …/promos/disable {code}
 *   GET  /api/admin/broadcast         → {audience, items}
 *   POST /api/admin/broadcast {text, confirm?} → без confirm {preview, audience}; с confirm — рассылка в фоне
 *   GET  /api/admin/backup            → файл копии базы (не JSON: adminBackup, зовётся из handle)
 * Ошибки модулей — {ok:false, error}: fail() превращает их в HttpError с кодом маршрута.
 */
import { pipeline } from 'node:stream';
import { HttpError, readJson, send } from '../http.mjs';
import { TOO_MANY_TRIES, notFound } from '../router.mjs';

export function adminRoutes({ auth, limits, players, admin, tournaments, promos }) {
  /** Ответ модуля {ok:false, error} — в HttpError(status). */
  const fail = (r, status = 400) => { if (!r.ok) throw new HttpError(status, r.error); return r; };

  /** Действия по `${method} ${path}`; body — тело POST (null у GET), me — админ. */
  const actions = {
    'GET /api/admin/me': ({ me }) => ({ player: players.view(me, { self: true }) }),
    'GET /api/admin/overview': () => admin.overview(),
    'GET /api/admin/players': ({ url }) => ({ players: admin.search(url.searchParams.get('q') ?? '') }),
    'GET /api/admin/player': ({ url }) => {
      const c = admin.card(url.searchParams.get('id'));
      if (!c) throw new HttpError(404, 'нет такого игрока');
      return c;
    },
    'POST /api/admin/ban': ({ body }) => fail(admin.setBan(body.id, Boolean(body.ban)), 409),
    'POST /api/admin/gift': async ({ body }) => fail(await admin.gift(body.id, body)),
    'POST /api/admin/accounts': ({ body }) => fail(admin.createAccount(body), 409),
    'POST /api/admin/password': ({ body }) => fail(admin.setPassword(body.id, body), 409),
    'GET /api/admin/tours': () => ({ items: admin.tours() }),
    'POST /api/admin/tours': ({ body }) => {
      try {
        const t = tournaments.create({
          name: body.name, size: Number(body.size),
          startsAt: body.startsAt ? Number(body.startsAt) : null,
        });
        return { tournament: t };
      } catch (e) { throw new HttpError(400, e.message); }
    },
    'POST /api/admin/tours/start': ({ body }) => fail(tournaments.start(Number(body.id)), 409),
    'POST /api/admin/tours/cancel': async ({ body }) => fail(await tournaments.cancel(Number(body.id)), 409),
    'GET /api/admin/promos': () => ({ items: promos.list() }),
    'POST /api/admin/promos': ({ body }) => fail(promos.create(body), 409),
    'POST /api/admin/promos/disable': ({ body }) => fail(promos.disable(body.code), 404),
    'GET /api/admin/broadcast': () => ({ audience: admin.audienceSize(), items: admin.broadcasts() }),
    // Без confirm — только сколько человек получат: отправка — вторым нажатием
    'POST /api/admin/broadcast': ({ body }) => (body.confirm ? fail(admin.broadcast(body.text), 409)
      : { preview: true, audience: admin.audienceSize() }),
  };

  return [
    { method: 'POST', path: '/api/admin/enter', run: async ({ req, ip }) => {
      limits.check('login', ip, TOO_MANY_TRIES);
      const { key } = await readJson(req);
      const id = admin.useKey(key);
      const p = id ? players.byId(id) : null;
      if (!p || !players.isAdmin(p)) throw new HttpError(401, 'ссылка устарела — попроси у бота новую: /admin');
      return auth.signIn(p);
    } },
    { method: '*', path: /^\/api\/admin\//, run: async ({ req, url }) => {
      const me = auth.me(req);
      if (!players.isAdmin(me)) throw new HttpError(403, 'только для админа');
      if (auth.gameOnly(req)) throw new HttpError(403, 'этот вход — только для игры: админка — по ссылке из бота, /admin');
      const body = req.method === 'POST' ? await readJson(req) : null;
      const key = `${req.method} ${url.pathname}`;
      if (!Object.hasOwn(actions, key)) throw notFound();
      return actions[key]({ me, body, url });
    } },
  ];
}

/**
 * GET /api/admin/backup: копия базы файлом (VACUUM INTO во временную папку).
 * Не JSON, поэтому мимо таблицы маршрутов. Копия стирается, когда файл
 * ушёл целиком, оборвался или не открылся (pipeline).
 */
export function createAdminBackup({ auth, players, admin, log = console }) {
  return function adminBackup(req, res) {
    try {
      const me = auth.me(req);
      if (!players.isAdmin(me)) throw new HttpError(403, 'только для админа');
      if (auth.gameOnly(req)) throw new HttpError(403, 'этот вход — только для игры: админка — по ссылке из бота, /admin');
    } catch (e) {
      send(res, e.status ?? 500, { error: e.message });
      return;
    }
    const snap = admin.snapshot();
    const name = snap.path.split('/').pop();
    res.writeHead(200, {
      'content-type': 'application/octet-stream',
      'content-length': snap.size,
      'content-disposition': `attachment; filename="${name}"`,
      'cache-control': 'no-store',
    });
    pipeline(snap.stream(), res, (err) => {
      snap.cleanup();
      if (err && err.code !== 'ERR_STREAM_PREMATURE_CLOSE') log.warn?.('[admin] копия базы', err.message);
    });
  };
}
