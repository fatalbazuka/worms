/**
 * «Друг зашёл — заходи»: кто позвал в комнату башни и как ему постучать.
 *
 * Вызов в комнату (карточка в чат, @бот, вызов друга через бота)
 * запоминается в таблице room_owner: комната → Telegram ID и имя
 * позвавшего. Друг открыл комнату, а позвавшего там нет — игра шлёт
 * POST /api/room/knock, и бот пишет позвавшему с кнопкой в ту же комнату.
 * Раньше друг, пришедший через час, играл сам с собой и уходил — позвавший
 * так и не узнавал, что вызов приняли.
 *
 * Та же таблица — для приведённых друзей (server/auth.mjs → shop.referral):
 * новичок пришёл по ссылке на комнату башни (startapp=ZW…) или «Лобби»
 * (startapp=party_ZP…) — подарок тому, кто в неё звал (hostOf). «Лобби»
 * живёт без сервера (net/party.js), поэтому её код клиент присылает сам,
 * когда делится ссылкой (claimParty, POST /api/room/own): кто первым
 * поделился, тот и хозяин, чужую запись не перезаписать.
 */
import { isTowerCode, isPartyCode } from '../lib/rooms.js';

const ROOM_TTL = 7 * 24 * 3600_000;   // сколько помним, чья комната
const KNOCK_GAP = 10 * 60_000;        // не чаще раза в 10 минут на комнату

export function createRoomOwners({ db, send, playButton, publicUrl = '', now = () => Date.now(), enOfTg = () => false }) {
  const q = {
    ownerSet: db.prepare(`insert into room_owner (room, tg_id, name, created_at) values (?, ?, ?, ?)
                          on conflict (room) do update set tg_id = excluded.tg_id, name = excluded.name,
                          created_at = excluded.created_at, knocked_at = null`),
    owner: db.prepare('select * from room_owner where room = ?'),
    ownerKnocked: db.prepare('update room_owner set knocked_at = ? where room = ?'),
    ownerPrune: db.prepare('delete from room_owner where created_at < ?'),
    // «Лобби»: первая запись остаётся, пока не устарела (ROOM_TTL)
    partySet: db.prepare(`insert into room_owner (room, tg_id, name, created_at) values ($room, $tg, $name, $t)
                          on conflict (room) do update set tg_id = excluded.tg_id, name = excluded.name,
                          created_at = excluded.created_at, knocked_at = null
                          where room_owner.created_at < $old`),
  };

  /** Запомнить, кто позвал в комнату (заодно стереть старые записи). */
  function rememberRoom(room, tgId, name) {
    if (!tgId || !isTowerCode(room)) return;
    const t = now();
    q.ownerSet.run(room, Number(tgId), String(name ?? '').slice(0, 40) || 'Друг', t);
    q.ownerPrune.run(t - ROOM_TTL);
  }

  /**
   * Код «Лобби», которым делится игрок с Telegram: запомнить его хозяином,
   * если у комнаты ещё нет свежего хозяина.
   * @returns {boolean} хозяин — он (записали сейчас или раньше)
   */
  function claimParty(room, tgId, name) {
    if (!tgId || !isPartyCode(room)) return false;
    const t = now();
    q.partySet.run({ room, tg: Number(tgId), name: String(name ?? '').slice(0, 40) || 'Друг', t, old: t - ROOM_TTL });
    q.ownerPrune.run(t - ROOM_TTL);
    return String(q.owner.get(room)?.tg_id) === String(tgId);
  }

  /**
   * Кто звал по ссылке с этим start_param: «ZW…» — комната башни,
   * «party_ZP…» — «Лобби». Telegram ID хозяина или null.
   */
  function hostOf(startParam) {
    const s = String(startParam ?? '');
    const room = isTowerCode(s) ? s : /^party_(ZP[A-Z0-9]{5})$/.exec(s)?.[1];
    if (!room) return null;
    const o = q.owner.get(room);
    return o && now() - o.created_at <= ROOM_TTL ? o.tg_id : null;
  }

  /**
   * Друг (me) сидит в комнате вызова, а позвавшего нет: пишем позвавшему.
   * @returns {Promise<{sent: boolean, reason?: 'unknown'|'own'|'limit'|'failed', owner?: string}>}
   */
  async function knockRoom(me, room) {
    const o = q.owner.get(room);
    if (!o || now() - o.created_at > ROOM_TTL) return { sent: false, reason: 'unknown' };
    if (String(o.tg_id) === String(me.tg_id ?? '')) return { sent: false, reason: 'own', owner: o.name };
    if (o.knocked_at && now() - o.knocked_at < KNOCK_GAP) return { sent: false, reason: 'limit', owner: o.name };
    q.ownerKnocked.run(now(), room);
    const en = enOfTg(o.tg_id);
    const ok = publicUrl && await send(o.tg_id, en ? `⚔️ ${me.name} accepted your challenge and is waiting in battle!\nTap the button and jump in.`
      : `⚔️ ${me.name} принял твой вызов и ждёт в бою!\nЖми кнопку — и сразу в бой.`,
    playButton(en ? '⚔️ To battle' : '⚔️ В бой', `?room=${room}`)).catch(() => null);
    if (!ok) { q.ownerKnocked.run(null, room); return { sent: false, reason: 'failed', owner: o.name }; }
    return { sent: true, owner: o.name };
  }

  return { rememberRoom, knockRoom, claimParty, hostOf };
}
