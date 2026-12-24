/**
 * Экран «Осада»: рекорд, правила, «Осада недели» с общей таблицей
 * (server/siege.mjs) и случайная карта. Правила —
 * core/siege.js, рекорд — platform/siege.js.
 *
 * Экспорт: SiegePart — методы для MenuScene.prototype (core/mixin.js).
 * Зовут: «Режимы» (menu/modes.js), возврат из боя (returnTo 'siege').
 */
import { UI, font } from '../../ui/theme.js';
import { siegeMatch } from '../../core/match.js';
import { BOSS_EVERY, RECORD_COINS, weekKey } from '../../core/siege.js';
import { dayKey } from '../../core/daily.js';
import { siegeRecord, sendSiegeRun } from '../../platform/siege.js';
import { fetchSiege } from '../../net/server.js';

export class SiegePart {
  async showSiege() {
    this.section = this.showSiege;
    this._clear();
    this._title('Осада', 'волна за волной, пока стоишь на ногах');
    const cx = this.W / 2;
    const { best, kills } = siegeRecord();
    const big = this.add.text(cx, 190, best ? `Рекорд: волн ${best}` : 'Рекорда ещё нет', font(this.fz(this.portrait ? 40 : 32), 900, UI.accent)).setOrigin(0.5, 0);
    this.items.push(big);
    let y = 190 + big.height + 8;
    if (best) {
      const t = this.add.text(cx, y, `чудищ повалено: ${kills}`, font(this.fz(this.fs(16)), 800, UI.text)).setOrigin(0.5, 0);
      this.items.push(t);
      y += t.height + 8;
    }
    y += 16;
    for (const line of ['Трое твоих против чудищ. Врагов-бойцов нет.',
      'Отбил волну — выбери одно усиление из трёх.',
      `Каждая ${BOSS_EVERY}-я волна — с боссом.`,
      `Новый рекорд — ${RECORD_COINS} монет за каждую волну сверх старого.`]) {
      const t = this.add.text(cx, y, line, font(this.fz(this.fs(17)), 700, UI.text))
        .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(this.W - 60);
      this.items.push(t);
      y += t.height + 10;
    }
    const w = Math.min(this.W - 64, 460);
    const local = weekKey(dayKey());
    let week = local;
    this._button('siege-go', cx, y + 66, 'Осада недели', 'волны одни на всех', () => this.start(siegeMatch(week)),
      { w, h: 100, variant: 'primary', titleSize: 32, hintSize: 20 });
    this._button('siege-free', cx, y + 170, 'Случайная карта', '', () => this.start(siegeMatch()), { w, h: 72, titleSize: 26 });
    this._back(() => this.showModes());
    y += 226;
    // Таблица недели: приходит после экрана, без сервера её просто нет
    const res = (await sendSiegeRun()) ?? await fetchSiege();
    if (this.section !== this.showSiege || !big.active || !res) return;
    week = res.week;
    const line = (text, size, color, x = cx, ox = 0.5) => {
      const t = this.add.text(x, y, text, font(this.fz(this.fs(size)), 800, color)).setOrigin(ox, 0);
      this.items.push(t);
      return t;
    };
    y += line(res.players ? `таблица недели · в осаде: ${res.players}` : 'на этой неделе ещё никто не играл — будь первым', 15, UI.accent).height + 10;
    const rows = res.top.slice(0, Math.max(3, Math.min(10, Math.floor((this.H - 150 - y) / 36))));
    rows.forEach((r, i) => {
      const name = line(`${i + 1}. ${r.name}`, 15, i < 3 ? UI.accent : UI.text, cx - w / 2, 0);
      this._fit(name, w - 130);
      line(`волн: ${r.waves}`, 15, UI.textDim, cx + w / 2, 1);
      y += 36;
    });
    if (res.me) y += line(`ты: место ${res.me.place} · волн: ${res.me.waves}`, 15, '#8ef0a0').height;
    this._scrollable?.(y + 20);
  }
}
