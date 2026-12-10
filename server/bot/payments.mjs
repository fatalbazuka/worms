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
 * Донат даёт титул «Меценат» (PATRON_TITLE, players.addTitle — один раз
 * на игрока) и благодарность с упоминанием титула.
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
 *
 * Оплата прошла, выдача сорвалась (миграция 34). Звёзды при сбое сами НЕ
 * возвращаются — оплаченное выдаётся, пока не выйдет:
 *   1. платёж пишется первым (insert or ignore по charge_id — повтор от
 *      Telegram ничего не дублирует) с delivery = 'pending'. Не записался
 *      (сбой базы) — платёж помнится в памяти (unsaved) и пишется снова на
 *      тике; админу — строка сразу. Telegram вебхук не повторит (ответ 200:
 *      иначе одно битое обновление держало бы очередь бота);
 *   2. выдача (grant): взнос — запись в турнир, скин/коробки — сама строка
 *      payment (её считает shop.owned), «поддержать» — спасибо. Бросила —
 *      delivery_tries + 1, админу строка о сбое (один раз), повтор на тике
 *      (tick, не чаще RETRY_MS); вышло после сбоя — админу «выдано». Выдать
 *      нельзя по сути (товара больше нет; после сбоя места в турнире уже нет)
 *      — delivery = 'manual', админу: решить руками (/refund).
 * Единственный автоматический возврат — прежний: при первой попытке места в
 * турнире закончились, пока шла оплата (это правило турнира, не сбой).
 * Одну выдачу два раза не начинаем (busy): тик не трогает платёж, который
 * сейчас выдаёт onPaid.
 */
import { shopItem } from '../shop.mjs';
import { enOf } from '../lib/lang.js';

export const DONATE_AMOUNTS = [10, 50, 100];
/** Титул за любой донат (players.addTitle — один раз на игрока); перевод — src/i18n/en.js. */
export const PATRON_TITLE = 'Меценат';
/** Сколько помним одобренную, но ещё не пришедшую оплату скина, мс. */
export const PAYING_MS = 2 * 60_000;
/** Не чаще этого повторяем сорвавшуюся выдачу, мс. */
export const RETRY_MS = 60_000;

/**
 * @param {object} o
 * @param {(chatId, text, markup?) => Promise<any>} o.send сообщение в чат (bot.mjs)
 * @param {(text?, params?) => object|undefined} o.playButton кнопка «в игру» (bot.mjs)
 * @param {{owned: (playerId: string) => {skins: string[]}}|null} o.shop что у игрока уже есть (server/shop.mjs)
 */
export function createPayments({ db, api, players, tournaments, send, playButton, shop = null, now = () => Date.now(),
  notifyAdmins = async () => {}, log = console }) {
  const q = {
    payAdd: db.prepare(`insert or ignore into payment (charge_id, player_id, tg_id, amount, purpose, ref, created_at, delivery)
                        values (?, ?, ?, ?, ?, ?, ?, 'pending')`),
    payDone: db.prepare("update payment set delivery = 'done', delivery_at = ? where charge_id = ? and delivery = 'pending'"),
    payFail: db.prepare(`update payment set delivery_tries = delivery_tries + 1, delivery_error = ?, delivery_at = ?
                         where charge_id = ?`),
    payManual: db.prepare("update payment set delivery = 'manual', delivery_error = ?, delivery_at = ? where charge_id = ?"),
    payPending: db.prepare(`select * from payment where delivery = 'pending' and refunded_at is null
                              and (delivery_at is null or delivery_at <= ?) order by created_at limit 20`),
    pay: db.prepare('select * from payment where charge_id = ?'),
    payRefunded: db.prepare('update payment set refunded_at = ? where charge_id = ?'),
    payTotal: db.prepare('select coalesce(sum(amount), 0) as s, count(*) as n from payment where refunded_at is null'),
  };
  /** «игрок:товар» → {id, at}: скин одобрен к оплате, successful_payment ещё не пришёл (см. шапку). */
  const paying = new Map();
  /** charge_id → платёж, который не удалось записать в базу (см. шапку, п. 1). */
  const unsaved = new Map();
  /** charge_id, которые сейчас выдаются: второй раз ту же выдачу не начинаем. */
  const busy = new Set();
  const alert = (text) => { try { Promise.resolve(notifyAdmins(text)).catch(() => {}); } catch { /* оповещение — не повод */ } };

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
      description: `Спасибо! Звёзды идут на сервер и развитие игры. В благодарность — титул «${PATRON_TITLE}».`,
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

  /** Платёж строкой для админа. */
  function payLine(p) {
    const who = players.byId(p.player_id ?? p.playerId);
    return `${who?.name ?? 'игрок'} (${p.player_id ?? p.playerId}), ${p.amount} ⭐, ${p.purpose}:${p.ref}, платёж ${p.charge_id ?? p.chargeId}`;
  }

  /** Записать платёж. @returns {boolean} новый (не повтор) */
  function record(r) {
    return q.payAdd.run(r.chargeId, r.playerId, r.tgId, r.amount, r.purpose, r.ref, now()).changes > 0;
  }

  /**
   * Выдать оплаченное p (строка payment). first — первая попытка, сразу после
   * оплаты. Бросает — сбой (повторим); {manual} — выдать нельзя.
   * @returns {Promise<{text?: string, markup?: object, manual?: string}>}
   */
  async function grant(p, first) {
    if (p.purpose === 'tour') {
      const tid = Number(p.ref);
      const t = tournaments.byId(tid);
      const ok = { text: `✅ Взнос принят — ты в турнире «${t?.name}».`, markup: playButton('🏆 Открыть турнир', `?tour=${p.ref}`) };
      if (tournaments.entered?.(tid, p.player_id)) return ok;          // прошлая попытка успела записать
      if (tournaments.addPaid(tid, p.player_id, p.charge_id)) return ok;
      if (!first) return { manual: 'места в турнире уже нет (выдача сорвалась раньше)' };
      await refund(p.charge_id);
      return { text: 'Места в турнире закончились, пока шла оплата. Звёзды вернутся на счёт.' };
    }
    if (p.purpose === 'shop') {
      if (!shopItem(p.ref)) return { manual: 'такого товара больше нет' };
      return { text: '✅ Покупка прошла! Открой игру — она уже в твоём профиле.', markup: playButton() };
    }
    if (p.purpose === 'donate') {
      // Титул — один на игрока: повтор выдачи (тик) и второй донат его не дублируют
      const fresh = players.addTitle?.(p.player_id, PATRON_TITLE) ?? false;
      const en = enOf(players.byId(p.player_id));
      const thanks = en ? `💛 Thanks for ${p.amount} ⭐! It really helps the game.`
        : `💛 Спасибо за ${p.amount} ⭐! Это правда помогает игре.`;
      const title = fresh
        ? (en ? '🏅 You now hold the “Patron” title — it is in your profile.'
          : `🏅 Тебе титул «${PATRON_TITLE}» — он уже в твоём кабинете.`)
        : (en ? '🏅 The “Patron” title is already yours — thank you for supporting us again!'
          : `🏅 Титул «${PATRON_TITLE}» уже твой — спасибо, что снова поддержал!`);
      return { text: `${thanks}\n${title}` };
    }
    return { manual: 'неизвестная покупка' };
  }

  /** Одна попытка выдачи платежа p. @returns {Promise<boolean>} выдано */
  async function deliver(p, first = false) {
    if (busy.has(p.charge_id)) return false;
    busy.add(p.charge_id);
    try {
      let out;
      try {
        out = await grant(p, first);
      } catch (e) {
        q.payFail.run(String(e?.message ?? e).slice(0, 200), now(), p.charge_id);
        log.error?.('[payments] выдача сорвалась', p.charge_id, e);
        if (!p.delivery_tries) {
          alert(`⚠️ Оплата прошла, выдача сорвалась: ${payLine(p)}. Ошибка: ${String(e?.message ?? e).slice(0, 200)}. `
            + 'Повторяю сам, звёзды не возвращаю.');
        }
        return false;
      }
      if (out.manual) {
        q.payManual.run(out.manual, now(), p.charge_id);
        alert(`⚠️ Оплата прошла, а выдать нельзя: ${payLine(p)} — ${out.manual}. Реши руками: /refund ${p.charge_id}`);
        return false;
      }
      q.payDone.run(now(), p.charge_id);
      if (p.delivery_tries) alert(`✅ Выдано после сбоя (попыток: ${p.delivery_tries + 1}): ${payLine(p)}.`);
      if (out.text) await send(p.tg_id, out.text, out.markup);
      return true;
    } finally {
      busy.delete(p.charge_id);
    }
  }

  /** successful_payment: записать платёж (один раз), потом выдать покупку. */
  async function onPaid(msg) {
    const sp = msg.successful_payment;
    const { purpose, ref, playerId } = parsePayload(sp.invoice_payload);
    const chargeId = sp.telegram_payment_charge_id;
    if (purpose === 'shop') paying.delete(`${playerId}:${ref}`);
    const r = { chargeId, playerId, tgId: msg.from.id, amount: sp.total_amount, purpose, ref };
    let fresh;
    try {
      fresh = record(r);
    } catch (e) {
      unsaved.set(chargeId, r);
      log.error?.('[payments] платёж не записан', chargeId, e);
      alert(`⚠️ Оплата прошла, но не записалась в базу: ${payLine(r)}. Ошибка: ${String(e?.message ?? e).slice(0, 200)}. `
        + 'Повторяю сам, звёзды не возвращаю.');
      return;
    }
    if (!fresh) return;                                   // Telegram прислал повтор
    await deliver(q.pay.get(chargeId), true);
  }

  let ticking = false;
  /**
   * Раз в полминуты (ticker.mjs): записать платежи, которые не записались, и
   * выдать то, что ждёт выдачи (не чаще RETRY_MS на платёж).
   * @returns {Promise<number>} сколько выдано
   */
  async function tick() {
    if (ticking) return 0;
    ticking = true;
    let n = 0;
    try {
      for (const [chargeId, r] of unsaved) {
        try { record(r); } catch { continue; }
        unsaved.delete(chargeId);
        alert(`✅ Платёж записан после сбоя: ${payLine(r)}.`);
      }
      for (const p of q.payPending.all(now() - RETRY_MS)) {
        if (await deliver(p, false)) n++;
      }
    } finally {
      ticking = false;
    }
    return n;
  }

  /** Сколько платежей и звёзд без возвратов (/stars). */
  function totals() { return q.payTotal.get(); }

  return { donateInvoice, tourInvoice, shopInvoice, refund, onPreCheckout, onPaid, totals, tick };
}
