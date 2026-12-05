/**
 * Игра в групповых чатах — правила и учёт (тексты и отправка в Telegram —
 * server/bot/groups.mjs).
 *
 *   • группа (tg_group): бота добавили — register, выгнали — left (молчим,
 *     открытые вызовы группы отменяются), группа стала супергруппой —
 *     migrate (у неё новый chat_id);
 *   • открытый вызов (challenge): дуэль-ссылка «позвал и ушёл» с chat_id
 *     (duels.create({chatId})), карточка в чате. Принимает любой участник,
 *     кроме автора и ботов-игроков: duels.join + checkJoin (getChatMember;
 *     Telegram без прав админа может не ответить — тогда пускаем);
 *   • участники (tg_group_member): кто создавал или принимал вызов из чата;
 *   • «Лучший стрелок чата» (table): победы в дуэлях из этого чата за
 *     неделю (понедельник 00:00 по поясу бота) и за всё время. Одна пара
 *     (победитель → проигравший) даёт не больше PAIR_CAP побед в неделю —
 *     накрутка двумя аккаунтами упирается в потолок. Боты-игроки (sim) и
 *     забаненные в таблицу и сундук не попадают;
 *   • недельный сундук (CHEST): сумма побед участников за неделю → уровень.
 *     По итогам недели (tick → settle) каждому, кто доиграл из чата хоть
 *     одну дуэль, — монеты и коробки (таблица bonus, reason 'chat-chest':
 *     игра заберёт сама, как подарок админа). Нужно CHEST_MIN_PLAYERS разных
 *     игроков — иначе сундук не открывается (двое с двумя аккаунтами не
 *     фармят). Подводится один раз (group_chest, ключ chat_id+week); после
 *     простоя — все пропущенные недели по порядку (до CHEST_CATCHUP).
 *
 * Что слать в чат, лежит в базе (переживает перезапуск) и забирается
 * отправителем (out().pump — server/bot/groups.mjs) по кусочку, в пределах
 * лимитов Telegram:
 *   cards(chat)   — карточки вызовов, у которых сменилось состояние
 *                   (duel.chat_card ≠ состояние дуэли);
 *   results(chat) — доигранные дуэли, итог которых ещё не выложен (chat_posted);
 *   chests(chat)  — подведённые сундуки (group_chest.posted = 0);
 *   board         — tg_group.board_dirty: таблица изменилась.
 * Хуки дуэлей (onJoined, onEnd) только отмечают работу и зовут out().pump
 * без full (карточка вызова — сразу); итоги, сундук и таблица — в tick.
 *
 * Экспорт: createGroups, CHEST, PAIR_CAP, CHEST_MIN_PLAYERS, chestLevel.
 * Зовут: server/index.mjs (сборка, хуки дуэлей), server/bot/groups.mjs,
 * server/routes/duels.mjs (checkJoin), server/ticker.mjs (tick).
 *
 * Подводные камни: chat_id у групп отрицательный (-100… у супергрупп) —
 * tgapi не считает его личным чатом, хуки 403 игроков его не трогают;
 * неделя — по BOT_TZ, без перехода на летнее время (Москва), всё время —
 * сумма недель, каждая со своим потолком пары.
 */
import { tzParts, zonedTime } from './lib/tz.js';
import { turnMsOf } from './lib/duelTime.js';
import { tx } from './db.mjs';

export const WEEK_MS = 7 * 86400_000;
/** Сколько побед одной пары (победитель → проигравший) идёт в зачёт за неделю. */
export const PAIR_CAP = 3;
/** Сундук открывается, если за неделю из чата играли хотя бы столько разных людей. */
export const CHEST_MIN_PLAYERS = 3;
/** Сервер лежал дольше недели: сколько последних пропущенных недель ещё подводить. */
export const CHEST_CATCHUP = 8;
/** Уровни сундука: сколько побед чата за неделю нужно и что получит каждый сыгравший. */
export const CHEST = Object.freeze([
  { level: 1, wins: 3, coins: 40, boxes: 0 },
  { level: 2, wins: 8, coins: 80, boxes: 0 },
  { level: 3, wins: 15, coins: 120, boxes: 1 },
  { level: 4, wins: 25, coins: 160, boxes: 1 },
  { level: 5, wins: 40, coins: 200, boxes: 2 },
].map(Object.freeze));
/** Итоги старше этого в чат уже не выкладываем (бот лежал, группа молчала). */
const RESULT_STALE = 2 * 86400_000;
/** Сколько строк в таблице чата. */
export const BOARD_ROWS = 10;

/** Уровень сундука по победам: {level, coins, boxes, next (побед до следующего) | null}. */
export function chestLevel(wins) {
  let cur = { level: 0, wins: 0, coins: 0, boxes: 0 };
  for (const c of CHEST) if (wins >= c.wins) cur = c;
  const nxt = CHEST.find((c) => c.wins > wins) ?? null;
  return { level: cur.level, coins: cur.coins, boxes: cur.boxes, wins, next: nxt ? nxt.wins - wins : null, nextLevel: nxt?.level ?? null };
}

/** Состояние дуэли для карточки в чате. */
export const cardState = (d) => ({ open: 'open', active: 'active', finished: 'done' }[d.status] ?? 'gone');

export function createGroups({ db, players, duels = () => null, api = null, out = () => null, limits = null,
  tz = 'Europe/Moscow', now = () => Date.now(), log = console }) {
  // Победы в дуэлях чата за окно [from, to): по парам, у каждой пары потолок за неделю
  const winsSql = `
    with w as (
      select d.winner as pid, (case when d.winner = d.p1 then d.p2 else d.p1 end) as lid,
             (d.finished_at - $anchor + 52000 * ${WEEK_MS}) / ${WEEK_MS} as wk, count(*) as n
      from duel d
      join player pw on pw.id = d.winner
      join player pl on pl.id = (case when d.winner = d.p1 then d.p2 else d.p1 end)
      where d.chat_id = $chat and d.status = 'finished' and d.winner is not null and d.p2 is not null
        and d.finished_at >= $from and d.finished_at < $to
        and pw.sim is null and pl.sim is null and pw.banned_at is null
      group by pid, lid, wk
    )
    select w.pid as id, p.name as name, sum(min(w.n, ${PAIR_CAP})) as wins
    from w join player p on p.id = w.pid
    group by w.pid order by wins desc, max(p.seen_at) desc limit $limit`;
  const q = {
    group: db.prepare('select * from tg_group where chat_id = ?'),
    add: db.prepare(`insert into tg_group (chat_id, title, username, lang, added_by, can_pin, added_at)
                     values ($chat, $title, $username, $lang, $by, $pin, $at)
                     on conflict (chat_id) do update set title = $title, username = $username,
                       left_at = null, can_pin = $pin, lang = coalesce($langNew, lang), added_by = coalesce(added_by, $by)`),
    touch: db.prepare('update tg_group set title = ?, username = ? where chat_id = ?'),
    pin: db.prepare('update tg_group set can_pin = ? where chat_id = ?'),
    left: db.prepare('update tg_group set left_at = ? where chat_id = ? and left_at is null'),
    // Бота выгнали — незанятые вызовы группы отменяются (как просроченная ссылка в duels.tick)
    cancelOpen: db.prepare(`update duel set status = 'cancelled', deadline = null, code = null, finished_at = $t,
                              updated_at = $t where chat_id = $chat and status = 'open' and p2 is null`),
    // Супергруппа: у чата новый id — переносим всё
    migGroup: db.prepare('update tg_group set chat_id = ? where chat_id = ?'),
    migMember: db.prepare('update or ignore tg_group_member set chat_id = ? where chat_id = ?'),
    migDuel: db.prepare('update duel set chat_id = ? where chat_id = ?'),
    migChest: db.prepare('update or ignore group_chest set chat_id = ? where chat_id = ?'),
    member: db.prepare(`insert into tg_group_member (chat_id, player_id, first_at, last_at) values (?, ?, ?, ?)
                        on conflict (chat_id, player_id) do update set last_at = excluded.last_at`),
    members: db.prepare(`select count(*) as n from tg_group_member m join player p on p.id = m.player_id
                         where m.chat_id = ? and p.sim is null`),
    wins: db.prepare(winsSql),
    // Сыгравшие из чата за окно: люди, доигравшие дуэль (с победителем или вничью)
    played: db.prepare(`select distinct p.id from duel d join player p on p.id in (d.p1, d.p2)
                        where d.chat_id = ? and d.status = 'finished' and d.p2 is not null
                          and d.finished_at >= ? and d.finished_at < ? and p.sim is null and p.banned_at is null`),
    games: db.prepare(`select count(*) as n from duel where chat_id = ? and status = 'finished' and p2 is not null
                         and finished_at >= ? and finished_at < ?`),
    setMsg: db.prepare('update duel set chat_msg = ?, chat_card = ? where id = ?'),
    setCard: db.prepare('update duel set chat_card = ? where id = ?'),
    cards: db.prepare(`select * from duel where chat_id = ? and chat_msg is not null
                         and coalesce(chat_card, '') != (case status when 'open' then 'open' when 'active' then 'active'
                                                           when 'finished' then 'done' else 'gone' end)
                       order by updated_at limit 20`),
    results: db.prepare(`select * from duel where chat_id = ? and status = 'finished' and p2 is not null
                           and chat_posted is null order by finished_at limit 30`),
    posted: db.prepare('update duel set chat_posted = ? where id = ?'),
    chests: db.prepare('select * from group_chest where chat_id = ? and posted = 0 order by week'),
    chestPosted: db.prepare('update group_chest set posted = 1 where chat_id = ? and week = ?'),
    chestAdd: db.prepare(`insert or ignore into group_chest (chat_id, week, wins, level, players, coins, boxes, created_at, posted)
                          values (?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    chestWeek: db.prepare('update tg_group set chest_week = ? where chat_id = ?'),
    chestDue: db.prepare('select chat_id from tg_group where coalesce(chest_week, 0) < ? limit 500'),
    gift: db.prepare(`insert into bonus (player_id, boxes, coins, skin, reason, ref, created_at)
                      values (?, ?, ?, null, 'chat-chest', ?, ?)`),
    board: db.prepare('update tg_group set board_msg = ?, board_week = ?, board_at = ?, board_dirty = 0 where chat_id = ?'),
    boardEdited: db.prepare('update tg_group set board_at = ?, board_dirty = 0 where chat_id = ?'),
    dirty: db.prepare('update tg_group set board_dirty = 1 where chat_id = ?'),
    pointer: db.prepare('update tg_group set pointer_at = ? where chat_id = ?'),
    // Чаты, где есть что слать (бот там ещё есть)
    busy: db.prepare(`select g.chat_id from tg_group g where g.left_at is null and (
                        g.board_dirty = 1
                        or exists (select 1 from group_chest c where c.chat_id = g.chat_id and c.posted = 0)
                        or exists (select 1 from duel d where d.chat_id = g.chat_id and d.status = 'finished'
                                     and d.p2 is not null and d.chat_posted is null)
                        or exists (select 1 from duel d where d.chat_id = g.chat_id and d.chat_msg is not null
                                     and coalesce(d.chat_card, '') != (case d.status when 'open' then 'open' when 'active' then 'active'
                                                                        when 'finished' then 'done' else 'gone' end)))
                      limit 200`),
  };

  /** Начало недели (понедельник 00:00 по поясу бота), мс. */
  function weekStart(ms = now()) {
    const p = tzParts(ms, tz);
    const back = (p.wd + 6) % 7;
    const mon = new Date(Date.UTC(p.y, p.m - 1, p.d - back));
    return zonedTime(tz, mon.getUTCFullYear(), mon.getUTCMonth() + 1, mon.getUTCDate(), 0);
  }
  /** Конец недели, начатой в from (следующий понедельник 00:00). */
  const weekEnd = (from) => weekStart(from + WEEK_MS + 12 * 3600_000);

  const byId = (chatId) => q.group.get(Number(chatId)) ?? null;
  const isActive = (chatId) => { const g = byId(chatId); return Boolean(g && !g.left_at); };
  /** Событие дуэли: поправить карточку вызова сейчас (итоги и таблица — по часам, tick). */
  const kick = (chatId) => {
    try { out()?.pump?.(chatId, { full: false })?.catch?.((e) => log.warn?.('[groups] отправка', e.message)); } catch (e) { log.warn?.('[groups] отправка', e.message); }
  };

  /**
   * Бота добавили в группу (или он узнал о ней из команды). lang — язык того,
   * кто добавил (только при добавлении: дальше группа его не меняет).
   */
  function register(chat, { by = null, lang = null, canPin = false } = {}) {
    const id = Number(chat?.id);
    if (!Number.isSafeInteger(id) || id >= 0) return null;
    q.add.run({
      chat: id, title: String(chat.title ?? '').slice(0, 128), username: chat.username ? String(chat.username).slice(0, 64) : null,
      lang: lang === 'en' ? 'en' : 'ru', langNew: lang === 'en' || lang === 'ru' ? lang : null, by: by ?? null, pin: canPin ? 1 : 0, at: now(),
    });
    return byId(id);
  }

  /** Обновить название/ссылку группы, если бот её уже знает; не знает — завести. */
  function seen(chat) {
    const g = byId(chat?.id);
    if (!g) return register(chat);
    const title = String(chat.title ?? g.title).slice(0, 128);
    const username = chat.username ? String(chat.username).slice(0, 64) : null;
    if (title !== g.title || username !== g.username) q.touch.run(title, username, g.chat_id);
    return byId(g.chat_id);
  }

  const setCanPin = (chatId, on) => q.pin.run(on ? 1 : 0, Number(chatId));

  /**
   * Бота выгнали (или группу удалили): дальше молчим. Открытые вызовы
   * группы отменяются — принять их уже негде; идущие доигрываются, таблица
   * и сундук остаются (вернут бота — всё на месте).
   */
  function left(chatId) {
    const id = Number(chatId);
    q.left.run(now(), id);
    q.cancelOpen.run({ t: now(), chat: id });
  }

  /** Группа стала супергруппой: новый chat_id у всего, что с ней связано. */
  function migrate(from, to) {
    const a = Number(from), b = Number(to);
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a === b) return;
    if (byId(b)) { q.left.run(now(), a); return; }
    q.migGroup.run(b, a);
    q.migMember.run(b, a);
    q.migDuel.run(b, a);
    q.migChest.run(b, a);
  }

  const touchMember = (chatId, playerId) => { if (playerId) q.member.run(Number(chatId), playerId, now(), now()); };

  /**
   * Открытый вызов в группе от пользователя Telegram from: дуэль-ссылка,
   * первым ходит принявший. Свой незанятый вызов в этом чате на тот же
   * срок — тот же (existing: карточку не плодим).
   * @returns {{duel: object, existing?: boolean} | {error: string, status?: number}}
   */
  function challenge(from, chat, turnMs = null) {
    const g = seen(chat);
    if (!g) return { error: 'это не группа' };
    if (g.left_at) register(chat);
    const me = players.byTg(Number(from?.id)) ?? players.upsertTg(from);
    if (!me) return { error: 'нет игрока' };
    if (me.banned_at) return { status: 403, error: 'аккаунт заблокирован' };
    if (me.sim) return { status: 403, error: 'этот вызов — для участников чата' };
    const ds = duels();
    if (!ds) return { error: 'дуэли недоступны' };
    if (limits?.duel && !limits.duel.hit(me.id)) return { status: 429, error: 'слишком много дуэлей за час' };
    const r = ds.create(me, { link: true, theyFirst: true, turnMs: turnMsOf(turnMs), chatId: g.chat_id });
    if (r.error) return r;
    touchMember(g.chat_id, me.id);
    return { duel: ds.byId(r.duel.id), existing: Boolean(r.existing), me };
  }

  /** Карточку вызова отправили: запомнить сообщение и что на нём показано. */
  const cardSent = (duelId, messageId, state) => q.setMsg.run(messageId, state, duelId);
  const cardShown = (duelId, state) => q.setCard.run(state, duelId);

  /**
   * Можно ли игроку me принять вызов с кодом code (до duels.join). Не из
   * группы — можно; из группы — только человеку из Telegram и, если
   * Telegram ответил, участнику чата. Telegram не ответил (бот без прав
   * админа, сеть) — пускаем: карточку видят только в чате.
   * @returns {Promise<null | {status: number, error: string}>}
   */
  async function checkJoin(me, code) {
    const d = duels()?.byCode(code);
    if (!d?.chat_id || d.status !== 'open' || d.p1 === me.id) return null;
    if (me.sim || !me.tg_id) return { status: 403, error: 'этот вызов — для участников чата' };
    const g = byId(d.chat_id);
    if (!g || g.left_at) return null;
    if (!api?.request) return null;
    const r = await api.request('getChatMember', { chat_id: d.chat_id, user_id: Number(me.tg_id) });
    const st = r.ok ? r.result?.status : null;
    if (st === 'left' || st === 'kicked' || (st === 'restricted' && r.result?.is_member === false)) {
      return { status: 403, error: 'этот вызов — для участников чата' };
    }
    return null;
  }

  /** Вызов из группы приняли: принявший — участник, карточку — поправить. */
  function onJoined(d) {
    if (!d?.chat_id) return;
    touchMember(d.chat_id, d.p1);
    touchMember(d.chat_id, d.p2);
    kick(d.chat_id);
  }

  /** Дуэль из группы окончена или отменена: карточка, итог в чат, таблица. */
  function onEnd(d) {
    if (!d?.chat_id) return;
    if (d.status === 'finished' && d.p2) q.dirty.run(d.chat_id);
    kick(d.chat_id);
  }

  /**
   * Таблица чата: за неделю (от понедельника по поясу бота) и за всё время,
   * сундук недели, сколько людей играло и сколько дуэлей доиграно.
   */
  function table(chatId, { at = now(), limit = BOARD_ROWS } = {}) {
    const chat = Number(chatId);
    const from = weekStart(at);
    const to = weekEnd(from);
    const week = q.wins.all({ chat, from, to, anchor: from, limit }).map((r) => ({ ...r }));
    const all = q.wins.all({ chat, from: 0, to: to + WEEK_MS, anchor: from, limit }).map((r) => ({ ...r }));
    const weekWins = q.wins.all({ chat, from, to, anchor: from, limit: 100000 }).reduce((s, r) => s + r.wins, 0);
    const played = q.played.all(chat, from, to).length;
    return {
      from, to, week, all, played, games: q.games.get(chat, from, to).n, members: q.members.get(chat).n,
      chest: { ...chestLevel(weekWins), players: played, minPlayers: CHEST_MIN_PLAYERS },
    };
  }

  /** Место игрока в недельной таблице чата (1…) или null — побед на неделе нет. */
  function rankOf(chatId, playerId, at = now()) {
    const from = weekStart(at);
    const rows = q.wins.all({ chat: Number(chatId), from, to: weekEnd(from), anchor: from, limit: 100000 });
    const i = rows.findIndex((r) => r.id === playerId);
    return i < 0 ? null : { rank: i + 1, wins: rows[i].wins };
  }

  /** Поле group в дуэли наружу (duels.view): чат, ссылка, место игрока за неделю. */
  function viewFor(d, meId) {
    const g = byId(d.chat_id);
    if (!g) return null;
    const r = meId ? rankOf(g.chat_id, meId) : null;
    return {
      title: g.title || null, link: g.username ? `https://t.me/${g.username}` : null,
      rank: r?.rank ?? null, wins: r?.wins ?? 0,
    };
  }

  /**
   * Подвести сундуки за прошедшие недели — у всех групп, где ещё не подведены.
   * chest_week — начало первой неподведённой недели (после подведения — начало
   * текущей). Сервер мог лежать дольше недели: тогда подводятся все пропущенные
   * недели по порядку, но не больше CHEST_CATCHUP последних. Каждая неделя —
   * своя транзакция: запись о сундуке (ключ chat_id+week, insert or ignore),
   * награда и сдвиг chest_week вместе — дважды не выдать, а сбой на середине
   * продолжится со следующего тика с той же недели.
   * @returns {number} сколько сундуков подведено
   */
  function settle() {
    const cur = weekStart();
    const floor = weekStart(cur - CHEST_CATCHUP * WEEK_MS + 12 * 3600_000);
    let n = 0;
    for (const { chat_id: chat } of q.chestDue.all(cur)) {
      const g = byId(chat);
      // Новая группа: её первая неделя — эта, прошлую подводить нечего
      if (!g || g.added_at >= cur) { q.chestWeek.run(cur, chat); continue; }
      // Нет отметки (старая запись) — как раньше, только прошлая неделя
      let from = Math.max(g.chest_week ?? weekStart(cur - 3600_000), weekStart(g.added_at), floor);
      try {
        while (from < cur) {
          const to = weekEnd(from);
          const wins = q.wins.all({ chat, from, to, anchor: from, limit: 100000 }).reduce((s, r) => s + r.wins, 0);
          const who = q.played.all(chat, from, to).map((r) => r.id);
          const lv = chestLevel(wins);
          const paid = who.length >= CHEST_MIN_PLAYERS && lv.level > 0;
          const week = from;
          const fresh = tx(db, () => {
            const added = q.chestAdd.run(chat, week, wins, lv.level, who.length, paid ? lv.coins : 0, paid ? lv.boxes : 0, now(),
              who.length ? 0 : 1).changes;
            if (added && paid) for (const id of who) q.gift.run(id, lv.boxes, lv.coins, `${chat}:${week}`, now());
            q.chestWeek.run(Math.min(to, cur), chat);
            return added;
          });
          if (fresh) n++;
          from = to;
        }
        q.chestWeek.run(cur, chat);
      } catch (e) {
        log.error?.('[groups] сундук', e);
      }
    }
    return n;
  }

  let ticking = false;
  /** Раз в полминуты: сундуки прошлой недели и всё, что ждёт отправки в чаты. */
  async function tick() {
    if (ticking) return 0;
    ticking = true;
    let n = 0;
    try {
      n = settle();
      for (const { chat_id: chat } of q.busy.all()) {
        try { await out()?.pump?.(chat); } catch (e) { log.warn?.('[groups] отправка', e.message); }
      }
    } finally {
      ticking = false;
    }
    return n;
  }

  /** Работа для отправителя (server/bot/groups.mjs) — см. шапку. */
  const work = {
    cards: (chat) => q.cards.all(Number(chat)).map((r) => ({ ...r })),
    results: (chat) => {
      const rows = q.results.all(Number(chat)).map((r) => ({ ...r }));
      // Старые итоги (бот лежал) — не выкладываем, только отмечаем
      const stale = rows.filter((r) => now() - (r.finished_at ?? 0) > RESULT_STALE);
      for (const r of stale) q.posted.run(now(), r.id);
      return rows.filter((r) => !stale.includes(r));
    },
    markPosted: (ids) => { for (const id of ids) q.posted.run(now(), id); },
    // Сундук давнее прошлой недели (бота не было в чате) — уже не новость
    chests: (chat) => q.chests.all(Number(chat)).map((r) => ({ ...r })).filter((c) => {
      if (c.week >= weekStart() - WEEK_MS - 12 * 3600_000) return true;
      q.chestPosted.run(Number(chat), c.week);
      return false;
    }),
    chestPosted: (chat, week) => q.chestPosted.run(Number(chat), week),
    boardSent: (chat, messageId, week) => q.board.run(messageId, week, now(), Number(chat)),
    boardEdited: (chat) => q.boardEdited.run(now(), Number(chat)),
    boardDirty: (chat) => q.dirty.run(Number(chat)),
    pointed: (chat) => q.pointer.run(now(), Number(chat)),
  };

  return {
    register, seen, left, migrate, setCanPin, byId, isActive, touchMember, challenge, checkJoin,
    onJoined, onEnd, table, rankOf, viewFor, weekStart, weekEnd, settle, tick, cardSent, cardShown, work,
  };
}
