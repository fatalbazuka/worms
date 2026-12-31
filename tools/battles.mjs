/**
 * Разбор журнала боёв: файл от команды бота /battles (server/battles.mjs).
 *
 *   node tools/battles.mjs battles-….jsonl.gz [--mode quick,online] [--who human|bot] [--min 20]
 *
 * Печатает: режимы (бои, исходы, длина), оружие (как часто берут, когда оно
 * есть; урон и выбывшие за выстрел; промахи; доля побед тех, кто стрелял),
 * боссы. --who — чьи ходы считать в таблице оружия (по умолчанию людей),
 * --min — не показывать стволы с меньшим числом выстрелов. Гостей сайта и
 * ботов-игроков (sim) отличает сам. Бой по сети приходит с двух устройств —
 * склеивается по зерну и режиму; ход при этом есть только у того, кто ходил.
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { WEAPONS } from '../src/weapons/index.js';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; };
const path = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
if (!path) { console.log('файл: node tools/battles.mjs battles-….jsonl.gz'); process.exit(1); }
const raw = readFileSync(path);
const text = (raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw).toString('utf8');
const [meta, ...rows] = text.split('\n').filter(Boolean).map((l) => JSON.parse(l));
const modes = opt('mode', null)?.split(',');
const who = opt('who', 'human'), min = Number(opt('min', 1));

const R = rows.filter((r) => !modes || modes.includes(r.mode));
const idOf = (w) => (Number.isInteger(w) ? WEAPONS[w]?.id ?? `#${w}` : String(w));
const nameOf = new Map(WEAPONS.map((w) => [w.id, w.name]));
const pct = (a, b) => (b ? `${Math.round(100 * a / b)}%` : '—');
const f1 = (a, b) => (b ? (a / b).toFixed(1) : '—');
const table = (head, body) => {
  const all = [head, ...body].map((r) => r.map(String));
  const w = head.map((_, i) => Math.max(...all.map((r) => r[i].length)));
  console.log(all.map((r) => r.map((c, i) => (i ? c.padStart(w[i]) : c.padEnd(w[i]))).join('  ')).join('\n'));
};
const isBot = (r, t) => Boolean(r.teams?.[t]?.c === 'bot' || r.teams?.[t]?.sim);

console.log(`Боёв: ${R.length} из ${meta.count}, ${new Date(meta.from).toISOString().slice(0, 10)} — ${new Date(meta.to).toISOString().slice(0, 10)}${meta.cut ? ', файл обрезан' : ''}`);
console.log(`Игроков: ${new Set(R.flatMap((r) => [r.p, ...(r.teams ?? []).filter((t) => !t.sim).map((t) => t.p)]).filter(Boolean)).size}, без входа боёв: ${R.filter((r) => 'p' in r && !r.p).length}\n`);

const M = {};
const seen = new Set();
for (const r of R) {
  const live = ['online', 'party'].includes(r.mode);
  if (live && seen.has(`${r.mode}${r.seed}`)) continue;
  if (live) seen.add(`${r.mode}${r.seed}`);
  const m = (M[r.mode] ??= { n: 0, won: 0, known: 0, quit: 0, closed: 0, turns: 0, sec: 0, timed: 0 });
  m.n++; m.turns += r.nt ?? r.turns.length;
  if (r.sec && r.end === 'over') { m.sec += r.sec; m.timed++; }
  if (r.end === 'quit') m.quit++; else if (r.end === 'closed') m.closed++;
  else if (r.me != null && r.win != null) { m.known++; if (r.win === r.me) m.won++; }
}
table(['режим', 'боёв', 'побед игрока', 'вышли', 'закрыли игру', 'ходов', 'минут'], Object.entries(M).sort((a, b) => b[1].n - a[1].n)
  .map(([k, m]) => [k, m.n, pct(m.won, m.known), pct(m.quit, m.n), pct(m.closed, m.n), f1(m.turns, m.n), f1(m.sec / 60, m.timed)]));

const W = {};
const get = (id) => (W[id] ??= { offer: 0, pick: 0, shots: 0, turns: 0, miss: 0, foe: 0, self: 0, fall: 0, ko: 0, own: 0, boss: 0, bn: 0, bw: 0 });
for (const r of R) {
  const used = new Map();
  for (const t of r.turns) {
    const mine = (who === 'bot') === isBot(r, t.t);
    const fired = new Set((t.s ?? []).map(idOf));
    if (mine) {
      for (const a of t.a ?? []) { const x = get(idOf(a)); x.offer++; if (fired.has(idOf(a))) x.pick++; }
      for (const id of fired) {
        const x = get(id); x.turns++; x.shots += t.s.filter((s) => idOf(s) === id).length;
        if (!(t.h ?? []).some((h) => idOf(h[0]) === id && h[1] === t.t && h[2] !== t.t)) x.miss++;
        used.set(`${id}|${t.t}`, true);
      }
    }
    // Мина и газ бьют и в чужой ход: урон — тому, чей ствол
    for (const [w, by, to, dmg, kind] of t.h ?? []) {
      if (by < 0 || w === 'env' || (who === 'bot') !== isBot(r, by)) continue;
      const x = get(idOf(w));
      if (kind === 'ko' || kind === 'drown') { if (to === by) x.own++; else x.ko++; continue; }
      if (to === by) x.self += dmg; else if (to < 0) x.boss += dmg; else { x.foe += dmg; if (kind === 'fall') x.fall += dmg; }
    }
  }
  if (r.mode !== 'raid' && r.win >= 0) for (const k of used.keys()) { const [id, t] = k.split('|'); const x = get(id); x.bn++; if (Number(t) === r.win) x.bw++; }
}
console.log(`\nОружие, ходы: ${who === 'bot' ? 'боты' : 'люди'}`);
table(['ствол', 'выстрелов', 'берут, когда есть', 'урон/ход', 'из него падение', 'выбил/ход', 'промах', 'себе/ход', 'своих выбил', 'боссу/ход', 'побед у стрелявших'],
  Object.entries(W).filter(([, x]) => x.shots >= min).sort((a, b) => b[1].shots - a[1].shots).map(([id, x]) => [
    nameOf.get(id) ?? id, x.shots, pct(x.pick, x.offer), f1(x.foe, x.turns), f1(x.fall, x.turns), (x.ko / x.turns).toFixed(2),
    pct(x.miss, x.turns), f1(x.self, x.turns), x.own, f1(x.boss, x.turns), pct(x.bw, x.bn)]));
const never = Object.entries(W).filter(([, x]) => x.offer >= 10 && !x.shots).map(([id, x]) => `${nameOf.get(id) ?? id} (${x.offer})`);
if (never.length) console.log(`\nБыло в запасе, но не выстрелили ни разу: ${never.join(', ')}`);

const B = {};
for (const r of R.filter((x) => x.boss)) {
  const b = (B[r.boss] ??= { n: 0, won: 0, done: 0, turns: 0 });
  b.n++; b.turns += r.nt ?? 0;
  if (!['quit', 'closed', 'timeout'].includes(r.end)) { b.done++; if (r.won ?? r.win === r.me) b.won++; }
}
if (Object.keys(B).length) { console.log('\nБоссы'); table(['босс', 'боёв', 'побед', 'ходов'], Object.entries(B).map(([k, b]) => [k, b.n, pct(b.won, b.done), f1(b.turns, b.n)])); }
