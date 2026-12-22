/**
 * Экран «Осада»: рекорд, правила в три строки и «В бой». Правила —
 * core/siege.js, рекорд — platform/siege.js.
 *
 * Экспорт: SiegePart — методы для MenuScene.prototype (core/mixin.js).
 * Зовут: «Режимы» (menu/modes.js), возврат из боя (returnTo 'siege').
 */
import { UI, font } from '../../ui/theme.js';
import { siegeMatch } from '../../core/match.js';
import { BOSS_EVERY, RECORD_COINS } from '../../core/siege.js';
import { siegeRecord } from '../../platform/siege.js';

export class SiegePart {
  showSiege() {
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
    this._button('siege-go', cx, y + 74, 'В БОЙ', '', () => this.start(siegeMatch()),
      { w: Math.min(this.W - 64, 420), h: 96, variant: 'primary', big: true });
    this._back(() => this.showModes());
  }
}
