/**
 * «Осада недели»: одно зерно на всех на неделю (с понедельника) и таблица —
 * кто сколько волн отбил. Правила боя — в клиенте (src/core/siege.js),
 * weekKey и siegeSeed там и здесь одинаковы (сверяет tests/api/daily.mjs).
 *
 * Место: больше волн, потом больше чудищ, потом кто раньше. В таблице —
 * лучший забег. Итог присылает клиент, сервер проверяет только пределы:
 * от подделки это не защищает, поэтому награда за место не положена.
 *
 * Экспорт: createSiege → {board(player), submit(player, body)}; маршруты —
 * routes/rating.mjs (/api/siege). Таблица siege_week — миграция 42 (db.mjs).
 */
const TOP = 20;
const ORDER = 'waves desc, kills desc, created_at asc';

/** Понедельник недели, в которую попал день YYYY-MM-DD. То же — в src/core/siege.js. */
export function weekKey(day) {
  const t = new Date(`${day}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}

/** Зерно недели. То же — в src/core/siege.js. */
export function siegeSeed(week) {
  let h = 2166136261;
  for (const ch of `siege:${week}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 900000 + 100000;
}

/** Забаненных в таблице нет — ни строкой, ни в счёте мест. */
const FAIR = 'player_id not in (select id from player where banned_at is not null)';

export function createSiege({ db, dayOf, now = () => Date.now() }) {
  const q = {
    get: db.prepare('select * from siege_week where week = ? and player_id = ?'),
    put: db.prepare(`insert into siege_week (week, player_id, waves, kills, tries, created_at) values (?, ?, ?, ?, 1, ?)
                     on conflict (week, player_id) do update set waves = excluded.waves, kills = excluded.kills,
                       tries = siege_week.tries + 1, created_at = excluded.created_at`),
    try: db.prepare('update siege_week set tries = tries + 1 where week = ? and player_id = ?'),
    top: db.prepare(`select s.waves, s.kills, p.name from siege_week s join player p on p.id = s.player_id
                     where s.week = ? and p.banned_at is null order by s.waves desc, s.kills desc, s.created_at asc limit ${TOP}`),
    count: db.prepare(`select count(*) as n from siege_week where week = ? and ${FAIR}`),
    place: db.prepare(`select place from (select player_id, row_number() over (order by ${ORDER}) as place
                       from siege_week where week = ? and ${FAIR}) where player_id = ?`),
  };

  function board(player = null) {
    const week = weekKey(dayOf());
    const r = player ? q.get.get(week, player.id) : null;
    return {
      week, seed: siegeSeed(week), players: q.count.get(week).n,
      top: q.top.all(week).map((x) => ({ name: x.name, waves: x.waves, kills: x.kills })),
      me: r ? { place: q.place.get(week, player.id)?.place ?? null, waves: r.waves, kills: r.kills, tries: r.tries } : null,
    };
  }

  /** Итог забега {week, waves, kills}. Забег прошлой недели уже не засчитывается. */
  function submit(player, body) {
    const week = weekKey(dayOf());
    if (String(body?.week ?? '') !== week) return { ...board(player), accepted: false };
    const int = (v, hi) => Math.max(0, Math.min(hi, Math.floor(Number(v) || 0)));
    const waves = int(body.waves, 200), kills = int(body.kills, 5000);
    const was = q.get.get(week, player.id);
    const better = !was || waves > was.waves || (waves === was.waves && kills > was.kills);
    if (better) q.put.run(week, player.id, waves, kills, now());
    else q.try.run(week, player.id);
    return { ...board(player), accepted: better };
  }

  return { board, submit };
}
