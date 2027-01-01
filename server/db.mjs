/**
 * База — один файл SQLite (встроенный в Node модуль node:sqlite, без
 * зависимостей). Для игры на сотни и тысячи игроков этого с запасом:
 * запись — пара строк на бой, чтение — одна выборка таблицы лидеров.
 * openDb(path) — открыть (WAL, foreign_keys, busy_timeout) и догнать схему;
 * tx(db, fn) — транзакция «всё или ничего».
 *
 * Схема версионируется через PRAGMA user_version: новая версия схемы —
 * новый шаг в MIGRATIONS, старые шаги (и текст их SQL) не трогаем никогда:
 * у выкаченных баз они уже применены.
 *
 * Текущая схема — сумма всех шагов (ключ отмечен *):
 *   player       id* (tg<id> — Telegram, u<hex> — сайт или бот), name,
 *                name_key (логин для сайта; исторически «ник в нижнем
 *                регистре»), pass_hash (scrypt), email, tg_id, photo,
 *                rating/wins/losses/streak/best_streak/season_games,
 *                tourney_wins, titles (JSON), remind (0 — /mute: напоминания,
 *                друзья, соперники, анонсы), turn_msgs (0 — /muteall: и дуэли,
 *                шаг 36), last_streak, reminded_day,
 *                referred_by, app_at (впервые открыл игру), banned_at,
 *                code (код игрока, 5 знаков), sim/sim_day/sim_games (боты),
 *                pub_id (публичный id p<hex> — чужим наружу вместо id),
 *                blocked_at (Telegram ответил 403 — сам бот не пишет),
 *                lang (language_code Telegram, шаг 38 — язык сообщений бота),
 *                source (откуда пришёл: категория первого start_param, шаг 40),
 *                news_id (последняя полученная новость об обновлении, шаг 43)
 *   session      token_hash* (SHA-256 токена), player_id, created_at, seen_at
 *   app_link     player_id*, code_hash, expires_at, uses — вход в браузере по ссылке из Telegram (шаг 48)
 *   match        бой по сети на рейтинг: room+seed+пара (уникально, шаг 35), p1/p2, p1_claim/p2_claim,
 *                status pending|confirmed|disputed, delta
 *   tournament, tournament_player (tid*, player_id*, charge_id взноса),
 *   tournament_match (round, slot, room T…, claims, winner, status, deadline)
 *   payment      charge_id* — платёж звёздами: purpose donate|tour|shop, ref, refunded_at
 *   bonus        подарки (коробки, монеты, скин): reason ref-host|ref-guest|admin|promo|league|season|chat-chest
 *   event        статистика (open, battle, step) по дням; daily_tower — «Башня дня»
 *   puzzle_day   day*+player_id*+n* — «Задачи дня»: puzzle (id), tries, solved
 *   save_kv      player_id*+key* — прогресс игры строкой JSON (server/saves.mjs)
 *   promo, promo_use (code*, player_id*) — промокоды
 *   duel, duel_turn (duel_id*, n*) — дуэли по переписке (server/duels.mjs); duel.turn_ms — срок хода;
 *                duel.chat_id/chat_msg/chat_card/chat_posted — вызов из группы (server/groups.mjs);
 *                duel.check_* — подтверждение итога соперником (миграция 32)
 *   raid, raid_seat (raid_id*, seat*), raid_turn (raid_id*, n*) — «Пати на босса» по переписке (server/raids.mjs)
 *   tg_group (chat_id*), tg_group_member (chat_id*, player_id*), group_chest (chat_id*, week*) — группы с ботом
 *   client_report мониторинг: ошибки игры, рассинхрон, жалобы, ошибки сервера (server/reports.mjs)
 *   battle_log   id* — журнал боёв для разбора баланса, сжатый JSON (server/battles.mjs), 60 дней
 *   friend_ping  журнал сообщений бота с лимитами: kind overtake|duel|duel_turn|rival|raid|raid_turn
 *   room_owner   кто позвал в комнату башни (server/bot/rooms.mjs)
 *   boot_log     журнал запусков страницы; broadcast — рассылки админа
 *   release_note id* — новости об обновлениях (server/news.mjs)
 *   setting      key* → value; сейчас только simbots = on|off|hide
 *   sim_challenge — когда бот вызывал человека; season, season_result, league_reward, feed
 * Посмотреть вживую: sqlite3 data/worms.db .schema
 *
 * Подводные камни node:sqlite: undefined к параметру не привязать (бросает
 * исключение; null и NaN проходят) — аргументы приводить заранее; строки
 * выборки — с null-прототипом, отсюда повсюду .map((r) => ({ ...r })).
 * Миграция 9 заводит промокод skipper77 (25 — skipper95), миграция 13 заполняет notified_turn.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/** Шаги схемы по порядку; наружу — только для проверки миграций в тестах (tests/api/seasons.mjs). */
export const MIGRATIONS = [
  // 1 — игроки, входы, бои
  `
  create table player (
    id         text primary key,            -- u<hex> — по нику, tg<id> — из Telegram
    name       text not null,
    name_key   text unique,                  -- ник в нижнем регистре; у Telegram — null
    pass_hash  text,                         -- scrypt; у Telegram — null
    tg_id      integer unique,
    rating     integer not null default 1000,
    wins       integer not null default 0,
    losses     integer not null default 0,
    created_at integer not null,
    seen_at    integer not null
  );
  create index player_rating on player (rating desc, wins desc);

  create table session (
    token_hash text primary key,             -- sha256 токена; сам токен только у игрока
    player_id  text not null references player (id) on delete cascade,
    created_at integer not null,
    seen_at    integer not null
  );
  create index session_player on session (player_id);

  -- Бой засчитывается, когда обе стороны прислали согласные итоги
  create table match (
    id         integer primary key,
    room       text not null,
    seed       integer not null,
    p1         text not null references player (id),
    p2         text not null references player (id),
    p1_claim   text not null check (p1_claim in ('win', 'loss')),
    p2_claim   text check (p2_claim in ('win', 'loss')),
    status     text not null default 'pending' check (status in ('pending', 'confirmed', 'disputed')),
    delta      integer,
    created_at integer not null,
    settled_at integer,
    unique (room, seed)
  );
  `,
  // 2 — только Telegram: аватар, серии, титулы; турниры; платежи звёздами
  `
  alter table player add column photo text;
  alter table player add column streak integer not null default 0;
  alter table player add column best_streak integer not null default 0;
  alter table player add column tourney_wins integer not null default 0;
  alter table player add column titles text not null default '[]';

  create table tournament (
    id          integer primary key,
    name        text not null,
    size        integer not null,                 -- мест: 4, 8, 16
    fee         integer not null default 0,       -- взнос в звёздах, 0 — бесплатно
    status      text not null default 'open'
                check (status in ('open', 'running', 'finished', 'cancelled')),
    starts_at   integer,                          -- автостарт, мс; null — вручную
    created_at  integer not null,
    started_at  integer,
    finished_at integer,
    winner      text references player (id)
  );

  create table tournament_player (
    tid        integer not null references tournament (id),
    player_id  text not null references player (id),
    joined_at  integer not null,
    charge_id  text,                              -- оплата взноса, если был
    primary key (tid, player_id)
  );

  -- Матч сетки. Слот k раунда r питается победителями слотов 2k и 2k+1
  -- раунда r-1. Пустой p2 — проход без игры.
  create table tournament_match (
    id          integer primary key,
    tid         integer not null references tournament (id),
    round       integer not null,
    slot        integer not null,
    p1          text references player (id),
    p2          text references player (id),
    room        text not null unique,
    p1_claim    text check (p1_claim in ('win', 'loss')),
    p2_claim    text check (p2_claim in ('win', 'loss')),
    winner      text references player (id),
    status      text not null default 'pending' check (status in ('pending', 'done', 'disputed')),
    deadline    integer,
    settled_at  integer,
    unique (tid, round, slot)
  );

  create table payment (
    charge_id   text primary key,                 -- telegram_payment_charge_id
    player_id   text not null references player (id),
    tg_id       integer not null,
    amount      integer not null,
    purpose     text not null,                    -- donate | tournament
    ref         text,
    created_at  integer not null,
    refunded_at integer
  );
  `,
  // 3 — статистика (события игроков) и напоминания о серии дней
  `
  create table event (
    id         integer primary key,
    player_id  text not null references player (id) on delete cascade,
    day        text not null,                     -- YYYY-MM-DD в поясе бота
    name       text not null,                     -- open | battle
    props      text,                              -- JSON
    created_at integer not null
  );
  create index event_day on event (day, name);
  create index event_player on event (player_id, day);

  alter table player add column remind integer not null default 1;   -- 0 — отписался (/mute)
  alter table player add column last_streak integer not null default 0;
  alter table player add column reminded_day text;
  `,
  // 4 — подарки (коробка за приглашённого друга) и кто кого пригласил
  `
  create table bonus (
    id         integer primary key,
    player_id  text not null references player (id) on delete cascade,
    boxes      integer not null,
    reason     text not null,                     -- ref-host | ref-guest
    ref        text,
    created_at integer not null
  );
  create index bonus_player on bonus (player_id);
  alter table player add column referred_by text;
  `,
  // 5: когда игрок впервые открыл саму игру (а не только /start в чате с
  // ботом). Новичок для подарка за друга — тот, кто игру ещё не открывал.
  // Кто уже что-то делал в игре, тот её открывал
  `
  alter table player add column app_at integer;
  update player set app_at = created_at
    where exists (select 1 from event e where e.player_id = player.id)
       or wins + losses > 0;
  `,
  // 6: «Башня дня» — лучшая попытка игрока за день
  `
  create table daily_tower (
    day        text not null,
    player_id  text not null references player (id) on delete cascade,
    won        integer not null,
    turns      integer not null,
    hp         integer not null,
    tries      integer not null default 1,
    created_at integer not null,
    primary key (day, player_id)
  );
  `,
  // 7: прогресс игры на сервере (скины, монеты, задания, кампания,
  // украшения) — чтобы с сайта по логину был тот же аккаунт, что в Telegram
  `
  create table save_kv (
    player_id  text not null references player (id) on delete cascade,
    key        text not null,
    value      text not null,
    updated_at integer not null,
    primary key (player_id, key)
  );
  `,
  // 8: админка — подарки монетами и скином (в bonus), бан, журнал рассылок
  `
  alter table bonus add column coins integer not null default 0;
  alter table bonus add column skin text;
  alter table player add column banned_at integer;
  create table broadcast (
    id         integer primary key,
    text       text not null,
    total      integer not null default 0,
    sent       integer not null default 0,
    failed     integer not null default 0,
    created_at integer not null,
    done_at    integer
  );
  `,
  // 9: промокоды — код даёт коробки/монеты/скин, один раз на игрока
  `
  create table promo (
    code        text primary key,               -- нижний регистр
    boxes       integer not null default 0,
    coins       integer not null default 0,
    skin        text,
    max_uses    integer,                        -- null — без лимита
    uses        integer not null default 0,
    expires_at  integer,                        -- null — бессрочный
    created_at  integer not null,
    disabled_at integer
  );
  create table promo_use (
    code       text not null references promo (code) on delete cascade,
    player_id  text not null references player (id) on delete cascade,
    created_at integer not null,
    primary key (code, player_id)
  );
  insert into promo (code, boxes, created_at) values ('skipper77', 3, cast(strftime('%s','now') as integer) * 1000);
  `,
  // 10: друзья — кого позвал, кто позвал тебя, с кем сыграл бой на рейтинг.
  // Своей таблицы дружбы нет: друзья выводятся из player.referred_by и
  // match, здесь только индексы под это и журнал сообщений боту о друзьях
  // (обогнал, вызов на бой) — чтобы не писать одному и тому же чаще правил
  `
  create index if not exists player_referred on player (referred_by) where referred_by is not null;
  create index if not exists match_p1 on match (p1, status);
  create index if not exists match_p2 on match (p2, status);
  create table if not exists friend_ping (
    id         integer primary key,
    kind       text not null,                   -- overtake | duel
    from_id    text not null references player (id) on delete cascade,
    to_id      text not null references player (id) on delete cascade,
    day        text not null,                   -- YYYY-MM-DD в поясе бота
    created_at integer not null
  );
  create index if not exists friend_ping_to on friend_ping (to_id, day, kind);
  create index if not exists friend_ping_from on friend_ping (from_id, day, kind);
  `,
  // 11: дуэли по переписке — партия на двоих, где каждый ходит, когда
  // удобно (server/duels.mjs). Ход n партии делает p1 при нечётном n и p2
  // при чётном: команды в бою чередуются строго. duel_turn — история
  // ходов: приказы для показа и снимок итога — по ним клиент
  // восстанавливает партию с нуля. Только новые таблицы — старое не трогаем
  `
  create table if not exists duel (
    id            integer primary key,
    p1            text not null references player (id),   -- создатель, ходит первым (команда 0)
    p2            text references player (id),            -- null — ждём, кто примет ссылку
    code          text unique,                             -- код ссылки-приглашения
    seed          integer not null,
    turn          integer not null default 1,              -- номер хода, который ждём
    deadline      integer,                                 -- до когда ходить, мс; null — ход не идёт
    skips1        integer not null default 0,              -- пропусков подряд у p1
    skips2        integer not null default 0,
    seen1         integer,                                 -- когда p1 последний раз смотрел дуэль
    seen2         integer,
    reminded_turn integer,                                 -- за какой ход уже напомнили
    status        text not null default 'active' check (status in ('open', 'active', 'finished', 'cancelled')),
    winner        text references player (id),             -- null при ничьей
    reason        text,                                    -- kill | draw | resign | timeout
    created_at    integer not null,
    updated_at    integer not null,
    finished_at   integer
  );
  create index if not exists duel_p1 on duel (p1, status);
  create index if not exists duel_p2 on duel (p2, status);
  create index if not exists duel_deadline on duel (status, deadline);
  create table if not exists duel_turn (
    duel_id    integer not null references duel (id) on delete cascade,
    n          integer not null,                           -- номер хода в партии
    player_id  text not null references player (id),
    kind       text not null default 'move' check (kind in ('move', 'skip')),
    cmds       text,                                       -- JSON: что делал игрок (ходьба, трос, оружие, выстрел)
    state      text,                                       -- JSON: снимок итога хода — истина
    hash       text,                                       -- свёртка итога у ходившего
    seen_hash  text,                                       -- что вышло у следующего, восстановившего ход
    created_at integer not null,
    primary key (duel_id, n)
  );
  `,
  // 12: кто позвал в комнату вызова (карточка в чат, @бот, вызов друга).
  // Друг открыл ссылку, когда позвавшего уже нет в игре, — бот пишет
  // позвавшему «заходи» (server/bot.mjs knockRoom). Старые строки чистятся
  `
  create table if not exists room_owner (
    room       text primary key,
    tg_id      integer not null,
    name       text not null,
    created_at integer not null,
    knocked_at integer
  );
  create index if not exists room_owner_created on room_owner (created_at);
  `,
  // 13: за какой ход дуэли игроку уже написали «твой ход» (или он сам его
  // увидел). Если писать не стали — «он же смотрит дуэль» — а он тут же
  // закрыл игру, сообщение досылается по часам (server/duels.mjs tick)
  `
  alter table duel add column notified_turn integer;
  update duel set notified_turn = turn;
  `,
  // 14: по каким правилам идёт дуэль. 1 — как было; 2 — с «арсеналом боя»
  // (пять оружий сверх базовых у обеих сторон). Начатые раньше дуэли
  // доигрываются по своим правилам: их патроны уже записаны в ходах
  `
  alter table duel add column rules integer not null default 1;
  `,
  // 15: код игрока — пять знаков, чтобы вызвать на дуэль без общего чата
  // (назвал голосом, переписал с экрана). Выдаётся при первом показе профиля.
  // И сдвиг рейтинга за дуэль по переписке: дуэли теперь на рейтинг
  `
  alter table player add column code text;
  create unique index if not exists player_code on player (code);
  alter table duel add column delta integer;
  `,
  // 16: журнал запусков страницы — почему игра иногда не открывается
  // (server/bootlog.mjs). Без ссылки на игрока: до входа дело может не дойти
  `
  create table if not exists boot_log (
    id         integer primary key,
    boot       text not null,            -- id запуска со страницы
    created_at integer not null,
    outcome    text not null,            -- ok | stuck | error | closed | lost
    stage      text,                     -- последний пройденный этап
    ms         integer,                  -- с начала загрузки страницы
    tg_id      integer,
    platform   text,
    tg_version text,
    net        text,
    ua         text,
    error      text,
    stages     text                      -- JSON: этап → мс
  );
  create index if not exists boot_log_time on boot_log (created_at);
  `,
  // 17: игроки-боты (server/simbots.mjs): уровень, сколько сыграл за день;
  // в дуэли — когда «сходит» бот; кого и когда боты вызывали; настройки
  `
  alter table player add column sim text;                  -- weak | mid | strong; у людей null
  alter table player add column sim_day text;
  alter table player add column sim_games integer not null default 0;
  alter table duel add column bot_due integer;
  alter table duel add column bot_pinged integer;         -- за какой ход человеку уже написали
  create table if not exists sim_challenge (
    player_id  text primary key references player (id) on delete cascade,
    at         integer not null
  );
  create table if not exists setting (
    key        text primary key,
    value      text not null
  );
  `,
  // 18: сезоны рейтинга (server/seasons.mjs): партий на рейтинг за сезон,
  // сами сезоны и итоги игроков с наградой
  `
  alter table player add column season_games integer not null default 0;
  create table if not exists season (
    id          integer primary key,
    starts_at   integer not null,
    ends_at     integer not null,
    finished_at integer
  );
  create table if not exists season_result (
    season_id  integer not null references season (id),
    player_id  text not null references player (id) on delete cascade,
    rank       integer not null,
    rating     integer not null,
    league     text not null,
    boxes      integer not null default 0,
    coins      integer not null default 0,
    title      text,
    primary key (season_id, player_id)
  );
  `,
  // 19: лиги, взятые за сезон (подарок — один раз за лигу), и лента событий
  // на главном (server/social.mjs)
  `
  create table if not exists league_reward (
    season_id  integer not null,
    player_id  text not null references player (id) on delete cascade,
    league     text not null,
    created_at integer not null,
    primary key (season_id, player_id, league)
  );
  create table if not exists feed (
    id         integer primary key,
    kind       text not null,                 -- win | streak | league | season
    player_id  text,
    text       text not null,
    created_at integer not null
  );
  create index if not exists feed_time on feed (created_at);
  `,
  // 20: вход с сайта по почте и паролю (регистрация без Telegram) — почта
  // в нижнем регистре, одна на аккаунт
  `
  alter table player add column email text;
  create unique index if not exists player_email on player (email) where email is not null;
  `,
  // 21: статистика (/metrics, сводка админки) считает «сколько разных
  // игроков за день»: с player_id в индексе это проход по индексу, а не
  // чтение каждой строки event — на миллионе событий в 5–8 раз быстрее
  // (запрос синхронный и держит весь сервер)
  `
  create index if not exists event_day_player on event (day, name, player_id);
  `,
  // 22: публичный id игрока (players.publicId): чужим игрокам в топе,
  // друзьях, турнирах и дуэлях уходит он, а не id — у Telegram в id
  // виден Telegram ID. Случайный p<16 hex>, выдаётся один раз и не
  // меняется; новым игрокам — триггером, при любой вставке
  `
  alter table player add column pub_id text;
  update player set pub_id = 'p' || lower(hex(randomblob(8)));
  create unique index if not exists player_pub on player (pub_id);
  create trigger if not exists player_pub_new after insert on player when new.pub_id is null
  begin
    update player set pub_id = 'p' || lower(hex(randomblob(8))) where id = new.id;
  end;
  `,
  // 23: Telegram ответил 403 (бот заблокирован, аккаунт удалён): когда.
  // Сам бот такому игроку не пишет (tgapi skip); снимается, когда игрок
  // снова пишет боту или входит в мини-приложение (players.upsertTg)
  `
  alter table player add column blocked_at integer;
  `,
  // 24: какой бот вызвал человека (simbots: не больше BOT_CHALLENGES_PER_DAY
  // вызовов людям в день на каждого бота)
  `
  alter table sim_challenge add column bot_id text;
  create index if not exists sim_challenge_bot on sim_challenge (bot_id, at);
  `,
  // 25: промокод skipper95 — легендарный скин «Шкипер» (пингвин), только по
  // коду (shop.PROMO_SKIN_IDS). Если админ уже завёл такой код — не трогаем
  `
  insert or ignore into promo (code, skin, created_at) values ('skipper95', 'penguin', cast(strftime('%s','now') as integer) * 1000);
  `,
  // 26: мониторинг багов (server/reports.mjs): ошибки игры после загрузки,
  // рассинхрон, жалобы игроков, ошибки сервера. Чистится через 14 дней
  `
  create table client_report (
    id         integer primary key,
    kind       text not null,                    -- error | desync | bug | server | suspect
    fp         text not null,                    -- отпечаток: одинаковые склеиваются
    message    text not null,
    detail     text,                             -- стек, данные хода, последние ошибки
    player_id  text,
    version    text,
    screen     text,
    ua         text,
    created_at integer not null
  );
  create index client_report_at on client_report (created_at);
  create index client_report_fp on client_report (kind, fp, created_at);
  `,
  // 27: новая система рейтинга (server/lib/elo.js, seasons.mjs): ниже 1000 не
  // бывает — кто был ниже, поднимается до 1000; медаль сезона в итогах
  `
  alter table season_result add column medal text;
  update player set rating = 1000 where rating < 1000;
  `,
  // 28: сколько проигравший потерял на самом деле (у пола 1000 — меньше
  // delta победителя, вплоть до 0): ему так и показываем (lib/elo.js settle)
  `
  alter table duel add column loss integer;
  alter table match add column loss integer;
  `,
  // 29: срок хода дуэли, мс (server/lib/duelTime.js: 10 минут, 1 час, 1 день,
  // 3 дня — выбирает вызвавший). null — дуэль до этого шага: 1 день, как было
  `
  alter table duel add column turn_ms integer;
  `,
  // 30: игра в групповых чатах (server/groups.mjs): группы с ботом, кто из
  // них играл, недельный сундук чата; у дуэли — из какой группы вызов
  // (chat_id), карточка вызова в группе (chat_msg) и что на ней сейчас
  // показано (chat_card: open | active | done | gone), выложен ли итог в чат
  // (chat_posted). Номер шага в коде нигде не зашит
  `
  create table if not exists tg_group (
    chat_id     integer primary key,          -- id чата Telegram (у групп отрицательный)
    title       text not null default '',
    username    text,                         -- публичная группа: t.me/username
    lang        text not null default 'ru',   -- ru | en — по языку того, кто добавил бота
    added_by    text,                         -- игрок, добавивший бота (если известен)
    can_pin     integer not null default 0,   -- бот — админ с правом закрепа
    added_at    integer not null,
    left_at     integer,                      -- бота выгнали (или группы нет): молчим
    board_msg   integer,                      -- message_id карточки «Лучший стрелок чата»
    board_week  integer,                      -- неделя карточки (начало, мс)
    board_at    integer,                      -- когда карточку последний раз правили
    board_dirty integer not null default 0,   -- таблица изменилась — поправить карточку
    pointer_at  integer,                      -- когда последний раз отвечали на /top ссылкой на карточку
    chest_week  integer                       -- последняя неделя, за которую сундук подведён
  );
  create table if not exists tg_group_member (
    chat_id    integer not null,
    player_id  text not null references player (id) on delete cascade,
    first_at   integer not null,
    last_at    integer not null,
    primary key (chat_id, player_id)
  );
  create table if not exists group_chest (
    chat_id    integer not null,
    week       integer not null,              -- начало недели, мс
    wins       integer not null,
    level      integer not null,
    players    integer not null,
    coins      integer not null default 0,
    boxes      integer not null default 0,
    created_at integer not null,
    posted     integer not null default 0,
    primary key (chat_id, week)
  );
  alter table duel add column chat_id integer;
  alter table duel add column chat_msg integer;
  alter table duel add column chat_card text;
  alter table duel add column chat_posted integer;
  create index if not exists duel_chat on duel (chat_id, finished_at);
  `,
  // 31: «Задачи дня» (server/puzzles.mjs): по каждой задаче дня (n — 0..2,
  // лёгкая, средняя, трудная) — сколько зачётных попыток и решена ли
  `
  create table puzzle_day (
    day        text not null,
    player_id  text not null references player (id) on delete cascade,
    n          integer not null,
    puzzle     text not null,
    tries      integer not null,
    solved     integer not null,
    created_at integer not null,
    primary key (day, player_id, n)
  );
  `,
  // 32: подтверждение итога дуэли соперником (server/duels.mjs confirm):
  // check_status — null (не подтверждена), ok, disputed (свёртки или итог не
  // сошлись: пометка для админа, рейтинг не трогается), old (окончена до этого шага — не
  // подтверждается); check_by — кто сообщил, check_hash/check_winner — что
  // вышло у него (0, 1 — команда, -1 — ничья), check_at — когда
  `
  alter table duel add column check_status text;
  alter table duel add column check_by text;
  alter table duel add column check_hash text;
  alter table duel add column check_winner integer;
  alter table duel add column check_at integer;
  update duel set check_status = 'old' where status = 'finished';
  create index if not exists duel_check on duel (check_status, check_at);
  `,
  // 33: спорный матч турнира (server/tournaments.mjs tick): когда админу
  // последний раз напоминали о споре (null — ещё нет; отсчёт — от settled_at,
  // времени спора). Через 48 часов без /settle матч решает жребий.
  `
  alter table tournament_match add column reminded_at integer;
  `,
  // 34: выдача оплаченного (server/bot/payments.mjs): платёж пишется первым,
  // выдача — отдельно и повторяется на тике, пока не выйдет. delivery — null
  // (платёж до этого шага: выдан как было), pending (ждёт выдачи), done,
  // manual (выдать нельзя — решает админ); delivery_tries — неудачных попыток,
  // delivery_error — последняя ошибка, delivery_at — последняя попытка или выдача
  `
  alter table payment add column delivery text;
  alter table payment add column delivery_tries integer not null default 0;
  alter table payment add column delivery_error text;
  alter table payment add column delivery_at integer;
  create index if not exists payment_delivery on payment (delivery);
  `,
  // 35: запись боя на рейтинг (server/matches.mjs) — ключ room + seed + пара
  // игроков, а не room + seed: посторонний, узнавший код стола и зерно, своим
  // первым отчётом больше не занимает запись настоящей пары. Уникальность
  // в sqlite не снять без пересборки таблицы — пересобираем (столбцы и id
  // те же, порядок столбцов тот же: loss — последний, как после шага 28)
  `
  create table match_v35 (
    id         integer primary key,
    room       text not null,
    seed       integer not null,
    p1         text not null references player (id),
    p2         text not null references player (id),
    p1_claim   text not null check (p1_claim in ('win', 'loss')),
    p2_claim   text check (p2_claim in ('win', 'loss')),
    status     text not null default 'pending' check (status in ('pending', 'confirmed', 'disputed')),
    delta      integer,
    created_at integer not null,
    settled_at integer,
    loss       integer
  );
  insert into match_v35 (id, room, seed, p1, p2, p1_claim, p2_claim, status, delta, created_at, settled_at, loss)
    select id, room, seed, p1, p2, p1_claim, p2_claim, status, delta, created_at, settled_at, loss from match;
  drop table match;
  alter table match_v35 rename to match;
  create unique index match_pair on match (room, seed, min(p1, p2), max(p1, p2));
  create index if not exists match_p1 on match (p1, status);
  create index if not exists match_p2 on match (p2, status);
  `,
  // 36: /mute больше не глушит дуэли — для них свой выключатель turn_msgs
  // (0 — /muteall: молчать и о ходах). Кто уже отписался прежним /mute,
  // выбирал «молчать обо всём» — им 0 и здесь
  `
  alter table player add column turn_msgs integer not null default 1;
  update player set turn_msgs = 0 where remind = 0;
  `,
  // 37: сезон со сроком (server/seasons.mjs SEASON_DAYS = 28). До этого
  // ends_at был заглушкой «через 10 лет». Идущему сезону — 28 дней от начала,
  // но не меньше 7 дней от этой минуты (выкладки): сезон, идущий дольше 21 дня,
  // не закроется внезапно. warned_at — когда бот разослал «сезон кончается
  // через сутки» (один раз за сезон)
  `
  alter table season add column warned_at integer;
  update season set ends_at = max(starts_at + 28 * 86400000, cast(strftime('%s', 'now') as integer) * 1000 + 7 * 86400000)
    where finished_at is null;
  `,
  // 38: язык Telegram игрока (language_code из initData или сообщения боту):
  // бот пишет ему по-русски или по-английски (server/lib/lang.js). null — не знаем, русский
  `
  alter table player add column lang text;
  `,
  // 39: лента на главном — структура события (JSON: имена, числа) рядом с
  // готовым русским текстом: новый клиент собирает строку сам, на своём языке
  `
  alter table feed add column data text;
  `,
  // 40: откуда пришёл игрок — первый start_param при первом открытии игры,
  // категорией (server/analytics.mjs sourceOf): ref | duel | group | party |
  // room | story | src_<метка> | organic | site | other. null — пришёл до
  // этого шага. Индекс по app_at — «новички за 7/30 дней» и когорты
  // админки без перебора всех игроков
  `
  alter table player add column source text;
  create index if not exists player_app_at on player (app_at);
  `,
  // 41: здоровье дуэлей в админке (analytics.duelHealth): дуэли, начатые и
  // закрытые за неделю, — по индексам, а не перебором всей таблицы duel
  `
  create index if not exists duel_created on duel (created_at);
  create index if not exists duel_finished on duel (finished_at);
  `,
  // 42: «Осада недели» (siege.mjs): лучший забег игрока за неделю
  `
  create table if not exists siege_week (
    week text not null, player_id text not null references player(id) on delete cascade,
    waves integer not null, kills integer not null, tries integer not null default 1,
    created_at integer not null, primary key (week, player_id)
  ) without rowid;
  `,
  // 43: новость об обновлении (news.mjs): какую игрок получил и ход рассылки
  `
  alter table player add column news_id text;
  create table release_note (
    id text primary key, started_at integer not null, done_at integer,
    sent integer not null default 0, failed integer not null default 0
  );
  `,
  // 44: «кто привёл друзей» (seasons.mjs) без перебора всех подарков; записи
  // кадрами у прошлых ходов дуэлей никому не отдаются (duels.mjs dropTracks) — стереть накопленное
  `
  create index if not exists bonus_reason on bonus (reason, created_at);
  update duel_turn set cmds = (select coalesce(json_group_array(json(value)), '[]')
      from json_each(duel_turn.cmds) where json_extract(value, '$.k') is not 'track')
    where cmds like '%"k":"track"%' and json_valid(cmds)
      and n < (select max(t.n) from duel_turn t where t.duel_id = duel_turn.duel_id);
  `,
  // 45: гости сайта (играют без входа): счётчики по дням, источнику и шагу
  // (analytics.mjs guest). Ни адресов, ни меток устройства — только числа
  `
  create table if not exists guest_day (
    day text not null, source text not null, step text not null, n integer not null default 0,
    primary key (day, source, step)
  ) without rowid;
  `,
  // 46: «Пати на босса» по переписке (server/raids.mjs) — 2–4 игрока по
  // очереди, как в дуэли, против одного босса. raid.seat — чьё место ходит
  // (берётся из снимка прошлого хода), raid_turn — история ходов. Срок
  // вышел — бой не засчитан никому (void)
  `
  create table if not exists raid (
    id            integer primary key,
    host          text not null references player (id),   -- кто собрал, место 0
    code          text unique,                             -- код ссылки, пока есть свободное место
    boss          text not null,
    seed          integer not null,
    turn          integer not null default 1,              -- номер хода, который ждём
    seat          integer not null default 0,              -- чьё место ходит
    turn_ms       integer not null,
    deadline      integer,                                 -- до когда ходить, мс; null — бой окончен
    reminded_turn integer,                                 -- за какой ход напомнили
    notified_turn integer,                                 -- за какой написали «твой ход»
    status        text not null default 'active' check (status in ('active', 'won', 'lost', 'void')),
    reason        text,                                    -- void: timeout | quit
    fault         integer,                                 -- void: место того, кто не сходил или вышел
    created_at    integer not null,
    updated_at    integer not null,
    finished_at   integer
  );
  create index if not exists raid_deadline on raid (status, deadline);
  create table if not exists raid_seat (
    raid_id   integer not null references raid (id) on delete cascade,
    seat      integer not null,                            -- команда в бою, по порядку ходов
    player_id text references player (id),                 -- null — место по ссылке, ещё свободно
    moves     integer not null default 0,
    seen_at   integer,
    primary key (raid_id, seat)
  );
  create index if not exists raid_seat_player on raid_seat (player_id);
  create table if not exists raid_turn (
    raid_id    integer not null references raid (id) on delete cascade,
    n          integer not null,
    seat       integer not null,
    cmds       text not null,                              -- JSON: приказы и запись хода кадрами
    state      text not null,                              -- JSON: снимок итога — истина
    hash       text,
    created_at integer not null,
    primary key (raid_id, n)
  );
  `,
  // 47: журнал боёв для разбора баланса (server/battles.mjs): запись боя,
  // сжатый JSON. Дуэли и боссы по переписке — в duel_turn и raid_turn
  `
  create table if not exists battle_log (
    id         text primary key,                           -- id боя с устройства: повтор не двоит
    player_id  text,                                       -- null — гость сайта
    mode       text not null,
    data       blob not null,                              -- deflate(JSON)
    created_at integer not null
  );
  create index if not exists battle_log_at on battle_log (created_at);
  `,
  // 48: код «Игра без Telegram» (server/auth.mjs appLink): вход в браузере в свой аккаунт
  `
  create table if not exists app_link (
    player_id  text primary key,                           -- у игрока один код: новый гасит прежний
    code_hash  text not null unique,                       -- sha256 кода
    expires_at integer not null,
    uses       integer not null default 0
  );
  `,
];

/**
 * Открыть базу и догнать схему. База новее кода (откатили сервер на старую
 * версию) — отказ: старый код молча писал бы мимо новых правил. Осознанный
 * откат — WORMS_DB_NEWER_OK=1 (DEPLOY.md, «Откат»).
 */
export function openDb(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('pragma journal_mode = wal; pragma foreign_keys = on; pragma busy_timeout = 3000;');
  const version = db.prepare('pragma user_version').get().user_version;
  if (version > MIGRATIONS.length && process.env.WORMS_DB_NEWER_OK !== '1') {
    db.close();
    throw new Error(`база новее кода: схема ${version}, код знает ${MIGRATIONS.length}. `
      + 'Верни свежую версию сервера или восстанови копию базы (DEPLOY.md, «Откат»)');
  }
  for (let v = version; v < MIGRATIONS.length; v++) {
    db.exec('begin');
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`pragma user_version = ${v + 1}`);
      db.exec('commit');
    } catch (e) {
      db.exec('rollback');
      throw e;
    }
  }
  return db;
}

/**
 * Выполнить fn в транзакции (begin immediate): всё или ничего; результат
 * fn — наружу, исключение — откат и наружу. Не вкладывается: tx внутри tx
 * (или db.exec('begin')) упадёт с «cannot start a transaction within a
 * transaction».
 */
export function tx(db, fn) {
  db.exec('begin immediate');
  try {
    const out = fn();
    db.exec('commit');
    return out;
  } catch (e) {
    db.exec('rollback');
    throw e;
  }
}
