/**
 * Бой по сети вживую: экран «Онлайн» (лобби со столами), поиск соперника с
 * отсчётом до боя с ботом, свой стол с кодом и ссылкой, вход по коду и
 * переход в комнату (startOnline). Кнопка «👥 Лобби (3–4)» и код ZP… в
 * «по коду» ведут в «Лобби» (menu/party.js: showCompany, joinParty).
 *
 * Экспорт: OnlinePart — методы для MenuScene.prototype (через src/core/mixin.js).
 * Зовут: «Режимы» → «Бой по сети», турниры (startOnline), «Вернуться в
 * бой» на главном, вызов друга без аккаунта (_liveChallenge), тесты
 * (showOnline, createGame, joinTable, startSearch, startOnline, lobby,
 * searchCount, fallbackText, hosting, onlineQueue, buttonTexts.quickmatch).
 *
 * Подводные камни:
 *   - Лобби (net/lobby.js) поднимается один раз и живёт всю сессию, и пока
 *     меню спит в бою: удар раз в 1,5 с зовёт onChange → _showTables. Рисовать
 *     можно только при section === showOnline (в shutdown section = null).
 *   - Поиск и стол — состояние лобби, а не экрана: уходя с экрана поиска
 *     или стола, их надо погасить (кнопки «Отменить»/«назад», ESC —
 *     _leaveLobby), иначе лобби сведёт в бой с любого другого экрана.
 *   - startSearch и showRoom перерисовываются при повороте: поиск при этом
 *     продолжается, стол открывается повторно (host идемпотентен).
 *   - Комната живёт в адресе (?room=): так работает ссылка-приглашение и
 *     партия переживает перезагрузку страницы.
 */
import { UI, font } from '../../ui/theme.js';
import { onlineMatch, fallbackMatch } from '../../core/match.js';
import { randomRoom, copyText } from '../../net/transport.js';
import { isCasualRoom, isTowerRoom, isPartyRoom } from '../../net/rooms.js';
import { Lobby } from '../../net/lobby.js';
import { syncMe, trackStep, prepareChallenge } from '../../net/server.js';
import { askText } from '../../ui/Overlay.js';
import { makeTransport } from '../../net/connect.js';
import { player } from '../../platform/player.js';
import { inviteLink as tgInviteLink, shareRoom, shareMessage, inTelegram } from '../../platform/telegram.js';
import { leagueOf, leagueLabel } from '../../platform/league.js';

/** Через сколько секунд поиска без соперника предлагается бой с ботом. */
export const FALLBACK_AFTER = 20;
/** Лобби не поднялось — через сколько пробовать снова, мс. */
const LOBBY_RETRY_MS = 6000;

export class OnlinePart {
  /** Режим онлайна: rated | casual. Запоминается в браузере. */
  get onlineQueue() {
    if (!this._queue) {
      try { this._queue = localStorage.getItem('worms.online.queue'); } catch { this._queue = null; }
      if (this._queue !== 'casual') this._queue = 'rated';
    }
    return this._queue;
  }

  set onlineQueue(q) {
    this._queue = q === 'casual' ? 'casual' : 'rated';
    try { localStorage.setItem('worms.online.queue', this._queue); } catch { /* инкогнито */ }
  }

  /**
   * «Онлайн»: полоса лиги, «Рейтинг / Без рейтинга», «Создать игру»,
   * «Быстрый бой» (поиск), открытые столы под кнопками, «по коду», «🏆 Топ».
   */
  showOnline() {
    this.section = this.showOnline;
    this._clear();
    // Профиль с сервера (только в Telegram): рейтинг там главный. Придёт —
    // раздел перерисуется с настоящими числами
    syncMe().then((row) => { if (row && this.section === this.showOnline) this.showOnline(); });
    const me = player();
    this._title('Онлайн', leagueLabel(me.rating));
    const cx = this.W / 2;
    // Крупно и просторно: в портрете — столбиком, в ландшафте столы справа.
    // Полоса лиги отсюда убрана — она на главном (мелкие подписи не читались)
    const p = this.portrait;

    // Профиль — Telegram-аккаунт; кабинет со статистикой по кнопке
    this._button('profile', cx, p ? 180 : 168, `${me.name} · кабинет`, '', () => this.openAccount(), { w: 440, h: p ? 60 : 52 });
    this.items.push(this.add.text(cx, p ? 222 : 200,
      `побед ${me.wins} · поражений ${me.losses}`, font(this.fz(this.fs(12)), 700, UI.textDim))
      .setOrigin(0.5, 0));

    // Режим: на рейтинг или без. У каждого свои столы и своя очередь
    // поиска; выбор запоминается.
    const tab = (key, label, queue) => this._button(key, cx + (queue === 'casual' ? 126 : -126), p ? 296 : 260,
      label, '', () => { this.onlineQueue = queue; this.showOnline(); },
      { w: 244, h: p ? 58 : 50, variant: this.onlineQueue === queue ? 'active' : 'normal' });
    tab('mode-rated', 'Рейтинг', 'rated');
    tab('mode-casual', 'Без рейтинга', 'casual');

    const y0 = p ? 396 : 336, step = p ? 112 : 88;
    const big = { w: Math.min(this.W - 64, 620), h: p ? 96 : 78, titleSize: 30, hintSize: 26 };
    this._button('create', cx, y0, 'Создать игру', 'стол увидят все в списке игр',
      () => this.createGame(), { ...big, variant: 'primary' });
    this._button('quickmatch', cx, y0 + step, 'Быстрый бой', this._searchHint(),
      () => this.startSearch(), big);
    // Втроём-вчетвером, комната по коду (menu/party.js)
    this._button('company', cx, y0 + step * 2, '👥 Лобби (3–4)', 'втроём или вчетвером',
      () => this.showCompany(), big);
    // Код от друга — редкий путь, кнопка маленькая и внизу
    this._button('join', this.W - 108, this.bottomY(48), 'по коду', '',
      () => this.askCode(), { w: 180, h: 56 });
    this._button('top', this.W - 300, this.bottomY(48), '🏆 Топ', '',
      () => { this.topFrom = 'online'; this.showTop(); }, { w: 170, h: 56 });

    this._back(() => this.showModes());
    this._ensureLobby();
    this._showTables(this.lobby?.tables() ?? []);
  }

  /** Подсказка под «Быстрым боем»: как подбираем и сколько человек ищут. */
  _searchHint() {
    const casual = this.onlineQueue === 'casual';
    const how = casual ? 'любой соперник, сразу' : 'соперник по рейтингу';
    const n = this.lobby?.searchingCount(this.onlineQueue);
    return n == null ? how : `${how} · сейчас ищут ${n}`;
  }

  /** Своя открытая игра: комната случайная, стол виден в лобби. */
  createGame() {
    this.showRoom(randomRoom(this.onlineQueue === 'casual'));
  }

  /**
   * Лобби поднимается один раз и живёт всю сессию (и пока идёт бой — там
   * оно помечает «в бою»): иначе список игроков собирался бы заново на
   * каждом переходе. Не поднялось — lobbyNote объясняет это на «Онлайне», и
   * пока игрок ждёт в сети, пробуем снова каждые LOBBY_RETRY_MS.
   */
  async _ensureLobby() {
    if (this.lobby || this.lobbyStarting) return;
    this.lobbyStarting = true;
    try {
      this.lobby = new Lobby(await makeTransport());
      this.lobby.onChange = () => this._showTables(this.lobby.tables());
      this.lobby.onMatch = (room) => this.startOnline(room);
      // Игровая сцена по нему узнаёт, что лобби есть, и отмечает «в бою»
      this.registry.set('lobby', this.lobby);
      await this.lobby.start();
      // Прошлая попытка могла не подняться — её «сеть недоступна» уже неправда
      this.lobbyNote = '';
      // Стол открыли или поиск начали раньше, чем лобби поднялось
      if (this.hosting) this.lobby.host(this.hosting);
      else if (this.section === this.startSearch) this.lobby.search(true, this.searchQueue);
    } catch (e) {
      console.warn('[лобби] не поднялось', e);
      // Сломанное лобби не держим: с ним поиск висел бы до перезагрузки
      this.lobby?.destroy();
      this.lobby = null;
      this.registry.set('lobby', null);
      const first = !this.lobbyNote;
      this.lobbyNote = 'сеть недоступна — играть можно по коду комнаты';
      if (first && this.section === this.showOnline) this.showOnline();
      // Сеть вернётся — поиск, стол и список оживут сами
      this.time.delayedCall(LOBBY_RETRY_MS, () => {
        if (this.hosting || this.section === this.startSearch || this.section === this.showOnline) this._ensureLobby();
      });
    } finally {
      this.lobbyStarting = false;
    }
  }

  /**
   * Открытые игры, как столы в «Дураке»: хозяин, лига, кнопка «Войти».
   * Список под кнопками в обеих ориентациях; в ландшафте влезает три-четыре
   * строки, в портрете — все.
   */
  _showTables(tables) {
    if (this.section !== this.showOnline) return;
    // Прежние строки — долой и из экрана, и из items: лобби бьётся раз в
    // полторы секунды, и список уничтоженных рос бы без конца
    const old = new Set(this.playerRows ?? []);
    for (const o of old) o.destroy();
    if (old.size) this.items = this.items.filter((o) => !old.has(o));
    this.playerRows = [];
    const rows = this.playerRows;

    const cx = this.W / 2;
    // Портрет — под кнопками; ландшафт — справа от них
    const p = this.portrait;
    const x = p ? cx - 300 : Math.min(cx + 340, this.W - 520);
    const top = p ? 730 : 150;
    const online = (this.lobby?.list().length ?? 0) + 1;
    const casual = this.onlineQueue === 'casual';
    tables = this.lobby ? this.lobby.tables(this.onlineQueue) : tables;
    // Счётчик ищущих живёт в подсказке «Быстрого боя» и обновляется с лобби
    const hint = this.buttonTexts?.quickmatch?.sub;
    if (hint?.active) this._fitHint(hint.setText(this._searchHint()));
    const head = this._fit(this.add.text(x, top,
      `Открытые игры${casual ? ' без рейтинга' : ' на рейтинг'} · в сети ${online}`,
      font(this.fz(this.fs(13)), 800, UI.accent)).setOrigin(0, 0), 600);
    rows.push(head);

    if (!tables.length) {
      rows.push(this._fit(this.add.text(x, top + 44, this.lobbyNote || 'пока никто не создал игру — создай свою',
        font(this.fz(this.fs(12)), 700, UI.textDim)).setOrigin(0, 0), 600));
    }

    const step = 70;
    const maxRows = Math.max(1, Math.floor((this.bottomY(96) - (top + 44)) / step));
    tables.slice(0, maxRows).forEach((t, i) => {
      const y = top + 44 + i * step;
      rows.push(this.add.text(x, y, t.name, font(this.fz(this.fs(14)), 800, UI.text)).setOrigin(0, 0));
      rows.push(this.add.text(x, y + 30, leagueLabel(t.rating),
        font(this.fz(this.fs(11)), 700, leagueOf(t.rating).text)).setOrigin(0, 0));
      this._button(`join-${t.id}`, x + 520, y + 28, 'Войти', '',
        () => this.joinTable(t.id), { w: 140, h: 52, into: rows });
    });
    // Строки — и в playerRows (их сменит следующий удар лобби), и в items
    // (их уберёт _clear, когда уйдём с раздела)
    for (const o of rows) this.items.push(o);
  }

  /** Войти в чужую открытую игру: лобби само отправит в комнату. */
  joinTable(peerId) {
    return this.lobby?.join(peerId) ?? null;
  }

  /** Поиск боя: ждём, пока лобби сведёт нас с кем-нибудь. */
  startSearch() {
    // Перерисовка того же экрана (повернули телефон, Telegram сменил
    // размер окна) — поиск продолжается: отсчёт до бота и расширение
    // круга по рейтингу не начинаются заново
    const resume = this.section === this.startSearch && this.lobby?.state === 'searching';
    this.section = this.startSearch;
    this._clear();
    const me = player();
    const queue = this.onlineQueue;
    const casual = queue === 'casual';
    this._title('Ищем соперника…', casual ? 'бой без рейтинга' : leagueLabel(me.rating));
    const cx = this.W / 2;

    // Подбор на рейтинг начинает с равных и постепенно расширяет круг.
    // Без этой строки экран выглядит зависшим: непонятно, ищет он ещё
    // впритык или уже согласен на любого.
    // Сколько человек ищут прямо сейчас — вместе с тобой. Главная строка
    // экрана: по ней видно, есть ли вообще с кем играть.
    this.searchCount = this.add.text(cx, 168, 'загружаем список игр…', font(this.fz(24), 800, UI.text)).setOrigin(0.5, 0);
    this.items.push(this.searchCount);
    this.searchStatus = this.add.text(cx, 214, 'Ищем соперника…',
      font(this.fz(this.fs(16)), 800, UI.accent)).setOrigin(0.5, 0);
    this.items.push(this.searchStatus);
    this.items.push(this.add.text(cx, 244, casual
      ? 'Подойдёт любой, кто тоже ищет бой без рейтинга.'
      : 'Круг поиска расширяется каждые пять секунд ожидания.',
      font(this.fz(this.fs(13)), 700, UI.textDim)).setOrigin(0.5, 0));
    // Пока людей мало, ждать можно долго. Через FALLBACK_AFTER секунд — бой
    // с ботом, честно подписанный и без рейтинга; можно и не ждать
    if (!resume) this.searchStarted = performance.now();
    this.fallbackText = this.add.text(cx, 284, '', font(this.fz(this.fs(14)), 700, UI.textDim)).setOrigin(0.5, 0);
    this.items.push(this.fallbackText);

    this._button('cancel', cx, 360, 'Отменить поиск', '', () => {
      this.lobby?.search(false);
      this._stopSearchTicker();
      this.showOnline();
    }, { w: 300, h: 56 });
    this._button('bot-now', cx, 432, 'Сразу с ботом', 'без рейтинга', () => this._fallbackToBot(),
      { w: 300, h: 60 });

    this._ensureLobby();
    this.searchQueue = queue;
    if (!resume) this.lobby?.search(true, queue);
    this._startSearchTicker();
  }

  /** Строка статуса живёт своим таймером: лобби бьётся реже, чем хочется глазу. */
  _startSearchTicker() {
    this._stopSearchTicker();
    const tick = () => {
      if (this.section !== this.startSearch || !this.searchStatus?.active) {
        this._stopSearchTicker();
        return;
      }
      // Лобби могло подняться уже после нажатия «искать»
      if (this.lobby && this.lobby.state !== 'searching' && !this.lobby.matched) {
        this.lobby.search(true, this.searchQueue);
      }
      const text = this.lobby?.statusText();
      if (text) this.searchStatus.setText(text);
      const left = Math.ceil(FALLBACK_AFTER - (performance.now() - this.searchStarted) / 1000);
      if (left <= 0 && !this.lobby?.matched) { this._fallbackToBot(); return; }
      this.fallbackText?.setText(`никого не найдём за ${left} с — сыграешь с ботом`);
      const n = this.lobby?.searchingCount(this.searchQueue);
      if (n != null) this.searchCount?.setText(`Сейчас ищут: ${n}${n === 1 ? ' — только ты' : ''}`);
    };
    this.searchTicker = this.time.addEvent({ delay: 400, loop: true, callback: tick });
    tick();
    this.events.once('shutdown', () => this._stopSearchTicker());
  }

  /** Соперник не нашёлся (или ждать не хочется): бой с ботом на башне. */
  _fallbackToBot() {
    if (this.lobby?.matched) return;
    this.lobby?.search(false);
    this._stopSearchTicker();
    this.start(fallbackMatch());
  }

  /** Погасить таймер строки поиска. */
  _stopSearchTicker() {
    this.searchTicker?.remove();
    this.searchTicker = null;
  }

  /**
   * Уйти с поиска и со своего стола: лобби перестаёт искать и прячет стол.
   * Для выходов в обход кнопок экрана (ESC).
   */
  _leaveLobby() {
    if (this.lobby?.state === 'searching') this.lobby.search(false);
    if (this.hosting) { this.hosting = null; this.lobby?.unhost(); }
  }

  /** «Войти по коду»: окно с полем; код — сразу в комнату. */
  askCode() {
    askText({
      title: 'Войти по коду', label: 'Код комнаты', placeholder: 'например, K7QX2M',
      maxLength: 10, upper: true, okText: 'Войти',
      note: 'Код показывает тот, кто создал игру. Ссылка-приглашение работает и без него.',
      validate: (v) => (/^[A-Z0-9]{4,10}$/.test(v) ? null : 'код — от 4 до 10 букв и цифр'),
    }).then((code) => {
      if (!code) return;
      // Код «Лобби» — в комнату ожидания, а не в бой на двоих
      if (isPartyRoom(code)) this.joinParty(code);
      else this.startOnline(code);
    });
  }

  /**
   * Игра создана: стол виден в лобби, код и ссылка — для друга. Хозяин
   * ждёт здесь; как только кто-то войдёт (из лобби или по ссылке), лобби
   * отправит обоих в комнату.
   */
  showRoom(room) {
    this.section = () => this.showRoom(room);
    this._clear();
    this._title('Игра создана', isTowerRoom(room)
      ? 'островки · без рейтинга'
      : isCasualRoom(room)
        ? 'без рейтинга · стол виден всем в списке игр'
        : 'на рейтинг · стол виден всем в списке игр');
    const cx = this.W / 2;

    this.hosting = room;
    this._ensureLobby();
    this.lobby?.host(room);

    const code = this.add.text(cx, 176, room, font(this.fz(72), 800, UI.accent)).setOrigin(0.5, 0);
    this.items.push(code);
    this.items.push(this.add.text(cx, 268, 'код для друга', font(this.fz(this.fs(12)), 700, UI.textDim)).setOrigin(0.5, 0));

    const link = this.inviteLink(room);
    // В Telegram зовём родным выбором чата: в башню — карточкой «вызов на
    // бой» с кнопкой (Telegram 8.0+), иначе ссылкой; снаружи — буфером обмена
    this._button('copy', cx, 330, isTowerRoom(room) ? 'Вызвать друга' : 'Позвать друга', '',
      async () => {
        trackStep('invite');
        if (isTowerRoom(room) && inTelegram()) {
          const id = await prepareChallenge(room, link);
          if (shareMessage(id)) return;
        }
        if (shareRoom(room, link)) return;
        copyText(link);
        // Подтверждение одно на все нажатия: иначе оно множится стопкой
        if (this.copiedLabel) return;
        this.copiedLabel = this.add.text(cx, 372, 'ссылка скопирована', font(this.fz(this.fs(13)), 700, '#8ef0a0'))
          .setOrigin(0.5, 0);
        this.items.push(this.copiedLabel);
      }, { w: 340, h: 58, variant: 'primary' });
    this.items.push(this.add.text(cx, 404, 'ждём соперника…', font(this.fz(this.fs(15)), 800, UI.accent)).setOrigin(0.5, 0));
    // Запасной путь, если лобби не поднялось: ждать внутри комнаты
    this._button('enter', cx, 462, 'Войти в комнату самому', 'ждать соперника внутри',
      () => this.startOnline(room), { w: 340, h: 56 });

    const leave = () => { this.hosting = null; this.lobby?.unhost(); this.showOnline(); };
    this._button('cancel', this.W - 108, this.bottomY(46), 'Отменить', '', leave, { w: 180, h: 50 });
    this._back(leave);
  }

  /** Ссылка-приглашение в комнату (Telegram или сайт). */
  inviteLink(room) {
    return tgInviteLink(room);
  }

  /**
   * Вызов без аккаунта (сайт без входа): живая комната на башне, ждать
   * друга вдвоём; в Telegram сразу открывается выбор чата для карточки.
   * С аккаунтом вызов — дуэль по переписке (challengeFriend → duelChallenge).
   */
  _liveChallenge() {
    const room = randomRoom(true, true);
    this.showRoom(room);
    this.time.delayedCall(250, () => { if (inTelegram()) this.buttonHandlers?.copy?.(); });
  }

  /**
   * Онлайн отличается тем, что комната живёт в адресе: так работает ссылка
   * -приглашение и так же партия переживает перезагрузку страницы.
   */
  startOnline(room) {
    this.hosting = null;
    this.lobby?.busy();
    const url = new URL(location.href);
    url.searchParams.set('room', room);
    history.replaceState(null, '', url);
    this.start(onlineMatch(room));
  }
}
