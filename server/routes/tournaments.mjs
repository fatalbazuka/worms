/**
 * Маршруты турниров (логика — server/tournaments.mjs, оплата взноса — бот).
 *
 *   GET  /api/tournaments              → {items, admin}
 *   GET  /api/tournaments/:id          → {tournament}   турнир, сетка, мой матч
 *   POST /api/tournaments/:id/join     → {ok} | {invoice, fee}   платный — счёт в звёздах (лимит tg)
 *   POST /api/tournaments/:id/leave    → {ok}           взнос вернётся
 *   POST /api/tournaments/:id/start    → {ok}           только админ
 */
import { HttpError } from '../http.mjs';
import { notFound, TOO_OFTEN } from '../router.mjs';

export function tournamentRoutes({ auth, limits, players, tournaments, bot }) {
  /** Записаться; платный турнир — ссылка на счёт (bot.tourInvoice). */
  async function join(me, tid) {
    const r = tournaments.join(tid, me.id);
    if (r.ok) return { ok: true };
    if (!r.pay) throw new HttpError(409, r.error);
    limits.check('tg', me.id, TOO_OFTEN);
    const link = await bot.tourInvoice(me, tournaments.byId(tid));
    if (!link) throw new HttpError(503, 'оплата звёздами сейчас недоступна');
    return { invoice: link, fee: r.fee };
  }

  return [
    { method: 'GET', path: '/api/tournaments', run: ({ req }) => {
      const me = auth.me(req);
      return { items: tournaments.list(me.id), admin: players.isAdmin(me) };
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
        case 'POST join': return join(me, tid);
        case 'POST leave': {
          const r = await tournaments.leave(tid, me.id);
          if (!r.ok) throw new HttpError(409, r.error);
          return r;
        }
        case 'POST start': {
          if (!players.isAdmin(me)) throw new HttpError(403, 'только для админа');
          const r = tournaments.start(tid);
          if (!r.ok) throw new HttpError(409, r.error);
          return r;
        }
        default: throw notFound();
      }
    } },
  ];
}
