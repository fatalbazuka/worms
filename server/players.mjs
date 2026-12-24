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
 * Публичный id (pub_id, p<16 hex>): Telegram ID в id игрока чужим не
 * показываем. Наружу про других — publicId(id) или idFor(id, viewerId)
 * (свой id игроку — как есть: клиент сверяет «это я» по player().id);
 * с клиента про другого — resolve(raw): принимает и публичный, и прежний
 * tg…/u… (выкаченные клиенты, hello.pid соперника по сети).
 * Заблокировал бота — setBlocked/isBlocked (blocked_at, хуки server/tgapi.mjs);
 * upsertTg снимает отметку: игрок сам пришёл.
 *
 * Подводные камни:
 *   • новый ответ с чужими id — только через publicId/idFor, иначе снова
 *     утечёт Telegram ID; приём чужого id — через resolve;
 *   • view(p, {self: true}) пишет в базу: codeOf() выдаёт код при первом показе;
 *   • view().telegram всегда true (даже у почты) — поле устарело, но форма
 *     ответа общая с выкаченными клиентами; честное — hasTelegram;
 *   • место (rank) и топ не считают забаненных и ботов при /simbots hide
 *     (SIMBOTS_HIDDEN_SQL), то же правило — в seasons.mjs и social.mjs;
 *   • name_key — логин для сайта (исторически «ник в нижнем регистре»).
 */
import { randomBytes, randomInt } from 'node:crypto';
import { MIN_RATING, START_RATING } from './lib/elo.js';
import { displayName } from './lib/telegram.js';
import { CODE_ABC } from './lib/rooms.js';
import { SIMBOTS_HIDDEN_SQL } from './simbots.mjs';

/** Надетый скин игрока idCol из его прогресса на сервере; битая копия — null. */
export const skinSql = (idCol) => `(select case when json_valid(s.value) then json_extract(s.value, '$.equipped') end
  from save_kv s where s.player_id = ${idCol} and s.key = 'worms.skins.v1')`;
const SKIN_SQL = skinSql('player.id');

/** Вид публичного id (players.publicId): p и 16 hex. Настоящие id — tg<число> и u<hex>. */
export const PUB_ID = /^p[0-9a-f]{16}$/;

export function createPlayers({ db, now = () => Date.now(), adminIds = new Set() }) {
  const q = {
    // Медали сезонов (server/seasons.mjs, миграция 27) — в кабинет игрока
    medals: db.prepare('select season_id as season, medal from season_result where player_id = ? and medal is not null order by season_id desc limit 40'),
    byId: db.prepare('select * from player where id = ?'),
    byTg: db.prepare('select * from player where tg_id = ?'),
    markApp: db.prepare('update player set app_at = ? where id = ? and app_at is null'),
    setTitles: db.prepare('update player set titles = ? where id = ?'),
    setSource: db.prepare('update player set source = ? where id = ? and source is null'),
    byLogin: db.prepare('select * from player where name_key = ?'),
    setLogin: db.prepare('update player set name_key = ?, pass_hash = ? where id = ?'),
    byEmail: db.prepare('select * from player where email = ?'),
    setEmail: db.prepare('update player set email = ?, pass_hash = ? where id = ?'),
    sessionsDrop: db.prepare('delete from session where player_id = ? and token_hash <> ?'),
    insertEmail: db.prepare(`insert into player (id, name, name_key, pass_hash, tg_id, rating, created_at, seen_at, app_at, email)
                             values (?, ?, null, ?, null, ?, ?, ?, ?, ?)`),
    // Аккаунт только для сайта, без Telegram: id u<hex>, вход логином и паролем
    insertWeb: db.prepare(`insert into player (id, name, name_key, pass_hash, tg_id, rating, created_at, seen_at, app_at)
                           values (?, ?, ?, ?, null, ?, ?, ?, ?)`),
    insert: db.prepare(`insert into player (id, name, name_key, pass_hash, tg_id, rating, photo, created_at, seen_at)
                        values (?, ?, null, null, ?, ?, ?, ?, ?)`),
    // Пришёл сам (команда боту, вход в мини-приложение) — бот снова может ему писать
    update: db.prepare('update player set name = ?, photo = coalesce(?, photo), seen_at = ?, blocked_at = null where id = ?'),
    setLang: db.prepare('update player set lang = ? where id = ? and coalesce(lang, \'\') != ?'),
    pubOf: db.prepare('select pub_id from player where id = ?'),
    byPub: db.prepare('select * from player where pub_id = ?'),
    // Запасной путь: строку вставили мимо триггера миграции 22 (не бывает, но id не должен стать null)
    fillPub: db.prepare("update player set pub_id = 'p' || lower(hex(randomblob(8))) where id = ? and pub_id is null"),
    setBlocked: db.prepare('update player set blocked_at = ? where tg_id = ?'),
    isBlocked: db.prepare('select 1 as yes from player where tg_id = ? and blocked_at is not null'),
    rank: db.prepare(`select count(*) + 1 as rank from player where wins + losses > 0 and banned_at is null and rating > ?
                       and (sim is null or not ${SIMBOTS_HIDDEN_SQL})`),
    // skin — надетый скин из прогресса на сервере (save_kv): топ показывает
    // игроков в их модельках. Битая копия — null, а не ошибка всего топа
    top: db.prepare(`select id, name, photo, rating, wins, losses, tourney_wins, ${SKIN_SQL} as skin from player
                     where wins + losses > 0 and banned_at is null
                       -- боты (server/simbots.mjs) прячутся из таблицы по /simbots hide
                       and (sim is null or not ${SIMBOTS_HIDDEN_SQL})
                     order by rating desc, wins desc, created_at asc, id asc limit ?`),
    // Место игрока в таблице top — тем же порядком (рейтинг, победы, кто раньше),
    // чтобы соседи (around) стояли ровно так, как в общем топе
    place: db.prepare(`select count(*) + 1 as place from player
                       where wins + losses > 0 and banned_at is null and (sim is null or not ${SIMBOTS_HIDDEN_SQL})
                         and (rating > $r or (rating = $r and (wins > $w or (wins = $w and created_at < $c)))
                              or (rating = $r and wins = $w and created_at = $c and id < $id))`),
    window: db.prepare(`select id, name, photo, rating, wins, losses, tourney_wins, ${SKIN_SQL} as skin from player
                        where wins + losses > 0 and banned_at is null and (sim is null or not ${SIMBOTS_HIDDEN_SQL})
                        order by rating desc, wins desc, created_at asc, id asc limit ? offset ?`),
    topTourney: db.prepare(`select id, name, photo, rating, wins, losses, tourney_wins, ${SKIN_SQL} as skin from player
                            where tourney_wins > 0 and banned_at is null order by tourney_wins desc, rating desc limit ?`),
    // Админка: поиск по нику, Telegram ID, id или публичному id; без запроса — последние зашедшие
    search: db.prepare(`select id, name, tg_id, rating, wins, losses, tourney_wins, created_at, seen_at, banned_at
                        from player where (? = '' or name like ? or cast(tg_id as text) = ? or id = ? or pub_id = ?)
                        order by seen_at desc limit ?`),
    ban: db.prepare('update player set banned_at = ? where id = ?'),
    byCode: db.prepare('select * from player where code = ?'),
    setCode: db.prepare('update player set code = ? where id = ? and code is null'),
    won: db.prepare(`update player set rating = ?, wins = wins + 1, streak = streak + 1, season_games = season_games + 1,
                     best_streak = max(best_streak, streak + 1) where id = ?`),
    // Первый из людей в таблице: за ним тянутся боты (server/simbots.mjs)
    leader: db.prepare('select max(rating) as r from player where sim is null and wins + losses > 0 and banned_at is null'),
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
    // Язык Telegram — для сообщений бота (server/lib/lang.js); нет в запросе — прежний
    const lang = typeof user.language_code === 'string' ? user.language_code.trim().slice(0, 12) : '';
    if (lang) q.setLang.run(lang, id, lang);
    return q.byId.get(id);
  }

  /** Вход с сайта: логин (в нижнем регистре) и хеш пароля. */
  function byLogin(login) { return q.byLogin.get(String(login ?? '').trim().toLowerCase()) ?? null; }
  /** Логин и пароль сайта (админка, /web). Новый пароль гасит прежние входы. */
  function setLogin(id, login, passHash) {
    if (q.byId.get(id)?.pass_hash) q.sessionsDrop.run(id, '');
    q.setLogin.run(String(login).toLowerCase(), passHash, id);
  }

  /** Почта для входа с сайта — в нижнем регистре. */
  const emailKey = (e) => String(e ?? '').trim().toLowerCase();
  function byEmail(email) { return q.byEmail.get(emailKey(email)) ?? null; }
  /**
   * Почта и пароль сайта. Пароль сменили (он уже был) — прежние входы гаснут,
   * кроме того, с которого меняли (keep — хеш его токена).
   */
  function setEmail(id, email, passHash, keep = null) {
    if (q.byId.get(id)?.pass_hash) q.sessionsDrop.run(id, keep ?? '');
    q.setEmail.run(emailKey(email), passHash, id);
  }

  /**
   * Публичный id игрока (p<16 hex>, колонка pub_id, миграция 22) — его видят
   * другие: топ, друзья, турниры, дуэли, ссылка «верни место». Настоящий id
   * у Telegram — tg<Telegram ID>, наружу чужим его не отдаём.
   */
  function publicId(id) {
    if (!id) return null;
    let r = q.pubOf.get(id);
    if (r && !r.pub_id) { q.fillPub.run(id); r = q.pubOf.get(id); }
    return r?.pub_id ?? null;
  }

  /** id игрока id для ответа игроку viewerId: свой — как есть (клиент сверяет «это я»), чужой — публичный. */
  const idFor = (id, viewerId = null) => (id && id === viewerId ? id : publicId(id));

  /**
   * Игрок по id, который прислал клиент про другого игрока: публичный
   * (p…) или прежний (tg…/u…) — его шлют выкаченные клиенты и соперник по
   * сети (hello.pid). null — нет такого.
   */
  function resolve(raw) {
    const s = String(raw ?? '').trim();
    if (!s) return null;
    return (PUB_ID.test(s) ? q.byPub.get(s) : null) ?? q.byId.get(s) ?? null;
  }

  /**
   * Telegram ответил 403 на сообщение в чат tgId (бот заблокирован, аккаунт
   * удалён) — on; игрок сам написал боту — off. Пока отметка стоит, бот ему
   * сам не пишет (server/tgapi.mjs, skip).
   */
  function setBlocked(tgId, on) {
    const n = Number(tgId);
    if (!Number.isSafeInteger(n) || n <= 0) return;
    q.setBlocked.run(on ? now() : null, n);
  }
  const isBlocked = (tgId) => Boolean(q.isBlocked.get(Number(tgId))?.yes);

  /** Игрок впервые открыл игру. */
  function markApp(id) { q.markApp.run(now(), id); }

  /** Откуда пришёл (analytics.sourceOf) — только первый раз, дальше не меняется. */
  function setSource(id, source) { if (source) q.setSource.run(String(source).slice(0, 48), id); }

  const isAdmin = (p) => Boolean(p?.tg_id && adminIds.has(Number(p.tg_id)));

  function titles(p) {
    try { return JSON.parse(p.titles || '[]'); } catch { return []; }
  }

  /**
   * Дать титул, если его ещё нет (по тексту): «Меценат» за донат — один на
   * игрока, сколько бы раз ни поддержал. Новый — в начало, как у турниров.
   * @returns {boolean} выдан сейчас (false — уже был или нет игрока)
   */
  function addTitle(id, title) {
    const p = q.byId.get(id);
    if (!p) return false;
    const list = titles(p);
    if (list.some((t) => t?.title === title)) return false;
    list.unshift({ title, at: now() });
    q.setTitles.run(JSON.stringify(list.slice(0, 20)), id);
    return true;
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

  /** Рейтинг первого из людей (боты не в счёт); никто не играл — 0. */
  const leaderRating = () => q.leader.get().r ?? 0;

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
      // Как его видят другие (топ, друзья): клиенту — чтобы сверять «это я»
      // и звать друзей, не раскрывая Telegram ID
      out.publicId = publicId(p.id);
      // Как ещё можно войти: почта для сайта и привязан ли Telegram
      out.email = p.email ?? null;
      out.login = p.name_key ?? null;
      out.hasTelegram = Boolean(p.tg_id);
      // Медали прошлых сезонов: [{season, medal}] — кабинет рисует «S1» поверх
      out.medals = q.medals.all(p.id).map((r) => ({ season: r.season, medal: r.medal }));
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
        delta: m.delta == null ? null : (won ? m.delta : -(m.loss ?? m.delta))   /* у пола 1000 теряют меньше */,
        opponent: foe ? { id: publicId(foe.id), name: foe.name, photo: foe.photo } : null,
      };
    });
  }

  return {
    byId: (id) => q.byId.get(id),
    byTg: (tgId) => q.byTg.get(Number(tgId)),
    upsertTg, markApp, byLogin, setLogin, byEmail, setEmail, view, isAdmin, duelHistory, codeOf, byCode, rate, leaderRating,
    publicId, idFor, resolve, setBlocked, isBlocked, addTitle, setSource,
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
      return q.search.all(t, `%${t}%`, t, t, t, Math.max(1, Math.min(200, limit))).map((r) => ({ ...r }));
    },
    setBan: (id, on) => q.ban.run(on ? now() : null, id),
    top: (n) => q.top.all(n).map((r) => ({ ...r })),
    /**
     * Где игрок в общем топе и по n соседей сверху и снизу (с местом rank).
     * Не играл на рейтинг, забанен или спрятан — null. id в строках — настоящие:
     * наружу — через idFor.
     */
    around: (playerId, n = 2) => {
      const p = q.byId.get(playerId);
      if (!p || p.banned_at || p.wins + p.losses === 0) return null;
      const place = q.place.get({ r: p.rating, w: p.wins, c: p.created_at, id: p.id }).place;
      const from = Math.max(1, place - n);
      const rows = q.window.all(place + n - from + 1, from - 1).map((r, i) => ({ ...r, rank: from + i }));
      if (!rows.some((r) => r.id === p.id)) return null;      // спрятанный бот и т. п.
      return { rank: place, rows };
    },
    topTourney: (n) => q.topTourney.all(n).map((r) => ({ ...r })),
  };
}
