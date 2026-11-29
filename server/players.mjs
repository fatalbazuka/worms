/**
 * Игроки: заводятся из Telegram (вход в мини-приложение или /start в
 * боте), id — tg<id>; аккаунты сайта (почта или логин от админа) и боты —
 * u<hex>. Здесь же вид игрока наружу (view), Эло-итог (rate), топы, код
 * игрока, бан, поиск для админки, история боёв по сети.
 *
 * Главное: createPlayers({db, now, adminIds}); skinSql(idCol) — SQL надетого
 * скина из копии прогресса (save_kv, ключ 'worms.skins.v1' — это ключ
 * localStorage игры, переименовывать нельзя).
 *
 * Подводные камни:
 *   • view(p, {self: true}) пишет в базу: codeOf() выдаёт код при первом показе;
 *   • view().telegram всегда true (даже у почты) — поле устарело, но форма
 *     ответа общая с выкаченными клиентами; честное — hasTelegram;
 *   • место (rank) и топ не считают забаненных и ботов при /simbots hide
 *     (SIMBOTS_HIDDEN_SQL), то же правило — в seasons.mjs и social.mjs;
 *   • name_key — логин для сайта (исторически «ник в нижнем регистре»).
 */
import { randomBytes, randomInt } from 'node:crypto';
import { START_RATING } from './lib/elo.js';
import { displayName } from './lib/telegram.js';
import { CODE_ABC } from './lib/rooms.js';
import { SIMBOTS_HIDDEN_SQL } from './simbots.mjs';

/** Надетый скин игрока idCol из его прогресса на сервере; битая копия — null. */
export const skinSql = (idCol) => `(select case when json_valid(s.value) then json_extract(s.value, '$.equipped') end
  from save_kv s where s.player_id = ${idCol} and s.key = 'worms.skins.v1')`;
const SKIN_SQL = skinSql('player.id');

export function createPlayers({ db, now = () => Date.now(), adminIds = new Set() }) {
  const q = {
    byId: db.prepare('select * from player where id = ?'),
    byTg: db.prepare('select * from player where tg_id = ?'),
    markApp: db.prepare('update player set app_at = ? where id = ? and app_at is null'),
    byLogin: db.prepare('select * from player where name_key = ?'),
    setLogin: db.prepare('update player set name_key = ?, pass_hash = ? where id = ?'),
    byEmail: db.prepare('select * from player where email = ?'),
    setEmail: db.prepare('update player set email = ?, pass_hash = ? where id = ?'),
    insertEmail: db.prepare(`insert into player (id, name, name_key, pass_hash, tg_id, rating, created_at, seen_at, app_at, email)
                             values (?, ?, null, ?, null, ?, ?, ?, ?, ?)`),
    // Аккаунт только для сайта, без Telegram: id u<hex>, вход логином и паролем
    insertWeb: db.prepare(`insert into player (id, name, name_key, pass_hash, tg_id, rating, created_at, seen_at, app_at)
                           values (?, ?, ?, ?, null, ?, ?, ?, ?)`),
    insert: db.prepare(`insert into player (id, name, name_key, pass_hash, tg_id, rating, photo, created_at, seen_at)
                        values (?, ?, null, null, ?, ?, ?, ?, ?)`),
    update: db.prepare('update player set name = ?, photo = coalesce(?, photo), seen_at = ? where id = ?'),
    rank: db.prepare(`select count(*) + 1 as rank from player where wins + losses > 0 and banned_at is null and rating > ?
                       and (sim is null or not ${SIMBOTS_HIDDEN_SQL})`),
    // skin — надетый скин из прогресса на сервере (save_kv): топ показывает
    // игроков в их модельках. Битая копия — null, а не ошибка всего топа
    top: db.prepare(`select id, name, photo, rating, wins, losses, tourney_wins, ${SKIN_SQL} as skin from player
                     where wins + losses > 0 and banned_at is null
                       -- боты (server/simbots.mjs) прячутся из таблицы по /simbots hide
                       and (sim is null or not ${SIMBOTS_HIDDEN_SQL})
                     order by rating desc, wins desc, created_at asc limit ?`),
    topTourney: db.prepare(`select id, name, photo, rating, wins, losses, tourney_wins, ${SKIN_SQL} as skin from player
                            where tourney_wins > 0 and banned_at is null order by tourney_wins desc, rating desc limit ?`),
    // Админка: поиск по нику, Telegram ID или id; без запроса — последние зашедшие
    search: db.prepare(`select id, name, tg_id, rating, wins, losses, tourney_wins, created_at, seen_at, banned_at
                        from player where (? = '' or name like ? or cast(tg_id as text) = ? or id = ?)
                        order by seen_at desc limit ?`),
    ban: db.prepare('update player set banned_at = ? where id = ?'),
    byCode: db.prepare('select * from player where code = ?'),
    setCode: db.prepare('update player set code = ? where id = ? and code is null'),
    won: db.prepare(`update player set rating = ?, wins = wins + 1, streak = streak + 1, season_games = season_games + 1,
                     best_streak = max(best_streak, streak + 1) where id = ?`),
    lost: db.prepare('update player set rating = ?, losses = losses + 1, streak = 0, season_games = season_games + 1 where id = ?'),
    duels: db.prepare(`select * from match where (p1 = ? or p2 = ?) and status in ('confirmed', 'disputed')
                       order by settled_at desc limit ?`),
  };

  /** Завести или освежить игрока по пользователю Telegram. */
  function upsertTg(user, photo = null) {
    const tgId = Number(user.id);
    const id = `tg${tgId}`;
    const name = displayName(user).slice(0, 32);
    const t = now();
    if (q.byTg.get(tgId)) q.update.run(name, photo, t, id);
    else q.insert.run(id, name, tgId, START_RATING, photo, t, t);
    return q.byId.get(id);
  }

  /** Вход с сайта: логин (в нижнем регистре) и хеш пароля. */
  function byLogin(login) { return q.byLogin.get(String(login ?? '').trim().toLowerCase()) ?? null; }
  function setLogin(id, login, passHash) { q.setLogin.run(String(login).toLowerCase(), passHash, id); }

  /** Почта для входа с сайта — в нижнем регистре. */
  const emailKey = (e) => String(e ?? '').trim().toLowerCase();
  function byEmail(email) { return q.byEmail.get(emailKey(email)) ?? null; }
  function setEmail(id, email, passHash) { q.setEmail.run(emailKey(email), passHash, id); }

  /** Игрок впервые открыл игру. */
  function markApp(id) { q.markApp.run(now(), id); }

  const isAdmin = (p) => Boolean(p?.tg_id && adminIds.has(Number(p.tg_id)));

  function titles(p) {
    try { return JSON.parse(p.titles || '[]'); } catch { return []; }
  }

  /**
   * Код игрока для вызова без чата: пять знаков без похожих (0/O, 1/I).
   * Выдаётся один раз и больше не меняется.
   */
  function codeOf(p) {
    if (!p) return null;
    if (p.code) return p.code;
    for (let i = 0; i < 20; i++) {
      let c = '';
      while (c.length < 5) c += CODE_ABC[randomInt(CODE_ABC.length)];
      if (q.byCode.get(c)) continue;
      q.setCode.run(c, p.id);
      const fresh = q.byId.get(p.id)?.code;
      if (fresh) { p.code = fresh; return fresh; }
    }
    return null;
  }

  /** Игрок по коду (без учёта регистра и пробелов). */
  function byCode(raw) {
    const c = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return c.length === 5 ? q.byCode.get(c) ?? null : null;
  }

  /** Итог боя на рейтинг: победителю +, проигравшему −, серия и счёт побед. */
  function rate(winnerId, winnerRating, loserId, loserRating) {
    q.won.run(winnerRating, winnerId);
    q.lost.run(loserRating, loserId);
  }

  /** Игрок наружу: без служебных полей, с местом в таблице и статистикой. */
  function view(p, { self = false } = {}) {
    if (!p) return null;
    const played = p.wins + p.losses;
    const out = {
      id: p.id, name: p.name, photo: p.photo ?? null, rating: p.rating,
      wins: p.wins, losses: p.losses, telegram: true,
      rank: played > 0 ? q.rank.get(p.rating).rank : null,
      winrate: played > 0 ? Math.round((p.wins / played) * 100) : null,
      streak: p.streak, bestStreak: p.best_streak,
      tourneyWins: p.tourney_wins, titles: titles(p),
    };
    if (self && isAdmin(p)) out.admin = true;
    if (self) {
      out.code = codeOf(p);
      // Как ещё можно войти: почта для сайта и привязан ли Telegram
      out.email = p.email ?? null;
      out.login = p.name_key ?? null;
      out.hasTelegram = Boolean(p.tg_id);
    }
    return out;
  }

  /** Дуэли на рейтинг для истории кабинета. */
  function duelHistory(playerId, limit = 20) {
    return q.duels.all(playerId, playerId, limit).map((m) => {
      const foeId = m.p1 === playerId ? m.p2 : m.p1;
      const foe = q.byId.get(foeId);
      const myClaim = m.p1 === playerId ? m.p1_claim : m.p2_claim;
      const won = m.status === 'confirmed' ? myClaim === 'win' : null;
      return {
        kind: 'duel', at: m.settled_at, won, status: m.status,
        delta: m.delta == null ? null : (won ? m.delta : -m.delta),
        opponent: foe ? { id: foe.id, name: foe.name, photo: foe.photo } : null,
      };
    });
  }

  return {
    byId: (id) => q.byId.get(id),
    byTg: (tgId) => q.byTg.get(Number(tgId)),
    upsertTg, markApp, byLogin, setLogin, byEmail, setEmail, view, isAdmin, duelHistory, codeOf, byCode, rate,
    /** Регистрация с сайта по почте: id u<hex>, без Telegram. */
    createEmail: (email, name, passHash) => {
      const id = `u${randomBytes(6).toString('hex')}`;
      const t = now();
      q.insertEmail.run(id, name, passHash, START_RATING, t, t, t, emailKey(email));
      return q.byId.get(id);
    },
    createWeb: (login, name, passHash) => {
      const id = `u${randomBytes(6).toString('hex')}`;
      const t = now();
      q.insertWeb.run(id, name, String(login).toLowerCase(), passHash, START_RATING, t, t, t);
      return q.byId.get(id);
    },
    search: (text, limit = 50) => {
      const t = String(text ?? '').trim().slice(0, 60);
      return q.search.all(t, `%${t}%`, t, t, Math.max(1, Math.min(200, limit))).map((r) => ({ ...r }));
    },
    setBan: (id, on) => q.ban.run(on ? now() : null, id),
    top: (n) => q.top.all(n).map((r) => ({ ...r })),
    topTourney: (n) => q.topTourney.all(n).map((r) => ({ ...r })),
  };
}
