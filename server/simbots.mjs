/**
 * Игроки-боты: временное оживление, пока живых игроков мало.
 *
 * Двенадцать аккаунтов (player.sim = weak | mid | strong, по четыре) — с
 * именами, скинами и рейтингом, как у людей. Каждый играет от 10 до 23 партий
 * в день (SIM_LEVELS[].games: сильные — чаще), днём (с 9 до 23 по поясу бота),
 * равномерно по дню:
 *
 *   — между собой: партия не разыгрывается, считается только итог (рейтинг,
 *     победы, серии). Соперник — бот с запасом партий, ближайший по рейтингу
 *     (с небольшим разбросом), а не случайный: сильные не набирают очки на слабых;
 *   — с людьми: бот вызывает на дуэль новичка или того, у кого нет ни одной
 *     идущей дуэли, не чаще раза в сутки на человека и не больше
 *     BOT_CHALLENGES_PER_DAY (одного) вызова людям в день от каждого бота. Слабый бот — новичку,
 *     иначе — ближайший по рейтингу. Дальше это обычная дуэль на рейтинг
 *     (server/duels.mjs): ход бота наступает через несколько минут, и его
 *     разыгрывает у себя игра соперника — тем же ИИ, что в бою с ботом.
 *
 * Погоня за лидером. У бота на каждый день своя цель (goalOf): рейтинг первого
 * из людей плюс отступ уровня (gap), но не ниже base — сильные держатся вокруг
 * лидера и время от времени обходят, средние и слабые идут следом. Кто кого
 * победит, решают цели. Обычное Эло только перекладывает очки из рук в руки, и
 * все боты топтались бы на месте (сильные — около 1250 весь сезон), поэтому до
 * цели бот теряет за поражение половину, а перебрав её — половину получает за
 * победу. Ушёл лидер вперёд — цели сдвинулись, за несколько дней боты догонят.
 *
 * Потолок рейтинга (simCap): выше бот своего уровня не поднимается ни в партии
 * с ботом, ни после дуэли с человеком (duels.rateDuel — cappedWin); у сильных
 * он отступает вверх вместе с лидером (lead). clampRatings() при запуске и
 * каждый такт опускает уже задранные.
 *
 * Чем выше рейтинг бота, тем сильнее он играет с человеком: simSweat(sim,
 * rating) — не ниже своего уровня (weak 1 «Новичок», mid 2 «Боец», strong 3
 * «Снайпер»), а с рейтингом растёт: от 1100 — 2, от 1250 — 3, от 1400 — 4
 * («Ас»: рука почти без промаха). duels.mjs отдаёт это число в view.relay.k.
 * Уровень sim — «талант»: стартовый рейтинг, сколько играет, цель и потолок.
 *
 * Слоты дуэлей с ботами у человека — отдельные (server/duels.mjs, MAX_BOT_DUELS).
 *
 * Выключатель — команда /simbots у админа: off — боты больше не играют и не
 * вызывают (идущие дуэли доигрываются), hide — ещё и прячутся из таблицы.
 * Настройка лежит в setting (key 'simbots'); читают её mode() здесь,
 * duels.random() (боты в подборе) и SQL-условие SIMBOTS_HIDDEN_SQL (топ и
 * место — players.mjs, место в сезоне — seasons.mjs, лента — social.mjs).
 *
 * Подводные камни: партии бот-бот зовут только social.onRated (не friends);
 * dayStartMs() и подсчёт минут дня верны только для поясов с целым числом
 * часов. Боты заводятся при запуске сервера (SIM_BOTS=0 — нет).
 */
import { createHash } from 'node:crypto';
import { MIN_RATING, settle } from './lib/elo.js';
import { SKIN_IDS } from './shop.mjs';
import { DAY_FROM, DAY_TO } from './analytics.mjs';

/**
 * SQL-условие «боты спрятаны» (/simbots hide, setting simbots = 'hide'):
 * общий топ, место в таблице и в сезоне, лента. Пишется как
 * `(sim is null or not ${SIMBOTS_HIDDEN_SQL})`.
 */
export const SIMBOTS_HIDDEN_SQL = "exists (select 1 from setting where key = 'simbots' and value = 'hide')";

/**
 * Уровни: сколько партий в день (games), цель рейтинга — от лидера людей (gap)
 * и не ниже base, потолок cap; lead — на сколько потолок выше лидера.
 */
export const SIM_LEVELS = {
  weak: { games: [10, 13], base: [1000, 1060], gap: [-420, -260], cap: 1150 },
  mid: { games: [13, 17], base: [1060, 1150], gap: [-240, -110], cap: 1350 },
  strong: { games: [18, 23], base: [1180, 1300], gap: [-70, 50], cap: 1600, lead: 60 },
};
/**
 * Сила ИИ бота в дуэли с человеком, 1..4: 1 «Новичок», 2 «Боец», 3 «Снайпер»,
 * 4 «Ас» (клиент — RELAY_AI в src/net/duel.js). Не ниже своего уровня, а с
 * рейтингом — выше: пороги SWEAT_AT.
 */
export const SWEAT_AT = [1100, 1250, 1400];
const SWEAT_BASE = { weak: 1, mid: 2, strong: 3 };
export const simSweat = (sim, rating) => Math.max(SWEAT_BASE[sim] ?? 2,
  1 + SWEAT_AT.filter((r) => rating >= r).length);
/** Потолок рейтинга бота уровня sim при лидере людей leader (у человека, sim = null, — нет). */
export const simCap = (sim, leader = 0) => {
  const l = SIM_LEVELS[sim];
  return l ? Math.max(l.cap, l.lead ? leader + l.lead : 0) : Infinity;
};
/** Рейтинг победителя-бота после партии: не выше потолка, но и не ниже, чем был. */
export const cappedWin = (sim, before, after, leader = 0) => Math.max(before, Math.min(after, simCap(sim, leader)));

// Десять русских имён и два дагестанских
const ROSTER = [
  ['Дима', 'weak'], ['Kirill_99', 'weak'], ['Тёма', 'weak'], ['Саня_77', 'weak'],
  ['Никита 🔥', 'mid'], ['Серый', 'mid'], ['Рамазан', 'mid'], ['Лёха', 'mid'],
  ['Артём К.', 'strong'], ['Вова', 'strong'], ['Магомед', 'strong'], ['Egor_Pro', 'strong'],
];
const START = {
  weak: { rating: [1000, 1040], wins: [3, 8], losses: [5, 10] },
  mid: { rating: [1030, 1090], wins: [8, 15], losses: [6, 12] },
  strong: { rating: [1150, 1240], wins: [15, 25], losses: [5, 10] },
};

/** Когда боты играют: днём, как бот пишет людям (analytics.DAY_FROM–DAY_TO). */
const PLAY_FROM = DAY_FROM, PLAY_TO = DAY_TO;
/** Доля партий-вызовов людям среди партий бота. */
const HUMAN_SHARE = 0.4;
/** Не больше стольких вызовов людям в день на всех ботов. */
const HUMANS_PER_DAY = 40;
/** Каждый бот предлагает людям не больше стольких дуэлей в день. */
export const BOT_CHALLENGES_PER_DAY = 1;
/** Вызванный человек снова может получить вызов от бота через столько. */
const CHALLENGE_GAP = 24 * 3600_000;
/** Кого вызывать: заходил в игру за последние столько. */
const ACTIVE_MS = 3 * 86400_000;
const TICK_MS = 30_000;
/** Разброс при подборе соперника-бота: к разнице рейтингов прибавляется до стольких очков. */
const FOE_SPREAD = 60;

export function createSimBots({ db, players, duels, analytics, social = null, now = () => Date.now(), log = console, random = Math.random }) {
  const q = {
    bots: db.prepare('select * from player where sim is not null and banned_at is null'),
    count: db.prepare('select count(*) as n from player where sim is not null'),
    add: db.prepare(`insert into player (id, name, name_key, pass_hash, tg_id, rating, wins, losses, best_streak, created_at, seen_at, app_at, sim)
                     values (?, ?, null, null, null, ?, ?, ?, ?, ?, ?, ?, ?)`),
    skin: db.prepare(`insert or replace into save_kv (player_id, key, value, updated_at) values (?, 'worms.skins.v1', ?, ?)`),
    day: db.prepare('update player set sim_day = ?, sim_games = 0 where id = ?'),
    clamp: db.prepare('update player set rating = ? where sim = ? and rating > ?'),
    played: db.prepare('update player set sim_games = sim_games + 1, seen_at = ? where id = ?'),
    setting: db.prepare('select value from setting where key = ?'),
    setSetting: db.prepare('insert or replace into setting (key, value) values (?, ?)'),
    humans: db.prepare(`select p.* from player p
      where p.sim is null and p.tg_id is not null and p.banned_at is null and p.remind = 1 and p.blocked_at is null
        and p.app_at is not null and p.seen_at > $active
        and not exists (select 1 from duel d where d.p1 = p.id and d.status in ('open', 'active'))
        and not exists (select 1 from duel d where d.p2 = p.id and d.status in ('open', 'active'))
        and not exists (select 1 from sim_challenge c where c.player_id = p.id and c.at > $gap)
      order by random() limit 20`),
    challenged: db.prepare('insert or replace into sim_challenge (player_id, at, bot_id) values (?, ?, ?)'),
    botChallengesToday: db.prepare('select count(*) as n from sim_challenge where bot_id = ? and at >= ?'),
    challengesToday: db.prepare('select count(*) as n from sim_challenge where at >= ?'),
  };

  const mode = () => q.setting.get('simbots')?.value ?? 'on';
  const enabled = () => mode() === 'on';

  /** Байт бота на этот день: k = 0 — сколько играет, 1 — в какой он форме. */
  const luck = (id, day, k) => createHash('sha1').update(`${id}:${day}`).digest()[k];

  /** Сколько партий бот сыграет сегодня: по уровню, у каждого своё, от дня. */
  function quota({ id, sim }, day) {
    const [from, to] = (SIM_LEVELS[sim] ?? SIM_LEVELS.mid).games;
    return from + (luck(id, day, 0) % (to - from + 1));
  }

  /** К какому рейтингу бот идёт сегодня, когда у первого из людей leader. */
  function goalOf({ id, sim }, day, leader) {
    const l = SIM_LEVELS[sim] ?? SIM_LEVELS.mid, form = luck(id, day, 1) / 255;
    const at = ([a, b]) => a + (b - a) * form;
    // Под потолком цели тоже разные: иначе у всего уровня стояло бы одно и то же число
    return Math.round(Math.min(simCap(sim, leader) + at([-90, -10]), Math.max(at(l.base), leader + at(l.gap))));
  }

  const between = ([a, b]) => Math.round(a + random() * (b - a));

  /** Опустить рейтинг ботов до потолка уровня. @returns {number} скольких опустили */
  function clampRatings() {
    const leader = players.leaderRating();
    let n = 0;
    for (const level of Object.keys(SIM_LEVELS)) {
      const cap = simCap(level, leader);
      n += Number(q.clamp.run(cap, level, cap).changes);
    }
    return n;
  }

  /** Завести ботов, если их ещё нет (и опустить рейтинг заведённых до потолка). @returns {number} сколько заведено */
  function ensure() {
    const clamped = clampRatings();
    if (clamped) log.info?.(`[simbots] рейтинг опущен до потолка: ${clamped}`);
    if (q.count.get().n > 0) return 0;
    const t = now();
    const skins = SKIN_IDS.filter((s) => s !== 'classic');
    ROSTER.forEach(([name, level], i) => {
      const st = START[level];
      const id = `u${createHash('sha1').update(`sim:${name}:${t}`).digest('hex').slice(0, 12)}`;
      // Аккаунт «завёлся» несколько недель назад, заходил недавно
      const created = t - between([10, 40]) * 86400_000;
      const wins = between(st.wins);
      q.add.run(id, name, between(st.rating), wins, between(st.losses), Math.min(wins, between([2, 6])),
        created, t - between([1, 30]) * 60_000, created, level);
      // Скин: у кого-то обычный смайлик, у остальных — разные
      const skin = i % 5 === 0 || !skins.length ? 'classic' : skins[(i * 7 + between([0, skins.length - 1])) % skins.length];
      q.skin.run(id, JSON.stringify({ owned: [skin], equipped: skin, boxes: 0 }), t);
    });
    log.info?.(`[simbots] заведено ботов: ${ROSTER.length}`);
    return ROSTER.length;
  }

  /** Итог партии двух ботов: шансы — по целям дня, рейтинг — Эло с поправкой на цель (см. шапку). */
  function playBots(a, b) {
    const day = analytics.dayOf(now()), leader = players.leaderRating();
    const goal = new Map([a, b].map((x) => [x, goalOf(x, day, leader)]));
    const p = 1 / (1 + 10 ** ((goal.get(b) - goal.get(a)) / 400));
    const [w, l] = random() < p ? [a, b] : [b, a];
    const { delta } = settle(w.rating, l.rating);
    const half = Math.max(1, Math.round(delta / 2));
    const after = cappedWin(w.sim, w.rating, w.rating + (w.rating < goal.get(w) ? delta : half), leader);
    players.rate(w.id, after, l.id, Math.max(MIN_RATING, l.rating - (l.rating < goal.get(l) ? half : delta)));
    social?.onRated({ winnerId: w.id, loserId: l.id, before: w.rating, after, delta: after - w.rating });
    const t = now();
    q.played.run(t, a.id);
    q.played.run(t, b.id);
    return { winner: w.id, loser: l.id, delta: after - w.rating };
  }

  /** Бот вызывает человека на дуэль. @returns {boolean} вызвал ли */
  function challengeHuman(bot, bots) {
    if (q.challengesToday.get(dayStartMs()).n >= HUMANS_PER_DAY) return false;
    const t = now();
    const dayStart = dayStartMs();
    // Кто из ботов сегодня ещё не исчерпал вызовы людям (BOT_CHALLENGES_PER_DAY)
    const fresh = new Set(bots.filter((b) => q.botChallengesToday.get(b.id, dayStart).n < BOT_CHALLENGES_PER_DAY).map((b) => b.id));
    if (!fresh.size) return false;
    const list = q.humans.all({ active: t - ACTIVE_MS, gap: t - CHALLENGE_GAP });
    for (const h of list) {
      const newbie = h.wins + h.losses < 5;
      // Новичку — слабый бот; остальным — ближайший по рейтингу (этот или другой с запасом партий)
      const pool = bots.filter((b) => b.left > 0 && fresh.has(b.id) && (!newbie || b.sim === 'weak'));
      if (!pool.length) continue;
      const pick = newbie ? (pool.find((b) => b.id === bot.id) ?? pool[0])
        : pool.reduce((best, b) => (Math.abs(b.rating - h.rating) < Math.abs(best.rating - h.rating) ? b : best));
      const r = duels.create(pick, { opponent: h.id, theyFirst: true });
      if (!r?.duel || r.existing) continue;
      q.challenged.run(h.id, t, pick.id);
      fresh.delete(pick.id);
      q.played.run(t, pick.id);
      pick.left--;
      return true;
    }
    return false;
  }

  /** Начало текущего дня по поясу бота (пояс — с целым числом часов). */
  function dayStartMs() {
    const t = now();
    return t - analytics.hourOf(t) * 3600_000 - (t % 3600_000);
  }

  /**
   * Раз в полминуты: кому из ботов пора сыграть. Вероятность на такт —
   * оставшиеся партии на оставшиеся такты дня: партии ложатся равномерно.
   * @returns {{bots:number, humans:number}} сколько партий сыграно сейчас
   */
  function tick() {
    const out = { bots: 0, humans: 0 };
    // Дуэли с людьми доигрываются и при выключенных ботах — потолок всегда
    clampRatings();
    if (!enabled()) return out;
    const hour = analytics.hourOf(now());
    if (hour < PLAY_FROM || hour >= PLAY_TO) return out;
    const day = analytics.dayOf(now());
    const bots = q.bots.all().map((b) => {
      if (b.sim_day !== day) { q.day.run(day, b.id); b.sim_games = 0; }
      return { ...b, left: quota(b, day) - (b.sim_day === day ? b.sim_games : 0) };
    });
    const minutesLeft = Math.max(1, (PLAY_TO - hour) * 60 - new Date(now()).getUTCMinutes());
    const ticksLeft = Math.max(1, (minutesLeft * 60_000) / TICK_MS);
    for (const bot of bots) {
      if (bot.left <= 0 || random() >= bot.left / ticksLeft) continue;
      try {
        if (random() < HUMAN_SHARE && challengeHuman(bot, bots)) { out.humans++; continue; }
        // Ближайший по рейтингу с разбросом FOE_SPREAD, чтобы пары менялись
        const gap = (b) => Math.abs(b.rating - bot.rating) + random() * FOE_SPREAD;
        const foes = bots.filter((b) => b.id !== bot.id && b.left > 0).map((b) => [gap(b), b]);
        // Соперник только с запасом партий: иначе он перебирал бы свой дневной лимит
        const foe = foes.length ? foes.reduce((x, y) => (y[0] < x[0] ? y : x))[1] : null;
        if (!foe) continue;
        const r = playBots(bot, foe);
        // Рейтинг в памяти — для следующих партий этого такта
        for (const b of [bot, foe]) {
          b.left--;
          b.rating = players.byId(b.id)?.rating ?? b.rating;
        }
        if (r) out.bots++;
      } catch (e) { log.warn?.('[simbots]', e.message); }
    }
    return out;
  }

  /** Сводка для админа. */
  function report() {
    const list = q.bots.all(), leader = players.leaderRating(), day = analytics.dayOf(now());
    const lines = list.sort((a, b) => b.rating - a.rating)
      .map((b) => `${b.name} · ${b.sim} · ${b.rating} → ${goalOf(b, day, leader)} · ${b.wins}/${b.losses} · сегодня ${b.sim_day === day ? b.sim_games : 0}`);
    return `Боты: ${mode()} · первый из людей ${leader}\n${lines.join('\n') || 'нет'}\n\n/simbots on · off · hide`;
  }

  function setMode(m) {
    if (!['on', 'off', 'hide'].includes(m)) return false;
    q.setSetting.run('simbots', m);
    return true;
  }

  return { ensure, tick, report, setMode, mode, enabled, playBots, quota, goalOf, clampRatings };
}
