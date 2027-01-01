import { captureState, applyState, applyCommand, smoothable } from './protocol.js';
import { turnHashOf } from './hash.js';
import { movesBudget, thin, TURN_BYTES } from './duelRecord.js';
import { setPending, refused, markRewarded, loadStats, saveStats, duelSettled } from './duelStore.js';
import { towerMatch, islandsMatch } from '../core/match.js';
import { STATE } from '../core/TurnManager.js';
import { CFG } from '../config.js';
import { fetchDuel, sendDuelTurn, sendDuelBotTurn, confirmDuelEnd, ApiError } from './server.js';
import { Bot } from '../ai/Bot.js';
import { styleFor } from '../ai/styles.js';
import { WEAPONS } from '../weapons/index.js';
import { reportProblem } from '../platform/report.js';

/**
 * Дуэль по переписке на стороне игры (сервер — server/duels.mjs).
 *
 * Сессия притворяется сетевой (те же поля, что у NetSession, — контракт
 * BattleNet в net/session.js), поэтому вся сетевая логика сцены работает
 * как есть: в чужой ход ходить нельзя, очередь двигает тот, кто ходил,
 * чужой выстрел показывается приказом, а итог берётся из снимка.
 *
 * Открыли дуэль — партия собирается с нуля:
 *   1. сцена строится с зерна дуэли — карта, бойцы, первый ход у всех одни;
 *   2. ходы из истории накатываются мгновенно — снимок за снимком, пропуск
 *      — просто передача очереди (как «время вышло» без единого действия);
 *   3. последний ход соперника показывается в обычном темпе — «повтор хода
 *      соперника»: по записи ходившего ({k:'track'}, net/trackPlay.js) —
 *      ровно то, что было у него; ход без записи (старый) — приказами и
 *      своей физикой, как раньше; в конце приходит его снимок;
 *   4. дальше ходит игрок: ход пишется записью кадрами (game/track.js) и,
 *      для разбора и запаса, приказами со временем от начала хода, а когда
 *      ход затих, на сервер уходят запись, приказы и снимок итога.
 * Соперник-бот (server/simbots.mjs): его ход разыгрывает здесь тот же ИИ,
 * что в бою с ботом, — для игрока это повтор, — пишется так же и уходит на
 * сервер раньше своего (/relay).
 *
 * Почему не одни приказы: физика идёт по кадровой дельте, и на другом
 * телефоне тот же выстрел ляжет чуть иначе (так же и в онлайне,
 * net/protocol.js). Снимок — истина, запись — картинка того же хода.
 *
 * Свёртка (turnHash) — после каждого хода: у ходившего — по живой партии,
 * у восстановившего — по собранной из истории. Не совпало — пишем в
 * консоль и на сервер (prevHash со следующим ходом) и играем дальше по
 * истории сервера: она одна на двоих, и земля каждый раз собирается из неё
 * заново, так что расхождение не копится от хода к ходу.
 *
 * Экспорты: DUEL_TURN_TIME, duelMatch (MenuScene), DuelSession (GameScene._setupDuel),
 * turnHash; реэкспорт flushPendingTurns (MenuScene), movesBudget и thin.
 *
 * Инварианты:
 *   • тело хода на сервер — {turn, cmds, state(+frozen[]), hash, prevHash,
 *     prevTurn, over, winner?}; сервер требует state.turn === turn+1 и
 *     state.team === turn % 2 (если не конец), cmds ≤ 600, тело ≤ 96 КБ
 *     (nginx — 64 КБ: ход укладывается в TURN_BYTES, запись прореживается);
 *     сервер отдаёт запись кадрами только у последнего хода истории;
 *   • оконченную ходом соперника дуэль, восстановив, подтверждаем серверу
 *     (_confirmEnd → POST /duels/:id/confirm {turn, hash, winner}): поле
 *     необязательное, сервер без него оставляет дуэль «не подтверждённой»;
 *   • записи cmds — duelRecord.js; server/bot.mjs (/duellog) читает shot и boom;
 *   • duelMatch: правила по версии дуэли (rules ≥ 2 — арсенал, ≥ 3 —
 *     тактика, ≥ 6 — карта «Островки», ≥ 7 — арсенал 8, новое оружие,
 *     ящики 0.45 и двойные, ≥ 8 — аффикс боя от зерна, core/battleAffix.js);
 *     начатая по старым правилам доигрывается по ним же;
 *   • сессия живёт одну сцену: GameScene._shutdown её гасит, пересмотр и
 *     ход соперника перезапускают сцену с новой дуэлью в registry 'duel'.
 *     После destroy() ожидания (_wait) не кончаются, а сцену больше не зовут;
 *   • показ хода по записи (_showTrack) ничего не считает: снимок после
 *     него совпадает с показанным. Старый показ (_show без записи) идёт
 *     живой физикой сцены, а снимок в конце правит всё, кроме гибели: она необратима (applyState мёртвого не воскрешает),
 *     её воронка остаётся там, где боец погиб у зрителя. С выстрела
 *     (applyCommand → scene.replaying) до снимка зритель гибели не
 *     насчитает: смертельный урон и вода только показывают гибель (Worm._downInShow), а
 *     землю снимок откатывает к точке до выстрела (Terrain.checkpoint) и
 *     режет свои воронки. До выстрела (шаги) replaying не поднят: мины,
 *     батуты и бочки у зрителя срабатывают по-настоящему, и если зритель
 *     сам насчитал кому-то смертельный урон, свёртка хода у разных
 *     зрителей выходит разной. Мгновенная сборка (_applyInstant) кадров
 *     почти не видит — она этим не страдает;
 *   • поля, которые читают сцена и тесты: isDuel, phase, ready, started,
 *     showing, showEnd (оценка конца показа — строка статуса), skip, canRewatch,
 *     recTeam, duel, opponent, checks, forceShow,
 *     uploaded, dead (tests/duel.mjs); методы attach, begin, skipShow, noteBoom,
 *     claimReward и send* — как у NetSession.
 */

/** Уровень ИИ для хода соперника-бота по duel.relay.k (server/duels.mjs RELAY_K). */
const RELAY_AI = { 1: 'rookie', 2: 'fighter', 3: 'sniper', 4: 'ace', 5: 'pro' };

/**
 * Дуэль — правила башни, но ход длиннее: никто не ждёт за экраном, а
 * открывают её между делом — осмотреться, пройти, прицелиться.
 */
export const DUEL_TURN_TIME = 60;

/**
 * Описание партии для сцены: своё зерно и правила версии дуэли. С правил 6
 * — карта «Островки» (земля внизу, ярусы островков, вода с 10-го хода или
 * после первой гибели, core/match.js islandsMatch); начатые раньше
 * доигрываются на башне, как в онлайне.
 */
export function duelMatch(duel) {
  const m = (duel.rules ?? 1) >= 6 ? islandsMatch(null) : towerMatch(null);
  // Арсенал боя — в дуэлях по новым правилам (сервер: duel.rules >= 2):
  // начатая раньше доигрывается без него, её патроны уже в истории ходов
  return {
    ...m, mode: 'duel', seed: duel.seed, duelId: duel.id,
    rules: {
      ...m.rules, turnTime: DUEL_TURN_TIME, loadout: (duel.rules ?? 1) >= 2,
      // Запас шагов 440 — с правил 6; начатые раньше — прежние 260
      ...((duel.rules ?? 1) >= 6 ? {} : { walk: 260 }),
      // Тактика — с правил 3; начатые раньше доигрываются по старым
      ...((duel.rules ?? 1) >= 3 ? {} : { tactics: false, hook: 3, walk: null }),
      // Ступеньки и трос 560 — с правил 4: у начатых раньше карта и трос прежние
      ...((duel.rules ?? 1) >= 4 ? {} : { climb: false, hookRangePx: 470 }),
      // Два троса за ход — с правил 5; начатые на правилах 3–4 — с одним
      ...([3, 4].includes(duel.rules ?? 1) ? { hook: 1 } : {}),
      // Арсенал 8, новое оружие, ящики чаще и двойные — с правил 7 (COMPAT 5);
      // начатые раньше — прежние 5 гостей из прежних стволов и ящики 0.3
      ...((duel.rules ?? 1) >= 7 ? {} : { arsenal: 1, crateChance: 0.3 }),
      // Арсенал 12 — с правил 9 (COMPAT 9); начатые на правилах 7–8 — с восемью
      ...([7, 8].includes(duel.rules ?? 1) ? { arsenal: 2 } : {}),
      // Стволы мастерской в пуле — с правил 10; начатые на правилах 9 — без них
      ...((duel.rules ?? 1) === 9 ? { arsenal: 3 } : {}),
      ...((duel.rules ?? 1) >= 10 ? { arsenal: 4 } : {}),
      // Аффикс боя от зерна — с правил 8; начатые раньше доигрываются без него
      ...((duel.rules ?? 1) >= 8 ? {} : { affix: false }),
    },
  };
}

/** Самые длинные паузы в повторе чужого хода: думал он долго, смотреть — нет. */
const MAX_GAP = 1200;
/** Дорога до выстрела в повторе — не дольше этого, мс. */
const SHOW_MAX = 8000;
/**
 * Оценка полёта и затишья после выстрела в повторе, мс — только для
 * обратного отсчёта «повтор · ещё N с» (showEnd); сам повтор её не читает.
 */
const SHOW_FLIGHT_GUESS = 3000;
const POLL_MS = 10_000;
/** Ход не ушёл и после всех попыток — лежит на устройстве (flushPendingTurns). */
const OFFLINE = 'нет связи — ход отправится, когда откроешь игру снова';
const NO_END = 'сервер не принял итог — открой дуэль ещё раз';

/**
 * Свёртка итога хода по живой сцене (формат заморожен — net/hash.js).
 * state — уже снятый captureState(scene), чтобы не снимать дважды.
 */
export function turnHash(scene, state = captureState(scene)) {
  return turnHashOf(state, scene.terrain);
}

export { flushPendingTurns, onDuelSettled } from './duelStore.js';
export { movesBudget, thin } from './duelRecord.js';

/** Пустая запись хода n: шаги со временем от t0 (begin() его сдвигает). */
/** «Пропустить повтор» на ходе, который считается вживую: шагов за кадр. */
const TURBO = 10;
const newRec = (n) => ({ n, t0: performance.now(), cmds: [], lastMove: 0 });

/** Ход в своей копии истории — в том же виде, в каком его отдаёт сервер. */
const historyEntry = (payload, team) => ({
  n: payload.turn, team, kind: 'move', cmds: payload.cmds, state: payload.state, hash: payload.hash,
});

// --------------------------------------------------------------- сессия

/**
 * Что своё у «Пати на босса» (net/raids.js RaidSession — та же сессия, но
 * игроков 2–4 и все за одно), вынесено в методы: key, pollMs, _foe, _shownFrom,
 * _showTitle, _ended, _send, _fetch, _goOn.
 */
export class DuelSession {
  constructor(duel) {
    this.duel = duel;
    this.isDuel = true;
    this.scene = null;         // attach()
    this.myTeam = duel.me;
    this.opponent = this._foe(duel);
    // Поля NetSession: «соперник на связи и состояние сверено» — всегда
    this.paired = true;
    this.synced = true;
    this.sceneReady = true;
    this.tracks = true;        // свой ход (и ход бота) пишется записью кадрами (game/track.js)
    this.ready = false;        // история ещё не восстановлена — ходить нельзя
    this.phase = 'replay';     // replay | botplay | play | sent | wait | over
    this.rec = null;           // запись хода, который сейчас пишется (свой или бота)
    this.started = false;      // игрок начал ход — до этого часы хода стоят
    this.showing = false;      // идёт показ хода — его можно пропустить
    this.showEnd = null;       // когда показ примерно кончится (Date.now) — для строки статуса
    this.skip = false;
    // «Пропустить» — обещание на одну сессию (сцену): разрешается один раз
    this._skipped = new Promise((resolve) => { this._skipNow = resolve; });
    this.prevHash = null;      // свёртка после последнего восстановленного хода
    this.prevTurn = null;      // и какой это был ход
    this.checks = [];          // [{n, mine, theirs}] — для тестов и отладки
    // «Пересмотреть ход»: последний ход показывается заново, даже если он свой
    this.forceShow = Boolean(duel.replayLast);
    this.botTeam = null;       // команда соперника-бота, пока разыгрываем его ход
    this._botPayload = null;   // ход бота, ещё не принятый сервером
    this._botUpload = null;    // первая попытка его отправить (Promise<boolean>)
    this.polling = false;
    this.uploaded = false;     // свой ход принят сервером (tests/duel.mjs ждёт его)
    this.dead = false;         // destroy(): сцена ушла, ожидания и колбэки — всё
  }

  /** Под каким ключом дуэль лежит на устройстве (duelStore.js). */
  get key() { return this.duel.id; }
  /** Как часто спрашивать сервер, пока ждём, мс. */
  get pollMs() { return POLL_MS; }

  _foe({ opponent: o }) {
    return { id: o?.id ?? null, name: o?.name ?? 'Соперник', rating: 1000, skin: o?.skin ?? null, cos: null };
  }

  /** Свой ход — серверу. @returns {Promise<object>} дуэль после хода */
  _send(payload) { return sendDuelTurn(this.duel.id, payload).then((r) => r.duel); }

  /** Дуэль с сервера (опрос _poll). */
  _fetch() { return fetchDuel(this.duel.id); }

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
  /** Чей ход сейчас пишется: свой, а пока разыгрывается ход соперника-бота — его. */
  get recTeam() { return this.phase === 'botplay' ? this.botTeam : this.myTeam; }
  get recording() { return (this.phase === 'play' || this.phase === 'botplay') && Boolean(this.rec); }

  // Заглушки NetSession: соперника на связи нет, договариваться не с кем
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
    // Ход считается вживую — записи, чтобы прыгнуть к итогу, нет: перемотка
    if (this.phase === 'botplay') { this.scene.setTurbo(TURBO); return; }
    this._skipNow?.();
  }

  _setPhase(p) {
    this.phase = p;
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
    // Характер — от самого соперника: один и тот же играет в своей манере.
    // Бот здесь на один ход: чем он стрелял в прошлый — из истории
    const bot = new Bot(s, RELAY_AI[bt.k] ?? 'fighter', styleFor(this.opponent?.id ?? this.duel.id));
    const past = (this.duel.turns ?? []).filter((t) => t.team === bt.team && t.kind === 'move').at(-1);
    const shot = (past?.cmds ?? []).filter((c) => c?.k === 'shot').at(-1);
    if (shot) bot.recall(past.n, WEAPONS[shot.cmd?.weapon]?.id);
    s.bots[bt.team] = bot;
    this.rec = newRec(this.duel.turn);
    this.ready = true;
    this.started = true;
    s.turn.timeLeft = s.turnTime;
    s.fx.banner('Повтор хода соперника', '#ffd166', 1800);
    s.followTarget = s.turn.activeWorm;
    // Кнопка «Пропустить повтор» — как на любом ходе соперника
    this.skip = false;
    this.showing = true;
    this.showEnd = null;
    this._setPhase('botplay');
  }

  /** Бот сходил: ход — на сервер от его имени, а здесь — сразу свой ход. */
  _botDone() {
    const s = this.scene;
    const payload = this._turnPayload();
    s.setTurbo(0);
    this.showing = false;
    if (s.bots) s.bots[this.botTeam] = null;
    this.duel = { ...this.duel, turn: payload.turn + 1, relay: null,
      turns: [...(this.duel.turns ?? []), historyEntry(payload, this.botTeam)] };
    // Ход бота лежит на устройстве, пока сервер его не принял: без него
    // сервер не примет и следующий свой ход (см. _upload, flushPendingTurns)
    this._botPayload = payload;
    setPending(this.duel.id, payload, 'pendingBot');
    this._botUpload = this._sendBot(payload);
    this.rec = null;
    if (payload.over) {
      this._uploadBotEnd(payload);
      this._setPhase('over');
      return;
    }
    // Свой ход — как после повтора: часы стоят, пока не начал
    this._startOwnTurn(payload.turn + 1, true);
  }

  async replay() {
    const s = this.scene;
    const turns = this.duel.turns ?? [];
    // Последний ход соперника — показом; всё, что до него, — мгновенно
    const from = this._shownFrom(turns);
    s.fastForward = true;
    // Длинная история — порциями между кадрами: одним куском на телефоне
    // экран замирал на полсекунды и больше, прежде чем начинался повтор
    let budget = performance.now();
    for (const t of turns.slice(0, from)) {
      this._applyInstant(t);
      if (performance.now() - budget > 24) {
        await new Promise((r) => requestAnimationFrame(() => r()));
        if (this.dead) return;
        budget = performance.now();
      }
    }
    s.fastForward = false;
    for (const t of turns.slice(from)) {
      if (s.turn.state !== STATE.OVER && !this.skip) await this._show(t);
      else {
        s.fastForward = true;
        this._applyInstant(t);
        s.fastForward = false;
      }
      if (this.dead) return;
    }
    this._settle();
    this._confirmEnd();
  }

  /** С какого хода истории — показом (номер в turns): последний, если он чужой. */
  _shownFrom(turns) {
    const last = turns.at(-1);
    return last && (last.team !== this.myTeam || this.forceShow) ? turns.length - 1 : turns.length;
  }

  /** Плашка перед показом хода. */
  _showTitle(t) {
    const own = t.team === this.myTeam;
    if (t.kind === 'skip') return `${own ? 'Ты не успел' : `${this.opponent.name} не успел`} — ход пропущен`;
    return own ? 'Повтор твоего хода' : 'Повтор хода соперника';
  }

  /**
   * Дуэль кончилась ходом соперника, и он здесь восстановлен: что вышло —
   * свёртка (как в _check) и победитель по этой сцене — серверу. Следующего
   * хода, с которым ушёл бы prevHash, у оконченной дуэли нет. Сервер сам
   * решает, нужно ли это (только соперник ходившего, только дуэль людей,
   * только раз — поле check у дуэли); ответ не нужен, сбой — не беда.
   */
  _confirmEnd() {
    const d = this.duel;
    const last = (d.turns ?? []).at(-1);
    if (d.status !== 'finished' || d.check || !['kill', 'draw'].includes(d.reason)) return;
    if (!last || last.kind !== 'move' || last.team === this.myTeam) return;
    const c = this.checks.filter((x) => x.n === last.n).at(-1);
    if (!c) return;
    confirmDuelEnd(d.id, { turn: last.n, hash: c.mine, winner: this.scene.checkVictory() ?? -1 })
      .catch((e) => console.warn('[duel] итог не подтверждён', e.message));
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

  /** Сверить свёртку восстановленного хода с записанной на сервере. */
  _check(t) {
    if (!t.hash) return;
    const mine = turnHash(this.scene);
    this.prevHash = mine;
    this.prevTurn = t.n;
    this.checks.push({ n: t.n, mine, theirs: t.hash });
    if (mine !== t.hash) {
      console.warn('[duel] состояние разошлось', `ход ${t.n}`, mine, '!=', t.hash);
      // На сервер — для мониторинга (/errors у админа): дуэль, ход, правила
      reportProblem('desync', 'дуэль: состояние разошлось', { duel: this.duel?.id, turn: t.n, rules: this.duel?.rules, mine, theirs: t.hash });
      this.scene.onDuelDiverge?.(t.n);
    }
  }

  /** Повтор хода соперника: его шаги, трос, прицел и выстрел — в обычном темпе. */
  async _show(t) {
    const s = this.scene;
    s.fx.banner(this._showTitle(t), '#ffd166', 1800);
    s.followTarget = s.turn.activeWorm;
    this.showing = true;
    await this._pause(t.kind === 'skip' ? 1400 : 700);
    if (t.kind === 'skip') { this.showing = false; this._pass(); return; }
    const track = (t.cmds ?? []).find((c) => c?.k === 'track');
    if (track && !this.skip && (await this._showTrack(t, track))) return;
    const cmds = (t.cmds ?? []).slice().sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
    let shot = false;
    // Соперник мог ходить минуту — смотреть это минуту незачем: дорога до
    // выстрела сжимается до SHOW_MAX, сам выстрел идёт в обычном темпе
    const gaps = cmds.map((c, i) => (i ? Math.max(0, Math.min(MAX_GAP, (c.at ?? 0) - (cmds[i - 1].at ?? 0))) : 0));
    const firstShot = cmds.findIndex((c) => c.k === 'shot');
    const walk = gaps.slice(0, firstShot < 0 ? gaps.length : firstShot + 1).reduce((a, b) => a + b, 0);
    const speed = walk > SHOW_MAX ? SHOW_MAX / walk : 1;
    // Сколько ещё смотреть — для строки «повтор · ещё N с» (DuelUi._duelStatus):
    // оставшиеся паузы записи (дорога сжата до SHOW_MAX, как ниже), полёт —
    // оценкой, хвост 400 мс. Пересчёт на каждом шаге: на медленном телефоне
    // паузы тянутся дольше, и отсчёт не скачет вверх. Только показ: на ход
    // повтора не влияет
    const rest = new Array(cmds.length + 1).fill(0);
    for (let i = cmds.length - 1; i >= 0; i--) rest[i] = rest[i + 1] + gaps[i] * (firstShot < 0 || i <= firstShot ? speed : 1);
    const tail = (firstShot < 0 ? 0 : SHOW_FLIGHT_GUESS) + 400;
    this.showEnd = Date.now() + rest[0] + tail;
    s.showFate = t.state?.worms ?? null;   // кто погиб на самом деле (Worm._fateDamage)
    let last = null;     // последний показанный шаг: от него ведём к следующему
    for (const [i, c] of cmds.entries()) {
      if (this.dead) return;
      if (this.skip) break;
      this.showEnd = Date.now() + rest[i] + tail;
      const gap = gaps[i] * (firstShot < 0 || i <= firstShot ? speed : 1);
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
      else if (c.k === 'shot') {
        shot = applyCommand(s, c.cmd) || shot;
        // Выстрел ушёл: дальше — остаток записи и полёт (оценка для строки статуса)
        this.showEnd = Date.now() + rest[i + 1] + tail;
      }
      else if (c.k === 'split') s.remoteSplit?.({ turn: c.turn, t: c.t });
    }
    // Дождаться, пока у нас всё долетит и уляжется, — не дольше 15 секунд.
    // С тактикой после выстрела идёт отход (AIM, retreating): очередь в
    // повторе держит история (awaitingPeer), и до RESOLVE ход здесь не
    // доходит никогда — раньше каждый показ выстрела ждал все 15 секунд,
    // и экран после взрыва стоял. Отход кончился (его часы идут и в
    // повторе — GameScene._turnClock) — значит, ход затих
    if (shot) {
      const t = s.turn;
      // Бочки, подорванные показом, — тоже досмотреть (их взрыв отложен)
      await this._until(() => s.projectiles.length === 0 && s.worms.every((w) => w.settled) && !(s.barrelsPending > 0)
        && (t.state === STATE.RESOLVE ? t.resolveTimer >= CFG.RESOLVE_SETTLE
          : t.state === STATE.AIM && t.retreating && t.timeLeft <= 0), 15000);
    }
    if (!this.skip) await this._wait(400);
    s.followMove(null);
    s.showFate = null;
    this.showing = false;
    this.showEnd = null;
    this._applyInstant(t);
  }

  /**
   * Повтор по записи ходившего (net/trackPlay.js): ровно то, что было у
   * него, по часам; «Пропустить» обрывает. В конце — его снимок: после
   * записи он совпадает с показанным.
   * @returns {Promise<boolean>} false — запись битая, показывать старым путём
   */
  async _showTrack(t, track) {
    const s = this.scene;
    const p = s.playTrack(track);
    if (!p) return false;
    // Сколько ещё смотреть — строка «повтор · ещё N с» (DuelUi._duelStatus)
    while (!p.done && !this.skip && !this.dead) {
      this.showEnd = Date.now() + p.remaining();
      await Promise.race([p.finished, this._pause(250)]);
    }
    if (this.dead) return true;
    s.trackStop();
    this.showing = false;
    this.showEnd = null;
    this._applyInstant(t);
    return true;
  }

  /** История восстановлена: кому что делать дальше. */
  _settle() {
    const s = this.scene;
    const d = this.duel;
    if (this._closed(d) || s.turn.state === STATE.OVER) {
      this._setPhase('over');
      if (s.turn.state !== STATE.OVER) this._ended(d);
      return;
    }
    // Ход соперника-бота наступил: разыгрываем его здесь и показываем как
    // повтор, потом — свой ход
    if (d.relay && d.status === 'active' && s.turn.currentTeam === d.relay.team && s.turn.state !== STATE.OVER) {
      this._botTurn(d.relay);
      return;
    }
    if (d.myTurn) {
      if (s.turn.turnNumber !== d.turn || s.turn.currentTeam !== this.myTeam) {
        console.warn('[duel] очередь не сошлась с сервером', s.turn.turnNumber, d.turn, s.turn.currentTeam);
        s.turn.turnNumber = d.turn;
      }
      // Начало своего хода (заморозка, подсказка «твой ход», вибрация) — если
      // это не первый ход дуэли
      this._startOwnTurn(d.turn, (d.turns ?? []).length > 0);
      return;
    }
    this._setPhase('wait');
    this._poll();
  }

  /** Окончена ли дуэль по словам сервера. */
  _closed(d) { return d.status === 'finished' || d.status === 'cancelled'; }

  /** Кончилась не ходом: сдался или пропустил три хода — боем это не видно, итог от сервера. */
  _ended(d) {
    const s = this.scene;
    if (d.reason === 'resign') s.fx.banner(d.winner === this.myTeam ? 'Соперник сдался' : 'Ты сдался', '#ffd166', 2600);
    if (d.reason === 'timeout') s.fx.banner('Три хода пропущено подряд', '#ffd166', 2600);
    // Короткий срок, а первый ход не сделан вовремя — дуэль отменена (server/duels.mjs)
    if (d.reason === 'noshow') s.fx.banner('Дуэль отменена: первый ход не сделан вовремя', '#ffd166', 2600);
    s.turn._gameOver(d.winner ?? -1);
  }

  // ------------------------------------------------------------- свой ход

  /**
   * Свой ход n: часы хода — полные и стоят, пока игрок не начал (begin):
   * дуэль открывают между делом, и ход не должен уходить, пока смотришь на
   * поле. notify — позвать сцену onTurnBegin.
   */
  _startOwnTurn(n, notify) {
    const s = this.scene;
    this.rec = newRec(n);
    s.turn.timeLeft = s.turnTime;
    this.started = false;
    this.ready = true;
    this._setPhase('play');
    if (notify) s.onTurnBegin?.();
  }

  _at() { return Math.round(performance.now() - this.rec.t0); }

  /**
   * Игрок начал свой ход (первое касание, клавиша, выстрел) — часы пошли.
   * Запись хода может уже что-то содержать: шаг пишется и до первого
   * касания (сцена шлёт его, как только что-то поменялось). Отсчёт
   * продолжается с последней записи, а не с нуля: _show сортирует записи
   * по at, и после сброса в ноль выстрел вставал раньше ходьбы — в
   * повторе ходьба шла уже в полёте снаряда и не показывалась.
   * Простой до первого касания в запись по-прежнему не попадает.
   */
  begin() {
    if (this.phase !== 'play' || this.started) return;
    this.started = true;
    const r = this.rec;
    if (r) r.t0 = performance.now() - Math.max(r.cmds.at(-1)?.at ?? 0, r.pending?.at ?? 0);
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

  /** Отложенный шаг — в запись: перед выстрелом, делением и в конце хода. */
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

  /** Ход отыгран и очередь передана — на сервер (ход бота — от его имени). */
  sendState(actedTeam) {
    if (this.phase === 'botplay' && actedTeam === this.botTeam && this.rec) { this._botDone(); return; }
    if (this.phase !== 'play' || actedTeam !== this.myTeam || !this.rec) return;
    const payload = this._turnPayload();
    this.ready = false;
    this.rec = null;
    this._saveStats();
    setPending(this.key, payload);
    this._setPhase(payload.over ? 'over' : 'sent');
    this._upload(payload);
  }

  /**
   * Тело хода для сервера из текущей записи и сцены: приказы (прорежены
   * под размер запроса), снимок итога с заморозкой, свёртка хода и свёртка
   * последнего восстановленного (prevHash, prevTurn — по ним сервер видит
   * расхождение). Сдвигает prevHash/prevTurn на этот ход.
   */
  _turnPayload() {
    const s = this.scene;
    this._flushMove();
    const state = captureState(s);
    state.frozen = s.worms.map((w) => (w.frozen ? 1 : 0));
    const isOver = s.turn.state === STATE.OVER;
    // Запись кадрами — в остаток тела хода; с ней шаги не нужны. Не влезла
    // и прореженная (или записи нет) — шаги, как раньше
    const rest = this.rec.cmds.filter((c) => c.k !== 'move');
    const room = TURN_BYTES - 1_500 - JSON.stringify(state).length - JSON.stringify(rest).length;
    const track = s.trackFinish?.({ budget: room })?.track;
    const cmds = track ? [...rest, { k: 'track', at: 0, ...track }] : thin(this.rec.cmds, movesBudget(state));
    const payload = {
      turn: this.rec.n, cmds, state, hash: turnHash(s, state),
      prevHash: this.prevHash, prevTurn: this.prevTurn,
      over: isOver, ...(isOver ? { winner: s.checkVictory() ?? -1 } : {}),
    };
    this.prevHash = payload.hash;
    this.prevTurn = payload.turn;
    return payload;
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

  /**
   * Дуэль кончилась ходом соперника, разыгранным здесь: следующего своего
   * хода, с которым он ушёл бы, нет — повторяем сами, как свой ход. Раньше
   * попытка была одна: в плохой сети итог оставался на телефоне, рейтинг не
   * считался, а новый вызов тому же сопернику открывал эту же дуэль.
   */
  async _uploadBotEnd(payload) {
    let ok = await this._botUpload;
    for (let i = 0; !ok && i < 5 && !this.dead; i++) {
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
      if (!this.dead) ok = await this._sendBot(payload);
    }
    if (ok && this.dead) { duelSettled(this.duel); return; }
    if (this.dead) return;
    // Отказ насовсем: сервер дуэль не закрыл — «рейтинг посчитаю» было бы неправдой
    if (ok && this.duel.status !== 'finished') this.scene?.onDuelSent?.(false, NO_END);
    else this.scene?.onDuelSent?.(ok, ok ? '' : OFFLINE);
  }

  /** Свой ход — на сервер; сеть — ещё пять попыток, потом он ждёт на устройстве. */
  async _upload(payload, tries = 0) {
    try {
      // Ход соперника-бота, разыгранный здесь, должен уйти первым. Не дошёл —
      // ещё раз: без него сервер ответил бы «этот ход уже не твой», и свой
      // ход пропал бы
      if (this._botUpload) { await this._botUpload; this._botUpload = null; }
      if (this._botPayload && !(await this._sendBot(this._botPayload))) throw new ApiError('сервер недоступен', 0);
      const fresh = await this._send(payload);
      setPending(this.key, null);
      this.duel = { ...this.duel, ...fresh, turns: [...(this.duel.turns ?? []), historyEntry(payload, this.myTeam)] };
      // Ответ на повтор хода мог прийти, когда за ним уже сходили: считаем, что
      // ждём следующего, — опрос увидит разницу и покажет, что было дальше
      if (!payload.over) Object.assign(this.duel, { turn: payload.turn + 1, status: 'active' });
      this.uploaded = true;
      // Сессию закрыли, пока ход летел (ушли в меню, открыли другую дуэль):
      // сцена уже другая, ход на сервере — ей сообщать нечего
      if (this.dead) { if (payload.over) duelSettled(this.duel); return undefined; }
      if (this._goOn(fresh, payload)) return undefined;
      this.scene?.onDuelSent?.(true);
      if (!payload.over) this._poll();
    } catch (e) {
      if (refused(e)) {
        setPending(this.key, null);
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

  /** Ход принят, и следующий — снова мой (net/raids.js: остальные выбыли): играем дальше без плашек. */
  _goOn() { return false; }

  /**
   * Ждём соперника, глядя в дуэль: раз в десять секунд спрашиваем сервер.
   * Сходил — сцена собирается заново и показывает его ход. Пока мы
   * спрашиваем, сервер знает, что мы смотрим, и бот нам не пишет.
   * Ответ — дуэль целиком, с историей ходов (fetchDuel).
   */
  async _poll() {
    if (this.polling) return;
    this.polling = true;
    while (!this.dead) {
      await this._wait(this.pollMs);
      if (this.dead) break;
      let fresh = null;
      try { fresh = await this._fetch(); } catch { continue; }
      if (this.dead || !fresh) break;
      // Сменился ход, итог — или наступил ход соперника-бота (его разыграем здесь)
      if (fresh.turn !== this.duel.turn || fresh.status !== this.duel.status || (fresh.relay && !this.duel.relay)) {
        this.scene.onDuelUpdate?.(fresh);
        break;
      }
    }
    this.polling = false;
  }

  // ------------------------------------------------- награды и счётчики боя

  /** Монеты, опыт и задания за дуэль — один раз на устройстве. @returns {boolean} можно ли дать */
  claimReward() {
    return markRewarded(this.key);
  }

  /** Попадания и урон для заданий копятся через все свои ходы этой дуэли. */
  _loadStats() {
    const saved = loadStats(this.key);
    if (saved && this.scene?.battleStats) Object.assign(this.scene.battleStats, saved);
  }

  _saveStats() {
    saveStats(this.key, this.scene.battleStats);
  }
}

