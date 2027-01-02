/**
 * Маршруты турниров (логика — server/tournaments.mjs).
 *
 *   GET  /api/tournaments              → {items, admin}
 *   GET  /api/tournaments/:id          → {tournament}   турнир, сетка, мой матч
 *   POST /api/tournaments/:id/join     → {ok}
 *   POST /api/tournaments/:id/leave    → {ok}
 *   POST /api/tournaments/:id/start    → {ok}           только админ
 */
import { HttpError } from '../http.mjs';
import { notFound } from '../router.mjs';

export function tournamentRoutes({ auth, players, tournaments }) {
  return [
    { method: 'GET', path: '/api/tournaments', run: ({ req }) => {
      const me = auth.me(req);
      return { items: tournaments.list(me.id), admin: players.isAdmin(me) && !auth.gameOnly(req) };
    } },
    // auth — раньше разбора метода, как у дуэлей
    { method: '*', path: /^\/api\/tournaments\/(\d+)(?:\/(join|leave|start))?$/, run: async ({ req, match }) => {
      const tid = Number(match[1]);
      const me = auth.me(req);
      switch (`${req.method} ${match[2] ?? ''}`) {
        case 'GET ': {
          const t = tournaments.get(tid, me.id);
          if (!t) throw new HttpError(404, 'турнира нет');
          return { tournament: t };
        }
        case 'POST join': {
          const r = tournaments.join(tid, me.id);
          if (!r.ok) throw new HttpError(409, r.error);
          return r;
        }
        case 'POST leave': {
          const r = await tournaments.leave(tid, me.id);
          if (!r.ok) throw new HttpError(409, r.error);
          return r;
        }
        case 'POST start': {
          if (!players.isAdmin(me)) throw new HttpError(403, 'только для админа');
          if (auth.gameOnly(req)) throw new HttpError(403, 'этот вход — только для игры: админка — по ссылке из бота, /admin');
          const r = tournaments.start(tid);
          if (!r.ok) throw new HttpError(409, r.error);
          return r;
        }
        default: throw notFound();
      }
    } },
  ];
}
