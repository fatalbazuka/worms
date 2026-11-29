/**
 * Вызов на бой карточкой: «@бот» в любом чате (inline_query) и карточка для
 * WebApp.shareMessage (prepareChallenge, POST /api/challenge).
 *
 * Карточка ведёт ссылкой в мини-приложение: t.me/бот/ИМЯ?startapp=…
 *   • duel_<КОД> — дуэль по переписке, где первым ходит принявший;
 *   • ZW…        — комната башни: кто нажал первым, тот и хозяин; кто
 *                  позвал — запоминается (bot/rooms.mjs), чтобы постучать.
 * Новичку, пришедшему по такой ссылке, положена коробка (auth.mjs, shop.referral).
 *
 * Язык инлайн-карточки определяется не так, как в чате с ботом (enOf):
 * английская — только при language_code на «en». Известное расхождение.
 */
import { randomInt } from 'node:crypto';
import { CODE_ABC, TOWER_PREFIX } from '../lib/rooms.js';

/**
 * @param {object} o
 * @param {() => string} o.username имя бота (известно после setup)
 * @param {() => object|null} o.duels геттер: дуэли заводятся позже бота
 * @param {{rememberRoom: Function}} o.rooms bot/rooms.mjs
 */
export function createInline({ api, players, duels, rooms, username, appName = '', log = console }) {
  /** Ссылка в мини-приложение с кодом: t.me/бот/приложение?startapp=… ('' — бот ещё не настроен). */
  function startLink(param) {
    const bot = username();
    if (!bot) return '';
    const base = appName ? `https://t.me/${bot}/${appName}` : `https://t.me/${bot}`;
    return `${base}?startapp=${encodeURIComponent(param)}`;
  }

  /** Комната башни без рейтинга — как randomRoom(true, true) в игре. */
  function towerRoom() {
    let out = TOWER_PREFIX;
    while (out.length < 6) out += CODE_ABC[randomInt(CODE_ABC.length)];
    return out;
  }

  /**
   * Дуэль-вызов по переписке для карточки из @бота: позвал и ушёл, первым
   * ходит принявший, о ходе пишет бот. Незанятый вызов у игрока один —
   * инлайн-запрос летит на каждую букву, плодить дуэли нельзя. Не вышло
   * (дуэлей уже пять) — null, и карточка зовёт в живую комнату, как раньше.
   */
  function inlineDuel(from) {
    const ds = duels();
    if (!ds || !from?.id) return null;
    const me = players.byTg(from.id) ?? players.upsertTg(from);
    if (!me || me.banned_at) return null;
    const r = ds.create(me, { link: true, theyFirst: true });
    return r.duel?.code ?? null;
  }

  /**
   * @бот в любом чате: карточка «вызов на дуэль» — дуэль по переписке, где
   * первым ходит принявший (inlineDuel). Если дуэль не завести — кнопка
   * ведёт в комнату башни. Карточка одна: вторая («позвать в Smiles»)
   * путала, а новичку по ссылке на партию коробка и так положена.
   */
  async function onInline(iq) {
    const name = String(iq.from?.first_name ?? 'Друг').slice(0, 40);
    const en = /^en/i.test(String(iq.from?.language_code ?? '')) && !/^ru|^uk|^be|^kk/i.test(String(iq.from?.language_code ?? ''));
    let code = null;
    try { code = startLink('x') ? inlineDuel(iq.from) : null; } catch (e) { log.warn?.('[bot] дуэль для карточки', e.message); }
    const room = code ?? towerRoom();
    const duel = startLink(code ? `duel_${code}` : room);
    if (!duel) return api.call('answerInlineQuery', { inline_query_id: iq.id, results: [], cache_time: 0 });
    if (!code) rooms.rememberRoom(room, iq.from?.id, name);
    const t = en ? {
      duelTitle: '⚔️ Duel', duelDesc: code ? 'Take turns: they move first, you answer whenever' : 'A tower duel — tap to fight',
      duelText: code ? `⚔️ ${name} challenges you to a duel in Smiles!
Take turns whenever it suits you — your move first. The bot will ping when it's your turn again.`
        : `⚔️ ${name} challenges you to a duel in Smiles!
Tower, grappling hook, slingshot and smileys. Tap the button — you both land in the same battle.`,
      duelBtn: '⚔️ Make my move',
    } : {
      duelTitle: '⚔️ Дуэль', duelDesc: code ? 'Ходите по очереди: он первым, ты — когда удобно' : 'Бой на башне — жми и в бой',
      duelText: code ? `⚔️ ${name} зовёт тебя на дуэль в Smiles!
Ходите по очереди, когда удобно, — твой ход первый. Бот напишет, когда снова твой ход.`
        : `⚔️ ${name} вызывает на дуэль в Smiles!
Башня, трос, рогатка и смайлики. Жми кнопку — окажетесь в одном бою.`,
      duelBtn: '⚔️ Сделать ход',
    };
    return api.call('answerInlineQuery', {
      inline_query_id: iq.id,
      cache_time: 0,
      is_personal: true,
      results: [
        {
          type: 'article', id: `duel-${room}`.slice(0, 64), title: t.duelTitle, description: t.duelDesc,
          input_message_content: { message_text: t.duelText },
          reply_markup: { inline_keyboard: [[{ text: t.duelBtn, url: duel }]] },
        },
      ],
    });
  }

  /**
   * Вызов на бой карточкой: сообщение с кнопкой «Принять вызов», которое
   * игра покажет родным окном Telegram «поделиться» (WebApp.shareMessage).
   * Кнопка — ссылка link в мини-приложение сразу в комнату вызвавшего.
   * @returns {Promise<string|null>} id подготовленного сообщения
   */
  async function prepareChallenge(player, room, link, { duel = false } = {}) {
    if (!player?.tg_id) return null;
    if (!duel) rooms.rememberRoom(room, player.tg_id, player.name);
    const res = await api.call('savePreparedInlineMessage', {
      user_id: Number(player.tg_id),
      result: {
        type: 'article',
        id: `${duel ? 'dl' : 'ch'}-${room}`.slice(0, 64),
        title: duel ? 'Дуэль ⚔️' : 'Вызов на бой ⚔️',
        description: duel ? `${player.name} зовёт на дуэль` : `${player.name} зовёт на башню`,
        input_message_content: {
          message_text: duel
            ? `⚔️ ${player.name} зовёт тебя на дуэль в Smiles!\n`
              + 'Ходите по очереди, когда удобно, — твой ход первый. Бот напишет, когда ответят.'
            : `⚔️ ${player.name} вызывает тебя на бой в Smiles!\n`
              + 'Башня, тросы, рогатка и смайлики. Жми кнопку — и сразу в бой.',
        },
        reply_markup: { inline_keyboard: [[{ text: duel ? '⚔️ Сделать ход' : '⚔️ Принять вызов', url: link }]] },
      },
      allow_user_chats: true,
      allow_group_chats: true,
    });
    return res?.id ?? null;
  }

  return { onInline, prepareChallenge };
}
