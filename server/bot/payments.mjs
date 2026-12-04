/**
 * Звёзды (валюта XTR): счета, проверка перед списанием, зачисление, возврат.
 *
 * Счёт создаёт сервер (createInvoiceLink), мини-приложение открывает его
 * родным окном Telegram. Перед списанием Telegram спрашивает бота
 * (pre_checkout_query) — onPreCheckout проверяет, что покупка ещё возможна
 * (в турнире есть место, цена та же); после списания приходит
 * successful_payment — onPaid пишет платёж и выдаёт покупку. Вернуть звёзды
 * можно (refundStarPayment), раздать игрокам как приз — нет: такого метода
 * у ботов нет.
 *
 * Полезная нагрузка счёта: «purpose:ref:playerId», не длиннее 128 байт —
 *   donate:<сумма>:<игрок> · tour:<турнир>:<игрок> · shop:<товар>:<игрок>.
 * В ref двоеточия быть не может. Формат не менять: уже выписанные счета
 * перестанут разбираться.
 *
 * Покупка в магазине выдаётся неявно: строка payment(purpose='shop') — её
 * считает shop.owned(). onPaid идемпотентен за счёт ключа payment.charge_id:
 * повтор от Telegram ничего не выдаёт второй раз. Ссылка на счёт
 * многоразовая, поэтому скин, который у игрока уже есть (куплен или
 * подарен), onPreCheckout второй раз оплатить не даёт — как и
 * POST /api/shop/buy.
 *
 * Окно между pre_checkout и successful_payment: скин ещё не «есть», а
 * списание уже одобрено. Второй счёт на тот же скин (вторая вкладка, двойное
 * нажатие, та же многоразовая ссылка), одобренный в это окно, списал бы
 * звёзды второй раз и ничего не дал. Поэтому одобренная покупка скина
 * помнится (paying, в памяти, PAYING_MS) до своего successful_payment, и
 * другой pre_checkout на тот же скин того же игрока в это время отклоняется.
 * Повтор того же pre_checkout (тот же id) — не второй счёт. После
 * перезапуска сервера память пуста — окно снова открыто, но это секунды.
 */
import { shopItem } from '../shop.mjs';

export const DONATE_AMOUNTS = [10, 50, 100];
/** Сколько помним одобренную, но ещё не пришедшую оплату скина, мс. */
export const PAYING_MS = 2 * 60_000;

/**
 * @param {object} o
 * @param {(chatId, text, markup?) => Promise<any>} o.send сообщение в чат (bot.mjs)
 * @param {(text?, params?) => object|undefined} o.playButton кнопка «в игру» (bot.mjs)
 * @param {{owned: (playerId: string) => {skins: string[]}}|null} o.shop что у игрока уже есть (server/shop.mjs)
 */
export function createPayments({ db, api, players, tournaments, send, playButton, shop = null, now = () => Date.now() }) {
  const q = {
    payAdd: db.prepare(`insert or ignore into payment (charge_id, player_id, tg_id, amount, purpose, ref, created_at)
                        values (?, ?, ?, ?, ?, ?, ?)`),
    pay: db.prepare('select * from payment where charge_id = ?'),
    payRefunded: db.prepare('update payment set refunded_at = ? where charge_id = ?'),
    payTotal: db.prepare('select coalesce(sum(amount), 0) as s, count(*) as n from payment where refunded_at is null'),
  };
  /** «игрок:товар» → {id, at}: скин одобрен к оплате, successful_payment ещё не пришёл (см. шапку). */
  const paying = new Map();

  async function invoice({ purpose, ref, player, amount, title, description }) {
    return api.call('createInvoiceLink', {
      title, description,
      payload: `${purpose}:${ref}:${player.id}`.slice(0, 128),
      currency: 'XTR',
      prices: [{ label: title, amount }],
    });
  }

  /** Счёт «поддержать игру». @returns {Promise<string|null>|null} ссылка; null — неизвестная сумма */
  function donateInvoice(player, amount) {
    if (!DONATE_AMOUNTS.includes(amount)) return null;
    return invoice({
      purpose: 'donate', ref: String(amount), player, amount,
      title: `Поддержать игру — ${amount} ⭐`,
      description: 'Спасибо! Звёзды идут на сервер и развитие игры.',
    });
  }

  /** Счёт на взнос турнира t. */
  function tourInvoice(player, t) {
    return invoice({
      purpose: 'tour', ref: String(t.id), player, amount: t.fee,
      title: `Взнос: ${t.name}`,
      description: `Участие в турнире «${t.name}» (${t.size} мест).`,
    });
  }

  /** Счёт на товар магазина (shopItem). */
  function shopInvoice(player, item) {
    return invoice({
      purpose: 'shop', ref: item.id, player, amount: item.stars,
      title: item.title,
      description: item.kind === 'skin'
        ? 'Скин бойца навсегда. Только внешность — на бой не влияет.'
        : 'Внутри — случайный скин, которого у тебя ещё нет. На бой не влияет.',
    });
  }

  function parsePayload(s) {
    const [purpose, ref, playerId] = String(s ?? '').split(':');
    return { purpose, ref, playerId };
  }

  /** Вернуть платёж звёздами. @returns {Promise<boolean>} вернули (или уже было возвращено) */
  async function refund(chargeId) {
    // «/refund» без номера: undefined node:sqlite не привяжет — ответ «не вышло», а не тишина
    const p = chargeId ? q.pay.get(String(chargeId)) : null;
    if (!p) return false;
    if (p.refunded_at) return true;
    const ok = await api.call('refundStarPayment', { user_id: p.tg_id, telegram_payment_charge_id: chargeId });
    if (ok) q.payRefunded.run(now(), chargeId);
    return Boolean(ok);
  }

  /** pre_checkout_query: можно ли ещё купить. Ответ Telegram — обязательно, иначе счёт повиснет. */
  async function onPreCheckout(pq) {
    const { purpose, ref, playerId } = parsePayload(pq.invoice_payload);
    const p = players.byId(playerId);
    let error = null;
    if (!p || Number(p.tg_id) !== Number(pq.from.id)) error = 'Счёт выписан на другого игрока.';
    else if (purpose === 'tour') {
      const t = tournaments.byId(Number(ref));
      error = tournaments.joinProblem(Number(ref), playerId);
      if (!error && t.fee !== pq.total_amount) error = 'Взнос изменился — открой турнир заново.';
    } else if (purpose === 'donate') {
      if (!DONATE_AMOUNTS.includes(pq.total_amount)) error = 'Неизвестная сумма.';
    } else if (purpose === 'shop') {
      const it = shopItem(ref);
      if (!it) error = 'Такого товара больше нет.';
      else if (it.stars !== pq.total_amount) error = 'Цена изменилась — открой магазин заново.';
      else if (it.kind === 'skin' && shop?.owned(p.id).skins.includes(it.skin)) error = 'Этот скин у тебя уже есть.';
      else if (it.kind === 'skin') {
        const key = `${p.id}:${it.id}`;
        const was = paying.get(key);
        if (was && was.id !== pq.id && now() - was.at < PAYING_MS) error = 'Этот скин у тебя уже есть.';
        else {
          // Брошенные оплаты (successful_payment так и не пришёл) не копятся
          for (const [k, v] of paying) if (now() - v.at >= PAYING_MS) paying.delete(k);
          paying.set(key, { id: pq.id, at: now() });
        }
      }
    } else error = 'Неизвестная покупка.';
    await api.call('answerPreCheckoutQuery', error
      ? { pre_checkout_query_id: pq.id, ok: false, error_message: error }
      : { pre_checkout_query_id: pq.id, ok: true });
  }

  /** successful_payment: записать платёж (один раз) и выдать покупку. */
  async function onPaid(msg) {
    const sp = msg.successful_payment;
    const { purpose, ref, playerId } = parsePayload(sp.invoice_payload);
    const chargeId = sp.telegram_payment_charge_id;
    const fresh = q.payAdd.run(chargeId, playerId, msg.from.id, sp.total_amount, purpose, ref, now()).changes > 0;
    if (purpose === 'shop') paying.delete(`${playerId}:${ref}`);
    if (!fresh) return;                                   // Telegram прислал повтор
    if (purpose === 'tour') {
      const t = tournaments.byId(Number(ref));
      if (tournaments.addPaid(Number(ref), playerId, chargeId)) {
        await send(msg.chat.id, `✅ Взнос принят — ты в турнире «${t?.name}».`, playButton('🏆 Открыть турнир', `?tour=${ref}`));
      } else {
        await refund(chargeId);
        await send(msg.chat.id, 'Места в турнире закончились, пока шла оплата. Звёзды вернутся на счёт.');
      }
    } else if (purpose === 'shop') {
      await send(msg.chat.id, '✅ Покупка прошла! Открой игру — она уже в твоём профиле.', playButton());
    } else {
      await send(msg.chat.id, `💛 Спасибо за ${sp.total_amount} ⭐! Это правда помогает игре.`);
    }
  }

  /** Сколько платежей и звёзд без возвратов (/stars). */
  function totals() { return q.payTotal.get(); }

  return { donateInvoice, tourInvoice, shopInvoice, refund, onPreCheckout, onPaid, totals };
}
