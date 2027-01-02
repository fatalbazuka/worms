#!/usr/bin/env node
/**
 * Сервер игры: аккаунты Telegram и сайта, рейтинг, дуэли, турниры, бот и
 * подарки. Node 22+, без единой зависимости: HTTP — node:http, база —
 * node:sqlite (server/db.mjs).
 *
 *   PORT=3000 DB_PATH=./data/worms.db TELEGRAM_BOT_TOKEN=… node server/index.mjs
 *
 * Отдаёт /api/*. Если задан STATIC_DIR, заодно раздаёт игру — так можно
 * обойтись одним процессом без nginx (так гоняются тесты и npm run dev).
 *
 * Здесь только сборка: createApp() связывает модули-фабрики createX({db, now,
 * log, …}) и отдаёт handle(req, res). Где что лежит:
 *   auth.mjs — вход и сессии; matches.mjs — итог боя по сети и история;
 *   router.mjs — таблица маршрутов и лимиты; routes/*.mjs — сами маршруты
 *   (полный список с телами и лимитами — в шапке каждого файла):
 *     account (вход, профиль, сохранения, события), rating (топ, сезон,
 *     лента, итог боя, «Башня дня», «Задачи дня»), social (друзья, вызовы), duels,
 *     tournaments, shop (подарки, промокоды, медиа), admin;
 *   ticker.mjs — что сервер делает сам раз в 30 секунд.
 * Не JSON и мимо таблицы: POST /api/bot/webhook (секрет в заголовке, до
 * общего лимита записи), GET /api/media/<id>.<ext>, GET /api/admin/backup.
 *
 * Переменные окружения (их же ждут docker-compose.yml и DEPLOY.md):
 *   PORT, HOST          — где слушать (3000, 0.0.0.0)
 *   DB_PATH             — файл базы (./data/worms.db)
 *   BACKUP_DIR          — копии базы (backups рядом с ней): нет свежей — строка в сводке
 *   TELEGRAM_BOT_TOKEN  — токен бота: вход в игру, команды
 *   ADMIN_TG_IDS        — Telegram ID админов через запятую: турниры, возвраты, админка
 *   PUBLIC_URL          — адрес игры снаружи (https://домен/worms): вебхук и
 *                         кнопки «Играть»; без него бот не настраивается
 *   BOT_TZ              — часовой пояс бота: день, напоминания, сезоны, «/newtour 20:00» (Europe/Moscow)
 *   TELEGRAM_API_BASE   — адрес Bot API (для тестов — поддельный Telegram)
 *   BOT_WEBHOOK_SECRET  — свой секрет вебхука (по умолчанию выводится из токена)
 *   TRUST_PROXY         — 1, если впереди nginx/Caddy: IP клиента из X-Real-IP
 *   STATIC_DIR          — папка с игрой, если раздавать её этим же процессом
 *   TELEGRAM_APP        — короткое имя мини-приложения (t.me/бот/ИМЯ) для ссылок инлайн-вызова
 *   MEDIA_DIR           — куда класть картинки сторис и клипы (рядом с базой, папка media)
 *   WORMS_MEDIA_MAX_MB  — потолок папки media в МБ (1024): она на томе базы, переполнение — 507
 *   SIM_BOTS            — 0: не заводить игроков-ботов при запуске (тесты); иначе заводятся,
 *                         если /simbots не выключены
 *
 * Опции createApp только для тестов: now (часы), log, simRandom (случайность
 * ботов), loginLimit (лимит входа: он по настоящим часам, а тесты крутят now),
 * groupLimits ({gapMs, perMin} — лимит сообщений бота в группу, bot/groups.mjs).
 * Свойства handle.* (tournaments, weekly, bot, players, duels, simbots, seasons,
 * social, groups, webhookSecret, setupBot, …) читают тесты — имена не менять.
 *
 * Инварианты: русские тексты HttpError — ключи перевода src/i18n/en.js;
 * пути, тела и формы ответов общие с выкаченными клиентами (src/net/server.js)
 * и админкой (admin/index.html).
 *
 * Соглашения модулей: фабрика createX({db, now, log, …}) с объектом q
 * заранее подготовленных запросов и API на замыканиях; время — только через
 * now() (тесты крутят часы), кроме limiter. Ошибки: маршруты бросают
 * HttpError; модули возвращают {ok:false, error} (admin, promo, tournaments),
 * {status, error[, duel]} (duels), строку (saves.put), null (счета бота) или
 * бросают Error (tournaments.create) — переводит в HttpError маршрут.
 *
 * Зеркала клиента (образ сервера собирается без src/): lib/elo.js ↔
 * src/platform/player.js, lib/rooms.js ↔ src/net/rooms.js, SKIN_IDS ↔
 * src/core/skins.js, dailySeed ↔ src/core/match.js, lib/puzzles.js ↔
 * src/core/puzzles.js (задачи дня) — сверяются тестами;
 * без сверки: seasons.LEAGUES ↔ src/platform/league.js, DUEL_WEAPONS
 * (bot/duellog.mjs) ↔ src/weapons, bootlog.STAGES, saves.SAVE_KEYS ↔ ключи
 * localStorage, duels.RULES ↔ src/net/duel.js.
 */
import { createServer } from 'node:http';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.mjs';
import { HttpError, send, readJson, clientIp, serveStatic } from './http.mjs';
import { createTelegramApi } from './tgapi.mjs';
import { createPlayers } from './players.mjs';
import { createTournaments } from './tournaments.mjs';
import { createBot, webhookSecret } from './bot.mjs';
import { createAnalytics } from './analytics.mjs';
import { createBootLog } from './bootlog.mjs';
import { createBattles } from './battles.mjs';
import { createReports, SERVER_VERSION } from './reports.mjs';
import { createShop, SKIN_NAMES } from './shop.mjs';
import { createDailyTower } from './dailytower.mjs';
import { createPuzzles } from './puzzles.mjs';
import { createSaves } from './saves.mjs';
import { createAdmin } from './admin.mjs';
import { createMedia } from './media.mjs';
import { createWeekly } from './weekly.mjs';
import { createNews } from './news.mjs';
import { createPromos } from './promo.mjs';
import { createFriends } from './friends.mjs';
import { createDuels } from './duels.mjs';
import { createRaids } from './raids.mjs';
import { createGroups } from './groups.mjs';
import { createSimBots } from './simbots.mjs';
import { createSeasons } from './seasons.mjs';
import { createSocial } from './social.mjs';
import { createAuth } from './auth.mjs';
import { createMatches } from './matches.mjs';
import { createRouter, createLimits, TOO_OFTEN } from './router.mjs';
import { accountRoutes } from './routes/account.mjs';
import { ratingRoutes } from './routes/rating.mjs';
import { socialRoutes } from './routes/social.mjs';
import { duelRoutes } from './routes/duels.mjs';
import { raidRoutes } from './routes/raids.mjs';
import { tournamentRoutes } from './routes/tournaments.mjs';
import { shopRoutes } from './routes/shop.mjs';
import { adminRoutes, createAdminBackup } from './routes/admin.mjs';
import { startTicker, keepSetupBot, shiftDeadlines } from './ticker.mjs';

/**
 * Собрать приложение.
 *
 * Порядок сборки хрупкий — модули ссылаются друг на друга по кругу, и круг
 * разорван поздним связыванием: tournaments создаётся раньше бота и weekly
 * и зовёт их через лямбды (bot?.notify, weekly?.onFinish); бот получает
 * duels, simbots и seasons геттерами; seasons зовёт social?.post. Во время
 * конструирования эти зависимости вызывать нельзя — их ещё нет (null или
 * TDZ). Всё, что пишет игроку, идёт через bot.notify (лимиты, /mute и
 * тишина ночью — у вызывающих модулей).
 *
 * @returns {Function} handle(req, res) для node:http с модулями в свойствах
 */
export function createApp({
  db, botToken = '', trustProxy = false, staticDir = null, now = () => Date.now(),
  adminIds = [], publicUrl = '', telegramApiBase = 'https://api.telegram.org', secret = '', tz = 'Europe/Moscow',
  log = console, mediaDir = null, backupDir = null, mediaMaxMb = undefined, appName = '', simRandom = Math.random, loginLimit = 10, groupLimits = {},
}) {
  const admins = new Set(adminIds.map(Number).filter(Boolean));
  const limits = createLimits({ loginLimit });
  // Картинки для сторис и клипы: лежат несколько дней (server/media.mjs)
  const media = createMedia({ dir: mediaDir, now, maxMb: mediaMaxMb });
  // Заблокировал бота (Telegram ответил 403) — пометка, и сам бот ему больше
  // не пишет, пока игрок не придёт снова (server/tgapi.mjs, players.setBlocked)
  const api = createTelegramApi({
    token: botToken, base: telegramApiBase, log,
    onForbidden: (chatId) => players.setBlocked(chatId, true),
    skip: (chatId) => players.isBlocked(chatId),
  });
  const players = createPlayers({ db, now, adminIds: admins });
  let bot = null;
  let weekly = null;
  const tournaments = createTournaments({
    db, now, log,
    notify: (...a) => bot?.notify(...a),
    notifyAdmins: (...a) => bot?.notifyAdmins(...a),
    refund: (chargeId) => bot?.refund(chargeId) ?? false,
    onFinish: (...a) => weekly?.onFinish(...a),
    idFor: players.idFor,
  });
  const analytics = createAnalytics({ db, now, tz });
  const bootlog = createBootLog({ db, now, log });
  // Мониторинг багов (server/reports.mjs): админу — через бота, он заводится ниже
  const reports = createReports({ db, notifyAdmins: (...a) => bot?.notifyAdmins(...a), analytics, now, log, backupDir });
  const battles = createBattles({ db, now });
  const shop = createShop({ db, now });
  const promos = createPromos({ db, now });
  const saves = createSaves({ db, now });
  const daily = createDailyTower({ db, players, dayOf: () => analytics.dayOf(), now });
  const puzzles = createPuzzles({ db, dayOf: () => analytics.dayOf(), now });
  const admin = createAdmin({ db, players, analytics, tournaments, shop, saves, api, now, log });
  // Дуэли заводятся ниже (им нужны друзья, а друзьям — бот): боту — ссылка
  let groups = null;
  bot = createBot({ db, api, players, tournaments, analytics, admin, adminIds: admins, publicUrl, tz, now, log, appName, promos,
    duels: () => duels, bootlog, reports, battles, auth: () => auth, simbots: () => simbots, seasons: () => seasons, groups: () => groups, groupLimits });
  const notify = (...a) => bot.notify(...a);
  weekly = createWeekly({ db, tournaments, shop, notify, tz, now, log });
  const news = createNews({ db, notify, notifyAdmins: (...a) => bot.notifyAdmins(...a), tz, now, log });
  const friends = createFriends({ db, players, analytics, now, log, notify, invite: (...a) => bot.inviteDuel(...a) });
  // Сезоны рейтинга: две недели, награды, мягкий сброс (server/seasons.mjs)
  let social = null;
  const seasons = createSeasons({ db, now, log, tz, notify, post: (...a) => social?.post(...a) });
  // Лиги, лента событий и «тебя обогнали» (server/social.mjs)
  social = createSocial({ db, players, analytics, seasons, friends, now, log, notify });
  /**
   * Бой на рейтинг засчитан (по сети или дуэль): друзьям — «обогнал»
   * (сообщения не ждём), лента, лиги и «тебя обогнали» — social. Партии
   * ботов между собой зовут только social (server/simbots.mjs).
   */
  const onRated = (rated) => {
    friends.onRated(rated).catch((e) => log.error?.('[friends] обогнал', e));
    social.onRated(rated);
    // Приглашённый сыграл первый бой — обоим по скину (shop.friendPlayed)
    for (const id of [rated.winnerId, rated.loserId]) {
      const got = shop.friendPlayed(id);
      if (got) friendGift(got);
    }
  };
  /** Сообщения о награде за друга: пригласившему и приглашённому. */
  function friendGift({ hostId, guestId, hostSkin, guestSkin }) {
    const name = (id) => players.byId(id)?.name ?? 'друг';
    const what = (skin) => (skin ? `скин «${SKIN_NAMES[skin]}»` : 'коробка со скином');
    // Имя скина в английском — не переводим (словарь у игры): просто «новый скин»
    const whatEn = (skin) => (skin ? 'a new skin' : 'a skin box');
    notify(hostId, (en) => (en ? `🎁 ${name(guestId)} played their first battle — you get ${whatEn(hostSkin)}! Open the game, the gift is there.`
      : `🎁 ${name(guestId)} сыграл первый бой — тебе ${what(hostSkin)}! Открой игру, подарок уже там.`))
      .catch(() => {});
    notify(guestId, (en) => (en ? `🎁 First battle played! You get ${whatEn(guestSkin)}, and ${name(hostId)}, who invited you, got a gift too.`
      : `🎁 Первый бой сыгран! Тебе ${what(guestSkin)}, и ${name(hostId)}, который тебя позвал, тоже получил подарок.`))
      .catch(() => {});
  }
  // Вызовы из групп (server/groups.mjs) узнают о дуэлях хуками — группы заводятся следом
  const duels = createDuels({ db, players, analytics, onRated, now, log, notify,
    onJoined: (d) => groups?.onJoined(d), onEnd: (d) => groups?.onEnd(d), groupView: (d, meId) => groups?.viewFor(d, meId) ?? null,
    // Снимок хода не похож на честный бой — в отчёты: админ увидит в сводке и /errors
    onSuspect: (playerId, line) => reports.suspect(playerId, line),
    // Итог дуэли оспорен соперником (duels.confirm) — админу сразу, как жалоба
    onDisputed: (d, line) => Promise.resolve(bot?.notifyAdmins(`⚖️ Спорная дуэль\n${line}`)).catch(() => {}) });
  groups = createGroups({ db, players, duels: () => duels, api, out: () => bot.groupChat, limits, tz, now, log });
  // Игроки-боты: играют между собой и вызывают людей на дуэли (server/simbots.mjs)
  const simbots = createSimBots({ db, players, duels, analytics, social, now, log, random: simRandom });
  // «Пати на босса» по переписке (server/raids.mjs)
  const raids = createRaids({ db, players, friends, analytics, notify, now, log });
  const auth = createAuth({ db, players, shop, duels, raids, botToken, notify, now, roomHost: (param) => bot?.roomHostOf(param) ?? null });
  const matches = createMatches({ db, players, tournaments, duels, onRated, now });
  const hookSecret = botToken ? webhookSecret(botToken, secret) : '';

  const app = {
    db, api, bot, players, tournaments, analytics, bootlog, reports, battles, shop, promos, saves, daily, puzzles, admin, media, weekly,
    friends, seasons, social, duels, raids, simbots, auth, matches, limits, log, groups,
  };
  const dispatch = createRouter([
    ...accountRoutes(app), ...ratingRoutes(app), ...socialRoutes(app), ...duelRoutes(app), ...raidRoutes(app),
    ...tournamentRoutes(app), ...shopRoutes(app), ...adminRoutes(app),
  ]);
  const adminBackup = createAdminBackup(app);

  /** JSON API: вебхук бота → общий лимит записи → таблица маршрутов. */
  async function api_(req, url) {
    const ip = clientIp(req, trustProxy);
    if (req.method === 'POST' && url.pathname === '/api/bot/webhook') {
      // Вебхук — раньше лимита записи: Telegram не должен упираться в лимит по IP
      if (!hookSecret || req.headers['x-telegram-bot-api-secret-token'] !== hookSecret) {
        throw new HttpError(401, 'нет');
      }
      // Обновление Telegram бывает длиннее обычного запроса (4096 знаков
      // текста, цитата, entities); адрес и так закрыт секретом
      await bot.handleUpdate(await readJson(req, 256 * 1024));
      return { ok: true };
    }
    // Ожидание входа спрашивает раз в пару секунд — у него свой лимит (askpoll),
    // иначе соседи по одному адресу (VPN, мобильная сеть) съедали бы общий
    if ((req.method === 'POST' || req.method === 'PUT') && url.pathname !== '/api/login-ask/poll' && !limits.write.hit(ip)) throw new HttpError(429, TOO_OFTEN);
    return dispatch(req, url, ip);
  }

  const root = staticDir ? resolve(staticDir) : null;

  async function handle(req, res) {
    let url;
    try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400).end(); return; }
    try {
      if (url.pathname === '/api/admin/backup' && req.method === 'GET') { adminBackup(req, res); return; }
      if (url.pathname.startsWith('/api/media/') && (req.method === 'GET' || req.method === 'HEAD')) {
        const download = url.searchParams.get('dl') === '1';
        if (!media.serve(url.pathname.slice('/api/media/'.length), req, res, { download })) res.writeHead(404).end('not found');
        return;
      }
      if (url.pathname.startsWith('/api/')) {
        try {
          send(res, 200, await api_(req, url));
        } catch (e) {
          if (e instanceof HttpError) send(res, e.status, { error: e.message, ...e.extra });
          else {
            log.error?.('[api]', req.method, url.pathname, e);
            reports.serverError(`${req.method} ${url.pathname}`, e);
            send(res, 500, { error: 'ошибка сервера' });
          }
        }
        return;
      }
      if (root && (req.method === 'GET' || req.method === 'HEAD')) return await serveStatic(root, url, req, res);
      res.writeHead(404).end('not found');
    } catch (e) {
      // Ошибка вне JSON-диспетчера (копия базы, отдача файла): ответить и
      // жить дальше — необработанный отказ промиса уронил бы весь процесс
      log.error?.('[http]', req.method, url.pathname, e);
      reports.serverError(`${req.method} ${url.pathname}`, e);
      if (!res.headersSent) send(res, 500, { error: 'ошибка сервера' });
      else res.destroy();
    }
  }

  handle.tournaments = tournaments;
  handle.weekly = weekly;
  handle.news = news;
  handle.analytics = analytics;
  handle.bootlog = bootlog;
  handle.reports = reports;
  handle.battles = battles;
  handle.bot = bot;
  handle.players = players;
  handle.admin = admin;
  handle.friends = friends;
  handle.matches = matches;
  handle.duels = duels;
  handle.raids = raids;
  handle.simbots = simbots;
  handle.seasons = seasons;
  handle.social = social;
  handle.groups = groups;
  handle.auth = auth;
  handle.shop = shop;
  handle.webhookSecret = hookSecret;
  /** Настроить бота (вебхук, меню) — вызывается при запуске сервера. */
  handle.setupBot = () => bot.setup({ secret: hookSecret });
  return handle;
}

// ------------------------------------------------------------------- запуск

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const env = process.env;
  const db = openDb(env.DB_PATH || './data/worms.db');
  const handle = createApp({
    db,
    botToken: env.TELEGRAM_BOT_TOKEN || '',
    trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true',
    staticDir: env.STATIC_DIR || null,
    adminIds: String(env.ADMIN_TG_IDS || '').split(/[,\s]+/).filter(Boolean),
    publicUrl: env.PUBLIC_URL || '',
    telegramApiBase: env.TELEGRAM_API_BASE || 'https://api.telegram.org',
    secret: env.BOT_WEBHOOK_SECRET || '',
    tz: env.BOT_TZ || 'Europe/Moscow',
    appName: env.TELEGRAM_APP || '',
    backupDir: env.BACKUP_DIR || join(dirname(resolve(env.DB_PATH || './data/worms.db')), 'backups'),
    mediaDir: env.MEDIA_DIR || join(dirname(resolve(env.DB_PATH || './data/worms.db')), 'media'),
    mediaMaxMb: env.WORMS_MEDIA_MAX_MB || undefined,
  });
  // Боты-игроки заводятся сами при первом запуске (SIM_BOTS=0 — нет: тесты)
  if (env.SIM_BOTS !== '0' && handle.simbots.enabled()) handle.simbots.ensure();
  const server = createServer(handle);
  server.listen(Number(env.PORT ?? 3000), env.HOST || '0.0.0.0', () => {
    const { port } = server.address();
    // tests/run.mjs ждёт в выводе «порт N»
    console.log(`worms api: порт ${port}, база ${env.DB_PATH || './data/worms.db'}`
      + `${env.TELEGRAM_BOT_TOKEN ? ', бот включён' : ', без бота'}`
      + `${env.STATIC_DIR ? `, игра из ${env.STATIC_DIR}` : ''}`);
    keepSetupBot(handle);
    // Админу — что сервер перезапустился и какой он версии (бот к этому
    // времени может ещё настраиваться — сообщение уходит через минуту)
    setTimeout(() => handle.bot.notifyAdmins?.(`🟢 Сервер запущен · версия ${SERVER_VERSION}`)?.catch?.(() => {}), 60_000).unref();
  });
  // Необработанная ошибка: в журнал, в отчёты и админу — и выйти, как Node
  // вышел бы сам: процесс в неизвестном состоянии лучше перезапустить
  // (Docker поднимет его снова, админу придёт «Сервер запущен»)
  const fatal = (where) => (e) => {
    console.error(`[${where}]`, e);
    try { handle.reports.serverError(where, e); } catch { /* — */ }
    setTimeout(() => process.exit(1), 2000).unref();
  };
  process.on('uncaughtException', fatal('uncaught'));
  process.on('unhandledRejection', fatal('unhandled'));
  const gap = shiftDeadlines(db);
  if (gap) console.log(`сервер не работал ${Math.round(gap / 60_000)} мин — сроки ходов сдвинуты на столько же`);
  const stopTicker = startTicker(handle, { db });
  const stop = () => {
    stopTicker();
    server.close(() => { db.close(); process.exit(0); });
    setTimeout(() => process.exit(0), 3000);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
