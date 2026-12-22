/**
 * Мониторинг багов: ошибки игры, рассинхрон, жалобы игроков, ошибки сервера.
 *
 * Журнал запусков (bootlog.mjs) ловит только то, что случилось до меню. Всё,
 * что позже — упал бой, разошлось состояние дуэли, игрок нажал «Сообщить о
 * баге», сервер ответил 500, — пишется сюда, в client_report (миграция 26):
 *   error  — ошибка JS в игре после загрузки (src/platform/report.js);
 *   desync — у сторон разошлось состояние (net/duel.js, net/session.js, net/party.js);
 *   bug    — жалоба игрока: из игры (POST /api/bug) или боту (/bug текст);
 *   server — исключение в обработчике API или вне его (index.mjs).
 * Одинаковые склеиваются по отпечатку fp (вид + первая строка сообщения без
 * чисел): в сводке — сколько раз, у скольких игроков, на каких версиях.
 *
 * Админу в Telegram (notifyAdmins):
 *   — жалоба — сразу, с экраном, версией и последними ошибками игрока;
 *   — ошибки сервера — не чаще раза в ALERT_GAP, со счётом за это время;
 *   — сводка за сутки — каждое утро в DIGEST_HOUR по поясу бота (tick);
 *   — /errors — сводка по запросу (bot/admin.mjs).
 * Записи старше KEEP_DAYS удаляются в tick.
 *
 * Главное: createReports({db, notifyAdmins, analytics, now, log}) → record,
 * bug, serverError, suspect (подозрительный ход дуэли, lib/duelCheck.js),
 * summary, digest, tick. backupDir — где копии базы (backup.mjs): нет свежей —
 * строка в утренней сводке. Версия — что прислала игра
 * (window.WORMS_VERSION, deploy/40-worms-env.sh) и SERVER_VERSION сервера.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KINDS = ['error', 'desync', 'bug', 'server', 'suspect'];
export const KEEP_DAYS = 14;
/** Оповещение об ошибках сервера — не чаще. */
export const ALERT_GAP = 15 * 60_000;
/** Утренняя сводка — в этот час по поясу бота. */
export const DIGEST_HOUR = 10;
/** Копия базы старше этого — предупреждение в сводке (cron — раз в сутки, запас на сбой). */
const BACKUP_FRESH = 36 * 3600_000;

/** Версия сервера: отпечаток его файлов (.mjs, .js), считается при запуске. */
export const SERVER_VERSION = (() => {
  try {
    const root = dirname(fileURLToPath(import.meta.url));
    const h = createHash('sha1');
    const walk = (dir) => {
      for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.m?js$/.test(e.name)) h.update(readFileSync(p));
      }
    };
    walk(root);
    return h.digest('hex').slice(0, 8);
  } catch { return 'unknown'; }
})();

const cut = (v, n) => (v == null ? null : String(v).slice(0, n));
/** Отпечаток: вид + первая строка без чисел и адресов — так склеиваются одинаковые. */
export function fingerprint(kind, message) {
  const line = String(message ?? '').split('\n')[0]
    .replace(/https?:\/\/\S+/g, 'URL').replace(/\d+/g, 'N').slice(0, 160);
  return createHash('sha1').update(`${kind}:${line}`).digest('hex').slice(0, 12);
}

export function createReports({ db, notifyAdmins = async () => null, analytics = null, now = () => Date.now(), log = console, backupDir = null }) {
  const q = {
    add: db.prepare(`insert into client_report (kind, fp, message, detail, player_id, version, screen, ua, created_at)
                     values (?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    groups: db.prepare(`select kind, fp, max(message) as message, count(*) as n, count(distinct player_id) as players,
                               group_concat(distinct version) as versions, max(created_at) as last
                        from client_report where created_at >= ? and kind = ?
                        group by fp order by n desc limit ?`),
    count: db.prepare('select kind, count(*) as n from client_report where created_at >= ? group by kind'),
    recent: db.prepare(`select kind, message, screen, created_at from client_report
                        where player_id = ? and kind in ('error', 'desync') order by id desc limit 5`),
    prune: db.prepare('delete from client_report where created_at < ?'),
    newPlayers: db.prepare('select count(*) as n from player where created_at >= ? and sim is null'),
    played: db.prepare('select count(distinct player_id) as n from (select p1 as player_id from duel where updated_at >= ? union all select p2 from duel where updated_at >= ?)'),
    duelsDone: db.prepare("select count(*) as n from duel where status = 'finished' and finished_at >= ?"),
    // Итог дуэли оспорен соперником (server/duels.mjs confirm, миграция 32)
    duelsDisputed: db.prepare("select count(*) as n from duel where check_status = 'disputed' and check_at >= ?"),
    setting: db.prepare('select value from setting where key = ?'),
    setSetting: db.prepare('insert or replace into setting (key, value) values (?, ?)'),
  };

  // Ошибки сервера копятся и уходят админу одним сообщением раз в ALERT_GAP
  let alertAt = 0, pending = 0, firstMsg = '';

  /** Отчёт игры (error | desync). @returns {boolean} записан ли */
  function record(body, playerId = null) {
    const kind = ['error', 'desync'].includes(body?.kind) ? body.kind : null;
    const message = cut(body?.message, 500);
    if (!kind || !message) return false;
    const detail = body.detail == null ? null : cut(typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail), 4000);
    q.add.run(kind, fingerprint(kind, message), message, detail, playerId, cut(body.version, 40),
      cut(body.screen, 120), cut(body.ua, 200), now());
    return true;
  }

  /** Жалоба игрока: в базу и сразу админу. @returns {{ok:boolean, error?:string}} */
  function bug(body, player) {
    const text = String(body?.text ?? '').trim().slice(0, 1500);
    if (text.length < 3) return { ok: false, error: 'напиши хоть пару слов: что случилось' };
    const detail = { recent: player ? q.recent.all(player.id) : [], extra: body?.extra ?? null };
    q.add.run('bug', fingerprint('bug', `${player?.id ?? 'anon'}:${now()}`), text, cut(JSON.stringify(detail), 4000),
      player?.id ?? null, cut(body?.version, 40), cut(body?.screen, 120), cut(body?.ua, 200), now());
    const errs = detail.recent.map((r) => `  · ${r.kind}: ${String(r.message).slice(0, 120)}`).join('\n');
    const who = player ? `${player.name} (${player.id}${player.tg_id ? `, tg ${player.tg_id}` : ''})` : 'без входа';
    const msg = `🐞 Жалоба от ${who}\n«${text}»\nэкран: ${body?.screen ?? '—'} · версия: ${body?.version ?? '—'}`
      + `${body?.ua ? `\n${String(body.ua).slice(0, 120)}` : ''}${errs ? `\nпоследние ошибки:\n${errs}` : ''}`;
    Promise.resolve(notifyAdmins(msg)).catch(() => {});
    return { ok: true };
  }

  /** Исключение на сервере: в базу; админу — не чаще раза в ALERT_GAP. */
  function serverError(where, e) {
    const message = `${where}: ${e?.message ?? e}`;
    try {
      q.add.run('server', fingerprint('server', message), cut(message, 500), cut(e?.stack, 4000), null, SERVER_VERSION, null, null, now());
    } catch { /* база недоступна — хотя бы оповещение */ }
    pending++;
    if (!firstMsg) firstMsg = message;
    flushAlert();
  }

  /** Подозрительный ход дуэли (server/lib/duelCheck.js): копим по игроку, админ видит в сводке. */
  function suspect(playerId, line) {
    q.add.run('suspect', fingerprint(`suspect:${playerId}`, ''), cut(`${playerId}: ${line}`, 500), null, playerId, null, null, null, now());
  }

  /** Строка для сводки, если свежей копии базы нет; null — копия есть или папка не задана. */
  function backupWarning() {
    if (!backupDir) return null;
    let last = 0;
    try {
      for (const f of readdirSync(backupDir)) {
        if (/^worms-.*\.db$/.test(f)) last = Math.max(last, statSync(join(backupDir, f)).mtimeMs);
      }
    } catch { /* папки ещё нет — значит, и копий */ }
    if (now() - last < BACKUP_FRESH) return null;
    return last ? `⚠️ Копии базы нет уже ${Math.floor((now() - last) / 86400_000)} дн. — проверь cron (DEPLOY.md, «Копии базы»)`
      : '⚠️ Копий базы нет совсем — настрой cron (DEPLOY.md, «Копии базы»)';
  }

  function flushAlert() {
    if (!pending || now() - alertAt < ALERT_GAP) return;
    const text = `⚠️ Ошибки сервера: ${pending} за последнее время\nпервая: ${firstMsg.slice(0, 300)}\n/errors — сводка`;
    alertAt = now();
    pending = 0;
    firstMsg = '';
    Promise.resolve(notifyAdmins(text)).catch(() => {});
  }

  /** Сводка за hours часов: сколько чего и самые частые группы. */
  function summary(hours = 24) {
    const since = now() - hours * 3600_000;
    const counts = Object.fromEntries(q.count.all(since).map((r) => [r.kind, r.n]));
    const lines = [`📋 Отчёты за ${hours} ч: ошибок ${counts.error ?? 0} · рассинхрон ${counts.desync ?? 0}`
      + ` · жалоб ${counts.bug ?? 0} · сервер ${counts.server ?? 0}`];
    const titles = { error: '❌ Ошибки игры', desync: '🔀 Рассинхрон', server: '⚠️ Сервер', bug: '🐞 Жалобы', suspect: '🕵️ Подозрительные ходы' };
    for (const kind of KINDS) {
      const rows = q.groups.all(since, kind, kind === 'bug' ? 5 : 6);
      if (!rows.length) continue;
      lines.push('', titles[kind]);
      for (const r of rows) {
        const vers = r.versions ? ` · v ${String(r.versions).split(',').slice(0, 3).join(',')}` : '';
        lines.push(`${r.n}× (${r.players} игр.) ${String(r.message).split('\n')[0].slice(0, 140)}${vers}`);
      }
    }
    lines.push('', `сервер: v ${SERVER_VERSION}`);
    return lines.join('\n');
  }

  /** Утренняя сводка: игроки за сутки и отчёты. */
  function digest() {
    const since = now() - 24 * 3600_000;
    const head = `☀️ Сводка за сутки\nновых игроков: ${q.newPlayers.get(since).n} · играли в дуэли: ${q.played.get(since, since).n}`
      + ` · дуэлей доиграно: ${q.duelsDone.get(since).n}`
      + (q.duelsDisputed.get(since).n ? ` · спорных: ${q.duelsDisputed.get(since).n}` : '');
    const backup = backupWarning();
    return `${head}${backup ? `\n${backup}` : ''}\n\n${summary(24)}`;
  }

  /** Раз в 30 с (ticker.mjs): накопленное оповещение, утренняя сводка, чистка. */
  function tick() {
    flushAlert();
    if (!analytics) return;
    const t = now();
    const day = analytics.dayOf(t);
    if (analytics.hourOf(t) < DIGEST_HOUR || q.setting.get('report_digest')?.value === String(day)) return;
    q.setSetting.run('report_digest', String(day));
    q.prune.run(t - KEEP_DAYS * 86400_000);
    Promise.resolve(notifyAdmins(digest())).catch(() => {});
  }

  return { record, bug, serverError, suspect, summary, digest, tick };
}
