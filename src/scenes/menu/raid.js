/**
 * Экран «Пати на босса»: выбор босса, свои победы и с кем идти — позвать
 * друзей (комната «Лобби», menu/party.js createParty), вдвоём на одном телефоне
 * или с ботами. Правила — core/raid.js, рекорды — platform/raid.js, бой —
 * scenes/game/raid.js.
 *
 * Экспорт: RaidPart — методы для MenuScene.prototype (core/mixin.js).
 * Зовут: «Режимы» (menu/modes.js), «Лобби» (menu/party.js), возврат из боя
 * (returnTo 'raid').
 */
import { UI, font } from '../../ui/theme.js';
import { raidMatch } from '../../core/match.js';
import { RAID_BOSSES, RAID_BOSS_IDS, RAID_COINS } from '../../core/raid.js';
import { raidRecord } from '../../platform/raid.js';

export class RaidPart {
  showRaid() {
    this.section = this.showRaid;
    this._clear();
    this._title('👹 Пати на босса', 'одной командой: упал друг — подними, поймали — вытащи');
    const cx = this.W / 2, p = this.portrait;
    const pick = this.raidPick ??= 'random';
    const rec = raidRecord();
    // Портрет — всё столбиком; ландшафт — босс слева, с кем идти справа
    const w = p ? Math.min(this.W - 64, 560) : Math.min(520, (this.W - 100) / 2);
    const lx = p ? cx : cx - w / 2 - 14, rx = p ? cx : cx + w / 2 + 14;
    const bosses = [['random', 'Любой босс', 'кто попадётся'], ...RAID_BOSS_IDS.map((id) => {
      const b = RAID_BOSSES[id];
      const { wins, best } = rec[id];
      return [id, b.title, wins ? `побед: ${wins} · лучший бой: ${best} кр.` : b.hint];
    })];
    const h = p ? 92 : 80, step = h + 12, top = 166;
    bosses.forEach(([id, title, hint], i) => {
      this._button(`raid-${id}`, lx, top + h / 2 + i * step, title, hint, () => { this.raidPick = id; this.showRaid(); },
        { w, h, titleSize: 27, hintSize: 20, variant: pick === id ? 'active' : 'normal' });
    });
    let y = p ? top + bosses.length * step + 16 : top;
    this._button('raid-friends', rx, y + 48, 'Позвать друзей', 'комната по коду · до четверых', () => this.createParty(pick),
      { w, h: 96, titleSize: 30, hintSize: 22, variant: 'primary' });
    y += 112;
    this._button('raid-hotseat', rx, y + 38, 'Вдвоём на одном телефоне', '', () => this._raidStart(['human', 'human']),
      { w, h: 76, titleSize: 25 });
    y += 90;
    const bw = (w - 28) / 3;
    ['2 бойца', '3 бойца', '4 бойца'].forEach((title, i) => {
      this._button(`raid-bots-${i + 1}`, rx - w / 2 + bw / 2 + i * (bw + 14), y + 38, title, i ? 'с ботами' : 'с ботом',
        () => this._raidStart(['human', ...new Array(i + 1).fill('bot')]), { w: bw, h: 76, titleSize: 22, hintSize: 18 });
    });
    y += 92;
    const t = this.add.text(rx, y, `Первая победа дня над каждым боссом — ${RAID_COINS} монет.`, font(this.fz(this.fs(14)), 700, UI.textDim))
      .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(w);
    this.items.push(t);
    this._back(() => this.showModes());
    this._scrollable(Math.max(y + t.height, top + bosses.length * step) + 20);
  }

  _raidStart(seats) { this.start(raidMatch({ boss: this.raidPick, seats })); }
}
