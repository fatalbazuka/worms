/**
 * Маршруты: магазин и звёзды, промокоды, загрузка картинок и клипов.
 *
 *   GET  /api/shop                  → {items, skinStars, owned, stars}  товары и что положено (shop.owned)
 *   POST /api/shop/buy {item}       → {invoice}   box1 | box5 | skin-<id>; купленный скин второй раз — 409 · лимит tg
 *   POST /api/stars/donate {amount} → {invoice}   10 | 50 | 100 ⭐ (bot/payments.mjs DONATE_AMOUNTS) · лимит tg
 *   POST /api/promo {code}          → {ok, boxes, coins, skin, owned}   · лимит promo на игрока
 *   POST /api/media (JPEG/PNG/WebM/MP4, до 8 МБ) → {id, ext, path}       · лимит media на игрока
 * Отдача файлов GET /api/media/<id>.<ext> — не JSON, она в server/index.mjs.
 */
import { HttpError, readJson } from '../http.mjs';
import { TOO_MANY_TRIES, TOO_OFTEN } from '../router.mjs';
import { SHOP, SKIN_STARS, shopItem } from '../shop.mjs';

export function shopRoutes({ auth, limits, shop, promos, media, bot, api }) {
  return [
    { method: 'GET', path: '/api/shop', run: ({ req }) => {
      const me = auth.me(req);
      return { items: SHOP, skinStars: SKIN_STARS, owned: shop.owned(me.id), stars: api.enabled };
    } },
    { method: 'POST', path: '/api/shop/buy', run: async ({ req }) => {
      const me = auth.me(req);
      limits.check('tg', me.id, TOO_OFTEN);
      const it = shopItem((await readJson(req)).item);
      if (!it) throw new HttpError(400, 'нет такого товара');
      // Скин, уже купленный за звёзды, второй раз не продаём
      if (it.kind === 'skin' && shop.owned(me.id).skins.includes(it.skin)) {
        throw new HttpError(409, 'этот скин уже куплен');
      }
      const link = await bot.shopInvoice(me, it);
      if (!link) throw new HttpError(503, 'оплата звёздами сейчас недоступна');
      return { invoice: link };
    } },
    { method: 'POST', path: '/api/stars/donate', run: async ({ req }) => {
      const me = auth.me(req);
      limits.check('tg', me.id, TOO_OFTEN);
      const link = await bot.donateInvoice(me, Number((await readJson(req)).amount));
      if (!link) throw new HttpError(400, 'оплата звёздами недоступна или неизвестная сумма');
      return { invoice: link };
    } },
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
