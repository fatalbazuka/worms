/**
 * Статистика и напоминания.
 *
 * Игра присылает три вида событий (POST /api/event):
 *   open   — открыл игру; в props.streak — серия дней на этот момент;
 *   battle — доиграл бой: режим, победа, ходов;
 *   step   — шаг воронки (STEPS): первый выстрел, первый трос, первая
 *            победа, обучение пройдено, магазин открыт, «купить», «позвать»,
 *            уровни игрока 2, 5, 10 и 20, первое и десятое достижение.
 * Этого хватает, чтобы ответить на главные вопросы: сколько людей заходит,
 * сколько новых, сколько боёв, где новички отваливаются, возвращаются ли
 * через день, три и семь. Отчёт — команда бота /metrics, только админу.
 *
 * Гости сайта (guest, POST /api/guest): играют без входа, поэтому в event их
 * нет. Игра шлёт шаг (GUEST_STEPS) раз в день с устройства, сервер прибавляет
 * единицу к счётчику «день · источник · шаг» (guest_day) — ни адресов, ни
 * меток устройства не хранит. Источник — метка ссылки (?src= или utm_source)
 * или сайт, с которого пришли. Отчёт — в /growth.
 *
 * Напоминание. Вечером (с REMIND_HOUR до DAY_TO по часовому поясу бота)
 * бот пишет тем, кто вчера заходил, а сегодня ещё нет: серия сгорит в
 * полночь. Не чаще раза в день, только с серией и только тем, кто не
 * отписался (/mute) и не заблокировал бота (blocked_at). Что ещё бот пишет сам — перечень в шапке server/bot.mjs.
 *
 * Рост (growth, команда /growth и вкладка «Сводка» админки) — только люди
 * (player.sim is null), «новичок» — по app_at (впервые открыл игру):
 *   источники — player.source (sourceOf: первый start_param, миграция 40;
 *     пришедшие раньше — «не записан»), новичков за 7/30 дней и сколько из
 *     них зашли на 1-й и 7-й день после дня прихода.
 *   когорты — новички по неделям прихода (последние COHORT_WEEKS недель, с
 *     понедельника): размер и доля зашедших на 1-й, 7-й и 30-й день.
 * Дуэли и группы (duelHealth, /growth и сводка админки) за 7 дней: дуэлей
 *   на активного человека (участий людей в начатых дуэлях / активных),
 *   чем кончились закрытые (доиграны, сдался, проиграл по пропускам,
 *   неявка, не приняли), доля пропущенных ходов в них; группы с ботом,
 *   активные чаты (кто-то играл из чата) и сколько дуэлей вызвано из групп.
 * «Зашёл в день X» — есть любое событие (event) игрока в этот день; event
 * не чистится, поэтому возврат честен на всю глубину таблицы. День в
 * знаменателе — только прошедший целиком (сегодняшние не считаются).
 * Ответ кэшируется на CACHE_MS: админка и бот не пересчитывают его на
 * каждое обновление страницы.
 *
 * День — строка YYYY-MM-DD в поясе бота: «сегодня» у сервера и в отчёте
 * одно и то же для всех игроков. Отсюда же hourOf() и isDaytime() — «день»
 * для сообщений бота (DAY_FROM–DAY_TO); расчёт пояса — server/lib/tz.js.
 */

import { tzParts, zonedTime, dayKey } from './lib/tz.js';

export const REMIND_HOUR = 19;
/**
 * «День» для сообщений бота, в поясе бота: с DAY_FROM до DAY_TO бот пишет
 * сам (друзья, соперники, дуэли), ночью — молчит или шлёт без звука.
 */
export const DAY_FROM = 9;
export const DAY_TO = 23;
const EVENTS_PER_DAY = 300;           // больше от одного игрока за сутки не пишем
/** Сколько недель прихода в таблице когорт. */
export const COHORT_WEEKS = 8;
/** Сколько живёт посчитанный рост (growth) — минута. */
export const CACHE_MS = 60_000;

/**
 * Категория источника прихода по start_param первого входа в игру:
 *   ref_… — ссылка друга · st_… — она же из сторис · duel_КОД — вызов на
 *   дуэль (group, если вызов из группы) · dl_…, gr_… — карточки в группе ·
 *   party_… — «Лобби» · raid_… — «Пати на босса» · код комнаты (4–10 букв и цифр) — комната башни ·
 *   src_<метка> — каталоги и посты (метка латиницей, цифрами, _ и -; игра её
 *   не разбирает — ссылка просто открывает игру) · без параметра — organic
 *   (или group, если Telegram сказал, что открыли из группы) · иначе other.
 */
export function sourceOf(startParam, { groupDuel = false, chatType = null } = {}) {
  const s = String(startParam ?? '');
  const src = /^src_([A-Za-z0-9_-]{1,40})$/.exec(s);
  if (src) return `src_${src[1].toLowerCase()}`;
  if (/^ref_/.test(s)) return 'ref';
  if (/^st_/.test(s)) return 'story';
  if (/^duel_/i.test(s)) return groupDuel ? 'group' : 'duel';
  if (/^(dl|gr)_/.test(s)) return 'group';
  if (/^party_/i.test(s)) return 'party';
  if (/^raid_/i.test(s)) return 'raid';
  if (/^[A-Z0-9]{4,10}$/i.test(s)) return 'room';
  if (s) return 'other';
  return chatType === 'group' || chatType === 'supergroup' ? 'group' : 'organic';
}

/** Подпись источника для отчёта. */
export function sourceLabel(source) {
  const names = {
    ref: 'ссылка друга', story: 'сторис', duel: 'вызов на дуэль', group: 'группа', party: 'лобби', raid: 'пати на босса',
    room: 'комната башни', organic: 'без метки', site: 'сайт', other: 'другое',
  };
  if (!source) return 'не записан';
  if (source.startsWith('src_')) return `метка ${source.slice(4)}`;
  return names[source] ?? source;
}
// siege и roulette убраны из игры: остались для прошлых дней и не обновившихся страниц
export const MODES = new Set(['quick', 'campaign', 'ascent', 'daily', 'challenge', 'online', 'duel', 'fallback', 'hotseat', 'party', 'story', 'siege', 'roulette', 'raid']);

/** Шаги воронки и их подписи в отчёте — по порядку, как их проходит новичок. */
export const STEPS = {
  first_shot: 'выстрелил', first_hook: 'пустил трос', tutorial_done: 'прошёл обучение',
  first_win: 'победил', shop_open: 'открыл магазин', buy_click: 'нажал «купить»',
  invite: 'позвал друга', story: 'выложил сторис', clip: 'сохранил клип',
  level_2: 'уровень 2', level_5: 'уровень 5', level_10: 'уровень 10', level_20: 'уровень 20',
  ach_first: 'первое достижение', ach_10: '10 достижений',
};

/** Шаги гостя сайта и подписи в отчёте — по порядку. */
export const GUEST_STEPS = { gate: 'увидели вход', open: 'играют', first_shot: 'выстрелили', battle: 'доиграли бой', login: 'вошли' };
/** Разных источников гостей за день: сверх — в «other», чтобы мусорные метки не раздули таблицу. */
const GUEST_SOURCES = 40;

/** Источник гостя: латиница, цифры, точка, _ и -, до 40 знаков; пусто — organic (пришли без метки). */
export function guestSource(raw) {
  const s = String(raw ?? '').toLowerCase().replace(/^www\./, '');
  return !s ? 'organic' : /^[a-z0-9._-]{1,40}$/.test(s) ? s : 'other';
}

export function createAnalytics({ db, now = () => Date.now(), tz = 'Europe/Moscow' }) {
  const q = {
    add: db.prepare('insert into event (player_id, day, name, props, created_at) values (?, ?, ?, ?, ?)'),
    countToday: db.prepare('select count(*) as n from event where player_id = ? and day = ?'),
    streak: db.prepare('update player set last_streak = ? where id = ?'),
    active: db.prepare('select count(distinct player_id) as n from event where day = ?'),
    activeRange: db.prepare('select count(distinct player_id) as n from event where day >= ? and day <= ?'),
    battles: db.prepare(`select json_extract(props, '$.mode') as mode, count(*) as n,
                         sum(json_extract(props, '$.won')) as wins
                         from event where day = ? and name = 'battle' group by mode`),
    newPlayers: db.prepare('select id from player where created_at >= ? and created_at < ?'),
    seenOn: db.prepare('select 1 from event where player_id = ? and day = ? limit 1'),
    due: db.prepare(`
      select p.* from player p
      where p.tg_id is not null and p.remind = 1 and p.blocked_at is null and coalesce(p.reminded_day, '') != ?
        and p.last_streak >= 1
        and exists (select 1 from event e where e.player_id = p.id and e.day = ?)
        and not exists (select 1 from event e where e.player_id = p.id and e.day = ?)
      limit 200`),
    reminded: db.prepare('update player set reminded_day = ? where id = ?'),
    remindedCount: db.prepare('select count(*) as n from player where reminded_day = ?'),
    mute: db.prepare('update player set remind = ?, turn_msgs = ? where id = ?'),
    steps: db.prepare(`select json_extract(props, '$.step') as step, count(distinct player_id) as n
                       from event where day = ? and name = 'step' group by step`),
    // Шаги новичков, пришедших в [from, to), — все шаги одним запросом.
    // События у них не раньше дня прихода — граница по day ($fromDay) не
    // меняет ответ, но пускает запрос по индексу, а не по всей таблице event
    // (раньше — 15 обходов, по запросу на шаг: секунда на каждом /metrics)
    // Люди, впервые открывшие игру в [from, to) — по индексу player_app_at (миграция 40)
    guestAdd: db.prepare(`insert into guest_day (day, source, step, n) values (?, ?, ?, 1)
                          on conflict (day, source, step) do update set n = n + 1`),
    guestSources: db.prepare('select distinct source from guest_day where day = ?'),
    guestSince: db.prepare('select source, step, sum(n) as n from guest_day where day >= ? group by source, step'),
    humansIn: db.prepare('select id, app_at, source from player where app_at >= ? and app_at < ? and sim is null'),
    firstEvent: db.prepare('select min(day) as d from event'),
    // Активные люди за окно: было событие
    // (indexed by: на пустой или свежей базе планировщик иначе берёт event_player и
    // перебирает всю таблицу event)
    activeHumans: db.prepare(`select count(*) as n from (
                                select distinct player_id from event indexed by event_day_player where day >= $day) u
                              join player p on p.id = u.player_id where p.sim is null`),
    // Дуэли за окно — по индексам duel_created / duel_finished (миграция 41)
    duelsStarted: db.prepare(`select count(*) as n, coalesce(sum(chat_id is not null), 0) as from_groups
                              from duel where created_at >= ?`),
    duelSeats: db.prepare(`select count(*) as n from duel d join player p on p.id = d.p1 or p.id = d.p2
                           where d.created_at >= ? and p.sim is null`),
    duelsClosed: db.prepare(`select status, coalesce(reason, '') as reason, count(*) as n from duel indexed by duel_finished
                             where finished_at >= ? group by status, reason`),
    duelTurns: db.prepare(`select kind, count(*) as n from duel_turn
                           where duel_id in (select id from duel where finished_at >= ?) group by kind`),
    groups: db.prepare('select count(*) as n from tg_group where left_at is null'),
    groupsActive: db.prepare('select count(distinct chat_id) as n from tg_group_member where last_at >= ?'),
    sourceSince: db.prepare('select min(app_at) as t from player where source is not null and sim is null'),
    stepsOf: db.prepare(`select json_extract(props, '$.step') as step, count(distinct player_id) as n from event
                         where day >= $fromDay and name = 'step'
                           and player_id in (select id from player where created_at >= $from and created_at < $to)
                         group by step`),
  };

  /** День «YYYY-MM-DD» в поясе бота. */
  function dayOf(ms = now()) { return dayKey(ms, tz); }

  function shiftDay(day, delta) {
    const [y, m, d] = day.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d + delta));
    return t.toISOString().slice(0, 10);
  }

  /** Начало дня day в поясе бота, мс. */
  function dayStart(day) {
    const [y, m, d] = day.split('-').map(Number);
    return zonedTime(tz, y, m, d);
  }

  /** Сколько новичков (пришли в [from, to), не раньше дня fromDay) дошли до каждого шага: { шаг: n }. */
  function stepsOf(fromDay, from, to) {
    return Object.fromEntries(q.stepsOf.all({ fromDay, from, to }).map((r) => [r.step, r.n]));
  }

  /** Кэш на CACHE_MS: key → {at, value}. */
  const cache = new Map();
  function cached(key, fn, fresh = false) {
    const c = cache.get(key);
    if (!fresh && c && now() - c.at < CACHE_MS && now() >= c.at) return c.value;
    const value = fn();
    cache.set(key, { at: now(), value });
    return value;
  }

  /**
   * Вернулся ли новичок на n-й день после дня прихода: {back, all} по тем,
   * у кого этот день уже прошёл целиком (до сегодня).
   */
  function backAfter(rows, n, today) {
    let all = 0, back = 0;
    for (const r of rows) {
      const d = shiftDay(dayOf(r.app_at), n);
      if (d >= today) continue;
      all++;
      if (q.seenOn.get(r.id, d)) back++;
    }
    return { back, all };
  }

  /** Новички за days дней по источникам: [{source, label, n, d1, d7}], крупные сверху. */
  function sourcesFor(days, today) {
    const rows = q.humansIn.all(dayStart(shiftDay(today, -(days - 1))), dayStart(shiftDay(today, 1)));
    const by = new Map();
    for (const r of rows) {
      const k = r.source ?? null;
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(r);
    }
    return [...by.entries()]
      .map(([source, list]) => ({ source, label: sourceLabel(source), n: list.length,
        d1: backAfter(list, 1, today), d7: backAfter(list, 7, today) }))
      .sort((a, b) => b.n - a.n);
  }

  /** Понедельник недели дня day. */
  function weekOf(day) {
    const [y, m, d] = day.split('-').map(Number);
    return shiftDay(day, -((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7));
  }

  /** Когорты по неделям прихода: [{week, n, d1, d7, d30}], от старой к новой. */
  function cohortsFor(today) {
    const first = shiftDay(weekOf(today), -7 * (COHORT_WEEKS - 1));
    const by = new Map();
    for (let i = 0; i < COHORT_WEEKS; i++) by.set(shiftDay(first, i * 7), []);
    for (const r of q.humansIn.all(dayStart(first), dayStart(shiftDay(today, 1)))) by.get(weekOf(dayOf(r.app_at)))?.push(r);
    return [...by.entries()].map(([week, list]) => ({
      week, n: list.length, d1: backAfter(list, 1, today), d7: backAfter(list, 7, today), d30: backAfter(list, 30, today),
    }));
  }

  /** Рост для админки (см. шапку): источники новичков. Кэш на CACHE_MS; fresh — посчитать заново. */
  function growth({ fresh = false } = {}) {
    return cached('growth', () => {
      const today = dayOf();
      const t = q.sourceSince.get().t;
      return {
        today,
        sourcesSince: t ? dayOf(t) : null,
        sources: { d7: sourcesFor(7, today), d30: sourcesFor(30, today) },
        cohorts: cohortsFor(today),
        guests: guests(),
        // С какого дня пишутся заходы (event): раньше этого дня возврат не посчитать
        eventsSince: q.firstEvent.get().d ?? null,
      };
    }, fresh);
  }

  /** Здоровье дуэлей и групп за 7 дней (см. шапку). Кэш на CACHE_MS; fresh — посчитать заново. */
  function duelHealth({ fresh = false } = {}) {
    return cached('duels', () => {
      const today = dayOf();
      const w = dayStart(shiftDay(today, -6));
      const started = q.duelsStarted.get(w);
      const active = q.activeHumans.get({ day: shiftDay(today, -6) }).n;
      const seats = q.duelSeats.get(w).n;
      const closed = { played: 0, resign: 0, timeout: 0, noshow: 0, declined: 0 };
      for (const r of q.duelsClosed.all(w)) {
        if (r.status === 'finished') {
          if (r.reason === 'resign') closed.resign += r.n;
          else if (r.reason === 'timeout') closed.timeout += r.n;
          else closed.played += r.n;                       // kill, draw
        } else if (r.status === 'cancelled') {
          if (r.reason === 'noshow') closed.noshow += r.n; else closed.declined += r.n;
        }
      }
      const turns = Object.fromEntries(q.duelTurns.all(w).map((r) => [r.kind, r.n]));
      return {
        started: started.n, fromGroups: started.from_groups, seats, active,
        perActive: active ? Math.round((seats / active) * 100) / 100 : null,
        closed, closedTotal: Object.values(closed).reduce((a, n) => a + n, 0),
        turns: { moves: turns.move ?? 0, skips: turns.skip ?? 0 },
        groups: { withBot: q.groups.get().n, active: q.groupsActive.get(w).n },
      };
    }, fresh);
  }

  /** Шаг гостя сайта: +1 к счётчику дня. @returns {boolean} принят ли */
  function guest(step, source) {
    if (!Object.hasOwn(GUEST_STEPS, step)) return false;
    const day = dayOf();
    let src = guestSource(source);
    const known = q.guestSources.all(day).map((r) => r.source);
    if (!known.includes(src) && known.length >= GUEST_SOURCES) src = 'other';
    q.guestAdd.run(day, src, step);
    return true;
  }

  /** Гости сайта за 7 дней: по шагам всего и по источникам (больше пришедших — выше). */
  function guests() {
    const steps = () => Object.fromEntries(Object.keys(GUEST_STEPS).map((k) => [k, 0]));
    const total = steps(), by = new Map();
    for (const r of q.guestSince.all(shiftDay(dayOf(), -6))) {
      if (!(r.step in total)) continue;
      total[r.step] += r.n;
      if (!by.has(r.source)) by.set(r.source, { source: r.source, ...steps() });
      by.get(r.source)[r.step] += r.n;
    }
    return { total, sources: [...by.values()].sort((a, b) => b.gate + b.open - a.gate - a.open) };
  }

  /** Рост текстом — команда /growth. */
  function growthReport(opts) {
    const g = growth(opts);
    const pct = (x) => (x.all ? `${Math.round((x.back / x.all) * 100)}%` : '—');
    const lines = ['📈 Рост (только люди)', ''];
    for (const [key, title] of [['d7', 'Новички за 7 дней'], ['d30', 'Новички за 30 дней']]) {
      const list = g.sources[key];
      const total = list.reduce((a, s) => a + s.n, 0);
      lines.push(`${title}: ${total}`);
      for (const s of list) lines.push(`  ${s.label}: ${s.n} · D1 ${pct(s.d1)} · D7 ${pct(s.d7)}`);
      if (!list.length) lines.push('  пока никого');
    }
    lines.push(g.sourcesSince ? `Источник пишется с ${g.sourcesSince}; раньше — «не записан».`
      : 'Источник ещё ни у кого не записан.');
    const row = (r) => Object.entries(GUEST_STEPS).map(([k, label]) => `${label} ${r[k]}`).join(' · ');
    lines.push('', `Гости сайта за 7 дней (без входа): ${row(g.guests.total)}`);
    for (const s of g.guests.sources.slice(0, 8)) {
      lines.push(`  ${s.source === 'organic' ? 'без метки' : s.source === 'other' ? 'другое' : s.source}: ${row(s)}`);
    }
    lines.push('', 'Когорты по неделям прихода: новых · D1 · D7 · D30');
    for (const c of g.cohorts) {
      lines.push(`  с ${c.week.slice(5)}: ${c.n} · ${pct(c.d1)} · ${pct(c.d7)} · ${pct(c.d30)}`);
    }
    if (g.eventsSince) lines.push(`Заходы пишутся с ${g.eventsSince}: возврат честный для пришедших после.`);
    const d = duelHealth(opts);
    const share = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
    const c = d.closed, all = d.closedTotal;
    lines.push('', `Дуэли за 7 дней: начато ${d.started} (из групп ${d.fromGroups}) · на активного ${d.perActive ?? '—'}`,
      `Закрыто ${all}: доиграны ${share(c.played, all)} · сдались ${share(c.resign, all)} · по пропускам ${share(c.timeout, all)}`
        + ` · неявка ${share(c.noshow, all)} · не приняли ${share(c.declined, all)}`,
      `Пропущенных ходов: ${share(d.turns.skips, d.turns.skips + d.turns.moves)} (${d.turns.skips} из ${d.turns.skips + d.turns.moves})`,
      `Группы: с ботом ${d.groups.withBot} · играли за 7 дней ${d.groups.active}`);
    return lines.join('\n');
  }

  /** Почистить то, что прислал клиент: только известные поля и типы. */
  function clean(name, props) {
    const p = props && typeof props === 'object' ? props : {};
    const int = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
    if (name === 'open' || name === 'streak') return { streak: int(p.streak, 10000) };
    if (name === 'battle') {
      return { mode: MODES.has(p.mode) ? p.mode : 'quick', won: p.won ? 1 : 0, turns: int(p.turns, 1000) };
    }
    if (name === 'step') return Object.hasOwn(STEPS, p.step) ? { step: p.step } : null;
    return null;
  }

  /** Записать событие игрока. @returns {boolean} принято ли */
  function record(player, name, props) {
    const data = clean(String(name ?? ''), props);
    if (!data) return false;
    const day = dayOf();
    if (q.countToday.get(player.id, day).n >= EVENTS_PER_DAY) return false;
    q.add.run(player.id, day, name === 'streak' ? 'open' : name, JSON.stringify(data), now());
    if ('streak' in data) q.streak.run(data.streak, player.id);
    return true;
  }

  /** Отчёт для админа: сегодня, вчера, неделя, возврат новичков. */
  function report() {
    const today = dayOf();
    const yesterday = shiftDay(today, -1);
    const day = (d) => {
      const rows = q.battles.all(d);
      const total = rows.reduce((a, r) => a + r.n, 0);
      const fresh = q.newPlayers.all(dayStart(d), dayStart(shiftDay(d, 1)));
      return { active: q.active.get(d).n, fresh, total, rows };
    };
    const t = day(today);
    const y = day(yesterday);
    const week = q.activeRange.get(shiftDay(today, -6), today).n;
    const back = y.fresh.filter((p) => q.seenOn.get(p.id, today)).length;
    // Возврат через 3 и 7 дней: пришли тогда — заходили сегодня
    const backOn = (n) => {
      const d = shiftDay(today, -n);
      const fresh = q.newPlayers.all(dayStart(d), dayStart(shiftDay(d, 1)));
      return { all: fresh.length, back: fresh.filter((p) => q.seenOn.get(p.id, today)).length };
    };
    const d3 = backOn(3), d7 = backOn(7);
    // Воронка новичков за 7 дней: из пришедших — сколько дошли до каждого шага
    const weekFrom = dayStart(shiftDay(today, -6)), weekTo = dayStart(shiftDay(today, 1));
    const weekSteps = stepsOf(shiftDay(today, -6), weekFrom, weekTo);
    const weekFresh = q.newPlayers.all(weekFrom, weekTo).length;
    const funnel = Object.entries(STEPS)
      .map(([id, label]) => `${label} ${weekSteps[id] ?? 0}`).join(' · ');
    const todaySteps = Object.fromEntries(q.steps.all(today).map((r) => [r.step, r.n]));
    const names = {
      raid: 'пати на босса', siege: 'осада', roulette: 'рулетка', quick: 'с ботом', campaign: 'классика', ascent: 'подъём', daily: 'башня дня', challenge: 'испытания', online: 'по сети',
      fallback: 'бот вместо соперника', hotseat: 'вдвоём',
    };
    const modes = t.rows.length
      ? t.rows.map((r) => `${names[r.mode] ?? r.mode} ${r.n}`).join(' · ')
      : 'пока ни одного';
    const pct = (a, b) => (b ? ` (${Math.round((a / b) * 100)}%)` : '');
    return [
      `📊 Сегодня (${today}): игроков ${t.active} · новых ${t.fresh.length} · боёв ${t.total}`,
      `Вчера: игроков ${y.active} · новых ${y.fresh.length} · боёв ${y.total}`,
      `За 7 дней: игроков ${week}`,
      `Вчерашние новички вернулись сегодня: ${back} из ${y.fresh.length}${pct(back, y.fresh.length)}`,
      `Через 3 дня: ${d3.back} из ${d3.all}${pct(d3.back, d3.all)} · через 7: ${d7.back} из ${d7.all}${pct(d7.back, d7.all)}`,
      `Новички за 7 дней (${weekFresh}): ${funnel}`,
      `Сегодня: магазин ${todaySteps.shop_open ?? 0} · «купить» ${todaySteps.buy_click ?? 0} · позвали ${todaySteps.invite ?? 0}`,
      `Бои сегодня: ${modes}`,
      `Напоминаний о серии сегодня: ${q.remindedCount.get(today).n}`,
    ].join('\n');
  }

  /**
   * Кому пора напомнить о серии. Пусто до REMIND_HOUR и после 23:00 —
   * ночью не пишем.
   */
  function remindDue() {
    const hour = hourOf();
    if (hour < REMIND_HOUR || hour >= DAY_TO) return [];
    const today = dayOf();
    return q.due.all(today, shiftDay(today, -1), today);
  }

  /** Час (0–23) в поясе бота: ночью бот сам не пишет. */
  function hourOf(ms = now()) { return tzParts(ms, tz).h; }

  /** День ли сейчас (DAY_FROM–DAY_TO в поясе бота): ночью бот пишет без звука или молчит. */
  function isDaytime(ms = now()) { const h = hourOf(ms); return h >= DAY_FROM && h < DAY_TO; }

  function markReminded(playerId) { q.reminded.run(dayOf(), playerId); }
  /**
   * Выключатели бота: on — напоминания (серия, друзья, соперники, анонсы),
   * turns — дуэли по переписке («твой ход», итог). /mute — (false, true),
   * /muteall — (false, false), /unmute — (true, true).
   */
  function setRemind(playerId, on, turns = true) { q.mute.run(on ? 1 : 0, turns ? 1 : 0, playerId); }

  /**
   * То же, что report, но данными — для графиков админки: по дням за days
   * дней (игроки, новички, бои по режимам), возврат через 1/3/7 дней и
   * воронка новичков за неделю.
   */
  function stats(days = 14) {
    const today = dayOf();
    const series = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = shiftDay(today, -i);
      const rows = q.battles.all(d);
      series.push({
        day: d,
        active: q.active.get(d).n,
        fresh: q.newPlayers.all(dayStart(d), dayStart(shiftDay(d, 1))).length,
        battles: rows.reduce((a, r) => a + r.n, 0),
        modes: Object.fromEntries(rows.map((r) => [r.mode ?? '?', r.n])),
      });
    }
    const backOn = (n) => {
      const d = shiftDay(today, -n);
      const fresh = q.newPlayers.all(dayStart(d), dayStart(shiftDay(d, 1)));
      return { all: fresh.length, back: fresh.filter((p) => q.seenOn.get(p.id, today)).length };
    };
    const from = dayStart(shiftDay(today, -6)), to = dayStart(shiftDay(today, 1));
    const weekSteps = stepsOf(shiftDay(today, -6), from, to);
    return {
      today,
      series,
      week: q.activeRange.get(shiftDay(today, -6), today).n,
      retention: { d1: backOn(1), d3: backOn(3), d7: backOn(7) },
      funnel: {
        fresh: q.newPlayers.all(from, to).length,
        steps: Object.entries(STEPS).map(([id, label]) => ({ id, label, n: weekSteps[id] ?? 0 })),
      },
    };
  }

  return { record, guest, report, stats, growth, growthReport, duelHealth, remindDue, markReminded, setRemind, dayOf, hourOf, isDaytime };
}
