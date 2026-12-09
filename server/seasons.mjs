/**
 * Сезоны рейтинга: сезон идёт SEASON_DAYS дней от начала (ends_at, игре —
 * endsAt) и закрывается сам в tick (раз в 30 с из ticker.mjs) — тем же
 * finish, что и команда админа (бот: /finish season или /season end), она
 * осталась: закрыть раньше срока. Следующий сезон начинается сразу, с
 * минуты закрытия. Повторное закрытие — ничего (finished_at is null в
 * запросе done). Сезон, шедший до появления срока, получил его миграцией
 * 37: 28 дней от начала, но не меньше 7 дней от выкладки.
 *
 * За сутки до конца (WARN_MS) — одно сообщение бота тем, кто в зачёте и кому
 * до следующей лиги не больше NEAR_LEAGUE очков (не отписавшимся /mute, не
 * ботам); отметка season.warned_at — один раз за сезон.
 * При закрытии:
 *
 *   — все, кто сыграл за сезон хотя бы MIN_GAMES партий на рейтинг (дуэли и
 *     бои по сети), выстраиваются по рейтингу; боты (server/simbots.mjs)
 *     для игроков неотличимы: место, медаль, титул и «чемпион сезона» в
 *     ленте — как у людей, только без монет, коробок и сообщения;
 *   — каждому — медаль сезона (medalFor: топ-1, топ-3, дальше по рейтингу —
 *     бриллиант, золото, серебро, бронза), в season_result.medal (миграция 27);
 *     игра рисует её с номером сезона «S1» поверх картинки;
 *   — людям — награда: по лиге (монеты и коробки) и за место (коробки,
 *     монеты, титул «Чемпион сезона N» и т. п.). Монеты и коробки за место
 *     считаются по месту среди людей (боты призовых мест не съедают: человек
 *     на 4-м месте за тремя ботами получает призы 1-го); место в таблице,
 *     медаль, титул и лента — по общему месту, как видят игроки. Награда ложится подарком
 *     (таблица bonus — как подарки из админки): игра заберёт её сама, а
 *     бот напишет итог — кроме отписавшихся (/mute); сезон кончается в
 *     полночь, поэтому ночью (вне DAY_FROM–DAY_TO) итог приходит без звука;
 *   — трём, кто привёл за сезон больше друзей (INVITE_PRIZES), — подарок;
 *   — рейтинг всех (и ботов) — снова 1000 (START_RATING): сезон с чистого листа.
 *
 * Лиги — те же, что в игре (src/platform/league.js); их границы здесь
 * повторены, потому что сервер собирается без кода игры (теста сверки нет —
 * правя LEAGUES, сверь руками).
 *
 * Главное: createSeasons({db, notify, post, tz, now}) → current, tick (раз в
 * 30 с из ticker.mjs), finish (/season end), info (GET /api/season), report.
 * Чистые: leagueOf(rating), rewardFor(rank, rating, n); LEAGUES, PLACES.
 *
 * Известное расхождение: при /simbots hide место на экране (info, запрос
 * above) спрятанных ботов не считает, а finish() ранжирует всех, включая
 * ботов. Пока боты видны (on/off) — совпадает.
 */
import { tx } from './db.mjs';
import { tzParts } from './lib/tz.js';
import { SIMBOTS_HIDDEN_SQL } from './simbots.mjs';
import { DAY_FROM, DAY_TO } from './analytics.mjs';

export const MIN_GAMES = 3;
/** Рейтинг всех после закрытия сезона. */
export const RESET_RATING = 1000;
/** Длина сезона: от начала до автозакрытия. */
export const SEASON_DAYS = 28;
const SEASON_MS = SEASON_DAYS * 86400_000;
/** За сколько до конца бот пишет «сезон кончается» — и кому: до лиги выше не больше NEAR_LEAGUE очков. */
const WARN_MS = 86400_000;
export const NEAR_LEAGUE = 30;            // победа над равным +10, над сильным до +20: 2–3 победы

/**
 * Медали сезона: топ-1 и топ-3 — за место (боты места занимают), остальные — по
 * рейтингу в конце сезона (min). Картинки — assets/ui/medal_<id>.png, номер
 * сезона игра пишет поверх (src/ui/AccountDialog.js).
 */
export const MEDALS = [
  { id: 'top1', name: 'Чемпион' },
  { id: 'top3', name: 'Призёр' },
  { id: 'diamond', name: 'Бриллиант', min: 1400 },
  { id: 'gold', name: 'Золото', min: 1250 },
  { id: 'silver', name: 'Серебро', min: 1100 },
  { id: 'bronze', name: 'Бронза', min: 0 },
];

/** Медаль за место rank и рейтинг. */
export function medalFor(rank, rating) {
  if (rank === 1) return 'top1';
  if (rank <= 3) return 'top3';
  return MEDALS.find((m) => m.min != null && rating >= m.min).id;
}
const medalName = (id) => MEDALS.find((m) => m.id === id)?.name ?? id;

/**
 * Английские имена для сообщений бота (игра переводит сама, src/i18n/en.js;
 * бот — здесь): медали, лиги и титулы за место (по русскому началу титула).
 */
const EN_NAMES = {
  Чемпион: 'Champion', Призёр: 'Medalist', Бриллиант: 'Diamond', Золото: 'Gold', Серебро: 'Silver', Бронза: 'Bronze',
  Дерево: 'Wood', Железо: 'Iron', Рубин: 'Ruby', Легенда: 'Legend',
};
const enName = (ru) => EN_NAMES[ru] ?? ru;
const EN_TITLES = [['🏆 Чемпион сезона', '🏆 Season champion'], ['🥈 Призёр сезона', '🥈 Season runner-up'],
  ['🥉 Призёр сезона', '🥉 Season third place'], ['⭐ Топ-10 сезона', '⭐ Season top 10']];
const enTitle = (t) => {
  const hit = EN_TITLES.find(([ru]) => t.startsWith(ru));
  return hit ? hit[1] + t.slice(hit[0].length) : t;
};

export const LEAGUES = [
  { id: 'wood', name: 'Дерево', min: 0, coins: 50, boxes: 0 },
  { id: 'iron', name: 'Железо', min: 850, coins: 50, boxes: 0 },
  { id: 'bronze', name: 'Бронза', min: 950, coins: 100, boxes: 0 },
  { id: 'silver', name: 'Серебро', min: 1100, coins: 100, boxes: 1 },
  { id: 'gold', name: 'Золото', min: 1250, coins: 150, boxes: 2 },
  { id: 'ruby', name: 'Рубин', min: 1400, coins: 200, boxes: 3 },
  { id: 'legend', name: 'Легенда', min: 1600, coins: 300, boxes: 4 },
];

/**
 * Кто привёл больше друзей за сезон (друг считается, когда сыграл первый бой
 * на рейтинг: bonus reason 'ref-play-host', shop.friendPlayed) — трём лучшим.
 */
export const INVITE_PRIZES = [
  { boxes: 3, coins: 500 },
  { boxes: 2, coins: 300 },
  { boxes: 1, coins: 200 },
];

/** Награда за место — сверх награды лиги. */
export const PLACES = [
  { from: 1, to: 1, boxes: 3, coins: 500, title: '🏆 Чемпион сезона' },
  { from: 2, to: 2, boxes: 2, coins: 300, title: '🥈 Призёр сезона' },
  { from: 3, to: 3, boxes: 2, coins: 300, title: '🥉 Призёр сезона' },
  { from: 4, to: 10, boxes: 1, coins: 100, title: '⭐ Топ-10 сезона' },
];

/** «очко», «очка» или «очков» после числа n. */
function pointsWord(n) {
  return n % 10 === 1 && n % 100 !== 11 ? 'очко'
    : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'очка' : 'очков';
}

export function leagueOf(rating) {
  let found = LEAGUES[0];
  for (const l of LEAGUES) if (rating >= l.min) found = l;
  return found;
}

/** Награда игроку за место rank с рейтингом rating в сезоне n. */
export function rewardFor(rank, rating, n) {
  const l = leagueOf(rating);
  const p = PLACES.find((x) => rank >= x.from && rank <= x.to);
  return {
    league: l.id, leagueName: l.name,
    boxes: l.boxes + (p?.boxes ?? 0),
    coins: l.coins + (p?.coins ?? 0),
    title: p ? `${p.title} ${n}` : null,
  };
}

export function createSeasons({ db, notify = async () => null, post = () => {}, tz = 'Europe/Moscow', now = () => Date.now(), log = console }) {
  const q = {
    current: db.prepare('select * from season where finished_at is null order by id desc limit 1'),
    last: db.prepare('select * from season where finished_at is not null order by id desc limit 1'),
    add: db.prepare('insert into season (starts_at, ends_at) values (?, ?)'),
    warned: db.prepare('update season set warned_at = ? where id = ? and warned_at is null'),
    // Кому писать «сезон кончается»: люди в зачёте, не отписались и не заблокировали бота
    warnable: db.prepare(`select id, rating from player where sim is null and tg_id is not null and banned_at is null
                            and remind = 1 and blocked_at is null and season_games >= ?`),
    done: db.prepare('update season set finished_at = ? where id = ? and finished_at is null'),
    // Боты (sim) места занимают; монеты и коробки — только людям (finish)
    ranked: db.prepare(`select * from player where season_games >= ? and banned_at is null
                        order by rating desc, wins desc, created_at asc`),
    result: db.prepare(`insert or ignore into season_result (season_id, player_id, rank, rating, league, boxes, coins, title, medal)
                        values (?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    medals: db.prepare('select season_id, medal, rank, rating from season_result where player_id = ? and medal is not null order by season_id desc'),
    gift: db.prepare(`insert into bonus (player_id, boxes, coins, skin, reason, ref, created_at)
                      values (?, ?, ?, null, 'season', ?, ?)`),
    titles: db.prepare('update player set titles = ? where id = ?'),
    // Кто привёл больше друзей, сыгравших первый бой (shop.friendPlayed)
    inviters: db.prepare(`select b.player_id as id, p.name, p.tg_id, p.remind, p.blocked_at, count(*) as n
                          from bonus b join player p on p.id = b.player_id
                          where b.reason = 'ref-play-host' and b.created_at >= ? and b.created_at < ? and p.banned_at is null
                          group by b.player_id order by n desc, max(b.created_at) asc limit ?`),
    myInvited: db.prepare(`select count(*) as n from bonus where player_id = ? and reason = 'ref-play-host'
                             and created_at >= ? and created_at < ?`),
    inviteGift: db.prepare(`insert into bonus (player_id, boxes, coins, skin, reason, ref, created_at)
                            values (?, ?, ?, null, 'season-invite', ?, ?)`),
    reset: db.prepare('update player set rating = ?, season_games = 0'),
    resetGames: db.prepare('update player set season_games = 0'),
    myResult: db.prepare('select * from season_result where player_id = ? order by season_id desc limit 1'),
    me: db.prepare('select season_games, rating from player where id = ?'),
    // Место на экране не считает ботов, спрятанных /simbots hide (как общий
    // топ), а finish() ранжирует всех: см. «подводные камни» в шапке
    above: db.prepare(`select count(*) as n from player where season_games >= ? and banned_at is null and rating > ?
                         and (sim is null or not ${SIMBOTS_HIDDEN_SQL})`),
  };

  // ------------------------------------------------------------ время

  // ------------------------------------------------------------ сезоны

  /** Идущий сезон; нет — заводим: с конца прошлого (его закрытия) или с этой минуты. */
  function current() {
    const s = q.current.get();
    if (s) return s;
    const t = now();
    const prev = q.last.get();
    const start = prev ? prev.finished_at : t;
    const end = start + SEASON_MS;
    const id = q.add.run(start, end).lastInsertRowid;
    if (!prev) q.resetGames.run();
    return { id: Number(id), starts_at: start, ends_at: end, finished_at: null };
  }

  /**
   * Закрыть сезон: места, награды, титулы, сброс рейтинга. Всё — одной
   * транзакцией; сообщения — после неё.
   * @returns {{season:number, rewarded:number}|null}
   */
  function finish(s) {
    const t = now();
    const prizes = [], invites = [];
    const ok = tx(db, () => {
      if (q.done.run(t, s.id).changes === 0) return false;
      let humans = 0;
      q.ranked.all(MIN_GAMES).forEach((p, i) => {
        const rank = i + 1;
        // Боты (server/simbots.mjs) для игроков — люди: место, медаль, титул и
        // строка «чемпион сезона» в ленте — как у всех; монет, коробок и
        // сообщения — нет (им не нужно, и в профиле награду не видно).
        // Монеты и коробки человеку — за место среди людей (prize)
        const sim = Boolean(p.sim);
        if (!sim) humans++;
        const shown = rewardFor(rank, p.rating, s.id);
        const prize = rewardFor(sim ? rank : humans, p.rating, s.id);
        const r = { ...shown, boxes: prize.boxes, coins: prize.coins };
        const medal = medalFor(rank, p.rating);
        q.result.run(s.id, p.id, rank, p.rating, r.league, sim ? 0 : r.boxes, sim ? 0 : r.coins, r.title, medal);
        if (!sim && (r.boxes || r.coins)) q.gift.run(p.id, r.boxes, r.coins, String(s.id), t);
        if (r.title) {
          let titles = [];
          try { titles = JSON.parse(p.titles || '[]'); } catch { titles = []; }
          titles.unshift({ title: r.title, at: t });
          q.titles.run(JSON.stringify(titles.slice(0, 20)), p.id);
        }
        if (p.tg_id && !sim) prizes.push({ id: p.id, rank, medal, muted: !p.remind || p.blocked_at != null, ...r });
        if (rank === 1) post('season', p.id, `🏆 ${p.name} — чемпион сезона ${s.id}`, { who: p.name, season: s.id });
      });
      q.inviters.all(s.starts_at, t, INVITE_PRIZES.length).forEach((p, i) => {
        const r = INVITE_PRIZES[i];
        q.inviteGift.run(p.id, r.boxes, r.coins, String(s.id), t);
        if (p.tg_id) invites.push({ id: p.id, place: i + 1, n: p.n, muted: !p.remind || p.blocked_at != null, ...r });
      });
      q.reset.run(RESET_RATING);
      return true;
    });
    if (!ok) return null;
    log.info?.(`[seasons] сезон ${s.id} окончен, наград: ${prizes.length}`);
    // Бот пишет каждому итог — по очереди, без спешки; отписавшимся (/mute)
    // не пишет (награда и так в игре), ночью — без звука
    const hour = tzParts(t, tz).h;
    const silent = hour < DAY_FROM || hour >= DAY_TO;
    (async () => {
      for (const p of prizes) {
        if (p.muted) continue;
        const text = (en) => {
          const gift = [p.boxes ? `🎁 ×${p.boxes}` : '', p.coins ? `+${p.coins} ${en ? 'coins' : 'монет'}` : ''].filter(Boolean).join(', ');
          if (en) {
            return `🏁 Season ${s.id} is over!\nYour place: #${p.rank} · ${enName(p.leagueName)} league.`
              + `\n🏅 Season medal: ${enName(medalName(p.medal))} — it's in your profile.`
              + `${p.title ? `\nTitle: ${enTitle(p.title)}` : ''}${gift ? `\nReward: ${gift} — already in the game.` : ''}`
              + `\n\nSeason ${s.id + 1} has begun: everyone is back to 1000 — time to climb.`;
          }
          return `🏁 Сезон ${s.id} окончен!\nТвоё место: ${p.rank} · лига ${p.leagueName}.`
            + `\n🏅 Медаль сезона: ${medalName(p.medal)} — она в профиле.`
            + `${p.title ? `\nТитул: ${p.title}` : ''}${gift ? `\nНаграда: ${gift} — уже в игре.` : ''}`
            + `\n\nСезон ${s.id + 1} начался: у всех снова 1000 — самое время рвануть наверх.`;
        };
        await notify(p.id, text, { button: (en) => (en ? '🏆 Open the rating' : '🏆 Открыть рейтинг'), params: '?top=1', silent }).catch(() => null);
      }
      for (const p of invites) {
        if (p.muted) continue;
        const text = (en) => (en
          ? `👥 Season ${s.id}: you're #${p.place} by invited friends (${p.n})!\nReward: 🎁 ×${p.boxes}, +${p.coins} coins — already in the game.`
          : `👥 Сезон ${s.id}: ты ${p.place}-й по приглашённым друзьям (${p.n})!`
            + `\nНаграда: 🎁 ×${p.boxes}, +${p.coins} монет — уже в игре.`);
        await notify(p.id, text, { silent }).catch(() => null);
      }
    })();
    return { season: s.id, rewarded: prizes.length };
  }

  /**
   * Раз в полминуты: идущий сезон есть; за сутки до конца — «скоро конец»
   * тем, кому до лиги рукой подать; срок вышел — закрыть и начать следующий.
   * @returns {{season:number, rewarded:number}|null} итог, если сезон закрылся
   */
  function tick() {
    const s = current();
    const t = now();
    if (t >= s.ends_at) return finishNow();
    if (!s.warned_at && s.ends_at - t <= WARN_MS && q.warned.run(t, s.id).changes) warnNear(s, t);
    return null;
  }

  /** «Сезон кончается через сутки»: кому до следующей лиги не больше NEAR_LEAGUE очков. */
  function warnNear(s, t) {
    const hour = tzParts(t, tz).h;
    const silent = hour < DAY_FROM || hour >= DAY_TO;
    const near = [];
    for (const p of q.warnable.all(MIN_GAMES)) {
      const next = LEAGUES.find((l) => l.min > p.rating);
      if (next && next.min - p.rating <= NEAR_LEAGUE) near.push({ id: p.id, gap: next.min - p.rating, next });
    }
    (async () => {
      for (const p of near) {
        const text = (en) => {
          const gift = [p.next.boxes ? `🎁 ×${p.next.boxes}` : '', `+${p.next.coins} ${en ? 'coins' : 'монет'}`].filter(Boolean).join(', ');
          return en
            ? `⏳ Season ${s.id} ends in 24 hours!\nYou are ${p.gap} rating points from the ${enName(p.next.name)} league — `
              + `grab it in time. League reward: ${gift}.\n\n/mute — don't message me`
            : `⏳ Сезон ${s.id} кончается через сутки!\nДо лиги ${p.next.name} тебе ${p.gap} ${pointsWord(p.gap)} рейтинга — `
              + `успей её взять. Награда лиги: ${gift}.\n\n/mute — не писать`;
        };
        await notify(p.id, text, { button: (en) => (en ? '⚔️ To battle' : '⚔️ В бой'), silent }).catch(() => null);
      }
    })();
    return near.length;
  }

  /** Закрыть идущий сезон (админ: /finish season) и сразу начать следующий. */
  function finishNow() {
    const r = finish(current());
    current();
    return r;
  }

  /** Для игры: идущий сезон, награды, где игрок сейчас и чем кончился прошлый. */
  function info(meId = null) {
    const s = current();
    const out = {
      // endsAt — когда сезон закроется сам (админ может раньше: /finish season)
      n: s.id, startsAt: s.starts_at, endsAt: s.ends_at, now: now(), minGames: MIN_GAMES,
      medals: MEDALS,
      leagues: LEAGUES.map(({ id, name, min, coins, boxes }) => ({ id, name, min, coins, boxes })),
      places: PLACES,
      invite: {
        prizes: INVITE_PRIZES,
        top: q.inviters.all(s.starts_at, now() + 1, INVITE_PRIZES.length).map((p) => ({ name: p.name, n: p.n })),
      },
    };
    if (meId) {
      const me = q.me.get(meId);
      if (me) {
        const eligible = me.season_games >= MIN_GAMES;
        const rank = eligible ? q.above.get(MIN_GAMES, me.rating).n + 1 : null;
        // medal — какая будет, если сезон закроют сейчас
        out.me = { games: me.season_games, eligible, rank, medal: eligible ? medalFor(rank, me.rating) : null };
      }
      out.invite.me = q.myInvited.get(meId, s.starts_at, now() + 1).n;
      const last = q.myResult.get(meId);
      if (last) {
        out.last = { n: last.season_id, rank: last.rank, rating: last.rating, league: last.league,
          boxes: last.boxes, coins: last.coins, title: last.title, medal: last.medal ?? null };
      }
    }
    return out;
  }

  /** Сводка для админа. */
  function report() {
    const s = current();
    const days = Math.floor(Math.max(0, now() - s.starts_at) / 86400_000);
    const n = q.ranked.all(MIN_GAMES).length;
    const left = Math.max(0, s.ends_at - now());
    return `Сезон ${s.id}: идёт ${days} д, до конца ${Math.floor(left / 86400_000)} д ${Math.floor((left % 86400_000) / 3600_000)} ч, `
      + `в зачёте (≥${MIN_GAMES} партий): ${n}.`
      + '\n/finish season — закрыть сейчас: награды, медали, рейтинг всем 1000, сразу новый сезон';
  }

  /** Медали игрока за прошлые сезоны: [{season, medal, rank, rating}], свежие первыми. */
  const medalsOf = (playerId) => q.medals.all(playerId).map((r) => ({ season: r.season_id, medal: r.medal, rank: r.rank, rating: r.rating }));

  return { current, tick, finish: finishNow, info, report, medalsOf };
}
