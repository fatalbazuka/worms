/**
 * Сторис и клипы из боя: кадр решающего удара (_grabHighlight), запись
 * выстрелов (_clipShot) и кнопка «Клип финала» на итоге — бот присылает его в
 * личку (_offerClip, _sendClip), сторис о победе и текст «Башни дня».
 *
 * Кто зовёт: Combat (выстрел, кадр удара), Result (кнопки итога). Без Telegram
 * сторис недоступны (canStory) — тогда кнопки не показываются.
 */
import { plural } from '../../core/nextgoal.js';
import { CFG } from '../../config.js';
import { clipByBot, clipToStory, saveClip, sendClipToChat } from '../../platform/clip.js';
import { canStory, drawStory, fighterFrame, snapshot as frameShot, shareStory } from '../../platform/story.js';
import { telegramConfig } from '../../platform/telegram.js';

export const Share = {
  /** Запомнить кадр боя для сторис. Решающий удар важнее любого «Бабах!». */
  _grabHighlight(decisive) {
    if (!canStory() || (this._highlight && !decisive)) return;
    frameShot(this).then((img) => { if (img && (decisive || !this._highlight)) this._highlight = img; });
  },

  /**
   * Выстрел — пишем на случай, если он последний: свой — всегда, соперника —
   * когда у нас остался один боец (запись грузит телефон, зря не тратим).
   */
  _clipShot() {
    if (!this.clip || this.fastForward) return;
    const own = this.isLocalTeam(this.turn.currentTeam) && !this.botFor(this.turn.currentTeam);
    const left = this.worms.filter((w) => w.alive && w.team === this.myTeamIndex).length;
    if (own || left <= 1) this.clip.start(this.turn.turnNumber);
  },

  /** Итог боя, победа или поражение: кнопка «Клип финала», когда запись дописалась. */
  _offerClip(won) {
    const ui = this.gameOverUi;
    if (!this.clip || !ui || this.match.tutorial) return;
    const clip = this.clip;
    clip.finish().then(() => {
      if (!clip.last || this.gameOverUi !== ui) return;
      const label = clipByBot() ? '🎬 Клип финала — в личку' : '🎬 Скачать клип финала';
      this._clipBtn = this._overButton(0, label, () => this._sendClip(won), 'clip', 182, { w: 300, h: 72, size: 24, variant: 'normal' });
      this._placeClip();
    });
  },

  /** Место кнопки клипа: в портрете — под рядами кнопок, в альбомной — справа от карточки. */
  _placeClip() {
    const b = this._clipBtn;
    if (!b?.active) return;
    const W = CFG.VIEW_W, H = CFG.VIEW_H, portrait = H > W;
    const w = portrait ? 420 : Math.min(300, W / 2 - 332 - 24 - (CFG.CORNER || 0));
    const x = portrait ? W / 2 : W / 2 + 332 + 12 + w / 2;
    const y = H / 2 + 118 + (portrait ? 182 : 4);
    b.setPosition(x, y).setDisplaySize(w, 72);
    b.label.setPosition(x, y).setScale(1);
    if (b.label.width > w - 24) b.label.setScale((w - 24) / b.label.width);
    Object.assign(this.overButtons.clip, { x, y });
  },

  /** Нажали «Клип финала»: бот присылает его в личку; на сайте — файлом. */
  async _sendClip(won) {
    const clip = this.clip?.last, b = this._clipBtn;
    if (!clip || this._clipBusy || this._clipSent === clip) return;
    const say = (t) => { if (b?.active) { b.label.setText(t); this._placeClip(); } };
    this._clipBusy = true;
    say('отправляю клип…');
    const r = clipByBot() ? await sendClipToChat(clip, won) : (await saveClip(clip)).ok ? 'saved' : 'fail';
    this._clipBusy = false;
    if (r === 'ok') { this._clipSent = clip; say('✅ Клип уже в чате с ботом'); }
    else if (r === 'saved') say('✅ Клип сохранён');
    else if (r === 'closed') say('Разреши боту писать и нажми ещё раз');
    else say('Не вышло — нажми ещё раз');
  },

  /** Карточка победы — в сторис Telegram, со ссылкой-рефералкой. */
  async _shareStory(sub) {
    // Клип финала живее картинки: он и идёт в сторис, если записался и Telegram его взял
    if (this.clip?.last) {
      sub?.setText('готовлю сторис…');
      if (await clipToStory(this.clip.last) === 'ok') { sub?.setText('клип в сторис — осталось опубликовать'); return; }
    }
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
