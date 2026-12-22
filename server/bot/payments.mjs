/**
 * Звёзды Telegram (XTR): продаж в игре больше нет — здесь только долги по
 * старым платежам. Счетов сервер не выписывает.
 *
 *   onPreCheckout — старая ссылка на счёт многоразовая и живёт в Telegram,
 *     поэтому любую оплату отклоняем до списания (ответить обязательно,
 *     иначе счёт повиснет).
 *   onPaid — оплата, одобренная ещё прежней версией сервера: платёж пишется
 *     (delivery = 'pending') и сразу возвращается. Не вышло — повтор на тике
 *     (tick, не чаще RETRY_MS), после MAX_TRIES — 'manual', строка админу.
 *     Не выданное прежней версией (тоже 'pending') возвращается так же.
 *   refund — вернуть платёж: взнос турнира при выходе и отмене
 *     (tournaments.mjs) и команда админа /refund.
 *
 * Таблица payment остаётся: по ней shop.owned() отдаёт уже купленное.
 * Полезная нагрузка счёта — «purpose:ref:playerId».
 */
import { enOf } from '../lib/lang.js';

/** Не чаще этого повторяем сорвавшийся возврат, мс. */
export const RETRY_MS = 60_000;
/** После стольких неудач возврат решает админ. */
export const MAX_TRIES = 10;

/**
 * @param {object} o
 * @param {(chatId, text, markup?) => Promise<any>} o.send сообщение в чат (bot.mjs)
 */
export function createPayments({ db, api, players, send, now = () => Date.now(), notifyAdmins = async () => {}, log = console }) {
  const q = {
    add: db.prepare(`insert or ignore into payment (charge_id, player_id, tg_id, amount, purpose, ref, created_at, delivery)
                     values (?, ?, ?, ?, ?, ?, ?, 'pending')`),
    fail: db.prepare('update payment set delivery_tries = delivery_tries + 1, delivery_at = ? where charge_id = ?'),
    manual: db.prepare("update payment set delivery = 'manual', delivery_at = ? where charge_id = ?"),
    pending: db.prepare(`select * from payment where delivery = 'pending' and refunded_at is null
                           and (delivery_at is null or delivery_at <= ?) order by created_at limit 20`),
    pay: db.prepare('select * from payment where charge_id = ?'),
    refunded: db.prepare('update payment set refunded_at = ? where charge_id = ?'),
  };
  /** charge_id, которые сейчас возвращаются: второй раз не начинаем. */
  const busy = new Set();
  const alert = (text) => { try { Promise.resolve(notifyAdmins(text)).catch(() => {}); } catch { /* оповещение — не повод */ } };

  /** Вернуть платёж звёздами. @returns {Promise<boolean>} вернули (или уже было возвращено) */
  async function refund(chargeId) {
    // «/refund» без номера: undefined node:sqlite не привяжет — ответ «не вышло», а не тишина
    const p = chargeId ? q.pay.get(String(chargeId)) : null;
    if (!p) return false;
    if (p.refunded_at) return true;
    const ok = await api.call('refundStarPayment', { user_id: p.tg_id, telegram_payment_charge_id: chargeId });
    if (ok) q.refunded.run(now(), chargeId);
    return Boolean(ok);
  }

  /** pre_checkout_query: продаж нет — всегда отказ, звёзды не списываются. */
  async function onPreCheckout(pq) {
    const en = enOf(players.byId(String(pq.invoice_payload ?? '').split(':')[2] ?? ''));
    await api.call('answerPreCheckoutQuery', { pre_checkout_query_id: pq.id, ok: false,
      error_message: en ? 'Stars purchases are turned off.' : 'Покупки за звёзды отключены.' });
  }

  /** Вернуть платёж p, который уже не выдаём. @returns {Promise<boolean>} вернули */
  async function giveBack(p) {
    if (busy.has(p.charge_id)) return false;
    busy.add(p.charge_id);
    try {
      let ok = false;
      try { ok = await refund(p.charge_id); } catch (e) { log.error?.('[payments] возврат сорвался', p.charge_id, e); }
      if (!ok) {
        q.fail.run(now(), p.charge_id);
        if (p.delivery_tries + 1 >= MAX_TRIES) {
          q.manual.run(now(), p.charge_id);
          alert(`⚠️ Звёзды не вернулись сами: игрок ${p.player_id}, ${p.amount} ⭐. Реши руками: /refund ${p.charge_id}`);
        }
        return false;
      }
      await send(p.tg_id, enOf(players.byId(p.player_id))
        ? 'Stars purchases are turned off — your Stars have been returned.'
        : 'Покупки за звёзды отключены — твои звёзды возвращены.');
      return true;
    } finally {
      busy.delete(p.charge_id);
    }
  }

  /** successful_payment: записать (повтор от Telegram ничего не делает) и вернуть. */
  async function onPaid(msg) {
    const sp = msg.successful_payment;
    const [purpose, ref, playerId] = String(sp.invoice_payload ?? '').split(':');
    const chargeId = sp.telegram_payment_charge_id;
    try {
      if (!q.add.run(chargeId, playerId, msg.from.id, sp.total_amount, purpose, ref ?? null, now()).changes) return;
    } catch (e) {
      log.error?.('[payments] платёж не записан', chargeId, e);
      const ok = await api.call('refundStarPayment', { user_id: msg.from.id, telegram_payment_charge_id: chargeId });
      if (!ok) alert(`⚠️ Платёж ${chargeId} (${sp.total_amount} ⭐, Telegram ID ${msg.from.id}) не записался и не вернулся — верни через Telegram.`);
      return;
    }
    await giveBack(q.pay.get(chargeId));
  }

  /** Раз в полминуты (ticker.mjs): повторить несостоявшиеся возвраты. @returns {Promise<number>} сколько вернули */
  async function tick() {
    let n = 0;
    for (const p of q.pending.all(now() - RETRY_MS)) if (await giveBack(p)) n++;
    return n;
  }

  return { refund, onPreCheckout, onPaid, tick };
}
