/**
 * Telegram-бот: вебхук, команды и все сообщения игрокам.
 *
 * Telegram присылает обновления на вебхук (POST /api/bot/webhook) с
 * секретом в заголовке (webhookSecret) — без него запрос отклоняется ещё в
 * server/index.mjs. handleUpdate разводит их: pre_checkout_query и оплата —
 * bot/payments.mjs, inline_query (@бот в чате) — bot/inline.mjs, группы
 * (my_chat_member, кнопки «g:…», сообщения в group/supergroup) —
 * bot/groups.mjs, команды игрока — здесь, команды админа — bot/admin.mjs,
 * прочий текст — «Жми «Играть»». Остальное — только в личке; ошибка
 * обновления — в лог, Telegram получает 200, иначе повторял бы его.
 *
 * Что бот пишет сам (все — через notify/send, с кнопкой в игру):
 *   серия дней       — remind(), вечером, раз в день (analytics.remindDue);
 *   друзья           — «обогнал», вызов на бой (server/friends.mjs, inviteDuel);
 *   соперники        — «обогнал тебя в рейтинге» (server/social.mjs);
 *   дуэли            — «твой ход», «осталось …» (по сроку хода), итог, отмена, ход бота (server/duels.mjs);
 *   группы           — приветствие, карточки вызовов, итоги, таблица и сундук чата
 *                      (bot/groups.mjs: в чат, со своим лимитом — не в личку);
 *   комната башни    — «друг принял вызов» (bot/rooms.mjs, knockRoom);
 *   турниры          — соперник, итог, отмена, «время вышло» (server/tournaments.mjs),
 *                      анонс турнира недели (server/weekly.mjs);
 *   сезоны           — итог и награда (server/seasons.mjs);
 *   приглашение      — «друг пришёл по ссылке» (server/auth.mjs);
 *   админ            — подарок (server/admin.mjs, мимо notify) и рассылка.
 * Выключатели: /mute (player.remind = 0) — серия, друзья, соперники, анонсы,
 * итог сезона; дуэли по переписке слушают свой — /muteall (player.turn_msgs = 0,
 * он же ставит remind = 0); /unmute включает оба. Ответы на команды и
 * сообщения турниров не глушатся. Заблокировавшим бота (Telegram ответил
 * 403, player.blocked_at) не пишется ничего, пока они не напишут боту или
 * не войдут в игру: вызовы с их chat_id отсекает server/tgapi.mjs (skip).
 * Ночью (analytics.isDaytime, DAY_FROM–DAY_TO) друзья, соперники и дуэли
 * молчат или идут без звука, итог сезона
 * (он в полночь) — без звука, турнир недели заводится и зовёт только днём;
 * лимиты — журнал friend_ping (виды overtake, duel, duel_turn, rival).
 *
 * Язык: ответы на команды — по language_code сообщения; то, что бот пишет
 * сам, — по player.lang (миграция 38, пишет players.upsertTg при входе и
 * при сообщении боту; server/lib/lang.js): дуэли, серия, друзья, соперники,
 * сезон, «друг пришёл», «друг принял вызов», анонс турнира недели.
 * По-русски остаются: сообщения турниров, подарок от админа, рассылка,
 * группы и всё админу.
 *
 * Модули бота (server/bot/): texts — описание, справка, /stats /top /tours;
 * payments — возврат старых платежей звёздами; rooms — room_owner; inline — карточки вызова;
 * groups — бот в групповых чатах; admin — команды админа; duellog — разбор дуэли.
 *
 * Экспорты createBot, webhookSecret, DESCRIPTIONS — прежние.
 * webhookSecret выводится из токена: смена формулы отвяжет вебхук до
 * следующего setup().
 */
import { createHash } from 'node:crypto';
import { isTowerCode } from './lib/rooms.js';
import { tzParts } from './lib/tz.js';
import { enCode, enOf as enOfPlayer } from './lib/lang.js';
import { DESCRIPTIONS, ADMIN_HELP, statsText, topText, toursText, daysWord } from './bot/texts.mjs';
import { createPayments } from './bot/payments.mjs';
import { createRoomOwners } from './bot/rooms.mjs';
import { createInline } from './bot/inline.mjs';
import { createGroupBot } from './bot/groups.mjs';
import { createAdminCommands } from './bot/admin.mjs';
import { SKIN_NAMES, PROMO_SKIN_NAMES } from './shop.mjs';

export { DESCRIPTIONS };

/** Секрет вебхука: свой (BOT_WEBHOOK_SECRET) или выведенный из токена бота. */
export function webhookSecret(token, explicit = '') {
  if (explicit) return explicit;
  return createHash('sha256').update(`worms-webhook:${token}`).digest('hex').slice(0, 48);
}

/** Английский — тем, у кого Telegram не на русском и не на соседнем языке (server/lib/lang.js). */
const enOf = (from) => enCode(from?.language_code);

/**
 * @param {object} o
 * @param {{enabled: boolean, call: Function}} o.api клиент Bot API (server/tgapi.mjs)
 * @param {Set<number>} o.adminIds Telegram ID админов
 * @param {string} o.publicUrl адрес игры снаружи: кнопки «Играть» и вебхук; пусто — без кнопок
 * @param {() => object|null} o.duels геттер (как и o.simbots, o.seasons): модули заводятся позже бота
 * @param {() => object|null} o.groups геттер server/groups.mjs (группы заводятся после дуэлей)
 * @param {{gapMs?: number, perMin?: number}} o.groupLimits лимит сообщений в группу (тесты ставят gapMs меньше)
 */
export function createBot({ db, api, players, tournaments, analytics = null, admin: adminPanel = null, adminIds = new Set(), publicUrl = '',
  tz = 'Europe/Moscow', now = () => Date.now(), log = console, appName = '', promos = null, duels = () => null, bootlog = null, reports = null, battles = null,
  auth = () => null, simbots = () => null, seasons = () => null, groups = () => null, groupLimits = {} }) {
  let username = '';
  const appUrl = (params = '') => (publicUrl ? `${publicUrl.replace(/\/+$/, '')}/${params}` : '');
  /** Кнопка в игру (params — хвост адреса: «?tour=5»); без PUBLIC_URL — без кнопки. */
  const playButton = (text = '🎮 Играть', params = '') => (publicUrl
    ? { inline_keyboard: [[{ text, web_app: { url: appUrl(params) } }]] } : undefined);
  const play = (en) => playButton(en ? '🎮 Play' : '🎮 Играть');
  /**
   * «Играть» и под ней «Позвать друга на дуэль»: Telegram откроет выбор
   * чата и сам наберёт там @бота — останется нажать карточку. Так зовут
   * друга прямо из переписки с ним.
   */
  const playAndInvite = (en) => {
    const m = play(en);
    if (!m) return m;
    return { inline_keyboard: [...m.inline_keyboard,
      [{ text: en ? '⚔️ Challenge a friend to a duel' : '⚔️ Позвать друга на дуэль', switch_inline_query: '' }]] };
  };

  /** + кнопка «Добавить в группу»: Telegram откроет выбор группы (?startgroup=), там бот поздоровается сам (bot/groups.mjs). */
  const withGroupButton = (m, en) => (m && username ? { inline_keyboard: [...m.inline_keyboard,
    [{ text: en ? '👥 Add to a group' : '👥 Добавить в группу', url: `https://t.me/${username}?startgroup=play` }]] } : m);

  async function send(chatId, text, markup, { silent = false, full = false } = {}) {
    return api[full ? 'request' : 'call']('sendMessage', {
      chat_id: chatId, text, ...(markup ? { reply_markup: markup } : {}), ...(silent ? { disable_notification: true } : {}),
    });
  }

  const payments = createPayments({ db, api, players, send, now, log,
    notifyAdmins: (text) => notifyAdmins(text) });
  const rooms = createRoomOwners({ db, send, playButton, publicUrl, now, enOfTg: (tg) => enOfPlayer(players.byId(`tg${Number(tg)}`)) });
  const inline = createInline({ api, players, duels, rooms, username: () => username, appName, log });
  const groupBot = createGroupBot({ api, groups, players, username: () => username, appName, tz, log, now, ...groupLimits });

  /** Время в поясе бота: «5 дек., 20:00». */
  function fmtTime(ms) {
    return new Intl.DateTimeFormat('ru-RU', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
      .format(new Date(ms));
  }

  /** «20:00» — сегодня (или завтра, если прошло) в часовом поясе бота; «+30» — через 30 минут. */
  function parseStart(token) {
    let m = /^\+(\d{1,4})$/.exec(token);
    if (m) return now() + Number(m[1]) * 60_000;
    m = /^(\d{1,2}):(\d{2})$/.exec(token);
    if (!m) return undefined;
    const t = now();
    const p = tzParts(t, tz);
    // Сдвиг пояса = локальное время в поясе минус UTC (с минутами)
    const offset = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min) - Math.floor(t / 60_000) * 60_000;
    let at = Date.UTC(p.y, p.m - 1, p.d, Number(m[1]), Number(m[2])) - offset;
    if (at <= now()) at += 86400_000;
    return at;
  }

  const adminCommand = createAdminCommands({ db, players, tournaments, analytics, adminPanel, promos, bootlog, reports, battles, api, payments,
    simbots, seasons, publicUrl, send, playButton, fmtTime, parseStart });

  /**
   * Сообщение игроку по id (нет Telegram — null, без ошибки). tour — кнопка
   * сразу в экран турнира; button и params — своя кнопка в игру (params —
   * хвост адреса: «?top=friends»). silent — без звука (ночью). /mute здесь
   * не проверяется — это решает вызывающий. full — вернуть ответ Telegram
   * целиком, с кодом ошибки (tgapi.request), а не только результат.
   *
   * Язык игрока (player.lang, server/lib/lang.js): text и button можно дать
   * функцией (en) => строка — получат true для англоязычного; кнопка по
   * умолчанию — «🎮 Play» / «🎮 Играть». Строка — как есть, всем.
   */
  async function notify(playerId, text, { tour = null, button = null, params = '', silent = false, full = false } = {}) {
    const p = players.byId(playerId);
    if (!p?.tg_id) return null;
    const en = enOfPlayer(p);
    const body = typeof text === 'function' ? text(en) : text;
    if (tour) return send(p.tg_id, body, playButton(en ? '🏆 Open tournament' : '🏆 Открыть турнир', `?tour=${tour}`), { silent });
    const label = typeof button === 'function' ? button(en) : button;
    return send(p.tg_id, body, playButton(label ?? (en ? '🎮 Play' : '🎮 Играть'), params), { silent, full });
  }

  /**
   * Клип финального хода — в личку игроку (POST /api/clip). MP4 — видео, WebM
   * (нет ffmpeg) — файлом. @returns {Promise<{ok: boolean, closed?: boolean}>}
   * closed — писать этому игроку нельзя: не нажал «Старт» или заблокировал.
   */
  async function sendClip(playerId, data, { ext, won, w, h, sec }) {
    const p = players.byId(playerId);
    if (!p?.tg_id) return { ok: false };
    const en = enOfPlayer(p);
    const at = username ? `\n@${username}` : '';
    const caption = won
      ? (en ? `🏆 Victory! Your final turn in Smiles.${at}` : `🏆 Победа! Твой финальный ход в Smiles.${at}`)
      : (en ? `💥 That's how the battle ended. Time for revenge?${at}` : `💥 Вот чем кончился бой. Отыграемся?${at}`);
    const video = ext === 'mp4';
    const r = await api.upload(p.tg_id, `smiles.${ext}`, data, {
      kind: video ? 'video' : 'document', type: `video/${ext}`, caption, timeout: 45_000,
      extra: { reply_markup: play(en), ...(video ? { width: w, height: h, duration: sec, supports_streaming: true } : {}) },
    });
    // 400 «chat not found» — с ботом ещё не говорили
    return { ok: r.ok, closed: r.error_code === 403 || r.error_code === 400 };
  }

  /**
   * Вызов на бой от друга: кнопка открывает игру сразу в его комнате башни
   * (?room=, как ссылка-приглашение вне Telegram). Кто, кому и как часто —
   * решает server/friends.mjs. silent — ночью без звука.
   */
  async function inviteDuel(to, from, room, { silent = false } = {}) {
    if (!to?.tg_id || !publicUrl || !isTowerCode(room)) return null;
    rooms.rememberRoom(room, from.tg_id, from.name);
    if (enOfPlayer(to)) {
      return send(to.tg_id, `⚔️ ${from.name} challenges you to a battle in Smiles!\n`
        + 'Tower, rope and slingshot — the room is waiting, tap the button.\n\n/mute — no streak or friend messages',
      playButton('⚔️ Accept', `?room=${room}`), { silent });
    }
    return send(to.tg_id, `⚔️ ${from.name} вызывает тебя на бой в Smiles!\n`
      + 'Башня, трос и рогатка — комната уже ждёт, жми кнопку.\n\n/mute — не писать о серии и друзьях',
    playButton('⚔️ Принять вызов', `?room=${room}`), { silent });
  }

  async function notifyAdmins(text) {
    for (const id of adminIds) await send(id, text);
  }

  // ------------------------------------------------------------ команды

  /**
   * /start: ролик с боем, одна строка и кнопка «Играть». Всё остальное
   * игрок узнает в игре: длинный текст перед кнопкой никто не читает.
   * Ролик лежит у игры (assets/promo/welcome.mp4); не отправился — просто текст.
   * Англоязычным — кнопка меню «Play» в их чате (у всех остальных «Играть»).
   */
  async function welcome(chat, me, en) {
    const text = en
      ? `Hi, ${me.name}! Smiles — smiley artillery right in Telegram. Tap «Play» 👇`
      : `Привет, ${me.name}! Smiles — артиллерия смайликов прямо в Telegram. Жми «Играть» 👇`;
    if (en && publicUrl) {
      await api.call('setChatMenuButton', { chat_id: chat, menu_button: { type: 'web_app', text: 'Play', web_app: { url: appUrl() } } });
    }
    if (publicUrl) {
      const sent = await api.call('sendAnimation', {
        chat_id: chat, animation: appUrl('assets/promo/welcome.mp4'), caption: text, reply_markup: playAndInvite(en),
      });
      if (sent) return sent;
    }
    return send(chat, text, playAndInvite(en));
  }

  // Вход с иконки или сайта (server/loginask.mjs). Верное число не подсказываем:
  // иначе по чужой ссылке можно не глядя впустить кого-то в свой аккаунт
  const LATE = (en) => (en ? '⌛ This sign-in request has expired. Tap “Sign in with Telegram” in the game again.'
    : '⌛ Заявка на вход устарела. Нажми «Войти через Telegram» в игре ещё раз.');
  function askLogin(chat, key, en) {
    const picks = auth()?.asks.picks(key);
    if (!picks) return send(chat, LATE(en));
    return send(chat, en
      ? '🔑 Signing in to Smiles from the icon or website.\n\nPick the number the game shows you. Someone sent you this link? Tap “Not me”, or they will get into your account.'
      : '🔑 Вход в Smiles с иконки или сайта.\n\nВыбери число, которое показывает игра. Ссылку тебе кто-то прислал? Жми «Это не я», иначе он попадёт в твой аккаунт.',
    { inline_keyboard: [picks.map((n) => ({ text: n, callback_data: `login:${n}:${key}` })),
      [{ text: en ? '✖️ Not me' : '✖️ Это не я', callback_data: `login:no:${key}` }]] });
  }
  async function onLoginButton(cq) {
    const en = enOf(cq.from);
    const [, pick, key] = cq.data.split(':');
    let text, undo;
    const CLOSED = en ? '✖️ Cancelled. All sign-ins to your account on the website and icons are closed — sign in there again. The game in Telegram signs in by itself.'
      : '✖️ Отменено. Все входы в твой аккаунт на сайте и с иконок закрыты — там войди заново. Игра в Telegram войдёт сама.';
    if (pick === 'undo') {
      auth()?.askUndo(key, cq.from);
      text = CLOSED;
    } else if (pick === 'no') {
      text = { undone: CLOSED, denied: en ? '✖️ Declined. Nobody got into your account.' : '✖️ Отклонено. В твой аккаунт никто не вошёл.' }[auth()?.askDeny(key, cq.from)] ?? LATE(en);
    } else {
      try {
        const r = auth()?.askConfirm(key, pick, cq.from);
        text = {
          ok: en ? '✅ Done! Go back to the game: you are signed in.' : '✅ Готово! Вернись в игру, вход уже сработал.',
          wrong: en ? '✖️ Wrong number. Tap “Sign in with Telegram” in the game again.' : '✖️ Не то число. Нажми «Войти через Telegram» в игре ещё раз.',
        }[r] ?? LATE(en);
        // Передумать можно и после, когда угодно: все входы закрываются
        if (r === 'ok') undo = { inline_keyboard: [[{ text: en ? '✖️ It wasn’t me' : '✖️ Это был не я', callback_data: `login:undo:${key}` }]] };
      } catch (e) { text = `❌ ${e.message}`; }
    }
    await api.call('answerCallbackQuery', { callback_query_id: cq.id });
    if (cq.message) {
      await api.call('editMessageText', { chat_id: cq.message.chat.id, message_id: cq.message.message_id, text, ...(undo ? { reply_markup: undo } : {}) });
    }
    return text;
  }

  /**
   * Команды игрока. Возвращают промис ответа; undefined — команда не
   * обработана (дальше: админу — его команды, остальным — «не знаю»).
   */
  const USER_COMMANDS = {
    '/start': ({ chat, me, en, args }) => (/^login_/.test(args[0] ?? '') ? askLogin(chat, args[0].slice(6), en) : welcome(chat, me, en)),
    '/stats': ({ chat, me, en }) => send(chat, statsText(players.view(me), en), play(en)),
    '/top': ({ chat, en }) => send(chat, topText(players.top(10), en), play(en)),
    '/tours': ({ chat, en }) => send(chat, toursText(tournaments.list(null).filter((t) => t.status !== 'finished'), en, fmtTime),
      playButton(en ? '🏆 Tournaments' : '🏆 Турниры', '?tour=list')),
    '/id': ({ chat, en, from }) => send(chat, en ? `Your id: ${from.id}. The admin needs it to give you a website login.`
      : `Твой id: ${from.id}. Его спросит админ, чтобы выдать вход на сайт.`),
    '/help': ({ chat, en, admin }) => send(chat, (en
      ? '/stats — your stats\n/top — top 10\n/tours — tournaments\n/promo CODE — activate a promo code\n/bug text — report a bug\n/id — your id\n/mute — no reminders or friend messages (duel turns still come)\n/muteall — no messages at all, duels too\n/unmute — turn everything back on\n\n👥 Add me to a group: a challenge anyone can accept (/duel) and a chat leaderboard (/top).'
      : '/stats — статистика\n/top — топ-10\n/tours — турниры\n/promo КОД — активировать промокод\n/bug текст — сообщить о баге\n/id — твой id'
      + '\n/mute — не писать о серии и друзьях (о ходах в дуэлях — буду)\n/muteall — молчать обо всём, и о дуэлях\n/unmute — снова писать обо всём'
      + '\n\n⚔️ Позвать друга на дуэль: в чате с ним напиши @' + (username || 'бот') + ', нажми пробел и выбери карточку.'
      + ' На ход — сутки; другой срок: @' + (username || 'бот') + ' 10м, 1ч или 3д.'
      + '\n👥 Добавь меня в группу: вызов, который примет любой (/duel), и таблица чата (/top).')
      + (admin ? `\n\n${ADMIN_HELP}` : ''), withGroupButton(playAndInvite(en), en)),
    // Жалоба: текст после /bug — админу (server/reports.mjs)
    '/bug': ({ chat, me, en, args }) => {
      if (!reports) return undefined;
      if (!args.length) return send(chat, en ? 'Describe the bug: /bug what happened' : 'Опиши, что случилось: /bug текст');
      const r = reports.bug({ text: args.join(' '), screen: 'бот' }, me);
      return send(chat, r.ok ? (en ? '🐞 Thanks! The developer got it.' : '🐞 Спасибо! Разработчик уже получил.') : `❌ ${r.error}`);
    },
    '/promo': ({ chat, me, en, args }) => {
      if (!promos) return undefined;
      if (!args[0]) return send(chat, en ? 'Usage: /promo CODE' : 'Напиши так: /promo КОД', play(en));
      const r = promos.redeem(me.id, args[0]);
      if (!r.ok) return send(chat, `❌ ${r.error}`, play(en));
      // Состав подарка — по-русски и в английском ответе: известная недоработка
      const got = [r.boxes && `коробок: ${r.boxes}`, r.coins && `монет: ${r.coins}`, r.skin && `скин «${SKIN_NAMES[r.skin] ?? PROMO_SKIN_NAMES[r.skin] ?? r.skin}»`].filter(Boolean).join(', ');
      return send(chat, en ? `🎁 Code activated: ${got}. Open the game — it's already there.`
        : `🎁 Промокод активирован: ${got}. Открой игру — всё уже там.`, play(en));
    },
    // Два выключателя (player.remind, player.turn_msgs): /mute — серия,
    // «друг обогнал», вызовы друзей, соперники, анонсы; «твой ход» в дуэлях
    // остаётся (без него проигрывают по времени). /muteall — и дуэли тоже
    '/mute': ({ chat, me, en }) => {
      analytics?.setRemind(me.id, false, true);
      return send(chat, en ? "OK, no more streak reminders or friend messages. I'll still tell you when it's your turn in a duel.\n/muteall — no duel messages either · /unmute — turn everything back on"
        : 'Хорошо, больше не пишу о серии и друзьях. Когда в дуэли твой ход — напишу.\n/muteall — молчать и о дуэлях · /unmute — вернуть всё');
    },
    '/muteall': ({ chat, me, en }) => {
      analytics?.setRemind(me.id, false, false);
      return send(chat, en ? 'OK, I won\'t write on my own at all: no reminders, no friend or duel messages. /unmute — turn everything back on.'
        : 'Хорошо, больше не пишу сам совсем: ни о серии, ни о друзьях, ни о дуэлях. /unmute — вернуть всё.');
    },
    '/unmute': ({ chat, me, en }) => {
      analytics?.setRemind(me.id, true, true);
      return send(chat, en ? "I'll remind you in the evening if your daily streak is about to burn, tell you when a friend overtakes you and when it's your turn in a duel."
        : 'Буду напоминать вечером, если серия дней вот-вот сгорит, напишу, если друг тебя обгонит и когда в дуэли твой ход.');
    },
  };

  async function onCommand(msg) {
    const text = String(msg.text ?? '').trim();
    const [rawCmd, ...args] = text.split(/\s+/);
    const cmd = rawCmd.replace(/@.*$/, '').toLowerCase();
    const chat = msg.chat.id;
    const me = players.upsertTg(msg.from);
    const admin = players.isAdmin(me);
    const en = enOf(msg.from);
    if (Object.hasOwn(USER_COMMANDS, cmd)) {
      const r = USER_COMMANDS[cmd]({ chat, me, en, args, admin, from: msg.from });
      if (r !== undefined) return r;
    }
    if (!admin) return send(chat, en ? "I don't know that command. /help — what I can do." : 'Не знаю такой команды. /help — что я умею.', play(en));
    return adminCommand(cmd, args, { chat, me });
  }

  // ------------------------------------------------------------- вебхук

  /** Одно обновление Telegram. Ошибка — в лог, наружу не бросается. */
  async function handleUpdate(update) {
    try {
      if (update.pre_checkout_query) return await payments.onPreCheckout(update.pre_checkout_query);
      if (update.inline_query) return await inline.onInline(update.inline_query);
      // Группы: бота добавили/выгнали, кнопки карточек, команды в чате
      if (update.my_chat_member) return await groupBot.onMyChatMember(update.my_chat_member);
      if (/^login:(\d\d|no|undo):/.test(update.callback_query?.data ?? '')) return await onLoginButton(update.callback_query);
      if (update.callback_query) return await groupBot.onCallback(update.callback_query);
      const msg = update.message;
      if (msg?.chat?.type === 'group' || msg?.chat?.type === 'supergroup') return await groupBot.onMessage(msg);
      if (!msg?.from || msg.chat?.type !== 'private') return null;
      // Написал сам (команда, текст, оплата) — значит, бот снова может ему
      // писать: отметка «заблокировал» снимается раньше ответа (server/tgapi.mjs)
      players.setBlocked(msg.from.id, false);
      if (msg.successful_payment) return await payments.onPaid(msg);
      if (typeof msg.text === 'string' && msg.text.startsWith('/')) return await onCommand(msg);
      if (typeof msg.text === 'string') {
        const en = enOf(msg.from);
        return await send(msg.chat.id, en ? 'Tap «Play» 👇' : 'Жми «Играть» 👇', play(en));
      }
    } catch (e) {
      log.error?.('[bot] обновление не обработано', e);
    }
    return null;
  }

  // -------------------------------------------------------- напоминания

  let reminding = false;
  /**
   * Вечернее напоминание о серии. Зовётся раз в полминуты; кому писать,
   * решает analytics (вчера был, сегодня нет, не отписался, сегодня ещё не
   * напоминали). Отметка ставится и при неудаче — одна попытка в день.
   * @returns {Promise<number>} сколько сообщений ушло
   */
  async function remind() {
    if (!api.enabled || !analytics || reminding) return 0;
    reminding = true;
    let sent = 0;
    try {
      for (const p of analytics.remindDue()) {
        analytics.markReminded(p.id);
        const n = p.last_streak;
        const en = enOfPlayer(p);
        const ok = await send(p.tg_id, en
          ? `🔥 Your ${n}-day streak burns out at midnight.\nDrop in: the daily bonus and new tasks are waiting.\n\n/mute — no reminders`
          : `🔥 Серия ${n} ${daysWord(n)} подряд сгорит в полночь.\n`
          + 'Загляни: бонус дня и новые задания уже ждут.\n\n/mute — не напоминать', play(en));
        if (ok) sent++;
      }
    } finally {
      reminding = false;
    }
    return sent;
  }

  /**
   * Настроить бота при старте: вебхук, кнопка меню, команды (у админов —
   * свои, руками, как ADMIN_HELP), описания RU/EN.
   * @returns {Promise<boolean>} true — настроено; false — Telegram недоступен, стоит повторить позже
   */
  async function setup({ secret }) {
    if (!api.enabled) return true;
    const me = await api.call('getMe');
    if (!me) { log.warn?.('[bot] Telegram недоступен — настрою позже'); return false; }
    username = me.username ?? '';
    if (!publicUrl) {
      log.warn?.('[bot] PUBLIC_URL не задан — вебхук и кнопка меню не настроены');
      return true;
    }
    const hooked = await api.call('setWebhook', {
      url: `${publicUrl.replace(/\/+$/, '')}/api/bot/webhook`, secret_token: secret,
      allowed_updates: ['message', 'pre_checkout_query', 'inline_query', 'my_chat_member', 'callback_query'], drop_pending_updates: false,
    });
    await api.call('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Играть', web_app: { url: appUrl() } } });
    const base = [
      { command: 'start', description: 'Играть' },
      { command: 'stats', description: 'Моя статистика' },
      { command: 'top', description: 'Топ-10 по рейтингу' },
      { command: 'tours', description: 'Турниры' },
      { command: 'mute', description: 'Не писать о серии и друзьях' },
      { command: 'muteall', description: 'Не писать совсем, и о дуэлях' },
      { command: 'bug', description: 'Сообщить о баге' },
    ];
    await api.call('setMyCommands', { commands: base });
    // В группах — свои команды (bot/groups.mjs)
    await api.call('setMyCommands', { scope: { type: 'all_group_chats' }, commands: [
      { command: 'duel', description: 'Кто на дуэль? Вызов, который примет любой' },
      { command: 'top', description: 'Лучший стрелок чата и сундук недели' },
      { command: 'help', description: 'Как играть в чате' }] });
    await api.call('setMyCommands', { scope: { type: 'all_group_chats' }, language_code: 'en', commands: [
      { command: 'duel', description: 'Who wants a duel? Anyone can accept' },
      { command: 'top', description: 'Best shooter of the chat and the weekly chest' },
      { command: 'help', description: 'How to play in the chat' }] });
    await api.call('setMyCommands', {
      language_code: 'en',
      commands: [
        { command: 'start', description: 'Play' },
        { command: 'stats', description: 'My stats' },
        { command: 'top', description: 'Top 10 by rating' },
        { command: 'tours', description: 'Tournaments' },
        { command: 'mute', description: 'No reminders or friend messages' },
        { command: 'muteall', description: 'No messages at all, duels too' },
        { command: 'bug', description: 'Report a bug' },
      ],
    });
    // Описание бота: видно до нажатия «Старт» и в каталогах
    for (const [lang, d] of Object.entries(DESCRIPTIONS)) {
      await api.call('setMyDescription', { description: d.long, ...(lang ? { language_code: lang } : {}) });
      await api.call('setMyShortDescription', { short_description: d.short, ...(lang ? { language_code: lang } : {}) });
    }
    for (const id of adminIds) {
      await api.call('setMyCommands', {
        scope: { type: 'chat', chat_id: id },
        commands: [...base,
          { command: 'newtour', description: 'Новый турнир' },
          { command: 'starttour', description: 'Начать турнир' },
          { command: 'canceltour', description: 'Отменить турнир' },
          { command: 'settle', description: 'Решить спорный матч' },
          { command: 'metrics', description: 'Статистика игры' },
          { command: 'growth', description: 'Рост: источники, когорты, дуэли' },
          { command: 'boot', description: 'Запуски: где застревают' },
          { command: 'errors', description: 'Ошибки и жалобы' },
          { command: 'season', description: 'Сезон: сводка' }],
      });
    }
    if (!hooked) { log.warn?.('[bot] вебхук не поставлен — повторю позже'); return false; }
    log.log?.(`[bot] @${username}: вебхук ${publicUrl.replace(/\/+$/, '')}/api/bot/webhook`);
    return true;
  }

  return {
    handleUpdate, setup, notify, sendClip, notifyAdmins, remind, inviteDuel, payTick: payments.tick,
    refund: payments.refund, prepareChallenge: inline.prepareChallenge, knockRoom: rooms.knockRoom,
    claimParty: rooms.claimParty, roomHostOf: rooms.hostOf,
    groupChat: groupBot,
    get username() { return username; },
  };
}
