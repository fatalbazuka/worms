import { captureState, applyState, stateHash } from './protocol.js';
import { COMPAT } from './compat.js';
import { mustUpdate } from '../platform/update.js';
import { TrackStream } from './playback.js';
import { reportProblem } from '../platform/report.js';
import { sessionIdFor, storedSeed, rememberSeed, forgetSession } from './sessionStore.js';
import { player, publicPid } from '../platform/player.js';
import { equippedSkin } from '../platform/skins.js';
import { myCosmetics } from '../platform/cosmetics.js';
import { cleanEquipped } from '../core/cosmetics.js';
import { beginLive, touchLive, finishLive } from './liveReport.js';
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
 *   • он играет как обычно и пишет ход (net/trackRec.js): куски записи
 *     уходят второму каждые 100 мс, итоговый снимок — в конце;
 *   • второй в это время не может вводить ничего и проигрывает запись как
 *     видео (net/trackPlay.js через очередь net/playback.js), а в конце
 *     приводит состояние к снимку — после записи он с ней совпадает.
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
 * Сообщения комнаты 'worms:<room>' (новое — только добавочным полем; from
 * проставляет транспорт; с другим COMPAT партия не начинается):
 *   hello{id,seed,v,name,rating,skin,cos,pid,paired,team}  (v — net/compat.js)  ping{turn,over}
 *   sync{}  trk{turn,src,seq,key,d}  state{state,hash,tend?}  rematch{seed,ack}  emote{emote}
 *   full{to} — «стол занят»: спаренный отвечает им на hello третьего (_stranger);
 *   получатель (to — его id) уходит в лобби. Старый клиент full не знает и молчит.
 * Сообщения от отправителя не различаются (from транспортный), поэтому
 * третьего надо отсечь на hello, пока он не начал слать снимки.
 * trk — кусок записи хода (net/track.js), tend — время её конца: зритель
 * доигрывает запись до него и только потом кладёт снимок. Прежние
 * move/shot/split (COMPAT 3) больше не шлются.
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
 *   оба:    tracks (пишет ли сцена ход записью, game/track.js);
 *   живой:  start(), sendTrack(chunk), onStatus, onDiverge;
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
    this.tracks = true;        // свой ход — записью (game/track.js), чужой — показом записи
    this.stream = new TrackStream(() => (this.sceneReady ? this.scene : null));
    this.helloTimer = null;
    this.pingTimer = null;
    this.syncTimer = null;
    this.dead = false;         // destroy(): больше не оживать (см. start)
    this.rejected = false;     // стол занят: нас не взяли (full), в партию не входим
    this.peerLeft = false;     // соперник сам вышел из боя (bye), ждать его незачем
    this.ownDown = false;      // нет связи у нас самих: молчание соперника не в счёт
    this.hiddenAt = 0;         // когда вкладку свернули
    this.tickAt = 0;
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

  /**
   * Соперник ушёл насовсем: молчит NET_GONE секунд — и это точно он, а не
   * наша сеть. Иначе победу получал бы и тот, кто включил авиарежим.
   */
  get peerGone() {
    // tickAt: ноутбук спал — кадр может прийти раньше своего пинга, а с ним и _checkOwn
    return this.peerLost && !this.ownDown && Date.now() - this.tickAt < CFG.NET_LOST * 1000
      && this.peerSilence >= CFG.NET_GONE;
  }

  /**
   * Свою связь проверяем на каждом пинге. Пропала или спали мы сами
   * (таймер встал вместе с приложением) — молчание соперника отсчитывается
   * заново: он всё это время мог играть.
   */
  _checkOwn() {
    const now = Date.now();
    const slept = this.tickAt && now - this.tickAt > CFG.NET_LOST * 1000;
    const down = this.transport.alive?.() === false;
    this.tickAt = now;
    if (slept || (this.ownDown && !down)) this._forgiveSilence();
    this.ownDown = down;
  }

  _forgiveSilence() {
    if (this.peerLost) this.lastPeerSeen = Date.now() - CFG.NET_LOST * 1000 - 1;
    this.lastSyncAsk = 0;
    this.requestSync();
  }

  /**
   * Свернули игру в свой ход (на ПК вкладка жива, а кадры и часы хода
   * стоят): через полминуты перестаём пинговать, и у соперника идёт обычный
   * отсчёт «не в сети», а не вечное ожидание.
   */
  get _away() {
    return this.hiddenAt > 0 && this.myTurn && Date.now() - this.hiddenAt > 30000;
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
    this.pingTimer = setInterval(() => {
      if (!this.paired) return;
      this._checkOwn();
      if (this._away) return;
      this._ping();
      if (this.iWantRematch) this._askRematch();
      touchLive(this.room, this.seed);
    }, CFG.NET_PING * 1000);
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
    // Нас не взяли (стол занят): сессия молчит, сцена уже уводит в меню
    if (this.rejected) return undefined;
    // Своё собственное имя в чужом приветствии — две вкладки одного
    // браузера взяли один сохранённый идентификатор. Берём новый.
    if (msg.type === 'hello' && msg.id === this.id) {
      this.id = sessionIdFor(this.room, /* fresh */ true);
      this._hello();
      return undefined;
    }
    // Третий за спаренным столом: отказ, и его приветствие не считается
    // голосом соперника (иначе он продлевал бы «соперник в сети»)
    if (msg.type === 'hello' && this._stranger(msg)) {
      this.transport.send({ type: 'full', to: msg.id });
      return undefined;
    }
    if (msg.type === 'full') {
      if (msg.to === this.id) this._onFull();
      return undefined;
    }
    if (msg.type === 'bye') return this._onBye(msg);
    this.lastPeerSeen = Date.now();
    this.peerLeft = false;
    switch (msg.type) {
      case 'hello': return this._onHello(msg);
      case 'ping': return this._onPing(msg);
      case 'sync': return this._onSync();
      case 'trk': return this._onTrk(msg);
      case 'state': return this._onState(msg);
      case 'rematch': return this._onRematch(msg);
      // Команд две: соперник — та, что не моя
      case 'emote': return this.sceneReady ? this.scene.showEmote?.(this.myTeam === 0 ? 1 : 0, msg.emote) : undefined;
      default: return undefined;
    }
  }

  /**
   * Соперник сам вышел в меню. Бросил бой — победа наша сразу, без двух
   * минут ожидания; вышел с экрана итога (over) — реванша не будет, а бой
   * дойдёт до конца сам: его последний ход у нас ещё может показываться.
   */
  _onBye(msg) {
    if (!this.paired || this.peerLeft) return;
    this.peerLeft = true;
    this.peerWantsRematch = false;
    if (this.sceneReady) this.scene.onPeerLeft?.(Boolean(msg.over));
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

  /**
   * Чужой за уже спаренным столом: не прежний соперник по идентификатору
   * сессии и не тот же игрок (pid) под новым. Прежний соперник давно молчит
   * (peerLost) — принимаем: это он вернулся, потеряв и то и другое.
   * Зовётся до обновления lastPeerSeen — иначе peerLost всегда ложь.
   */
  _stranger(msg) {
    if (!this.paired || msg.id === this.peerId || this.peerLost) return false;
    if (msg.pid && msg.pid === this.opponent?.id) return false;
    return true;
  }

  /** Стол занят: партия у хозяина уже с другим. Сессию гасим, сцена уводит в лобби. */
  _onFull() {
    this.rejected = true;
    this._status('комната заполнена — мест больше нет');
    this.scene.onTableBusy?.();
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
        // Соперник потерял сохранённый идентификатор и пришёл под новым
        // (тот же pid или прежний давно молчит — чужих отсёк _stranger)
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
    this.stream.clear();
    this._hello();
    clearInterval(this.helloTimer);
    this._status(`соперник: ${this.opponent.name} (${this.opponent.rating})`);
    this.seed = seed;
    rememberSeed(this.room, seed);
    beginLive(this.room, seed, this.opponent.id);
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
    // Соперник спросил — значит, его сцена собралась. Свой запрос он мог
    // пропустить (ещё собирал её): спрашиваем сразу, а не через три секунды
    if (!this.synced) { this.lastSyncAsk = 0; this.requestSync(); }
  }

  /**
   * Кусок записи хода соперника — в очередь показа (net/playback.js).
   * Своё эхо отсекает транспорт, так что сюда приходит только чужое;
   * куски прошлых ходов (опоздали) — мимо.
   */
  _onTrk(msg) {
    if (!this.sceneReady || !(msg.turn >= this.lastTurn)) return;
    this.stream.push(msg);
  }

  _onState(msg) {
    // Полный снимок приходит на sync — и мог прийти в ответ на чужой
    // запрос. Он безвреден: воронки применяются повторно без следа,
    // остальное и так совпадает.
    if (!this.sceneReady || !msg.state) return;   // старая сцена, вот-вот пересоберётся
    // Наш бой уже окончен (соперника сочли ушедшим), а он вернулся и играет
    // дальше: не оживлять бой под экраном итога, а отдать ему конец
    if (this.scene.turn.state === 'over' && !msg.state.over) { this._onSync(); return; }
    // Когда мы уже в курсе, переприменять полный снимок нельзя: посреди
    // своего хода он сбросил бы прицел и таймер и убил бы наш снаряд.
    // Берём его, только если отстали.
    if (msg.state.full && this.synced && !this.forceFull) {
      const t = this.scene.turn;
      const behind = msg.state.turn > t.turnNumber || (msg.state.over && t.state !== 'over');
      if (!behind) return;
    }
    // Итог хода пришёл, а запись ещё показывается — сперва доиграть её до
    // конца (tend), потом снимок: после записи он совпадает без скачка
    this.stream.finish(msg, () => this._applyState(msg));
  }

  /** Снимок хода (или полный) — в партию; свёртка, лечение расхождения. */
  _applyState(msg) {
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
      // добиваем и у себя, чтобы не висеть в чужом ходу. Обе команды живы —
      // значит, нас не дождались: победа соперника
      const winner = this.scene.checkVictory() ?? (this.myTeam === 0 ? 1 : 0);
      if (this.scene.turn.state !== 'over') this.scene.turn._gameOver(winner);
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
    if (globalThis.document?.hidden) { this.hiddenAt ||= Date.now(); return; }
    // Свой ход, пока нас не было, шёл: часы стояли вместе с кадрами
    const away = this.hiddenAt ? (Date.now() - this.hiddenAt) / 1000 : 0;
    this.hiddenAt = 0;
    const turn = this.scene.turn;
    if (away > 10 && this.paired && this.sceneReady && this.myTurn && turn?.state === 'aim') {
      turn.timeLeft = Math.max(0, turn.timeLeft - (away - 10));
    }
    this.transport.reconnect?.();
    if (this.paired) {
      if (away > CFG.NET_LOST) this._forgiveSilence();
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
    if (this.peerLeft) { this.scene.onPeerLeft?.(true); return; }
    this.iWantRematch = true;
    this._askRematch();
    this._maybeRematch();
  }

  /**
   * Согласие на реванш — с зерном оконченного боя и повтором на каждом
   * пинге (start), пока новый не начался: одно сообщение могло потеряться,
   * и оба ждали бы друг друга вечно.
   */
  _askRematch() {
    this.transport.send({ type: 'rematch', seed: this.seed });
  }

  _onRematch(msg) {
    // Повтор из прошлого боя: я уже начал новый, а моё согласие до него не
    // дошло. Отвечаем им же (ack — на ответ не отвечают) и свой бой не трогаем
    if (msg.seed !== undefined && msg.seed !== this.seed) {
      if (!msg.ack && nextSeed(msg.seed) === this.seed) this.transport.send({ type: 'rematch', seed: msg.seed, ack: true });
      return;
    }
    if (!this.peerWantsRematch) this.scene.onPeerRematch?.();
    this.peerWantsRematch = true;
    this._maybeRematch();
  }

  _maybeRematch() {
    if (!this.iWantRematch || !this.peerWantsRematch) return;
    this.iWantRematch = false;
    this.peerWantsRematch = false;
    this.lastTurn = 0;
    this.stream.clear();
    this.seed = nextSeed(this.seed);
    rememberSeed(this.room, this.seed);
    beginLive(this.room, this.seed, this.opponent?.id);
    this.sceneReady = false;
    this.synced = false;
    this.scene.startNetMatch(this.seed, this.myTeam);
  }

  /** Эмоция — сопернику: только id, остальное он знает сам. */
  sendEmote(id) {
    if (this.paired) this.transport.send({ type: 'emote', emote: String(id).slice(0, 12) });
  }

  /**
   * Шаги, выстрел и деление ракеты (контракт BattleNet) по сети больше не
   * ходят: всё это — в записи хода (sendTrack). Заглушки — сцена их зовёт.
   */
  sendMove() {}
  sendSplit() {}
  sendShot() {}

  /** Кусок записи своего хода (net/trackRec.js) — сопернику. */
  sendTrack(chunk) {
    if (this.paired) this.transport.send({ type: 'trk', ...chunk });
  }

  /**
   * Вызывается сценой, когда ход отыгран и очередь уже передана.
   * Шлёт только тот, чей ход это был: второй в это время ждал. Последний
   * кусок записи уходит раньше снимка, tend — где запись кончается.
   */
  sendState(actedTeam) {
    if (!this.paired || actedTeam !== this.myTeam) return;
    const end = this.scene.trackFinish?.()?.end;
    const state = captureState(this.scene);
    this.lastTurn = state.turn;
    this.transport.send({ type: 'state', state, hash: stateHash(state), ...(Number.isFinite(end) ? { tend: end } : {}) });
  }

  /** Партия кончилась или брошена: в неё больше не возвращаемся. */
  forget() {
    forgetSession(this.room);
  }

  destroy() {
    if (this.paired && !this.dead) {
      const over = this.scene?.turn?.state === 'over';
      this.transport.send({ type: 'bye', over });
      // Бросил бой сам — поражение уходит на сервер из меню сразу (liveReport.js)
      if (!over && this.sceneReady) finishLive(this.room, this.seed, false);
    }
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
