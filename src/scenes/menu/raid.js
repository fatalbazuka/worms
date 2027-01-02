/**
 * Экран «Пати на босса»: свои бои с друзьями, выбор босса и с кем идти —
 * позвать друзей (showRaidCall: бой по переписке, server/raids.mjs), вдвоём на
 * одном телефоне или с ботами. Правила — core/raid.js, рекорды —
 * platform/raid.js, бой — scenes/game/raid.js и net/raids.js.
 *
 * Как зовут: отметил до трёх друзей (или место по ссылке), выбрал срок хода,
 * «В бой» — и сразу ходишь первым; друзьям бот присылает кнопку в этот же бой.
 *
 * Экспорт: RaidPart — методы для MenuScene.prototype (core/mixin.js).
 * Зовут: «Режимы» (menu/modes.js), «Лобби» (menu/party.js), возврат из боя
 * (returnTo 'raid'), ссылки бота ?raid=ID и ?raids=1, startapp=raid_КОД
 * (MenuScene._routeLink), карточка «Твой ход» на главном (menu/root.js).
 *
 * Сводка боёв (raidItems, raidsTurn, raidsNext) — на экземпляре сцены, как у
 * дуэлей; _noteRaids говорит, изменилась ли она, — тогда экран рисуется заново.
 */
import { UI, font } from '../../ui/theme.js';
import { raidMatch } from '../../core/match.js';
import { RAID_BOSSES, RAID_BOSS_IDS, RAID_COINS } from '../../core/raid.js';
import { raidRecord } from '../../platform/raid.js';
import { haptic, inTelegram } from '../../platform/telegram.js';
import { loggedIn, trackStep, fetchRaids, fetchRaidFriends, fetchRaid, createRaid, joinRaid, quitRaid } from '../../net/server.js';
import { flushPendingTurns } from '../../net/duel.js';
import { raidMailMatch } from '../../net/raids.js';
import { shareRaid } from '../../net/invite.js';
import { savedTurnMs } from '../../net/duelTime.js';
import { leftText, ellipsize, seenText } from './format.js';

/** Друзей в пати, кроме себя. */
const MATES = 3;
/** Где на «Кого зовём» начинается список: выше — срок хода. */
const CALL_TOP = 324;
const bossTitle = (id) => RAID_BOSSES[id]?.title ?? 'Босс';

export class RaidPart {
  showRaid() {
    this.section = this.showRaid;
    this._clear();
    this._title('👹 Пати на босса', 'упал друг — подними, поймали — вытащи');
    const cx = this.W / 2, p = this.portrait;
    const pick = this.raidPick ??= 'random';
    const rec = raidRecord();
    const start = this._raidRows(156);
    // Портрет — всё столбиком; ландшафт — босс слева, с кем идти справа
    const w = p ? Math.min(this.W - 64, 560) : Math.min(520, (this.W - 100) / 2);
    const lx = p ? cx : cx - w / 2 - 14, rx = p ? cx : cx + w / 2 + 14;
    // Плитка в два столбца, под ней — про выбранного
    const gap = 12, bw = (w - gap) / 2, h = p ? 68 : 60, top = start + 10;
    const tile = (id, title, x, y, tw) => this._button(`raid-${id}`, x, y + h / 2, title, '', () => { this.raidPick = id; this.showRaid(); },
      { w: tw, h, titleSize: 24, variant: pick === id ? 'active' : 'normal' });
    tile('random', 'Любой босс', lx, top, w);
    RAID_BOSS_IDS.forEach((id, i) => tile(id, RAID_BOSSES[id].title,
      lx + (i % 2 ? 1 : -1) * (bw + gap) / 2, top + (1 + Math.floor(i / 2)) * (h + gap), bw));
    const b = RAID_BOSSES[pick], won = rec[pick];
    const about = this.add.text(lx, top + (1 + Math.ceil(RAID_BOSS_IDS.length / 2)) * (h + gap) + 4,
      !b ? 'кто попадётся' : won.wins ? `${b.hint}\nпобед: ${won.wins} · лучший бой: ${won.best} кр.` : b.hint,
      font(this.fz(this.fs(15)), 700, UI.accent)).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(w);
    this.items.push(about);
    const end = about.y + about.height;
    let y = p ? end + 20 : top;
    this._button('raid-friends', rx, y + 48, 'Позвать друзей', 'бот пришлёт им кнопку в бой', () => this.showRaidCall(),
      { w, h: 96, titleSize: 30, hintSize: 22, variant: 'primary' });
    y += 112;
    this._button('raid-hotseat', rx, y + 38, 'Вдвоём на одном телефоне', '', () => this._raidStart(['human', 'human']),
      { w, h: 76, titleSize: 25 });
    y += 90;
    const third = (w - 28) / 3;
    ['2 бойца', '3 бойца', '4 бойца'].forEach((title, i) => {
      this._button(`raid-bots-${i + 1}`, rx - w / 2 + third / 2 + i * (third + 14), y + 38, title, i ? 'и боты' : 'и бот',
        () => this._raidStart(['human', ...new Array(i + 1).fill('bot')]), { w: third, h: 76, titleSize: 22, hintSize: 16 });
    });
    y += 92;
    const t = this.add.text(rx, y, `Первая победа дня над каждым боссом — ${RAID_COINS} монет.`, font(this.fz(this.fs(14)), 700, UI.textDim))
      .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(w);
    this.items.push(t);
    this._back(() => this.showCompany());
    this._scrollable(Math.max(y + t.height, end) + 20);
    this._loadRaids();
  }

  _raidStart(seats) { this.start(raidMatch({ boss: this.raidPick, seats })); }

  // ------------------------------------------------------------ мои бои

  /** Свежий список с сервера; изменился — экран заново. Недосланный ход — сначала он. */
  _loadRaids() {
    if (!loggedIn()) return;
    const here = this._staying();
    flushPendingTurns().then(() => fetchRaids()).then((r) => {
      if (r) this._noteRaids(r);
      if (here() && this.raidsKey !== this.raidsDrawn) this.showRaid();
    });
  }

  /** Запомнить сводку боёв с боссами. @returns {boolean} изменилась ли */
  _noteRaids(r) {
    const key = JSON.stringify(r.items.map((x) => [x.id, x.turn, x.status, x.seats.map((s) => s?.name)]));
    const changed = key !== this.raidsKey;
    this.raidsKey = key;
    this.raidItems = r.items;
    this.raidsTurn = r.myTurn;
    this.raidsNext = r.items.find((x) => x.myTurn) ?? null;
    return changed;
  }

  /** Карточка «Твой ход» на главном (menu/root.js): один бой — сразу в него, несколько — к списку. */
  _raidTurnCard(x, y, w, h) {
    const one = this.raidsTurn === 1 && this.raidsNext;
    this._card('raid-turn', x, y, w, h, {
      variant: 'red', icon: 'ui_ic_friend', titleSize: 34, hintSize: 24, iconSize: 72, chevron: true, pulse: true,
      title: one ? `Твой ход: ${bossTitle(this.raidsNext.boss)}` : `Твой ход у боссов: ${this.raidsTurn}`,
      hint: 'друзья ждут',
      onTap: () => (one ? this.openRaid(this.raidsNext.id) : this.showRaid()),
    });
  }

  /** Бои строками от y: босс, с кем, чей ход и сколько осталось. @returns {number} низ последней */
  _raidRows(y) {
    const items = this.raidItems ?? [];
    this.raidsDrawn = this.raidsKey;
    if (!items.length) return y;
    const add = (o) => { this.items.push(o); return o; };
    const tall = this.portrait;
    const lw = Math.min(this.W - 48, 980), x0 = this.W / 2 - lw / 2, x1 = x0 + lw;
    const h = tall ? 146 : 92;
    const g = add(this.add.graphics());
    for (const r of items) {
      const live = r.status === 'active';
      this._rowCard(add, g, x0, y, lw, h, r.myTurn ? 'green' : 'wood',
        r.myTurn ? 0x1f2a1a : 0x161d2e, r.myTurn ? [3, 0x8ef0a0, 0.9] : [2, 0xffffff, 0.08]);
      const mates = r.seats.filter((s, i) => i !== r.me);
      const nx = x0 + 26, room = (tall ? x1 - 200 : x1 - (live ? 380 : 200)) - nx;
      const names = mates.map((s) => (s ? ellipsize(s.name, 12) : 'место по ссылке')).join(', ');
      this._fit(add(this.add.text(nx, y + h / 2 - 2, `👹 ${bossTitle(r.boss)} · ${names}`,
        font(this.fz(this.fs(15)), 800, UI.text)).setOrigin(0, 1)), room);
      const [line, color] = this._raidLine(r);
      this._fit(add(this.add.text(nx, y + h / 2 + 4, line, font(this.fz(this.fs(12)), 700, color)).setOrigin(0, 0)), room);
      const bx = x1 - 96, by = tall && live ? y + 44 : y + h / 2;
      const open = () => this.openRaid(r.id);
      this._button(`raid-open-${r.id}`, bx, by, r.myTurn ? 'Ходить' : live ? 'Ждём' : 'Итог', '', open,
        { w: 164, h: tall && live ? 70 : 60, titleSize: 28, variant: r.myTurn ? 'primary' : 'normal' });
      const zone = add(this.add.zone(x0, y, room + 26, h).setOrigin(0, 0).setInteractive({ useHandCursor: true }));
      zone.on('pointerup', () => { if (!this._dragging) { haptic('tap'); open(); } });
      if (live) this._raidSideButton(r, tall ? bx : bx - 176, tall ? y + h - 32 : y + h / 2, tall ? 48 : 60);
      y += h + 10;
    }
    return y + 6;
  }

  /** Вторая кнопка строки: есть место по ссылке — позвать на него, иначе выйти (двумя нажатиями). */
  _raidSideButton(r, x, y, h) {
    if (r.code) {
      this._button(`raid-link-${r.id}`, x, y, '🔗 Ссылка', '', () => {
        if (!shareRaid(r.code, bossTitle(r.boss))) this._duelNote('ссылка скопирована');
      }, { w: 164, h, titleSize: 22 });
      return;
    }
    const key = `raid-quit-${r.id}`;
    this._button(key, x, y, 'выйти', '', () => {
      if (this.quitAsk !== r.id) {
        this.quitAsk = r.id;
        this.buttonTexts[key]?.title.setText('точно?');
        this._duelNote('Выйдешь — бой не засчитается никому');
        return;
      }
      this.quitAsk = null;
      quitRaid(r.id).catch(() => {}).then(() => { if (this.section === this.showRaid) this._loadRaids(); });
    }, { w: 164, h, titleSize: 22 });
  }

  _raidLine(r) {
    if (r.status === 'won') return ['босс повержен', '#ffd166'];
    if (r.status === 'lost') return ['босс победил', UI.textDim];
    if (r.status === 'void') {
      const who = r.seats[r.fault]?.name;
      return [r.reason === 'quit' ? 'не засчитан · кто-то вышел' : who ? `не засчитан · не успел: ${ellipsize(who, 14)}` : 'не засчитан · место по ссылке пустовало', UI.textDim];
    }
    const left = leftText(r.deadline);
    if (r.myTurn) return [`твой ход · осталось ${left}`, '#8ef0a0'];
    const who = r.seats[r.seat]?.name;
    return [who ? `ход: ${ellipsize(who, 14)} · осталось ${left}` : `ждём друга по ссылке · осталось ${left}`, UI.textDim];
  }

  // ------------------------------------------------------------ собрать пати

  /**
   * «Кого зовём»: срок хода, место по ссылке и друзья отметками, снизу «В бой».
   * В списке — те, кому бот может написать (server/friends.mjs callable).
   */
  showRaidCall() {
    // Перерисовка (поворот, доехали скины) отметок не снимает; зашёл заново — с чистого листа
    const keep = this.section === this.showRaidCall ? this.raidCall : null;
    this.section = this.showRaidCall;
    this._clear();
    this._title('👹 Кого зовём?', `${RAID_BOSSES[this.raidPick]?.title ?? 'Любой босс'} · до троих друзей`);
    const cx = this.W / 2;
    this.raidCall = keep ?? { picked: new Set(), link: false };
    if (!loggedIn()) {
      this._back(() => this.showRaid());
      const note = this.add.text(cx, 214, 'Бой с друзьями — после входа через Telegram', font(this.fz(this.fs(14)), 700, UI.textDim)).setOrigin(0.5, 0);
      this.items.push(this._fit(note, this.W - 48));
      if (!inTelegram()) this._button('raid-login', cx, 310, 'Войти', '', () => this.openAccount(), { w: Math.min(this.W - 64, 420), h: 84, variant: 'primary' });
      return;
    }
    this._turnTimeRow(212);
    const note = this.add.text(cx, CALL_TOP, 'загружаю…', font(this.fz(this.fs(14)), 700, UI.textDim)).setOrigin(0.5, 0);
    this.items.push(note);
    const still = this._still();
    fetchRaidFriends().then((rows) => {
      if (!still()) return;
      note.destroy();
      this._renderRaidCall(rows);
    }).catch((e) => { if (still()) note.setText(e.message || 'сервер недоступен — попробуй позже'); });
    this._back(() => this.showRaid());
  }

  _renderRaidCall(rows) {
    const { picked } = this.raidCall;
    const add = (o) => { this.items.push(o); return o; };
    const cx = this.W / 2, tall = this.portrait;
    const lw = Math.min(this.W - 48, 760), x0 = cx - lw / 2, x1 = x0 + lw;
    const rowH = tall ? 100 : 78, h = rowH - 10;
    const g = add(this.add.graphics());
    const marks = [];
    // Отметка меняет только кнопки: список не прыгает и заново не грузится
    const redraw = () => {
      for (const o of marks) o.destroy();
      this.items = this.items.filter((o) => !marks.includes(o));
      marks.length = 0;
      const full = picked.size + (this.raidCall.link ? 1 : 0) >= MATES;
      const mark = (key, y, on, toggle) => this._button(key, x1 - 92, y, on ? '✓ Идёт' : 'Позвать', '',
        () => { toggle(); redraw(); }, { w: 160, h: Math.min(58, h - 16), titleSize: 22, variant: on ? 'green' : 'primary', enabled: on || !full, into: marks });
      mark('raid-call-link', CALL_TOP + h / 2, this.raidCall.link, () => { this.raidCall.link = !this.raidCall.link; });
      rows.forEach((r, i) => mark(`raid-call-${r.id}`, CALL_TOP + (i + 1) * rowH + h / 2, picked.has(r.id),
        () => { if (!picked.delete(r.id)) picked.add(r.id); }));
      const n = picked.size + (this.raidCall.link ? 1 : 0);
      const from = this.items.length;
      const left = 244, w = Math.min(this.W - left - 16, 560);
      this._button('raid-go', left + w / 2, this.bottomY(54), n ? 'В бой' : 'Отметь друзей', n ? 'ты ходишь первым' : '',
        () => this.callRaid(), { w, h: 78, titleSize: 28, hintSize: 18, variant: 'primary', enabled: n > 0, into: marks });
      this._pinToScreen(from);
    };
    const row = (i, name, sub, skin) => {
      const y = CALL_TOP + i * rowH, nx = x0 + (skin === undefined ? 26 : 100), room = x1 - 184 - nx;
      this._rowCard(add, g, x0, y, lw, h, 'wood', 0x161d2e, [2, 0xffffff, 0.08]);
      if (skin !== undefined) this._rowHero(add, x0 + 50, y + h - 2, h, skin, 0.95);
      this._fit(add(this.add.text(nx, y + h / 2 - 2, name, font(this.fz(this.fs(15)), 800, UI.text)).setOrigin(0, 1)), room);
      this._fit(add(this.add.text(nx, y + h / 2 + 4, sub, font(this.fz(this.fs(11)), 700, UI.textDim)).setOrigin(0, 0)), room);
    };
    row(0, '🔗 Друг по ссылке', 'кого нет в списке');
    rows.forEach((r, i) => row(i + 1, ellipsize(r.name, tall ? 14 : 20), seenText(r.seenAt), r.skin));
    let bottom = CALL_TOP + (rows.length + 1) * rowH;
    if (!rows.length) {
      const t = add(this.add.text(cx, bottom + 8, 'Здесь появятся друзья: кого ты позвал в игру и с кем сыграл дуэль. Пока зови по ссылке.',
        font(this.fz(this.fs(14)), 700, UI.text)).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(Math.min(this.W - 60, 640)));
      bottom = t.y + t.height;
    }
    redraw();
    this._scrollable(bottom + 20);
  }

  /** «В бой»: собрать пати и сразу ходить — друзей зовёт бот. */
  async callRaid() {
    if (this.raidBusy) return;
    this.raidBusy = true;
    const here = this._staying();
    const boss = RAID_BOSSES[this.raidPick] ? this.raidPick : RAID_BOSS_IDS[Math.floor(Math.random() * RAID_BOSS_IDS.length)];
    this._duelNote('зову друзей…');
    try {
      const raid = await createRaid({ boss, friends: [...this.raidCall.picked], link: this.raidCall.link ? 1 : 0, turnMs: savedTurnMs() });
      trackStep('invite');
      this.raidsKey = null;
      this.duelsAt = 0;
      if (here()) { haptic('win'); this._enterRaid(raid); }
    } catch (e) {
      if (here()) this._duelNote(e.message || 'не вышло — попробуй ещё раз', 5000);
    } finally { this.raidBusy = false; }
  }

  _enterRaid(raid) {
    this.registry.set('duel', raid);
    this.start(raidMailMatch(raid));
  }

  /** Открыть бой: вся история с сервера, сцена соберёт его сама. */
  async openRaid(id) {
    await this._raidEnter('открываю бой…', async () => { await flushPendingTurns(); return fetchRaid(id); });
  }

  /** Открыли игру по ссылке друга: занять место и сразу в бой. */
  async joinRaidByCode(code) {
    this._askDuelWrite();
    await this._raidEnter('занимаю место…', async () => fetchRaid((await joinRaid(code)).id));
  }

  async _raidEnter(text, load) {
    const here = this._staying();
    this._duelNote(text);
    const ok = await this._whenLoggedIn();
    if (!here()) return;
    if (!ok) { this._openFailed('бой с друзьями — после входа через Telegram'); return; }
    try {
      const raid = await load();
      if (here()) this._enterRaid(raid);
    } catch (e) {
      if (here()) this._openFailed(e.message || 'не открылся — попробуй ещё раз');
    }
  }
}
