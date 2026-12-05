/**
 * Маршруты дуэлей по переписке (логика — server/duels.mjs).
 *
 *   GET  /api/duels                         → {items, myTurn, max}
 *   GET  /api/duels/rivals                  → {rating, items}  соперники рядом по рейтингу («Кого вызвать»)
 *   POST /api/duels {opponent} | {code} | {link} | {random: true}, + theyFirst, turnMs → {duel, existing?}  · лимит duel
 *        turnMs — срок хода, мс (server/lib/duelTime.js: 10 мин, 1 ч, 1 день, 3 дня);
 *        нет поля или такого срока нет — 1 день (так шлёт и старый клиент)
 *   POST /api/duels/join {code}             → {duel}   принять по ссылке                           · лимит duel
 *        вызов из группы (server/groups.mjs) — только не автору, не боту-игроку и
 *        участнику чата (groups.checkJoin, getChatMember): иначе 403
 *   GET  /api/duels/:id                     → {duel}   с историей ходов; отмечает «смотрит сейчас»
 *   POST /api/duels/:id/turn {turn, cmds, state, hash, prevHash, prevTurn, over, winner} → {duel, repeated?}
 *   POST /api/duels/:id/relay {…}           → {duel}   ход соперника-бота, разыгранный у этого игрока
 *        (/botturn — прежнее имя, для старых клиентов)
 *   POST /api/duels/:id/resign              → {duel}
 *   POST /api/duels/:id/confirm {turn, hash, winner} → {check}  соперник восстановил последний ход
 *        оконченной дуэли: что вышло у него (duels.confirm); старый клиент не шлёт — дуэль «не подтверждена»
 * Ход — приказы и снимок: тело до 96 КБ. Ошибка дуэли — {status, error[, duel]}
 * из duels.mjs; вместе с ошибкой клиент получает свежую дуэль (поле duel).
 * Лимит duel (20 в час на игрока) общий с POST /api/room/knock.
 * Дуэль наружу (duels.view) несёт turnMs — срок хода этой дуэли.
 * Новая дуэль, вход, просмотр и ход — только с текущей версии игры
 * (server/lib/compat.js): старой — 426 {update: true}, игра перезапустится.
 * Список дуэлей и сдача открыты всем.
 */
import { HttpError, readJson } from '../http.mjs';
import { notFound } from '../router.mjs';
import { COMPAT, UPDATE_TEXT, clientCompat } from '../lib/compat.js';

const TURN_BODY = 96 * 1024;

export function duelRoutes({ auth, limits, duels, groups = null }) {
  /** Ответ duels.* с полем error — в HttpError (status, текст, свежая дуэль). */
  /** Старая версия игры посчитает дуэль по другим правилам — не пускаем. */
  const fresh = (req) => { if (clientCompat(req) < COMPAT) throw new HttpError(426, UPDATE_TEXT, { update: true }); };
  const fail = (r) => { if (r.error) throw new HttpError(r.status ?? 400, r.error, r.duel ? { duel: r.duel } : {}); return r; };
  return [
    { method: 'GET', path: '/api/duels', run: ({ req }) => duels.list(auth.me(req).id) },
    { method: 'GET', path: '/api/duels/rivals', run: ({ req }) => duels.rivals(auth.me(req)) },
    ...['/api/duels', '/api/duels/join'].map((path) => ({ method: 'POST', path, run: async ({ req }) => {
      const me = auth.me(req);
      fresh(req);
      limits.check('duel', me.id, 'слишком много дуэлей за час');
      const body = await readJson(req);
      if (path.endsWith('/join')) {
        const no = await groups?.checkJoin(me, body.code);
        if (no) throw new HttpError(no.status ?? 403, no.error);
      }
      const r = path.endsWith('/join') ? duels.join(me, body.code)
        : body.random === true ? duels.random(me, { turnMs: body.turnMs ?? null })
          : duels.create(me, { opponent: body.opponent, code: body.code ?? null, link: body.link === true, theyFirst: body.theyFirst === true,
            turnMs: body.turnMs ?? null });
      if (r.error) throw new HttpError(r.status ?? 400, r.error);
      return r;
    } })),
    // auth — раньше разбора метода: чужой метод без входа получает 401, со входом — 404
    { method: '*', path: /^\/api\/duels\/(\d+)(?:\/(turn|relay|botturn|resign|confirm))?$/, run: async ({ req, match }) => {
      const me = auth.me(req);
      const [, id, action = ''] = match;
      if (action !== 'resign') fresh(req);
      switch (`${req.method} ${action}`) {
        case 'GET ': {
          const d = duels.get(me.id, id);
          if (!d) throw new HttpError(404, 'нет такой дуэли');
          return { duel: d };
        }
        case 'POST turn': return fail(await duels.submit(me, id, await readJson(req, TURN_BODY)));
        // Ход соперника-бота, разыгранный у этого игрока (server/simbots.mjs)
        case 'POST relay':
        case 'POST botturn': return fail(await duels.submitBot(me, id, await readJson(req, TURN_BODY)));
        case 'POST resign': return fail(await duels.resign(me, id));
        case 'POST confirm': return fail(duels.confirm(me, id, await readJson(req)));
        default: throw notFound();
      }
    } },
  ];
}
