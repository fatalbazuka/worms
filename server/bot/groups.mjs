/**
 * Бот в групповых чатах: приветствие, команды /duel /top /help, кнопки
 * («Кто на дуэль?», «Таблица чата»), карточки вызовов, итоги дуэлей и
 * таблица «Лучший стрелок чата». Правила и учёт — server/groups.mjs; здесь —
 * тексты (RU/EN по языку того, кто добавил бота) и отправка в пределах
 * лимитов Telegram.
 *
 * Обновления (bot.handleUpdate отдаёт сюда, если чат — group/supergroup):
 *   my_chat_member — бота добавили (приветствие), сделали админом (можно
 *     закреплять), выгнали (groups.left: молчим);
 *   message — команды (/duel [срок], /top, /help; /start молча — приветствие уже было),
 *     migrate_to_chat_id (группа стала супергруппой); остальное молча мимо;
 *   callback_query с data «g:…» — кнопки карточек (g:duel, g:top). Чужое
 *     нажатие на свою карточку не нужно: принять вызов — ссылка в игру
 *     (startapp=duel_КОД), автор открывает свою и видит «первым ходит принявший».
 *
 * Лимиты (core.telegram.org/bots/faq): в группу не больше 20 сообщений в
 * минуту, в один чат — около одного в секунду. Каждый вызов в группу
 * (отправка, правка, закреп) идёт через limiter: между вызовами в один чат
 * не меньше gapMs, за минуту — не больше perMin (18, с запасом). Ответ на
 * команду, которому пришлось бы ждать дольше секунды-двух, не шлётся —
 * спамить командой бесполезно. Работа по событиям (итоги, карточки,
 * таблица) лежит в базе (groups.work) и уходит в pump: событие дуэли зовёт
 * pump(chat, {full: false}) — только правка карточки вызова; остальное —
 * по часам (groups.tick раз в полминуты): итоги всех дуэлей, накопившихся
 * к этому моменту, — одним сообщением и не чаще RESULTS_GAP; таблица —
 * правкой одной карточки не чаще BOARD_EDIT_GAP; 429 — пауза на retry_after.
 *
 * Эфемерные сообщения в группах (Bot API 10.2–10.4: ephemeral_message_parameters)
 * не используются: Telegram не обещает доставку («not guaranteed … especially if
 * they are offline»), а «твой ход» должен дойти — он, как и раньше, в личку.
 *
 * Подводные камни: web_app-кнопки в группах запрещены — только url (t.me/бот/игра?startapp=…)
 * и callback; бот без прав админа не закрепляет (can_pin из my_chat_member) —
 * карточка просто остаётся сообщением; ссылка «Открыть дуэль» — startapp=dl_<id>
 * (src/platform/telegram.js startDuelId).
 */
import { DAY_MS, parseTurnTime, turnTime } from '../lib/duelTime.js';
import { cardState, CHEST_MIN_PLAYERS, PAIR_CAP } from '../groups.mjs';

/** Правка таблицы чата — не чаще (событий может быть много подряд). */
export const BOARD_EDIT_GAP = 60_000;
/** Ответ «таблица — выше» на /top — не чаще. */
const POINTER_GAP = 10 * 60_000;
/** Сообщение с итогами в чат — не чаще: всё, что доиграли за это время, склеивается в одно. */
export const RESULTS_GAP = 60_000;
/** Сколько итогов в одном сообщении (остальные — «и ещё N»). */
const RESULTS_MAX = 12;
const EN_TURN = { 600000: '10 minutes', 3600000: '1 hour', 86400000: '24 hours', 259200000: '3 days' };

/**
 * Лимит на чат: между вызовами не меньше gapMs, за минуту не больше perMin,
 * после 429 — пауза. clock — настоящие часы (лимиты Telegram — по ним).
 */
export function createChatLimiter({ gapMs = 1100, perMin = 18, clock = Date.now } = {}) {
  const hist = new Map();
  const cool = new Map();
  return {
    /** Через сколько мс можно слать в чат. */
    delay(chat) {
      const t = clock();
      const h = (hist.get(chat) ?? []).filter((x) => t - x < 60_000);
      hist.set(chat, h);
      let d = Math.max(0, (cool.get(chat) ?? 0) - t);
      if (h.length) d = Math.max(d, gapMs - (t - h[h.length - 1]));
      if (h.length >= perMin) d = Math.max(d, h[h.length - perMin] + 60_000 - t);
      return d;
    },
    take(chat) {
      const h = hist.get(chat) ?? [];
      h.push(clock());
      hist.set(chat, h);
      if (hist.size > 5000) for (const [k, v] of hist) if (!v.length || clock() - v[v.length - 1] > 60_000) hist.delete(k);
    },
    cooldown(chat, ms) { cool.set(chat, clock() + ms); },
  };
}

/** Отказ groups.challenge по-английски (тексты отказов в модулях — русские). */
const enError = (e) => (/дуэлей уже/.test(e) ? 'you already have 5 duels — finish one first'
  : /слишком много/.test(e) ? 'too many duels this hour' : /заблокирован/.test(e) ? 'account blocked' : "can't post a challenge right now");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isGroup = (chat) => chat?.type === 'group' || chat?.type === 'supergroup';
const enOf = (from) => {
  const c = String(from?.language_code ?? '');
  return c !== '' && !/^(ru|uk|be|kk|ky|uz|tg|tt|ba|hy|az|ka|mn)\b/i.test(c);
};

/**
 * @param {object} o
 * @param {{request: Function, enabled: boolean}} o.api server/tgapi.mjs
 * @param {() => object|null} o.groups геттер server/groups.mjs (заводится позже бота)
 * @param {() => string} o.username имя бота (после setup)
 */
export function createGroupBot({ api, groups, players, username, appName = '', tz = 'Europe/Moscow', log = console,
  gapMs = 1100, perMin = 18, clock = Date.now, now = () => Date.now() }) {
  const limiter = createChatLimiter({ gapMs, perMin, clock });
  /** Очередь на чат: вызовы в один чат идут строго по одному. */
  const chains = new Map();

  function startLink(param = '') {
    const bot = username();
    if (!bot) return '';
    const base = appName ? `https://t.me/${bot}/${appName}` : `https://t.me/${bot}`;
    return param ? `${base}?startapp=${encodeURIComponent(param)}` : base;
  }

  /**
   * Вызов Bot API в группу через лимит. maxWait — сколько готовы ждать
   * очереди (больше — не шлём: {ok:false, limited:true}). 403 — бота нет в
   * чате: groups.left; 429 — пауза; группа стала супергруппой — migrate.
   */
  function out(chat, method, params, { maxWait = 3000 } = {}) {
    const prev = chains.get(chat) ?? Promise.resolve();
    const run = prev.catch(() => {}).then(async () => {
      const wait = limiter.delay(chat);
      if (wait > maxWait) return { ok: false, limited: true };
      if (wait > 0) await sleep(wait);
      limiter.take(chat);
      const r = await api.request(method, { chat_id: chat, ...params });
      if (!r.ok) {
        const retry = Number(r.parameters?.retry_after);
        if (r.error_code === 429) limiter.cooldown(chat, (Number.isFinite(retry) ? retry : 30) * 1000);
        else if (r.error_code === 403) groups()?.left(chat);
        else if (r.parameters?.migrate_to_chat_id) groups()?.migrate(chat, r.parameters.migrate_to_chat_id);
      }
      return r;
    });
    chains.set(chat, run);
    run.finally(() => { if (chains.get(chat) === run) chains.delete(chat); });
    return run;
  }

  const nameOf = (id) => players.byId(id)?.name ?? '?';
  const perText = (ms, en) => (en ? EN_TURN[turnTime(ms).ms] : turnTime(ms).text);
  const fmtDay = (ms, en) => new Intl.DateTimeFormat(en ? 'en-GB' : 'ru-RU', { timeZone: tz, day: 'numeric', month: 'short' }).format(new Date(ms));
  const kb = (rows) => ({ inline_keyboard: rows.filter((r) => r.length) });
  const urlBtn = (text, url) => (url ? [{ text, url }] : []);
  const duelBtn = (en) => ({ text: en ? '⚔️ Who wants a duel?' : '⚔️ Кто на дуэль?', callback_data: 'g:duel' });
  const topBtn = (en) => ({ text: en ? '🏆 Chat leaderboard' : '🏆 Таблица чата', callback_data: 'g:top' });

  // ------------------------------------------------------------- тексты

  function helpText(en, hello = false) {
    if (en) {
      return [hello ? '👋 Hi! I am the Smiles bot — smiley artillery. The whole chat can play here:' : '⚔️ Smiles in this chat:',
        '⚔️ Chat challenge — /duel or the button below: anyone here can accept it. Take turns whenever it suits you (24 hours per move; /duel 1h is quicker).',
        '🏆 Chat leaderboard — /top: the best shooter of the week and the shared chest. At the end of the week everyone who played gets a reward.',
        '«Your move» goes to private messages; only results are posted here.'].join('\n');
    }
    return [hello ? '👋 Привет! Я бот Smiles — артиллерия смайликов. Здесь можно играть всем чатом:' : '⚔️ Smiles в этом чате:',
      '⚔️ Вызов в чате — /duel или кнопка ниже: примет любой из вас. Ходите по очереди, когда удобно (на ход сутки; /duel 1ч — быстрее).',
      '🏆 Таблица чата — /top: лучший стрелок недели и общий сундук. По итогам недели награда всем, кто играл.',
      '«Твой ход» пишу в личку, сюда — только итоги.'].join('\n');
  }

  /** Строка итога: победитель первым, «1:0». */
  function resultLine(d, en) {
    const a = nameOf(d.p1), b = nameOf(d.p2);
    if (!d.winner) return en ? `🤝 ${a} — ${b}, draw` : `🤝 ${a} — ${b}, ничья`;
    const w = d.winner === d.p1 ? a : b, l = d.winner === d.p1 ? b : a;
    const why = d.reason === 'resign' ? (en ? ' · opponent resigned' : ' · соперник сдался')
      : d.reason === 'timeout' ? (en ? ' · opponent ran out of time' : ' · у соперника вышло время') : '';
    return `🏆 ${w} — ${l} 1:0${why}`;
  }

  /** Карточка вызова в состоянии state (groups.cardState). */
  function cardText(d, state, en) {
    const per = perText(d.turn_ms ?? DAY_MS, en);
    // До принятия автор — p1; принявший становится p1, автор — p2 (duels.joinFirst)
    if (state === 'open') {
      const quick = (d.turn_ms ?? DAY_MS) < DAY_MS;
      return {
        text: en ? `⚔️ ${nameOf(d.p1)} is up for a duel — who accepts?\nAnyone in the chat can. ${per} per move, the one who accepts moves first.${quick ? ' A quick duel: be ready to play now.' : ' Take turns whenever it suits you.'}`
          : `⚔️ ${nameOf(d.p1)} вызывает на дуэль — кто примет?\nПримет любой из чата. На ход ${per}, первым ходит принявший.${quick ? ' Быстрая дуэль — играть сейчас.' : ' Ходите по очереди, когда удобно.'}`,
        markup: kb([urlBtn(en ? '⚔️ Accept the challenge' : '⚔️ Принять вызов', d.code ? startLink(`duel_${d.code}`) : '')]),
      };
    }
    if (state === 'active') {
      const bot = username();
      return {
        text: en ? `⚔️ Duel: ${nameOf(d.p1)} vs ${nameOf(d.p2)}\n${per} per move. The bot says «your move» in private messages${bot ? ` — start @${bot} if you haven't yet` : ''}.`
          : `⚔️ Дуэль: ${nameOf(d.p1)} — ${nameOf(d.p2)}\nНа ход ${per}. «Твой ход» бот пишет в личку${bot ? ` — если ещё не писал, открой @${bot}` : ''}.`,
        markup: kb([urlBtn(en ? '🎮 Open the duel' : '🎮 Открыть дуэль', startLink(`dl_${d.id}`))]),
      };
    }
    if (state === 'done') {
      return { text: `${resultLine(d, en)}\n${en ? 'Duel over. Next one?' : 'Дуэль окончена. Ещё?'}`, markup: kb([[duelBtn(en)]]) };
    }
    return {
      text: d.p2
        ? (en ? `Duel ${nameOf(d.p1)} — ${nameOf(d.p2)} was cancelled: the first move wasn't made in time.`
          : `Дуэль ${nameOf(d.p1)} — ${nameOf(d.p2)} отменена: первый ход не сделан вовремя.`)
        : (en ? `${nameOf(d.p1)}'s challenge was cancelled.` : `Вызов ${nameOf(d.p1)} отменён.`),
      markup: kb([[duelBtn(en)]]),
    };
  }

  function boardText(g, t, en) {
    const medal = (i) => ['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`;
    const title = g.title ? ` «${g.title}»` : '';
    const lines = [en ? `🎯 Best shooter of the chat${title}` : `🎯 Лучший стрелок чата${title}`];
    lines.push(en ? `Week from ${fmtDay(t.from, true)} — wins:` : `Неделя с ${fmtDay(t.from, false)} — победы:`);
    if (t.week.length) for (const [i, r] of t.week.entries()) lines.push(`${medal(i)} ${r.name} — ${r.wins}`);
    else lines.push(en ? 'No wins this week yet — throw a challenge: /duel' : 'Побед на этой неделе пока нет — брось вызов: /duel');
    if (t.all.length) {
      lines.push('', `${en ? 'All time' : 'За всё время'}: ${t.all.slice(0, 5).map((r) => `${r.name} ${r.wins}`).join(' · ')}`);
    }
    const c = t.chest;
    const bar = '▰'.repeat(Math.min(10, c.level * 2)) + '▱'.repeat(Math.max(0, 10 - c.level * 2));
    lines.push('');
    lines.push(en ? `📦 Chat chest: level ${c.level} · ${c.wins} wins` : `📦 Сундук чата: уровень ${c.level} · побед ${c.wins}`);
    lines.push(`${bar}${c.next != null ? (en ? ` ${c.next} more to level ${c.nextLevel}` : ` до ${c.nextLevel}-го уровня ещё ${c.next}`) : (en ? ' max!' : ' максимум!')}`);
    const reward = c.level ? (en ? `${c.coins} coins${c.boxes ? ` + ${c.boxes} box${c.boxes > 1 ? 'es' : ''}` : ''}`
      : `${c.coins} монет${c.boxes ? ` и коробок: ${c.boxes}` : ''}`) : '';
    if (en) {
      lines.push(`On Monday — to everyone who played from the chat (${c.players} now, ${CHEST_MIN_PLAYERS} needed)${reward ? `: ${reward}` : ''}.`);
      lines.push('', `⚔️ /duel — a challenge anyone here can accept. One pair counts up to ${PAIR_CAP} wins a week.`);
    } else {
      lines.push(`В понедельник — каждому, кто сыграл из чата (сейчас ${c.players}, нужно ${CHEST_MIN_PLAYERS})${reward ? `: ${reward}` : ''}.`);
      lines.push('', `⚔️ /duel — вызов, примет любой из чата. Одна пара — до ${PAIR_CAP} побед в зачёт за неделю.`);
    }
    return lines.join('\n');
  }
  // gr_top — метка «пришёл из группы» (analytics.sourceOf); игра её не разбирает, просто открывается
  const boardMarkup = (en) => kb([[duelBtn(en)], urlBtn(en ? '🎮 Play' : '🎮 Играть', startLink('gr_top'))]);

  function chestText(c, en) {
    const week = `${fmtDay(c.week, en)} – ${fmtDay(c.week + 6 * DAY_MS, en)}`;
    if (c.coins || c.boxes) {
      const what = en ? `${c.coins} coins${c.boxes ? ` and ${c.boxes} skin box${c.boxes > 1 ? 'es' : ''}` : ''}`
        : `${c.coins} монет${c.boxes ? ` и ${c.boxes === 1 ? 'коробка' : `коробки (${c.boxes})`} со скином` : ''}`;
      return en ? `📦 Chat chest for the week (${week}): level ${c.level}, ${c.wins} wins.\nEach of the ${c.players} players gets ${what}. Open the game — it's already there.\nA new week has begun: /duel`
        : `📦 Сундук чата за неделю (${week}): уровень ${c.level}, побед ${c.wins}.\nКаждому из ${c.players} сыгравших — ${what}. Открой игру — всё уже там.\nНовая неделя началась: /duel`;
    }
    const why = c.players < CHEST_MIN_PLAYERS
      ? (en ? `at least ${CHEST_MIN_PLAYERS} players are needed, ${c.players} played` : `нужно хотя бы ${CHEST_MIN_PLAYERS} игрока, играли ${c.players}`)
      : (en ? `${c.wins} wins is not enough for level 1` : `побед ${c.wins} — мало для 1-го уровня`);
    return en ? `📦 The chat chest for the week (${week}) didn't open: ${why}.\nA new week has begun — /duel`
      : `📦 Сундук чата за неделю (${week}) не открылся: ${why}.\nНовая неделя началась — /duel`;
  }

  // ------------------------------------------------------- действия в чате

  const enOfGroup = (chat) => groups()?.byId(chat)?.lang === 'en';

  /** Вызов в чате от from: карточка (или ответ, что свой вызов уже висит). */
  async function postChallenge(chat, from, turnMs, { viaButton = null } = {}) {
    const gs = groups();
    const en = enOfGroup(chat.id);
    const r = gs.challenge(from, chat, turnMs);
    if (r.error) {
      if (viaButton) return answer(viaButton, `❌ ${enOf(from) ? enError(r.error) : r.error}`, true);
      return out(chat.id, 'sendMessage', { text: `❌ ${en ? enError(r.error) : r.error}` }, { maxWait: 1500 });
    }
    const d = r.duel;
    if (r.existing && d.chat_msg) {
      if (viaButton) return answer(viaButton, enOf(from) ? 'Your challenge is already in the chat ⬆️' : 'Твой вызов уже висит в чате ⬆️', true);
      return out(chat.id, 'sendMessage', {
        text: en ? '⬆️ Your challenge is already here — waiting for someone to accept.' : '⬆️ Твой вызов уже здесь — ждём, кто примет.',
        reply_parameters: { message_id: d.chat_msg, allow_sending_without_reply: true },
      }, { maxWait: 1500 });
    }
    if (viaButton) answer(viaButton, enOf(from) ? 'Challenge posted!' : 'Вызов в чате!');
    const card = cardText(d, 'open', en);
    const sent = await out(chat.id, 'sendMessage', { text: card.text, reply_markup: card.markup }, { maxWait: 5000 });
    if (sent.ok) gs.cardSent(d.id, sent.result.message_id, 'open');
    return sent;
  }

  function answer(cq, text, alert = false) {
    return api.request('answerCallbackQuery', { callback_query_id: cq.id, text: String(text).slice(0, 190), show_alert: alert });
  }

  /**
   * Таблица чата: одна карточка на неделю — правится; новой недели (или
   * карточки нет) — новое сообщение, закреп, если бот может. pointer — на
   * /top ответить ссылкой на карточку (не чаще POINTER_GAP). Пока карточка
   * чата отправляется, второй вызов ждёт тот же ответ — иначе пачка /top
   * разом завела бы несколько карточек.
   */
  const boarding = new Map();
  function showBoard(chat, opts = {}) {
    const running = boarding.get(chat);
    if (running) return running;
    const p = showBoardNow(chat, opts).finally(() => boarding.delete(chat));
    boarding.set(chat, p);
    return p;
  }

  async function showBoardNow(chat, { pointer = false, maxWait = 3000 } = {}) {
    const gs = groups();
    const g = gs.byId(chat);
    if (!g || g.left_at) return null;
    const en = g.lang === 'en';
    const t = gs.table(chat);
    const text = boardText(g, t, en);
    if (g.board_msg && g.board_week === t.from) {
      const r = await out(chat, 'editMessageText', { message_id: g.board_msg, text, reply_markup: boardMarkup(en) }, { maxWait });
      if (r.limited) return r;
      const gone = !r.ok && /not found|can't be edited|message_id_invalid/i.test(r.description ?? '');
      if (r.ok || /not modified/i.test(r.description ?? '')) {
        gs.work.boardEdited(chat);
        if (pointer && (!g.pointer_at || now() - g.pointer_at > POINTER_GAP)) {
          gs.work.pointed(chat);
          await out(chat, 'sendMessage', {
            text: en ? '🏆 The chat leaderboard is here ⬆️ (updated)' : '🏆 Таблица чата — здесь ⬆️ (обновил)',
            reply_parameters: { message_id: g.board_msg, allow_sending_without_reply: true },
          }, { maxWait });
        }
        return r;
      }
      if (!gone) return r;
    }
    const sent = await out(chat, 'sendMessage', { text, reply_markup: boardMarkup(en) }, { maxWait });
    if (!sent.ok) {
      // Telegram отказал насовсем (нет права писать) — не пробовать каждые полминуты
      if (!later(sent)) gs.work.boardEdited(chat);
      return sent;
    }
    gs.work.boardSent(chat, sent.result.message_id, t.from);
    if (g.can_pin) {
      await out(chat, 'pinChatMessage', { message_id: sent.result.message_id, disable_notification: true }, { maxWait: 5000 })
        .then((p) => { if (!p.ok && !p.limited) gs.setCanPin(chat, false); });
    }
    return sent;
  }

  const pumping = new Map();
  const lastResults = new Map();
  /**
   * Всё, что ждёт отправки в чат (groups.work): карточки вызовов, а при
   * full — ещё итоги одним сообщением, сундук, таблица. Упёрлись в лимит —
   * остальное дождётся следующего раза (tick раз в полминуты). Один pump на
   * чат: позвали, пока он идёт, — пройдёт ещё раз.
   */
  function pump(chatId, { full = true } = {}) {
    const chat = Number(chatId);
    const running = pumping.get(chat);
    if (running) { running.again = true; running.full ||= full; return running.promise; }
    const state = { again: false, full, promise: null };
    state.promise = (async () => {
      try {
        do {
          state.again = false;
          const f = state.full;
          state.full = false;
          await pumpOnce(chat, f);
        } while (state.again);
      } finally {
        pumping.delete(chat);
      }
    })();
    pumping.set(chat, state);
    return state.promise;
  }

  /** Не вышло сейчас (лимит, 429, сеть, бота нет) — попробуем в следующий раз; иначе (400) — не повторять. */
  const later = (r) => r.limited || (!r.ok && [0, 403, 429].includes(r.error_code));

  async function pumpOnce(chat, full = true) {
    const gs = groups();
    const g = gs?.byId(chat);
    if (!g || g.left_at || !api.enabled) return;
    const en = g.lang === 'en';
    const w = gs.work;
    // 1. Карточки вызовов: приняли, доиграли, отменили
    for (const d of w.cards(chat)) {
      const state = cardState(d);
      const card = cardText(d, state, en);
      const r = await out(chat, 'editMessageText', { message_id: d.chat_msg, text: card.text, reply_markup: card.markup });
      if (later(r)) return;
      // Не изменилось, сообщение удалили, нельзя править — всё равно отмечаем: не долбимся
      gs.cardShown(d.id, state);
    }
    if (!full) return;
    // 2. Итоги — всё накопившееся одним сообщением, не чаще RESULTS_GAP
    const rows = clock() - (lastResults.get(chat) ?? -Infinity) >= RESULTS_GAP ? w.results(chat) : [];
    if (rows.length) {
      const shown = rows.slice(0, RESULTS_MAX);
      const more = rows.length - shown.length;
      const text = [en ? '⚔️ Chat duels — results:' : '⚔️ Дуэли чата — итоги:', ...shown.map((d) => resultLine(d, en)),
        ...(more > 0 ? [en ? `…and ${more} more` : `…и ещё ${more}`] : []), en ? '/top — chat leaderboard' : '/top — таблица чата'].join('\n');
      const r = await out(chat, 'sendMessage', { text, disable_notification: true });
      if (later(r)) return;
      lastResults.set(chat, clock());
      if (lastResults.size > 5000) lastResults.clear();
      w.markPosted(rows.map((d) => d.id));
    }
    // 3. Сундук прошлой недели — без звука: неделя кончается в полночь
    for (const c of w.chests(chat)) {
      const r = await out(chat, 'sendMessage', { text: chestText(c, en), disable_notification: true });
      if (later(r)) return;
      w.chestPosted(chat, c.week);
    }
    // 4. Таблица: изменилась — поправить (не чаще BOARD_EDIT_GAP); после
    // первого итога в чате карточки ещё нет — появится
    const fresh = gs.byId(chat);
    // Пока шли отправки, группа могла стать супергруппой (migrate: у неё
    // новый chat_id, по старому записи нет) — таблицу пошлёт pump по новому
    if (!fresh) return;
    if (fresh.board_dirty && (!fresh.board_msg || fresh.board_week !== gs.weekStart() || !fresh.board_at
      || now() - fresh.board_at >= BOARD_EDIT_GAP)) {
      await showBoard(chat);
    }
  }

  // ------------------------------------------------------------ обновления

  /** Бота добавили, повысили, выгнали. */
  async function onMyChatMember(u) {
    const chat = u.chat;
    if (!isGroup(chat)) return null;
    const gs = groups();
    if (!gs) return null;
    const st = u.new_chat_member?.status;
    const was = u.old_chat_member?.status;
    if (st === 'left' || st === 'kicked') { gs.left(chat.id); return null; }
    if (st !== 'member' && st !== 'administrator' && st !== 'restricted') return null;
    const canPin = st === 'administrator' && u.new_chat_member?.can_pin_messages !== false;
    const fresh = !gs.byId(chat.id) || gs.byId(chat.id).left_at || was === 'left' || was === 'kicked' || !was;
    const by = u.from && !u.from.is_bot ? (players.byTg(Number(u.from.id))?.id ?? null) : null;
    gs.register(chat, { by, lang: fresh ? (enOf(u.from) ? 'en' : 'ru') : null, canPin });
    if (!fresh) return null;
    const en = enOf(u.from);
    return out(chat.id, 'sendMessage', { text: helpText(en, true), reply_markup: kb([[duelBtn(en)], [topBtn(en)]]) }, { maxWait: 5000 });
  }

  /** Сообщение в группе: команды боту и смена id чата. */
  async function onMessage(msg) {
    const chat = msg.chat;
    const gs = groups();
    if (!gs || !isGroup(chat)) return null;
    if (msg.migrate_to_chat_id) { gs.migrate(chat.id, msg.migrate_to_chat_id); return null; }
    const text = typeof msg.text === 'string' ? msg.text.trim() : '';
    if (!text.startsWith('/') || !msg.from || msg.from.is_bot) return null;
    const [raw, ...args] = text.split(/\s+/);
    const [cmd0, to] = raw.split('@');
    const cmd = cmd0.toLowerCase();
    // Команда другому боту — не нам
    if (to && username() && to.toLowerCase() !== username().toLowerCase()) return null;
    // /start в группе не отвечаем: добавили по ссылке ?startgroup= — Telegram
    // шлёт «/start@бот» вслед за my_chat_member, а приветствие уже ушло
    if (!['/duel', '/top', '/help'].includes(cmd)) return null;
    gs.seen(chat);
    if (cmd === '/duel') return postChallenge(chat, msg.from, parseTurnTime(args.join(' ')) ?? DAY_MS);
    if (cmd === '/top') return showBoard(chat.id, { pointer: true, maxWait: 1500 });
    const en = enOfGroup(chat.id);
    return out(chat.id, 'sendMessage', { text: helpText(en), reply_markup: kb([[duelBtn(en)], [topBtn(en)]]) }, { maxWait: 1500 });
  }

  /** Кнопка в группе (data «g:…»). @returns null — не наша кнопка */
  async function onCallback(cq) {
    const data = String(cq.data ?? '');
    if (!data.startsWith('g:')) return null;
    const chat = cq.message?.chat;
    const gs = groups();
    if (!gs || !isGroup(chat)) return answer(cq, '');
    gs.seen(chat);
    if (data === 'g:duel') return postChallenge(chat, cq.from, DAY_MS, { viaButton: cq });
    if (data === 'g:top') {
      answer(cq, '');
      return showBoard(chat.id, { pointer: true, maxWait: 1500 });
    }
    return answer(cq, '');
  }

  return { onMyChatMember, onMessage, onCallback, pump, showBoard, limiter, texts: { helpText, cardText, boardText, chestText, resultLine } };
}
