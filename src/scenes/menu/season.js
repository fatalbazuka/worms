/**
 * Сезон: строка сезона над топом и окно с наградами, праздник новой лиги и
 * итог прошедшего сезона.
 *
 * Экспорт: SeasonPart — методы для MenuScene.prototype (через src/core/mixin.js);
 * seasonLeft (сколько до конца сезона).
 * Зовут: showTop (строка сезона), showRoot (_seasonResult — не чаще раза в
 * 20 с).
 *
 * Подводные камни:
 *   - Данные сезона кэшируются на экземпляре сцены на минуту
 *     (seasonData): сцена одна на всю сессию.
 *   - Итог сезона и праздник лиги — окна поверх главного; «видел» пишется в
 *     localStorage (worms.seasonSeen, worms.leagueParty) по «Забрать»:
 *     стёртое перерисовкой окно покажется в следующий раз.
 *   - Награды уже лежат на сервере подарком; «Забрать» только подтягивает
 *     их сразу (fetchShop + syncMe), без него они придут с синхронизацией.
 */
import { UI, font } from '../../ui/theme.js';
import { syncMe, fetchSeason, fetchShop } from '../../net/server.js';
import { haptic } from '../../platform/telegram.js';
import { leagueOf, LEAGUES } from '../../platform/league.js';
import { sfx } from '../../audio/Sfx.js';
import { applyServerOwned } from '../../platform/skins.js';
import { fitScale } from '../../core/assets.js';
import { SUB_Y } from './widgets.js';
import { TOP_FRESH } from './format.js';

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
        const top = fresh.at(-1);
        // Щит лиги едет второй пачкой картинок: на новом устройстве подождать
        // его (до 5 с), иначе праздник выйдет с запасной медалью
        const show = (n = 0) => {
          if (this.section !== this.showRoot) return;
          if (n < 20 && !this.textures.exists(`ui_league_${top.league}`)) { this.time.delayedCall(250, () => show(n + 1)); return; }
          this._leagueParty(top, () => {
            try { localStorage.setItem('worms.leagueParty', JSON.stringify([...partied, ...fresh.map((p) => `${p.season}:${p.league}`)].slice(-40))); } catch { /* инкогнито */ }
          });
        };
        show();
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
