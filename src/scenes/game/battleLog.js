/**
 * Журнал боя для разбора баланса: кто чем стрелял, что ещё было в запасе,
 * сколько снял, кого выбил и чем кончилось. Разбор — tools/battles.mjs.
 *
 * Пишется только то, что посчитано на этом устройстве (не показ чужого
 * хода): по сети каждый шлёт свои ходы, и вместе они дают бой целиком.
 * Дуэли и бои с боссом по переписке сюда не идут — их ходы и так лежат на
 * сервере, выгрузка берёт их оттуда (server/battles.mjs).
 *
 * Запись боя (короткие имена — чтобы была маленькой):
 *   v, id, at, mode, seed, shape, variant, layout, affix, ars (правила арсенала),
 *   compat, tactics, me (моя команда), teams: [{c: me|human|bot|net, l: уровень бота, n: бойцов}],
 *   gifts (гости боя), boss;
 *   turns: [{n, t: команда, s: [выстрелы], a: [запас до выстрела], d: до ближайшего врага px,
 *            h: [[ствол, чья команда, чей боец, урон, вид]]}],
 *     вид: hit | fall (упал после удара) | ko | drown (утонул); боец -1 — босс;
 *     ствол env — стихия, команда -1 — никто;
 *   end: over | quit (вышел) | closed (закрыл игру), win — команда, hp — остаток по командам, nt — ходов, sec.
 *
 * Зовут: Combat.fireActiveWorm, onWormDied; BattleStats.onWormHurt; Raid (_raidHit,
 * _raidDied); Result.onGameOver; GameScene._shutdown. На симуляцию не влияет.
 */
import { WEAPONS } from '../../weapons/index.js';
import { arsenalOf } from '../../core/loadout.js';
import { COMPAT } from '../../net/compat.js';
import { draftBattle, endBattle } from '../../platform/battleLog.js';

const ID_OF = new Map(WEAPONS.map((w) => [w.name, w.id]));
/** Без наград и соперника — в баланс не идут. */
const SKIP = new Set(['puzzle', 'range']);
/** Дальше ходы не пишем: тело запроса — не больше 48 КБ. */
const TURNS_MAX = 120;

export const BattleLog = {
  /** Режим боя для статистики: значения — server/analytics.mjs MODES. */
  _battleMode() {
    const m = this.match;
    return m.fallback ? 'fallback' : m.mode === 'duel' ? 'duel' : m.mode === 'raid' ? 'raid'
      : this.net?.isParty || m.partySeats ? 'party'
        : this.net?.connected ? 'online'
          : ['campaign', 'challenge', 'ascent', 'daily', 'story'].includes(m.mode) ? m.mode
            : this._vsOpponent ? 'quick' : 'hotseat';
  },

  _blogStart() {
    return {
      v: 1, id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`, at: Date.now(),
      mode: this._battleMode(), seed: this.seed, shape: this.shape?.id ?? null, variant: this.variant?.id ?? null,
      layout: this.isleLayout?.id ?? this.isleLayout ?? null, affix: this.battleAffix?.id ?? null,
      ars: arsenalOf(this.rules).v, compat: COMPAT, tactics: this.tactics ? 1 : 0, me: this.myTeamIndex,
      teams: this.match.teams.map((t, i) => ({
        c: this.bots?.[i] || t.control === 'bot' ? 'bot' : i === this.myTeamIndex ? 'me' : this.net?.connected ? 'net' : 'human',
        ...(this.bots?.[i]?.level?.id ? { l: this.bots[i].level.id } : {}),
        n: this.worms.filter((w) => w.team === i).length,
      })),
      gifts: this.loadout ?? [], boss: this.match.raid?.boss ?? null, turns: [],
    };
  },

  /** Запись текущего хода; null — этот бой или этот миг не пишем. */
  _blogTurn() {
    if (this.replaying || this.fastForward || this.gameOverUi || this.byMail || this.match.tutorial || SKIP.has(this.match.mode)) return null;
    const tm = this.turn;
    if (!tm?.turnNumber) return null;
    this._blog ??= this._blogStart();
    const { turns } = this._blog;
    let t = turns.at(-1);
    if (t?.n === tm.turnNumber) return t;
    if (turns.length >= TURNS_MAX) return null;
    draftBattle(this._blog);   // прошлый ход закончен — в черновик
    t = { n: tm.turnNumber, t: tm.currentTeam, s: [], h: [] };
    turns.push(t);
    return t;
  },

  /** Выстрел (до списания патрона). */
  _blogShot(w) {
    const t = this._blogTurn();
    if (!t) return;
    t.s.push(this.turn.weapon.id);
    if (t.a) return;
    const ammo = this.turn.ammo[this.turn.currentTeam];
    t.a = WEAPONS.filter((x, i) => ammo[i] > 0).map((x) => x.id);
    const far = this.worms.filter((x) => x.alive && x.team !== w.team).map((x) => Math.hypot(x.x - w.x, x.y - w.y));
    if (far.length) t.d = Math.round(Math.min(...far));
  },

  _blogHit(weapon, by, victim, amount, kind) {
    const t = this._blogTurn();
    if (!t) return;
    const same = t.h.find((h) => h[0] === weapon && h[1] === by && h[2] === victim && h[4] === kind);
    if (same) same[3] += Math.round(amount);
    else t.h.push([weapon, by, victim, Math.round(amount), kind]);
  },

  /** Бойцу досталось или он выбыл: ствол и автор — по последнему удару этого хода. */
  _blogWorm(w, amount, kind) {
    const hit = w.lastHit;
    const now = hit && hit.turn === this.turn?.turnNumber;
    this._blogHit(now ? ID_OF.get(hit.weapon) ?? 'env' : 'env', now ? hit.team : -1, w.team, amount, kind);
  },

  /** Бой кончен (over) или из него вышли (quit). */
  _blogEnd(end, winner = -1) {
    const b = this._blog;
    this._blog = null;
    if (!b) return;
    const hp = this.match.teams.map((_, i) => this.worms.reduce((s, w) => s + (w.team === i && w.alive ? w.health : 0), 0));
    endBattle({ ...b, end, win: winner, hp, nt: this.turn?.turnNumber ?? 0, sec: Math.round((Date.now() - b.at) / 1000),
      ...(this.raid ? { round: this.raid.round } : {}) });
  },
};
