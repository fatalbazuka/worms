import { captureState, applyState, stateHash } from './protocol.js';
import { COMPAT } from './compat.js';
import { mustUpdate } from '../platform/update.js';
import { MovePlayback } from './playback.js';
import { reportProblem } from '../platform/report.js';
import { sessionIdFor, storedSeed, rememberSeed, forgetSession } from './sessionStore.js';
import { player, publicPid } from '../platform/player.js';
import { equippedSkin } from '../platform/skins.js';
import { myCosmetics } from '../platform/cosmetics.js';
import { cleanEquipped } from '../core/cosmetics.js';
import { CFG } from '../config.js';

export { sessionIdFor, pendingSession, forgetSession } from './sessionStore.js';

/**
 * Сетевая партия на двоих в реальном времени (NetSession) — без сервера,
 * поверх любого широковещательного транспорта (net/transport.js,
 * net/connect.js).
 *
 * Кто есть кто, решается без арбитра: оба шлют приветствие со своим
 * идентификатором и своим зерном, и меньший идентификатор становится
 * первой командой — его зерно и берётся. Схема симметричная, и она
 * одинаково работает и между вкладками, и через Supabase.
 *
 * Дальше ход принадлежит тому, чья команда сейчас ходит:
 *   • он играет как обычно, его приказ и итоговый снимок уходят второму;
 *   • второй в это время не может вводить ничего, показывает чужой выстрел
 *     по приказу и в конце приводит состояние к снимку.
 * Живые шаги соперника показывает очередь net/playback.js.
 *
 * Переподключение. На телефоне связь рвётся постоянно: звонок, свернули
 * Telegram, погас экран, а Mini App при этом часто перезапускается с нуля.
 * Чтобы партия это пережила:
 *   • идентификатор сессии не случайный на каждый запуск, а хранится по
 *     комнате (net/sessionStore.js): вернувшийся приходит под тем же
 *     именем, и соперник узнаёт его, а не принимает за третьего;
 *   • состояние восстанавливается снимком: вернувшийся просит sync, и
 *     соперник отдаёт всё — с полной историей воронок с начала партии,
 *     потому что земля у вернувшегося девственная;
 *   • раз в NET_PING секунд идёт пинг; кого не слышно NET_LOST секунд —
 *     «не в сети», и его ход ждут, а не играют за него. Через NET_GONE
 *     секунд молчания партия засчитывается оставшемуся.
 *
 * Сообщения комнаты 'worms:<room>' (общие с уже выпущенными клиентами —
 * новое только добавочным полем; from проставляет транспорт):
 *   hello{id,seed,v,name,rating,skin,cos,pid,paired,team}  (v — net/compat.js)  ping{turn,over}
 *   sync{}  move{m,at}  shot{cmd}  split{turn,t}  state{state,hash}
 *   rematch{}  emote{emote}
 *
 * Сессия переживает перезапуски сцены: лежит в registry 'net', GameScene
 * при каждом create ставит net.scene = this и sceneReady = true. Спаривание
 * и реванш, наоборот, сбрасывают sceneReady и перезапускают сцену
 * (scene.startNetMatch).
 *
 * Экспорты: NetSession, nextSeed; реэкспорт sessionIdFor, pendingSession,
 * forgetSession (MenuScene).
 */

/*
 * Контракт BattleNet — что сцена (GameScene, TurnManager, protocol.applyState)
 * берёт у this.net. Он утиный и общий у NetSession (живой бой) и
 * DuelSession (net/duel.js); имена менять нельзя — по ним же ходят тесты.
 *
 *   оба:    connected, paired, sceneReady, synced, myTeam, scene,
 *           opponent {id, name, rating, skin, cos}, peerLost, peerSilence,
 *           sendMove(m), sendShot(cmd), sendSplit({turn, t}),
 *           sendState(actedTeam), sendEmote(id), requestSync(), wantRematch(),
 *           forget(), destroy()  — у дуэли часть из них заглушки;
 *   живой:  start(), pump() (сцена зовёт через ?.), onStatus, onDiverge;
 *   дуэль:  isDuel, phase, ready, started, showing, skip, canRewatch,
 *           recTeam, duel, checks, forceShow, uploaded, dead, attach(scene), begin(),
 *           skipShow(), noteBoom(b), claimReward().
 *
 * Тесты читают: myTeam, opponent, connected, synced, peerLost (net, lobby,
 * tower, tgapp); phase, checks, started, showing, canRewatch, forceShow,
 * uploaded, dead, duel, skipShow() (duel).
 */

export class NetSession {
  constructor(scene, transport, room) {
    this.scene = scene;
    this.transport = transport;
    this.room = room;

    this.id = sessionIdFor(room);
    this.peerId = null;
    // Имя и рейтинг соперника нужны сразу: их видно в бою и по ним же
    // считается изменение рейтинга в конце
    this.me = player();
    this.opponent = null;
    this.myTeam = null;        // null = ещё не спарились
    // Зерно прошлой встречи в этой комнате: если оба перезапустились,
    // сойдёмся хотя бы на той же карте, а не на двух разных
    this.seed = storedSeed(room) ?? scene.seed;
    this.iWantRematch = false;
    this.peerWantsRematch = false;
    this.paired = false;
    // Сцена собрана под текущую партию. После спаривания она
    // пересобирается не сразу, а следующим кадром, и отдавать снимок со
    // старой (ещё локальной) сцены нельзя — соперник принял бы чужую карту
    this.sceneReady = true;
    // Получили полное состояние после (пере)спаривания. Пока нет — просим
    this.synced = false;
    this.lastTurn = 0;         // отсекает опоздавшие приказы
    this.lastPeerSeen = 0;
    this.lastSyncAsk = 0;      // requestSync — не чаще раза в 3 с
    this.forceFull = false;    // следующий полный снимок применить, даже если не отстали
    this.healedTurn = null;    // в каком ходу уже лечили расхождение полным снимком
    this.onStatus = null;      // (text, paired) — сцена показывает статус
    this.onDiverge = null;     // (mine, theirs) — сцена показывает «земля разошлась»
    this.playback = new MovePlayback(() => this.scene);
    this.helloTimer = null;
    this.pingTimer = null;
    this.syncTimer = null;
    this.dead = false;         // destroy(): больше не оживать (см. start)
    this._resume = () => this.resume();
  }

  get connected() { return this.paired; }
  get myTurn() { return this.myTeam !== null && this.scene.turn.currentTeam === this.myTeam; }

  /** Соперник молчит дольше NET_LOST секунд. До первой встречи — нет. */
  get peerLost() {
    return this.paired && Date.now() - this.lastPeerSeen > CFG.NET_LOST * 1000;
  }

  /** Сколько секунд соперник не в сети. */
  get peerSilence() {
    return this.paired ? (Date.now() - this.lastPeerSeen) / 1000 : 0;
  }

  /** Подключиться к комнате и начать здороваться. Ошибку транспорта отдаёт наверх (GameScene играет локально). */
  async start() {
    try {
      await this.transport.connect(this.room, (msg) => this._onMessage(msg));
    } catch (e) {
      if (this.dead) return;   // ушли, пока подключались: ошибка уже никому не нужна
      throw e;
    }
    // Сессию закрыли посреди подключения (вышли в меню): не оживлять её —
    // иначе таймеры слали бы hello в комнату, а пришедший друг перезапустил
    // бы бой поверх меню
    if (this.dead) { this.transport.close(); return; }
    this._hello();
    // Второй игрок мог подключиться раньше и уже отправить своё приветствие
    this.helloTimer = setInterval(() => { if (!this.paired) this._hello(); }, 1200);
    this.pingTimer = setInterval(() => { if (this.paired) this._ping(); }, CFG.NET_PING * 1000);
    this.syncTimer = setInterval(() => {
      if (this.paired && !this.synced && this.sceneReady) this.requestSync();
    }, 3000);
    // Вернулись из фона или сеть появилась снова — догоняем
    globalThis.addEventListener?.('visibilitychange', this._resume);
    globalThis.addEventListener?.('pageshow', this._resume);
    globalThis.addEventListener?.('online', this._resume);
    this._status('ждём второго игрока…');
  }

  _hello() {
    this.transport.send({
      type: 'hello', id: this.id, seed: this.seed,
      v: COMPAT,   // номер совместимости (net/compat.js): разные версии вместе не играют
      name: this.me.name, rating: this.me.rating,
      skin: equippedSkin().id,   // в чём я выхожу — чтобы соперник видел меня таким же
      cos: myCosmetics(),        // и с какими украшениями (трос, след, надгробие)
      pid: publicPid(),  // кто это (публичный id, не Telegram ID) — для отчёта серверу
      // Уже в партии: новичок обязан взять моё зерно и другую команду,
      // а не считать их из порядка идентификаторов
      paired: this.paired, team: this.myTeam,
    });
  }

  /**
   * Пинг несёт номер хода: если соперник ушёл вперёд, значит его снимок до
   * нас не дошёл, и надо просить состояние. Просить «по таймеру», как было
   * раньше, нельзя: пока соперник думает дольше двадцати секунд, каждый
   * ответ убивал бы снаряд показа, и его выстрел был бы не виден.
   */
  _ping() {
    const t = this.scene.turn;
    this.transport.send({
      type: 'ping', turn: t?.turnNumber ?? 0, over: t?.state === 'over',
    });
  }

  _onPing(msg) {
    if (!this.sceneReady || !this.synced) return;
    const t = this.scene.turn;
    const behind = msg.turn > t.turnNumber || (msg.over && t.state !== 'over');
    if (behind) this.requestSync();
  }

  _status(text) {
    this.onStatus?.(text, this.paired);
  }

  _onMessage(msg) {
    // Своё собственное имя в чужом приветствии — две вкладки одного
    // браузера взяли один сохранённый идентификатор. Берём новый.
    if (msg.type === 'hello' && msg.id === this.id) {
      this.id = sessionIdFor(this.room, /* fresh */ true);
      this._hello();
      return undefined;
    }
    this.lastPeerSeen = Date.now();
    switch (msg.type) {
      case 'hello': return this._onHello(msg);
      case 'ping': return this._onPing(msg);
      case 'sync': return this._onSync();
      case 'move': return this._onMove(msg);
      case 'shot': return this._onShot(msg);
      case 'split': return this.sceneReady ? this.playback.push({ k: 'split', turn: msg.turn, t: msg.t }) : undefined;
      case 'state': return this._onState(msg);
      case 'rematch': return this._onRematch();
      // Команд две: соперник — та, что не моя
      case 'emote': return this.sceneReady ? this.scene.showEmote?.(this.myTeam === 0 ? 1 : 0, msg.emote) : undefined;
      default: return undefined;
    }
  }

  /** Соперник из приветствия; prev — прошлый, его поля — когда в hello их нет. */
  _opponentFrom(msg, prev = null) {
    return {
      id: msg.pid ?? prev?.id ?? null,
      name: msg.name ?? prev?.name ?? 'Соперник',
      rating: msg.rating ?? prev?.rating ?? 1000,
      skin: msg.skin ?? prev?.skin ?? null,
      cos: msg.cos ? cleanEquipped(msg.cos) : prev?.cos ?? null,
    };
  }

  _onHello(msg) {
    // Другая версия игры посчитает бой иначе. Соперник новее — перезапускаемся;
    // старше (до номеров v нет) — не начинаем с ним партию
    const v = Number(msg.v) || 1;
    if (v > COMPAT) { mustUpdate(); return; }
    if (v < COMPAT) { this._status('у соперника старая версия игры — пусть перезапустит её'); return; }
    if (this.paired) {
      // Соперник вернулся (перезапуск, свернули и развернули): отвечаем,
      // чтобы он спарился заново; состояние он попросит сам, когда его
      // сцена пересоберётся — слать сейчас бесполезно
      const back = msg.id === this.peerId;
      if (!back) {
        // Соперник потерял сохранённый идентификатор и пришёл под новым.
        // Комната приватная, третьему тут взяться неоткуда
        this.peerId = msg.id;
      }
      this.opponent = this._opponentFrom(msg, this.opponent);
      // Отвечаем только тому, кто ещё не в партии: ему нужны наши зерно и
      // команда. Спаренный шлёт hello лишь в ответ на чужое — ответь мы и
      // ему, приветствия летали бы туда-обратно всю партию
      if (!msg.paired) {
        this._hello();
        this._status('соперник вернулся');
      }
      return;
    }

    this.peerId = msg.id;
    this.opponent = this._opponentFrom(msg);

    let seed;
    if (msg.paired && msg.team !== null && msg.team !== undefined) {
      // Партия уже идёт у него — мы возвращаемся или заменяем выбывшего:
      // команда — свободная, зерно — его
      this.myTeam = msg.team === 0 ? 1 : 0;
      seed = msg.seed;
    } else {
      // Меньший идентификатор (сравнение строк) — первая команда, и его
      // зерно общее. Обе стороны обязаны получить один и тот же ответ.
      const iAmFirst = this.id < msg.id;
      this.myTeam = iAmFirst ? 0 : 1;
      seed = iAmFirst ? this.seed : msg.seed;
    }

    // Отвечаем, чтобы тот, кто пришёл первым, тоже узнал о нас
    this.paired = true;
    this.synced = false;
    this.sceneReady = false;   // сцена пересоберётся под общее зерно
    this.playback.clear();
    this._hello();
    clearInterval(this.helloTimer);
    this._status(`соперник: ${this.opponent.name} (${this.opponent.rating})`);
    this.seed = seed;
    rememberSeed(this.room, seed);
    this.scene.startNetMatch(seed, this.myTeam);
  }

  /**
   * Попросить у соперника полное состояние. Зовётся после перезапуска
   * сцены и после возвращения из фона; не чаще раза в три секунды, чтобы
   * подвисшая связь не превращалась в шторм запросов.
   * @param {boolean} force — применить ответ, даже если по номеру хода мы не отстали
   * @returns {boolean} ушёл ли запрос (false — не спарены или слишком часто)
   */
  requestSync(force = false) {
    if (!this.paired) return false;
    const now = Date.now();
    if (now - this.lastSyncAsk < 3000) return false;
    this.lastSyncAsk = now;
    // Принудительный: следующий полный снимок применить, даже если по
    // номеру хода мы не отстали, — земля или позиции разошлись
    if (force) this.forceFull = true;
    this.transport.send({ type: 'sync' });
    return true;
  }

  _onSync() {
    if (!this.paired || !this.sceneReady) return;
    const state = captureState(this.scene);
    // Полная история воронок: у вернувшегося земля чистая, ему нужны
    // все взрывы с начала партии, а не только за этот ход
    state.explosions = this.scene.explosionHistory.slice();
    state.full = true;
    this.transport.send({ type: 'state', state, hash: stateHash(state) });
  }

  /**
   * Своё эхо отсекает транспорт, так что сюда приходит только чужое —
   * фильтровать по «чей сейчас ход» нельзя: к моменту доставки очередь
   * могла уже смениться, и мы выбросили бы нужное сообщение.
   */
  _onShot(msg) {
    if (!this.sceneReady) return;
    if (msg.cmd.turn < this.lastTurn) return;    // опоздавший приказ
    this.lastTurn = msg.cmd.turn;
    // Выстрел — после всех шагов, что пришли раньше него: иначе боец
    // «телепортировался» на место выстрела, не дойдя
    this.playback.push({ k: 'shot', cmd: msg.cmd });
  }

  _onMove(msg) {
    if (!this.sceneReady || !msg.m) return;
    if (msg.m.turn < this.lastTurn) return;      // шаги прошлого хода
    // Шаги — в очередь: проигрываются по одному, каждый (net/playback.js)
    this.playback.push({ k: 'move', m: msg.m, at: typeof msg.at === 'number' ? msg.at : null });
  }

  /** Раз в кадр (GameScene.update): следующий шаг соперника, когда показан прошлый. */
  pump() {
    if (!this.sceneReady) return;
    this.playback.pump();
  }

  _onState(msg) {
    // Полный снимок приходит на sync — и мог прийти в ответ на чужой
    // запрос. Он безвреден: воронки применяются повторно без следа,
    // остальное и так совпадает.
    if (!this.sceneReady) return;   // старая сцена, вот-вот пересоберётся
    // Итог хода пришёл, а показ шагов ещё идёт — досмотреть его сразу
    // (в том числе выстрел из очереди: снимок потом уберёт его снаряды)
    this.playback.drain();
    // Когда мы уже в курсе, переприменять полный снимок нельзя: посреди
    // своего хода он сбросил бы прицел и таймер и убил бы наш снаряд.
    // Берём его, только если отстали.
    if (msg.state.full && this.synced && !this.forceFull) {
      const t = this.scene.turn;
      const behind = msg.state.turn > t.turnNumber || (msg.state.over && t.state !== 'over');
      if (!behind) return;
    }
    this.forceFull = false;
    if (msg.state.full) {
      this.scene.explosionHistory = msg.state.explosions.slice();
      this.synced = true;
    } else {
      // Свои взрывы зритель во время показа не пишет — берём из снимка,
      // иначе не смогли бы отдать историю вернувшемуся сопернику
      this.scene.explosionHistory.push(...(msg.state.explosions ?? []));
    }
    applyState(this.scene, msg.state);
    this.lastTurn = msg.state.turn;
    if (msg.state.over) {
      // Партия у соперника уже кончилась (например, нас сочли ушедшими):
      // добиваем и у себя, чтобы не висеть в чужом ходу
      const winner = this.scene.checkVictory();
      if (winner !== null && this.scene.turn.state !== 'over') this.scene.turn._gameOver(winner);
    }
    const mine = stateHash(captureState(this.scene));
    if (mine !== msg.hash) {
      // Снимок уже применён, партия не сломается, но знать полезно:
      // расхождение здесь означает ошибку в самом протоколе.
      console.warn('[net] состояние разошлось', mine, '!=', msg.hash);
      // Сервер копит отчёты о рассинхроне: сообщение без чисел (по нему склеиваются), данные — отдельно
      reportProblem('desync', 'онлайн: состояние разошлось', {
        room: this.room, turn: this.scene.turn?.turnNumber, mine, theirs: msg.hash,
      });
      this.onDiverge?.(mine, msg.hash);
      // Лечим полной историей воронок — раз за ход и только не в свой ход,
      // чтобы полный снимок не сбил нам прицел
      const turnNo = this.scene.turn.turnNumber;
      if (!msg.state.full && !this.myTurn && this.healedTurn !== turnNo) {
        this.healedTurn = turnNo;
        this.requestSync(true);
      }
    }
  }

  /**
   * Вернулись из фона: сокет мог умереть, сообщения — потеряться.
   * Транспорт переподключаем, у соперника просим состояние.
   */
  resume() {
    if (globalThis.document?.hidden) return;
    this.transport.reconnect?.();
    if (this.paired) {
      this.lastSyncAsk = 0;
      // Дать сокету секунду на переподключение, иначе запрос уйдёт в никуда
      setTimeout(() => this.requestSync(), 800);
      setTimeout(() => this.requestSync(), 4000);
    } else {
      this._hello();
    }
  }

  /**
   * Реванш. Оба должны нажать: пока согласен только один, партия не
   * перезапускается — иначе второго выкинуло бы из экрана результата.
   *
   * Новое зерно не согласовывается: оно выводится из старого одной и той
   * же формулой у обеих сторон (nextSeed), значит совпадёт само.
   */
  wantRematch() {
    if (!this.paired) return;
    this.iWantRematch = true;
    this.transport.send({ type: 'rematch' });
    this._maybeRematch();
  }

  _onRematch() {
    this.peerWantsRematch = true;
    this.scene.onPeerRematch?.();
    this._maybeRematch();
  }

  _maybeRematch() {
    if (!this.iWantRematch || !this.peerWantsRematch) return;
    this.iWantRematch = false;
    this.peerWantsRematch = false;
    this.lastTurn = 0;
    this.playback.clear();
    this.seed = nextSeed(this.seed);
    rememberSeed(this.room, this.seed);
    this.sceneReady = false;
    this.synced = false;
    this.scene.startNetMatch(this.seed, this.myTeam);
  }

  /** Эмоция — сопернику: только id, остальное он знает сам. */
  sendEmote(id) {
    if (this.paired) this.transport.send({ type: 'emote', emote: String(id).slice(0, 12) });
  }

  /** Живой ход: позиция, прицел, заряд — раз в сто миллисекунд, если менялось (GameScene._streamMove). */
  sendMove(m) {
    if (!this.paired || !m) return;
    // at — когда снят шаг: зритель проигрывает шаги с тем же темпом
    this.transport.send({ type: 'move', m, at: Math.round(performance.now()) });
  }

  /** Сплит-ракету разделили в полёте: в какой ход и через сколько секунд полёта. */
  sendSplit(m) {
    if (!this.paired) return;
    this.transport.send({ type: 'split', turn: m.turn, t: m.t });
  }

  /** Вызывается сценой при выстреле локального игрока. */
  sendShot(cmd) {
    if (!this.paired) return;
    this.transport.send({ type: 'shot', cmd });
  }

  /**
   * Вызывается сценой, когда ход отыгран и очередь уже передана.
   * Шлёт только тот, чей ход это был: второй в это время ждал.
   */
  sendState(actedTeam) {
    if (!this.paired || actedTeam !== this.myTeam) return;
    const state = captureState(this.scene);
    this.lastTurn = state.turn;
    this.transport.send({ type: 'state', state, hash: stateHash(state) });
  }

  /** Партия кончилась или брошена: в неё больше не возвращаемся. */
  forget() {
    forgetSession(this.room);
  }

  destroy() {
    this.dead = true;
    clearInterval(this.helloTimer);
    clearInterval(this.pingTimer);
    clearInterval(this.syncTimer);
    globalThis.removeEventListener?.('visibilitychange', this._resume);
    globalThis.removeEventListener?.('pageshow', this._resume);
    globalThis.removeEventListener?.('online', this._resume);
    this.transport.close();
  }
}

/**
 * Зерно следующего боя. Линейный конгруэнтный шаг от общего зерна: обе
 * стороны получают одно и то же, ни о чём не договариваясь. Формула
 * заморожена — по ней сходятся клиенты разных версий.
 */
export function nextSeed(seed) {
  return (Math.imul(seed >>> 0, 1103515245) + 12345) >>> 0;
}
