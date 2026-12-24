/**
 * «Задачи дня»: три задачи на всех на сутки (лёгкая, средняя, трудная) и
 * таблица дня — кто сколько решил и за сколько попыток.
 *
 * Позиции и проверку цели держит клиент (src/core/puzzles.js, набор —
 * src/campaign/puzzleSet.js). Сервер знает, какие задачи сегодня (id —
 * server/lib/puzzles.js, зеркало клиента), и хранит по каждой задаче игрока
 * за день: сколько зачётных попыток ушло и решена ли.
 *
 * Итог присылает клиент после каждой зачётной попытки. Проверки — как у
 * «Башни дня», от очевидного: день — сегодняшний по часам сервера, задача —
 * сегодняшняя (id сверяется: у устаревшего клиента другой набор), попыток
 * не больше трёх и не меньше уже записанных (переустановка не вернёт
 * попытки), решённая задача и исчерпанная не переписываются. От подделки
 * клиента это не защищает; награда — место в таблице, монеты — на клиенте.
 *
 * Место: больше решённых, при равных — меньше попыток всего, потом — кто
 * раньше закончил. Зовёт: server/routes/rating.mjs (GET/POST /api/puzzles).
 */
import { puzzleIdsOfDay, PUZZLE_TRIES } from './lib/puzzles.js';

const TOP = 20;

export function createPuzzles({ db, dayOf, now = () => Date.now() }) {
  const q = {
    get: db.prepare('select * from puzzle_day where day = ? and player_id = ? and n = ?'),
    mine: db.prepare('select n, tries, solved from puzzle_day where day = ? and player_id = ? order by n'),
    put: db.prepare(`insert into puzzle_day (day, player_id, n, puzzle, tries, solved, created_at)
                     values (?, ?, ?, ?, ?, ?, ?)
                     on conflict (day, player_id, n) do update set
                       tries = excluded.tries, solved = excluded.solved, created_at = excluded.created_at`),
    // Сводка игрока за день: решено, попыток всего, когда закончил последнюю
    top: db.prepare(`select p.name, s.solved, s.tries from (
                       select player_id, sum(solved) as solved, sum(tries) as tries, max(created_at) as at
                       from puzzle_day where day = ? group by player_id) s
                     join player p on p.id = s.player_id and p.banned_at is null
                     order by s.solved desc, s.tries asc, s.at asc limit ${TOP}`),
    count: db.prepare('select count(distinct player_id) as n from puzzle_day where day = ? and player_id not in (select id from player where banned_at is not null)'),
    place: db.prepare(`select place, solved, tries from (
                         select player_id, solved, tries,
                                row_number() over (order by solved desc, tries asc, at asc) as place
                         from (select player_id, sum(solved) as solved, sum(tries) as tries, max(created_at) as at
                               from puzzle_day where day = ? and player_id not in (select id from player where banned_at is not null)
                               group by player_id))
                       where player_id = ?`),
  };

  /** Задачи дня, таблица и свои записи. */
  function board(player = null) {
    const day = dayOf();
    const top = q.top.all(day).map((r) => ({ name: r.name, solved: r.solved, tries: r.tries }));
    let me = null;
    if (player) {
      const rows = q.mine.all(day, player.id).map((r) => ({ n: r.n, tries: r.tries, solved: Boolean(r.solved) }));
      const p = rows.length ? q.place.get(day, player.id) : null;
      me = { rows, place: p?.place ?? null, solved: p?.solved ?? 0, tries: p?.tries ?? 0 };
    }
    return { day, ids: puzzleIdsOfDay(day), top, me, players: q.count.get(day).n };
  }

  /**
   * Зачётная попытка: {day, n, id, tries, solved}. accepted — запись изменилась.
   * В полночь попытка вчерашней задачи уже не засчитывается.
   */
  function submit(player, body) {
    const day = dayOf();
    const n = Number(body?.n);
    const ids = puzzleIdsOfDay(day);
    const reject = () => ({ ...board(player), accepted: false });
    if (String(body?.day ?? '') !== day || !Number.isInteger(n) || n < 0 || n > 2) return reject();
    if (!ids[n] || String(body?.id ?? '') !== ids[n]) return reject();
    const tries = Math.floor(Number(body?.tries));
    if (!Number.isFinite(tries) || tries < 1 || tries > PUZZLE_TRIES) return reject();
    const was = q.get.get(day, player.id, n);
    if (was && (was.solved || was.tries >= PUZZLE_TRIES)) return reject();
    const t = Math.max(tries, was?.tries ?? 0);
    q.put.run(day, player.id, n, ids[n], t, body.solved ? 1 : 0, now());
    return { ...board(player), accepted: true };
  }

  return { board, submit };
}
