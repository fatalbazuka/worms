import { captureState, applyState, stateHash } from './protocol.js';
import { TrackStream } from './playback.js';
import { reportProblem } from '../platform/report.js';
import { randomId } from './transport.js';
import { player, publicPid } from '../platform/player.js';
import { equippedSkin } from '../platform/skins.js';
import { myCosmetics } from '../platform/cosmetics.js';
import { cleanEquipped } from '../core/cosmetics.js';
import { CFG } from '../config.js';
import { COMPAT } from './compat.js';
import { RAID_BOSSES } from '../core/raid.js';
import { mustUpdate } from '../platform/update.js';

/**
 * «Лобби»: живой бой на 3–4 человека в комнате по коду (PartySession).
 * Сервер игры не участвует — тот же широковещательный транспорт, что у
 * боя на двоих (net/connect.js), канал 'worms:<код ZP…>' (net/rooms.js).
 * Бой без рейтинга: на сервер ничего не уходит.
 *
 * Две фазы.
 *   КОМНАТА ОЖИДАНИЯ (меню, menu/party.js). Каждый, кто не в бою, раз в
 *   полторы секунды шлёт hi (кто я). Создатель (host) ведёт состав —
 *   roster: порядок прихода, не больше PARTY_MAX людей — и число мест n
 *   (3 или 4; в «Пати на босса» — от 2) и бой (raid: null — друг с другом,
 *   иначе босс или 'random'), рассылает его. «Начать» — у создателя, от двух людей:
 *   start{seed, seats} — места по порядку состава, пустые (null) до n —
 *   боты «Боец». Каждый получивший запускает бой (launch — ставит меню).
 *   БОЙ. Правила partyMatch (core/match.js partyOnlineMatch), зерно общее,
 *   симуляция у всех своя и одинаковая. Ходы — как в бою на двоих
 *   (net/session.js): тот, кто ведёт команду, играет её (сам или ботом),
 *   шлёт куски записи хода (trk, net/trackRec.js) и итоговый снимок
 *   (state); остальные проигрывают запись (net/playback.js →
 *   net/trackPlay.js) и приводят состояние к снимку.
 *
 * Кто ведёт какую команду — ctl[team] = id человека. Свою команду ведёт её
 * человек; команду бота и команду ушедшего — «старший» (chief): первый по
 * порядку мест человек, которого не считают ушедшим (обычно создатель).
 * На его устройстве за эти команды играет местный Bot (сцена: botFor).
 * Старший — единственный, кто решает ctl: шлёт его в каждом пинге (и сразу
 * при смене), остальные берут как есть. Так ход бота не играют двое.
 *   • Человек молчит GONE_AFTER секунд или ушёл сам (bye) — «ушёл»: его
 *     команду со следующего мгновения ведёт старший ботом (и текущий ход,
 *     если он сейчас его — бот доигрывает).
 *   • Вернулся (тот же id из worms.party.v1) — получает команду обратно со
 *     следующего хода: идущий ход у живого ведущего не отбирают.
 *   • Ушёл старший — старшим становится следующий живой по порядку, и
 *     ходы ботов считает теперь он.
 *   • Опоздавший или перезапустившийся: hi с номером не той партии —
 *     старший отвечает start (без fresh), тот запускает бой и просит sync.
 *
 * Сообщения (у каждого id отправителя и g — номер партии, Date.now()
 * создателя на старте):
 *   hi{name,skin,cos,pid,host}  roster{ids,members,n,raid}  full{to}
 *   start{no,seed,seats,n,raid,ctl,gone,fresh,live}  bye{}
 *   ping{turn,over,ctl?,gone?}  sync{to?}  state{state,hash,tend?}
 *   trk{turn,src,seq,key,d}  emote{emote,team}
 * Сменился ведущий посреди хода (ушедшего доигрывает бот старшего) —
 * запись того же хода начинается заново с новым src.
 *
 * Для сцены это BattleNet (контракт — в шапке net/session.js): connected,
 * paired, myTeam, recTeam (команда, которую сейчас веду я), sceneReady,
 * synced, peerLost, peerSilence, send*, requestSync, forget, destroy; и
 * своё: isParty, drives(team), nameOf(team), chief, isChief, game, startGame,
 * wantRematch, detachScene.
 *
 * Сессия живёт в registry 'party' от входа в комнату до выхода из неё:
 * переживает и перезапуск сцены боя, и возврат в комнату после итога.
 * Создатель её — меню (menu/party.js), оно же ставит launch и onChange.
 *
 * Подводные камни:
 *   — порядок мест = порядок состава у создателя; первым ходит место 0
 *     (создатель — первый человек; сцена: _firstTeam);
 *   — ctl старшего главнее местного мнения: свой ход может «отобраться»,
 *     если старший счёл тебя ушедшим, — тогда смотришь, как бот доигрывает;
 *   — GONE_AFTER — свойство класса: тест tests/party.mjs укорачивает его.
 *
 * Экспорты: PartySession, PARTY_MAX.
 */

/** Больше людей в комнате не берём: мест на башне четыре. */
export const PARTY_MAX = 4;

/** Босс «Пати на босса» из чужого сообщения: id, 'random' или null — обычный бой. */
const cleanRaid = (v) => (v === 'random' || (typeof v === 'string' && Object.hasOwn(RAID_BOSSES, v)) ? v : null);
/** Мест в бою: друг с другом — 3 или 4, на босса — от двух. */
const cleanSeats = (n, raid) => (n === 4 ? 4 : raid && n === 2 ? 2 : 3);

const KEY = 'worms.party.v1';
/** Дольше этого запись о комнате не живёт. */
const TTL = 2 * 3600 * 1000;

function readRec() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw || typeof raw !== 'object' || Date.now() - (raw.t ?? 0) > TTL) return null;
    return raw;
  } catch {
    return null;
  }
}

function writeRec(rec) {
  try { localStorage.setItem(KEY, JSON.stringify(rec)); } catch { /* инкогнито */ }
}

/**
 * Кто я в этой комнате: id и создатель ли. Хранится по комнате, чтобы
 * после перезапуска Mini App вернуться под тем же именем на своё место.
 */
function identityFor(room, host, fresh = false) {
  const rec = readRec();
  if (!fresh && rec && rec.room === room && rec.id) {
    writeRec({ ...rec, t: Date.now() });
    return { id: rec.id, host: Boolean(rec.host || host) };
  }
  const id = randomId();
  writeRec({ room, id, host, t: Date.now() });
  return { id, host };
}

export class PartySession {
  /** Через сколько секунд молчания человека его команду ведёт бот. */
  static GONE_AFTER = 40;

  constructor(transport, room, { host = false } = {}) {
    this.transport = transport;
    this.room = room;
    const who = identityFor(room, host);
    this.id = who.id;
    this.host = who.host;
    this.isParty = true;
    this.me = player();
    this.members = new Map();       // id → {id, name, skin, cos, pid}
    this.roster = this.host ? [this.id] : [];   // люди комнаты по порядку прихода (ведёт создатель)
    this.hostId = this.host ? this.id : null;
    this.n = 3;                     // мест в бою (выбирает создатель)
    this.raid = null;               // «Пати на босса»: id босса или 'random'; null — друг с другом
    this.full = false;              // комната полна, нас не взяли
    this.outdated = false;          // стучался игрок со старой версией игры (_onMessage)
    this.game = null;               // {no, seed, seats, n} — текущая или последняя партия
    this.myTeam = null;             // место в партии; null — не участвую
    this.ctl = [];                  // ctl[team] — id того, кто ведёт команду
    this.gone = new Set();          // кого считаем ушедшим
    this.lastSeen = new Map();      // id → Date.now() последнего сообщения
    this.opponent = null;           // у лобби одного соперника нет (контракт BattleNet)
    this.scene = null;
    this.sceneReady = false;
    this.synced = false;
    this.lastTurn = 0;
    this.lastSyncAsk = 0;
    this.hiddenAt = 0;              // когда вкладку свернули
    this.forceFull = false;
    this.healedTurn = null;
    this.onChange = null;           // меню: состав или состояние комнаты поменялись
    this.launch = null;             // запустить бой по this.game (ставит меню)
    this.onStatus = null;
    this.onDiverge = null;
    this.tracks = true;             // свой ход — записью (game/track.js), чужой — показом записи
    this.stream = new TrackStream(() => (this.sceneReady ? this.scene : null));
    this.timers = [];
    this.dead = false;
    this._viewKey = '';
    this._resume = () => this.resume();
  }

  // ------------------------------------------------------------ кто есть кто

  get connected() { return Boolean(!this.dead && this.game && this.myTeam !== null); }
  get paired() { return this.connected; }

  /** Люди партии по порядку мест. */
  get humans() { return this.game ? this.game.seats.filter(Boolean).map((s) => s.id) : []; }

  /** Старший: первый по местам человек, которого не считают ушедшим. */
  get chief() { return this.humans.find((id) => id === this.id || !this.gone.has(id)) ?? null; }
  get isChief() { return this.chief === this.id; }

  /** Веду ли я эту команду на своём устройстве (сам или ботом). */
  drives(team) { return this.ctl[team] === this.id; }

  /**
   * Команда, которую я сейчас веду: идущая, если она моя по ctl, иначе
   * своя; -1 — свою сейчас ведёт бот старшего (canAct, _streamMove).
   */
  get recTeam() {
    const cur = this.scene?.turn?.currentTeam;
    if (cur != null && this.drives(cur)) return cur;
    return this.myTeam !== null && this.drives(this.myTeam) ? this.myTeam : -1;
  }

  get myTurn() {
    const cur = this.scene?.turn?.currentTeam;
    return cur != null && this.drives(cur);
  }

  /** Имя места: человек — его имя, пустое — «бот». */
  nameOf(team) {
    const s = this.game?.seats?.[team];
    return s ? s.name : 'бот';
  }

  /** Тот, кого сейчас ждём: ведущий идущей команды. */
  get _waitedId() {
    const cur = this.scene?.turn?.currentTeam;
    const id = cur != null ? this.ctl[cur] : null;
    return id && id !== this.id ? id : null;
  }

  /** Тот, чей ход идёт, молчит дольше NET_LOST секунд. */
  get peerLost() { return this.peerSilence > CFG.NET_LOST; }

  /** Сколько секунд молчит тот, чей ход идёт. */
  get peerSilence() {
    const id = this._waitedId;
    if (!id || !this.connected) return 0;
    return (Date.now() - (this.lastSeen.get(id) ?? Date.now())) / 1000;
  }

  /** Люди комнаты для экрана ожидания: [{id, name, skin, me, host, gone}]. */
  people() {
    return this.roster.map((id) => {
      const m = this.members.get(id) ?? { id, name: '…' };
      return { ...m, me: id === this.id, host: id === this.hostId, gone: this.gone.has(id) };
    });
  }

  // ------------------------------------------------------------ подключение

  async start() {
    await this.transport.connect(this.room, (msg) => this._onMessage(msg));
    if (this.dead) { this.transport.close(); return; }
    this.members.set(this.id, this._self());
    this._hi();
    if (this.host) this._sendRoster();
    this.timers.push(setInterval(() => this._tick(), 1500));
    this.timers.push(setInterval(() => this._ping(), CFG.NET_PING * 1000));
    globalThis.addEventListener?.('visibilitychange', this._resume);
    globalThis.addEventListener?.('online', this._resume);
  }

  /** Свернули в свой ход: часы хода стоят. Замолкаем — и через GONE_AFTER ход доведёт бот старшего. */
  get _away() {
    return this.connected && this.hiddenAt > 0 && Date.now() - this.hiddenAt > 30000
      && this.scene?.turn?.currentTeam === this.myTeam;
  }

  _self() {
    return {
      id: this.id, name: this.me.name, skin: equippedSkin().id,
      cos: myCosmetics(), pid: publicPid(),
    };
  }

  _send(msg) {
    if (this.dead) return;
    // v — номер совместимости (net/compat.js): разные версии вместе не играют
    this.transport.send({ ...msg, id: this.id, g: this.game?.no ?? 0, v: COMPAT });
  }

  _hi() {
    const me = this._self();
    this._send({ type: 'hi', name: me.name, skin: me.skin, cos: me.cos, pid: me.pid, host: this.host });
  }

  _sendRoster() {
    if (!this.host) return;
    const members = this.roster.map((id) => {
      const m = this.members.get(id) ?? { id, name: '…' };
      return { id, name: m.name, skin: m.skin ?? null, cos: m.cos ?? null, pid: m.pid ?? null };
    });
    this._send({ type: 'roster', ids: this.roster.slice(), members, n: this.n, raid: this.raid });
  }

  /** Раз в полторы секунды: присутствие, состав, кто ушёл, кто ведёт. */
  _tick() {
    if (this.dead) return;
    if (this._away) return;
    const now = Date.now();
    if (!this.connected) this._hi();
    if (this.host) {
      // Из комнаты ожидания пропавших убираем (вне боя ждать их незачем)
      const quiet = this.roster.filter((id) => id !== this.id
        && now - (this.lastSeen.get(id) ?? now) > PartySession.GONE_AFTER * 1000);
      if (quiet.length && !this.scene) {
        this.roster = this.roster.filter((id) => !quiet.includes(id));
      }
      this._sendRoster();
    }
    if (this.connected) {
      for (const id of this.humans) {
        if (id === this.id || this.gone.has(id)) continue;
        if (now - (this.lastSeen.get(id) ?? now) > PartySession.GONE_AFTER * 1000) this._markGone(id);
      }
      this._refreshCtl();
      if (this.sceneReady && !this.synced) this.requestSync();
    }
    this._changed();
  }

  /** Пинг в бою: номер хода (догнать отставших), у старшего — ctl и ушедшие. */
  _ping() {
    if (!this.connected) return;
    if (this._away) return;
    const t = this.scene?.turn;
    const extra = this.isChief ? { ctl: this.ctl.slice(), gone: [...this.gone] } : {};
    this._send({ type: 'ping', turn: t?.turnNumber ?? 0, over: t?.state === 'over', ...extra });
  }

  /** Меню перерисовывает комнату, только когда видимое поменялось. */
  _changed() {
    const key = JSON.stringify([this.roster, this.n, this.raid, this.full, this.outdated, this.game?.no, this.game?.over, this.myTeam,
      [...this.gone], this.roster.map((id) => this.members.get(id)?.name)]);
    if (key === this._viewKey) return;
    this._viewKey = key;
    this.onChange?.();
  }

  // ------------------------------------------------------------ сообщения

  _onMessage(msg) {
    if (!msg || this.dead || !msg.id) return;
    const id = msg.id;
    // Другая версия игры посчитает бой иначе. Новее нас — перезапускаемся;
    // старше (до номеров v нет) — не берём в комнату, пусть перезапустит
    const v = Number(msg.v) || 1;
    if (v > COMPAT) { mustUpdate(); return; }
    if (v < COMPAT) {
      if (!this.outdated) { this.outdated = true; this._changed(); }
      return;
    }
    if (id === this.id) {
      // Две вкладки одного браузера взяли одну запись — эта берёт новый id
      if (msg.type === 'hi' && !this.connected) {
        const who = identityFor(this.room, this.host, true);
        this.id = who.id;
        if (this.host) { this.roster = [this.id]; this.hostId = this.id; }
        this.members.set(this.id, this._self());
        this._hi();
      }
      return;
    }
    this.lastSeen.set(id, Date.now());
    // Создатель перезапустился и потерял состав — участники партии снова в нём
    if (this.host && msg.type === 'ping' && !this.roster.includes(id) && this.roster.length < PARTY_MAX) {
      this.roster.push(id);
    }
    if (this.gone.has(id) && msg.type !== 'bye') {
      // Вернулся: команду получит обратно со следующего хода (_refreshCtl)
      this.gone.delete(id);
      this._refreshCtl();
      this._changed();
    }
    const game = this.game && msg.g === this.game.no && this.connected;
    switch (msg.type) {
      case 'hi': return this._onHi(msg);
      case 'roster': return this._onRoster(msg);
      case 'full': if (msg.to === this.id) { this.full = true; this._changed(); } return undefined;
      case 'start': return this._onStart(msg);
      case 'bye': return this._onBye(id);
      case 'ping': return this._onPing(msg);
      case 'sync': return game ? this._onSync(msg) : undefined;
      case 'state': return game ? this._onState(msg) : undefined;
      case 'trk': return game ? this._onTrk(msg) : undefined;
      case 'emote':
        return game && this.sceneReady && Number.isInteger(msg.team)
          ? this.scene?.showEmote?.(msg.team, msg.emote) : undefined;
      default: return undefined;
    }
  }

  _memberFrom(msg, prev = null) {
    return {
      id: msg.id,
      name: String(msg.name ?? prev?.name ?? 'Игрок').slice(0, 32),
      skin: msg.skin ?? prev?.skin ?? null,
      cos: msg.cos ? cleanEquipped(msg.cos) : prev?.cos ?? null,
      pid: msg.pid ?? prev?.pid ?? null,
    };
  }

  _onHi(msg) {
    this.members.set(msg.id, this._memberFrom(msg, this.members.get(msg.id)));
    if (msg.host && !this.host) this.hostId = msg.id;
    if (this.host && !this.roster.includes(msg.id)) {
      if (this.roster.length < PARTY_MAX) this.roster.push(msg.id);
      else this._send({ type: 'full', to: msg.id });
    }
    if (this.host) this._sendRoster();
    // Идёт бой, а он не в нём (опоздал, перезапустился) — расскажет любой,
    // кто сейчас в бою (не только старший: перезапуститься мог и он сам)
    if (this.connected && this.sceneReady && msg.g !== this.game.no) this._sendStart(false);
    this._changed();
  }

  _onRoster(msg) {
    if (this.host || !Array.isArray(msg.ids)) return;
    this.hostId = msg.id;
    this.roster = msg.ids.slice(0, PARTY_MAX);
    for (const m of msg.members ?? []) {
      if (m?.id && m.id !== this.id) this.members.set(m.id, this._memberFrom(m, this.members.get(m.id)));
    }
    this.raid = cleanRaid(msg.raid);
    this.n = cleanSeats(msg.n, this.raid);
    if (this.roster.includes(this.id)) this.full = false;
    this._changed();
  }

  _onBye(id) {
    this.gone.add(id);
    if (this.host) {
      this.roster = this.roster.filter((x) => x !== id);
      this._sendRoster();
    }
    this._refreshCtl();
    this._changed();
  }

  // ------------------------------------------------------------ старт партии

  /** Создатель: сколько мест (3 или 4, на босса — и двое). */
  setSeats(n) {
    if (!this.host) return;
    this.n = cleanSeats(n, this.raid);
    this._sendRoster();
    this._changed();
  }

  /** Создатель: бой на босса (id или 'random') или друг с другом (null). */
  setRaid(boss) {
    if (!this.host) return;
    this.raid = cleanRaid(boss);
    this.setSeats(this.n);
  }

  /** Можно ли начинать: друг с другом — от двоих, на босса — и одному с ботами. */
  get canStart() { return this.host && this.roster.length >= (this.raid ? 1 : 2); }

  /**
   * «Начать» (создатель): места — люди по порядку прихода, пустые до n —
   * боты. Зерно — новое случайное, номер партии — время.
   * @returns {boolean} начали ли
   */
  // Не begin(): это имя в контракте BattleNet занято (дуэль, combat.js зовёт
  // net.begin?.() на каждом выстреле) — партия перезапускалась бы на выстреле
  startGame() {
    if (!this.canStart) return false;
    const n = Math.max(this.n, Math.min(PARTY_MAX, this.roster.length));
    const seats = [];
    for (let i = 0; i < n; i++) {
      const id = this.roster[i];
      const m = id ? (this.members.get(id) ?? { id, name: 'Игрок' }) : null;
      seats.push(m ? { id, name: m.name, skin: m.skin ?? null, cos: m.cos ?? null } : null);
    }
    const seed = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    this._adopt({ no: Date.now(), seed, seats, n, raid: this.raid }, { fresh: true });
    this._sendStart(true);
    this.launch?.();
    return true;
  }

  /** Реванш: создатель начинает новую партию тем же составом; остальные ждут его. */
  wantRematch() {
    return this.startGame();
  }

  _sendStart(fresh) {
    const g = this.game;
    if (!g) return;
    this._send({
      type: 'start', seed: g.seed, seats: g.seats, n: g.n, raid: g.raid ?? null, ctl: this.ctl.slice(),
      gone: [...this.gone], fresh, no: g.no,
      // Партия ещё идёт: доигранную вернувшемуся запускать незачем
      live: Boolean(fresh || (this.sceneReady && this.scene?.turn?.state !== 'over')),
    });
  }

  /** Принять описание партии: место, кто ведёт, кто ушёл. */
  _adopt(game, { fresh, ctl = null, gone = [] }) {
    this.game = game;
    this.myTeam = (() => {
      const i = game.seats.findIndex((s) => s?.id === this.id);
      return i >= 0 ? i : null;
    })();
    const first = game.seats.find(Boolean)?.id ?? null;
    this.ctl = Array.isArray(ctl) && ctl.length === game.seats.length
      ? ctl.slice()
      : game.seats.map((s) => s?.id ?? first);
    this.gone = new Set(gone.filter((id) => id !== this.id));
    for (const s of game.seats) if (s && !this.members.has(s.id)) this.members.set(s.id, { ...s });
    const now = Date.now();
    for (const id of this.humans) if (!this.lastSeen.has(id) || fresh) this.lastSeen.set(id, now);
    this.lastTurn = 0;
    this.synced = Boolean(fresh);
    this.sceneReady = false;
    this.stream.clear();
  }

  _onStart(msg) {
    const no = Number(msg.no ?? msg.g);
    if (!Array.isArray(msg.seats) || !Number.isFinite(no)) return;
    if (this.game && this.game.no >= no) return;   // эту (или новее) уже знаем
    if (!msg.fresh && msg.live === false) return;  // доиграна — ждём следующую
    const seats = msg.seats.slice(0, PARTY_MAX).map((s) => (s?.id
      ? { id: s.id, name: String(s.name ?? 'Игрок').slice(0, 32), skin: s.skin ?? null, cos: s.cos ? cleanEquipped(s.cos) : null }
      : null));
    this._adopt({ no, seed: Number(msg.seed) >>> 0, seats, n: seats.length, raid: cleanRaid(msg.raid) },
      { fresh: Boolean(msg.fresh), ctl: msg.ctl, gone: msg.gone ?? [] });
    this._changed();
    if (this.myTeam !== null) this.launch?.();
  }

  // ------------------------------------------------------------ кто ведёт

  _markGone(id) {
    if (this.gone.has(id)) return;
    this.gone.add(id);
    this._refreshCtl();
    this._changed();
  }

  /**
   * Старший пересчитывает, кто ведёт команды: свою — её человек, если он
   * здесь, иначе — сам старший (ботом). Идущий ход живого ведущего не
   * трогаем: вернувшийся получит команду со следующего хода.
   */
  _refreshCtl() {
    if (!this.connected || !this.isChief) return;
    const cur = this.sceneReady ? this.scene?.turn?.currentTeam ?? -1 : -1;
    const alive = (id) => id === this.id || !this.gone.has(id);
    const next = this.game.seats.map((s, team) => {
      const have = this.ctl[team];
      if (team === cur && have && alive(have)) return have;
      return s && alive(s.id) ? s.id : this.id;
    });
    if (next.every((v, i) => v === this.ctl[i])) return;
    this._setCtl(next);
    this._ping();
  }

  /** Новый ctl; если мне досталась идущая команда — бот доигрывает её с запасом времени. */
  _setCtl(next) {
    const cur = this.scene?.turn?.currentTeam;
    const had = cur != null && this.drives(cur);
    this.ctl = next.slice();
    if (!this.sceneReady || cur == null || had || !this.drives(cur)) return;
    // Показывали запись этого хода — дальше его ведёт бот здесь, с того, что показано
    this.scene.trackAdopt?.();
    this.stream.clear();
    const t = this.scene.turn;
    if (t.state === 'aim') t.timeLeft = Math.max(t.timeLeft ?? 0, 15);
    this.scene.fx?.banner?.(`${this.nameOf(cur)} не в сети · ход доигрывает бот`, '#ffd166', 2200);
  }

  _onPing(msg) {
    if (!this.game || msg.g !== this.game.no) {
      // Партия у них другая (новее), а мы её пропустили — спросим
      if (msg.g > (this.game?.no ?? 0)) this._hi();
      return;
    }
    // Смотрим со стороны (опоздали к этой партии): кончилась — комната снова ждёт
    if (this.myTeam === null && msg.over && !this.game.over) { this.game.over = true; this._changed(); }
    if (!this.connected) return;
    if (msg.id === this.chief && !this.isChief && Array.isArray(msg.ctl)
        && msg.ctl.length === this.game.seats.length) {
      this.gone = new Set((msg.gone ?? []).filter((x) => x !== this.id && x !== msg.id));
      const same = msg.ctl.every((v, i) => v === this.ctl[i]);
      if (!same) this._setCtl(msg.ctl);
    }
    if (!this.sceneReady || !this.synced) return;
    const t = this.scene.turn;
    const behind = msg.turn > t.turnNumber || (msg.over && t.state !== 'over');
    if (behind) this.requestSync(false, msg.id);
  }

  // ------------------------------------------------------------ ход

  /**
   * Попросить полное состояние. Отвечает тот, кого спросили (to), без
   * адреса — старший. Не чаще раза в три секунды.
   */
  requestSync(force = false, to = null) {
    if (!this.connected) return false;
    const now = Date.now();
    if (now - this.lastSyncAsk < 3000) return false;
    this.lastSyncAsk = now;
    if (force) this.forceFull = true;
    const ask = to ?? (this.isChief ? this.humans.find((id) => id !== this.id && !this.gone.has(id)) : this.chief);
    if (!ask || ask === this.id) return false;
    this._send({ type: 'sync', to: ask });
    return true;
  }

  _onSync(msg) {
    if (msg.to !== this.id || !this.sceneReady || !this.scene?.turn) return;
    const state = captureState(this.scene);
    state.explosions = this.scene.explosionHistory.slice();
    state.full = true;
    this._send({ type: 'state', state, hash: stateHash(state) });
  }

  /** Кусок записи хода — в очередь показа (как в net/session.js _onTrk). */
  _onTrk(msg) {
    if (!this.sceneReady || !(msg.turn >= this.lastTurn)) return;
    this.stream.push(msg);
  }

  /** Снимок хода — как в net/session.js _onState (там подробности). */
  _onState(msg) {
    if (!this.sceneReady || !msg.state) return;
    if (msg.state.full && this.synced && !this.forceFull) {
      const t = this.scene.turn;
      const behind = msg.state.turn > t.turnNumber || (msg.state.over && t.state !== 'over');
      if (!behind) return;
    }
    this.stream.finish(msg, () => this._applyState(msg));
  }

  _applyState(msg) {
    this.forceFull = false;
    if (msg.state.full) {
      this.scene.explosionHistory = (msg.state.explosions ?? []).slice();
      this.synced = true;
    } else {
      this.scene.explosionHistory.push(...(msg.state.explosions ?? []));
    }
    applyState(this.scene, msg.state);
    this.lastTurn = msg.state.turn;
    if (msg.state.over) {
      const winner = this.scene.checkVictory();
      if (winner !== null && this.scene.turn.state !== 'over') this.scene.turn._gameOver(winner);
    }
    this._refreshCtl();
    const mine = stateHash(captureState(this.scene));
    if (mine !== msg.hash) {
      console.warn('[net] состояние разошлось', mine, '!=', msg.hash);
      // Сервер копит отчёты о рассинхроне: сообщение без чисел (по нему склеиваются), данные — отдельно
      reportProblem('desync', 'лобби: состояние разошлось', {
        room: this.room, turn: this.scene.turn?.turnNumber, mine, theirs: msg.hash,
      });
      this.onDiverge?.(mine, msg.hash);
      const turnNo = this.scene.turn.turnNumber;
      if (!msg.state.full && !this.myTurn && this.healedTurn !== turnNo) {
        this.healedTurn = turnNo;
        this.requestSync(true, msg.id);
      }
    }
  }

  /** Шаги, выстрел и деление — в записи хода (sendTrack); заглушки контракта BattleNet. */
  sendMove() {}
  sendSplit() {}
  sendShot() {}

  /** Кусок записи хода, который веду я (сам или ботом). */
  sendTrack(chunk) {
    if (this.connected) this._send({ type: 'trk', ...chunk });
  }

  /** Ход отыгран: снимок шлёт тот, кто вёл эту команду (сам или ботом); запись — раньше него. */
  sendState(actedTeam) {
    if (!this.connected || !this.drives(actedTeam)) return;
    const end = this.scene.trackFinish?.()?.end;
    const state = captureState(this.scene);
    this.lastTurn = state.turn;
    this._send({ type: 'state', state, hash: stateHash(state), ...(Number.isFinite(end) ? { tend: end } : {}) });
    this._refreshCtl();
  }

  sendEmote(id) {
    if (this.connected) this._send({ type: 'emote', emote: String(id).slice(0, 12), team: this.myTeam });
  }

  /** Вернулись из фона: сокет подтолкнуть, состояние попросить. */
  resume() {
    if (this.dead) return;
    if (globalThis.document?.hidden) { this.hiddenAt ||= Date.now(); return; }
    this.hiddenAt = 0;
    this.transport.reconnect?.();
    this.lastSyncAsk = 0;
    setTimeout(() => (this.connected ? this.requestSync() : this._hi()), 800);
  }

  /** Сцена ушла из боя обратно в комнату: показ чужих ходов больше не нужен. */
  detachScene() {
    this.scene = null;
    this.sceneReady = false;
    this.stream.clear();
  }

  /** Партия доиграна — запись комнаты нужна дальше (следующая партия), забывать нечего. */
  forget() {}

  /** Уйти из комнаты: остальным — bye, запись о комнате — долой. */
  destroy() {
    if (this.dead) return;
    this._send({ type: 'bye' });
    this.dead = true;
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    globalThis.removeEventListener?.('visibilitychange', this._resume);
    globalThis.removeEventListener?.('online', this._resume);
    const rec = readRec();
    if (rec?.room === this.room) {
      try { localStorage.removeItem(KEY); } catch { /* — */ }
    }
    this.transport.close();
  }
}
