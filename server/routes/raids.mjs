/**
 * Маршруты «Пати на босса» по переписке (логика — server/raids.mjs).
 *
 *   GET  /api/raids                    → {items, myTurn, max}  мои бои
 *   GET  /api/raids/friends            → {friends}  кого можно позвать: друзья, которым бот может написать
 *   POST /api/raids {boss, friends: [id…], link, turnMs} → {raid, existing?}   · лимит duel
 *   POST /api/raids/join {code}        → {raid}  занять место по ссылке        · лимит duel
 *   GET  /api/raids/:id?turn=N         → {raid}  с историей ходов; ход всё ещё N — без неё
 *   POST /api/raids/:id/turn {turn, cmds, state, hash, prevHash, prevTurn, over, won} → {raid, repeated?}
 *   POST /api/raids/:id/quit           → {raid}  выйти: бой не засчитан всем
 * Ход — до 96 КБ, как в дуэли. Всё, кроме списка и выхода, — только с текущей
 * версии игры (server/lib/compat.js): старой — 426, игра перезапустится.
 */
import { HttpError, readJson } from '../http.mjs';
import { notFound } from '../router.mjs';
import { COMPAT, UPDATE_TEXT, clientCompat } from '../lib/compat.js';

const TURN_BODY = 96 * 1024;

export function raidRoutes({ auth, limits, raids, friends }) {
  const fresh = (req) => { if (clientCompat(req) < COMPAT) throw new HttpError(426, UPDATE_TEXT, { update: true }); };
  const ok = (r) => { if (r.error) throw new HttpError(r.status ?? 400, r.error, r.raid ? { raid: r.raid } : {}); return r; };
  const start = (path, run) => ({ method: 'POST', path, run: async ({ req }) => {
    const me = auth.me(req);
    fresh(req);
    limits.check('duel', me.id, 'слишком много боёв за час');
    return ok(run(me, await readJson(req)));
  } });
  return [
    { method: 'GET', path: '/api/raids', run: ({ req }) => raids.list(auth.me(req).id) },
    { method: 'GET', path: '/api/raids/friends', run: ({ req }) => ({ friends: friends.callable(auth.me(req).id) }) },
    start('/api/raids', (me, body) => raids.create(me, body)),
    start('/api/raids/join', (me, body) => raids.join(me, body.code)),
    { method: '*', path: /^\/api\/raids\/(\d+)(?:\/(turn|quit))?$/, run: async ({ req, url, match }) => {
      const me = auth.me(req);
      const [, id, action = ''] = match;
      if (action !== 'quit') fresh(req);
      switch (`${req.method} ${action}`) {
        case 'GET ': {
          const raid = raids.get(me.id, id, Number(url.searchParams.get('turn')) || null);
          if (!raid) throw new HttpError(404, 'нет такого боя');
          return { raid };
        }
        case 'POST turn': return ok(raids.submit(me, id, await readJson(req, TURN_BODY)));
        case 'POST quit': return ok(raids.quit(me, id));
        default: throw notFound();
      }
    } },
  ];
}
