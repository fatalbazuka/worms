/**
 * Сторис и клипы из боя: кадр решающего удара (_grabHighlight), меню
 * клипа (в сторис Telegram или сохранить), карточка победы для сторис и
 * текст «Башни дня» для пересылки.
 *
 * Кто зовёт: Combat (кадр удара), Result (кнопки итога). Без Telegram
 * сторис недоступны (canStory) — тогда кнопки не показываются.
 */
import { plural } from '../../core/nextgoal.js';
import { clipToStory, saveClip } from '../../platform/clip.js';
import { canStory, drawStory, fighterFrame, snapshot as frameShot, shareStory } from '../../platform/story.js';
import { telegramConfig } from '../../platform/telegram.js';

export const Share = {
  /** Запомнить кадр боя для сторис. Решающий удар важнее любого «Бабах!». */
  _grabHighlight(decisive) {
    if (!canStory() || (this._highlight && !decisive)) return;
    frameShot(this).then((img) => { if (img && (decisive || !this._highlight)) this._highlight = img; });
  },

  /** Клип: в сторис (если MP4 и Telegram умеет), иначе — сохранить. */
  async _clipMenu(sub) {
    const best = this.clip?.best;
    if (!best) return;
    sub?.setText('загружаю клип…');
    if (canStory()) {
      const r = await clipToStory(best);
      if (r === 'ok') { sub?.setText('клип в сторис — осталось опубликовать'); return; }
    }
    const r = await saveClip(best);
    sub?.setText(r.ok ? 'клип сохранён — выкладывай в TikTok, Reels или Shorts' : 'не вышло загрузить клип — попробуй ещё раз');
  },

  /** Карточка победы — в сторис Telegram, со ссылкой-рефералкой. */
  async _shareStory(sub) {
    const mine = this.worms.find((w) => w.team === this.myTeamIndex) ?? this.worms[0];
    const st = this.battleStats;
    const lines = [];
    if (this.match.mode === 'daily') lines.push(`Башня дня взята за ${this.myTurns} ${plural(this.myTurns, ['ход', 'хода', 'ходов'])}`);
    if (this.match.mode === 'daily' && this._daily?.place) lines.push(`${this._daily.place}-е место из ${this._daily.players}`);
    else lines.push(`Урон за бой: ${st.damage}${st.kills ? ` · добито: ${st.kills}` : ''}`);
    lines.push(`Ходов: ${this.turn.turnNumber}`);
    const bot = telegramConfig().bot;
    const card = drawStory({
      shot: this._highlight ?? null,
      fighter: mine ? fighterFrame(this, mine.sheet, 13) : null,
      title: 'ПОБЕДА!',
      lines,
      cta: 'Сыграй со мной!',
      handle: bot ? `@${bot}` : '',
    });
    sub?.setText('готовлю сторис…');
    const r = await shareStory(card, { text: 'Победа в Smiles 💥 Сыграй со мной!', button: 'Играть' });
    if (r === 'upload') sub?.setText('не вышло загрузить картинку — попробуй ещё раз');
    else if (r === 'ok') sub?.setText('сторис готова — осталось опубликовать');
  },

  /** Текст «Поделиться» после «Башни дня». */
  _dailyShareText() {
    const d = this._daily;
    if (!d?.won) return 'Попробуй «Башню дня» в Smiles — одна башня на всех, кто быстрее?';
    const place = d.place ? `, ${d.place}-е место из ${d.players}` : '';
    return `Башня дня: ${d.turns}${place} 💥 Побьёшь?`;
  },
};
