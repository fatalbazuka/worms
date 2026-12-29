/**
 * Жизнь сервера по часам — для main-блока server/index.mjs (тесты зовут
 * tick() модулей сами, с подкрученным временем).
 *
 * startTicker: раз в TICK_MS по очереди, каждый шаг в своём try/catch —
 * сбой одного не останавливает остальные:
 *   tournaments.tick — автостарт по времени, матчи, вышедшие за окно;
 *   weekly.tick      — «Турнир недели» (только когда бот настроен: иначе
 *                      анонс ушёл бы в никуда);
 *   news.tick        — новость об обновлении игрокам (тоже только с ботом);
 *   bot.remind       — вечернее напоминание о серии;
 *   bot.payTick      — возврат звёзд не прошёл: повтор (bot/payments.mjs);
 *   duels.tick       — просроченный ход — пропуск, за 2 часа — напоминание,
 *                      досылка «твой ход», ход бота наступил;
 *   simbots.tick     — партии ботов между собой и вызовы людям, днём;
 *   seasons.tick     — сезон кончился: награды, сброс, следующий;
 *   groups.tick      — сундуки чатов за прошлую неделю; карточки, итоги и
 *                      таблицы, которые ждут отправки в группы (server/groups.mjs);
 *   auth.prune       — раз в сутки: входы, которыми полгода не пользовались;
 *   battles.tick     — раз в сутки: старые записи журнала боёв;
 *   reports.tick     — накопленные ошибки сервера и утренняя сводка админу.
 *
 * keepSetupBot: настроить бота (вебхук, меню, команды); Telegram мог быть
 * недоступен при запуске — пробуем снова каждые RETRY_MS, пока не выйдет.
 */
import { tx } from './db.mjs';

export const TICK_MS = 30_000;
/** Простой короче — обычная выкладка, сроки не трогаем. */
const GAP_MIN = 2 * 60_000;
const RETRY_MS = 5 * 60_000;

/**
 * Сервер лежал — ходить было нельзя, а первый же проход закрыл бы всё, что
 * истекло за простой: пропуск, поражение, вылет из турнира. Сроки, которые
 * ещё шли, когда сервер встал (setting 'alive_at'), сдвигаются на простой.
 * Срок бота (bot_due) не трогаем: он значит «уже сходил».
 * @returns {number} на сколько сдвинули, мс
 */
export function shiftDeadlines(db, now = Date.now()) {
  const was = Number(db.prepare("select value from setting where key = 'alive_at'").get()?.value) || 0;
  const gap = was ? now - was : 0;
  if (gap < GAP_MIN) return 0;
  tx(db, () => {
    db.prepare("update duel set deadline = deadline + ? where status = 'active' and deadline > ?").run(gap, was);
    db.prepare("update raid set deadline = deadline + ? where status = 'active' and deadline > ?").run(gap, was);
    db.prepare("update tournament_match set deadline = deadline + ? where status = 'pending' and deadline > ?").run(gap, was);
    db.prepare("insert or replace into setting (key, value) values ('alive_at', ?)").run(String(now));
  });
  return gap;
}

/** db — отмечать, что сервер жив (shiftDeadlines). @returns {() => void} остановить тикер */
export function startTicker(handle, { log = console, every = TICK_MS, db = null } = {}) {
  const alive = db?.prepare("insert or replace into setting (key, value) values ('alive_at', ?)");
  const timer = setInterval(() => {
    try { alive?.run(String(Date.now())); } catch (e) { log.error('[ticker] отметка', e); }
    try { handle.tournaments.tick(); } catch (e) { log.error('[tournaments] tick', e); }
    if (handle.bot.username) {
      try { handle.weekly.tick(); } catch (e) { log.error('[weekly] tick', e); }
      handle.news?.tick().catch((e) => log.error('[news] tick', e));
    }
    handle.bot.remind().catch((e) => log.error('[bot] напоминания', e));
    handle.bot.payTick?.().catch((e) => log.error('[bot] возврат звёзд', e));
    handle.duels.tick().catch((e) => log.error('[duels] tick', e));
    handle.raids.tick().catch((e) => log.error('[raids] tick', e));
    try { handle.simbots.tick(); } catch (e) { log.error('[simbots] tick', e); }
    try { handle.seasons.tick(); } catch (e) { log.error('[seasons] tick', e); }
    handle.groups?.tick().catch((e) => log.error('[groups] tick', e));
    try { handle.auth?.prune(); } catch (e) { log.error('[auth] уборка входов', e); }
    try { handle.battles?.tick(); } catch (e) { log.error('[battles] tick', e); }
    try { handle.reports?.tick(); } catch (e) { log.error('[reports] tick', e); }
  }, every);
  return () => clearInterval(timer);
}

/** Настраивать бота, пока не выйдет (handle.setupBot → true). */
export function keepSetupBot(handle, { log = console } = {}) {
  const attempt = () => handle.setupBot()
    .then((ok) => { if (!ok) setTimeout(attempt, RETRY_MS); })
    .catch((e) => { log.warn('[bot] настройка не удалась', e.message); setTimeout(attempt, RETRY_MS); });
  attempt();
}
