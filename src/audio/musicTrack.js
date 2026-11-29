/**
 * Дорожка фоновой музыки: разбор темы (compileTheme) и одна звучащая тема
 * со своей громкостью (Track). При смене темы дорожек звучит две: старая
 * затухает, новая разгорается.
 *
 * Экспорты: compileTheme(id) — строки темы из musicThemes.js в готовые к
 * планировщику массивы; class Track — назначает ноты наперёд по часам
 * аудиоконтекста. Вызывает только Music.js.
 *
 * Track ничего не знает о таймере и громкости шины: их держит Music.
 * Время — секунды ctx.currentTime; восьмая (theme.step) — единица шага.
 */
import { SCALES, THEMES, FORM } from './musicThemes.js';
import { freq, filtered, INSTRUMENTS, DRUMS } from './instruments.js';

/** Ступень лада → полутоны от тоники; ступени ниже нуля уходят октавой вниз. */
function degree(scale, d) {
  const oct = Math.floor(d / 7);
  return scale[((d % 7) + 7) % 7] + 12 * oct;
}

/** Мелодия строкой → по восемь клеток на такт: { d — ступень, len — длина в восьмых }. */
function parseBar(str) {
  const cells = str.trim().split(/\s+/);
  const out = new Array(8).fill(null);
  let last = null;
  for (let i = 0; i < 8; i++) {
    const c = cells[i] ?? '.';
    if (c === '-') { if (last) last.len++; continue; }
    if (c === '.') { last = null; continue; }
    last = { d: Number(c), len: 1 };
    out[i] = last;
  }
  return out;
}

const cells = (str) => (str ?? '').trim().split(/\s+/);

/** Разобрать строки темы один раз, чтобы в планировщике только читать. */
export function compileTheme(id) {
  const t = THEMES[id];
  return {
    ...t,
    id,
    scale: SCALES[t.scale],
    step: 60 / t.bpm / 2,                       // восьмая, с
    lead: Object.fromEntries(Object.entries(t.lead).map(([k, bars]) => [k, bars.map(parseBar)])),
    bass: cells(t.bass),
    comp: t.comp && { ...t.comp, pattern: cells(t.comp.pattern) },
    arp: t.arp && { ...t.arp, pattern: cells(t.arp.pattern) },
    drums: Object.fromEntries(Object.entries(t.drums ?? {}).map(([k, v]) => [k, cells(v)])),
  };
}

export class Track {
  /**
   * @param {AudioContext} ctx
   * @param {AudioNode} dest  шина музыки (Music.bus)
   * @param {object} theme  результат compileTheme
   * @param {number} start  время первой восьмой, с
   * @param {number} fadeIn  за сколько секунд разгореться
   */
  constructor(ctx, dest, theme, start, fadeIn) {
    this.ctx = ctx;
    this.theme = theme;
    this.next = start;
    this.stepNo = 0;
    this.stopAt = Infinity;         // после этого времени новых нот не назначаем
    this.out = ctx.createGain();
    this.out.gain.setValueAtTime(0.0001, ctx.currentTime);
    this.out.gain.linearRampToValueAtTime(1, start + fadeIn);
    this.out.connect(dest);
    this.dry = this.out;
    // Мелодия и аккомпанемент идут сюда: без эха это тот же выход, с эхом —
    // ещё и в линию задержки. Бас и барабаны эха не получают — гулко
    this.mel = this.out;
    if (theme.echo) {
      // Эхо через три восьмых, с затухающими повторами под фильтром
      const delay = ctx.createDelay(2);
      delay.delayTime.value = theme.step * 3;
      const fb = ctx.createGain();
      fb.gain.value = 0.32;
      const lp = filtered(ctx, 'lowpass', 2600);
      const send = ctx.createGain();
      send.gain.value = 0.45;
      send.connect(delay).connect(lp).connect(fb).connect(delay);
      lp.connect(this.out);
      this.mel = ctx.createGain();
      this.mel.connect(this.out);
      this.mel.connect(send);
      this._fx = [delay, fb, lp, send, this.mel];
    }
  }

  /** Назначить все восьмые, что начинаются раньше until. */
  schedule(until) {
    while (this.next < until && this.next < this.stopAt) {
      this._step(this.stepNo, this.next);
      this.stepNo++;
      this.next += this.theme.step;
    }
  }

  _step(n, t0) {
    const th = this.theme, ctx = this.ctx;
    const pos = n % 8;
    const bar = Math.floor(n / 8) % (FORM.length * 4);
    const sec = FORM[Math.floor(bar / 4)];
    const inSec = bar % 4;
    const chord = th.prog[sec.p][inSec];
    // Свинг: слабые восьмые чуть запаздывают — походка вразвалочку
    const t = t0 + (pos % 2 ? th.swing * th.step : 0);
    const note = (d, oct = 0) => freq(th.root + degree(th.scale, d) + 12 * oct);

    // Бас
    const b = th.bass[pos];
    if (b && b !== '.') {
      const shift = { R: 0, 3: 2, 5: 4, O: 7, L: -3 }[b] ?? 0;
      INSTRUMENTS[th.bassVoice](ctx, this.dry, t, note(chord + shift, th.bassOct), th.step, th.bassGain);
    }

    // Аккомпанемент
    const c = th.comp;
    if (c?.style === 'pad' && pos === 0) {
      for (const k of [0, 2, 4]) INSTRUMENTS[c.voice](ctx, this.mel, t, note(chord + k, -1), th.step * 8, c.gain);
    } else if (c?.style === 'stab' && c.pattern[pos] === 'x') {
      for (const k of [0, 2, 4]) INSTRUMENTS[c.voice](ctx, this.mel, t, note(chord + k), th.step * 0.6, c.gain);
    } else if (c?.style === 'arp') {
      this._arp(c, pos, t, chord, note);
    }
    if (th.arp) this._arp(th.arp, pos, t, chord, note);

    // Мелодия: на втором проходе A — октавой выше и чуть тише
    if (sec.m) {
      const cell = th.lead[sec.m][inSec][pos];
      if (cell) {
        const up = sec.up ? 1 : 0;
        INSTRUMENTS[th.leadVoice](ctx, this.mel, t, note(cell.d, th.leadOct + up),
          cell.len * th.step, th.leadGain * (up ? 0.75 : 1) * (0.9 + Math.random() * 0.15));
      }
    }

    // Барабаны. В последнем такте круга малый барабан сбивкой — шов не слышен
    const last = bar === FORM.length * 4 - 1;
    for (const [name, pat] of Object.entries(th.drums)) {
      let hit = pat[pos];
      if (last && name === 'snare' && pos >= 4) hit = pos === 7 ? 'x' : 'o';
      if (hit === 'x' || hit === 'o') DRUMS[name](ctx, this.dry, t, hit === 'x' ? 1 : 0.55);
    }
  }

  _arp(a, pos, t, chord, note) {
    const k = a.pattern[pos];
    if (!k || k === '.') return;
    const shift = [0, 2, 4, 7][Number(k)] ?? 0;
    INSTRUMENTS[a.voice](this.ctx, this.mel, t, note(chord + shift, a.oct ?? 0), this.theme.step, a.gain);
  }

  /** Плавно увести в тишину: ноты дописываются ещё fade секунд, потом всё. */
  fadeOut(fade) {
    const now = this.ctx.currentTime;
    const g = this.out.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(Math.max(g.value, 0.0001), now);
    g.linearRampToValueAtTime(0.0001, now + fade);
    this.stopAt = now + fade;
    this.endAt = now + fade + 1.5;          // эхо и хвосты нот
  }

  destroy() {
    try {
      this.out.disconnect();
      for (const n of this._fx ?? []) n.disconnect();
    } catch { /* уже отключено */ }
  }
}
