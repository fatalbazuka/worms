/**
 * «Друг зашёл — заходи»: кто позвал в комнату башни и как ему постучать.
 *
 * Вызов в комнату (карточка в чат, @бот, вызов друга через бота)
 * запоминается в таблице room_owner: комната → Telegram ID и имя
 * позвавшего. Друг открыл комнату, а позвавшего там нет — игра шлёт
 * POST /api/room/knock, и бот пишет позвавшему с кнопкой в ту же комнату.
 * Раньше друг, пришедший через час, играл сам с собой и уходил — позвавший
 * так и не узнавал, что вызов приняли.
 */
import { isTowerCode } from '../lib/rooms.js';

const ROOM_TTL = 7 * 24 * 3600_000;   // сколько помним, чья комната
const KNOCK_GAP = 10 * 60_000;        // не чаще раза в 10 минут на комнату

export function createRoomOwners({ db, send, playButton, publicUrl = '', now = () => Date.now() }) {
  const q = {
    ownerSet: db.prepare(`insert into room_owner (room, tg_id, name, created_at) values (?, ?, ?, ?)
                          on conflict (room) do update set tg_id = excluded.tg_id, name = excluded.name,
                          created_at = excluded.created_at, knocked_at = null`),
    owner: db.prepare('select * from room_owner where room = ?'),
    ownerKnocked: db.prepare('update room_owner set knocked_at = ? where room = ?'),
    ownerPrune: db.prepare('delete from room_owner where created_at < ?'),
  };

  /** Запомнить, кто позвал в комнату (заодно стереть старые записи). */
  function rememberRoom(room, tgId, name) {
    if (!tgId || !isTowerCode(room)) return;
    const t = now();
    q.ownerSet.run(room, Number(tgId), String(name ?? '').slice(0, 40) || 'Друг', t);
    q.ownerPrune.run(t - ROOM_TTL);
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
    const ok = publicUrl && await send(o.tg_id, `⚔️ ${me.name} принял твой вызов и ждёт в бою!\n`
      + 'Жми кнопку — и сразу в бой.', playButton('⚔️ В бой', `?room=${room}`)).catch(() => null);
    if (!ok) { q.ownerKnocked.run(null, room); return { sent: false, reason: 'failed', owner: o.name }; }
    return { sent: true, owner: o.name };
  }

  return { rememberRoom, knockRoom };
}
