/**
 * Дуэли по переписке («шахматные»): список «Мои дуэли» с кнопкой
 * «⚔️ Вызвать на дуэль» сверху → экран «Кого вызвать» (Друзья · По рейтингу:
 * друг, ближайшие по рейтингу, «Любой по силе», карточка в любой чат), сдача, открытие партии (из
 * списка, по кнопке бота ?duel=ID, по коду приглашения startapp) и значок
 * «твой ход» для главного экрана.
 *
 * Срок хода (net/duelTime.js): выбирается на «Кого вызвать» рядом «на ход:
 * 10 мин · 1 час · 1 день · 3 дня» (кнопки duel-time-<мс>) и запоминается;
 * все вызовы отсюда — с другом, по рейтингу, «Любой по силе», карточкой и
 * «Позвать» из топа или ?rival= — берут запомненный. В списке срок — плашкой
 * «⏱ 10 мин» у имени соперника.
 *
 * Экспорт: DuelsPart — методы для MenuScene.prototype (через src/core/mixin.js).
 * Зовут: «ДУЭЛЬ» и плашка «Твой ход» (у новичка) на главном, топ друзей
 * и знакомых, «Путь новичка», глубокие ссылки в MenuScene.create, ?rival=,
 * возврат из боя (returnTo duels), тесты (showDuels, showDuelPick, challengeFriend,
 * duelNoteText, buttonHandlers['duel-turn'], section === showDuels).
 *
 * Подводные камни:
 *   - Сводка дуэлей (duelsTurn, duelsLive — только 'active', duelsNext,
 *     duelsKey) живёт на экземпляре сцены всю сессию; первый ответ после
 *     запуска всегда «изменилась» и перерисовывает главный. С ней вместе —
 *     сводка боёв с боссами (menu/raid.js _noteRaids).
 *   - duelsFrom: 'tab' — снизу вкладки (открыто с главного), иначе
 *     «назад» на главный. Без входа список пуст, но кнопки новой дуэли
 *     есть: без входа они зовут друга ссылкой в игру (_inviteFriend).
 *   - Ход, не дошедший до сервера, досылается (flushPendingTurns) перед
 *     каждым запросом списка и перед открытием дуэли.
 */
import { UI, font } from '../../ui/theme.js';
import { markInvited } from '../../platform/path.js';
import { copyText } from '../../net/transport.js';
import { loggedIn, onAccountChange, trackStep, fetchDuels, fetchDuel, createDuel, joinDuel, resignDuel, fetchFriends, fetchRivals, fetchRaids } from '../../net/server.js';
import { duelMatch, flushPendingTurns } from '../../net/duel.js';
import { shareChessInvite } from '../../net/invite.js';
import { haptic, inTelegram, refLink, shareLink, askDuelWriteAccess, groupLink, openGroupAdd, startRaidCode } from '../../platform/telegram.js';
import { leftText, ellipsize, seenText } from './format.js';
import { leagueOf } from '../../platform/league.js';
import { TURN_TIMES, savedTurnMs, saveTurnMs, turnTimeLabel } from '../../net/duelTime.js';

/** Где на «Кого вызвать» начинается список: выше — вкладки и выбор срока. */
const PICK_TOP = 324;

export class DuelsPart {
  /**
   * «Позвать друга» — всегда на шахматную партию: позвал и ушёл, друг
   * ходит первым, бот напишет, когда твой ход. Новичку по такой ссылке и
   * тебе — по коробке (server/shop.mjs referral). Без входа партии нет —
   * тогда просто ссылка в игру, коробки те же.
   */
  _inviteButton(x, y, w, h = 90) {
    const link = refLink();
    return this._button('invite', x, y, '⚔️ Позвать друга', link ? 'на дуэль · обоим по коробке' : 'работает в Telegram',
      () => this._inviteFriend(), { w, h, titleSize: 25, hintSize: 17, enabled: Boolean(link), variant: 'primary' });
  }

  /** Позвать друга: с входом — шахматная партия карточкой в чат, без — ссылка в игру. */
  _inviteFriend() {
    // Гость на сайте: дуэли — с аккаунтом, сначала вход или регистрация
    if (globalThis.WORMS_TELEGRAM_ONLY && !loggedIn() && !inTelegram()) { this.openAccount(); return; }
    markInvited();
    if (loggedIn()) { this.challengeFriend(); return; }
    const link = refLink();
    trackStep('invite');
    if (link && !shareLink(link, 'Залетай в бой! По этой ссылке нам обоим дадут коробку со скином 🎁')) copyText(link);
  }

  /**
   * Позвать друга. С аккаунтом — дуэль по переписке (duelChallenge):
   * позвал и ушёл, первым ходит друг, бот напишет, когда твой ход. friend —
   * «Позвать» из топа друзей: вызов сразу ему. Без аккаунта (сайт без
   * входа) — живая комната на башне (_liveChallenge).
   */
  challengeFriend(friend = null) {
    if (loggedIn()) { this.duelChallenge(friend); return; }
    this._liveChallenge();
  }

  /**
   * «⚔️ ДУЭЛЬ»: соперник по силе одним тапом — сервер подберёт живого или
   * из топа. Ходишь первым — сразу в бой.
   */
  async randomDuel() {
    if (!loggedIn()) { this._inviteFriend(); return; }
    this.duelsAt = 0;
    this.duelsFrom = this.duelsFrom ?? 'tab';
    this.showDuels();
    const here = this._staying();
    this._duelNote('подбираю соперника по силе…');
    this._askDuelWrite();
    try {
      await flushPendingTurns();
      const d = await createDuel({ random: true, turnMs: savedTurnMs() });
      trackStep('invite');
      if (!here()) return;
      haptic('win');
      this.openDuel(d.id);
    } catch (e) {
      if (!here()) return;
      this.showDuels();
      this._duelNote(e.message || 'не вышло — попробуй ещё раз', 5000);
    }
  }

  /**
   * Вызов по переписке. friend — сразу ему (бот пишет «твой ход»), иначе —
   * карточкой в любой чат: кто первым примет, тот и ходит первым. Сам
   * вызвавший никого не ждёт — попадает в список дуэлей.
   */
  async duelChallenge(friend = null) {
    this.duelsAt = 0;
    this.showDuels();
    const here = this._staying();
    this._duelNote(friend ? `вызываю: ${friend.name}…` : 'готовлю вызов…');
    try {
      const turnMs = savedTurnMs();
      await flushPendingTurns();
      const d = await createDuel(friend ? { opponent: friend.id, theyFirst: true, turnMs } : { link: true, theyFirst: true, turnMs });
      trackStep('invite');
      if (friend && !here()) return;
      if (friend && d.existing) {
        this.showDuels();
        this._duelNote(`С ${friend.name} дуэль уже идёт — она в списке`, 5000);
        return;
      }
      if (friend) {
        haptic('win');
        this.showDuels();
        this._duelNote(`Вызов ушёл: ${friend.name} ходит первым · бот напишет, когда твой ход`, 6000);
        this._askDuelWrite();
        return;
      }
      const shared = await shareChessInvite(d.code, d.turnMs);
      if (!here()) return;
      this.showDuels();
      this._duelNote(shared ? 'Выбери чат — вызов уйдёт туда · бот напишет, когда твой ход' : 'ссылка на вызов скопирована', 6000);
      // После окна выбора чата: два окна Telegram разом не открываются
      this._askDuelWrite();
    } catch (e) {
      if (here()) this._duelNote(e.message);
    }
  }

  /** Вход в Telegram идёт сам и не сразу: ждём его, прежде чем звать сервер. */
  _whenLoggedIn(timeout = 10000) {
    if (loggedIn()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const off = onAccountChange(() => { if (loggedIn()) { off(); resolve(true); } });
      this.time.delayedCall(timeout, () => { off(); resolve(loggedIn()); });
    });
  }

  /** Сколько дуэлей ждут моего хода — для значка на главном. Не чаще раза в 15 секунд. */
  _refreshDuelBadge() {
    if (Date.now() - (this.duelsAt ?? 0) < 15_000) return;
    this.duelsAt = Date.now();
    // Сначала дослать ход, который не дошёл (оборвалась сеть, закрыли игру):
    // раньше он уходил, только когда открывали саму дуэль
    flushPendingTurns().then(() => Promise.all([fetchDuels(), fetchRaids()])).then(([r, x]) => {
      const fresh = [Boolean(r) && this._noteDuels(r), Boolean(x) && this._noteRaids(x)];
      if (!fresh.includes(true)) return;
      if (this.section === this.showRoot) this.showRoot();
    });
  }

  /** Запомнить сводку дуэлей для главного экрана. @returns {boolean} изменилась ли */
  _noteDuels(r) {
    const next = r.items.find((d) => d.myTurn) ?? null;
    const live = r.items.filter((d) => d.status === 'active').length;
    const key = `${r.myTurn}:${next?.id ?? 0}:${live}`;
    const changed = key !== this.duelsKey;
    this.duelsKey = key;
    this.duelsTurn = r.myTurn;
    this.duelsLive = live;
    this.duelsNext = next ? { id: next.id, name: next.opponent?.name ?? 'соперника' } : null;
    return changed;
  }

  /**
   * «Мои дуэли»: с кем, чей ход, сколько осталось, «Ходить» или «Смотреть».
   * Внизу — новая дуэль: с другом (из топа друзей) или ссылкой в любой чат.
   */
  showDuels() {
    this.section = this.showDuels;
    this._clear();
    this._title('Дуэли', 'по очереди · на ход от 10 минут до 3 дней');
    const cx = this.W / 2;
    const note = this.add.text(cx, 150, 'загружаю…', font(this.fz(this.fs(14)), 700, UI.textDim)).setOrigin(0.5, 0);
    this.items.push(note);
    // С главного (карточка «Дуэль», «Твой ход») — снизу вкладки, возврат —
    // «Играть»; иначе (вызов из топа, по ссылке) — «назад» на главный
    if (this.duelsFrom === 'tab') this._tabs('battle');
    else this._back();
    if (!loggedIn()) {
      // Без входа дуэлей нет, но кнопки те же: «Соперник по силе» и
      // «Позвать друга» без входа зовут друга ссылкой в игру
      note.setText('Дуэли — после входа через Telegram');
      this._fit(note, this.W - 48);
      this._renderDuels({ items: [], max: 5 }, 210);
      return;
    }
    const still = this._still();
    // Ход, который не дошёл до сервера, — сначала дослать: иначе список соврёт
    flushPendingTurns().then(() => fetchDuels()).then((r) => {
      if (!still()) return;
      if (!r) { note.setText('сервер недоступен — попробуй позже'); return; }
      this._noteDuels(r);
      this.duelsAt = Date.now();
      note.destroy();
      this._renderDuels(r);
    });
  }

  /**
   * Сверху — «⚔️ Вызвать на дуэль» (экран «Кого вызвать», пока дуэлей
   * меньше max), ниже — дуэли строками: соперник, чей ход и сколько
   * осталось, «Ходить» / «Ждём» / «Итог» и «сдаться» (двумя нажатиями).
   */
  _renderDuels({ items, max }, listTop = 150) {
    const W = this.W, cx = W / 2;
    const add = (o) => { this.items.push(o); return o; };
    const tall = this.portrait;
    const rowH = tall ? 156 : 96;
    const lw = Math.min(W - 48, 980);
    const lx0 = cx - lw / 2, lx1 = cx + lw / 2;
    const live = items.filter((d) => d.status === 'open' || d.status === 'active');
    // Сверху — одна главная кнопка: «Кого вызвать» (друзья · по рейтингу)
    const can = live.length < (max ?? 5);
    this._button('duel-pick', cx, listTop + 42, '⚔️ Вызвать на дуэль', 'друга или соперника по рейтингу',
      () => this.showDuelPick(), { w: Math.min(lw, 560), h: 84, enabled: can, variant: 'orange', titleSize: 28 });
    if (!can) {
      this._fit(add(this.add.text(cx, listTop + 92, `идёт ${live.length} из ${max} — доиграй одну, чтобы начать новую`,
        font(this.fz(this.fs(12)), 700, UI.textDim)).setOrigin(0.5, 0)), W - 48);
    }
    listTop += can ? 104 : 124;
    if (!items.length && loggedIn()) {
      add(this.add.text(cx, listTop + 10, ['Дуэлей пока нет.', 'Вызови друга или соперника по рейтингу'],
        font(this.fz(this.fs(15)), 700, UI.text))
        .setOrigin(0.5, 0).setAlign('center').setLineSpacing(8).setWordWrapWidth(Math.min(W - 60, 680)));
    }
    const g = add(this.add.graphics());
    items.forEach((d, i) => {
      const y = listTop + i * rowH;
      const h = rowH - 10;
      const going = d.status === 'open' || d.status === 'active';
      this._rowCard(add, g, lx0, y, lw, h, d.myTurn ? 'green' : 'wood',
        d.myTurn ? 0x1f2a1a : 0x161d2e, d.myTurn ? [3, 0x8ef0a0, 0.9] : [2, 0xffffff, 0.08]);
      this._rowHero(add, lx0 + 52, y + h - 2, h, d.opponent?.skin, 0.9);
      const nx = lx0 + 104;
      const room = (tall ? lx1 - 190 : lx1 - 360) - nx;
      // Срок хода — плашкой справа от имени: «⏱ 10 мин»
      const chip = add(this.add.text(0, y + h / 2 - 6, `⏱ ${turnTimeLabel(d.turnMs)}`,
        font(this.fz(this.fs(11)), 800, '#ffe9c2')).setOrigin(0, 1).setPadding(8, 2, 8, 2).setBackgroundColor('#00000055'));
      const name = this._fit(add(this.add.text(nx, y + h / 2 - 2, d.opponent ? ellipsize(d.opponent.name, tall ? 13 : 20) : 'по ссылке',
        font(this.fz(this.fs(15)), 800, UI.text)).setOrigin(0, 1)), Math.max(60, room - chip.displayWidth - 12));
      chip.setX(nx + name.displayWidth + 12);
      let line, color = UI.textDim;
      if (d.invite) line = 'вызов отправлен';
      else if (d.status === 'open' && !d.myTurn) line = 'ждём, кто примет ссылку';
      else if (d.myTurn) { line = `твой ход ${d.turn} · осталось ${leftText(d.deadline)}`; color = '#8ef0a0'; }
      else if (d.status === 'active') line = `ход соперника · у него ${leftText(d.deadline)}`;
      else if (d.status === 'cancelled') line = d.reason === 'noshow' ? 'отменена · первый ход не сделан вовремя' : 'отменена';
      else {
        const won = d.winner === d.me;
        line = d.winner === null ? 'ничья'
          : won ? ({ resign: 'победа · соперник сдался', timeout: 'победа · соперник пропустил ходы' }[d.reason] ?? 'победа')
            : ({ resign: 'поражение · ты сдался', timeout: 'поражение · пропущено 3 хода' }[d.reason] ?? 'поражение');
        if (won) color = '#ffd166';
      }
      this._fit(add(this.add.text(nx, y + h / 2 + 4, line, font(this.fz(this.fs(12)), 700, color)).setOrigin(0, 0)), room);
      const bx = lx1 - 90;
      const label = d.invite ? 'Позвать' : d.myTurn ? 'Ходить' : going ? 'Ждём' : 'Итог';
      const by = tall && going ? y + 46 : y + h / 2;
      const tap = d.invite
        ? () => shareChessInvite(d.code, d.turnMs).then((ok) => { if (!ok) this._duelNote('ссылка на вызов скопирована'); })
        : () => this.openDuel(d.id);
      this._button(`duel-open-${d.id}`, bx, by, label, '', tap,
        { w: 160, h: tall && going ? 74 : 60, titleSize: 28, variant: d.myTurn ? 'primary' : 'normal' });
      // Тап по самой строке — то же, что её кнопка: целиться в «Ходить» незачем
      const row = add(this.add.zone(lx0, y, lx1 - lx0 - 190 - (tall || !going ? 0 : 176), h).setOrigin(0, 0).setInteractive({ useHandCursor: true }));
      row.on('pointerup', () => { if (!this._dragging) { haptic('tap'); tap(); } });
      if (going) {
        // Сдаться — двумя нажатиями: первое спрашивает «точно?»
        const rx = tall ? bx : bx - 176, ry = tall ? y + h - 30 : y + h / 2;
        const key = `duel-resign-${d.id}`;
        this._button(key, rx, ry, d.opponent ? 'сдаться' : 'отменить', '', () => {
          const t = this.buttonTexts[key]?.title;
          if (this.resignAsk !== d.id) { this.resignAsk = d.id; t?.setText('точно?'); return; }
          this.resignAsk = null;
          const here = this._staying();
          const back = () => { if (here()) this.showDuels(); };
          resignDuel(d.id).then(back).catch(back);
        }, { w: 160, h: tall ? 48 : 60, titleSize: 22 });
      }
    });
    let bottom = listTop + Math.max(items.length, 1) * rowH + 20;
    // «Играть в своём чате» — добавить бота в группу: дуэли из чата и
    // недельная таблица чата (раньше ссылка была только в /help бота)
    if (groupLink()) {
      this._button('group-add', cx, bottom + 40, '👥 Играть в своём чате', 'добавь бота в группу — там таблица чата',
        () => { trackStep('invite'); openGroupAdd(); }, { w: Math.min(lw, 560), h: 80, titleSize: 26, hintSize: 20 });
      bottom += 100;
    }
    this._scrollable(bottom);
  }

  /**
   * «Кого вызвать»: переключатель «Друзья · По рейтингу» и список, у каждого
   * «⚔️ Вызвать». Друзья (server/friends.mjs: позванные, соперники по боям
   * и дуэлям) — он ходит первым, бот ему напишет; с кем дуэль уже идёт —
   * «Открыть». По рейтингу — «Любой по силе» и до шести ближайших по
   * рейтингу (/api/duels/rivals): ходишь первым и сразу в бой.
   * Под вкладками — срок хода (_turnTimeRow): касается всех вызовов отсюда.
   * Тесты: showDuelPick('friends' | 'rating'), кнопки pick-<id>, pick-any,
   * duel-time-<мс>.
   */
  showDuelPick(scope = this.pickScope ?? 'friends') {
    this.section = this.showDuelPick;
    this.pickScope = scope;
    this._clear();
    this._title('Кого вызвать');
    const W = this.W, cx = W / 2;
    const bw = Math.min(230, (W - 64) / 2);
    const seg = (key, label, x, on, onTap) => this._button(key, x, 160, label, '', onTap,
      { w: bw, h: 56, variant: on ? 'green' : 'normal', titleSize: 24 });
    seg('pick-friends', 'Друзья', cx - bw / 2 - 6, scope === 'friends', () => this.showDuelPick('friends'));
    seg('pick-rating', 'По рейтингу', cx + bw / 2 + 6, scope === 'rating', () => this.showDuelPick('rating'));
    this._back(() => this.showDuels());
    const note = this.add.text(cx, 214, 'загружаю…', font(this.fz(this.fs(14)), 700, UI.textDim)).setOrigin(0.5, 0);
    this.items.push(note);
    const still = this._still();
    if (!loggedIn()) {
      note.setText('Вызов на дуэль — после входа через Telegram');
      this._fit(note, W - 48);
      this._inviteButton(cx, 300, Math.min(W - 64, 460));
      return;
    }
    note.setY(PICK_TOP);
    this._turnTimeRow(212);
    const load = scope === 'friends'
      ? Promise.all([fetchFriends(), fetchDuels()]).then(([f, d]) => ({ rows: f.friends.filter((r) => !r.me), duels: d?.items ?? [] }))
      : Promise.all([fetchRivals(), fetchDuels()]).then(([r, d]) => ({ rows: r.items, duels: d?.items ?? [], rating: r.rating }));
    load.then(({ rows, duels, rating }) => {
      if (!still()) return;
      note.destroy();
      this._renderPick(scope, rows, duels, rating);
    }).catch((e) => { if (still()) note.setText(e.message || 'сервер недоступен — попробуй позже'); });
  }

  /** Список «Кого вызвать» (showDuelPick): сверху своя кнопка вкладки, ниже строки. */
  _renderPick(scope, rows, duels, rating = null) {
    const W = this.W, cx = W / 2;
    const add = (o) => { this.items.push(o); return o; };
    const tall = this.portrait;
    const lw = Math.min(W - 48, 980);
    const lx0 = cx - lw / 2, lx1 = cx + lw / 2;
    const friends = scope === 'friends';
    let y = PICK_TOP;
    // Сверху: друзьям — позвать нового (карточка в любой чат), по рейтингу — подбор одним тапом
    if (friends) {
      this._button('pick-invite', cx, y + 40, '＋ Позвать нового друга', 'в любой чат · обоим по коробке',
        () => this.duelChallenge(), { w: Math.min(lw, 520), h: 80, variant: 'blue', icon: 'ui_ic_friend' });
    } else {
      this._button('pick-any', cx, y + 40, '🎲 Любой по силе', 'подберу сам · ходишь первым',
        () => this.randomDuel(), { w: Math.min(lw, 520), h: 80, variant: 'orange', icon: 'ui_ic_duel' });
    }
    y += 100;
    if (!rows.length) {
      const lines = friends
        ? ['Друзей пока нет.', 'Здесь появятся те, кого ты позвал по своей ссылке, и все, с кем ты сыграл дуэль или бой на рейтинг.']
        : ['Рядом по рейтингу сейчас никого.', 'Нажми «Любой по силе» — подберу соперника сам.'];
      add(this.add.text(cx, y + 10, lines, font(this.fz(this.fs(15)), 700, UI.text))
        .setOrigin(0.5, 0).setAlign('center').setLineSpacing(8).setWordWrapWidth(Math.min(W - 60, 640)));
      return;
    }
    if (!friends) {
      add(this.add.text(cx, y, rating ? `ближе всех к твоему рейтингу · ${rating}` : 'ближе всех к твоему рейтингу',
        font(this.fz(this.fs(13)), 800, UI.accent)).setOrigin(0.5, 0));
      y += 30;
    }
    // С кем дуэль уже идёт — вместо «Вызвать» открыть её
    const going = new Map(duels.filter((d) => d.opponent && (d.status === 'open' || d.status === 'active'))
      .map((d) => [d.opponent.id, d]));
    const rowH = tall ? 100 : 78;
    const g = add(this.add.graphics());
    rows.forEach((r, i) => {
      const top = y + i * rowH;
      const h = rowH - 10;
      const d = going.get(r.id);
      this._rowCard(add, g, lx0, top, lw, h, 'wood', 0x161d2e, [2, 0xffffff, 0.08]);
      this._rowHero(add, lx0 + 50, top + h - 2, h, r.skin, 0.95);
      const nx = lx0 + 100;
      const bx = lx1 - 86;
      const room = bx - 84 - nx;
      this._fit(add(this.add.text(nx, top + h / 2 - 2, ellipsize(r.name, tall ? 14 : 20), font(this.fz(this.fs(15)), 800, UI.text))
        .setOrigin(0, 1)), room);
      const league = leagueOf(r.rating);
      // Друзьям — когда был в игре; по рейтингу — только рейтинг и лига (строка короче)
      const sub = d ? (d.myTurn ? 'дуэль идёт · твой ход' : 'дуэль идёт')
        : [`${r.rating}`, league.name, friends ? seenText(r.seenAt) : ''].filter(Boolean).join(' · ');
      this._fit(add(this.add.text(nx, top + h / 2 + 4, sub, font(this.fz(this.fs(11)), 700, d?.myTurn ? '#8ef0a0' : league.text))
        .setOrigin(0, 0)), room);
      const tap = d ? () => this.openDuel(d.id) : friends ? () => this.duelChallenge(r) : () => this._rivalDuel(r);
      this._button(`pick-${r.id}`, bx, top + h / 2, d ? (d.myTurn ? 'Ходить' : 'Открыть') : '⚔️ Вызвать', '', tap,
        { w: 148, h: Math.min(56, h - 18), titleSize: 19, variant: d && !d.myTurn ? 'normal' : 'primary' });
    });
    this._scrollable(y + rows.length * rowH + 20);
  }

  /**
   * «На ход: 10 мин · 1 час · 1 день · 3 дня» на «Кого вызвать»: подпись на
   * y, кнопки ниже. Тап запоминает срок (net/duelTime.js) и перерисовывает
   * только эту строку — список не грузится заново.
   */
  _turnTimeRow(y) {
    const W = this.W, cx = W / 2;
    const lw = Math.min(W - 48, 640);
    const gap = 10;
    const bw = Math.floor((lw - gap * (TURN_TIMES.length - 1)) / TURN_TIMES.length);
    const objs = [];
    const draw = () => {
      for (const o of objs) o.destroy();
      this.items = this.items.filter((o) => !objs.includes(o));
      objs.length = 0;
      const cur = savedTurnMs();
      const cap = this.add.text(cx, y, '⏱ сколько на ход — у каждого', font(this.fz(this.fs(13)), 800, UI.accent)).setOrigin(0.5, 0);
      this.items.push(cap);
      objs.push(cap);
      TURN_TIMES.forEach((ms, i) => {
        const x = cx - lw / 2 + bw / 2 + i * (bw + gap);
        this._button(`duel-time-${ms}`, x, y + 56, turnTimeLabel(ms), '', () => {
          if (ms === savedTurnMs()) return;
          saveTurnMs(ms);
          draw();
        }, { w: bw, h: 52, variant: ms === cur ? 'green' : 'normal', titleSize: 21, into: objs });
      });
    };
    draw();
  }

  /** Вызов соперника по рейтингу: ходишь первым — сразу в бой. */
  async _rivalDuel(r) {
    const here = this._staying();
    this._duelNote(`вызываю: ${r.name}…`);
    this._askDuelWrite();
    try {
      // Итог прошлой дуэли с ним мог не дойти — тогда сервер вернул бы её же
      await flushPendingTurns();
      const d = await createDuel({ opponent: r.id, turnMs: savedTurnMs() });
      trackStep('invite');
      if (!here()) return;
      if (d.existing) {
        this.showDuels();
        this._duelNote(`С ${r.name} дуэль уже идёт — она в списке`, 5000);
        return;
      }
      haptic('win');
      this.openDuel(d.id);
    } catch (e) {
      if (here()) this._duelNote(e.message || 'не вышло — попробуй ещё раз', 5000);
    }
  }

  /** Итог дуэли дошёл до сервера уже без её экрана — сказать, чем кончилась (net/duelStore.js). */
  _duelSettled(d) {
    this.duelsAt = 0;
    if (!this.section) return;
    const name = d.opponent?.name ?? 'Соперник';
    const t = this._toast(d.delta >= 0 ? `Дуэль засчитана: ${name} · рейтинг +${d.delta}` : `Дуэль засчитана: ${name} · рейтинг ${d.delta}`,
      { y: this.topY(70), color: d.delta >= 0 ? '#8ef0a0' : '#ffd166', stroke: true, hold: 4500 });
    // Раздел сейчас перерисуется свежим списком — подсказка это переживает
    this.items.splice(this.items.indexOf(t), 1);
    this.time.delayedCall(5000, () => t.destroy());
    if (this.section === this.showDuels) this.showDuels();
  }

  /** Строка-подсказка под заголовком раздела (ошибка, «создаю…»). */
  _duelNote(text, ms = 3500) {
    this.duelNoteText?.destroy();
    this.duelNoteText = this.add.text(this.W / 2, this.topY(18), text, font(this.fz(this.fs(14)), 800, '#ffd166'))
      .setOrigin(0.5, 0).setDepth(60).setPadding(10, 4, 10, 4).setBackgroundColor('#10131a');
    this.items.push(this.duelNoteText);
    // Таймер гасит свою подсказку, а не ту, что успела её сменить
    const note = this.duelNoteText;
    this.time.delayedCall(ms, () => { note.destroy(); if (this.duelNoteText === note) this.duelNoteText = null; });
  }

  /**
   * Первый вызов или принятие дуэли: Telegram один раз спросит разрешение
   * писать в личку (askDuelWriteAccess), а мы поясняем зачем. Не ждём —
   * отказ дуэль не останавливает.
   */
  _askDuelWrite() {
    if (askDuelWriteAccess()) this._toast('Напишу, когда будет твой ход', { y: this.topY(70), color: '#8ef0a0', stroke: true, hold: 3500 });
  }

  /** Открыть дуэль: вся история с сервера, сцена соберёт партию сама. */
  async openDuel(id) {
    const here = this._staying();
    this._duelNote('открываю дуэль…');
    const ok = await this._whenLoggedIn();
    if (!here()) return;   // передумал и ушёл с экрана — в бой не утаскиваем
    if (!ok) { this._openFailed('дуэли — после входа через Telegram'); return; }
    await flushPendingTurns();
    try {
      const d = await fetchDuel(id);
      if (!here()) return;
      this.registry.set('duel', d);
      this.start(duelMatch(d));
    } catch (e) {
      if (here()) this._openFailed(`не открылась: ${e.message}`);
    }
  }

  /** Экран-заставка «открываю партию» — пока принимаем вызов и грузим историю. */
  _showOpening() {
    this.section = this._showOpening;
    this._clear();
    const raid = new URLSearchParams(globalThis.location?.search ?? '').has('raid') || startRaidCode();
    this._title(raid ? '👹 Пати на босса' : '⚔️ Дуэль', raid ? 'сейчас откроется бой' : 'сейчас откроется дуэль');
    this.items.push(this.add.text(this.W / 2, this.H / 2, 'открываю…', font(this.fz(this.fs(20)), 800, UI.textDim)).setOrigin(0.5));
  }

  /** Партию открыть не вышло: с заставки — на главный, с подсказкой. */
  _openFailed(text) {
    if (this.section === this._showOpening) this.showRoot();
    this._duelNote(text, 5000);
  }

  /** Открыли игру по ссылке на дуэль: принять и сразу в неё. */
  async joinDuelByCode(code) {
    const here = this._staying();
    this._duelNote('принимаю дуэль…');
    this._askDuelWrite();
    const ok = await this._whenLoggedIn();
    if (!here()) return;
    if (!ok) { this._openFailed('дуэли — после входа через Telegram'); return; }
    try {
      const d = await joinDuel(code);
      // Вызов принят, но игрок уже на другом экране: дуэль ждёт в списке
      if (!here()) { this.duelsAt = 0; return; }
      // Свою же карточку открыл — ходить не тебе: первым пойдёт принявший
      if (d.invite) {
        this.showDuels();
        this._duelNote('Это твой вызов · первым ходит тот, кто примет', 5000);
        return;
      }
      this.openDuel(d.id);
    } catch (e) {
      if (here()) this._openFailed(e.message);
    }
  }
}
