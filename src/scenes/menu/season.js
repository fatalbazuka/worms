/**
 * Сезон и лента событий: строка сезона над топом и окно с наградами,
 * плашка сезона и лента «кто кого победил» на главном, праздник новой лиги
 * и итог прошедшего сезона.
 *
 * Экспорт: SeasonPart — методы для MenuScene.prototype (через src/core/mixin.js);
 * seasonLeft (сколько до конца сезона), feedText (строка ленты на языке игры).
 * Зовут: showTop (строка сезона), showRoot (плашка, лента, _seasonResult —
 * не чаще раза в 20 с).
 *
 * Подводные камни:
 *   - Данные сезона и ленты кэшируются на экземпляре сцены на минуту
 *     (seasonData, feedCache): сцена одна на всю сессию.
 *   - Итог сезона и праздник лиги — окна поверх главного; «видел» пишется в
 *     localStorage (worms.seasonSeen, worms.leagueParty) по «Забрать»:
 *     стёртое перерисовкой окно покажется в следующий раз.
 *   - Награды уже лежат на сервере подарком; «Забрать» только подтягивает
 *     их сразу (fetchShop + syncMe), без него они придут с синхронизацией.
 */
import { UI, font, hasArt, ensureArt } from '../../ui/theme.js';
import { syncMe, fetchSeason, fetchShop, fetchFeed } from '../../net/server.js';
import { haptic } from '../../platform/telegram.js';
import { leagueOf, LEAGUES } from '../../platform/league.js';
import { sfx } from '../../audio/Sfx.js';
import { applyServerOwned } from '../../platform/skins.js';
import { fitScale } from '../../core/assets.js';
import { SUB_Y } from './widgets.js';
import { TOP_FRESH } from './format.js';
import { tr } from '../../i18n/index.js';

/** «победа», «победы» или «побед» после числа n. */
const winsWord = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'победа'
  : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'победы' : 'побед');

/**
 * Строка ленты из структуры сервера (server/social.mjs, data: who, foe,
 * delta, n, league, season): шаблон переводится целиком (ключ en.js с {0}…),
 * а имена подставляются как есть — их не склоняем и не переводим (имя
 * «Бронза» осталось бы «Bronze»). Старая строка без data — её text.
 */
export function feedText(f) {
  const d = f?.data;
  if (!d?.who) return f?.text ?? '';
  const fill = (tpl, ...v) => tr(tpl).replace(/\{(\d)\}/g, (_, i) => String(v[i] ?? ''));
  if (f.kind === 'win' && d.foe) {
    return d.delta > 0 ? fill('⚔️ {0}: победа над игроком {1} (+{2})', d.who, d.foe, d.delta)
      : fill('⚔️ {0}: победа над игроком {1}', d.who, d.foe);
  }
  if (f.kind === 'streak' && d.n) return fill(`🔥 {0} — {1} ${winsWord(d.n)} подряд`, d.who, d.n);
  const league = f.kind === 'league' && LEAGUES.find((l) => l.id === d.league);
  if (league) return fill('⬆️ {0}: новая лига — {1}', d.who, tr(league.name));
  if (f.kind === 'season' && d.season) return fill('🏆 {0} — чемпион сезона {1}', d.who, d.season);
  return f.text ?? '';
}

/**
 * Сколько осталось до конца сезона: «5 д 3 ч», «3 ч 20 мин», «меньше минуты»;
 * сезона без срока (старый сервер: endsAt null) — null. Отсчёт — по часам
 * сервера (s.now в ответе), а не устройства. Строки — ключи en.js.
 */
export function seasonLeft(s, at = Date.now(), fetchedAt = at) {
  if (!s?.endsAt) return null;
  const left = s.endsAt - (s.now ?? fetchedAt) - (at - fetchedAt);
  if (left <= 60_000) return 'меньше минуты';
  const d = Math.floor(left / 86400_000), h = Math.floor((left % 86400_000) / 3600_000), m = Math.floor((left % 3600_000) / 60_000);
  return d > 0 ? `${d} д ${h} ч` : `${h} ч ${m} мин`;
}

/** Имена медалей сезона (server/seasons.mjs MEDALS). */
const MEDAL_NAMES = { top1: 'Чемпион', top3: 'Призёр', diamond: 'Бриллиант', gold: 'Золото', silver: 'Серебро', bronze: 'Бронза' };

export class SeasonPart {
  /**
   * Сезон над топом: «🏁 Сезон 2 · до конца 5 д 3 ч · награды ›» (seasonLeft)
   * на месте подзаголовка. Тап — окно с наградами и тем, где игрок сейчас.
   */
  _seasonLine(still) {
    let cur = null, line = null;
    const show = (s) => {
      cur = s;
      // Сезон со сроком (server/seasons.mjs SEASON_DAYS): «до конца 5 д 3 ч»;
      // старый сервер без срока — как раньше
      const left = seasonLeft(s, Date.now(), this.seasonData.at);
      const label = left ? `🏁 Сезон ${s.n} · до конца ${left} · награды ›` : `🏁 Сезон ${s.n} · награды и медали ›`;
      if (line) { line.setText(label); return; }
      // Подзаголовок «рейтинг по боям…» уступает место сезону (_title
      // запомнил его в titleSub); теперь подзаголовок — строка сезона
      this.titleSub?.destroy();
      const t = line = this.add.text(this.W / 2, SUB_Y, label,
        font(this.fz(this.fs(16)), 800, '#ffd166')).setOrigin(0.5, 0);
      this.titleSub = t;
      this.items.push(t);
      // Строка тонкая — ловим касание и выше неё (ниже сразу вкладки)
      t.setInteractive({ useHandCursor: true, hitArea: new Phaser.Geom.Rectangle(-20, -44, t.width + 40, t.height + 44),
        hitAreaCallback: Phaser.Geom.Rectangle.Contains });
      t.on('pointerup', () => { if (!this._dragging) { haptic('tap'); this._seasonPanel(cur); } });
    };
    // Прошлый ответ (часто его уже спросила плашка главного) — сразу, свежий — следом
    const old = this.seasonData;
    if (old?.s) show(old.s);
    if (old && Date.now() - old.at < TOP_FRESH) return;
    fetchSeason().then((s) => {
      if (!s) return;
      this.seasonData = { at: Date.now(), s };
      if (still()) show(s);
    }).catch(() => {});
  }

  /** Окно сезона: где ты, сколько партий до зачёта и что дадут за лигу и место. */
  _seasonPanel(s) {
    const W = this.W, H = this.H, cx = W / 2;
    // Тап где угодно — закрыть
    const { add, shade, close } = this._modal(52, 0.8);
    shade.on('pointerup', close);
    const pw = Math.min(W - 40, 620), ph = Math.min(H - 120, 640);
    const top = this.topY(H / 2 - ph / 2);
    const g = add(this.add.graphics());
    g.fillStyle(0x161c2e, 0.98).fillRoundedRect(cx - pw / 2, top, pw, ph, 22);
    g.lineStyle(3, 0xffd166, 0.8).strokeRoundedRect(cx - pw / 2, top, pw, ph, 22);
    add(this.add.text(cx, top + 22, `🏁 Сезон ${s.n}`, font(this.fz(34), 900, UI.accent)).setOrigin(0.5, 0));
    // Срок сезона — строкой под заголовком; старый сервер без срока — без неё
    const left = seasonLeft(s);
    const dy = left ? 24 : 0;
    if (left) add(this.add.text(cx, top + 66, `⏳ до конца сезона ${left}`, font(this.fz(17), 800, '#ffd166')).setOrigin(0.5, 0));
    const me = s.me;
    const mine = !me ? 'войди в игру через Telegram — и сезон засчитает твои бои'
      : me.eligible ? `ты сейчас ${me.rank}-й · медаль сейчас: ${MEDAL_NAMES[me.medal] ?? '—'}`
        : `сыграй ещё ${s.minGames - me.games} ${s.minGames - me.games === 1 ? 'бой' : 'боя'} на рейтинг — и ты в зачёте`;
    add(this.add.text(cx, top + 72 + dy, mine, font(this.fz(18), 800, me?.eligible ? '#8ef0a0' : '#ffe9c2'))
      .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(pw - 40));
    let y = top + 118 + dy;
    // Кто привёл больше друзей за сезон (сыгравших первый бой) — трём лучшим подарок
    if (s.invite) {
      const lead = s.invite.top?.[0];
      const p1 = s.invite.prizes?.[0];
      const inv = `👥 Друзей привёл: ${s.invite.me ?? 0}${lead ? ` · лидер ${lead.name} (${lead.n})` : ''}`;
      add(this.add.text(cx, y, inv, font(this.fz(17), 800, '#8fd3ff')).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(pw - 40));
      if (p1) {
        add(this.add.text(cx, y + 26, `трём лучшим — подарок, первому 🎁 ×${p1.boxes} · +${p1.coins} 🪙`,
          font(this.fz(14), 700, UI.textDim)).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(pw - 40));
      }
      y += 58;
    }
    add(this.add.text(cx - pw / 2 + 24, y, 'За место', font(this.fz(18), 900, UI.textDim)).setOrigin(0, 0));
    y += 30;
    for (const p of s.places) {
      const who = p.from === p.to ? `${p.from}-е` : `${p.from}–${p.to}`;
      add(this.add.text(cx - pw / 2 + 24, y, `${p.title.split(' ')[0]} ${who}`, font(this.fz(19), 800, UI.text)).setOrigin(0, 0));
      add(this.add.text(cx + pw / 2 - 24, y, `🎁 ×${p.boxes} · +${p.coins} 🪙 · титул`, font(this.fz(18), 800, '#ffd166')).setOrigin(1, 0));
      y += 32;
    }
    y += 10;
    add(this.add.text(cx - pw / 2 + 24, y, 'За лигу', font(this.fz(18), 900, UI.textDim)).setOrigin(0, 0));
    y += 30;
    for (const l of s.leagues.slice().reverse()) {
      if (y > top + ph - 70) break;
      add(this.add.text(cx - pw / 2 + 24, y, `${l.name} (${l.min}+)`, font(this.fz(18), 800, UI.text)).setOrigin(0, 0));
      add(this.add.text(cx + pw / 2 - 24, y, `${l.boxes ? `🎁 ×${l.boxes} · ` : ''}+${l.coins} 🪙`, font(this.fz(18), 800, '#ffe9c2')).setOrigin(1, 0));
      y += 30;
    }
    add(this.add.text(cx, top + ph - 44, `в конце сезона — медаль, а рейтинг у всех снова 1000 · в зачёт — от ${s.minGames} боёв`,
      font(this.fz(15), 700, UI.textDim)).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(pw - 40));
  }

  /**
   * Плашка сезона на главном: «🏁 Сезон 1 · ещё 8 д» и справа «ты 5-й ›»
   * (или «в зачёт: ещё 2 боя»). Данные — с сервера, раз в минуту.
   * y — середина. @returns {number} высота плашки
   */
  _seasonCard(cx, y, w) {
    let h = 54, g, flag = '🏁 ', ty = y, lx = cx - w / 2 + 18, rx = cx + w / 2 - 18;
    if (hasArt(this, 'ribbon')) {
      // Красная лента с клетчатым флажком; надписи — на полотнище
      h = 84;
      g = this.add.image(cx, y, ensureArt(this, `menu-ribbon-${w}x${h}`, w, h, 'ribbon', 1));
      flag = '';
      ty = y + h * 0.04;
      lx = cx - w / 2 + h * 0.62;
      rx = cx + w / 2 - h * 0.5;
    } else {
      g = this.add.graphics();
      g.fillStyle(0x2a1f40, 0.96).fillRoundedRect(cx - w / 2, y - h / 2, w, h, 16);
      g.lineStyle(3, 0xffd166, 0.85).strokeRoundedRect(cx - w / 2, y - h / 2, w, h, 16);
    }
    const left = this.add.text(lx, ty, `${flag}Сезон`, font(this.fz(30), 900, '#ffe27a')).setOrigin(0, 0.5);
    const right = this.add.text(rx, ty, 'награды ›', font(this.fz(26), 800, '#fff1d6')).setOrigin(1, 0.5);
    const zone = this.add.zone(cx, y, w, h).setInteractive({ useHandCursor: true });
    zone.on('pointerup', () => { if (!this._dragging) { haptic('tap'); this._openRating('all'); } });
    this.items.push(g, left, right, zone);
    this.buttons.season = { x: cx, y: y + this.oy, w, h, enabled: true };
    const fill = (s) => {
      if (!s || !left.active) return;
      left.setText(`${flag}Сезон ${s.n}`);
      const me = s.me;
      right.setText(me?.eligible ? `ты ${me.rank}-й ›` : me ? `в зачёт: ещё ${s.minGames - me.games} ›` : 'награды ›');
      right.setColor(me?.eligible ? '#b6ffc4' : '#fff1d6');
    };
    const now = Date.now();
    if (this.seasonData && now - this.seasonData.at < 60_000) { fill(this.seasonData.s); return h; }
    fetchSeason().then((s) => { this.seasonData = { at: Date.now(), s }; fill(s); }).catch(() => {});
    return h;
  }

  /**
   * Лента событий одной строкой над бойцом: сменяется раз в четыре секунды.
   * Тап — в топ. Пустая лента — ничего.
   */
  _feedTicker(cx, y, w) {
    // Нарисованный «пузырь» с хвостиком; без картинки — тёмная плашка
    const art = hasArt(this, 'bubble');
    // Пузырь — раньше надписи: позже созданный рисуется поверх
    const bubble = art ? this.add.image(cx, y, '__DEFAULT').setOrigin(0.5, 0).setAlpha(0) : null;
    const pill = this.add.text(cx, y + (art ? 4 : 0), '', font(this.fz(17), 800, '#ffe9c2')).setOrigin(0.5, 0)
      .setPadding(12, 6, 12, 6).setAlpha(0);
    if (!art) pill.setBackgroundColor('#1c1440');
    if (bubble) this.items.push(bubble);
    this.items.push(pill);
    pill.setInteractive({ useHandCursor: true });
    pill.on('pointerup', () => { if (!this._dragging) { haptic('tap'); this._openRating('all'); } });
    const section = this.section;
    const show = (items, i) => {
      if (!pill.active || this.section !== section || !items.length) return;
      const text = feedText(items[i % items.length]);
      // Не влезла — обрезаем с «…», а не мельчим
      let cut = text;
      pill.setText(cut);
      while (pill.width > w - 24 && cut.length > 8) {
        cut = cut.slice(0, -2);
        pill.setText(`${cut.trimEnd()}…`);
      }
      if (bubble) {
        // Ширина пузыря — по надписи, шагом 24: текстур немного, и они общие
        const bw = Math.min(w + 12, Math.ceil((pill.displayWidth + 40) / 24) * 24), bh = 64;
        bubble.setTexture(ensureArt(this, `menu-bubble-${bw}x${bh}`, bw, bh, 'bubble', 0.5)).setY(y - 6);
      }
      const shown = bubble ? [pill, bubble] : pill;
      this.tweens.add({ targets: shown, alpha: 1, duration: 260 });
      this.tweens.add({ targets: shown, alpha: 0, delay: 3600, duration: 260,
        onComplete: () => this.time.delayedCall(80, () => show(items, i + 1)) });
    };
    const now = Date.now();
    const cached = this.feedCache && now - this.feedCache.at < 60_000 ? this.feedCache.items : null;
    if (cached) { show(cached, 0); return; }
    fetchFeed(12).then((items) => { this.feedCache = { at: Date.now(), items }; show(items, 0); }).catch(() => {});
  }

  /**
   * Новая лига в этом сезоне — праздник на весь экран: значок лиги, салют
   * и подарок (он уже лежит на сервере и придёт с синхронизацией).
   * Каждую лигу сезона — один раз: onSeen (зовётся по «Забрать») запоминает
   * это на устройстве.
   */
  _leagueParty(p, onSeen = () => {}) {
    const W = this.W, H = this.H, cx = W / 2, cy = this.topY(H * 0.4);
    const L = leagueOf(LEAGUES.find((l) => l.id === p.league)?.min ?? 0);
    const { add, layer, close } = this._modal(54, 0.85);
    // Лучи за значком крутятся
    const rays = add(this.add.graphics({ x: cx, y: cy }));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      rays.fillStyle(L.color, 0.18).fillTriangle(0, 0, Math.cos(a - 0.12) * 420, Math.sin(a - 0.12) * 420, Math.cos(a + 0.12) * 420, Math.sin(a + 0.12) * 420);
    }
    this.tweens.add({ targets: rays, angle: 360, duration: 14000, repeat: -1 });
    // Щит лиги — нарисованный; нет картинки — круг цвета лиги с медалью
    const shieldKey = `ui_league_${L.id}`;
    const drawn = this.textures.exists(shieldKey);
    const badge = drawn ? add(this.add.image(cx, cy, shieldKey))
      : add(this.add.circle(cx, cy, 96, L.color).setStrokeStyle(10, 0xffffff, 0.9));
    const crown = drawn ? add(this.add.zone(cx, cy, 1, 1)) : add(this.add.text(cx, cy, '🏅', { fontSize: '96px' }).setOrigin(0.5));
    const badgeScale = drawn ? fitScale(this, shieldKey, 240) : 1;
    add(this.add.text(cx, cy - 190, 'Новая лига!', font(this.fz(46), 900, '#ffffff')).setOrigin(0.5).setStroke('#10131a', 8));
    const title = add(this.add.text(cx, cy + 140, L.name, font(this.fz(56), 900, L.text)).setOrigin(0.5).setStroke('#10131a', 8));
    const gift = [p.boxes ? `🎁 ×${p.boxes}` : '', p.coins ? `+${p.coins} 🪙` : ''].filter(Boolean).join('   ');
    if (gift) add(this.add.text(cx, cy + 210, gift, font(this.fz(34), 900, '#8ef0a0')).setOrigin(0.5));
    for (const o of [crown, title]) o.setScale(0.2);
    badge.setScale(badgeScale * 0.2);
    this.tweens.add({ targets: [crown, title], scale: 1, duration: 520, ease: 'Back.easeOut' });
    this.tweens.add({ targets: badge, scale: badgeScale, duration: 520, ease: 'Back.easeOut' });
    // Салют: монетки и искры из значка
    this._coinBurst(cx, cy);
    this.time.delayedCall(450, () => this._coinBurst(cx - 120, cy + 40));
    this.time.delayedCall(800, () => this._coinBurst(cx + 120, cy + 40));
    haptic('win');
    sfx.play('pickup');
    this._button('league-ok', cx, cy + 300, 'Забрать', '', () => {
      onSeen();
      haptic('tap');
      close();
      fetchShop().then((sh) => { if (sh?.owned) applyServerOwned(sh.owned); this.showRoot(); }).catch(() => this.showRoot());
    }, { w: 280, h: 76, variant: 'primary', titleSize: 30, depth: 55, into: layer });
  }

  /**
   * Сезон кончился, пока игрока не было: одно окно с итогом — место, лига,
   * титул и награда (она уже лежит подарком и придёт с синхронизацией).
   * Иначе — новая лига этого сезона, если её ещё не праздновали.
   */
  _seasonResult() {
    fetchSeason().then((s) => {
      if (!s || this.section !== this.showRoot) return;
      let partied = [];
      try { partied = JSON.parse(localStorage.getItem('worms.leagueParty') ?? '[]'); } catch { partied = []; }
      const fresh = (s.promos ?? []).filter((p) => !partied.includes(`${p.season}:${p.league}`));
      const last = s.last;
      let seen = 0;
      try { seen = Number(localStorage.getItem('worms.seasonSeen')) || 0; } catch { /* инкогнито */ }
      // Отмечаем «видел» по «Забрать», а не при показе: окно стирает любая
      // перерисовка главного, и праздник пропадал бы насовсем
      if (!last || last.n <= seen) {
        if (!fresh.length) return;
        // Взял сразу несколько — празднуем самую высокую, остальные отмечаем
        this._leagueParty(fresh.at(-1), () => {
          try { localStorage.setItem('worms.leagueParty', JSON.stringify([...partied, ...fresh.map((p) => `${p.season}:${p.league}`)].slice(-40))); } catch { /* инкогнито */ }
        });
        return;
      }
      const W = this.W, H = this.H, cx = W / 2;
      const { add, layer, close } = this._modal(52, 0.8);
      const pw = Math.min(W - 48, 600), ph = 400, top = this.topY(H * 0.42) - ph / 2;
      const g = add(this.add.graphics());
      g.fillStyle(0x161c2e, 0.98).fillRoundedRect(cx - pw / 2, top, pw, ph, 22);
      g.lineStyle(3, 0xffd166, 0.85).strokeRoundedRect(cx - pw / 2, top, pw, ph, 22);
      add(this.add.text(cx, top + 26, `🏁 Сезон ${last.n} окончен`, font(this.fz(34), 900, UI.accent)).setOrigin(0.5, 0));
      const lname = s.leagues.find((l) => l.id === last.league)?.name ?? last.league;
      add(this.add.text(cx, top + 84, `${last.rank}-е место · ${lname}`, font(this.fz(30), 900, UI.text)).setOrigin(0.5, 0));
      // Медаль сезона (а титул, если есть, — им и подписана): на месте строки титула
      const medalLine = [last.medal ? `🏅 медаль: ${MEDAL_NAMES[last.medal] ?? last.medal}` : '', last.title ?? ''].filter(Boolean).join(' · ');
      if (medalLine) add(this.add.text(cx, top + 132, medalLine, font(this.fz(22), 900, '#ffd166')).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(pw - 40));
      const gift = [last.boxes ? `🎁 ×${last.boxes}` : '', last.coins ? `+${last.coins} 🪙` : ''].filter(Boolean).join('   ');
      add(this.add.text(cx, top + 186, gift || 'в этот раз без награды', font(this.fz(30), 900, '#8ef0a0')).setOrigin(0.5, 0));
      add(this.add.text(cx, top + 236, 'новый сезон уже идёт: у всех снова 1000 — рвани наверх',
        font(this.fz(17), 700, UI.textDim)).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(pw - 40));
      this._button('season-ok', cx, top + ph - 56, 'Забрать', '', () => {
        try { localStorage.setItem('worms.seasonSeen', String(last.n)); } catch { /* инкогнито */ }
        haptic('win');
        sfx.play('pickup');
        close();
        // Награда уже лежит подарком на сервере — забираем сразу, не дожидаясь перезапуска
        fetchShop().then((sh) => { if (sh?.owned) applyServerOwned(sh.owned); }).catch(() => {});
        syncMe(true);
        if (last.coins) this._coinBurst(cx, top + 200);
      }, { w: 280, h: 72, variant: 'primary', titleSize: 28, depth: 53, into: layer });
    }).catch(() => {});
  }
}
