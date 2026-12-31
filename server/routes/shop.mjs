/**
 * Маршруты: что положено игроку, промокоды, загрузка картинок и клипов.
 *
 *   GET  /api/shop                  → {owned}   подарки и старые покупки (shop.owned)
 *   POST /api/promo {code}          → {ok, boxes, coins, skin, owned}   · лимит promo на игрока
 *   POST /api/media (JPEG/PNG/WebM/MP4, до 8 МБ) → {id, ext, path}       · лимит media на игрока
 *   POST /api/clip {file, won, w, h, sec, granted} → {ok, closed}        клип боя в личку от бота · лимит clip
 * Отдача файлов GET /api/media/<id>.<ext> — не JSON, она в server/index.mjs.
 */
import { HttpError, readJson } from '../http.mjs';
import { TOO_MANY_TRIES } from '../router.mjs';

export function shopRoutes({ auth, limits, shop, promos, media, bot, players }) {
  return [
    { method: 'GET', path: '/api/shop', run: ({ req }) => ({ owned: shop.owned(auth.me(req).id) }) },
    { method: 'POST', path: '/api/promo', run: async ({ req }) => {
      // Подбор кода: не больше 10 попыток в минуту на игрока
      const me = auth.me(req);
      limits.check('promo', me.id, TOO_MANY_TRIES);
      const r = promos.redeem(me.id, (await readJson(req)).code);
      if (!r.ok) throw new HttpError(r.status, r.error);
      return { ...r, owned: shop.owned(me.id) };
    } },
    { method: 'POST', path: '/api/media', run: ({ req }) => {
      const me = auth.me(req);
      limits.check('media', me.id, 'слишком много файлов, попробуй через час');
      return media.upload(req);
    } },
    { method: 'POST', path: '/api/clip', run: async ({ req }) => {
      const me = auth.me(req);
      limits.check('clip', me.id, 'слишком много клипов, попробуй через час');
      const b = await readJson(req);
      const file = String(b.file ?? '');
      const data = media.clip(file);
      if (!data) throw new HttpError(404, 'клип не найден');
      const int = (v, max) => (Number.isInteger(v) && v > 0 && v <= max ? v : undefined);
      // Игрок только что разрешил боту писать — отметка «заблокировал» устарела
      if (b.granted === true && me.tg_id) players.setBlocked(me.tg_id, false);
      return bot.sendClip(me.id, data, { ext: file.split('.').pop(), won: b.won === true, w: int(b.w, 8000), h: int(b.h, 8000), sec: int(b.sec, 60) });
    } },
  ];
}
