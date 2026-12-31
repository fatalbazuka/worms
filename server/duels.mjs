/**
 * Дуэли по переписке: бой на двоих, где каждый ходит, когда ему удобно.
 *
 * Сервер боя не считает — он хранит историю. Ход — то, что сделал игрок
 * за свой ход: запись кадрами ({k:'track'}, src/net/track.js — что было на
 * экране ходившего), приказы (выстрел, деление, взрывы — для /duellog; у
 * ходов без записи — и шаги), и снимок итога хода — тот же captureState,
 * которым онлайн-клиенты сводят партию. Следующий клиент собирает партию
 * с зерна, накатывает снимки по порядку, а последний ход соперника
 * показывает по записи — «повтор хода соперника» — и только потом даёт
 * ходить. Истина — снимок, запись — картинка того же хода. Записи кадрами
 * отдаются только у последнего хода истории (view).
 *
 * С каждым ходом приходит свёртка итога (hash) у ходившего, а со
 * следующим ходом — что вышло у того, кто этот итог восстановил
 * (prevHash; prevTurn — какой это был ход: за пропуском свёртки нет).
 * Не совпало — пишем в журнал и в seen_hash, партия идёт дальше по
 * истории сервера: её снимки и есть то, что видят оба.
 *
 * Конец партии объявляет ходивший (over, winner) — и его снимок должен это
 * подтверждать (outcomeFits), иначе ход отклоняется. Последний ход «увидеть»
 * через prevHash некому, поэтому соперник, открыв оконченную дуэль, сам
 * сообщает, что у него вышло (confirm, POST /api/duels/:id/confirm):
 * совпало — дуэль подтверждена, нет — спорная: только пометка и строка
 * админу, рейтинг и победитель остаются. Это не пересчёт боя: подделку снимка вместе со
 * свёрткой не видно (подробно — у confirm).
 *
 * Очередь. Ход n делает p1 при нечётном n и p2 при чётном: команды в бою
 * чередуются строго (в бою двое, выбитая команда — конец партии). На ход —
 * срок дуэли (turn_ms, миграция 29): 10 минут, 1 час, 1 день или 3 дня —
 * выбирает вызвавший (server/lib/duelTime.js), реванш берёт срок прошлой
 * дуэли (это делает клиент), нет срока — 1 день. Не успел — ход пропущен
 * (запись kind = 'skip', клиент просто передаёт очередь); MAX_SKIPS
 * пропусков подряд — поражение.
 *
 * Короткий срок (меньше суток) и не начавший: кто пропустил ход, ни разу не
 * походив в этой дуэли, — вызов не принят, дуэль отменяется без рейтинга
 * (reason 'noshow'). Иначе вызов на 10 минут спящему был бы бесплатной
 * победой на рейтинг за полчаса. На сутки и дольше — как было: три пропуска.
 *
 * Бот пишет (все сообщения — не отключившим дуэли (/muteall, player.turn_msgs;
 * простой /mute дуэли не глушит) и не заблокировавшим бота, ночью без
 * звука, как о друзьях):
 *   «⚔️ твой ход против X» — когда очередь перешла к игроку. Не пишем, если
 *   он прямо сейчас смотрит эту дуэль (опрашивал её за WATCH_MS) — он и так
 *   увидит; и не больше TURN_PINGS_PER_DAY таких сообщений в день одному
 *   (кроме дуэлей на срок меньше суток — там без него проиграют по времени);
 *   «⏳ осталось …» — один раз за ход, у каждого срока своё «за сколько»
 *   (duelTime.js remind: 3 минуты у 10-минутной, 2 часа у суточной);
 *   итог — обоим (при сдаче — только тому, кто не сдавался).
 *
 * Кого можно вызвать: любого игрока — по id (друг, соперник из рейтинга;
 * публичный p… или прежний tg…/u…, players.resolve), в ответах чужие — под
 * публичным id (pub),
 * по коду игрока (players.codeOf) или ссылкой с кодом дуэли: кто первым её
 * принял, тот и соперник; random() подбирает соперника по силе (живого,
 * иначе бота). От потока вызовов держат: MAX_ACTIVE идущих дуэлей у каждого,
 * одна идущая дуэль на пару, лимит duel в маршрутах (20 в час на игрока,
 * server/router.mjs) и /muteall у получателя.
 *
 * Слоты (slotsFull): у человека дуэли с людьми (и ссылки-вызовы) — не больше
 * MAX_ACTIVE, с ботами — отдельно, не больше MAX_BOT_DUELS: боты не
 * занимают места для друзей. У бота — не больше MAX_ACTIVE всего. Отказ
 * из-за ботов звучит как «у соперника уже N дуэлей»: боты для игроков — люди.
 *
 * Дуэль на рейтинг (миграция 15): победа — Эло обоим, как за бой по сети
 * (rateDuel, одно число на двоих, delta пишется один раз), потом onRated —
 * «обогнал друга», лента, лиги. Ничья и отменённая — без рейтинга.
 *
 * Боты (server/simbots.mjs). Ход бота «наступает» через время по сроку
 * (scheduleBot, duelTime.js think: на 10 минут — 1–3 минуты, на сутки —
 * 3–10, на 3 дня — 5–20); разыгрывает его игра соперника-человека тем
 * же ИИ, что в бою с ботом, и шлёт POST /api/duels/:id/relay (прежнее имя —
 * /botturn, для старых клиентов). В view — поле relay {team, k}. Срок хода
 * бота вышел — значит, человек не открыл дуэль: пропуск засчитывается ему, а
 * ход остаётся тем же и ждёт ещё один срок (missedBotTurn). Раньше ход бота
 * пропускался, очередь переходила к человеку, и «твой ход» приходило дважды.
 *
 * Вызов из группы (server/groups.mjs, миграция 30): ссылка «позвал и ушёл»
 * с chat_id — create({chatId}). Принять её может не автор и не бот-игрок
 * (join; кто в чате — проверяет groups.checkJoin до join). Свой незанятый
 * вызов — свой в каждом чате и отдельно от инлайн-карточки. Модуль групп
 * узнаёт о дуэлях хуками: onJoined(d) — вызов приняли, onEnd(d) — дуэль
 * окончена или отменена (после транзакции); groupView(d, meId) — поле
 * group в view (чат, место в таблице чата).
 *
 * Подводные камни: moverOf — по чётности хода, а не по полю; record() и
 * tick() пишут ход и очередь одной транзакцией (tx не вкладывается);
 * onRated в tick() зовётся внутри транзакции, в record()/resign() — после.
 */
import { randomInt } from 'node:crypto';
import { tx } from './db.mjs';
import { skinSql } from './players.mjs';
import { safeSkin } from './shop.mjs';
import { settle } from './lib/elo.js';
import { CODE_ABC } from './lib/rooms.js';
import { cappedWin, simSweat } from './simbots.mjs';
import { DAY_MS, TURN_TIMES, turnMsOf, turnTime } from './lib/duelTime.js';
import { enOf } from './lib/lang.js';
import { suspicions } from './lib/duelCheck.js';

/**
 * Версия правил новых дуэлей (клиент: src/net/duel.js duelMatch): 1 —
 * базовые, 2 — + «арсенал боя», 3 — + тактика, 4 — ступеньки между этажами
 * и трос 560, 5 — два троса за ход вместо одного, 6 — карта «Островки»
 * вместо башни (земля внизу, ярусы островков, вода с 10-го хода или после
 * первой гибели), 7 — арсенал 8 и новое оружие, 8 — аффикс боя от зерна
 * (src/core/battleAffix.js). Только увеличивать: у идущей дуэли правила те, с которыми
 * она создана (duel.rules).
 */
export const RULES = 10; // 10 — в арсенале и ящиках стволы мастерской (arsenal 4, COMPAT 15); 9 — арсенал боя 12 гостей (core/loadout.js arsenalOf; COMPAT 9, src/net/duel.js); 8 — аффикс боя от зерна
export const MAX_ACTIVE = 5;
/**
 * Дуэлей с ботами у человека одновременно — сверх MAX_ACTIVE, отдельно от людей.
 * Было 2: боты сами вызывают людей и занимали оба слота, а вызов игрока любому
 * боту отбивался «у соперника уже 5 дуэлей» — игроки решали, что боты не играют.
 */
export const MAX_BOT_DUELS = 5;
// Занятость кандидата p и те, с кем $me уже играет. Двумя счётами, а не «p1 = … or
// p2 = …»: с or SQLite перебирал все идущие дуэли на каждого кандидата (на
// 2000 игроков — 0,4 с, и всё это время сервер не отвечал никому)
const BUSY = `((select count(*) from duel d where d.p1 = p.id and d.status in ('open', 'active'))
  + (select count(*) from duel d where d.p2 = p.id and d.status in ('open', 'active')))`;
const PLAYING = `select d.p2 from duel d where d.p1 = $me and d.p2 is not null and d.status in ('open', 'active')
  union all select d.p1 from duel d where d.p2 = $me and d.status in ('open', 'active')`;
/** Сколько соперников показать в «Кого вызвать» → «По рейтингу». */
export const RIVALS_N = 6;
export const MAX_SKIPS = 3;
export const OPEN_TTL = 7 * 86400_000;      // ссылку никто не принял за неделю — дуэль отменяется
export const WATCH_MS = 25_000;             // опрос у смотрящего — раз в 10 секунд
export const NOTIFY_LATE = 45_000;          // через сколько досылаем «твой ход», если его не увидели
export const TURN_PINGS_PER_DAY = 40;
export const SHORT_ONLINE = 10 * 60_000;    // «в игре сейчас» — для подбора на короткий срок
const FINISHED_SHOWN = 7 * 86400_000;       // доигранные видны в списке неделю

/**
 * @param {object} o
 * @param {(rated: object) => void} [o.onRated] бой на рейтинг засчитан: друзья, лента, лиги (createApp)
 * @param {(playerId: string, text: string, opts?: object) => Promise<any>} o.notify сообщение от бота
 */
/**
 * Итог, который объявил ходивший (over: true, winner), подтверждается его же
 * снимком (captureState): state.over поднят; у проигравшей команды живых нет,
 * у победителя есть; ничья (-1) — живых нет ни у кого. Других концов у
 * партии дуэли нет: игра кончает её только по checkVictory (game/turn.js —
 * «кого выбили»: снаряд, вода, падение — всё это alive = false), а сдача,
 * три пропуска и отмена идут мимо хода (resign, tick). Бойцы в снимке — в
 * порядке появления, команды чередуются (game/spawn.js, у дуэли 2 на 2):
 * команда бойца i — i % 2.
 * Это проверка правдоподобия, а не пересчёт: снимок пишет сам клиент, и
 * подделавший и его (а не одно поле winner) её пройдёт; дальше — confirm().
 */
export function outcomeFits(state, winner) {
  const worms = state?.worms;
  if (state?.over !== true || !Array.isArray(worms) || worms.length < 2 || worms.length % 2) return false;
  const alive = [0, 1].map((team) => worms.some((w, i) => i % 2 === team && w && w.alive === true));
  if (winner === -1) return !alive[0] && !alive[1];
  return alive[winner] && !alive[1 - winner];
}

export function createDuels({ db, players, analytics, notify, onRated = () => {}, now = () => Date.now(), log = console,
  onJoined = () => {}, onEnd = () => {}, groupView = () => null, onDisputed = () => {}, onSuspect = () => {} }) {
  const q = {
    byId: db.prepare('select * from duel where id = ?'),
    byCode: db.prepare('select * from duel where code = ?'),
    active: db.prepare(`select count(*) as n from duel where (p1 = $p or p2 = $p) and status in ('open', 'active')`),
    // Идущие дуэли игрока с ботами (botActive) и с людьми/ссылкой (humanActive) — slotsFull
    botActive: db.prepare(`select count(*) as n from duel d join player o on o.id = (case when d.p1 = $p then d.p2 else d.p1 end)
                             where (d.p1 = $p or d.p2 = $p) and d.status in ('open', 'active') and o.sim is not null`),
    add: db.prepare(`insert into duel (p1, p2, code, seed, status, deadline, created_at, updated_at, turn_ms, rules)
                     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ${RULES})`),
    mine: db.prepare(`select * from duel where (p1 = $p or p2 = $p)
                        and (status in ('open', 'active') or coalesce(finished_at, 0) > $since)
                      order by case when status in ('open', 'active') then 0 else 1 end, updated_at desc limit 30`),
    pub: db.prepare(`select id, name, photo, ${skinSql('player.id')} as skin from player where id = ?`),
    turns: db.prepare('select * from duel_turn where duel_id = ? order by n'),
    turn: db.prepare('select * from duel_turn where duel_id = ? and n = ?'),
    // Запись кадрами нужна только последнему ходу (view): у прошлых стираем — это 10–20 КБ на ход
    dropTracks: db.prepare(`update duel_turn set cmds = (select coalesce(json_group_array(json(value)), '[]')
        from json_each(duel_turn.cmds) where json_extract(value, '$.k') is not 'track')
      where duel_id = ? and n < ? and cmds like '%"k":"track"%'`),
    addTurn: db.prepare(`insert into duel_turn (duel_id, n, player_id, kind, cmds, state, hash, created_at)
                         values (?, ?, ?, ?, ?, ?, ?, ?)`),
    seenHash: db.prepare('update duel_turn set seen_hash = ? where duel_id = ? and n = ?'),
    next: db.prepare(`update duel set turn = ?, deadline = ?, reminded_turn = null, skips1 = ?, skips2 = ?,
                      updated_at = ? where id = ?`),
    finish: db.prepare(`update duel set status = 'finished', winner = ?, reason = ?, deadline = null,
                        code = null, finished_at = ?, updated_at = ? where id = ?`),
    cancel: db.prepare(`update duel set status = 'cancelled', deadline = null, code = null, finished_at = ?,
                        updated_at = ? where id = ?`),
    // Короткий срок, а ход пропустил тот, кто ещё ни разу не ходил, — см. шапку
    noshow: db.prepare(`update duel set status = 'cancelled', reason = 'noshow', deadline = null, code = null,
                        finished_at = ?, updated_at = ? where id = ?`),
    moved: db.prepare("select 1 from duel_turn where duel_id = ? and player_id = ? and kind = 'move' limit 1"),
    join: db.prepare(`update duel set p2 = ?, status = 'active', code = null, deadline = coalesce(deadline, ?),
                      updated_at = ? where id = ?`),
    // Создатель ещё не ходил: принявший становится первым (p1), создатель —
    // вторым. В UPDATE справа старые значения, поэтому p2 = p1 — создатель
    joinFirst: db.prepare(`update duel set p1 = ?, p2 = p1, status = 'active', code = null, deadline = ?,
                           updated_at = ? where id = ?`),
    // Незанятый вызов-ссылка — свой на каждый срок: карточка уже ушла в чаты
    // с «на ход 10 минут», менять ей срок нельзя
    // и свой в каждом чате (chat_id; 0 — не из группы: инлайн, кнопка в игре)
    openInvite: db.prepare(`select * from duel where p1 = ? and p2 is null and status = 'open' and turn = 1
                              and created_at > ? and coalesce(turn_ms, ${DAY_MS}) = ? and coalesce(chat_id, 0) = ?
                            order by created_at desc limit 1`),
    setChat: db.prepare('update duel set chat_id = ? where id = ?'),
    seen1: db.prepare('update duel set seen1 = ? where id = ?'),
    seen2: db.prepare('update duel set seen2 = ? where id = ?'),
    reminded: db.prepare('update duel set reminded_turn = turn where id = ?'),
    notified: db.prepare('update duel set notified_turn = turn where id = ?'),
    setDelta: db.prepare('update duel set delta = ?, loss = ? where id = ? and delta is null'),
    done: db.prepare(`select * from duel where (p1 = $p or p2 = $p) and status = 'finished' and p2 is not null
                        order by finished_at desc limit $limit`),
    between: db.prepare(`select * from duel where status in ('open', 'active')
                           and ((p1 = $a and p2 = $b) or (p1 = $b and p2 = $a)) limit 1`),
    unnotified: db.prepare(`select * from duel where status = 'active' and deadline is not null
                              and coalesce(notified_turn, 0) != turn and updated_at <= ? limit 200`),
    due: db.prepare(`select * from duel where status = 'active' and deadline is not null and deadline <= ? limit 200`),
    // «За сколько до срока» — у каждого срока своё (duelTime.js remind)
    remindDue: db.prepare(`select * from duel where status = 'active' and deadline is not null
                             and deadline > $now and deadline - $now <= case coalesce(turn_ms, ${DAY_MS})
                               ${TURN_TIMES.map((x) => `when ${x.ms} then ${x.remind}`).join(' ')}
                               else ${turnTime(DAY_MS).remind} end
                             and coalesce(reminded_turn, 0) != turn limit 200`),
    staleOpen: db.prepare(`select id from duel where status = 'open' and created_at < ? limit 200`),
    pinged: db.prepare("select count(*) as n from friend_ping where kind = 'duel_turn' and to_id = ? and day = ?"),
    // «⚔️ ДУЭЛЬ» без друга: соперник по силе — сначала живой, кто заходил
    // недавно и не занят, потом бот (server/simbots.mjs)
    pickHuman: db.prepare(`select p.* from player p where p.id != $me and p.sim is null and p.tg_id is not null
                             and p.banned_at is null and p.turn_msgs = 1 and p.blocked_at is null and p.app_at is not null and p.seen_at > $since
                             and abs(p.rating - $r) <= 200
                             and ${BUSY} < 2
                             and p.id not in (${PLAYING})
                           order by abs(p.rating - $r) + abs(random() % 80) limit 1`),
    pickBot: db.prepare(`select p.* from player p where p.sim is not null and p.banned_at is null
                           and ${BUSY} < ${MAX_ACTIVE}
                           and p.id not in (${PLAYING})
                         order by abs(p.rating - $r) + abs(random() % 60) limit 1`),
    // «Кого вызвать» → «По рейтингу»: ближайшие по рейтингу, кто играл и
    // заходил за две недели, плюс боты (если включены и мои слоты с ботами
    // не кончились), без тех, с кем уже идёт дуэль, и без занятых
    rivals: db.prepare(`select p.id, p.name, p.photo, p.rating, p.wins, p.losses, p.seen_at, ${skinSql('p.id')} as skin
                          from player p where p.id != $me and p.banned_at is null
                          and ((p.sim is null and p.seen_at > $since and p.wins + p.losses > 0) or (p.sim is not null and $bots = 1))
                          and ${BUSY} < ${MAX_ACTIVE}
                          and p.id not in (${PLAYING})
                        order by abs(p.rating - $r), p.seen_at desc limit $n`),
    // Ход бота (server/simbots.mjs): когда он «сходит» и кому уже написали
    botDue: db.prepare('update duel set bot_due = ?, deadline = ? where id = ?'),
    // Человек не открыл дуэль на ходу бота: ход тот же, срок новый, пропуск — ему
    extend: db.prepare('update duel set deadline = ?, reminded_turn = null, skips1 = ?, skips2 = ? where id = ?'),
    lastMove: db.prepare("select state from duel_turn where duel_id = ? and kind = 'move' order by n desc limit 1"),
    botReady: db.prepare(`select * from duel where status = 'active' and bot_due is not null and bot_due <= ?
                            and coalesce(bot_pinged, 0) != turn limit 200`),
    botPinged: db.prepare('update duel set bot_pinged = turn where id = ?'),
    ping: db.prepare("insert into friend_ping (kind, from_id, to_id, day, created_at) values ('duel_turn', ?, ?, ?, ?)"),
    simMode: db.prepare("select value from setting where key = 'simbots'"),
    // Подтверждение итога соперником (confirm, миграция 32)
    lastTurn: db.prepare('select * from duel_turn where duel_id = ? order by n desc limit 1'),
    checked: db.prepare(`update duel set check_status = ?, check_by = ?, check_hash = ?, check_winner = ?, check_at = ?
                         where id = ? and check_status is null`),
  };

  const moverOf = (d) => (d.turn % 2 === 1 ? d.p1 : d.p2);
  /** Срок хода этой дуэли, мс (до миграции 29 — null: 1 день). */
  const turnMsFor = (d) => turnMsOf(d.turn_ms ?? DAY_MS);
  /** Уровень бота (server/simbots.mjs) или null у человека. */
  const simOf = (id) => (id ? players.byId(id)?.sim ?? null : null);
  /** Ход бота наступил: разыграть его может соперник-человек у себя. */
  const botReadyFor = (d, meId) => d.status === 'active' && d.bot_due != null && d.bot_due <= now()
    && moverOf(d) !== meId && Boolean(simOf(moverOf(d)));
  const otherOf = (d, id) => (d.p1 === id ? d.p2 : d.p1);
  /**
   * Сила ИИ бота в этой дуэли, 1..5: его уровень и рейтинг (simbots.simSweat) —
   * набрал больше, играет злее. Новичку (меньше 5 партий) — всегда 1.
   */
  const sweatOf = (botId, humanId) => {
    const h = players.byId(humanId);
    if (h && h.wins + h.losses < 5) return 1;
    const b = players.byId(botId);
    return simSweat(b?.sim, b?.rating ?? 1000);
  };
  const daytime = () => analytics.isDaytime();
  const activeCount = (id) => q.active.get({ p: id }).n;
  const botCount = (id) => q.botActive.get({ p: id }).n;
  /**
   * Нет места для новой дуэли игрока id с соперником foeId (null — ссылка,
   * соперник неизвестен). Бот — MAX_ACTIVE всего; человек с ботом — свои
   * MAX_BOT_DUELS; человек с человеком — MAX_ACTIVE без дуэлей с ботами.
   */
  function slotsFull(id, foeId) {
    if (simOf(id)) return activeCount(id) >= MAX_ACTIVE;
    const bots = botCount(id);
    if (foeId && simOf(foeId)) return bots >= MAX_BOT_DUELS;
    return activeCount(id) - bots >= MAX_ACTIVE;
  }
  const busy = () => ({ status: 409, error: `дуэлей уже ${MAX_ACTIVE} — доиграй одну` });
  const isInvite = (d) => d.status === 'open' && d.turn === 1 && d.deadline === null;

  /** Игрок дуэли для игрока meId: чужой — под публичным id (players.idFor), свой — как есть. */
  function pub(id, meId) {
    const r = id ? q.pub.get(id) : null;
    return r ? { id: players.idFor(r.id, meId), name: r.name, photo: r.photo ?? null, skin: safeSkin(r.skin) } : null;
  }

  function code() {
    for (;;) {
      let c = '';
      while (c.length < 6) c += CODE_ABC[randomInt(CODE_ABC.length)];
      if (!q.byCode.get(c)) return c;
    }
  }

  function parse(s) {
    try { return s ? JSON.parse(s) : null; } catch { return null; }
  }

  /** Дуэль наружу: для игрока meId; withTurns — со всей историей ходов. */
  function view(d, meId, { withTurns = false } = {}) {
    const team = d.p1 === meId ? 0 : 1;
    const mover = moverOf(d);
    // Вызов «позвал и ушёл», который ещё никто не принял: ходить создателю
    // не надо — первым пойдёт принявший
    const invite = isInvite(d);
    const out = {
      id: d.id, seed: d.seed, status: d.status, turn: d.turn, deadline: d.deadline, rules: d.rules ?? 1,
      turnMs: turnMsFor(d),
      // Сдвиг рейтинга для этого игрока: + победителю, − проигравшему
      delta: d.delta == null ? null : (d.winner === meId ? d.delta : -(d.loss ?? d.delta)),
      winner: d.winner ? (d.winner === d.p1 ? 0 : 1) : null, reason: d.reason ?? null,
      me: team, p1: pub(d.p1, meId), p2: pub(d.p2, meId), opponent: pub(team === 0 ? d.p2 : d.p1, meId),
      myTurn: !invite && (d.status === 'active' || d.status === 'open') && (mover === meId || botReadyFor(d, meId)),
      // Ход бота наступил — игра соперника разыграет его сама (ai/Bot.js) и
      // покажет повтором, как обычный ход соперника. Поле и его значения —
      // без слов «бот» и «уровень» (ответ виден в инструментах разработчика):
      // relay.k — сила ИИ, 1..5 (sweatOf; клиент — RELAY_AI в net/duel.js)
      ...(botReadyFor(d, meId) ? { relay: { team: mover === d.p1 ? 0 : 1, k: sweatOf(mover, meId) } } : {}),
      ...(invite ? { invite: true } : {}),
      ...(d.chat_id ? { group: safeGroupView(d, meId) } : {}),
      // Итог подтверждён соперником (ok), спорный (disputed) или окончен до
      // подтверждений (old); нет поля — не подтверждён (net/duel.js _confirmEnd)
      ...(d.check_status ? { check: d.check_status } : {}),
      skips: [d.skips1, d.skips2],
      ...(d.code && d.p1 === meId ? { code: d.code } : {}),
      updatedAt: d.updated_at,
    };
    if (withTurns) {
      // Запись хода кадрами ({k:'track'}) нужна только последнему ходу — его
      // показывают; прошлые клиент накатывает снимками. Без неё ответ на
      // каждый опрос рос бы на запись за каждый ход партии
      const rows = q.turns.all(d.id);
      out.turns = rows.map((t, j) => {
        const cmds = parse(t.cmds) ?? [];
        return {
          n: t.n, team: t.player_id === d.p1 ? 0 : 1, kind: t.kind,
          cmds: j === rows.length - 1 ? cmds : cmds.filter((c) => c?.k !== 'track'),
          state: parse(t.state), hash: t.hash ?? null,
        };
      });
    }
    return out;
  }

  /** Поле group в view (server/groups.mjs); сбой модуля групп дуэль не ломает. */
  function safeGroupView(d, meId) {
    try { return groupView(d, meId) ?? null; } catch (e) { log.warn?.('[duels] группа', e.message); return null; }
  }

  /** Дуэль окончена или отменена — модулю групп (карточка, итог в чат, таблица). */
  function ended(id) {
    const d = q.byId.get(id);
    if (!d?.chat_id) return;
    try { onEnd(d); } catch (e) { log.warn?.('[duels] группа: итог', e.message); }
  }

  /** Своя дуэль или ошибка. */
  function own(meId, id) {
    const d = q.byId.get(Number(id));
    if (!d || (d.p1 !== meId && d.p2 !== meId)) return null;
    return d;
  }

  // -------------------------------------------------------------- сообщения

  /**
   * Сообщение игроку о дуэли с кнопкой прямо в неё. kind = 'turn' — с
   * ограничениями «смотрит сейчас» и дневным лимитом (см. шапку). text —
   * строка или (en) => строка; button — строка или [русская, английская]:
   * язык — по игроку (server/lib/lang.js).
   */
  async function ping(d, toId, text, kind = 'other', button = ['⚔️ Ходить', '⚔️ Move'], { late = false, params = `?duel=${d.id}` } = {}) {
    const p = toId ? players.byId(toId) : null;
    if (!p?.tg_id || !p.turn_msgs || p.blocked_at || p.banned_at) return null;
    if (kind === 'turn') {
      const seen = p.id === d.p1 ? d.seen1 : d.seen2;
      // Смотрит дуэль прямо сейчас — увидит сам. Но если он тут же закрыл
      // игру, хода он не увидит: tick дошлёт сообщение (late), когда станет
      // ясно, что новое состояние он так и не открыл
      if (!late && seen && now() - seen < WATCH_MS) return null;
      const day = analytics.dayOf();
      // Короткий срок (меньше суток) игрок выбрал сам: без «твой ход» он
      // проиграет по времени, поэтому дневной лимит на него не действует
      const short = turnMsOf(d.turn_ms) < DAY_MS;
      if (!short && q.pinged.get(p.id, day).n >= TURN_PINGS_PER_DAY) return null;
      q.ping.run(otherOf(d, p.id) ?? p.id, p.id, day, now());
    }
    const en = enOf(p);
    const body = typeof text === 'function' ? text(en) : text;
    return notify(p.id, `${body}\n\n${en ? '/muteall — no duel messages either' : '/muteall — не писать и о дуэлях'}`,
      { button: Array.isArray(button) ? button[en ? 1 : 0] : button, params, silent: !daytime() })
      .catch((e) => { log.warn?.('[duels]', e.message); return null; });
  }

  /**
   * Сообщение без ожидания: ответ игре не ждёт Telegram. Всё, что меняет базу
   * сразу (scheduleBot), turnNotice делает до первого await.
   */
  const later = (p) => { p.catch((e) => log.warn?.('[duels] сообщение', e.message)); };

  const nameOf = (id) => players.byId(id)?.name ?? 'соперник';
  /** Срок хода словами на языке получателя: «24 часа» / «24 hours». */
  const perOf = (d, en) => (en ? turnTime(turnMsFor(d)).textEn : turnTime(turnMsFor(d)).text);

  /**
   * Очередь у бота: он «думает» столько минут, сколько думал бы человек при
   * этом сроке (duelTime.js think: на 10 минут — 1–3, на час — 2–6, на
   * сутки — 3–10, на 3 дня — 5–20), в любое время суток (ночью сообщение придёт без звука —
   * ping), потом ход разыгрывает игра соперника, а ему бот напишет «твой
   * ход» (tick). Срок хода бота — от этой минуты, как у человека.
   */
  function scheduleBot(d) {
    const t = now();
    const tt = turnTime(turnMsFor(d));
    const [lo, hi] = tt.think;
    const due = t + (lo + Math.floor(Math.random() * (hi - lo + 1))) * 60_000;
    q.botDue.run(due, due + tt.ms, d.id);
    q.notified.run(d.id);
  }

  async function turnNotice(d, skippedBy = null, { late = false } = {}) {
    const to = moverOf(d);
    if (!to) return null;
    if (simOf(to)) { scheduleBot(d); return null; }
    const foe = nameOf(otherOf(d, to));
    const long = turnMsFor(d) >= DAY_MS;
    // Короткий срок: не начал вовремя — вызов отменится (см. шапку), об этом сразу
    const invite = (en) => {
      const per = perOf(d, en);
      if (en) {
        return long ? `Take turns whenever it suits you — you move first. ${per} per move.`
          : `Quick duel: ${per} per move, you move first. Don't start in time — the challenge is cancelled.`;
      }
      return long ? `Ходите по очереди, когда удобно, — твой ход первый. На ход ${per}.`
        : `Быстрая дуэль: на ход ${per}, твой ход первый. Не начнёшь вовремя — вызов отменится.`;
    };
    const why = (en) => (!skippedBy ? '' : en ? `\n${foe} didn't move in time — their turn was skipped.`
      : `\n${foe} не успел походить — его ход пропущен.`);
    const sent = d.turn === 1 && !skippedBy
      ? await ping(d, to, (en) => (en ? `⚔️ ${foe} challenges you to a duel in Smiles!\n${invite(en)}`
        : `⚔️ ${foe} зовёт тебя на дуэль в Smiles!\n${invite(en)}`), 'turn', ['⚔️ Сделать ход', '⚔️ Make a move'], { late })
      : await ping(d, to, (en) => (en ? `⚔️ Your turn against ${foe}!${why(en)}\nDuel: ${perOf(d, en)} per move.`
        : `⚔️ Твой ход против ${foe}!${why(en)}\nДуэль: на ход ${perOf(d, en)}.`), 'turn', undefined, { late });
    // Написали — отмечаем; не написали («смотрит») — tick проверит позже
    if (sent || late) q.notified.run(d.id);
    return sent;
  }

  async function resultNotice(d, { only = null } = {}) {
    const why = { resign: 'сдался', timeout: 'пропустил три хода подряд' }[d.reason] ?? null;
    const whyEn = { resign: 'resigned', timeout: 'missed three turns in a row' }[d.reason] ?? null;
    // Проигравший у пола 1000 теряет меньше (или ничего) — пишем как есть
    const lost = d.loss ?? d.delta;
    for (const id of [d.p1, d.p2]) {
      if (!id || (only && id !== only)) continue;
      const foe = nameOf(otherOf(d, id));
      const text = (en) => {
        if (en) {
          if (!d.winner) return `🤝 Duel against ${foe} — a draw.`;
          if (d.winner === id) return `🏆 You won the duel against ${foe}!${whyEn ? ` Your opponent ${whyEn}.` : ''}${d.delta ? ` Rating +${d.delta}.` : ''}`;
          const rating = d.delta == null ? '' : lost > 0 ? ` Rating −${lost}.` : ' Rating stays at 1000 — it never goes lower.';
          return `You lost the duel against ${foe}${whyEn ? `: you ${whyEn}` : ''}.${rating} Rematch?`;
        }
        if (!d.winner) return `🤝 Дуэль против ${foe} — ничья.`;
        if (d.winner === id) return `🏆 Победа в дуэли против ${foe}!${why ? ` Соперник ${why}.` : ''}${d.delta ? ` Рейтинг +${d.delta}.` : ''}`;
        const rating = d.delta == null ? '' : lost > 0 ? ` Рейтинг −${lost}.` : ' Рейтинг остаётся 1000 — ниже он не опускается.';
        return `Дуэль против ${foe} проиграна${why ? `: ты ${why}` : ''}.${rating} Реванш?`;
      };
      await ping(d, id, text, 'result', ['🎬 Открыть дуэль', '🎬 Open the duel']);
    }
  }

  /**
   * Короткий срок, а mover так и не начал: дуэль отменена без рейтинга —
   * обоим, кнопкой в список дуэлей (в отменённой партии смотреть нечего).
   */
  async function noshowNotice(d, mover) {
    const other = otherOf(d, mover);
    await ping(d, mover, (en) => (en
      ? `Duel against ${nameOf(other)} cancelled: you had ${perOf(d, en)} per move but didn't make the first one. Rating unchanged.`
      : `Дуэль против ${nameOf(other)} отменена: на ход было ${perOf(d, en)}, а первый ход ты не сделал. Рейтинг не меняется.`),
    'result', ['⚔️ Дуэли', '⚔️ Duels'], { params: '?duels=1' });
    await ping(d, other, (en) => (en
      ? `${nameOf(mover)} didn't make the first move in time (${perOf(d, en)} per move) — the duel is cancelled, `
        + 'rating unchanged. Challenge them when they are in the game, or pick a longer time.'
      : `${nameOf(mover)} не успел сделать первый ход (на ход было ${perOf(d, en)}) — дуэль отменена, `
        + 'рейтинг не меняется. Позови, когда он будет в игре, или выбери срок подлиннее.'), 'result', ['⚔️ Дуэли', '⚔️ Duels'], { params: '?duels=1' });
  }

  // ------------------------------------------------------------- действия

  /**
   * Дуэль окончена с победителем — рейтинг обоим, как за бой по сети (Эло,
   * одно число на двоих). Ничья и отменённая — без рейтинга. Раз на дуэль:
   * delta пишется один раз. Зовётся внутри той же транзакции, что и finish.
   * @returns {{winnerId, loserId, before, after} | null} для «обогнал друга»
   */
  function rateDuel(id) {
    const d = q.byId.get(id);
    if (!d || d.status !== 'finished' || !d.winner || !d.p1 || !d.p2 || d.delta != null) return null;
    const loserId = d.winner === d.p1 ? d.p2 : d.p1;
    const w = players.byId(d.winner), l = players.byId(loserId);
    if (!w || !l) return null;
    const r = settle(w.rating, l.rating);
    // Бот-победитель — не выше потолка своего уровня (simbots); delta — сколько потерял проигравший
    const after = w.sim ? cappedWin(w.sim, w.rating, r.winner, players.leaderRating()) : r.winner;
    players.rate(w.id, after, l.id, r.loser);
    q.setDelta.run(r.delta, r.loss, d.id);
    return { winnerId: w.id, loserId: l.id, before: w.rating, after, delta: r.delta };
  }

  /** Победитель мог обогнать друзей и соперников: лента, лиги, сообщения (onRated из createApp). */
  function afterRated(rated) {
    if (rated) onRated(rated);
  }

  /** Доигранные партии с победителем — для «Последних боёв» в профиле. */
  function history(meId, limit = 20) {
    return q.done.all({ p: meId, limit }).map((d) => {
      const foe = pub(d.p1 === meId ? d.p2 : d.p1, meId);
      const won = d.winner ? d.winner === meId : null;
      return {
        kind: 'chess', at: d.finished_at, won, status: d.winner ? 'confirmed' : 'draw',
        delta: d.delta == null ? null : (won ? d.delta : -(d.loss ?? d.delta)),
        opponent: foe ? { id: foe.id, name: foe.name, photo: foe.photo } : null,
      };
    });
  }

  /** Список моих дуэлей: идущие и доигранные за неделю. */
  function list(meId) {
    const items = q.mine.all({ p: meId, since: now() - FINISHED_SHOWN }).map((d) => view(d, meId));
    return { items, myTurn: items.filter((x) => x.myTurn).length, max: MAX_ACTIVE };
  }

  /**
   * Новая дуэль: с другом (opponent) или ссылкой (link). Обычно создатель
   * ходит первым и тут же делает первый ход.
   *
   * theyFirst — вызов «позвал и ушёл»: первым ходит тот, кого позвали.
   * С другом — бот сразу пишет ему «твой ход»; ссылкой — создатель не
   * ходит, а принявший ссылку станет первым (join). Незанятый вызов-ссылка
   * у игрока один: карточку шлют в разные чаты — дуэль та же, кто первым
   * принял, тот и соперник (свой на каждый срок). Ждать никому не надо: о
   * ходе пишет бот.
   *
   * turnMs — срок хода (duelTime.js TURN_TIMES); чего там нет (и старый
   * клиент без поля) — 1 день. Реванш присылает срок прошлой дуэли.
   */
  function create(me, { opponent = null, code: playerCode = null, link = false, theyFirst = false, turnMs = null, chatId = null } = {}) {
    const t = now();
    const per = turnMsOf(turnMs);
    // Вызов из группы — только «позвал и ушёл» ссылкой (server/groups.mjs)
    const chat = link && theyFirst && Number.isSafeInteger(chatId) && chatId !== 0 ? chatId : null;
    if (link && theyFirst) {
      const open = q.openInvite.get(me.id, t - OPEN_TTL, per, chat ?? 0);
      if (open) return { duel: view(open, me.id), ...(chat ? { existing: true } : {}) };
    }
    const seed = randomInt(1, 2 ** 31);
    if (link) {
      if (slotsFull(me.id, null)) return busy();
      const id = q.add.run(me.id, null, code(), seed, 'open', theyFirst ? null : t + per, t, t, per).lastInsertRowid;
      if (chat) q.setChat.run(chat, id);
      return { duel: view(q.byId.get(id), me.id) };
    }
    // Вызвать можно любого: друга, знакомого, игрока из рейтинга или по
    // коду. От потока вызовов держат лимит на создание (index.mjs), не
    // больше MAX_ACTIVE дуэлей у каждого, одна идущая дуэль на пару и /muteall
    // opponent — публичный id (из рейтинга, друзей, ?rival=) или прежний tg…/u…
    const f = playerCode ? players.byCode(playerCode) : players.resolve(opponent);
    if (!f || f.banned_at) return { status: 404, error: playerCode ? 'нет игрока с таким кодом' : 'нет такого игрока' };
    if (f.id === me.id) return { status: 400, error: playerCode ? 'это твой собственный код' : 'нельзя вызвать себя' };
    const going = q.between.get({ a: me.id, b: f.id });
    if (going) return { duel: view(going, me.id), existing: true };
    // Мои слоты с ботами кончились — для меня это «соперник занят»: бот выглядит человеком
    if (slotsFull(me.id, f.id)) return simOf(f.id) && !simOf(me.id) ? { status: 409, error: `у ${f.name} уже ${MAX_ACTIVE} дуэлей` } : busy();
    if (slotsFull(f.id, me.id)) return { status: 409, error: `у ${f.name} уже ${MAX_ACTIVE} дуэлей` };
    const [p1, p2] = theyFirst ? [f.id, me.id] : [me.id, f.id];
    const id = q.add.run(p1, p2, null, seed, 'active', t + per, t, t, per).lastInsertRowid;
    const d = q.byId.get(id);
    // Создатель, который ходит сам, про свой ход знает; позванному — пишем
    if (theyFirst) turnNotice(d).catch((e) => log.warn?.('[duels] вызов', e.message));
    else q.notified.run(d.id);
    return { duel: view(d, me.id) };
  }

  /**
   * «⚔️ ДУЭЛЬ»: соперник по силе одним тапом. Живой — если кто-то рядом по
   * рейтингу заходил за последние сутки и не занят; иначе — бот, если боты
   * включены. Ходит первым тот, кто нажал: он здесь и готов. На короткий
   * срок (меньше суток) живой — только тот, кто в игре прямо сейчас
   * (заходил за SHORT_ONLINE): позвать на 10 минут ушедшего спать — значит
   * отменённая дуэль.
   */
  function random(me, { turnMs = null } = {}) {
    if (slotsFull(me.id, null)) return busy();
    const per = turnMsOf(turnMs);
    // Бот — только пока свободны слоты дуэлей с ботами (MAX_BOT_DUELS)
    const botsOn = !['off', 'hide'].includes(q.simMode.get()?.value) && botCount(me.id) < MAX_BOT_DUELS;
    const foe = q.pickHuman.get({ me: me.id, r: me.rating, since: now() - (per < DAY_MS ? SHORT_ONLINE : DAY_MS) })
      ?? (botsOn ? q.pickBot.get({ me: me.id, r: me.rating }) : null);
    if (!foe) return { status: 404, error: 'сейчас некого подобрать — позови друга' };
    return create(me, { opponent: foe.id, turnMs: per });
  }

  /**
   * «Кого вызвать» → «По рейтингу»: до RIVALS_N соперников ближе всех по
   * рейтингу (люди, заходившие за две недели, и боты — они выглядят людьми).
   */
  function rivals(me) {
    const bots = !['off', 'hide'].includes(q.simMode.get()?.value) && botCount(me.id) < MAX_BOT_DUELS;
    const rows = q.rivals.all({ me: me.id, r: me.rating, since: now() - 14 * 86400_000, bots: bots ? 1 : 0, n: RIVALS_N });
    return {
      rating: me.rating,
      items: rows.map((r) => ({
        id: players.idFor(r.id, me.id), name: r.name, photo: r.photo ?? null, rating: r.rating,
        wins: r.wins, losses: r.losses, skin: safeSkin(r.skin), seenAt: r.seen_at,
      })),
    };
  }

  /** Принять дуэль по коду ссылки. */
  function join(me, rawCode) {
    const d = q.byCode.get(String(rawCode ?? '').toUpperCase());
    if (!d || d.status !== 'open') return { status: 404, error: 'дуэль уже началась или отменена' };
    if (d.p1 === me.id) return { duel: view(d, me.id) };
    // Вызов из группы принимают только люди с Telegram (кто в чате — groups.checkJoin)
    if (d.chat_id && (simOf(me.id) || !me.tg_id)) return { status: 403, error: 'этот вызов — для участников чата' };
    if (slotsFull(me.id, d.p1)) return busy();
    const t = now();
    // Создатель ещё не ходил (вызов «позвал и ушёл») — первым ходит принявший;
    // иначе первый ход уже сделан, и часы второго идут с этой минуты
    if (d.turn === 1) q.joinFirst.run(me.id, t + turnMsFor(d), t, d.id);
    else q.join.run(me.id, t + turnMsFor(d), t, d.id);
    // Принявший ходит сейчас и сам — писать ему «твой ход» не о чем
    q.notified.run(d.id);
    const fresh = q.byId.get(d.id);
    if (fresh.chat_id) {
      try { onJoined(fresh); } catch (e) { log.warn?.('[duels] группа: принят', e.message); }
    }
    return { duel: view(fresh, me.id) };
  }

  /** Дуэль целиком, с историей ходов. Отмечает, что игрок её смотрит. */
  function get(meId, id) {
    const d = own(meId, id);
    if (!d) return null;
    (d.p1 === meId ? q.seen1 : q.seen2).run(now(), d.id);
    return view(d, meId, { withTurns: true });
  }

  /**
   * Ход игрока. Повтор того же хода (сеть оборвалась после записи) — не
   * ошибка, а тот же ответ: клиент шлёт, пока не услышит «принято».
   */
  async function submit(me, id, body) {
    const d = own(me.id, id);
    if (!d) return { status: 404, error: 'нет такой дуэли' };
    return record(d, me, me.id, body);
  }

  /**
   * Ход бота, разыгранный у соперника-человека (me): записывается от имени
   * бота. Только когда ход бота наступил (bot_due) и только его соперником.
   */
  async function submitBot(me, id, body) {
    const d = own(me.id, id);
    if (!d) return { status: 404, error: 'нет такой дуэли' };
    const n = Number(body.turn);
    const was = Number.isSafeInteger(n) ? q.turn.get(d.id, n) : null;
    if (was && simOf(was.player_id) && was.kind === 'move') return { duel: view(q.byId.get(d.id), me.id), repeated: true };
    if (!botReadyFor(d, me.id)) return { status: 409, error: 'сейчас не ход соперника', duel: view(d, me.id) };
    return record(d, me, moverOf(d), body);
  }

  /** Записать ход moverId (сам игрок или бот, чей ход он разыграл); me — кто прислал. */
  async function record(d, me, moverId, body) {
    const n = Number(body.turn);
    const was = Number.isSafeInteger(n) ? q.turn.get(d.id, n) : null;
    if (was && was.player_id === moverId && was.kind === 'move') return { duel: view(q.byId.get(d.id), me.id), repeated: true };
    if (d.status !== 'active' && !(d.status === 'open' && d.turn === 1)) return { status: 409, error: 'дуэль окончена', duel: view(d, me.id) };
    if (isInvite(d)) return { status: 409, error: 'первым ходит тот, кто примет вызов', duel: view(d, me.id) };
    if (n !== d.turn) return { status: 409, error: 'этот ход уже не твой', duel: view(d, me.id) };
    if (moverOf(d) !== moverId) return { status: 409, error: 'сейчас ход соперника', duel: view(d, me.id) };

    const state = body.state;
    const cmds = Array.isArray(body.cmds) ? body.cmds : null;
    const over = body.over === true;
    const winner = over ? Number(body.winner) : null;
    if (!state || typeof state !== 'object' || !Array.isArray(state.worms) || !cmds || cmds.length > 600) {
      return { status: 400, error: 'плохой ход' };
    }
    // Очередь после хода — у соперника и со следующим номером: иначе
    // история разъедется у следующего, кто будет её восстанавливать
    if (over ? ![0, 1, -1].includes(winner) : (state.turn !== n + 1 || state.team !== n % 2)) {
      return { status: 400, error: 'ход не сходится с очередью' };
    }
    // Конец партии — только если его подтверждает сам снимок (см. outcomeFits)
    if (over && !outcomeFits(state, winner)) {
      log.warn?.(`[duels] дуэль ${d.id}, ход ${n}: итог ${winner} не сходится со снимком — отклонён (${me.id})`);
      return { status: 400, error: 'плохой ход' };
    }
    const hash = typeof body.hash === 'string' ? body.hash.slice(0, 32) : null;
    const t = now();
    const odd = suspicions(parse(q.lastMove.get(d.id)?.state), state, { n, team: d.p1 === me.id ? 0 : 1, cmds });
    let rated = null;
    const fin = tx(db, () => {
      q.addTurn.run(d.id, n, moverId, 'move', JSON.stringify(cmds), JSON.stringify(state), hash, t);
      q.dropTracks.run(d.id, n);
      // Как у меня сошёлся последний восстановленный ход (prevTurn; за
      // пропуском свёртки нет — тогда это ход до него)
      const pn = Number.isSafeInteger(body.prevTurn) && body.prevTurn < n ? body.prevTurn : n - 1;
      const prev = pn >= 1 ? q.turn.get(d.id, pn) : null;
      if (prev?.kind === 'move' && typeof body.prevHash === 'string') {
        q.seenHash.run(body.prevHash.slice(0, 32), d.id, pn);
        if (prev.hash && prev.hash !== body.prevHash) {
          log.warn?.(`[duels] дуэль ${d.id}, ход ${pn}: состояние разошлось ${prev.hash} != ${body.prevHash}`);
        }
      }
      // Приславший здесь — его пропуски подряд кончились и тогда, когда он разыграл ход бота
      const s1 = d.p1 === moverId || d.p1 === me.id ? 0 : d.skips1, s2 = d.p2 === moverId || d.p2 === me.id ? 0 : d.skips2;
      if (over) {
        const w = winner === -1 ? null : (winner === 0 ? d.p1 : d.p2);
        q.finish.run(w, winner === -1 ? 'draw' : 'kill', t, t, d.id);
        rated = rateDuel(d.id);
        return true;
      }
      // Ходить дальше некому (ссылку ещё не приняли) — часы стоят
      const nextMover = (n + 1) % 2 === 1 ? d.p1 : d.p2;
      q.next.run(n + 1, nextMover ? t + turnMsFor(d) : null, s1, s2, t, d.id);
      q.botDue.run(null, nextMover ? t + turnMsFor(d) : null, d.id);
      return false;
    });
    if (odd.length) {
      const line = `дуэль ${d.id}, ход ${n}: ${odd.join('; ')}`;
      log.warn?.(`[duels] подозрительно: ${line} (${me.id})`);
      try { onSuspect(me.id, line); } catch (e) { log.warn?.('[duels] подозрительный ход: запись', e.message); }
    }
    const fresh = q.byId.get(d.id);
    afterRated(rated);
    if (fin) ended(d.id);
    if (fin) later(resultNotice(fresh, simOf(moverId) ? { only: me.id } : {}));
    // Ход бота разыграл сам соперник — он прямо сейчас ходит, писать незачем
    else if (moverId !== me.id) q.notified.run(fresh.id);
    else later(turnNotice(fresh));
    return { duel: view(fresh, me.id) };
  }

  /** Сдаться. Ссылку, которую никто не принял, — просто отменить. */
  async function resign(me, id) {
    const d = own(me.id, id);
    if (!d) return { status: 404, error: 'нет такой дуэли' };
    if (d.status !== 'open' && d.status !== 'active') return { status: 409, error: 'дуэль уже окончена' };
    const t = now();
    if (!d.p2) {
      q.cancel.run(t, t, d.id);
      ended(d.id);
      return { duel: view(q.byId.get(d.id), me.id) };
    }
    const rated = tx(db, () => {
      q.finish.run(otherOf(d, me.id), 'resign', t, t, d.id);
      return rateDuel(d.id);
    });
    afterRated(rated);
    ended(d.id);
    const fresh = q.byId.get(d.id);
    later(resultNotice(fresh, { only: otherOf(d, me.id) }));
    return { duel: view(fresh, me.id) };
  }

  /**
   * Соперник открыл оконченную дуэль и восстановил последний ход (net/duel.js
   * _confirmEnd): body {turn, hash, winner} — свёртка итога, которая вышла у
   * него, и кто победил по его сцене (0, 1, -1 — ничья). Только тот, кто не
   * ходил последним, только дуэль, кончившаяся ходом (kill, draw), только
   * дуэль двух людей (ход бота разыгрывает сам человек — подтверждать
   * некому) и только первый ответ: дальше — как есть.
   *
   * Совпало — check_status = ok. Не совпало — disputed: обе свёртки и обе
   * версии итога в базе, админу — строка (onDisputed), в журнал — warn.
   * Рейтинг и победитель НЕ меняются: жалоба — тоже лишь слово клиента
   * (проигравший с подправленным клиентом иначе откатывал бы любую честную
   * дуэль), а честный рассинхрон последнего хода не должен стоить победы.
   * Решает админ; счётчик спорных — в сводке и карточке игрока.
   *
   * Чего это не ловит: свёртку зритель считает по сцене, собранной из
   * присланного снимка (applyState), — снимок, подделанный вместе со
   * свёрткой (или ход, подправленный в самой игре до снимка), сойдётся.
   * Ловит правку тела запроса без пересчёта свёртки и рассинхрон.
   * @returns {{check: string|null}}
   */
  function confirm(me, id, body) {
    const d = own(me.id, id);
    if (!d) return { status: 404, error: 'нет такой дуэли' };
    const none = { check: d.check_status ?? null };
    if (d.status !== 'finished' || !['kill', 'draw'].includes(d.reason) || d.check_status) return none;
    if (simOf(d.p1) || simOf(d.p2)) return none;
    const last = q.lastTurn.get(d.id);
    if (!last || last.kind !== 'move' || last.player_id === me.id) return none;
    const n = Number(body?.turn), winner = Number(body?.winner);
    const hash = typeof body?.hash === 'string' ? body.hash.slice(0, 32) : null;
    if (n !== last.n || !hash || ![0, 1, -1].includes(winner)) return { status: 400, error: 'плохой ход' };
    const claimed = d.winner ? (d.winner === d.p1 ? 0 : 1) : -1;
    const ok = (!last.hash || last.hash === hash) && winner === claimed;
    const t = now();
    tx(db, () => {
      if (q.checked.run(ok ? 'ok' : 'disputed', me.id, hash, winner, t, d.id).changes) q.seenHash.run(hash, d.id, last.n);
    });
    const fresh = q.byId.get(d.id);
    if (fresh.check_status === 'disputed' && fresh.check_at === t) {
      const line = `дуэль ${d.id}: итог спорный — у ${nameOf(last.player_id)} (${last.player_id}) ход ${last.n} ${last.hash} победа ${claimed},`
        + ` у ${nameOf(me.id)} (${me.id}) ${hash} победа ${winner}`
        + (d.winner && d.delta ? `; рейтинг не тронут (+${d.delta}/−${d.loss ?? d.delta})` : '');
      log.warn?.(`[duels] ${line}`);
      try { onDisputed(fresh, line); } catch (e) { log.warn?.('[duels] спорная: оповещение', e.message); }
    }
    return { check: fresh.check_status ?? null };
  }

  // ------------------------------------------------------------- по часам

  /**
   * Срок хода бота вышел: разыграть его должна была игра человека, а он не
   * открыл дуэль. Пропуск — человеку; ход остаётся тем же и ждёт ещё срок.
   * Третий подряд — поражение, а на коротком сроке не ходивший ни разу —
   * отмена, как у людей. @returns {Promise<'cancelled'|'lost'|'skipped'>}
   */
  function missedBotTurn(d, t) {
    const human = otherOf(d, moverOf(d));
    if (turnMsFor(d) < DAY_MS && !q.moved.get(d.id, human)) {
      q.noshow.run(t, t, d.id);
      ended(d.id);
      outbox.push(() => noshowNotice(q.byId.get(d.id), human));
      return 'cancelled';
    }
    const s1 = d.skips1 + (d.p1 === human ? 1 : 0), s2 = d.skips2 + (d.p2 === human ? 1 : 0);
    const missed = d.p1 === human ? s1 : s2;
    const lost = tx(db, () => {
      q.extend.run(t + turnMsFor(d), s1, s2, d.id);
      if (missed < MAX_SKIPS) return false;
      q.finish.run(moverOf(d), 'timeout', t, t, d.id);
      afterRated(rateDuel(d.id));
      return true;
    });
    const fresh = q.byId.get(d.id);
    if (lost) {
      ended(d.id);
      outbox.push(() => resultNotice(fresh));
      return 'lost';
    }
    const foe = nameOf(moverOf(d));
    outbox.push(() => ping(fresh, human, (en) => (en
      ? `⏳ You didn't answer ${foe} in time: miss ${missed} of ${MAX_SKIPS} in a row — the last one is a loss.\nYour turn is still waiting: ${perOf(d, en)} more.`
      : `⏳ Ты не ответил ${foe} вовремя: пропуск ${missed} из ${MAX_SKIPS} подряд, последний — поражение.\nТвой ход ещё ждёт: на него ${perOf(d, en)}.`),
    'turn', undefined, { late: true }));
    return 'skipped';
  }

  const outbox = [];       // сообщения о просроченных ходах: функции, шлёт tick
  let sending = false;     // tick сейчас ждёт Telegram

  /**
   * Просроченные ходы — только база, без ожиданий: когда Telegram молчит,
   * каждая отправка висит до 10 секунд, и сроки остальных дуэлей стояли.
   */
  function expire(t, out) {
    for (const d of q.due.all(t)) {
      try {
        const mover = moverOf(d);
        if (!mover) continue;
        if (simOf(mover)) { out[missedBotTurn(d, t)]++; continue; }
        // Короткий срок, а не успел тот, кто ещё ни разу не ходил: вызов не
        // принят — отмена без рейтинга (шапка)
        if (turnMsFor(d) < DAY_MS && !q.moved.get(d.id, mover)) {
          q.noshow.run(t, t, d.id);
          out.cancelled++;
          ended(d.id);
          outbox.push(() => noshowNotice(q.byId.get(d.id), mover));
          continue;
        }
        const lost = tx(db, () => {
          q.addTurn.run(d.id, d.turn, mover, 'skip', null, null, null, t);
          const s1 = d.p1 === mover ? d.skips1 + 1 : d.skips1, s2 = d.p2 === mover ? d.skips2 + 1 : d.skips2;
          if (Math.max(s1, s2) >= MAX_SKIPS) {
            q.next.run(d.turn + 1, null, s1, s2, t, d.id);
            q.finish.run(otherOf(d, mover), 'timeout', t, t, d.id);
            afterRated(rateDuel(d.id));
            return true;
          }
          q.next.run(d.turn + 1, t + turnMsFor(d), s1, s2, t, d.id);
          return false;
        });
        const fresh = q.byId.get(d.id);
        if (lost) {
          ended(d.id);
          out.lost++;
          outbox.push(() => resultNotice(fresh));
          continue;
        }
        out.skipped++;
        // Ход бота назначается сразу; человеку пишем, если к отправке ход всё ещё его
        if (simOf(moverOf(fresh))) scheduleBot(fresh);
        else {
          outbox.push(() => {
            const f = q.byId.get(d.id);
            return f?.status === 'active' && f.turn === fresh.turn ? turnNotice(f, mover) : null;
          });
        }
      } catch (e) { log.warn?.(`[duels] срок хода, дуэль ${d.id}: ${e.message}`); }
    }
  }

  async function flush() {
    while (outbox.length) {
      try { await outbox.shift()(); } catch (e) { log.warn?.('[duels] сообщение', e.message); }
    }
  }

  /**
   * Раз в полминуты (как турниры и напоминания): просроченные ходы —
   * пропуск, поражение или (короткий срок, не начавший) отмена; незадолго
   * до срока — напоминание; ссылки, которые неделю никто не принял, — отмена.
   * @returns {Promise<{skipped: number, lost: number, cancelled: number, reminded: number, late: number}>}
   */
  async function tick() {
    const out = { skipped: 0, lost: 0, cancelled: 0, reminded: 0, late: 0 };
    const t = now();
    expire(t, out);
    if (sending) return out;     // прошлый проход ещё шлёт — он же разберёт и новое
    sending = true;
    try {
      await flush();
      // «Твой ход» не писали, потому что игрок смотрел дуэль, — а он ушёл,
      // не дождавшись: новое состояние так и не открыл. Досылаем
      for (const old of q.unnotified.all(t - NOTIFY_LATE)) {
        // Как выше: после await строка могла устареть — берём свежую, тот же ход
        const d = q.byId.get(old.id);
        if (!d || d.status !== 'active' || d.turn !== old.turn) continue;
        const mover = moverOf(d);
        const seen = mover === d.p1 ? d.seen1 : d.seen2;
        if (seen && seen > d.updated_at) { q.notified.run(d.id); continue; }
        if (await turnNotice(d, null, { late: true })) out.late++;
      }
      for (const old of q.remindDue.all({ now: t })) {
        const d = q.byId.get(old.id);
        if (!d || d.status !== 'active' || d.turn !== old.turn) continue;
        q.reminded.run(d.id);
        // На ходу бота ждём человека: его игра этот ход и разыграет
        const to = simOf(moverOf(d)) ? otherOf(d, moverOf(d)) : moverOf(d);
        const foe = nameOf(otherOf(d, to));
        // Короткий срок и ещё не начал — пропуск отменит вызов, а не отнимет ход
        const fresh = turnMsFor(d) < DAY_MS && !q.moved.get(d.id, to);
        const tt = turnTime(turnMsFor(d));
        const ok = await ping(d, to, (en) => (en
          ? `⏳ ${tt.remindEn} left to move against ${foe}.\n`
            + (fresh ? "Miss it and the duel is cancelled." : `Miss it and you lose the turn; ${MAX_SKIPS} missed turns in a row is a loss.`)
          : `⏳ Осталось ${tt.remindText} на ход против ${foe}.\n`
            + (fresh ? 'Не успеешь — дуэль отменится.' : `Не успеешь — ход пропадёт, а ${MAX_SKIPS} пропуска подряд — поражение.`)));
        if (ok) out.reminded++;
      }
      for (const { id } of q.staleOpen.all(t - OPEN_TTL)) { q.cancel.run(t, t, id); ended(id); }
      // Бот «сходил» — человеку «твой ход»: сам ход разыграет его игра
      for (const old of q.botReady.all(t)) {
        // Как выше: пока слали прошлым, дуэль могла уйти вперёд
        const d = q.byId.get(old.id);
        if (!d || d.status !== 'active' || d.turn !== old.turn) continue;
        q.botPinged.run(d.id);
        const human = otherOf(d, moverOf(d));
        const foe = nameOf(moverOf(d));
        const first = (q.turns.all(d.id) ?? []).length === 0;
        await ping(d, human, (en) => {
          const per = perOf(d, en);
          if (en) return first ? `⚔️ ${foe} made the first move in your duel!\nYour reply — ${per} per move.` : `⚔️ Your turn against ${foe}!\nDuel: ${per} per move.`;
          return first ? `⚔️ ${foe} сделал первый ход в дуэли!\nТвой ответ — на ход ${per}.` : `⚔️ Твой ход против ${foe}!\nДуэль: на ход ${per}.`;
        }, 'turn', undefined, { late: true });
      }
      await flush();
    } finally {
      sending = false;
    }
    return out;
  }

  return {
    list, create, random, rivals, join, get, submit, submitBot, resign, confirm, tick, view, history,
    byId: (id) => q.byId.get(Number(id)),
    byCode: (c) => q.byCode.get(String(c ?? '').toUpperCase()) ?? null,
  };
}
