/**
 * Дорожка записанной музыки: один разобранный файл (AudioBuffer), который
 * играет по кругу. Брат Track из musicTrack.js — у плеера (Music.js) обе
 * дорожки на одно лицо: schedule(until), fadeOut(fade), destroy(), поля
 * next, stopAt, endAt и theme.id.
 *
 * Экспорты: class RecTrack; playOnce(ctx, dest, buffer, at, level) — файл
 * один раз, без круга (заставка конца боя). Вызывает только Music.js.
 *
 * ШОВ КРУГА. Записи — не петли «в ноль»: у темы есть вступление и концовка,
 * а mp3 добавляет в начало тишину кодера. Поэтому круг — не loop=true у
 * источника, а новый источник на каждый проход: следующий стартует за
 * LOOP_FADE секунд до конца предыдущего, один уходит, другой входит.
 * Источники назначаются наперёд тем же таймером плеера, что и ноты синтеза.
 *
 * Подводные камни:
 *   — recorded: true — по нему плеер отличает запись от синтеза той же темы
 *     (запись доехала — синтез сменяется ею перекрёстным переходом);
 *   — буфер минуты музыки весит десятки мегабайт: дорожка держит его, пока
 *     звучит, destroy() отпускает. Не копить дорожки и буферы про запас.
 */

// Перекрытие проходов на шве круга, с
const LOOP_FADE = 1.5;

export class RecTrack {
  /**
   * @param start  время контекста, когда начать
   * @param fadeIn за сколько секунд дорожка выходит на полную громкость
   * @param level  громкость записи относительно шины музыки
   */
  constructor(ctx, dest, id, buffer, start, fadeIn, level = 1) {
    this.ctx = ctx;
    this.theme = { id };
    this.recorded = true;
    this.buffer = buffer;
    this.next = start;
    this.stopAt = Infinity;         // после этого времени новых проходов не назначаем
    this.passes = 0;
    this.sources = new Set();
    // Короткую запись перекрывать на полторы секунды нельзя — шов съел бы её
    this.xfade = Math.min(LOOP_FADE, buffer.duration / 4);
    this.out = ctx.createGain();
    this.out.gain.setValueAtTime(0.0001, ctx.currentTime);
    this.out.gain.linearRampToValueAtTime(level, start + fadeIn);
    this.out.connect(dest);
  }

  /** Назначить проходы, что начинаются раньше until. */
  schedule(until) {
    while (this.next < until && this.next < this.stopAt) {
      this._pass(this.next, this.passes > 0);
      this.passes++;
      this.next += this.buffer.duration - this.xfade;
    }
  }

  /** Один проход записи с t: вход (кроме первого — его ведёт out) и уход на шве. */
  _pass(t, fadeIn) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.buffer;
    const g = ctx.createGain();
    const end = t + this.buffer.duration;
    if (fadeIn) {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(1, t + this.xfade);
    } else {
      g.gain.setValueAtTime(1, t);
    }
    g.gain.setValueAtTime(1, end - this.xfade);
    g.gain.linearRampToValueAtTime(0.0001, end);
    src.connect(g).connect(this.out);
    src.start(Math.max(t, ctx.currentTime));
    const item = { src, g };
    this.sources.add(item);
    src.onended = () => {
      this.sources.delete(item);
      try { g.disconnect(); } catch { /* уже отключено */ }
    };
  }

  /** Плавно увести в тишину; через fade секунд дорожку можно убирать. */
  fadeOut(fade) {
    const now = this.ctx.currentTime;
    const g = this.out.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(Math.max(g.value, 0.0001), now);
    g.linearRampToValueAtTime(0.0001, now + fade);
    this.stopAt = now + fade;
    this.endAt = now + fade + 0.1;
  }

  destroy() {
    for (const { src, g } of this.sources) {
      src.onended = null;
      try { src.stop(); } catch { /* ещё не начался или уже кончился */ }
      try { g.disconnect(); } catch { /* уже отключено */ }
    }
    this.sources.clear();
    try { this.out.disconnect(); } catch { /* уже отключено */ }
    this.buffer = null;
  }
}

/**
 * Сыграть запись один раз (заставка победы или поражения).
 * @returns {{ stop(fade): void }} — увести раньше времени (началась новая тема)
 */
export function playOnce(ctx, dest, buffer, at, level = 1) {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const g = ctx.createGain();
  g.gain.setValueAtTime(level, ctx.currentTime);
  src.connect(g).connect(dest);
  src.start(at);
  let done = false;
  src.onended = () => {
    done = true;
    try { g.disconnect(); } catch { /* уже отключено */ }
  };
  return {
    stop(fade = 0) {
      if (done) return;
      const now = ctx.currentTime;
      try {
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(Math.max(g.gain.value, 0.0001), now);
        g.gain.linearRampToValueAtTime(0.0001, now + fade);
        src.stop(now + fade + 0.02);
      } catch { /* уже кончилась */ }
    },
  };
}
