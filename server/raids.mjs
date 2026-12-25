/**
 * «Пати на босса» по переписке: 2–4 игрока одной стороной против босса ходят
 * по очереди, каждый — когда удобно, как в дуэли (server/duels.mjs). Клиент —
 * src/net/raids.js (бой) и src/scenes/menu/raid.js (сбор и список), маршруты —
 * server/routes/raids.mjs, таблицы raid, raid_seat, raid_turn — миграция 46.
 *
 * Как идёт бой. Собравший (место 0) выбирает босса, срок хода (lib/duelTime.js)
 * и друзей — им сразу пишет бот с кнопкой прямо в бой (?raid=ID), — и ходит
 * первым, никого не дожидаясь. Дальше — по местам: сходил — бот пишет
 * следующему «твой ход». Место «по ссылке» (code, startapp=raid_КОД) занимает
 * тот, кто первым её откроет: так зовут тех, кого ещё нет в друзьях.
 *
 * Чей ход следующий, говорит снимок хода (state.team): выбывших насовсем игра
 * пропускает сама. Сервер проверяет, что пропущены только выбывшие. За босса
 * ходит игра того, кто закончил круг, — он часть его хода.
 *
 * Срок вышел — бой не засчитан НИКОМУ: status = void, ни победы, ни награды;
 * всем пишет бот. Пропусков, как в дуэли, нет: без друга босса не взять. То же,
 * если кто-то вышел (quit). Рейтинга в режиме нет.
 *
 * Награду (монеты, опыт) выдаёт игра у каждого сама, когда он откроет
 * оконченный бой, — один раз на устройстве, как в любом бою.
 *
 * Сообщения. Правила те же, что у дуэлей: не пишем тем, кто нажал /muteall или
 * заблокировал бота; «твой ход» — не тем, кто смотрит бой прямо сейчас (опрос
 * раз в несколько секунд; ушёл, не дождавшись, — tick дошлёт), и не больше
 * TURN_PINGS_PER_DAY в день на долгих сроках; ночью — без звука. Приглашения от
 * одного игрока другому — не больше INVITES_PER_DAY в день.
 *
 * Записи хода кадрами ({k:'track'}, 10–50 КБ) храним у стольких последних ходов,
 * сколько друзей: столько ходов каждый смотрит повтором. Прошлые накатываются
 * снимками. История оконченных боёв стирается через KEEP_TURNS.
 *
 * Подводный камень: ответ игре Telegram не ждёт (later), сроки и запись хода —
 * в базе одной транзакцией (tx не вкладывается).
 */
import { randomInt } from 'node:crypto';
import { tx } from './db.mjs';
import { skinSql } from './players.mjs';
import { safeSkin } from './shop.mjs';
import { CODE_ABC } from './lib/rooms.js';
import { DAY_MS, TURN_TIMES, turnMsOf, turnTime } from './lib/duelTime.js';
import { enOf } from './lib/lang.js';
import { isRaidBoss, bossName } from './lib/raidBosses.js';
import { WATCH_MS, NOTIFY_LATE, TURN_PINGS_PER_DAY } from './duels.mjs';

export const SEATS_MAX = 4;
export const MAX_RAIDS = 5;
export const INVITES_PER_DAY = 10;
const SHOWN = 7 * DAY_MS;               // доигранные видны в списке неделю
const SHOWN_VOID = DAY_MS;              // а несостоявшиеся — день
const KEEP_TURNS = 10 * DAY_MS;
const PRUNE_EVERY = 3600_000;

const NOT_YOURS = { status: 404, error: 'нет такого боя' };

/**
 * @param {object} o
 * @param {{isFriend: Function, reachable: Function}} o.friends  кого можно позвать (server/friends.mjs)
 * @param {(playerId: string, text: any, opts?: object) => Promise<any>} o.notify сообщение от бота
 */
export function createRaids({ db, players, friends, analytics, notify, now = () => Date.now(), log = console }) {
  const LIVE = `select r.* from raid r join raid_seat s on s.raid_id = r.id where s.player_id = $p and r.status = 'active'`;
  const q = {
    byId: db.prepare('select * from raid where id = ?'),
    byCode: db.prepare('select * from raid where code = ?'),
    seats: db.prepare(`select s.*, p.name, p.photo, ${skinSql('s.player_id')} as skin
                         from raid_seat s left join player p on p.id = s.player_id where s.raid_id = ? order by s.seat`),
    live: db.prepare(`select count(*) as n from (${LIVE})`),
    mine: db.prepare(`select r.* from raid r join raid_seat s on s.raid_id = r.id
                        where s.player_id = $p and (r.status = 'active'
                          or r.finished_at > case r.status when 'void' then $sinceVoid else $since end)
                        order by r.status = 'active' desc, r.updated_at desc limit 20`),
    add: db.prepare(`insert into raid (host, code, boss, seed, turn_ms, deadline, notified_turn, created_at, updated_at)
                     values (?, ?, ?, ?, ?, ?, 1, ?, ?)`),
    addSeat: db.prepare('insert into raid_seat (raid_id, seat, player_id) values (?, ?, ?)'),
    take: db.prepare('update raid_seat set player_id = ?, seen_at = ? where raid_id = ? and seat = ? and player_id is null'),
    joined: db.prepare('update raid set code = ?, deadline = ?, notified_turn = ?, updated_at = ? where id = ?'),
    seen: db.prepare('update raid_seat set seen_at = ? where raid_id = ? and seat = ?'),
    moved: db.prepare('update raid_seat set moves = moves + 1, seen_at = ? where raid_id = ? and seat = ?'),
    turns: db.prepare('select * from raid_turn where raid_id = ? order by n'),
    turn: db.prepare('select * from raid_turn where raid_id = ? and n = ?'),
    addTurn: db.prepare('insert into raid_turn (raid_id, n, seat, cmds, state, hash, created_at) values (?, ?, ?, ?, ?, ?, ?)'),
    dropTracks: db.prepare(`update raid_turn set cmds = (select coalesce(json_group_array(json(value)), '[]')
        from json_each(raid_turn.cmds) where json_extract(value, '$.k') is not 'track')
      where raid_id = ? and n <= ? and cmds like '%"k":"track"%'`),
    next: db.prepare('update raid set turn = ?, seat = ?, deadline = ?, reminded_turn = null, updated_at = ? where id = ?'),
    finish: db.prepare(`update raid set status = ?, reason = ?, fault = ?, deadline = null, code = null, finished_at = ?,
                        updated_at = ? where id = ? and status = 'active'`),
    notified: db.prepare('update raid set notified_turn = turn where id = ?'),
    reminded: db.prepare('update raid set reminded_turn = turn where id = ?'),
    due: db.prepare("select * from raid where status = 'active' and deadline <= ? limit 200"),
    remindDue: db.prepare(`select * from raid where status = 'active' and deadline > $now and coalesce(reminded_turn, 0) != turn
                             and deadline - $now <= case turn_ms ${TURN_TIMES.map((x) => `when ${x.ms} then ${x.remind}`).join(' ')}
                               else ${turnTime(DAY_MS).remind} end limit 200`),
    unnotified: db.prepare("select * from raid where status = 'active' and coalesce(notified_turn, 0) != turn and updated_at <= ? limit 200"),
    pinged: db.prepare("select count(*) as n from friend_ping where kind = 'raid_turn' and to_id = ? and day = ?"),
    invited: db.prepare("select count(*) as n from friend_ping where kind = 'raid' and to_id = ? and from_id = ? and day = ?"),
    ping: db.prepare('insert into friend_ping (kind, from_id, to_id, day, created_at) values (?, ?, ?, ?, ?)'),
    prune: db.prepare("delete from raid_turn where raid_id in (select id from raid where status != 'active' and finished_at < ?)"),
  };

  const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
  const seatOf = (seats, id) => seats.findIndex((s) => s.player_id === id);
  const perOf = (r, en) => (en ? turnTime(r.turn_ms).textEn : turnTime(r.turn_ms).text);
  const busy = (id) => q.live.get({ p: id }).n >= MAX_RAIDS;

  function code() {
    for (;;) {
      let c = '';
      while (c.length < 6) c += CODE_ABC[randomInt(CODE_ABC.length)];
      if (!q.byCode.get(c)) return c;
    }
  }

  /** Бой наружу: для игрока meId; withTurns — со всей историей ходов. */
  function view(r, meId, { withTurns = false } = {}) {
    const seats = q.seats.all(r.id);
    const me = seatOf(seats, meId);
    const out = {
      id: r.id, seed: r.seed, boss: r.boss, status: r.status, reason: r.reason ?? null, fault: r.fault ?? null,
      turn: r.turn, seat: r.seat, deadline: r.deadline, turnMs: r.turn_ms, me, updatedAt: r.updated_at,
      // Чужие — под публичным id; место по ссылке, пока свободно, — null
      seats: seats.map((s) => (s.player_id ? {
        id: players.idFor(s.player_id, meId), name: s.name, photo: s.photo ?? null, skin: safeSkin(s.skin), moves: s.moves,
      } : null)),
      myTurn: r.status === 'active' && r.seat === me,
      ...(r.code ? { code: r.code } : {}),
    };
    if (withTurns) {
      out.turns = q.turns.all(r.id).map((t) => ({
        n: t.n, team: t.seat, kind: 'move', cmds: parse(t.cmds) ?? [], state: parse(t.state), hash: t.hash ?? null,
      }));
    }
    return out;
  }

  /** Бой, где игрок сидит, и его место — или null. */
  function own(meId, id) {
    const r = q.byId.get(Number(id));
    const seats = r ? q.seats.all(r.id) : [];
    const seat = seatOf(seats, meId);
    return seat < 0 ? null : { r, seats, seat };
  }

  // -------------------------------------------------------------- сообщения

  /** Сообщение с кнопкой в бой. text — (en) => строка, button — [русская, английская]. */
  async function say(r, toId, text, button, params = `?raid=${r.id}`) {
    const p = toId ? players.byId(toId) : null;
    if (!p?.tg_id || !p.turn_msgs || p.blocked_at || p.banned_at) return null;
    const en = enOf(p);
    return notify(p.id, `${text(en)}\n\n${en ? '/muteall — no battle messages either' : '/muteall — не писать и о боях'}`,
      { button: button[en ? 1 : 0], params, silent: !analytics.isDaytime() })
      .catch((e) => { log.warn?.('[raids]', e.message); return null; });
  }

  const later = (p) => { p.catch((e) => log.warn?.('[raids] сообщение', e.message)); };

  async function invite(r, host, toId, total) {
    const day = analytics.dayOf();
    if (q.invited.get(toId, host.id, day).n >= INVITES_PER_DAY) return null;
    q.ping.run('raid', host.id, toId, day, now());
    const us = { 2: ['Вы вдвоём', 'The two'], 3: ['Вы втроём', 'The three'], 4: ['Вы вчетвером', 'The four'] }[total];
    return say(r, toId, (en) => (en
      ? `👹 ${host.name} is calling you to fight a boss: ${bossName(r.boss, true)}!\n`
        + `${us[1]} of you against it, taking turns whenever it suits you — ${perOf(r, en)} per move. ${host.name} goes first, `
        + "then I'll tell you when it's your turn.\nIf anyone misses their turn, the battle doesn't count."
      : `👹 ${host.name} зовёт тебя на босса: ${bossName(r.boss)}!\n`
        + `${us[0]} против одного, ходите по очереди, когда удобно, — на ход ${perOf(r, en)}. Первый ход — ${host.name}, `
        + 'потом я напишу, когда твой.\nКто-то не сходит вовремя — бой не засчитается.'),
    ['👹 Открыть бой', '👹 Open the battle']);
  }

  /** «Твой ход» тому, чья очередь. late — досылка: смотрел бой и ушёл, не дождавшись. */
  async function turnNotice(r, { late = false } = {}) {
    const s = q.seats.all(r.id)[r.seat];
    if (!s?.player_id) return null;
    if (!late && s.seen_at && now() - s.seen_at < WATCH_MS) return null;
    q.notified.run(r.id);
    const day = analytics.dayOf();
    if (r.turn_ms >= DAY_MS && q.pinged.get(s.player_id, day).n >= TURN_PINGS_PER_DAY) return null;
    q.ping.run('raid_turn', r.host, s.player_id, day, now());
    return say(r, s.player_id, (en) => (en
      ? `👹 Your turn! Boss: ${bossName(r.boss, true)}, your friends are waiting.\n${perOf(r, en)} to move — miss it and the battle won't count for anyone.`
      : `👹 Твой ход! Босс — ${bossName(r.boss)}, друзья ждут.\nНа ход ${perOf(r, en)}: не успеешь — бой не засчитается никому.`),
    ['👹 Ходить', '👹 Move']);
  }

  /** Бой окончен — всем, кроме того, кто его закончил (он всё видит сам). */
  async function resultNotice(r, bySeat) {
    for (const s of q.seats.all(r.id)) {
      if (s.seat === bySeat) continue;
      await say(r, s.player_id, (en) => {
        const boss = bossName(r.boss, en);
        if (r.status === 'won') {
          return en ? `🏆 Boss defeated: ${boss}!\nOpen the battle — your reward is there.` : `🏆 Босс повержен: ${boss}!\nОткрой бой — там твоя награда.`;
        }
        return en ? `The boss won: ${boss}. Gather up and try again?` : `Босс победил: ${boss}. Соберётесь ещё раз?`;
      }, ['🎬 Открыть бой', '🎬 Open the battle']);
    }
  }

  /** Бой не засчитан: кто-то не сходил вовремя или вышел (fault — его место). */
  async function voidNotice(r) {
    const seats = q.seats.all(r.id);
    const who = seats[r.fault];
    for (const s of seats) {
      if (r.reason === 'quit' && s.seat === r.fault) continue;
      await say(r, s.player_id, (en) => {
        const boss = bossName(r.boss, en), per = perOf(r, en);
        let why;
        if (r.reason === 'quit') why = en ? `${who.name} left it` : `${who.name} — выход из боя`;
        else if (!who?.player_id) why = en ? 'nobody took the link seat in time' : 'место по ссылке никто не занял';
        else if (s.seat === r.fault) why = en ? `you didn't move in time (${per} per move)` : `твой ход не сделан вовремя (на ход было ${per})`;
        else why = en ? `${who.name} didn't move in time (${per} per move)` : `${who.name} не успел сходить (на ход было ${per})`;
        return en ? `The boss battle doesn't count: ${why}.\nBoss: ${boss}. You can gather a new party any time.`
          : `Бой с боссом не засчитан: ${why}.\nБосс — ${boss}. Новую пати можно собрать когда угодно.`;
      }, ['👹 К боссам', '👹 Bosses'], '?raids=1');
    }
  }

  // ------------------------------------------------------------- действия

  /** Мои бои: идущие и недавние. */
  function list(meId) {
    const t = now();
    const items = q.mine.all({ p: meId, since: t - SHOWN, sinceVoid: t - SHOWN_VOID }).map((r) => view(r, meId));
    return { items, myTurn: items.filter((x) => x.myTurn).length, max: MAX_RAIDS };
  }

  /**
   * Собрать пати: boss — id босса, friends — id друзей по порядку ходов, link —
   * сколько мест отдать ссылке, turnMs — срок хода. Такой же бой уже собран и
   * первый ход ещё не сделан (двойное нажатие; друг раньше меня нажал «Ещё раз»)
   * — он и есть.
   */
  function create(me, { boss, friends: ids = [], link = 0, turnMs = null } = {}) {
    if (!isRaidBoss(boss)) return { status: 400, error: 'нет такого босса' };
    const mates = [];
    for (const raw of Array.isArray(ids) ? ids.slice(0, SEATS_MAX) : []) {
      const f = players.resolve(raw);
      if (!f || f.id === me.id || !friends.isFriend(me.id, f.id)) return { status: 403, error: 'это не твой друг' };
      if (!mates.some((x) => x.id === f.id)) mates.push(f);
    }
    const open = Math.max(0, Math.min(SEATS_MAX - 1, Math.floor(Number(link) || 0)));
    const total = 1 + mates.length + open;
    if (total < 2 || total > SEATS_MAX) return { status: 400, error: 'пати — от двух до четырёх' };
    const per = turnMsOf(turnMs);
    const team = [me.id, ...mates.map((f) => f.id), ...new Array(open).fill(null)];
    const crew = (list) => String([...list].sort());
    const twin = q.mine.all({ p: me.id, since: Infinity, sinceVoid: Infinity }).find((r) => r.turn === 1 && r.boss === boss
      && r.turn_ms === per && crew(q.seats.all(r.id).map((s) => s.player_id)) === crew(team));
    if (twin) return { raid: view(twin, me.id, { withTurns: true }), existing: true };
    if (busy(me.id)) return { status: 409, error: `боёв с боссами уже ${MAX_RAIDS} — доиграй один` };
    for (const f of mates) {
      if (!friends.reachable(f)) return { status: 409, error: `${f.name} не получает сообщений бота — позови ссылкой` };
      if (busy(f.id)) return { status: 409, error: `у ${f.name} уже ${MAX_RAIDS} боёв с боссами` };
    }
    const t = now();
    const id = tx(db, () => {
      const rid = q.add.run(me.id, open ? code() : null, boss, randomInt(1, 2 ** 31), per, t + per, t, t).lastInsertRowid;
      team.forEach((p, seat) => q.addSeat.run(rid, seat, p));
      return rid;
    });
    const r = q.byId.get(id);
    for (const f of mates) later(invite(r, me, f.id, total));
    return { raid: view(r, me.id, { withTurns: true }) };
  }

  /** Занять место по ссылке. Свой же бой — просто открыть. */
  function join(me, raw) {
    const r = q.byCode.get(String(raw ?? '').toUpperCase());
    if (!r || r.status !== 'active') return { status: 404, error: 'в этой пати мест уже нет' };
    const seats = q.seats.all(r.id);
    if (seatOf(seats, me.id) >= 0) return { raid: view(r, me.id) };
    if (busy(me.id)) return { status: 409, error: `боёв с боссами уже ${MAX_RAIDS} — доиграй один` };
    const free = seats.filter((s) => !s.player_id);
    const seat = free[0].seat, t = now();
    tx(db, () => {
      q.take.run(me.id, t, r.id, seat);
      // Очередь дошла до этого места раньше, чем его заняли: срок — с этой минуты
      const his = r.seat === seat;
      q.joined.run(free.length > 1 ? r.code : null, his ? t + r.turn_ms : r.deadline, his ? r.turn : r.notified_turn, t, r.id);
    });
    return { raid: view(q.byId.get(r.id), me.id) };
  }

  /**
   * Бой целиком; отмечает, что игрок его смотрит. known — номер хода, который
   * клиент уже видел: ничего нового — ответ без истории (опрос раз в 4 с).
   */
  function get(meId, id, known = null) {
    const o = own(meId, id);
    if (!o) return null;
    q.seen.run(now(), o.r.id, o.seat);
    return view(o.r, meId, { withTurns: !(o.r.status === 'active' && known === o.r.turn) });
  }

  /** Ход игрока. Повтор того же хода (ответ потерялся) — тот же ответ. */
  function submit(me, id, body) {
    const o = own(me.id, id);
    if (!o) return NOT_YOURS;
    const { r, seats, seat } = o;
    const no = (error, status = 409) => ({ status, error, raid: view(r, me.id) });
    const n = Number(body.turn);
    if (Number.isSafeInteger(n) && q.turn.get(r.id, n)?.seat === seat) return { raid: view(r, me.id), repeated: true };
    if (r.status !== 'active') return no(r.status === 'void' ? 'бой уже не засчитан' : 'бой окончен');
    if (n !== r.turn || r.seat !== seat) return no('сейчас не твой ход');
    const { state } = body;
    const cmds = Array.isArray(body.cmds) ? body.cmds : null;
    if (!state || typeof state !== 'object' || !Array.isArray(state.worms) || state.worms.length !== seats.length
      || !cmds || cmds.length > 600) return no('плохой ход', 400);
    const over = body.over === true;
    const total = seats.length;
    if (over ? state.over !== true : state.turn !== n + 1 || !Number.isInteger(state.team) || state.worms[state.team]?.alive !== true) {
      return no('ход не сходится с очередью', 400);
    }
    // Между ходившим и следующим — только выбывшие
    for (let s = (seat + 1) % total; !over && s !== state.team; s = (s + 1) % total) {
      if (state.worms[s]?.alive === true) return no('ход не сходится с очередью', 400);
    }
    const hash = typeof body.hash === 'string' ? body.hash.slice(0, 32) : null;
    const prev = Number.isSafeInteger(body.prevTurn) ? q.turn.get(r.id, body.prevTurn) : null;
    if (prev?.hash && typeof body.prevHash === 'string' && prev.hash !== body.prevHash) {
      log.warn?.(`[raids] бой ${r.id}, ход ${prev.n}: состояние разошлось ${prev.hash} != ${body.prevHash}`);
    }
    const t = now();
    tx(db, () => {
      q.addTurn.run(r.id, n, seat, JSON.stringify(cmds), JSON.stringify(state), hash, t);
      q.dropTracks.run(r.id, n - Math.max(1, total - 1));
      q.moved.run(t, r.id, seat);
      if (over) q.finish.run(body.won === true ? 'won' : 'lost', null, null, t, t, r.id);
      else q.next.run(n + 1, state.team, t + r.turn_ms, t, r.id);
    });
    const fresh = q.byId.get(r.id);
    if (over) later(resultNotice(fresh, seat));
    // Остальные выбыли — следующий ход снова мой: писать самому себе незачем
    else if (state.team === seat) q.notified.run(r.id);
    else later(turnNotice(fresh));
    return { raid: view(fresh, me.id) };
  }

  /** Выйти: без одного босса не взять — бой не засчитан всем. */
  function quit(me, id) {
    const o = own(me.id, id);
    if (!o) return NOT_YOURS;
    if (o.r.status !== 'active') return { status: 409, error: 'бой уже окончен' };
    const t = now();
    q.finish.run('void', 'quit', o.seat, t, t, o.r.id);
    const fresh = q.byId.get(o.r.id);
    later(voidNotice(fresh));
    return { raid: view(fresh, me.id) };
  }

  // ------------------------------------------------------------- по часам

  const outbox = [];
  let sending = false, pruned = 0;

  /**
   * Раз в полминуты (server/ticker.mjs): не сходил вовремя — бой не засчитан
   * никому; незадолго до срока — напоминание; «твой ход» тем, кто ушёл, не
   * дождавшись. Сроки — раньше отправки: молчащий Telegram их не задержит.
   * @returns {Promise<{voided: number, reminded: number, late: number}>}
   */
  async function tick() {
    const out = { voided: 0, reminded: 0, late: 0 };
    const t = now();
    for (const r of q.due.all(t)) {
      if (!q.finish.run('void', 'timeout', r.seat, t, t, r.id).changes) continue;
      out.voided++;
      outbox.push(r.id);
    }
    if (t - pruned > PRUNE_EVERY) { pruned = t; q.prune.run(t - KEEP_TURNS); }
    if (sending) return out;
    sending = true;
    try {
      while (outbox.length) await voidNotice(q.byId.get(outbox.shift()));
      // Пока слали прошлым, бой мог уйти вперёд: каждый раз — свежая строка
      const same = (old) => { const r = q.byId.get(old.id); return r?.status === 'active' && r.turn === old.turn ? r : null; };
      for (const old of q.unnotified.all(t - NOTIFY_LATE)) {
        const r = same(old);
        const s = r && q.seats.all(r.id)[r.seat];
        if (!s) continue;
        if (!s.player_id || (s.seen_at && s.seen_at > r.updated_at)) { q.notified.run(r.id); continue; }
        if (await turnNotice(r, { late: true })) out.late++;
      }
      for (const old of q.remindDue.all({ now: t })) {
        const r = same(old);
        if (!r) continue;
        q.reminded.run(r.id);
        const tt = turnTime(r.turn_ms);
        if (await say(r, q.seats.all(r.id)[r.seat]?.player_id, (en) => (en
          ? `⏳ ${tt.remindEn} left to move. Boss: ${bossName(r.boss, true)}.\nMiss it and the battle won't count for any of you.`
          : `⏳ Осталось ${tt.remindText} на твой ход. Босс — ${bossName(r.boss)}.\nНе успеешь — бой не засчитается никому из вас.`),
        ['👹 Ходить', '👹 Move'])) out.reminded++;
      }
    } finally { sending = false; }
    return out;
  }

  return {
    list, create, join, get, submit, quit, tick,
    byCode: (c) => q.byCode.get(String(c ?? '').toUpperCase()) ?? null,
  };
}
