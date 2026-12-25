/**
 * Вкладка «Рейтинг»: топ-10 (по рейтингу или по турнирам) пьедесталом и
 * лестницей, топ друзей и «знакомые» (друзья друзей), вызов игрока на
 * дуэль тапом по строке.
 *
 * Экспорт: RatingPart — методы для MenuScene.prototype (через src/core/mixin.js).
 * Зовут: вкладка «Рейтинг», щит лиги и плашка сезона на главном, лента
 * событий, «Из друзей» в дуэлях, ссылки ?top=1 и ?top=friends, профиль,
 * «🏆 Топ» в лобби, тесты (showTop('rating', 'friends'), topRows, known-<id>,
 * duel-<id>, _askChallenge).
 *
 * Подводные камни:
 *   - topFrom решает низ экрана: 'tab' — вкладки, 'online' — «назад» в
 *     лобби. Его ставят те, кто открывает топ (_openRating ставит 'tab').
 *   - Ответ сервера рисуется, только если экран тот же (still: раздел,
 *     вид и охват), иначе он лёг бы поверх другого раздела.
 *   - Прошлые ответы лежат в localStorage (CACHE_KEY): таблица видна сразу,
 *     а свежая сменяет её, только если отличается (_topData). Изменил форму
 *     ответа — смени номер в ключе, иначе старая копия уронит отрисовку.
 */
import { UI, font } from '../../ui/theme.js';
import { fetchTop, myRank, loggedIn, fetchFriends } from '../../net/server.js';
import { closeOverlay, openOverlay, closeButton, el } from '../../ui/Overlay.js';
import { player } from '../../platform/player.js';
import { leagueOf, leagueLabel } from '../../platform/league.js';
import { fitScale } from '../../core/assets.js';
import { seenText, ellipsize, TOP_FRESH } from './format.js';

const CACHE_KEY = 'worms.topcache.v1';

export class RatingPart {
  /** Открыть рейтинг как вкладку (снизу вкладки, а не «назад»): scope — all | friends. */
  _openRating(scope = 'all') {
    this.topFrom = 'tab';
    this.showTop('rating', scope);
  }

  /**
   * Таблица лидеров с сервера. Видна всем, попасть в неё — сыграть бой по
   * сети с аккаунтом против соперника с аккаунтом.
   *
   * Сверху два переключателя в один ряд: «Все / Друзья» и, для всех,
   * «Рейтинг / Турниры». Друзья — свой список с местом и «Вызвать».
   */
  showTop(kind = this.topKind ?? 'rating', scope = this.topScope ?? 'all') {
    this.section = this.showTop;
    this.topKind = kind;
    this.topScope = scope;
    this._clear();
    const friends = scope === 'friends';
    this._title(friends ? 'Друзья' : 'Топ игроков', friends ? 'позванные и соперники'
      : kind === 'tourney' ? 'по победам в турнирах' : 'бои по сети и дуэли');
    const cx = this.W / 2;
    // Ряд: [Все][Друзья]  [Рейтинг][Турниры] — 652 в ширину, влезает и в портрет 720
    const bw = 150, x0 = cx - 326;
    const seg = (key, label, x, on, onTap) => this._button(key, x, 172, label, '', onTap,
      { w: bw, h: 64, variant: on ? 'active' : 'normal' });
    seg('top-all', 'Все', x0 + 75, !friends, () => this.showTop(kind, 'all'));
    seg('top-friends', 'Друзья', x0 + 233, friends, () => this.showTop(kind, 'friends'));
    if (!friends) {
      seg('top-rating', 'Рейтинг', x0 + 419, kind === 'rating', () => this.showTop('rating', 'all'));
      seg('top-tourney', 'Турниры', x0 + 577, kind === 'tourney', () => this.showTop('tourney', 'all'));
    }
    const note = this.add.text(cx, 212, 'загружаю…', font(this.fz(this.fs(14)), 700, UI.textDim)).setOrigin(0.5, 0);
    this.items.push(note);
    // Пришли со вкладки — внизу вкладки; из лобби — кнопка «назад» в лобби
    if (this.topFrom === 'tab') this._tabs('top');
    else this._back(() => this.showOnline());
    const still = this._still();

    if (friends) {
      // Сводка — на месте второго переключателя
      this.friendsHead = this.add.text(x0 + 498, 172, '', font(this.fz(this.fs(13)), 800, UI.accent)).setOrigin(0.5);
      this.items.push(this.friendsHead);
      if (!loggedIn()) {
        note.destroy();
        this._renderFriends(null);
        return;
      }
      this._topData('friends', fetchFriends, (data) => this._renderFriends(data), note, still);
      return;
    }

    if (kind === 'rating') this._seasonLine(still);
    // Сами турниры (запись, сетка, матч) — окном отсюда; лестницу _renderTop
    // кончает выше кнопки
    else this._button('tourneys', cx, this._topBottom() - 34, '🏆 Открыть турниры', '', () => this.openTournaments(),
      { w: Math.min(this.W - 48, 460), h: 68, titleSize: 26, variant: 'primary' });
    this._topData(kind, () => fetchTop(10, kind).then((rows) => ({ rows: [...rows], me: rows.me })), ({ rows, me }) => {
      this.topRows = Object.assign([...rows], { me });   // как отдаёт fetchTop
      this._renderTop(this.topRows, kind);
    }, note, still);
  }

  /**
   * Прошлый ответ — на экран сразу, без «загружаю…»; свежий — следом, и
   * экран меняется, только если в нём что-то другое. Прошлого нет — ждём
   * сервер, как раньше; нет связи — остаётся прошлый.
   */
  _topData(key, load, draw, note, still) {
    const old = this._topCache()[key];
    const age = old ? Date.now() - old.at : Infinity;
    if (old) { note.destroy(); draw(old.data); }
    if (age >= 0 && age < TOP_FRESH) return;
    load().then((data) => {
      const same = old && JSON.stringify(old.data) === JSON.stringify(data);
      const all = this._topCache();
      all[key] = { at: Date.now(), data };
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ id: this.topCacheId, all })); } catch { /* инкогнито или нет места */ }
      if (same || !still()) return;
      if (!old) { note.destroy(); draw(data); return; }
      const y = this.scrollY;
      this.showTop(this.topKind, this.topScope);   // копия уже свежая — рисуется из неё
      if (this.scrollMax > 0) this._setScroll(y);
    }).catch((e) => {
      if (!old && still()) note.setText(e.status ? `сервер недоступен: ${e.message}` : 'сервер недоступен');
    });
  }

  /** Прошлые ответы этого игрока: {rating, tourney, friends}; вошёл другой — пусто. */
  _topCache() {
    const id = player().id ?? null;
    if (this.topCache && this.topCacheId === id) return this.topCache;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null'); } catch { saved = null; }
    this.topCacheId = id;
    this.topCache = saved?.id === id && saved.all ? saved.all : {};
    return this.topCache;
  }

  /** Аккаунт или рейтинг сменился: прошлые ответы показать можно, но спросить заново. */
  _topExpire() {
    for (const c of Object.values(this._topCache())) c.at = 0;
  }

  /**
   * Топ друзей списком: место, моделька в надетом скине, ник, лига, когда
   * был в игре, рейтинг и «Вызвать». Ты — в списке со своим местом и
   * подсвечен. Длинный список крутится пальцем, вкладки стоят на месте.
   * Друзей нет (или нет входа) — пара строк о том, кто здесь появится, и
   * «Позвать друга».
   */
  _renderFriends(data) {
    const W = this.W, cx = W / 2;
    const add = (o) => { this.items.push(o); return o; };
    const rows = data?.friends ?? [];
    const others = rows.filter((r) => !r.me);
    const listTop = 212;

    if (!others.length) {
      this.friendsHead?.setText('');
      const lines = data
        ? ['Здесь пока только ты.',
          'Позови друга по своей ссылке — он появится здесь, а вам обоим дадут по коробке со скином. Сыграет первый бой — ещё по скину.',
          'Сюда же попадает каждый, с кем ты сыграл дуэль или бой по сети на рейтинг.']
        : ['Друзья видны в Telegram.', 'Открой игру в Telegram — и здесь появятся те, кого ты позвал и с кем сыграл.'];
      // В ландшафте по высоте тесно: плотнее строки и кнопки
      const p = this.portrait;
      const t = add(this.add.text(cx, listTop + (p ? 40 : 14), lines, font(this.fz(this.fs(15)), 700, UI.text))
        .setOrigin(0.5, 0).setAlign('center').setLineSpacing(p ? 10 : 3).setWordWrapWidth(Math.min(W - 80, 640)));
      const y = t.y + t.height + (p ? 70 : 52);
      const w = Math.min(W - 64, 460);
      this._inviteButton(cx, y, w, p ? 90 : 80);
      const end = this._renderKnown(data?.known, y + (p ? 100 : 86));
      this._scrollable(Math.max(y + 140, end + 30));
      return;
    }

    this.friendsHead?.setText(data.place ? `ты ${data.place}-й из ${data.total}` : `друзей: ${others.length}`);
    const tall = this.portrait;
    const rowH = tall ? 100 : 76;
    const lw = Math.min(W - 48, 980);
    const lx0 = cx - lw / 2, lx1 = cx + lw / 2;
    const g = add(this.add.graphics());
    rows.forEach((r, i) => {
      const y = listTop + i * rowH;
      const h = rowH - 10;
      const mine = Boolean(r.me);
      this._rowCard(add, g, lx0, y, lw, h, mine ? 'orange' : 'wood',
        mine ? 0x2a2a1a : 0x161d2e, mine ? [3, 0xffd166, 1] : [2, 0xffffff, 0.08]);
      const placeColor = r.place <= 3 ? ['#ffc93c', '#c9d4e6', '#d98c4a'][r.place - 1] : UI.textDim;
      add(this.add.text(lx0 + 34, y + h / 2, `${r.place}`, font(this.fz(this.fs(16)), 800, placeColor)).setOrigin(0.5));
      this._rowHero(add, lx0 + 92, y + h - 2, h, r.skin, 0.95);
      const nx = lx0 + 140;
      add(this.add.text(nx, y + h / 2 - 2, ellipsize(r.name, tall ? 14 : 20), font(this.fz(this.fs(15)), 800, mine ? UI.accent : UI.text))
        .setOrigin(0, 1));
      const sub = [leagueOf(r.rating).name, `побед ${r.wins}`, mine ? '' : seenText(r.seenAt)].filter(Boolean).join(' · ');
      add(this.add.text(nx, y + h / 2 + 4, sub, font(this.fz(this.fs(11)), 700, leagueOf(r.rating).text)).setOrigin(0, 0));
      const bx = lx1 - 86;
      add(this.add.text(bx - 92, y + h / 2, `${r.rating}`, font(this.fz(this.fs(16)), 800, UI.text)).setOrigin(1, 0.5));
      if (mine) {
        add(this.add.text(bx, y + h / 2, 'это ты', font(this.fz(this.fs(13)), 800, UI.accent)).setOrigin(0.5));
      } else {
        // Одна кнопка: позвать на шахматную партию (он ходит первым)
        this._button(`duel-${r.id}`, bx, y + h / 2, '⚔️ Позвать', '', () => this.challengeFriend(r),
          { w: 148, h: Math.min(56, h - 18), titleSize: 19, variant: 'primary' });
      }
    });
    // Под списком — позвать ещё кого-нибудь
    const endY = listTop + rows.length * rowH + 56;
    this._inviteButton(cx, endY, Math.min(lw, 460), 84);
    const knownEnd = this._renderKnown(data.known, endY + 70);
    // Низ раздела — над вкладками или «назад» (_scrollable знает footH),
    // чтобы последняя строка не пряталась
    this._scrollable(Math.max(endY + 42, knownEnd + 20));
  }

  /**
   * «Знакомые» под друзьями: друзья твоих друзей (пришли по той же ссылке,
   * сыграли с твоим другом). Вызвать их можно сразу — бот напишет сам, общий
   * чат не нужен. @returns {number} низ блока
   */
  _renderKnown(known, y0) {
    if (!known?.length) return y0;
    const W = this.W, cx = W / 2;
    const add = (o) => { this.items.push(o); return o; };
    const tall = this.portrait;
    const lw = Math.min(W - 48, 980);
    const lx0 = cx - lw / 2, lx1 = cx + lw / 2;
    add(this.add.text(cx, y0, 'Знакомые — друзья твоих друзей', font(this.fz(this.fs(16)), 800, UI.accent)).setOrigin(0.5, 0));
    add(this.add.text(cx, y0 + 26, 'вызови · бот напишет ему сам, общий чат не нужен', font(this.fz(this.fs(12)), 700, UI.textDim)).setOrigin(0.5, 0));
    const top = y0 + 58;
    const rowH = tall ? 86 : 70;
    const g = add(this.add.graphics());
    known.forEach((r, i) => {
      const y = top + i * rowH;
      const h = rowH - 10;
      this._rowCard(add, g, lx0, y, lw, h, 'wood', 0x141a29, [2, 0xffffff, 0.06]);
      this._rowHero(add, lx0 + 46, y + h - 2, h, r.skin, 0.9);
      const nx = lx0 + 92;
      add(this.add.text(nx, y + h / 2 - 2, ellipsize(r.name, tall ? 14 : 22), font(this.fz(this.fs(15)), 800, UI.text)).setOrigin(0, 1));
      const sub = [r.via ? `через ${ellipsize(r.via, 12)}` : '', `${r.rating}`, seenText(r.seenAt)].filter(Boolean).join(' · ');
      add(this.add.text(nx, y + h / 2 + 4, sub, font(this.fz(this.fs(11)), 700, UI.textDim)).setOrigin(0, 0));
      this._button(`known-${r.id}`, lx1 - 86, y + h / 2, '⚔️ Позвать', '', () => this.duelChallenge(r),
        { w: 148, h: Math.min(48, h - 16), titleSize: 19, variant: 'primary' });
    });
    return top + known.length * rowH;
  }

  /**
   * Вызов из рейтинга: тап по игроку — окно «Вызвать на дуэль?». Бот
   * напишет ему сам; первым ходит он. Себя не вызвать, без входа — нельзя.
   */
  _askChallenge(r) {
    if (!loggedIn() || r.id === player().id) return;
    const { box } = openOverlay();
    box.append(closeButton(), el('h2', {}, `Позвать ${r.name} на дуэль?`),
      el('p', { class: 'acc-note' }, 'Дуэль на рейтинг: ходите по очереди, он первым, бот напишет тебе, когда твой ход.'),
      el('div', { class: 'acc-row' },
        el('button', { class: 'acc-btn primary', type: 'button', onclick: () => { closeOverlay(); this.duelChallenge(r); } }, '⚔️ Позвать'),
        el('button', { class: 'acc-btn', type: 'button', onclick: closeOverlay }, 'Отмена')));
  }

  /** Невидимая зона по плашке игрока в рейтинге: тап — вызов. */
  _tapToChallenge(r, x, y, w, h) {
    if (!loggedIn() || r.id === player().id) return;
    const zone = this.add.zone(x, y, w, h).setOrigin(0, 0).setInteractive({ useHandCursor: true });
    let down = null;
    zone.on('pointerdown', (p) => { down = { x: p.x, y: p.y }; });
    zone.on('pointerup', (p) => {
      // Палец ехал — это прокрутка, а не тап
      if (down && Math.hypot(p.x - down.x, p.y - down.y) < 12) this._askChallenge(r);
      down = null;
    });
    this.items.push(zone);
  }

  /** Нижний край содержимого топа — над вкладками или «назад» и строкой «ты на N месте». */
  _topBottom() {
    return this.bottomY(this.topFrom === 'tab' ? (this.footH ?? 96) + 52 : 110);
  }

  /**
   * Топ-10 лестницей: тройка — на пьедестале в своих скинах (первый в
   * короне и радуется), дальше ступени вниз — место, моделька, ник, лига
   * и рейтинг. В портрете пьедестал над лестницей, в ландшафте — рядом.
   */
  _renderTop(rows, kind = 'rating') {
    const W = this.W, cx = W / 2;
    const me = player();
    const top = 210;
    let bottom = this._topBottom() - (kind === 'tourney' ? 112 : 0);
    if (!rows.length) {
      this.items.push(this.add.text(cx, top + 20, kind === 'tourney'
        ? 'пока ни одного чемпиона — турниры впереди' : 'пока пусто — сыграй первый бой по сети на рейтинг',
      font(this.fz(this.fs(14)), 700, UI.textDim)).setOrigin(0.5, 0));
      return;
    }
    const score = (r) => (kind === 'tourney' ? `🏆 ${r.tourney_wins}` : `${r.rating}`);
    const add = (o) => { this.items.push(o); return o; };
    // Не в десятке — внизу закреплены своё место и соседи (сервер: rows.me);
    // в ландшафте по высоте тесно — по одному соседу
    const rank = myRank(rows);
    const pin = !rank && kind === 'rating' && rows.me?.around?.length
      ? rows.me.around.filter((r) => this.portrait || Math.abs(r.rank - rows.me.rank) <= 1) : null;
    const pinRow = 34;
    const pinTop = pin ? bottom - pin.length * pinRow : bottom;
    const bottomAll = bottom;
    bottom = pin ? pinTop - 12 : bottom;

    // Где пьедестал и где лестница
    const podW = this.portrait ? W : W * 0.46;
    const podCx = this.portrait ? cx : podW / 2 + 10;
    const podBottom = this.portrait ? top + Math.min(380, (bottom - top) * 0.47) : bottom - 10;
    const lx0 = this.portrait ? 24 : podW + 20;
    const lx1 = W - 24;
    const ly0 = this.portrait ? podBottom + 18 : top;

    // --- пьедестал ---
    const bw = Math.min(200, (podW - 60) / 3);
    const heights = [Math.min(170, (podBottom - top) * 0.45), 0, 0];
    heights[1] = heights[0] * 0.82; heights[2] = heights[0] * 0.68;
    const spots = [[podCx, heights[0]], [podCx - bw - 10, heights[1]], [podCx + bw + 10, heights[2]]];
    const medal = [0xffc93c, 0xc9d4e6, 0xd98c4a];
    const g = add(this.add.graphics());
    rows.slice(0, 3).forEach((r, i) => {
      const [x, h] = spots[i];
      const mine = r.id === me.id;
      const y = podBottom - h;
      if (!this._rowArt(add, x - bw / 2, y, bw, h, mine ? 'orange' : 'wood')) {
        g.fillStyle(0x1a2338, 1).fillRoundedRect(x - bw / 2, y, bw, h, 14);
        g.fillStyle(medal[i], 1).fillRoundedRect(x - bw / 2, y, bw, 10, { tl: 14, tr: 14, bl: 0, br: 0 });
        g.lineStyle(mine ? 4 : 2, mine ? 0xffd166 : 0xffffff, mine ? 1 : 0.12).strokeRoundedRect(x - bw / 2, y, bw, h, 14);
      }
      this._tapToChallenge(r, x - bw / 2, y - 100, bw, h + 100);
      add(this.add.text(x, y + 16, `${i + 1}`, font(this.fz(this.fs(i ? 26 : 32)), 800, `#${medal[i].toString(16).padStart(6, '0')}`)).setOrigin(0.5, 0));
      add(this.add.text(x, y + h - 52, ellipsize(r.name, 11), font(this.fz(this.fs(13)), 800, mine ? UI.accent : UI.text)).setOrigin(0.5, 0));
      add(this.add.text(x, y + h - 28, score(r), font(this.fz(this.fs(12)), 700, kind === 'tourney' ? UI.accent : leagueOf(r.rating).text)).setOrigin(0.5, 0));
      // Моделька на ступени: первый радуется, остальные стоят
      const sheet = this._skinSheet(r.skin);
      const k = (bw * (i ? 0.68 : 0.8)) / 100;
      const hero = add(this.add.sprite(x, y + 4, sheet, 0).setOrigin(0.5, 0.92).setScale(k).setFlipX(i !== 2));
      hero.play(i === 0 ? `${sheet}_win` : `${sheet}_idle`);
      if (i === 0) {
        const crown = add(this.add.text(x, y - 100 * k * 0.86, '👑', { fontSize: `${Math.round(40 * k)}px` }).setOrigin(0.5, 1));
        this.tweens.add({ targets: crown, y: crown.y - 8, yoyo: true, repeat: -1, duration: 900, ease: 'Sine.easeInOut' });
      }
    });

    // --- лестница 4–10: каждая ступень чуть ниже и правее ---
    const rest = rows.slice(3, 10);
    const rowH = Math.min(86, (bottom - ly0) / Math.max(1, rest.length));
    const shift = Math.min(14, (lx1 - lx0) * 0.02);
    rest.forEach((r, i) => {
      const place = i + 4;
      const mine = r.id === me.id;
      const y = ly0 + i * rowH;
      const x0 = lx0 + i * shift;
      const w = lx1 - x0;
      const h = rowH - 8;
      this._rowCard(add, g, x0, y, w, h, mine ? 'orange' : 'wood',
        mine ? 0x2a2a1a : 0x161d2e, mine ? [3, 0xffd166, 1] : [2, 0xffffff, 0.08]);
      this._tapToChallenge(r, x0, y, w, h);
      add(this.add.text(x0 + 30, y + h / 2, `${place}`, font(this.fz(this.fs(16)), 800, UI.textDim)).setOrigin(0.5));
      this._rowHero(add, x0 + 82, y + h - 2, h, r.skin, 0.95);
      // Лига — щитом у очков, а не подписью мелким: так строка читается сразу
      const shieldKey = `ui_league_${leagueOf(r.rating).id}`;
      const shield = kind !== 'tourney' && this.textures.exists(shieldKey);
      add(this.add.text(x0 + 128, y + h / 2 - (shield ? 0 : 2), ellipsize(r.name, 16), font(this.fz(this.fs(shield ? 16 : 14)), 800, mine ? UI.accent : UI.text))
        .setOrigin(0, shield ? 0.5 : 1));
      if (!shield) add(this.add.text(x0 + 128, y + h / 2 + 2, leagueLabel(r.rating), font(this.fz(this.fs(11)), 700, leagueOf(r.rating).text)).setOrigin(0, 0));
      const sc = add(this.add.text(lx1 - 18, y + h / 2, score(r), font(this.fz(this.fs(15)), 800, kind === 'tourney' ? UI.accent : UI.text)).setOrigin(1, 0.5));
      if (shield) add(this.add.image(sc.x - sc.width - 26, y + h / 2, shieldKey).setScale(fitScale(this, shieldKey, Math.min(44, h * 0.62))));
    });

    if (pin) this._renderPinned(add, pin, pinTop, pinRow);

    // Одна короткая строка: длинная (с «нажми на игрока…») мельчила до
    // нечитаемого; вызов по тапу на строке работает и без подсказки
    const foot = rank ? `ты на ${rank} месте` : pin ? `ты на ${rows.me.rank} месте` : !loggedIn() ? 'в таблицу — через Telegram'
      : kind === 'tourney' ? 'выиграй турнир — и ты здесь' : 'побеждай — и ты в десятке';
    // Из лобби внизу слева кнопка «назад» (_back, до x = 228) — строка правее неё
    const fx0 = this.portrait && this.topFrom !== 'tab' ? 240 : 16;
    this._fit(add(this.add.text(fx0 > 16 ? (fx0 + W - 16) / 2 : cx, bottomAll + 8, foot, font(this.fz(this.fs(12)), 700, UI.textDim))
      .setOrigin(0.5, 0)), W - 16 - fx0);
  }

  /**
   * Своё место вне десятки — закреплённые строки под лестницей: «#37 · Ты ·
   * 1000» и соседи сверху и снизу (тап по соседу — вызов, как в топе).
   * rows — строки сервера с rank (fetchTop → rows.me.around).
   */
  _renderPinned(add, rows, top, rowH) {
    const me = player();
    const x0 = 24, x1 = this.W - 24, w = x1 - x0;
    const g = add(this.add.graphics());
    rows.forEach((r, i) => {
      const mine = r.id === me.id;
      const y = top + i * rowH, h = rowH - 4;
      g.fillStyle(mine ? 0x2a2a1a : 0x161d2e, mine ? 1 : 0.85).fillRoundedRect(x0, y, w, h, 10);
      g.lineStyle(mine ? 3 : 1, mine ? 0xffd166 : 0xffffff, mine ? 1 : 0.08).strokeRoundedRect(x0, y, w, h, 10);
      const c = mine ? UI.accent : UI.text;
      const sz = this.fz(this.fs(mine ? 15 : 13));
      add(this.add.text(x0 + 16, y + h / 2, `#${r.rank}`, font(sz, 800, mine ? UI.accent : UI.textDim)).setOrigin(0, 0.5));
      add(this.add.text(x0 + 92, y + h / 2, mine ? 'Ты' : ellipsize(r.name, 18), font(sz, 800, c)).setOrigin(0, 0.5));
      add(this.add.text(x1 - 16, y + h / 2, `${r.rating}`, font(sz, 800, mine ? UI.accent : leagueOf(r.rating).text)).setOrigin(1, 0.5));
      this._tapToChallenge(r, x0, y, w, h);
    });
  }
}
