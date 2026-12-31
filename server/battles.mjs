/**
 * Журнал боёв для разбора баланса: приём записей с устройств и выгрузка файлом.
 *
 * Запись собирает игра (src/scenes/game/battleLog.js — там же описание полей):
 * кто чем стрелял, что было в запасе, урон, выбывшие, итог. Дуэли и «Пати на
 * босса» по переписке отдельно не пишутся: их ходы лежат в duel_turn и
 * raid_turn, выгрузка приводит их к тому же виду. Урон там — разница
 * здоровья между снимками ходов, оружие — номером (WEAPONS в игре).
 *
 * Выгрузка — команда бота /battles [дней] (bot/admin.mjs): .jsonl.gz, первая
 * строка — сводка, дальше по бою на строку. Имён, почты и Telegram ID в файле
 * нет: игрок — короткая свёртка его id (p), рейтинг и признак бота (sim).
 * Разбирает tools/battles.mjs.
 *
 * createBattles({db, now}) → record(body, playerId), file(days), tick().
 */
import { createHash } from 'node:crypto';
import { deflateRawSync, gzipSync, inflateRawSync } from 'node:zlib';
import { MODES } from './analytics.mjs';

export const KEEP_DAYS = 60;
const DAY = 86400_000;
/** Больше строк в файл не кладём: память контейнера и 50 МБ у Telegram. */
const ROWS_MAX = 20_000;

const parse = (t) => { try { return JSON.parse(t); } catch { return null; } };
const anon = (id) => (id ? createHash('sha1').update(`battle:${id}`).digest('hex').slice(0, 8) : null);

/**
 * Ход из снимков: сколько здоровья потеряли бойцы и кто выбыл.
 * @param {object[]} was бойцы до хода @param {object[]} now бойцы после
 * @param {number} teams команд в бою: боец i — из команды i % teams
 */
function hitsOf(was, now, weapon, by, teams) {
  const h = [];
  now.forEach((w, i) => {
    const lost = (was[i]?.alive ? was[i].hp : 0) - (w?.alive ? w.hp : 0);
    if (lost > 0) h.push([weapon, by, i % teams, Math.round(lost), 'hit']);
    if (was[i]?.alive && !w?.alive) h.push([weapon, by, i % teams, 0, 'ko']);
  });
  return h;
}

const shotsOf = (cmds) => (Array.isArray(cmds) ? cmds : []).filter((c) => c?.k === 'shot' && Number.isInteger(c.cmd?.weapon)).map((c) => c.cmd.weapon);

export function createBattles({ db, now = () => Date.now() }) {
  const q = {
    // Повтор того же боя (черновик «закрыл игру», потом итог) — свежая запись, но только своя
    add: db.prepare(`insert into battle_log (id, player_id, mode, data, created_at) values (?, ?, ?, ?, ?)
                     on conflict (id) do update set data = excluded.data, player_id = coalesce(battle_log.player_id, excluded.player_id)
                     where battle_log.player_id is null or battle_log.player_id = excluded.player_id`),
    list: db.prepare(`select b.id, b.player_id, b.data, b.created_at, p.rating from battle_log b left join player p on p.id = b.player_id
                      where b.created_at >= ? order by b.created_at desc limit ${ROWS_MAX}`),
    prune: db.prepare('delete from battle_log where created_at < ?'),
    duels: db.prepare(`select d.*, a.rating as r1, b.rating as r2, a.sim as s1, b.sim as s2 from duel d
                       join player a on a.id = d.p1 left join player b on b.id = d.p2
                       where d.status = 'finished' and d.finished_at >= ?
                         and exists (select 1 from duel_turn t where t.duel_id = d.id) order by d.finished_at desc limit ${ROWS_MAX}`),
    duelTurns: db.prepare('select n, player_id, kind, cmds, state from duel_turn where duel_id = ? order by n'),
    raids: db.prepare(`select * from raid where status in ('won', 'lost', 'void') and finished_at >= ? order by finished_at desc limit ${ROWS_MAX}`),
    raidTurns: db.prepare('select n, seat, cmds, state from raid_turn where raid_id = ? order by n'),
    raidSeats: db.prepare('select seat, player_id from raid_seat where raid_id = ? order by seat'),
  };

  /** Запись боя с устройства. @returns {boolean} принята ли */
  function record(body, playerId = null) {
    if (!body || typeof body !== 'object' || !/^[a-z0-9]{8,24}$/.test(body.id ?? '') || !MODES.has(body.mode)) return false;
    if (!Array.isArray(body.turns) || !body.turns.length) return false;
    q.add.run(body.id, playerId, body.mode, deflateRawSync(JSON.stringify(body)), now());
    return true;
  }

  function duelRow(d) {
    let was = null, ammo = null;
    const turns = q.duelTurns.all(d.id).map((t) => {
      const team = t.player_id === d.p1 ? 0 : 1, st = parse(t.state), s = shotsOf(parse(t.cmds));
      const worms = Array.isArray(st?.worms) ? st.worms : null;
      const out = { n: t.n, t: team, s, h: [] };
      if (t.kind === 'skip') out.skip = 1;
      if (worms) out.h = hitsOf(was ?? worms.map(() => ({ hp: 100, alive: true })), worms, s.at(-1) ?? 'env', team, 2);
      if (Array.isArray(ammo?.[team])) out.a = ammo[team].flatMap((n, i) => (n > 0 ? [i] : []));
      if (worms) was = worms;
      ammo = st?.ammo ?? ammo;
      return out;
    });
    return { id: `duel${d.id}`, mode: 'duel', at: d.created_at, seed: d.seed, rules: d.rules, end: d.reason,
      win: d.winner === d.p1 ? 0 : d.winner && d.winner === d.p2 ? 1 : -1,
      teams: [{ p: anon(d.p1), r: d.r1, ...(d.s1 ? { sim: d.s1 } : {}) }, { p: anon(d.p2), r: d.r2, ...(d.s2 ? { sim: d.s2 } : {}) }],
      hp: [0, 1].map((k) => (was ?? []).reduce((a, w, i) => a + (i % 2 === k && w?.alive ? w.hp : 0), 0)), nt: turns.length, turns };
  }

  function raidRow(r) {
    const seats = q.raidSeats.all(r.id);
    let was = null, dmg = seats.map(() => 0);
    const turns = q.raidTurns.all(r.id).map((t) => {
      const st = parse(t.state), s = shotsOf(parse(t.cmds)), w = s.at(-1) ?? 'env';
      const worms = Array.isArray(st?.worms) ? st.worms : null;
      const h = worms && was ? hitsOf(was, worms, 'env', -1, seats.length) : [];
      const d = Array.isArray(st?.raid?.dmg) ? st.raid.dmg : dmg;
      const boss = (d[t.seat] ?? 0) - (dmg[t.seat] ?? 0);
      if (boss > 0) h.unshift([w, t.seat, -1, Math.round(boss), 'hit']);
      was = worms ?? was; dmg = d;
      return { n: t.n, t: t.seat, s, h };
    });
    return { id: `raid${r.id}`, mode: 'raid', mail: 1, at: r.created_at, seed: r.seed, boss: r.boss, end: r.reason ?? 'over', won: r.status === 'won',
      teams: seats.map((x) => ({ p: anon(x.player_id) })), nt: turns.length, turns };
  }

  /**
   * Бои за последние days дней одним файлом.
   * @returns {{name: string, data: Buffer, count: number, caption: string}}
   */
  function file(days) {
    const t = now(), from = t - days * DAY, by = {}, lines = [];
    const add = (row) => { by[row.mode] = (by[row.mode] ?? 0) + 1; lines.push(JSON.stringify(row)); };
    const logs = q.list.all(from), duels = q.duels.all(from), raids = q.raids.all(from);
    for (const r of logs) {
      const row = parse(inflateRawSync(r.data));
      if (row) add({ ...row, p: anon(r.player_id), r: r.rating ?? null, got: r.created_at });
    }
    for (const d of duels) add(duelRow(d));
    for (const r of raids) add(raidRow(r));
    const cut = [logs, duels, raids].some((x) => x.length === ROWS_MAX);
    const meta = { meta: 1, from, to: t, days, count: lines.length, by, cut };
    return {
      name: `battles-${new Date(t).toISOString().slice(0, 10)}-${days}d.jsonl.gz`, count: lines.length,
      data: gzipSync([JSON.stringify(meta), ...lines].join('\n')),
      caption: `📊 Боёв за ${days} дн.: ${lines.length}${cut ? ' (вошли не все, только свежие)' : ''}\n`
        + Object.entries(by).sort((a, b) => b[1] - a[1]).map(([m, n]) => `${m}: ${n}`).join(' · ')
        + '\nИмён и контактов игроков в файле нет — его можно переслать на разбор.',
    };
  }

  let pruned = 0;
  function tick() {
    if (now() - pruned < DAY) return;
    pruned = now();
    q.prune.run(now() - KEEP_DAYS * DAY);
  }

  return { record, file, tick };
}
