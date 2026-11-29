/**
 * Маршруты: рейтинг, сезон, лента, итог боя, «Башня дня».
 *
 *   GET  /api/top?kind=rating|tourney&limit=N  → {players}   без входа; скин — только из известных
 *   GET  /api/season                           → {season}    без входа можно: тогда без me и promos
 *   GET  /api/feed?limit=N                     → {items}     лента событий для главного, без входа
 *   POST /api/result {room, seed, opponent, won} → {status, delta?, player}  итог боя (server/matches.mjs)
 *   GET  /api/daily-tower                      → {day, seed, top, me, players}
 *   POST /api/daily-tower {day, won, turns, hp} → то же + accepted
 */
import { readJson } from '../http.mjs';
import { safeSkin } from '../shop.mjs';

export function ratingRoutes({ auth, players, matches, seasons, social, daily }) {
  return [
    { method: 'GET', path: '/api/top', run: ({ url }) => {
      const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit')) || 20));
      const rows = url.searchParams.get('kind') === 'tourney' ? players.topTourney(limit) : players.top(limit);
      // Скин — только из известных: в копию прогресса пишет клиент
      return { players: rows.map((r) => ({ ...r, skin: safeSkin(r.skin) })) };
    } },
    // Сезон: сроки, награды, где игрок сейчас и чем кончился прошлый. Ошибку
    // входа глотаем: аноним и забаненный получают одинаковый ответ
    { method: 'GET', path: '/api/season', run: ({ req }) => {
      let meId = null;
      try { meId = auth.me(req).id; } catch { meId = null; }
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
  ];
}
