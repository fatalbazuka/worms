/**
 * «Пати на босса» по переписке на стороне игры (сервер — server/raids.mjs).
 * Это дуэль по переписке (net/duel.js DuelSession), только игроков 2–4 и все
 * против босса: сцена собирается с зерна, ходы из истории накатываются
 * снимками, свой ход пишется кадрами и уходит на сервер. Чудища, нокауты и
 * урон едут в снимке (game/raid.js captureRaid), за босса в конце круга ходит
 * игра того, кто этот круг закончил.
 *
 * Чем отличается от дуэли:
 *   • показываются все ходы с моего последнего, а не один — за круг сходили все
 *     друзья; уже показанные в этой сессии (raid.shown) — нет;
 *   • сервер спрашиваем чаще (POLL_MS): все в игре — бой идёт почти вживую;
 *   • срок вышел или кто-то вышел (status void) — бой не засчитан никому:
 *     итога и наград нет, плашка (game/duelUi.js onRaidVoid).
 *
 * Данные боя сцена берёт из registry 'duel', как у дуэли; match.raidId — признак
 * такого боя (mode остаётся 'raid'). Экспорты: raidMailMatch(raid) — описание
 * партии (меню, перезапуск сцены), RaidSession (GameScene._setupDuel).
 */
import { DuelSession, DUEL_TURN_TIME } from './duel.js';
import { raidKey } from './duelStore.js';
import { fetchRaid, sendRaidTurn } from './server.js';
import { raidMatch } from '../core/match.js';
import { RAID_BOSSES } from '../core/raid.js';

const POLL_MS = 4_000;
/** Место по ссылке, которое ещё никто не занял. */
const OPEN = 'друг по ссылке';

/** Описание партии для сцены: место игрока — его команда, свободное место — тоже человек. */
export function raidMailMatch(raid) {
  const m = raidMatch({
    game: { seed: raid.seed, raid: raid.boss, seats: raid.seats.map((s) => (s ? { name: s.name, skin: s.skin } : { name: OPEN, skin: null })) },
    myTeam: raid.me,
  });
  return { ...m, raidId: raid.id, rules: { ...m.rules, turnTime: DUEL_TURN_TIME } };
}

export class RaidSession extends DuelSession {
  get isRaid() { return true; }
  get key() { return raidKey(this.duel.id); }
  get pollMs() { return POLL_MS; }

  _foe({ boss }) { return { id: null, name: RAID_BOSSES[boss]?.title ?? 'Босс', skin: null, cos: null }; }

  /** Кто на этом месте (плашки хода, строка статуса). */
  nameOf(team) { return this.duel.seats[team]?.name ?? OPEN; }
  /** Чья очередь, когда ждём: место свободно — null. */
  get waitsFor() { return this.duel.seats[this.duel.seat] ?? null; }

  _send(payload) { return sendRaidTurn(this.duel.id, payload).then((r) => r.raid); }

  async _fetch() {
    const fresh = await fetchRaid(this.duel.id, this.duel.turn);
    // Кто-то занял место по ссылке — имя в строке статуса, сцену не трогаем
    if (fresh) this.duel.seats = fresh.seats;
    return fresh && { ...fresh, shown: (this.duel.turns ?? []).at(-1)?.n ?? 0 };
  }

  _shownFrom(turns) {
    if (this.forceShow) return Math.max(0, turns.length - 1);
    const shown = this.duel.shown ?? 0;
    let i = turns.length;
    while (i > 0 && turns[i - 1].team !== this.myTeam && turns[i - 1].n > shown) i--;
    return i;
  }

  _showTitle(t) { return t.team === this.myTeam ? 'Повтор твоего хода' : `Ход: ${this.nameOf(t.team)}`; }

  /** Запись хода не сохранилась — сразу итог: без неё чудищ в показе не поставить. */
  async _show(t) {
    if ((t.cmds ?? []).some((c) => c?.k === 'track')) { await super._show(t); return; }
    this.scene.fx.banner(this._showTitle(t), '#ffd166', 1800);
    await this._pause(700);
    if (!this.dead) this._applyInstant(t);
  }

  _confirmEnd() {}
  _closed(d) { return d.status !== 'active'; }

  _ended(d) {
    if (d.status === 'void') this.scene.onRaidVoid(d);
    else this.scene.turn._gameOver(d.status === 'won' ? this.myTeam : -1);
  }

  _goOn(fresh, payload) {
    if (payload.over || !fresh.myTurn || fresh.turn !== payload.turn + 1) return false;
    // Время хода уже назначила сцена: пленнику клетки — короткое (game/raid.js _raidTurnStart)
    const left = this.scene.turn.timeLeft;
    this._startOwnTurn(fresh.turn, false);
    this.scene.turn.timeLeft = left;
    return true;
  }

  _turnPayload() {
    const p = super._turnPayload();
    return p.over ? { ...p, won: p.winner === this.myTeam } : p;
  }
}
