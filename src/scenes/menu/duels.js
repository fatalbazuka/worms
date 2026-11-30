/**
 * Дуэли по переписке («шахматные»): список «Мои дуэли», вызов соперника по
 * силе, друга или карточкой в любой чат, сдача, открытие партии (из
 * списка, по кнопке бота ?duel=ID, по коду приглашения startapp) и значок
 * «твой ход» для главного экрана.
 *
 * Экспорт: DuelsPart — методы для MenuScene.prototype (через src/core/mixin.js).
 * Зовут: карточка «Дуэль» и плашка «Твой ход» на главном, топ друзей
 * и знакомых, «Путь новичка», глубокие ссылки в MenuScene.create, ?rival=,
 * возврат из боя (returnTo duels), тесты (showDuels, challengeFriend,
 * duelNoteText, buttonHandlers['duel-turn'], section === showDuels).
 *
 * Подводные камни:
 *   - Сводка дуэлей (duelsTurn, duelsLive — только 'active', duelsNext,
 *     duelsKey) живёт на экземпляре сцены всю сессию; первый ответ после
 *     запуска всегда «изменилась» и перерисовывает главный.
 *   - duelsFrom: 'tab' — снизу вкладки (открыто с главного), иначе
 *     «назад» на главный. Без входа список пуст, но кнопки новой дуэли
 *     есть: без входа они зовут друга ссылкой в игру (_inviteFriend).
 *   - Ход, не дошедший до сервера, досылается (flushPendingTurns) перед
 *     каждым запросом списка и перед открытием дуэли.
 */
import { UI, font } from '../../ui/theme.js';
import { markInvited } from '../../platform/path.js';
import { copyText } from '../../net/transport.js';
import { loggedIn, onAccountChange, trackStep, fetchDuels, fetchDuel, createDuel, joinDuel, resignDuel } from '../../net/server.js';
import { duelMatch, flushPendingTurns } from '../../net/duel.js';
import { shareChessInvite } from '../../net/invite.js';
import { haptic, inTelegram, refLink, shareLink } from '../../platform/telegram.js';
import { leftText, ellipsize } from './format.js';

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
    if (link && !shareLink(link, 'Залетай в бой на башне! По этой ссылке нам обоим дадут коробку со скином 🎁')) copyText(link);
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
    this._duelNote('подбираю соперника по силе…');
    try {
      const d = await createDuel({ random: true });
      trackStep('invite');
      haptic('win');
      this.openDuel(d.id);
    } catch (e) {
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
    this._duelNote(friend ? `вызываю: ${friend.name}…` : 'готовлю вызов…');
    try {
      const d = await createDuel(friend ? { opponent: friend.id, theyFirst: true } : { link: true, theyFirst: true });
      trackStep('invite');
      if (friend && d.existing) {
        this.showDuels();
        this._duelNote(`С ${friend.name} дуэль уже идёт — она в списке`, 5000);
        return;
      }
      if (friend) {
        haptic('win');
        this.showDuels();
        this._duelNote(`Вызов ушёл: ${friend.name} ходит первым · бот напишет, когда твой ход`, 6000);
        return;
      }
      const shared = await shareChessInvite(d.code);
      this.showDuels();
      this._duelNote(shared ? 'Вызов отправлен · ждать не надо: бот напишет, когда твой ход' : 'ссылка на вызов скопирована', 6000);
    } catch (e) {
      this._duelNote(e.message);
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
    flushPendingTurns().then(() => fetchDuels()).then((r) => {
      if (!r || !this._noteDuels(r)) return;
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
    this._title('Дуэли', 'по очереди · на ход сутки');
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
    const still = () => this.section === this.showDuels;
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
   * Список дуэлей строками: соперник, чей ход и сколько осталось, «Ходить»
   * / «Ждём» / «Итог» и «сдаться» (двумя нажатиями). Ниже — новая дуэль,
   * пока их меньше max.
   */
  _renderDuels({ items, max }, listTop = 150) {
    const W = this.W, cx = W / 2;
    const add = (o) => { this.items.push(o); return o; };
    const tall = this.portrait;
    const rowH = tall ? 132 : 96;
    const lw = Math.min(W - 48, 980);
    const lx0 = cx - lw / 2, lx1 = cx + lw / 2;
    const live = items.filter((d) => d.status === 'open' || d.status === 'active');
    if (!items.length && loggedIn()) {
      add(this.add.text(cx, listTop + 10, ['Дуэлей пока нет.', 'Позови друга или найди соперника по силе'],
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
      this._fit(add(this.add.text(nx, y + h / 2 - 2, d.opponent ? ellipsize(d.opponent.name, tall ? 13 : 20) : 'по ссылке',
        font(this.fz(this.fs(15)), 800, UI.text)).setOrigin(0, 1)), room);
      let line, color = UI.textDim;
      if (d.invite) line = 'вызов отправлен';
      else if (d.status === 'open' && !d.myTurn) line = 'ждём, кто примет ссылку';
      else if (d.myTurn) { line = `твой ход ${d.turn} · осталось ${leftText(d.deadline)}`; color = '#8ef0a0'; }
      else if (d.status === 'active') line = `ход соперника · у него ${leftText(d.deadline)}`;
      else if (d.status === 'cancelled') line = 'отменена';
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
      const by = tall && going ? y + h / 2 - 26 : y + h / 2;
      const tap = d.invite
        ? () => shareChessInvite(d.code).then((ok) => { if (!ok) this._duelNote('ссылка на вызов скопирована'); })
        : () => this.openDuel(d.id);
      this._button(`duel-open-${d.id}`, bx, by, label, '', tap,
        { w: 160, h: tall && going ? 50 : 56, titleSize: 26, variant: d.myTurn ? 'primary' : 'normal' });
      if (going) {
        // Сдаться — двумя нажатиями: первое спрашивает «точно?»
        const rx = tall ? bx : bx - 176, ry = tall ? y + h / 2 + 30 : y + h / 2;
        const key = `duel-resign-${d.id}`;
        this._button(key, rx, ry, d.opponent ? 'сдаться' : 'отменить', '', () => {
          const t = this.buttonTexts[key]?.title;
          if (this.resignAsk !== d.id) { this.resignAsk = d.id; t?.setText('точно?'); return; }
          this.resignAsk = null;
          resignDuel(d.id).then(() => this.showDuels()).catch(() => this.showDuels());
        }, { w: 160, h: tall ? 44 : 50, titleSize: 24 });
      }
    });
    // Новая дуэль — если ещё можно
    const endY = listTop + Math.max(items.length, items.length ? 0 : 1.4) * rowH + 54;
    const can = live.length < (max ?? 5);
    // Новая партия — одна главная кнопка: карточка в любой чат
    const bw = Math.min(300, (Math.min(lw, 640) - 16) / 2);
    // Сверху — соперник по силе одним тапом, под ним — с другом
    this._button('duel-random', cx, endY, 'Соперник по силе', 'на рейтинг',
      () => this.randomDuel(), { w: bw * 2 + 16, h: 84, enabled: can, variant: 'orange', titleSize: 28, icon: 'ui_ic_duel' });
    const row2 = endY + 94;
    this._button('duel-new-link', cx - bw / 2 - 8, row2, 'Позвать друга', '',
      () => this.duelChallenge(), { w: bw, h: 72, enabled: can, variant: 'blue', icon: 'ui_ic_friend' });
    this._button('duel-new-friend', cx + bw / 2 + 8, row2, 'Из друзей', '',
      () => this._openRating('friends'), { w: bw, h: 72, enabled: can, icon: 'ui_tab_rating' });
    if (!can) {
      this._fit(add(this.add.text(cx, row2 + 46, `идёт ${live.length} из ${max} — доиграй одну, чтобы начать новую`,
        font(this.fz(this.fs(12)), 700, UI.textDim)).setOrigin(0.5, 0)), W - 48);
    }
    this._scrollable(endY + 130);
  }

  /** Строка-подсказка под заголовком раздела (ошибка, «создаю…»). */
  _duelNote(text, ms = 3500) {
    this.duelNoteText?.destroy();
    this.duelNoteText = this.add.text(this.W / 2, this.topY(18), text, font(this.fz(this.fs(14)), 800, '#ffd166'))
      .setOrigin(0.5, 0).setDepth(60).setPadding(10, 4, 10, 4).setBackgroundColor('#10131a');
    this.items.push(this.duelNoteText);
    this.time.delayedCall(ms, () => this.duelNoteText?.destroy());
  }

  /** Открыть дуэль: вся история с сервера, сцена соберёт партию сама. */
  async openDuel(id) {
    this._duelNote('открываю дуэль…');
    if (!(await this._whenLoggedIn())) { this._openFailed('дуэли — после входа через Telegram'); return; }
    await flushPendingTurns();
    try {
      const d = await fetchDuel(id);
      this.registry.set('duel', d);
      this.start(duelMatch(d));
    } catch (e) {
      this._openFailed(`не открылась: ${e.message}`);
    }
  }

  /** Экран-заставка «открываю партию» — пока принимаем вызов и грузим историю. */
  _showOpening() {
    this.section = this._showOpening;
    this._clear();
    this._title('⚔️ Дуэль', 'сейчас откроется дуэль');
    this.items.push(this.add.text(this.W / 2, this.H / 2, 'открываю…', font(this.fz(this.fs(20)), 800, UI.textDim)).setOrigin(0.5));
  }

  /** Партию открыть не вышло: с заставки — на главный, с подсказкой. */
  _openFailed(text) {
    if (this.section === this._showOpening) this.showRoot();
    this._duelNote(text, 5000);
  }

  /** Открыли игру по ссылке на дуэль: принять и сразу в неё. */
  async joinDuelByCode(code) {
    this._duelNote('принимаю дуэль…');
    if (!(await this._whenLoggedIn())) { this._openFailed('дуэли — после входа через Telegram'); return; }
    try {
      const d = await joinDuel(code);
      // Свою же карточку открыл — ходить не тебе: первым пойдёт принявший
      if (d.invite) {
        this.showDuels();
        this._duelNote('Это твой вызов · первым ходит тот, кто примет', 5000);
        return;
      }
      this.openDuel(d.id);
    } catch (e) {
      this._openFailed(e.message);
    }
  }
}
