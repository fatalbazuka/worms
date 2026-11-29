import { captureState, applyState, applyCommand, applyMove, mixAmmo, smoothable } from './protocol.js';
import { towerMatch } from '../core/match.js';
import { STATE } from '../core/TurnManager.js';
import { CFG } from '../config.js';
import { fetchDuel, sendDuelTurn, sendDuelBotTurn, ApiError } from './server.js';
import { Bot } from '../ai/Bot.js';

/** Уровень ИИ для хода соперника-бота (server/simbots.mjs SIM_LEVELS). */
const SIM_AI = { weak: 'rookie', mid: 'fighter', strong: 'sniper' };

/**
 * Дуэль по переписке на стороне игры (сервер — server/duels.mjs).
 *
 * Сессия притворяется сетевой (те же поля, что у NetSession), поэтому вся
 * сетевая логика сцены работает как есть: в чужой ход ходить нельзя,
 * очередь двигает тот, кто ходил, чужой выстрел показывается приказом, а
 * итог берётся из снимка.
 *
 * Открыли дуэль — партия собирается с нуля:
 *   1. сцена строится с зерна дуэли — карта, бойцы, первый ход у всех одни;
 *   2. ходы из истории накатываются мгновенно — снимок за снимком, пропуск
 *      — просто передача очереди (как «время вышло» без единого действия);
 *   3. последний ход соперника показывается по приказам в обычном темпе —
 *      «повтор хода соперника», — и в конце приходит его снимок;
 *   4. дальше ходит игрок: всё, что он делает (шаги, трос, оружие, прицел,
 *      выстрел), пишется со временем от начала хода — это те же сообщения,
 *      что онлайн шлёт сопернику, — а когда ход затих, на сервер уходят
 *      приказы и снимок итога.
 *
 * Почему не одни приказы: физика идёт по кадровой дельте, и на другом
 * телефоне тот же выстрел ляжет чуть иначе (так же и в онлайне,
 * net/protocol.js). Снимок — истина, приказы — картинка.
 *
 * Свёртка (turnHash) — после каждого хода: у ходившего — по живой партии,
 * у восстановившего — по собранной из истории. Не совпало — пишем в
 * консоль и на сервер (prevHash со следующим ходом) и играем дальше по
 * истории сервера: она одна на двоих, и земля каждый раз собирается из неё
 * заново, так что расхождение не копится от хода к ходу.
 */

/** Описание партии для сцены: башня, как в онлайне, своё зерно. */
/**
 * Дуэль — та же башня, но ход длиннее: никто не ждёт за экраном, а
 * открывают её между делом — осмотреться, пройти, прицелиться.
 */
export const DUEL_TURN_TIME = 60;

export function duelMatch(duel) {
  const m = towerMatch(null);
  // Арсенал боя — в дуэлях по новым правилам (сервер: duel.rules >= 2):
  // начатая раньше доигрывается без него, её патроны уже в истории ходов
  return {
    ...m, mode: 'duel', seed: duel.seed, duelId: duel.id,
    rules: {
      ...m.rules, turnTime: DUEL_TURN_TIME, loadout: (duel.rules ?? 1) >= 2,
      // Тактика — с правил 3; начатые раньше доигрываются по старым
      ...((duel.rules ?? 1) >= 3 ? {} : { tactics: false, hook: 3, walk: null }),
    },
  };
}

/** Самые длинные паузы в повторе чужого хода: думал он долго, смотреть — нет. */
const MAX_GAP = 1200;
/** Дорога до выстрела в повторе — не дольше этого, мс. */
const SHOW_MAX = 8000;
/** Шагов в записи хода не больше — иначе ход не влезет в запрос. */
const MAX_MOVES = 160;
const POLL_MS = 10_000;
/** Ход не ушёл и после всех попыток — лежит на устройстве (flushPendingTurns). */
const OFFLINE = 'нет связи — ход отправится, когда откроешь игру снова';

// ------------------------------------------------------------- свёртка

/**
 * Свёртка итога хода: очередь, ветер, бойцы (координаты и здоровье по
 * целым), патроны, ящики, мины, батуты и земля. Земля — не только верхняя
 * кромка (terrain.hash), но и этажи: по каждому восьмому столбцу — где
 * твердь сменяется пустотой, первые восемь раз сверху.
 */
export function turnHash(scene) {
  const s = captureState(scene);
  let h = 2166136261;
  const mix = (n) => { h ^= n | 0; h = Math.imul(h, 16777619); };
  mix(s.turn); mix(s.team); mix(s.worm); mix(s.wind); mix(s.over ? 1 : 0);
  for (const w of s.worms) { mix(w.x); mix(w.y); mix(w.hp); mix(w.alive ? 1 : 0); if (w.guard) mix(7); }
  for (const row of s.ammo) mixAmmo(mix, row);
  for (const c of s.crates) { mix(c.x); mix(c.y); mix(c.weapon ?? -1); }
  for (const m of s.mines) { mix(m.x); mix(m.y); mix(m.armed ? 1 : 0); }
  for (const sp of s.springs) { mix(sp.x); mix(sp.y); mix(sp.uses ?? -1); }
  for (const g of s.gas ?? []) { mix(g.x); mix(g.y); mix(g.turns); }
  const t = scene.terrain;
  for (let x = 4; x < t.width; x += 8) {
    let was = 0, flips = 0;
    for (let y = 0; y < t.height && flips < 8; y++) {
      const v = t.solid[y * t.width + x];
      if (v !== was) { mix(y); was = v; flips++; }
    }
  }
  return (h >>> 0).toString(16);
}

// ------------------------------------------------------- память устройства

const KEY = 'worms.duels.v1';
// pending — свои ходы, pendingBot — ходы соперника-бота, разыгранные здесь
const emptyStore = () => ({ rewarded: [], stats: {}, pending: {}, pendingBot: {} });

function readStore() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return v && typeof v === 'object' ? { ...emptyStore(), ...v } : emptyStore();
  } catch { return emptyStore(); }
}

function writeStore(st) {
  st.rewarded = st.rewarded.slice(-100);
  try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* инкогнито */ }
}

/** Ход, который не дошёл до сервера: отправим при следующем открытии. */
export function pendingTurn(id) { return readStore().pending[id] ?? null; }

function setPending(id, payload, slot = 'pending') {
  const st = readStore();
  if (payload) st[slot][id] = payload; else delete st[slot][id];
  writeStore(st);
}

/**
 * Сервер ход рассмотрел и отказал — слать его снова незачем. Сюда не
 * входят 401 (сессия истекла — после входа уйдёт), 408 и 429 (подождать):
 * раньше на них ход выбрасывался, как будто его отвергли.
 */
function refused(e) {
  return e instanceof ApiError && e.status >= 400 && e.status < 500 && ![401, 408, 429].includes(e.status);
}

/** Дослать ходы, которые не дошли (оборвалась сеть, закрыли игру). */
export async function flushPendingTurns() {
  const st = readStore();
  for (const id of new Set([...Object.keys(st.pendingBot), ...Object.keys(st.pending)])) {
    // Сначала ход соперника-бота: без него сервер отказал бы и своему ходу
    if (st.pendingBot[id] && !(await deliver(id, st.pendingBot[id], sendDuelBotTurn, 'pendingBot'))) continue;
    if (st.pending[id]) await deliver(id, st.pending[id], sendDuelTurn, 'pending');
  }
}

/** Дослать один отложенный ход. @returns {Promise<boolean>} false — нет сети, ход ждёт на устройстве */
async function deliver(id, payload, send, slot) {
  try {
    await send(id, payload);
  } catch (e) {
    // Сервер ход знает и не примет (не тот ход, дуэль окончена) — забываем
    if (!refused(e)) return false;
  }
  setPending(id, null, slot);
  return true;
}

// --------------------------------------------------------------- сессия

export class DuelSession {
  constructor(duel) {
    this.duel = duel;
    this.isDuel = true;
    this.myTeam = duel.me;
    const o = duel.opponent;
    this.opponent = { id: o?.id ?? null, name: o?.name ?? 'Соперник', rating: 1000, skin: o?.skin ?? null, cos: null };
    this.paired = true;
    this.synced = true;
    this.sceneReady = true;
    this.ready = false;        // история ещё не восстановлена — ходить нельзя
    this.phase = 'replay';     // replay | botplay | play | sent | wait | over
    this.rec = null;           // запись своего хода
    this.started = false;      // игрок начал ход — до этого часы хода стоят
    this.showing = false;      // идёт показ хода — его можно пропустить
    this.skip = false;
    this._skipped = new Promise((resolve) => { this._skipNow = resolve; });
    this.prevHash = null;      // свёртка после последнего восстановленного хода
    this.prevTurn = null;      // и какой это был ход
    this.checks = [];          // [{n, mine, theirs}] — для тестов и отладки
    this.onPhase = null;       // сцена подписывается: показать «ход отправлен»
    // «Пересмотреть ход»: последний ход показывается заново, даже если он свой
    this.forceShow = Boolean(duel.replayLast);
  }

  /** Есть что пересмотреть, и это не сотрёт начатый ход. */
  get canRewatch() {
    if (!(this.duel.turns ?? []).length) return false;
    // Свой ход: пересмотреть можно, пока к нему не притронулся (часы ещё
    // стоят). Начал ходить — кнопки нет: она внизу, ровно там, куда тянут
    // рычаг прицела, и отпускание над ней сбрасывало ход в повтор соперника
    if (this.phase === 'play') return !this.started;
    return this.phase === 'wait' || this.phase === 'sent' || this.phase === 'over';
  }

  get connected() { return true; }
  get peerLost() { return false; }
  get peerSilence() { return 0; }
  get myTurn() { return this.scene?.turn.currentTeam === this.myTeam; }
  /** Чей ход сейчас пишется: свой, а пока разыгрывается ход соперника-бота — его. */
  get recTeam() { return this.phase === 'botplay' ? this.botTeam : this.myTeam; }
  get recording() { return (this.phase === 'play' || this.phase === 'botplay') && Boolean(this.rec); }

  requestSync() { return false; }
  sendEmote() {}
  wantRematch() {}
  forget() {}
  destroy() { this.dead = true; }

  /** Сцена готова: восстанавливаем партию. */
  attach(scene) {
    this.scene = scene;
    this._loadStats();
    this._wait(250).then(() => this.replay());
  }

  /**
   * Пауза по настоящим часам, а не по часам сцены: на слабом телефоне
   * Phaser под нагрузкой отдаёт ровные 16 мс на кадр, и секунда повтора
   * растянулась бы на минуту. Сессию закрыли — ожидание просто не кончится.
   */
  _wait(ms) {
    return new Promise((resolve) => {
      if (this.dead) return;
      setTimeout(() => { if (!this.dead) resolve(); }, ms);
    });
  }

  async _until(fn, timeout) {
    const t0 = performance.now();
    while (!fn() && !this.skip && performance.now() - t0 < timeout) await this._wait(100);
  }

  /** Пауза внутри повтора: «Пропустить» обрывает её сразу. */
  _pause(ms) {
    if (this.skip) return Promise.resolve();
    return Promise.race([this._wait(ms), this._skipped]);
  }

  /** «Пропустить повтор»: остаток хода — сразу итогом, без показа. */
  skipShow() {
    if (!this.showing || this.skip) return;
    this.skip = true;
    this._skipNow?.();
  }

  _setPhase(p) {
    this.phase = p;
    this.onPhase?.(p);
  }

  // ---------------------------------------------------------- восстановление

  /**
   * Ход соперника-бота: его ведёт тот же ИИ, что в бою с ботом (ai/Bot.js),
   * а запись идёт так же, как свой ход. Для игрока это повтор хода соперника.
   */
  _botTurn(bt) {
    const s = this.scene;
    this.botTeam = bt.team;
    s.bots = s.bots ?? [];
    s.bots[bt.team] = new Bot(s, SIM_AI[bt.level] ?? 'fighter');
    this.rec = { n: this.duel.turn, t0: performance.now(), cmds: [], lastMove: 0 };
    this.ready = true;
    this.started = true;
    s.turn.timeLeft = s.turnTime;
    s.fx.banner('Повтор хода соперника', '#ffd166', 1800);
    s.followTarget = s.turn.activeWorm;
    this._setPhase('botplay');
  }

  /** Бот сходил: ход — на сервер от его имени, а здесь — сразу свой ход. */
  _botDone() {
    const s = this.scene;
    this._flushMove();
    const state = captureState(s);
    state.frozen = s.worms.map((w) => (w.frozen ? 1 : 0));
    const over = s.turn.state === STATE.OVER;
    const payload = {
      turn: this.rec.n, cmds: thin(this.rec.cmds, movesBudget(state)), state, hash: turnHash(s), prevHash: this.prevHash, prevTurn: this.prevTurn,
      over, ...(over ? { winner: s.checkVictory() ?? -1 } : {}),
    };
    this.prevHash = payload.hash;
    this.prevTurn = payload.turn;
    if (s.bots) s.bots[this.botTeam] = null;
    this.duel = { ...this.duel, turn: payload.turn + 1, botTurn: null,
      turns: [...(this.duel.turns ?? []), { n: payload.turn, team: this.botTeam, kind: 'move', cmds: payload.cmds, state, hash: payload.hash }] };
    // Ход бота лежит на устройстве, пока сервер его не принял: без него
    // сервер не примет и следующий свой ход (см. _upload, flushPendingTurns)
    this._botPayload = payload;
    setPending(this.duel.id, payload, 'pendingBot');
    this._botUpload = this._sendBot(payload);
    this.rec = null;
    if (over) {
      this._botUpload.then((ok) => { if (!this.dead) this.scene?.onDuelSent?.(ok, ok ? '' : OFFLINE); });
      this._setPhase('over');
      return;
    }
    // Свой ход — как после повтора: часы стоят, пока не начал
    this.rec = { n: payload.turn + 1, t0: performance.now(), cmds: [], lastMove: 0 };
    s.turn.timeLeft = s.turnTime;
    this.started = false;
    this.ready = true;
    this._setPhase('play');
    s.onTurnBegin?.();
  }

  async replay() {
    const s = this.scene;
    const turns = this.duel.turns ?? [];
    const last = turns.at(-1);
    // Последний ход соперника — показом; всё, что до него, — мгновенно
    const show = Boolean(last && (last.team !== this.myTeam || this.forceShow));
    s.fastForward = true;
    // Длинная история — порциями между кадрами: одним куском на телефоне
    // экран замирал на полсекунды и больше, прежде чем начинался повтор
    let budget = performance.now();
    for (const t of show ? turns.slice(0, -1) : turns) {
      this._applyInstant(t);
      if (performance.now() - budget > 24) {
        await new Promise((r) => requestAnimationFrame(() => r()));
        if (this.dead) return;
        budget = performance.now();
      }
    }
    s.fastForward = false;
    if (show && s.turn.state !== STATE.OVER) await this._show(last);
    else if (show) this._applyInstant(last);
    if (this.dead) return;
    this._settle();
  }

  /** Ход из истории — сразу итогом: снимок или передача очереди. */
  _applyInstant(t) {
    const s = this.scene;
    if (t.kind === 'skip') { this._pass(); return; }
    if (!t.state) return;
    s.explosionHistory.push(...(t.state.explosions ?? []));
    applyState(s, t.state);
    // Заморозка снежком в снимок онлайна не входит, а пропуск хода от неё зависит
    (t.state.frozen ?? []).forEach((f, i) => { if (s.worms[i]) s.worms[i].frozen = Boolean(f); });
    if (t.state.over && s.turn.state !== STATE.OVER) {
      const winner = s.checkVictory();
      s.turn._gameOver(winner ?? this.duel.winner ?? -1);
    }
    this._check(t);
  }

  /** Пропуск: очередь дальше, как будто время хода вышло без единого действия. */
  _pass() {
    const s = this.scene;
    if (s.turn.state === STATE.OVER) return;
    s.turn.next();
    s.explosionLog = [];
  }

  _check(t) {
    if (!t.hash) return;
    const mine = turnHash(this.scene);
    this.prevHash = mine;
    this.prevTurn = t.n;
    this.checks.push({ n: t.n, mine, theirs: t.hash });
    if (mine !== t.hash) {
      console.warn('[duel] состояние разошлось', `ход ${t.n}`, mine, '!=', t.hash);
      this.scene.onDuelDiverge?.(t.n);
    }
  }

  /** Повтор хода соперника: его шаги, трос, прицел и выстрел — в обычном темпе. */
  async _show(t) {
    const s = this.scene;
    const own = t.team === this.myTeam;
    s.fx.banner(t.kind === 'skip' ? `${own ? 'Ты не успел' : `${this.opponent.name} не успел`} — ход пропущен`
      : own ? 'Повтор твоего хода' : 'Повтор хода соперника', '#ffd166', 1800);
    s.followTarget = s.turn.activeWorm;
    this.showing = true;
    await this._pause(t.kind === 'skip' ? 1400 : 700);
    if (t.kind === 'skip') { this.showing = false; this._pass(); return; }
    const cmds = (t.cmds ?? []).slice().sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
    let at = cmds[0]?.at ?? 0;
    let shot = false;
    // Соперник мог ходить минуту — смотреть это минуту незачем: дорога до
    // выстрела сжимается до SHOW_MAX, сам выстрел идёт в обычном темпе
    const gaps = cmds.map((c, i) => (i ? Math.max(0, Math.min(MAX_GAP, (c.at ?? 0) - (cmds[i - 1].at ?? 0))) : 0));
    const firstShot = cmds.findIndex((c) => c.k === 'shot');
    const walk = gaps.slice(0, firstShot < 0 ? gaps.length : firstShot + 1).reduce((a, b) => a + b, 0);
    const speed = walk > SHOW_MAX ? SHOW_MAX / walk : 1;
    let last = null;     // последний показанный шаг: от него ведём к следующему
    for (const [i, c] of cmds.entries()) {
      if (this.dead) return;
      if (this.skip) break;
      const gap = gaps[i] * (firstShot < 0 || i <= firstShot ? speed : 1);
      at = c.at ?? at;
      if (c.k === 'move' && last && gap > 40 && smoothable(last, c.m)) {
        // Шаги записаны раз в 100 мс: показывать их как есть — боец прыгал
        // рывками. Ведёт его сцена — каждый кадр, по настоящим часам
        // (GameScene.followMove): таймер раз в 16 мс с кадрами не совпадал,
        // и на телефоне боец то дёргался дважды за кадр, то стоял
        s.followMove(c.m, gap);
        await this._pause(gap);
      } else if (gap > 16) await this._pause(gap);
      if (this.skip) break;
      if (c.k === 'move') { s.followMove(c.m, 0); last = c.m; }
      else if (c.k === 'shot') shot = applyCommand(s, c.cmd) || shot;
      else if (c.k === 'split') s.remoteSplit?.({ turn: c.turn, t: c.t });
    }
    // Дождаться, пока у нас всё долетит и уляжется, — не дольше 15 секунд
    if (shot) {
      await this._until(() => s.turn.state === STATE.RESOLVE && s.projectiles.length === 0
        && s.turn.resolveTimer >= CFG.RESOLVE_SETTLE && s.worms.every((w) => w.settled), 15000);
    }
    if (!this.skip) await this._wait(400);
    s.followMove(null);
    this.showing = false;
    this._applyInstant(t);
  }

  /** История восстановлена: кому что делать дальше. */
  _settle() {
    const s = this.scene;
    const d = this.duel;
    if (d.status === 'finished' || d.status === 'cancelled' || s.turn.state === STATE.OVER) {
      this._setPhase('over');
      if (s.turn.state !== STATE.OVER) {
        // Сдался или пропустил три хода — боем это не видно, итог от сервера
        if (d.reason === 'resign') s.fx.banner(d.winner === this.myTeam ? 'Соперник сдался' : 'Ты сдался', '#ffd166', 2600);
        if (d.reason === 'timeout') s.fx.banner('Три хода пропущено подряд', '#ffd166', 2600);
        s.turn._gameOver(d.winner ?? -1);
      }
      return;
    }
    // Ход соперника-бота наступил: разыгрываем его здесь и показываем как
    // повтор, потом — свой ход
    if (d.botTurn && d.status === 'active' && s.turn.currentTeam === d.botTurn.team && s.turn.state !== STATE.OVER) {
      this._botTurn(d.botTurn);
      return;
    }
    if (d.myTurn) {
      if (s.turn.turnNumber !== d.turn || s.turn.currentTeam !== this.myTeam) {
        console.warn('[duel] очередь не сошлась с сервером', s.turn.turnNumber, d.turn, s.turn.currentTeam);
        s.turn.turnNumber = d.turn;
      }
      this.rec = { n: d.turn, t0: performance.now(), cmds: [], lastMove: 0 };
      // Часы хода — полные и стоят, пока игрок не начал (begin): дуэль
      // открывают между делом, и ход не должен уходить, пока смотришь на поле
      s.turn.timeLeft = s.turnTime;
      this.started = false;
      this.ready = true;
      this._setPhase('play');
      // Начало своего хода: заморозка, подсказка «твой ход», вибрация
      if ((d.turns ?? []).length) s.onTurnBegin?.();
      return;
    }
    this._setPhase('wait');
    this._poll();
  }

  // ------------------------------------------------------------- свой ход

  _at() { return Math.round(performance.now() - this.rec.t0); }

  /** Игрок начал свой ход (первое касание, шаг, клавиша) — часы пошли. */
  begin() {
    if (this.phase !== 'play' || this.started) return;
    this.started = true;
    if (this.rec) this.rec.t0 = performance.now();
  }

  sendMove(m) {
    if (!this.recording || !m) return;
    const r = this.rec;
    const t = this._at();
    const prev = r.lastM;
    // Раз в ~100 мс (показ доводит между ними плавно), но смена троса,
    // оружия или повиса — сразу. Слишком частый шаг не выбрасывается, а
    // ждёт (pending): раньше он терялся насовсем, а сцена считала его
    // отправленным и больше не слала — и последняя точка, где боец встал,
    // в запись не попадала. В повторе он не доходил и прыгал на место.
    const sharp = prev && (String(prev.zip) !== String(m.zip) || prev.hang !== m.hang || prev.weapon !== m.weapon);
    if (t - r.lastMove < 80 && !sharp) { r.pending = { k: 'move', at: t, m }; return; }
    r.pending = null;
    r.lastMove = t;
    r.lastM = m;
    r.cmds.push({ k: 'move', at: t, m });
  }

  /** Отложенный шаг — в запись: перед выстрелом и в конце хода. */
  _flushMove() {
    const r = this.rec;
    if (!r?.pending) return;
    r.cmds.push(r.pending);
    r.lastMove = r.pending.at;
    r.lastM = r.pending.m;
    r.pending = null;
  }

  sendShot(cmd) {
    if (!this.recording) return;
    this._flushMove();
    this.rec.cmds.push({ k: 'shot', at: this._at(), cmd });
  }

  /**
   * Взрыв своего хода — в историю: где, кого и на сколько задел. В показе
   * хода не участвует (там приказы и снимок), нужен для разбора партии:
   * /duellog у бота покажет, попал выстрел или прошёл мимо.
   */
  noteBoom(b) {
    if (!this.recording) return;
    if (this.rec.cmds.filter((c) => c.k === 'boom').length >= 24) return;
    this.rec.cmds.push({ k: 'boom', at: this._at(), ...b });
  }

  sendSplit(m) {
    if (!this.recording) return;
    this._flushMove();
    this.rec.cmds.push({ k: 'split', at: this._at(), turn: m.turn, t: m.t });
  }

  /** Ход отыгран и очередь передана — на сервер. */
  sendState(actedTeam) {
    if (this.phase === 'botplay' && actedTeam === this.botTeam && this.rec) { this._botDone(); return; }
    if (this.phase !== 'play' || actedTeam !== this.myTeam || !this.rec) return;
    const s = this.scene;
    this._flushMove();
    const state = captureState(s);
    state.frozen = s.worms.map((w) => (w.frozen ? 1 : 0));
    const over = s.turn.state === STATE.OVER;
    const payload = {
      turn: this.rec.n, cmds: thin(this.rec.cmds, movesBudget(state)), state, hash: turnHash(s), prevHash: this.prevHash, prevTurn: this.prevTurn,
      over, ...(over ? { winner: s.checkVictory() ?? -1 } : {}),
    };
    this.prevHash = payload.hash;
    this.prevTurn = payload.turn;
    this.ready = false;
    this.rec = null;
    this._saveStats();
    setPending(this.duel.id, payload);
    this._setPhase(over ? 'over' : 'sent');
    this._upload(payload);
  }

  /**
   * Ход соперника-бота — на сервер.
   * @returns {Promise<boolean>} true — сервер его принял (или отверг насовсем);
   *   false — нет сети, ход остался на устройстве
   */
  _sendBot(payload) {
    const id = this.duel.id;
    const done = () => { setPending(id, null, 'pendingBot'); this._botPayload = null; return true; };
    return sendDuelBotTurn(id, payload)
      .then((r) => { if (r?.duel) this.duel = { ...this.duel, ...r.duel, turns: this.duel.turns }; return done(); })
      .catch((e) => {
        console.warn('[duel] ход соперника не записан', e.message);
        return refused(e) ? done() : false;
      });
  }

  async _upload(payload, tries = 0) {
    try {
      // Ход соперника-бота, разыгранный здесь, должен уйти первым. Не дошёл —
      // ещё раз: без него сервер ответил бы «этот ход уже не твой», и свой
      // ход пропал бы
      if (this._botUpload) { await this._botUpload; this._botUpload = null; }
      if (this._botPayload && !(await this._sendBot(this._botPayload))) throw new ApiError('сервер недоступен', 0);
      const r = await sendDuelTurn(this.duel.id, payload);
      setPending(this.duel.id, null);
      this.duel = { ...this.duel, ...r.duel, turns: [...(this.duel.turns ?? []), { n: payload.turn, team: this.myTeam, kind: 'move', cmds: payload.cmds, state: payload.state, hash: payload.hash }] };
      this.uploaded = true;
      // Сессию закрыли, пока ход летел (ушли в меню, открыли другую дуэль):
      // сцена уже другая, ход на сервере — ей сообщать нечего
      if (this.dead) return undefined;
      this.scene?.onDuelSent?.(true);
      if (!payload.over) this._poll();
    } catch (e) {
      if (refused(e)) {
        setPending(this.duel.id, null);
        if (!this.dead) this.scene?.onDuelSent?.(false, e.message);
        return undefined;
      }
      // Сеть: пробуем ещё, ход лежит на устройстве и уйдёт при следующем открытии
      if (tries < 5 && !this.dead) {
        await new Promise((r) => setTimeout(r, 2000 * (tries + 1)));
        return this._upload(payload, tries + 1);
      }
      if (!this.dead) this.scene?.onDuelSent?.(false, OFFLINE);
    }
    return undefined;
  }

  /**
   * Ждём соперника, глядя в дуэль: раз в десять секунд спрашиваем сервер.
   * Сходил — сцена собирается заново и показывает его ход. Пока мы
   * спрашиваем, сервер знает, что мы смотрим, и бот нам не пишет.
   */
  async _poll() {
    if (this.polling) return;
    this.polling = true;
    while (!this.dead) {
      await this._wait(POLL_MS);
      if (this.dead) break;
      let fresh = null;
      try { fresh = await fetchDuel(this.duel.id); } catch { continue; }
      if (this.dead || !fresh) break;
      // Сменился ход, итог — или наступил ход соперника-бота (его разыграем здесь)
      if (fresh.turn !== this.duel.turn || fresh.status !== this.duel.status || (fresh.botTurn && !this.duel.botTurn)) {
        this.scene.onDuelUpdate?.(fresh);
        break;
      }
    }
    this.polling = false;
  }

  // ------------------------------------------------- награды и счётчики боя

  /** Монеты, опыт и задания за дуэль — один раз на устройстве. @returns {boolean} можно ли дать */
  claimReward() {
    const st = readStore();
    if (st.rewarded.includes(this.duel.id)) return false;
    st.rewarded.push(this.duel.id);
    delete st.stats[this.duel.id];
    writeStore(st);
    return true;
  }

  /** Попадания и урон для заданий копятся через все свои ходы этой дуэли. */
  _loadStats() {
    const saved = readStore().stats[this.duel.id];
    if (saved && this.scene?.battleStats) Object.assign(this.scene.battleStats, saved);
  }

  _saveStats() {
    const st = readStore();
    st.stats[this.duel.id] = { ...this.scene.battleStats };
    writeStore(st);
  }
}

/**
 * Сколько шагов влезет в запрос: сервер берёт ход до 96 КБ, снимок
 * поля тоже там. Шаг в JSON — около 150 байт.
 */
export function movesBudget(state) {
  const room = 80_000 - JSON.stringify(state ?? {}).length;
  return Math.max(MAX_MOVES, Math.min(400, Math.floor(room / 150)));
}

/**
 * Шагов слишком много — прореживаем, но так, чтобы движение не пропадало:
 * всегда остаются первый и последний шаг, смена троса, повиса, оружия и
 * бойца (раньше прореживание выкидывало их, и рывок по тросу в повторе
 * исчезал), шаг прямо перед выстрелом и делением ракеты. Из остальных —
 * сначала уходят те, где боец стоял и только вёл прицел, потом — через один.
 */
export function thin(cmds, max = MAX_MOVES) {
  const moves = cmds.filter((c) => c.k === 'move');
  if (moves.length <= max) return cmds;
  const keep = new Set();
  const key = (m) => `${m.worm}|${m.zip}|${m.hang}|${m.weapon}`;
  moves.forEach((c, i) => {
    const prev = moves[i - 1], next = moves[i + 1];
    if (!prev || !next || key(prev.m) !== key(c.m) || key(next.m) !== key(c.m)) keep.add(c);
  });
  cmds.forEach((c, i) => {
    if (c.k === 'move' || i === 0) return;
    const before = cmds.slice(0, i).findLast((x) => x.k === 'move');
    if (before) keep.add(before);
  });
  // Остальные: сперва — где боец сдвинулся, потом — где только целился
  const rest = moves.filter((c) => !keep.has(c));
  const moved = rest.filter((c, i) => {
    const p = moves[moves.indexOf(c) - 1]?.m;
    return p && (p.x !== c.m.x || p.y !== c.m.y);
  });
  const still = rest.filter((c) => !moved.includes(c));
  for (const group of [moved, still]) {
    const room = max - keep.size;
    if (room <= 0) break;
    if (group.length <= room) { group.forEach((c) => keep.add(c)); continue; }
    const step = group.length / room;
    for (let j = 0; j < room; j++) keep.add(group[Math.floor(j * step)]);
  }
  return cmds.filter((c) => c.k !== 'move' || keep.has(c));
}
