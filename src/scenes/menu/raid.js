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
    this._title('👹 Пати на босса', 'упал друг — подними, поймали — вытащи');
    const cx = this.W / 2, p = this.portrait;
    const pick = this.raidPick ??= 'random';
    const rec = raidRecord();
    // Портрет — всё столбиком; ландшафт — босс слева, с кем идти справа
    const w = p ? Math.min(this.W - 64, 560) : Math.min(520, (this.W - 100) / 2);
    const lx = p ? cx : cx - w / 2 - 14, rx = p ? cx : cx + w / 2 + 14;
    // Плитка в два столбца, под ней — про выбранного
    const gap = 12, bw = (w - gap) / 2, h = p ? 68 : 60, top = 166;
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
    this._button('raid-friends', rx, y + 48, 'Позвать друзей', 'комната по коду · до четверых', () => this.createParty(pick),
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
    this._back(() => this.showModes());
    this._scrollable(Math.max(y + t.height, end) + 20);
  }

  _raidStart(seats) { this.start(raidMatch({ boss: this.raidPick, seats })); }
}
