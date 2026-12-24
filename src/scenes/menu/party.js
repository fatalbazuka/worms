/**
 * «Лобби»: живой бой на 3–4 человека в комнате по коду, пустые места —
 * боты «Боец», без рейтинга. Здесь — вход в режим (showCompany: создать
 * комнату или войти по коду) и комната ожидания (showPartyRoom: код,
 * кто зашёл, «Позвать», у создателя — число мест и «Начать»). Сам бой и
 * сеть — net/party.js (PartySession), сцена боя — game/net.js _setupParty.
 *
 * Экспорт: PartyPart — методы для MenuScene.prototype (src/core/mixin.js).
 * Зовут: карточка «Лобби 3–4» на главном и «Онлайн» (кнопка «👥 Лобби
 * (3–4)») → showCompany, «по коду»
 * (askCode: код ZP… → joinParty), «Пати на босса» (menu/raid.js: createParty с
 * боссом), ссылка-приглашение startapp=party_КОД
 * или ?party=КОД (MenuScene._routeLink → joinParty), возврат из боя
 * (RETURN_TO 'party' → showPartyRoom), тесты (createParty, joinParty,
 * startParty, party, showPartyRoom).
 *
 * Подводные камни:
 *   - сессия живёт в registry 'party' и переживает уход меню в бой; уйти
 *     из комнаты («назад», «Выйти») — значит destroy (остальным bye);
 *   - бой запускает сессия, когда создатель начал (party.launch, ставит
 *     _openParty): сцена в этот миг может быть и меню, и боем (итог);
 *   - комната перерисовывается целиком на каждое изменение состава
 *     (party.onChange) — только пока открыт именно этот раздел.
 */
import { UI, font } from '../../ui/theme.js';
import { TEAM_COLORS } from '../../config.js';
import { partyOnlineMatch, raidMatch } from '../../core/match.js';
import { RAID_BOSSES, RAID_BOSS_IDS } from '../../core/raid.js';
import { isPartyRoom, randomPartyRoom } from '../../net/rooms.js';
import { makeTransport } from '../../net/connect.js';
import { PartySession, PARTY_MAX } from '../../net/party.js';
import { shareParty } from '../../net/invite.js';
import { askText } from '../../ui/Overlay.js';

export class PartyPart {
  /** Текущая сессия «Лобби» или null. */
  get party() {
    const p = this.registry.get('party');
    return p && !p.dead ? p : null;
  }

  /**
   * Вход в режим: создать свою комнату или войти по коду друга. Отсюда же
   * — в уже открытую комнату (если из неё не выходили).
   */
  showCompany() {
    if (this.party) { this.showPartyRoom(); return; }
    this.section = this.showCompany;
    this._clear();
    this._title('👥 Лобби', 'бой на 3–4 · каждый со своего телефона');
    const cx = this.W / 2;
    const w = Math.min(this.W - 64, 560);
    this._button('party-create', cx, 236, 'Создать комнату', 'получишь код для друзей',
      () => this.createParty(), { w, h: 104, variant: 'primary', titleSize: 32, hintSize: 26 });
    this._button('party-join', cx, 362, 'Войти по коду', 'код — у того, кто создал',
      () => this.askPartyCode(), { w, h: 104, titleSize: 32, hintSize: 26 });
    this._button('party-raid', cx, 488, '👹 Пати на босса', 'вместе против босса · 2–4 игрока',
      () => this.showRaid(), { w, h: 104, titleSize: 32, hintSize: 26, variant: 'red' });
    this.items.push(this.add.text(cx, 566,
      ['Пустые места займут боты.', 'Вылетел — доиграет бот.'],
      font(this.fz(this.fs(13)), 700, UI.textDim)).setOrigin(0.5, 0).setAlign('center').setLineSpacing(6));
    // С главного (карточка «Лобби») — внизу вкладки, возврат — «Играть»
    this._tabs('battle');
  }

  /** Окно с кодом «Лобби». */
  askPartyCode() {
    askText({
      title: 'Войти в лобби', label: 'Код комнаты', placeholder: 'например, ZPK7QX2',
      maxLength: 10, upper: true, okText: 'Войти',
      validate: (v) => (isPartyRoom(v) ? null : 'код лобби — ZP и ещё пять знаков'),
    }).then((code) => { if (code) this.joinParty(code); });
  }

  /** Своя комната: случайный код, я — создатель. raid — сразу «Пати на босса» (id или 'random'). */
  async createParty(raid = null) {
    const party = await this._openParty(randomPartyRoom(), true);
    if (party && raid) { party.setRaid(raid); party.setSeats(2); }
    return party;
  }

  /** Войти в чужую комнату по коду (вручную или по ссылке). */
  joinParty(code) {
    return this._openParty(String(code).toUpperCase(), false);
  }

  /** Создатель жмёт «Начать». @returns {boolean} */
  startParty() {
    return this.party?.startGame() ?? false;
  }

  /**
   * Поднять сессию комнаты (или взять уже открытую) и показать комнату.
   * Другая комната открыта — из неё уходим.
   */
  async _openParty(room, host) {
    let party = this.party;
    if (party && party.room !== room) { party.destroy(); party = null; this.registry.set('party', null); }
    if (!party) {
      this.partyNote = 'подключаемся…';
      this.partyPending = room;
      this.showPartyRoom();
      let transport;
      try {
        transport = await makeTransport();
      } catch (e) {
        console.warn('[лобби 3–4] сеть недоступна', e);
        this.partyNote = 'сеть недоступна — попробуй ещё раз';
        if (this.section === this.showPartyRoom) this.showPartyRoom();
        return null;
      }
      party = new PartySession(transport, room, { host });
      party.launch = this._partyLauncher();
      this.registry.set('party', party);
      try {
        await party.start();
      } catch (e) {
        console.warn('[лобби 3–4] не подключились', e);
        party.destroy();
        this.registry.set('party', null);
        this.partyNote = 'сеть недоступна — попробуй ещё раз';
        if (this.section === this.showPartyRoom) this.showPartyRoom();
        return null;
      }
      this.partyNote = '';
      this.partyPending = null;
    }
    party.onChange = () => { if (this.section === this.showPartyRoom) this.showPartyRoom(); };
    if (this.scene.isActive()) this.showPartyRoom();
    return party;
  }

  /**
   * Запуск боя по описанию партии из сессии. Живёт дольше меню (зовётся и
   * с экрана итога), поэтому ходит через Phaser.Game, а не через эту сцену.
   */
  _partyLauncher() {
    const game = this.game;
    return () => {
      const party = game.registry.get('party');
      if (!party?.game || party.myTeam === null) return;
      game.registry.set('match', party.game.raid
        ? raidMatch({ game: party.game, room: party.room, myTeam: party.myTeam })
        : partyOnlineMatch(party.game, party.room, party.myTeam));
      game.registry.set('seed', party.game.seed);
      game.registry.set('forceBiome', null);
      party.sceneReady = false;
      const sm = game.scene;
      if (sm.isActive('Game')) sm.getScene('Game').scene.restart();
      else if (sm.isActive('Menu')) sm.getScene('Menu').scene.start('Game');
      else sm.start('Game');
    };
  }

  /** Уйти из комнаты: остальным — bye, назад к «Лобби». */
  _leaveParty() {
    this.party?.destroy();
    this.registry.set('party', null);
    this.partyPending = null;
    this.showCompany();
  }

  /** Комната ожидания: код, «Позвать», места, у создателя — число мест и «Начать». */
  showPartyRoom() {
    const party = this.party;
    if (!party && !this.partyPending) { this.showCompany(); return; }
    this.section = this.showPartyRoom;
    this._clear();
    const room = party?.room ?? this.partyPending;
    const host = Boolean(party?.host);
    const raid = party?.raid ?? null;
    this._title(raid ? '👹 Пати на босса' : '👥 Лобби', 'без рейтинга · пустые места — боты «Боец»');
    const cx = this.W / 2;
    const w = Math.min(this.W - 64, 560);

    this.items.push(this.add.text(cx, 146, room, font(this.fz(56), 800, UI.accent)).setOrigin(0.5, 0));
    this.items.push(this.add.text(cx, 212, 'код для друзей', font(this.fz(this.fs(12)), 700, UI.textDim)).setOrigin(0.5, 0));
    this._button('party-invite', cx, 278, 'Позвать', 'ссылка в чат — друзья зайдут прямо сюда', () => {
      shareParty(room).then((shared) => {
        if (shared || this.copiedLabel || this.section !== this.showPartyRoom) return;
        this.copiedLabel = this.add.text(cx, 312, 'ссылка скопирована', font(this.fz(this.fs(12)), 700, '#8ef0a0')).setOrigin(0.5, 0);
        this.items.push(this.copiedLabel);
      });
    }, { w, h: 64, variant: 'primary' });

    // Места: люди по порядку прихода, дальше — боты до выбранного числа
    const people = party?.people() ?? [];
    const n = Math.max(party?.n ?? 3, Math.min(PARTY_MAX, people.length));
    const top = 330, step = this.portrait ? 50 : 44;
    for (let i = 0; i < n; i++) {
      const y = top + i * step;
      const p = people[i];
      const x = cx - w / 2 + 30;
      this.items.push(this.add.circle(x, y + 16, 12, TEAM_COLORS[i]).setStrokeStyle(2, 0x0b1018));
      if (p) {
        const sheet = this._skinSheet(p.skin);
        if (this.textures.exists(sheet)) {
          this.items.push(this.add.sprite(x + 42, y + 34, sheet, 0).setOrigin(0.5, 0.92).setScale(0.4).setFlipX(true));
        }
        const tags = [p.me ? 'ты' : '', p.host ? 'создатель' : '', p.gone ? 'не в сети' : ''].filter(Boolean).join(' · ');
        this.items.push(this.add.text(x + 74, y + 4, p.name, font(this.fz(this.fs(16)), 800, p.me ? UI.accent : UI.text)).setOrigin(0, 0));
        if (tags) this.items.push(this.add.text(cx + w / 2 - 10, y + 8, tags, font(this.fz(this.fs(11)), 700, UI.textDim)).setOrigin(1, 0));
      } else {
        this.items.push(this.add.text(x + 74, y + 4, '🤖 бот «Боец»', font(this.fz(this.fs(15)), 700, UI.textDim)).setOrigin(0, 0));
      }
    }

    const yb = top + n * step + 30;
    if (!party) {
      this.items.push(this.add.text(cx, yb, this.partyNote || 'подключаемся…', font(this.fz(this.fs(14)), 800, UI.accent)).setOrigin(0.5, 0));
    } else if (host) {
      const humans = people.length;
      const counts = raid ? [2, 3, 4] : [3, 4];
      const bw = (w - 14 * (counts.length - 1)) / counts.length;
      counts.forEach((k, i) => {
        this._button(`party-n${k}`, cx - w / 2 + bw / 2 + i * (bw + 14), yb, k === 2 ? '2 места' : k === 3 ? '3 места' : '4 места', '',
          () => party.setSeats(k), { w: bw, h: 48, titleSize: 20, variant: n === k ? 'active' : 'normal', enabled: humans <= k });
      });
      this._button('party-start', cx, yb + 74, 'Начать',
        party.canStart ? `людей: ${humans} · ботов: ${n - humans}` : 'нужно хотя бы двое — позови друзей',
        () => this.startParty(), { w, h: 76, variant: 'primary', enabled: party.canStart });
      this._partyRaidPick(party, raid, yb + 146, w);
    } else {
      const text = party.full ? 'комната заполнена — мест больше нет'
        : party.game && !party.game.over && party.myTeam === null ? 'бой уже идёт — сыграешь в следующем'
          : !people.some((p) => p.me) ? 'ищем создателя комнаты…'
            : 'ждём, когда создатель начнёт…';
      this.items.push(this.add.text(cx, yb, text, font(this.fz(this.fs(15)), 800, UI.accent)).setOrigin(0.5, 0));
      if (raid) {
        const b = RAID_BOSSES[raid];
        this.items.push(this.add.text(cx, yb + 44, b ? `Босс: ${b.title} — ${b.hint}` : 'Босс: случайный',
          { ...font(this.fz(this.fs(13)), 700, UI.textDim), align: 'center', wordWrap: { width: w } }).setOrigin(0.5, 0));
      }
    }
    // Кто-то стучится со старой версией игры (net/party.js) — его не берём
    if (party?.outdated) {
      this.items.push(this.add.text(cx, yb - 30, 'у кого-то старая версия игры — пусть перезапустит её',
        font(this.fz(this.fs(14)), 700, UI.accent)).setOrigin(0.5, 1));
    }
    this._back(() => this._leaveParty());
  }

  /**
   * Создатель выбирает бой: друг с другом или на босса, и какого — стрелками.
   * В портрете — под «Начать», в ландшафте места под ним нет — справа.
   */
  _partyRaidPick(party, raid, y, w) {
    const right = this.W / 2 + w / 2 + 24;
    const bw = this.portrait ? w : Math.min(340, this.W - right - 24);
    const cx = this.portrait ? this.W / 2 : right + bw / 2;
    const y0 = this.portrait ? y : 268;
    const half = (bw - 14) / 2;
    [[false, 'Кто кого'], [true, 'На босса']].forEach(([on, title], i) => {
      this._button(`party-raid-${on ? 'on' : 'off'}`, cx + (i ? 1 : -1) * (half + 14) / 2, y0, title, '',
        () => party.setRaid(on ? raid ?? 'random' : null), { w: half, h: 50, titleSize: this.portrait ? 20 : 15, variant: Boolean(raid) === on ? 'active' : 'normal' });
    });
    if (!raid) return;
    const ids = ['random', ...RAID_BOSS_IDS];
    const turn = (d) => () => party.setRaid(ids[(ids.indexOf(raid) + d + ids.length) % ids.length]);
    const b = RAID_BOSSES[raid];
    this._button('party-raid-prev', cx - bw / 2 + 28, y0 + 66, '‹', '', turn(-1), { w: 56, h: 56, titleSize: 30 });
    this._button('party-raid-next', cx + bw / 2 - 28, y0 + 66, '›', '', turn(1), { w: 56, h: 56, titleSize: 30 });
    this.items.push(this.add.text(cx, y0 + 66, b?.title ?? 'Любой босс', font(this.fz(this.fs(this.portrait ? 17 : 12)), 800, UI.accent)).setOrigin(0.5));
    if (b) {
      this.items.push(this.add.text(cx, y0 + 102, b.hint, font(this.fz(this.fs(13)), 700, UI.textDim))
        .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(bw));
    }
  }
}
