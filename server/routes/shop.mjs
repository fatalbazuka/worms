/**
 * Маршруты: что положено игроку, промокоды, загрузка картинок и клипов.
 *
 *   GET  /api/shop                  → {owned}   подарки и старые покупки (shop.owned)
 *   POST /api/promo {code}          → {ok, boxes, coins, skin, owned}   · лимит promo на игрока
 *   POST /api/media (JPEG/PNG/WebM/MP4, до 8 МБ) → {id, ext, path}       · лимит media на игрока
 * Отдача файлов GET /api/media/<id>.<ext> — не JSON, она в server/index.mjs.
 */
import { HttpError, readJson } from '../http.mjs';
import { TOO_MANY_TRIES } from '../router.mjs';

export function shopRoutes({ auth, limits, shop, promos, media }) {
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
  ];
}
