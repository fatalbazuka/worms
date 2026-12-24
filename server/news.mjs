/**
 * «Вышло обновление»: бот сам пишет игрокам, что нового (текст — releases.mjs).
 *
 * Когда. Тикер (ticker.mjs) раз в полминуты зовёт tick(). Новый RELEASE.id —
 * рассылка, но не раньше START_DELAY после запуска сервера (успеть заметить
 * неудачную выкладку и откатить) и только днём (DAY_FROM–DAY_TO). К ночи не
 * успели — продолжаем утром. Через WINDOW рассылка закрыта: старая новость
 * никому не нужна.
 *
 * Кому. Всем с Telegram, кроме забаненных, отписавшихся (/mute) и
 * заблокировавших бота; пришедшим уже после выпуска — нет.
 *
 * Один раз. Отметка player.news_id ставится ДО отправки: перезапуск посреди
 * рассылки продолжает с того же места и никому не пишет дважды. Снимается
 * только при ответе 429 — такое сообщение точно не ушло. Сеть или сам
 * Telegram лежат — пауза, каждый раз длиннее (5 минут … час): отметка этого
 * игрока уже стоит, и частые попытки сожгли бы новость всем по одному.
 */
import { tzParts } from './lib/tz.js';
import { DAY_FROM, DAY_TO } from './analytics.mjs';
import { RELEASE } from './releases.mjs';

export const START_DELAY = 10 * 60_000;
export const WINDOW = 3 * 86400_000;

export function createNews({ db, notify = async () => null, notifyAdmins = async () => null, tz = 'Europe/Moscow',
  now = () => Date.now(), log = console, release = RELEASE, gap = 50 }) {
  const bootAt = now();
  const WHO = `tg_id is not null and banned_at is null and remind = 1 and blocked_at is null
    and created_at <= $since and coalesce(news_id, '') != $id`;
  const q = {
    add: db.prepare('insert or ignore into release_note (id, started_at) values (?, ?)'),
    get: db.prepare('select * from release_note where id = ?'),
    next: db.prepare(`select id from player where ${WHO} limit 1`),
    mark: db.prepare('update player set news_id = ? where id = ?'),
    count: db.prepare('update release_note set sent = sent + ?, failed = failed + ? where id = ?'),
    done: db.prepare('update release_note set done_at = ? where id = ?'),
  };
  let busy = false;
  let pauseTill = 0;
  let fails = 0;

  const daytime = () => { const { h } = tzParts(now(), tz); return h >= DAY_FROM && h < DAY_TO; };
  const text = (en) => `${en ? release.en : release.ru}\n\n${en ? "/mute — don't send me this" : '/mute — не присылать такое'}`;

  /** Один проход рассылки. @returns {Promise<number>} сколько доставлено за проход */
  async function tick() {
    if (busy || !release?.id || now() < bootAt + START_DELAY || now() < pauseTill || !daytime()) return 0;
    busy = true;
    let sent = 0;
    try {
      q.add.run(release.id, now());
      const row = q.get.get(release.id);
      if (row.done_at) return 0;
      let stopped = false;
      while (now() < row.started_at + WINDOW) {
        if (!daytime()) { stopped = true; break; }
        const p = q.next.get({ $since: row.started_at, $id: release.id });
        if (!p) break;
        q.mark.run(release.id, p.id);
        const r = await notify(p.id, text, { full: true });
        if (r?.error_code === 429) {
          q.mark.run(null, p.id);
          pauseTill = now() + (Number(r.parameters?.retry_after) || 30) * 1000;
          stopped = true;
          break;
        }
        q.count.run(r?.ok ? 1 : 0, r?.ok ? 0 : 1, release.id);
        if (r?.ok) { sent++; fails = 0; }
        else if (!r || r.error_code === 0 || r.error_code >= 500) {
          pauseTill = now() + Math.min(60, 5 * 2 ** fails++) * 60_000;
          stopped = true;
          break;
        }
        await new Promise((ok) => setTimeout(ok, gap));   // Telegram: не больше ~30 в секунду
      }
      if (!stopped) {
        q.done.run(now(), release.id);
        const t = q.get.get(release.id);
        log.log?.(`[news] «${release.id}»: доставлено ${t.sent}, не дошло ${t.failed}`);
        await notifyAdmins(`📣 Новость об обновлении разослана: доставлено ${t.sent}, не дошло ${t.failed}`);
      }
    } finally {
      busy = false;
    }
    return sent;
  }

  return { tick };
}
