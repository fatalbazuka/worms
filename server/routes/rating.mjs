/**
 * Маршруты: рейтинг, сезон, лента, итог боя, «Башня дня».
 *
 *   GET  /api/top?kind=rating|tourney&limit=N  → {players, me?}   без входа; скин — только из известных;
 *        id чужих — публичный (players.publicId), свой (вошёл) — настоящий;
 *        me (kind=rating, вошёл и играл на рейтинг) — {rank, around: [строки с rank]}: своё место
 *        и по два соседа сверху и снизу (players.around)
 *   GET  /api/season                           → {season}    без входа можно: тогда без me и promos
 *   GET  /api/feed?limit=N                     → {items}     лента событий для главного, без входа
 *   POST /api/result {room, seed, opponent, won} → {status, delta?, player}  итог боя (server/matches.mjs)
 *   GET  /api/daily-tower                      → {day, seed, top, me, players}
 *   POST /api/daily-tower {day, won, turns, hp} → то же + accepted
 *   GET  /api/puzzles                          → {day, ids, top, me, players}  «Задачи дня», без входа — me null
 *   GET, POST /api/siege {week, waves, kills}  → {week, seed, top, me, players}  «Осада недели» (server/siege.mjs)
 *   POST /api/puzzles {day, n, id, tries, solved} → то же + accepted (server/puzzles.mjs)
 */
import { readJson } from '../http.mjs';
import { safeSkin } from '../shop.mjs';

export function ratingRoutes({ auth, players, matches, seasons, social, daily, puzzles, siege }) {
  /** Кто смотрит (без входа можно): ошибку входа глотаем — аноним и забаненный получают одинаковый ответ. */
  const viewerId = (req) => { try { return auth.me(req).id; } catch { return null; } };
  return [
    { method: 'GET', path: '/api/top', run: ({ req, url }) => {
      const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit')) || 20));
      const rows = url.searchParams.get('kind') === 'tourney' ? players.topTourney(limit) : players.top(limit);
      // Чужие — под публичным id (Telegram ID не раскрываем), свой — как есть:
      // клиент так находит себя в таблице (myRank, «это ты»)
      const meId = viewerId(req);
      // Скин — только из известных: в копию прогресса пишет клиент
      const out = (r) => ({ ...r, id: players.idFor(r.id, meId), skin: safeSkin(r.skin) });
      const res = { players: rows.map(out) };
      if (meId && url.searchParams.get('kind') !== 'tourney') {
        const a = players.around(meId, 2);
        if (a) res.me = { rank: a.rank, around: a.rows.map(out) };
      }
      return res;
    } },
    // Сезон: сроки, награды, где игрок сейчас и чем кончился прошлый
    { method: 'GET', path: '/api/season', run: ({ req }) => {
      const meId = viewerId(req);
      return { season: { ...seasons.info(meId), ...(meId ? { promos: social.promos(meId) } : {}) } };
    } },
    // Лента событий для главного: победы, серии, лиги, чемпионы
    { method: 'GET', path: '/api/feed', run: ({ url }) => ({ items: social.feed(Number(url.searchParams.get('limit')) || 12) }) },

    { method: 'POST', path: '/api/result', run: async ({ req }) => {
      const me = auth.me(req);
      return matches.result(me, await readJson(req));
    } },

    { method: 'GET', path: '/api/daily-tower', run: ({ req }) => daily.board(auth.me(req)) },
    { method: 'POST', path: '/api/daily-tower', run: async ({ req }) => {
      const me = auth.me(req);
      return daily.submit(me, await readJson(req));
    } },

    // «Задачи дня»: смотреть таблицу можно и без входа, попытку — только со входом
    { method: 'GET', path: '/api/puzzles', run: ({ req }) => {
      let me = null;
      try { me = auth.me(req); } catch { me = null; }
      return puzzles.board(me);
    } },
    { method: 'POST', path: '/api/puzzles', run: async ({ req }) => {
      const me = auth.me(req);
      return puzzles.submit(me, await readJson(req));
    } },

    // «Осада недели»: таблица — и без входа, забег — только со входом
    { method: 'GET', path: '/api/siege', run: ({ req }) => {
      let me = null;
      try { me = auth.me(req); } catch { me = null; }
      return siege.board(me);
    } },
    { method: 'POST', path: '/api/siege', run: async ({ req }) => {
      const me = auth.me(req);
      return siege.submit(me, await readJson(req));
    } },
  ];
}
