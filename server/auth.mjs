/**
 * Вход и сессии: кто прислал запрос и как игрок получает токен.
 *
 * Токен — случайные 32 байта (lib/accounts.js newToken); в таблице session
 * лежит только его SHA-256, так что утёкшая база не даёт войти ни под кем.
 * Клиент шлёт токен в заголовке «Authorization: Bearer <токен>».
 *
 * Способы входа (все кончаются signIn → {token, player}):
 *   • мини-приложение — подпись initData (lib/telegram.js verifyInitData);
 *   • сайт и иконка, «Войти через Telegram» — подтверждение в боте (loginask.mjs);
 *     тот же аккаунт tg<id>, что в мини-приложении;
 *   • сайт, логин (выдан ботом /web или админкой) или почта и пароль (scrypt);
 *   • регистрация с сайта по почте — аккаунт u<hex> без Telegram;
 *   • админка — одноразовый ключ из бота (маршрут /api/admin/enter).
 *
 * Жизнь сессии: вход, которым не пользовались SESSION_IDLE, удаляет prune()
 * (раз в сутки из ticker.mjs). Смена пароля гасит все прежние входы игрока,
 * кроме того, с которого его меняли (players.setEmail, setLogin); в Telegram
 * игрок войдёт заново сам, по подписи. seen_at сессии и игрока обновляется
 * не чаще раза в две минуты (побочный эффект me()).
 *
 * Тексты HttpError — ключи перевода в src/i18n/en.js: не менять ни на символ.
 * Лимиты частоты на вход — в маршрутах (server/routes/account.mjs).
 */
import { randomInt } from 'node:crypto';
import { newToken, tokenHash, verifyPassword, hashPassword, checkEmail, checkPassword, cleanName } from './lib/accounts.js';
import { createLoginAsks } from './loginask.mjs';
import { verifyInitData } from './lib/telegram.js';
import { HttpError } from './http.mjs';
import { sourceOf } from './analytics.mjs';

/** Подбор короткой дуэли ищет тех, кого видели за 10 минут (duels.mjs): отметка нужна свежая. */
const SEEN_EVERY = 2 * 60_000;
/** Вход, которым не пользовались столько, больше не действует. */
const SESSION_IDLE = 180 * 86400_000;
/** Ссылка «Игра без Telegram»: сколько живёт и сколько раз по ней войти (иконка, браузер и запас на обрыв сети). */
const APP_LINK_TTL = 86400_000;
const APP_LINK_USES = 10;   // с запасом: ответ на слабой сети теряется, и вход повторяют
const GAME_ONLY = 'game.';
/** Буквы кода — без похожих друг на друга. */
const LINK_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PRUNE_EVERY = 86400_000;

/**
 * @param {object} o
 * @param {string} o.botToken токен бота: ключ подписей Telegram; пусто — вход через Telegram выключен
 * @param {(playerId: string, text: string) => Promise<any>} o.notify сообщение от бота (пригласившему — о подарке)
 * @param {(startParam: string) => number|null} o.roomHost Telegram ID того, кто звал в комнату башни или «Лобби» (bot/rooms.mjs hostOf)
 */
export function createAuth({ db, players, shop, duels, raids, botToken = '', notify = async () => null, now = () => Date.now(),
  roomHost = () => null }) {
  const q = {
    sessionAdd: db.prepare('insert into session (token_hash, player_id, created_at, seen_at) values (?, ?, ?, ?)'),
    session: db.prepare('select player_id, seen_at from session where token_hash = ?'),
    sessionSeen: db.prepare('update session set seen_at = ? where token_hash = ?'),
    seen: db.prepare('update player set seen_at = ? where id = ?'),
    linkSet: db.prepare(`insert into app_link (player_id, code_hash, expires_at) values (?, ?, ?)
                         on conflict(player_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, uses = 0`),
    linkUse: db.prepare(`update app_link set uses = uses + 1 where code_hash = ? and expires_at > ? and uses < ${APP_LINK_USES} returning player_id`),
    linkPrune: db.prepare('delete from app_link where expires_at < ?'),
    sessionsClose: db.prepare('delete from session where player_id = ?'),
    linkClose: db.prepare('delete from app_link where player_id = ?'),
    prune: db.prepare('delete from session where seen_at < ?'),
  };

  /** Новая сессия игрока: токен отдаётся один раз, в базе — только хеш. */
  function issueToken(playerId, prefix = '') {
    const token = prefix + newToken();
    const t = now();
    q.sessionAdd.run(tokenHash(token), playerId, t, t);
    return token;
  }

  /**
   * Вход с иконки (код, подтверждение в боте) открывает игру, но не админку
   * и не даёт завести новый вход (код иконки, первая почта с паролем): его
   * можно выманить ссылкой, и «Это был не я» должно закрывать всё. Метка —
   * в самом токене: подделать нельзя, в базе хеш вместе с ней.
   */
  const gameOnly = (req) => /^Bearer\s+game\./i.test(req?.headers.authorization ?? '');

  let prunedAt = 0;
  /** Убрать давно забытые входы. Зовёт ticker.mjs; работает не чаще раза в сутки. */
  function prune() {
    const t = now();
    if (t - prunedAt < PRUNE_EVERY) return;
    prunedAt = t;
    q.prune.run(t - SESSION_IDLE);
    q.linkPrune.run(t);
  }

  /** Ответ на вход: токен и игрок «для себя» (с кодом, почтой, логином). */
  function signIn(p, { gameOnly: only = false } = {}) {
    return { token: issueToken(p.id, only ? GAME_ONLY : ''), player: players.view(p, { self: true }) };
  }

  /** Код для ссылки «Игра без Telegram»: в базе — только хеш. */
  function appLink(p, req = null) {
    if (gameOnly(req)) throw new HttpError(403, 'код для иконки берут в игре внутри Telegram');
    // Короткий: его вводят и руками. Перебор держат лимит входа по адресу, сутки жизни и десять входов
    const raw = Array.from({ length: 8 }, () => LINK_ABC[randomInt(LINK_ABC.length)]).join('');
    const code = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    q.linkSet.run(p.id, tokenHash(raw), now() + APP_LINK_TTL);
    return { code };
  }

  /** Вход по такому коду — в тот же аккаунт. */
  function appLogin({ code }) {
    const row = q.linkUse.get(tokenHash(String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')), now());
    const p = row && players.byId(row.player_id);
    if (!p) throw new HttpError(401, 'код не подошёл или устарел — в Telegram: профиль → «Добавить на экран „Домой“»');
    if (p.banned_at) throw new HttpError(403, 'аккаунт заблокирован');
    return signIn(p, { gameOnly: true });
  }

  /** Хеш токена из заголовка Authorization; null — токена нет. */
  function sessionHash(req) {
    const m = /^Bearer\s+(\S+)$/i.exec(req?.headers.authorization ?? '');
    return m ? tokenHash(m[1]) : null;
  }

  /**
   * Игрок по заголовку Authorization или HttpError 401/403. Раз в час
   * отмечает, что игрок заходил (session.seen_at и player.seen_at).
   */
  function me(req) {
    const h = sessionHash(req);
    if (!h) throw new HttpError(401, 'нужно войти');
    const s = q.session.get(h);
    if (!s) throw new HttpError(401, 'вход устарел — открой игру заново');
    const p = players.byId(s.player_id);
    if (!p) throw new HttpError(401, 'аккаунт не найден');
    if (p.banned_at) throw new HttpError(403, 'аккаунт заблокирован');
    const t = now();
    if (t - s.seen_at > SEEN_EVERY) { q.sessionSeen.run(t, h); q.seen.run(t, p.id); }
    return p;
  }

  /** Вход в мини-приложении: body.initData с подписью Telegram. */
  async function telegramLogin(body) {
    if (!botToken) throw new HttpError(503, 'вход через Telegram не настроен');
    const v = await verifyInitData(String(body.initData ?? ''), botToken, { now: now() });
    if (!v.ok) throw new HttpError(401, v.reason);
    return loginTgUser(v);
  }

  /**
   * Пользователь Telegram с проверенной подписью: завести или освежить
   * игрока. Новичок (игру ещё не открывал; /start в чате не в счёт) по
   * ссылке друга ref_<tg id>, по ссылке на дуэль duel_<КОД> или в пати на босса raid_<КОД>, в комнату
   * башни (ZW…) или в «Лобби» (party_ZP…) — обоим по коробке
   * (shop.referral), пригласившему — сообщение от бота.
   */
  const loginTgUser = (v) => signIn(enterTgUser(v));

  function enterTgUser(v) {
    const photo = typeof v.user.photo_url === 'string' && /^https:\/\//.test(v.user.photo_url)
      ? v.user.photo_url.slice(0, 300) : null;
    const was = players.byId(`tg${Number(v.user.id)}`);
    const fresh = !was || !was.app_at;
    const p = players.upsertTg(v.user, photo);
    if (players.byId(p.id)?.banned_at) throw new HttpError(403, 'аккаунт заблокирован');
    if (fresh) {
      players.markApp(p.id);
      // Ссылка на шахматную партию (duel_КОД) — приглашение от её создателя
      const dc = /^duel_([A-Z0-9]{4,10})$/i.exec(String(v.startParam ?? ''))?.[1];
      const dh = dc ? duels.byCode(dc) : null;
      // Место в «Пати на босса» (raid_КОД) — приглашение от собравшего
      const xc = /^raid_([A-Z0-9]{4,10})$/i.exec(String(v.startParam ?? ''))?.[1];
      const xh = xc ? raids.byCode(xc)?.host ?? null : null;
      // Комната башни или «Лобби» — тому, кто в неё звал (bot/rooms.mjs)
      const rh = dc || xc ? null : roomHost(v.startParam);
      const linkHost = dh && !dh.p2 ? dh.p1 : xh ? xh : rh ? `tg${Number(rh)}` : null;
      const host = shop.referral(p, v.startParam, players, linkHost);
      // Откуда пришёл — для админки (новички по источникам): первый вход в игру
      players.setSource(p.id, sourceOf(v.startParam, { groupDuel: Boolean(dh?.chat_id), chatType: v.chatType }));
      if (host) {
        notify(host, (en) => (en
          ? `🎁 ${p.name} joined the game with your invite — you both get a skin box! Open the game, the box is there.`
          : `🎁 ${p.name} пришёл в игру по твоему приглашению — вам обоим по коробке со скином! `
            + 'Открой игру, коробка уже там.')).catch(() => {});
      }
    }
    return p;
  }

  // «Войти через Telegram» с иконки или сайта: подтверждает бот (server/loginask.mjs)
  const asks = createLoginAsks({ now });
  /** Игрок выбрал в боте число: 'ok' — впустили, 'wrong' — не то число, 'late' — заявка уже не ждёт. */
  function askConfirm(key, n, user) {
    if (asks.isDone(key, n, `tg${Number(user.id)}`)) return 'ok';
    if (!asks.picks(key)) return 'late';
    if (!asks.guess(key, n)) return 'wrong';
    asks.confirm(key, enterTgUser({ user, startParam: null }).id);
    return 'ok';
  }
  /** «Это не я»: 'denied' — никого не впустили, 'undone' — уже впустил сам, входы закрыты; 'late' — заявки нет. */
  function askDeny(key, user) {
    const id = `tg${Number(user.id)}`;
    if (asks.isBy(key, id)) { askUndo(key, user); return 'undone'; }
    return asks.deny(key, id) ? 'denied' : 'late';
  }
  /**
   * «Это был не я» после подтверждения. Закрывает все входы игрока и код
   * иконки: чужой вход от своих по базе не отличить. Игра в Telegram войдёт сама.
   */
  function askUndo(key, user) {
    const id = `tg${Number(user.id)}`;
    asks.deny(key, id);
    q.sessionsClose.run(id);
    q.linkClose.run(id);
  }
  /** Страница спрашивает, подтвердили ли: {wait: true} или вход. */
  function askPoll({ id }) {
    const playerId = asks.take(id);
    if (!playerId) return { wait: true };
    const p = players.byId(playerId);
    if (!p) throw new HttpError(401, 'аккаунт не найден');
    if (p.banned_at) throw new HttpError(403, 'аккаунт заблокирован');
    return signIn(p, { gameOnly: true });
  }

  /** Регистрация с сайта: почта и пароль, без писем (подтверждения пока нет). */
  function register(body) {
    const err = checkEmail(body.email) ?? checkPassword(body.password);
    if (err) throw new HttpError(400, err);
    const name = cleanName(body.name);
    if (name.length < 2) throw new HttpError(400, 'имя — хотя бы 2 буквы');
    if (players.byEmail(body.email)) throw new HttpError(409, 'эта почта уже зарегистрирована — войди');
    const p = players.createEmail(body.email, name, hashPassword(String(body.password)));
    players.setSource(p.id, 'site');
    return signIn(p);
  }

  /** Вход с сайта: логин (выдан ботом через /web) или почта (регистрация с сайта). */
  function passwordLogin({ login, password }) {
    const p = players.byLogin(login) ?? (String(login ?? '').includes('@') ? players.byEmail(login) : null);
    if (!p || !verifyPassword(password, p.pass_hash)) throw new HttpError(401, 'неверный логин или пароль');
    if (p.banned_at) throw new HttpError(403, 'аккаунт заблокирован');
    return signIn(p);
  }

  /**
   * Почта и пароль для входа с сайта — у своего аккаунта (например, из
   * Telegram). Есть пароль — сменить можно, зная его, или с подписью
   * Telegram (initData): так забытый пароль сбрасывается из мини-приложения.
   */
  async function setEmailLogin(me, body, req = null) {
    const err = checkEmail(body.email) ?? checkPassword(body.password);
    if (err) throw new HttpError(400, err);
    if (me.pass_hash) {
      let ok = body.current != null && verifyPassword(String(body.current), me.pass_hash);
      if (!ok && body.initData && botToken) {
        const v = await verifyInitData(String(body.initData), botToken, { now: now() });
        ok = v.ok && me.tg_id != null && Number(v.user.id) === Number(me.tg_id);
      }
      if (!ok) throw new HttpError(403, 'неверный текущий пароль');
    } else if (gameOnly(req)) {
      throw new HttpError(403, 'почту и пароль впервые задают в игре внутри Telegram');
    }
    const other = players.byEmail(body.email);
    if (other && other.id !== me.id) throw new HttpError(409, 'эта почта уже занята другим аккаунтом');
    players.setEmail(me.id, body.email, hashPassword(String(body.password)), sessionHash(req));
    return { player: players.view(players.byId(me.id), { self: true }) };
  }

  return { asks, askConfirm, askDeny, askUndo, askPoll, gameOnly, me, prune, issueToken, signIn, appLink, appLogin, telegramLogin, register, passwordLogin, setEmailLogin };
}
