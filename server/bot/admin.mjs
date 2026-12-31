/**
 * Команды бота для админа (Telegram ID в ADMIN_TG_IDS): турниры, возвраты,
 * промокоды, статистика, боты, сезоны, входы на сайт, разбор дуэли.
 * Справка — ADMIN_HELP (bot/texts.mjs). Не админ сюда не попадает: bot.mjs
 * отвечает ему «Не знаю такой команды».
 *
 * Аргументы почти не проверяются: пустой аргумент даёт NaN или '' и
 * ответ модуля «Не вышло: …» (undefined к SQL не привязать — его не
 * передавать). Тексты ответов проверяют тесты через вебхук.
 */
import { hashPassword, newPassword } from '../lib/accounts.js';
import { ADMIN_HELP } from './texts.mjs';
import { formatDuelLog } from './duellog.mjs';

/**
 * @param {object} o
 * @param {(chat, text, markup?) => Promise<any>} o.send ответ в чат
 * @param {(ms: number) => string} o.fmtTime время в поясе бота
 * @param {(token: string) => number|undefined} o.parseStart «20:00» или «+30» → мс
 * @param {() => object|null} o.simbots геттер (как и o.seasons): эти модули заводятся позже бота
 * @returns {(cmd: string, args: string[], ctx: {chat, me}) => Promise<any>}
 */
export function createAdminCommands({ db, players, tournaments, analytics, adminPanel, promos, bootlog, reports = null, battles = null, api = null, payments,
  simbots, seasons, publicUrl, send, playButton, fmtTime, parseStart }) {
  const q = {
    duel: db.prepare('select * from duel where id = ?'),
    lastDuel: db.prepare('select * from duel where p1 = ? or p2 = ? order by updated_at desc limit 1'),
    turns: db.prepare('select n, player_id, kind, cmds, state, hash, seen_hash from duel_turn where duel_id = ? order by n'),
  };
  const site = () => (publicUrl ? `\nСайт: ${publicUrl}` : '');

  /** Закрыть сезон и ответить админу (/finish season, /season end). */
  function finishSeason(chat, ss) {
    const r = ss.finish();
    return send(chat, r ? `🏁 Сезон ${r.season} закрыт, наград: ${r.rewarded}. Рейтинг всем — 1000.\n${ss.report()}` : 'Не вышло закрыть.');
  }

  const COMMANDS = {
    async '/newpromo'({ chat, args }) {
      if (!promos) return send(chat, 'промокоды недоступны');
      const o = { code: args[0] };
      for (const a of args.slice(1)) {
        const m = /^(коробок|boxes|монет|coins|скин|skin|раз|uses|дней|days)=(\S+)$/i.exec(a);
        if (!m) continue;
        const k = m[1].toLowerCase();
        if (k === 'коробок' || k === 'boxes') o.boxes = m[2];
        else if (k === 'монет' || k === 'coins') o.coins = m[2];
        else if (k === 'скин' || k === 'skin') o.skin = m[2];
        else if (k === 'раз' || k === 'uses') o.maxUses = m[2];
        else o.days = m[2];
      }
      // Без параметров — 3 коробки, как чаще всего и нужно
      if (o.boxes === undefined && o.coins === undefined && o.skin === undefined) o.boxes = 3;
      const r = promos.create(o);
      if (!r.ok) return send(chat, `Не вышло: ${r.error}`);
      const p = r.promo;
      return send(chat, `🎟 Промокод ${p.code.toUpperCase()}: `
        + [p.boxes && `коробок ${p.boxes}`, p.coins && `монет ${p.coins}`, p.skin && `скин ${p.skin}`].filter(Boolean).join(', ')
        + `${p.maxUses ? ` · до ${p.maxUses} активаций` : ' · без лимита'}${p.expiresAt ? ` · до ${fmtTime(p.expiresAt)}` : ''}.\n`
        + `Игрок вводит его в игре (Скины → Промокод) или пишет боту /promo ${p.code}`);
    },
    async '/duellog'({ chat, me, args }) {
      // Без номера — последняя дуэль самого админа
      const d = /^\d+$/.test(args[0] ?? '') ? q.duel.get(Number(args[0])) : q.lastDuel.get(me.id, me.id);
      if (!d) return send(chat, 'Нет такой дуэли. /duellog ID');
      return send(chat, formatDuelLog(d, q.turns.all(d.id), (id) => players.byId(id)?.name ?? '?'));
    },
    async '/promos'({ chat }) {
      if (!promos) return send(chat, 'промокоды недоступны');
      const list = promos.list();
      if (!list.length) return send(chat, 'Промокодов нет. /newpromo КОД коробок=3');
      return send(chat, ['🎟 Промокоды', ...list.slice(0, 30).map((p) => `${p.disabled ? '⛔' : '✅'} ${p.code.toUpperCase()} — `
        + [p.boxes && `${p.boxes} кор.`, p.coins && `${p.coins} мон.`, p.skin].filter(Boolean).join(', ')
        + ` · ${p.uses}${p.maxUses ? `/${p.maxUses}` : ''} акт.`)].join('\n'));
    },
    async '/delpromo'({ chat, args }) {
      if (!promos) return send(chat, 'промокоды недоступны');
      const r = promos.disable(args[0]);
      return send(chat, r.ok ? `Промокод ${String(args[0]).toUpperCase()} выключен.` : `Не вышло: ${r.error}`);
    },
    async '/admin'({ chat, me }) {
      // Одноразовая ссылка в админку на 10 минут; без адреса сайта — только справка
      if (!adminPanel || !publicUrl) return send(chat, ADMIN_HELP);
      const link = `${publicUrl.replace(/\/$/, '')}/admin/?key=${adminPanel.newKey(me.id)}`;
      return send(chat, `🔑 Админка — ссылка одноразовая, живёт 10 минут:\n${link}\n\n${ADMIN_HELP}`,
        { inline_keyboard: [[{ text: '🔑 Открыть админку', url: link }]] });
    },
    async '/newtour'({ chat, args }) {
      // /newtour 8 [20:00 | +30] [название…]: время — только сразу за размером
      const size = Number(args[0]);
      let startsAt = null;
      const rest = [];
      for (const a of args.slice(1)) {
        const at = parseStart(a);
        if (at !== undefined && startsAt === null && rest.length === 0) startsAt = at;
        else rest.push(a);
      }
      try {
        const t = tournaments.create({ name: rest.join(' '), size, startsAt });
        return send(chat, `Создан турнир #${t.id} «${t.name}» на ${t.size} мест`
          + `${startsAt ? `, старт ${fmtTime(startsAt)}` : ', старт — когда наберутся все или по /starttour'}`
          + '.', playButton('🏆 Открыть турнир', `?tour=${t.id}`));
      } catch (e) {
        return send(chat, `Не вышло: ${e.message}\n${ADMIN_HELP}`);
      }
    },
    async '/starttour'({ chat, args }) {
      const r = tournaments.start(Number(args[0]));
      return send(chat, r.ok ? `Турнир #${args[0]} начался.` : `Не вышло: ${r.error}`);
    },
    async '/canceltour'({ chat, args }) {
      const r = await tournaments.cancel(Number(args[0]));
      return send(chat, r.ok ? `Турнир #${args[0]} отменён.` : `Не вышло: ${r.error}`);
    },
    async '/settle'({ chat, args }) {
      const r = tournaments.settle(Number(args[0]), args[1]);
      return send(chat, r.ok ? `Матч ${args[0]}: победил ${r.winner}.` : `Не вышло: ${r.error}`);
    },
    async '/refund'({ chat, args }) {
      const ok = await payments.refund(args[0]);
      return send(chat, ok ? 'Возврат сделан.' : 'Не вышло: платежа нет или Telegram отказал.');
    },
    async '/metrics'({ chat }) {
      return send(chat, analytics ? analytics.report() : 'Статистика не подключена.');
    },
    async '/battles'({ chat, args }) {
      if (!battles || !api) return send(chat, 'Журнал боёв не подключён.');
      const days = Math.max(1, Math.min(60, Math.round(Number(args[0])) || 7));
      const f = battles.file(days);
      if (!f.count) return send(chat, `За ${days} дн. боёв в журнале нет.`);
      const ok = await api.sendFile(chat, f.name, f.data, f.caption);
      return ok ? null : send(chat, 'Файл не отправился — попробуй меньше дней: /battles 3');
    },
    async '/growth'({ chat }) {
      return send(chat, analytics ? analytics.growthReport() : 'Статистика не подключена.');
    },
    async '/season'({ chat, args }) {
      // Сезон рейтинга: сводка; end — закрыть (то же, что /finish season)
      const ss = seasons();
      if (!ss) return send(chat, 'Сезоны не подключены.');
      if (args[0] === 'end') return finishSeason(chat, ss);
      return send(chat, ss.report());
    },
    // Закрыть сезон: награды, медали, рейтинг всем 1000 — и сразу новый сезон
    async '/finish'({ chat, args }) {
      const ss = seasons();
      if (!ss) return send(chat, 'Сезоны не подключены.');
      if (args[0] !== 'season') return send(chat, '/finish season — закрыть сезон: награды, медали, рейтинг всем 1000');
      return finishSeason(chat, ss);
    },
    async '/simbots'({ chat, args }) {
      // Боты-игроки: сводка; on — играют, off — не играют, hide — и не видны в топе
      const sb = simbots();
      if (!sb) return send(chat, 'Боты не подключены.');
      if (args[0]) {
        if (!sb.setMode(String(args[0]).toLowerCase())) return send(chat, '/simbots on · off · hide');
        if (args[0] === 'on') sb.ensure();
      }
      return send(chat, sb.report());
    },
    async '/boot'({ chat, args }) {
      const h = Math.min(24 * 14, Math.max(1, Number(args[0]) || 24));
      return send(chat, bootlog ? bootlog.report(h) : 'Журнал запусков не подключён.');
    },
    async '/errors'({ chat, args }) {
      const h = Math.min(24 * 14, Math.max(1, Number(args[0]) || 24));
      return send(chat, reports ? reports.summary(h) : 'Мониторинг не подключён.');
    },
    async '/newweb'({ chat, args }) {
      // Аккаунт для человека без Telegram: логин и придуманный пароль
      if (!adminPanel) return send(chat, 'Админка не подключена.');
      const r = adminPanel.createAccount({ login: args[0], name: args.slice(1).join(' ') });
      if (!r.ok) return send(chat, r.error);
      return send(chat, `Аккаунт для сайта «${r.name}»:\nлогин: ${r.login}\nпароль: ${r.password}${site()}`);
    },
    async '/web'({ chat, args }) {
      // Вход на сайт: логин и пароль к уже существующему игроку из Telegram
      const who = players.byId(`tg${Number(args[0])}`);
      const login = String(args[1] ?? '').toLowerCase();
      if (!who) return send(chat, 'Нет такого игрока. Пусть он откроет игру или напишет боту /start, потом /id.');
      if (!/^[a-z0-9_.-]{3,24}$/.test(login)) return send(chat, 'Логин: 3–24 знака, латиница, цифры, _ . -');
      const taken = players.byLogin(login);
      if (taken && taken.id !== who.id) return send(chat, `Логин «${login}» уже занят.`);
      const password = newPassword();
      players.setLogin(who.id, login, hashPassword(password));
      return send(chat, `Вход на сайт для ${who.name}:\nлогин: ${login}\nпароль: ${password}${site()}`);
    },
  };

  return function adminCommand(cmd, args, { chat, me }) {
    if (!Object.hasOwn(COMMANDS, cmd)) return send(chat, `Не знаю такой команды.\n${ADMIN_HELP}`);
    return COMMANDS[cmd]({ chat, me, args });
  };
}
