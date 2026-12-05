/**
 * Итог сетевого боя (POST /api/result) и история боёв игрока.
 *
 * Сервер боя не видит — верит согласным отчётам обеих сторон (соперник в
 * отчёте — публичный id или прежний, players.resolve):
 *   • комната турнира (код на «T», её знает tournaments.report) — отчёт
 *     уходит в турнир; проверяется РАНЬШЕ правила casual;
 *   • комната на «Z» (lib/rooms.js isCasualRoom) — бой без рейтинга, что бы
 *     ни прислал клиент;
 *   • иначе — бой на рейтинг (таблица match, ключ room + seed + пара
 *     игроков, миграция 35): первый отчёт открывает запись, второй — от
 *     названного в ней соперника, назвавшего первого, — закрывает.
 *     Пара в ключе — чтобы посторонний, узнавший код стола и зерно (стол
 *     виден в лобби, зерно — в открытом канале комнаты), не занял запись
 *     своим отчётом: раньше ключ был room + seed, и первый отчёт любого
 *     игрока делал настоящей паре 403 «это не ваш бой». Его запись (он и
 *     кто-то из пары) так и висит pending: закрыть её может только тот,
 *     кого он назвал, — а тот шлёт отчёт о своей паре. Согласны — Эло обоим одной
 *     транзакцией (players.rate, lib/elo.js settle), не согласны — спор
 *     (disputed, без рейтинга). Повтор того же отчёта ничего не меняет.
 * Фарм рейтинга сговором двух игроков так не закрыть — это принятая модель
 * доверия (как и в «Башне дня»).
 *
 * После засчитанного боя — onRated (createApp): «обогнал друга», лента, лиги.
 */
import { tx } from './db.mjs';
import { settle } from './lib/elo.js';
import { isCasualRoom } from './lib/rooms.js';
import { HttpError } from './http.mjs';

/**
 * @param {object} o
 * @param {(rated: {winnerId, loserId, before, after, delta}) => void} o.onRated бой засчитан на рейтинг
 */
export function createMatches({ db, players, tournaments, duels, onRated = () => {}, now = () => Date.now() }) {
  const q = {
    // Запись этого боя этой пары (в любом порядке p1/p2)
    match: db.prepare(`select * from match where room = $room and seed = $seed
                         and ((p1 = $a and p2 = $b) or (p1 = $b and p2 = $a))`),
    matchAdd: db.prepare('insert into match (room, seed, p1, p2, p1_claim, created_at) values (?, ?, ?, ?, ?, ?)'),
    matchClose: db.prepare('update match set p2_claim = ?, status = ?, delta = ?, loss = ?, settled_at = ? where id = ?'),
  };

  /**
   * Отчёт игрока me о бое: body = {room, seed, opponent, won}.
   * @returns {{status: 'pending'|'confirmed'|'disputed'|'unrated'|'tournament', delta?, reason?, player, …}}
   */
  function result(me, body) {
    const room = String(body.room ?? '').toUpperCase();
    const seed = Number(body.seed);
    const raw = String(body.opponent ?? '');
    // Соперник — публичный id или прежний tg…/u… (его шлёт соперник по сети
    // в hello.pid и выкаченные клиенты); в базу — только настоящий id.
    // Неизвестный — как раньше: дальше бой без рейтинга
    const opponent = players.resolve(raw)?.id ?? raw;
    const claim = body.won ? 'win' : 'loss';
    if (!/^[A-Z0-9]{4,16}$/.test(room) || !Number.isSafeInteger(seed)) throw new HttpError(400, 'плохая комната');
    if (!opponent || opponent === me.id) throw new HttpError(400, 'нет соперника');
    const view = () => players.view(players.byId(me.id), { self: true });

    const tour = tournaments.report(me.id, room, Boolean(body.won));
    if (tour) return { ...tour, player: view() };
    // Бой без рейтинга: режим зашит в код комнаты, клиенту здесь не верим
    if (isCasualRoom(room)) return { status: 'unrated', reason: 'casual', player: view() };
    if (!players.byId(opponent)) return { status: 'unrated', player: view() };

    let rated = null;
    const out = tx(db, () => {
      const t = now();
      const key = { room, seed, a: me.id, b: opponent };
      let m = q.match.get(key);
      if (!m) {
        q.matchAdd.run(room, seed, me.id, opponent, claim, t);
        return { status: 'pending', player: view() };
      }
      // Проигравшему — сколько он потерял на самом деле (loss: у пола 1000 меньше)
      const mine = (s) => ({ status: s, delta: m.delta == null ? undefined
        : (claim === 'win' ? m.delta : -(m.loss ?? m.delta)), player: view() });
      if (m.status !== 'pending') return mine(m.status);
      if (m.p1 === me.id) return { status: 'pending', player: view() };

      if (m.p1_claim === claim) {
        q.matchClose.run(claim, 'disputed', null, null, t, m.id);
        return { status: 'disputed', player: view() };
      }
      const winnerId = m.p1_claim === 'win' ? m.p1 : m.p2;
      const loserId = winnerId === m.p1 ? m.p2 : m.p1;
      const w = players.byId(winnerId);
      const l = players.byId(loserId);
      const s = settle(w.rating, l.rating);
      players.rate(w.id, s.winner, l.id, s.loser);
      q.matchClose.run(claim, 'confirmed', s.delta, s.loss, t, m.id);
      m = q.match.get(key);
      rated = { winnerId: w.id, loserId: l.id, before: w.rating, after: s.winner, delta: s.delta };
      return mine('confirmed');
    });
    // Победитель мог обогнать друзей — им напишет бот, ответ игроку не ждёт
    if (rated) onRated(rated);
    return out;
  }

  /** Последние 20 боёв игрока: по сети на рейтинг, турниры и дуэли по переписке. */
  function history(me) {
    const items = [...players.duelHistory(me.id, 20), ...tournaments.historyFor(me.id, 20), ...duels.history(me.id, 20)]
      .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
      .slice(0, 20);
    return { items };
  }

  return { result, history };
}
