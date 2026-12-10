/**
 * Маршруты: друзья и вызовы на бой в комнату башни.
 *
 *   GET  /api/friends                       → {friends, place, total, known}  топ друзей (server/friends.mjs)
 *   POST /api/friends/challenge {id, room}  → {sent, reason?}  вызов другу через бота; sent=false — звать карточкой
 *   POST /api/room/knock {room}             → {sent, reason?, owner?}  «друг зашёл — заходи» позвавшему · лимит duel
 *   POST /api/room/own {room}               → {own}  делюсь ссылкой на «Лобби» (ZP…): я её хозяин — новичок по ней
 *                                              засчитается мне приведённым другом (bot/rooms.mjs claimParty) · лимит tg
 *   POST /api/challenge {room|duel, link}   → {id}   карточка «вызов на бой» для WebApp.shareMessage · лимит tg
 * Комната — только башня (ZW…, lib/rooms.js isTowerCode), как у карточки вызова.
 */
import { HttpError, readJson } from '../http.mjs';
import { TOO_OFTEN } from '../router.mjs';
import { isTowerCode, isPartyCode } from '../lib/rooms.js';

export function socialRoutes({ auth, limits, friends, duels, bot }) {
  const towerCode = (room) => {
    const code = String(room ?? '').toUpperCase();
    if (!isTowerCode(code)) throw new HttpError(400, 'не та комната');
    return code;
  };
  return [
    { method: 'GET', path: '/api/friends', run: ({ req }) => friends.list(auth.me(req).id) },
    { method: 'POST', path: '/api/friends/challenge', run: async ({ req }) => {
      const me = auth.me(req);
      const { id, room } = await readJson(req);
      const code = towerCode(room);
      const r = await friends.challenge(me, String(id ?? ''), code);
      if (r.error) throw new HttpError(403, r.error);
      return r;
    } },
    { method: 'POST', path: '/api/room/knock', run: async ({ req }) => {
      const me = auth.me(req);
      limits.check('duel', me.id, TOO_OFTEN);
      const code = towerCode((await readJson(req)).room);
      return bot.knockRoom(me, code);
    } },
    { method: 'POST', path: '/api/room/own', run: async ({ req }) => {
      const me = auth.me(req);
      limits.check('tg', me.id, TOO_OFTEN);
      const code = String((await readJson(req)).room ?? '').toUpperCase();
      if (!isPartyCode(code)) throw new HttpError(400, 'не та комната');
      return { own: me.tg_id ? Boolean(bot.claimParty(code, me.tg_id, me.name)) : false };
    } },
    { method: 'POST', path: '/api/challenge', run: async ({ req }) => {
      const me = auth.me(req);
      limits.check('tg', me.id, TOO_OFTEN);
      const { room, duel, link } = await readJson(req);
      // Комната башни с другом или своя дуэль-вызов, ссылка — на неё же
      const code = String(duel ?? room ?? '').toUpperCase();
      let turnMs = null;
      if (duel != null) {
        const d = duels.byCode(code);
        if (!d || d.p1 !== me.id || d.status !== 'open') throw new HttpError(400, 'не та дуэль');
        turnMs = d.turn_ms;                  // карточка пишет «на ход …» этой дуэли
      } else if (!isTowerCode(code)) throw new HttpError(400, 'не та комната');
      const param = duel != null ? `duel_${code}` : code;
      const url = String(link ?? '');
      if (!/^https:\/\/t\.me\/[\w/]+\?startapp=[A-Za-z0-9_-]+$/.test(url) || !url.endsWith(`startapp=${param}`)) {
        throw new HttpError(400, 'не та ссылка');
      }
      const id = await bot.prepareChallenge(me, code, url, { duel: duel != null, turnMs });
      if (!id) throw new HttpError(503, 'карточка сейчас недоступна');
      return { id };
    } },
  ];
}
