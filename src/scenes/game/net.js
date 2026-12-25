/**
 * Онлайн-комната (?room=КОД или старт из Telegram): подъём сессии, пауза
 * и плашка «Ждём соперника», строка статуса, ссылка-приглашение, ожидание
 * хода соперника, обрыв, реванш, итог боя серверу. Сам ход соперника —
 * запись ходившего (game/track.js); followMove/_streamMove — старый показ
 * шагов, остался для ходов дуэли без записи.
 *
 * Кто зовёт: GameScene.create() — _setupNet; GameScene.update() —
 * _tickMoveTrack, _streamMove, _updateNetStatus; TurnManager —
 * awaitingPeer, holdForPeer; net/session.js — startNetMatch, onTableBusy,
 * onPeerRematch; net/duel.js — followMove (и читает _moveTrack); Hud —
 * shareInvite, inviteLink; экран итога — _reportToServer.
 *
 * Сессия одна на вкладку и живёт в registry 'net' — рестарт сцены её не
 * рвёт; сцена при каждом create() заново вешает на неё свои колбэки. Форма
 * сообщений — забота net/protocol.js и net/session.js, не этого файла.
 * Дуэль по переписке — game/duelUi.js (там тоже this.net, но DuelSession).
 * «Лобби» на 3–4 (match.partySeats) — тоже здесь: _setupParty берёт
 * PartySession (net/party.js) из registry 'party', ждать ли ход — по
 * net.drives(команда), обрыв решает сама сессия (команду ушедшего ведёт
 * бот старшего), итог — без рейтинга, «Ещё раз» — у создателя (backToParty).
 */
import { CFG, DEPTH } from '../../config.js';
import { STATE } from '../../core/TurnManager.js';
import { fallbackMatch } from '../../core/match.js';
import { captureMove, applyMove, smoothable, lerpMove } from '../../net/protocol.js';
import { NetSession } from '../../net/session.js';
import { dropLive } from '../../net/liveReport.js';
import { shareParty } from '../../net/invite.js';
import { knock } from '../../net/lobby.js';
import { randomRoom, copyText } from '../../net/transport.js';
import { isCasualRoom, isTournamentRoom } from '../../net/rooms.js';
import { makeTransport } from '../../net/connect.js';
import { reportResult, serverAvailable, knockRoom } from '../../net/server.js';
import { startRoom, forgetStartRoom, shareRoom, inviteLink as makeInviteLink } from '../../platform/telegram.js';
import { player } from '../../platform/player.js';
import { leagueOf } from '../../platform/league.js';
import { font, UI } from '../../ui/theme.js';
import { askText } from '../../ui/Overlay.js';

/** Через сколько секунд ожидания соперника предложить выход (GameScene.WAIT_HINT). */
export const WAIT_HINT = 20;

export const Net = {
  /**
   * Онлайн включается только адресом: ?room=КОД. Без него игра как была —
   * локальный хотсит, никакой сети и никаких подключений.
   */
  _setupNet() {
    // Сцена переживает рестарт: комната прошлой партии здесь не нужна
    this.room = null;
    this.netLocal = false;
    const duel = this.byMail ? this.registry.get('duel') : null;
    if (duel) { this._setupDuel(duel); return; }
    if (this.match.partySeats) { this._setupParty(); return; }
    const room = startRoom();
    if (!room) return;
    this.room = room;
    // До встречи с соперником партии нет: раньше здесь шёл обычный бой за
    // обе команды, и друг, открывший ссылку через несколько часов, играл
    // сам с собой. Теперь — пауза и плашка ожидания (_updateWaitPanel)
    this._waitSince = Date.now();
    this._knocked = false;
    this.knock = null;

    // Сессия одна на всю вкладку: рестарт сцены её не рвёт
    this.net = this.registry.get('net');
    if (this.net) {
      this.net.scene = this;
      this.myTeam = this.net.myTeam;
      this.net.onStatus = (text) => this._netStatus(text);
      this.net.onDiverge = () => this.fx.banner('земля разошлась · синхронизирую', '#ffd166', 1600);
      this._netStatus(this.net.paired ? '' : 'ждём второго игрока…');
      // Сцена пересобрана с нуля (спарились, вернулись после обрыва):
      // партия у соперника могла уйти далеко — просим её целиком
      this.net.sceneReady = true;
      if (this.net.paired) this.net.requestSync();
      return;
    }

    this._netStatus('подключаемся…');
    // Ушли в меню или сцена перезапустилась, пока грузился клиент сети, —
    // сессию в мёртвой сцене не поднимаем: она осталась бы висеть в комнате
    let gone = false;
    this.events.once('shutdown', () => { gone = true; });
    makeTransport().then((transport) => {
      if (gone) return undefined;
      this.net = new NetSession(this, transport, room);
      this.net.onStatus = (text) => this._netStatus(text);
      this.net.onDiverge = () => this.fx.banner('земля разошлась · синхронизирую', '#ffd166', 1600);
      this.registry.set('net', this.net);
      // Пришли по ссылке, минуя лобби: хозяин может ждать на экране стола
      // и услышит только стук через лобби
      if (!this.registry.get('lobby')) knock(room);
      return this.net.start();
    }).catch((e) => {
      if (gone) return;
      console.warn('[net] не удалось подключиться', e);
      this.fx.banner('сеть недоступна, играем локально', '#ff9a9a', 2600);
      this._netStatus('нет связи — локальная игра', '#ff9a9a');
      this.netLocal = true;
      // Сессию гасим целиком: иначе клиент Realtime продолжит ломиться
      // в сокет до конца партии, которую мы уже играем локально
      this.net?.destroy();
      this.net = null;
      this.registry.set('net', null);
    });
  },

  /** Бой по переписке: дуэль или «Пати на босса» (net/raids.js) — данные в registry 'duel'. */
  get byMail() { return this.match.mode === 'duel' || this.match.raidId != null; },

  /** Сколько ходов уже сыграно в бою по переписке: вводные плашки — только в начале. */
  get mailTurns() { return this.byMail ? this.registry.get('duel')?.turns?.length ?? 0 : 0; },

  /**
   * «Лобби»: сессия уже поднята в комнате ожидания (menu/party.js) и
   * живёт в registry 'party'. Нет её (вкладку перезагрузили посреди
   * запуска) — бой без сети не имеет смысла, обратно в меню.
   */
  _setupParty() {
    const party = this.registry.get('party');
    if (!party || party.dead) { this.time.delayedCall(0, () => this.toMenu()); return; }
    this.room = party.room;
    this.net = party;
    party.scene = this;
    this.myTeam = party.myTeam;
    party.onStatus = (text) => this._netStatus(text);
    party.onDiverge = () => this.fx.banner('земля разошлась · синхронизирую', '#ffd166', 1600);
    party.sceneReady = true;
    this._netStatus('');
    // Опоздал или перезапустился — партию целиком у того, кто в ней
    if (!party.synced) party.requestSync();
  },

  /** Из итога «Лобби» — обратно в комнату ожидания, сессия остаётся. */
  backToParty() {
    this.net?.detachScene?.();
    this.registry.set('seed', null);
    this.registry.set('returnTo', 'party');
    this.scene.start('Menu');
  },

  /**
   * Ждём второго игрока: сеть поднята, но никто ещё не пришёл. Партия на
   * паузе — ни ходить, ни тикать часам. Нет сети вовсе — играем локально.
   */
  get waitingPeer() {
    return Boolean(this.room) && !this.net?.isDuel && !this.netLocal && !this.net?.paired;
  },

  /**
   * Живой бой на двоих: спарились, но полного снимка соперника ещё нет
   * (net.synced). Ходить нельзя (canAct) — поздний снимок затёр бы ход.
   * Дуэль и «Лобби» 3–4 сюда не входят: у них своя готовность.
   */
  get unsyncedPeer() {
    const net = this.net;
    return Boolean(net?.paired && !net.isDuel && !net.isParty && !net.synced);
  },

  /**
   * Плашка «Ждём соперника». Первые секунды молчит (по быстрому бою встреча
   * — дело мгновения), потом говорит, что ждём, а через WAIT_HINT секунд
   * предлагает выход: друга, похоже, сейчас нет в игре.
   */
  _updateWaitPanel() {
    const waiting = this.waitingPeer && this.turn.state !== STATE.OVER;
    if (!waiting) {
      if (this.waitUi) { for (const o of this.waitUi) o.destroy(); this.waitUi = null; }
      return;
    }
    const sec = (Date.now() - this._waitSince) / 1000;
    if (sec < 1.5) return;
    // Позвавшего нет — пусть бот напишет ему «заходи» (один раз за заход)
    if (sec >= 6 && !this._knocked && /^ZW/.test(this.room)) {
      this._knocked = true;
      knockRoom(this.room).then((r) => {
        if (!r || !this.scene.isActive()) return;
        this.knock = r;
        this.waitStage = null;   // перерисовать плашку с новой строкой
      });
    }
    const stage = sec >= this.constructor.WAIT_HINT ? 'long' : 'short';
    if (this.waitUi && this.waitStage === stage) return;
    for (const o of this.waitUi ?? []) o.destroy();
    this.waitStage = stage;
    const ui = [];
    const cx = CFG.VIEW_W / 2, cy = CFG.VIEW_H / 2;
    const tour = isTournamentRoom(this.room);
    ui.push(this.rig.ui(this.add.rectangle(0, 0, CFG.VIEW_W, CFG.VIEW_H, 0x070b14, 0.62)
      .setOrigin(0, 0).setScrollFactor(0).setDepth(DEPTH.HUD + 10).setInteractive()));
    const long = stage === 'long';
    const title = long ? 'Соперника пока нет' : 'Ждём соперника…';
    const knocked = this.knock?.sent || this.knock?.reason === 'limit';
    const sub = knocked
      ? `${this.knock.owner} получил сообщение в Telegram — как зайдёт, бой начнётся`
      : long
        ? (tour ? 'Он ещё не открыл бой. Можно подождать здесь или вернуться позже'
          : 'Похоже, его сейчас нет в игре. Позови ещё раз — или сыграй иначе')
        : 'Бой начнётся, как только он зайдёт';
    ui.push(this._hudText(cx, cy - 96, title, font(40, 800, '#ffd166')));
    ui.push(this._hudText(cx, cy - 46, sub, font(18, 700, UI.textDim)).setAlign('center')
      .setWordWrapWidth(Math.min(CFG.VIEW_W - 60, 640)));
    ui.push(this._hudText(cx, cy - 10, `комната ${this.room}`, font(16, 700, UI.textDim)));
    if (!tour) ui.push(this._overButton(-140, 'Позвать', () => this.shareInvite(), 'wait-invite', -60));
    ui.push(this._overButton(tour ? 0 : 140, 'В меню', () => this.toMenu('root'), 'wait-menu', -60));
    if (long && !tour) {
      ui.push(this._overButton(-140, 'С ботом', () => this.leaveRoomForBot(), 'wait-bot', 24));
      ui.push(this._overButton(140, '⚔️ Дуэль', () => this.toMenu('duels'), 'wait-duel', 24));
    }
    this.waitUi = ui;
  },

  /** Друга нет — бой с ботом вместо комнаты, без рейтинга. */
  leaveRoomForBot() {
    this._dropNetSession();
    this.net = null;
    this.registry.get('lobby')?.unhost?.();
    forgetStartRoom();
    this._dropRoomFromUrl();
    this.registry.set('match', fallbackMatch());
    this.scene.restart();
  },

  /**
   * Партия брошена: сессию забыть (возвращаться в неё не предложим) и
   * закрыть, из registry — сессию и зерно. Поле this.net не трогает: его
   * обнуляет тот, кому это нужно (leaveRoomForBot).
   */
  _dropNetSession() {
    this.net?.forget();
    this.net?.destroy();
    this.registry.set('net', null);
    this.registry.set('seed', null);
  },

  /** Убрать ?room= из адреса без перезагрузки: иначе следующий бой снова зашёл бы в комнату. */
  _dropRoomFromUrl() {
    if (!new URLSearchParams(location.search).has('room')) return;
    const url = new URL(location.href);
    url.searchParams.delete('room');
    history.replaceState(null, '', url);
  },

  /**
   * Строка статуса сети в HUD: «комната КОД · …» и текст. text == null —
   * перерисовать прежний текст (relayout передаёт и прежний цвет).
   */
  _netStatus(text, color) {
    if (text != null) { this.netStatusText = text; this.netStatusColor = color; }
    const parts = [];
    if (this.room) parts.push(`комната ${this.room}${isCasualRoom(this.room) ? ' · без рейтинга' : ''}`);
    if (this.netStatusText) parts.push(this.netStatusText);
    this.hud.setNetStatus(parts.join(' · '), color);
  },

  /** Строка «чей ход» в сетевой партии. Переписывается только при смене. */
  _updateNetStatus() {
    this._updateWaitPanel();
    this.skipBtn?.setVisible(Boolean(this.net?.isDuel && this.net.showing && !this.net.skip));
    if (!this.net?.connected || this.turn.state === STATE.OVER) return;
    if (this.net.isDuel) {
      const [text, color] = this._duelStatus();
      if (text !== this.netStatusText) this._netStatus(text, color);
      this.rewatchBtn?.setVisible(this.net.canRewatch && !this.duelUi?.length);
      return;
    }
    if (this.net.isParty) {
      const [text, color] = this._partyStatus();
      if (text !== this.netStatusText) this._netStatus(text, color);
      return;
    }
    const mine = this.turn.currentTeam === this.net.myTeam;
    let text = mine ? 'ваш ход' : 'ход соперника';
    let color = mine ? '#8ef0a0' : '#ffd166';
    // Снимка соперника ещё нет — ходить нельзя (canAct), так и пишем
    if (this.unsyncedPeer) { text = 'подключаемся…'; color = '#ffd166'; }
    if (this.net.ownDown) { text = 'нет связи — переподключаемся…'; color = '#ff9a9a'; }
    else if (this.net.peerLost) {
      const left = Math.max(0, Math.ceil(CFG.NET_GONE - this.net.peerSilence));
      text = `соперник не в сети · ждём ${left} с`;
      color = '#ff9a9a';
    }
    if (text !== this.netStatusText) this._netStatus(text, color);
  },

  /** Строка «чей ход» в «Лобби»: твой, имя игрока, бот; кто не в сети. */
  _partyStatus() {
    const net = this.net, cur = this.turn.currentTeam;
    if (cur === net.myTeam && net.drives(cur)) return ['ваш ход', '#8ef0a0'];
    if (cur === net.myTeam) return ['за тебя ходит бот · вернёшься со следующего хода', '#ffd166'];
    if (net.peerLost) {
      const left = Math.max(0, Math.ceil(net.constructor.GONE_AFTER - net.peerSilence));
      return [`${net.nameOf(cur)} не в сети · ждём ${left} с`, '#ff9a9a'];
    }
    const seat = net.game?.seats?.[cur];
    if (!seat) return ['ход бота', '#ffd166'];
    return [net.drives(cur) || net.gone.has(seat.id) ? `ход: ${seat.name} (бот)` : `ход: ${seat.name}`, '#ffd166'];
  },

  /** Спарились (net/session.js): перезапускаем партию с общим зерном. */
  startNetMatch(seed, myTeam) {
    this.myTeam = myTeam;
    // Спарились — в лобби мы больше не стол и не ищущий
    this.registry.get('lobby')?.busy();
    this.registry.set('seed', seed);
    this.gameOverUi = null;
    // Перезапуск безусловный: к моменту встречи локальная партия уже могла
    // уйти вперёд, а начинать надо с одинакового состояния.
    this.scene.restart();
  },

  /** Ссылка-приглашение для второго игрока (без комнаты — на новую случайную). */
  inviteLink(room = this.room) {
    return makeInviteLink(room || randomRoom());
  },

  /**
   * Кнопка «звенья»: в комнате — копирует ссылку, вне комнаты — спрашивает
   * код друга (пусто — создаём свою) и перезаходит уже в комнату.
   */
  shareInvite() {
    if (this.net?.isParty) {
      shareParty(this.room).then((shared) => {
        if (!shared) this.fx.banner(`ссылка скопирована · комната ${this.room}`, '#ffd166', 2600);
      });
      return null;
    }
    if (this.room) {
      const link = this.inviteLink();
      // В Telegram зовём родным выбором контакта, снаружи — буфером обмена
      if (shareRoom(this.room, link)) return link;
      copyText(link);
      this.fx.banner(`ссылка скопирована · комната ${this.room}`, '#ffd166', 2600);
      return link;
    }
    askText({
      title: 'Игра вдвоём', label: 'Код комнаты друга', placeholder: 'пусто — создать свою',
      maxLength: 10, upper: true, okText: 'Дальше',
      validate: (v) => (!v || /^[A-Z0-9]{4,10}$/.test(v) ? null : 'код — от 4 до 10 букв и цифр'),
    }).then((answer) => {
      if (answer === null) return;
      const room = answer || randomRoom();
      copyText(this.inviteLink(room));
      // Перезаход: сессия поднимается на старте сцены. Адрес всегда сайта:
      // t.me-ссылка внутри игры никуда не ведёт
      const url = new URL(location.href);
      url.searchParams.set('room', room);
      location.href = url.toString();
    });
    return null;
  },

  /**
   * Шаг соперника (повтор дуэли, живой бой): боец едет к нему плавно за dur
   * мс, по кадрам и по настоящим часам. dur = 0 или шаг «через трос» —
   * сразу. null — перестать вести.
   */
  followMove(m, dur = 0) {
    if (!m) { this._moveTrack = null; return; }
    const prev = this._moveTrack?.to;
    if (prev && dur > 30 && smoothable(prev, m)) {
      this._moveTrack = { from: prev, to: m, t0: performance.now(), dur };
      return;
    }
    this._moveTrack = { to: m, dur: 0 };
    applyMove(this, m);
  },

  /** Кадр плавного шага соперника (followMove): довести бойца до точки. */
  _tickMoveTrack() {
    const tr = this._moveTrack;
    if (!tr?.dur) return;
    const k = Math.min(1, (performance.now() - tr.t0) / tr.dur);
    applyMove(this, k >= 1 ? tr.to : lerpMove(tr.from, tr.to, k));
    if (k >= 1) tr.dur = 0;
  },

  /**
   * Свой ход — сопернику вживую: где боец, куда целится, сколько набрал.
   * Раз в сто миллисекунд и только если что-то поменялось; иначе зритель
   * видел бы соперника застывшим до самого выстрела.
   */
  _streamMove(realDt) {
    const net = this.net;
    if (!net?.connected || this.turn.currentTeam !== (net.recTeam ?? net.myTeam)) return;
    if (this.turn.state !== STATE.AIM || this.replaying) return;
    if (this.landing()) return;   // десант каждый сажает сам
    this._moveClock += realDt;
    if (this._moveClock < 0.1) return;
    this._moveClock = 0;
    const m = captureMove(this);
    if (!m) return;
    const key = JSON.stringify(m);
    if (key === this._lastMove) return;
    this._lastMove = key;
    net.sendMove(m);
  },

  /**
   * Ждать ли ход соперника дальше. Ждём всегда — за него не играем: раньше
   * через двадцать секунд клиент продолжал один, и партии расходились
   * навсегда. Потерянный снимок ловится по номеру хода в пинге, а не по
   * таймеру. Если соперника нет NET_GONE секунд — партия наша.
   * (TurnManager передаёт сюда свой таймер — он не нужен.)
   */
  holdForPeer() {
    const net = this.net;
    if (!net?.connected) return false;
    // Лобби 3–4: ушедшего заменяет бот старшего (net/party.js), партию не отдаём
    if (net.isParty) return true;
    if (net.peerGone) { this.onPeerGone(); return false; }
    return true;
  },

  /**
   * Ждём ли мы сейчас хода соперника. Пока ждём, очередь не двигаем сами:
   * её передаёт тот, кто ходил. Победа — исключение, её видно обоим.
   */
  awaitingPeer() {
    if (!this.net?.connected) return false;
    // Дуэль: пока идёт повтор хода (в том числе своего — «Пересмотреть
    // ход»), очередь ведёт история, а не мы: иначе в повторе своего хода
    // не было видно ходьбы, а после выстрела он висел до тайм-аута
    if (this.net.isDuel && this.net.phase === 'replay') return this.checkVictory() === null;
    // Ход соперника-бота разыгрывается здесь же — ждать некого
    if (this.net.isDuel && this.net.phase === 'botplay') return false;
    // Лобби 3–4: ждём, если эту команду ведёт не это устройство
    if (this.net.isParty) return !this.net.drives(this.turn.currentTeam) && this.checkVictory() === null;
    if (this.turn.currentTeam === this.net.myTeam) return false;
    return this.checkVictory() === null;
  },

  /**
   * Соперник так и не вернулся: победа оставшемуся. Зовёт закрытый
   * TurnManager._gameOver напрямую: обычного конца хода тут нет, а
   * публичного «закончить партию» у TurnManager пока нет.
   */
  onPeerGone(why = 'соперник не вернулся') {
    if (this.turn.state === STATE.OVER) return;
    this.fx.banner(why, '#ff9a9a', 2600);
    this.turn._gameOver(this.net.myTeam);
  },

  /** Соперник вышел сам (net/session.js, bye). over — уже с экрана итога: реванша не будет. */
  onPeerLeft(over) {
    if (!over) { this.onPeerGone('соперник вышел из боя'); return; }
    if (this.turn.state !== STATE.OVER) return;
    this.fx.banner('соперник ушёл — реванша не будет', '#ff9a9a', 2600);
    // Итог уже на экране: кнопка «Реванш» никуда не ведёт — гасим её
    if (this._rematchSub?.active) this._rematchSub.setText('соперник ушёл — реванша не будет');
    if (this._rematchBtn?.active) { this._rematchBtn.disableInteractive().setAlpha(0.45); this._rematchBtn.label?.setAlpha(0.45); }
  },

  /**
   * Стол занят (net/session.js, full): хозяин уже спарился с другим — мы
   * третьи. Обратно в «Онлайн» к списку столов, там же — почему.
   * Зовётся из обработчика сообщения, сцена может быть посреди рестарта.
   */
  onTableBusy() {
    // Повторно не позовут: сессия после full молчит (rejected)
    this.toMenu();
    // После toMenu: та сама ставит returnTo только для своих режимов
    this.registry.set('returnTo', 'online');
    this.registry.set('menuNote', 'комната заполнена — мест больше нет');
  },

  /** Соперник нажал реванш раньше нас — покажем это. */
  onPeerRematch() {
    this.fx.banner('соперник хочет реванш', '#8ef0a0', 2200);
  },

  /**
   * Итог — серверу. Локальный расчёт уже на экране как предварительный;
   * ответ сервера дописывает строку: засчитано, ждём соперника или бой без
   * рейтинга. Только для вошедших в аккаунт: анонима сервер не знает.
   */
  _reportToServer(won, ratingText, leagueText, tourney = false) {
    if (!this.net?.opponent?.id) return;
    if (tourney) {
      ratingText.setText('турнирный матч · отправляю итог…');
      reportResult({ room: this.room, seed: this.seed, opponent: this.net.opponent.id, won }).then((res) => {
        if (!ratingText.active) return;
        const text = {
          done: won ? 'турнирный матч · победа засчитана, ты проходишь дальше' : 'турнирный матч · итог засчитан',
          waiting: 'турнирный матч · ждём отчёт соперника',
          disputed: 'турнирный матч · итоги разошлись — решит админ',
        }[res?.match] ?? (res?.error ? `турнирный матч · ${res.error}` : 'турнирный матч · сервер недоступен');
        ratingText.setText(text);
      });
      return;
    }
    if (!serverAvailable()) {
      ratingText.setText(`${ratingText.text} · без аккаунта бой не в рейтинге`);
      return;
    }
    const me = player();
    const before = me.rating;
    ratingText.setText(`${ratingText.text} · отправляю…`);
    reportResult({ room: this.room, seed: this.seed, opponent: this.net.opponent.id, won })
      .then((res) => {
        // Принят — досылать нечего; ошибка — запись останется (net/liveReport.js)
        if (res && res.status !== 'error') dropLive(this.room, this.seed);
        if (!ratingText.active) return;
        const now = player();
        const base = `рейтинг ${now.rating}`;
        if (res?.status === 'confirmed') {
          const d = res.delta ?? now.rating - before;
          ratingText.setText(`${base} (${d >= 0 ? '+' : ''}${d}) · засчитано`);
        } else if (res?.status === 'pending') {
          ratingText.setText(`${base} · ждём отчёт соперника`);
        } else if (res?.status === 'unrated') {
          ratingText.setText(`${base} · без рейтинга: у соперника нет аккаунта`);
        } else if (res?.status === 'disputed') {
          ratingText.setText(`${base} · итоги разошлись, бой не засчитан`);
        } else {
          ratingText.setText(`${base} · сервер недоступен, засчитано локально`);
        }
        leagueText.setColor(leagueOf(now.rating).text);
      });
  },
};
