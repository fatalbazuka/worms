/**
 * Инструменты фоновой музыки: как звучит одна нота, удар барабана и
 * заставка конца боя. Всё синтезируется в WebAudio, файлов нет.
 *
 * Экспорты:
 *   INSTRUMENTS — мелодические голоса тем (ключи — leadVoice, bassVoice,
 *                 comp.voice, arp.voice в musicThemes.js);
 *   DRUMS       — kick, snare, hat;
 *   STINGS      — заставки victory и defeat (music.sting);
 *   freq, filtered — кирпичики, их берёт и musicTrack.js.
 * Вызывают musicTrack.js (Track) и Music.js (STINGS).
 *
 * Подводные камни:
 *   — «голос» здесь — инструмент. Рецепты эффектов живут в Sfx.js (SOUNDS),
 *     записанная речь смайликов — в Voice.js;
 *   — случайность только из Math.random (разброс шума): звук у клиентов
 *     разный и не должен трогать зерновой ГПСЧ симуляции (src/core/rng.js);
 *   — шум и огибающая похожи на Sfx.js, но не те же: буфер 0.5 с, старт со
 *     случайного места до 0.4 с, огибающая кончается в t + attack + dur.
 *     Не сливать с Sfx без сверки на слух.
 */

/** Номер MIDI-ноты → частота, Гц (ля первой октавы, 69, — 440). */
export const freq = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** Огибающая: быстрая атака, экспоненциальный спад. Ноль в exponentialRamp запрещён. */
function env(ctx, t, peak, attack, dur) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + dur);
  return g;
}

/** Осциллятор, уже запущенный в t и остановленный в stop; detune — в центах. */
function osc(ctx, type, f, t, stop, detune = 0) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (detune) o.detune.setValueAtTime(detune, t);
  o.start(t);
  o.stop(stop);
  return o;
}

// ---------------------------------------------------------------------------
// Инструменты. Каждый — (ctx, out, t, f, dur, gain): одна нота частоты f,
// начинается в t и звучит примерно dur секунд.
// ---------------------------------------------------------------------------

export const INSTRUMENTS = {
  /** Маримба: чистый тон и короткий звонкий обертон сверху — деревянный «тук». */
  marimba(ctx, out, t, f, dur, gain) {
    const d = Math.min(0.5, dur + 0.15);
    osc(ctx, 'sine', f, t, t + d + 0.05).connect(env(ctx, t, gain, 0.004, d)).connect(out);
    osc(ctx, 'sine', f * 4, t, t + 0.1).connect(env(ctx, t, gain * 0.25, 0.002, 0.05)).connect(out);
  },

  /** Щипок: треугольник с быстрым спадом — укулеле или пиццикато. */
  pluck(ctx, out, t, f, dur, gain) {
    const d = Math.min(0.35, dur + 0.08);
    osc(ctx, 'triangle', f, t, t + d + 0.05).connect(env(ctx, t, gain, 0.004, d)).connect(out);
  },

  /** Квадрат через мягкий фильтр — «восьмибитная» дудочка, без резкости. */
  square(ctx, out, t, f, dur, gain) {
    const d = dur * 0.9 + 0.05;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(f * 5, 4200), t);
    osc(ctx, 'square', f, t, t + d + 0.05).connect(lp).connect(env(ctx, t, gain, 0.006, d)).connect(out);
  },

  /** Колокольчик: основной тон и негармонический обертон, долгий хвост. */
  bell(ctx, out, t, f, dur, gain) {
    const d = Math.max(0.9, dur * 1.5);
    osc(ctx, 'sine', f, t, t + d + 0.05).connect(env(ctx, t, gain, 0.003, d)).connect(out);
    osc(ctx, 'sine', f * 2.76, t, t + d * 0.4).connect(env(ctx, t, gain * 0.22, 0.002, d * 0.35)).connect(out);
  },

  /** Стекло: тихий колокольчик для арпеджио — короче и без обертона. */
  glass(ctx, out, t, f, dur, gain) {
    const d = 0.6;
    osc(ctx, 'sine', f, t, t + d + 0.05).connect(env(ctx, t, gain, 0.003, d)).connect(out);
  },

  /** Пиликалка: короткий квадрат высоко, для космического арпеджио. */
  blip(ctx, out, t, f, dur, gain) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2400, t);
    osc(ctx, 'square', f, t, t + 0.2).connect(lp).connect(env(ctx, t, gain, 0.003, 0.14)).connect(out);
  },

  /** Бас: треугольник, держится почти всю длину ноты. */
  bass(ctx, out, t, f, dur, gain) {
    const d = dur * 0.9 + 0.08;
    osc(ctx, 'triangle', f, t, t + d + 0.05).connect(env(ctx, t, gain, 0.006, d)).connect(out);
  },

  /** Саб: чистый синус — мягкий низ, когда басу не надо прыгать. */
  sub(ctx, out, t, f, dur, gain) {
    const d = dur + 0.2;
    osc(ctx, 'sine', f, t, t + d + 0.05).connect(env(ctx, t, gain, 0.02, d)).connect(out);
  },

  /** Туба: пила через фильтр, который чуть приоткрывается на атаке — «пум». */
  tuba(ctx, out, t, f, dur, gain) {
    const d = Math.min(0.32, dur * 0.8 + 0.05);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 2;
    lp.frequency.setValueAtTime(f * 6, t);
    lp.frequency.exponentialRampToValueAtTime(f * 2, t + d);
    osc(ctx, 'sawtooth', f, t, t + d + 0.05).connect(lp).connect(env(ctx, t, gain, 0.01, d)).connect(out);
  },

  /** Пад: две слегка расстроенные пилы под фильтром, медленный вход и выход. */
  pad(ctx, out, t, f, dur, gain) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, t);
    const g = ctx.createGain();
    const end = t + dur;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.5, dur * 0.3));
    g.gain.setValueAtTime(gain, end - 0.2);
    g.gain.linearRampToValueAtTime(0.0001, end + 0.4);
    lp.connect(g).connect(out);
    osc(ctx, 'sawtooth', f, t, end + 0.45, -7).connect(lp);
    osc(ctx, 'sawtooth', f, t, end + 0.45, 7).connect(lp);
  },
};

// Шум для барабанов — одна полсекунды на контекст, стартуем со случайного места
const NOISE = new WeakMap();
function noise(ctx, t, dur) {
  let buf = NOISE.get(ctx);
  if (!buf) {
    buf = ctx.createBuffer(1, Math.round(ctx.sampleRate / 2), ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    NOISE.set(ctx, buf);
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.start(t, Math.random() * 0.4);
  src.stop(t + dur + 0.02);
  return src;
}

/** Фильтр с постоянными срезом и добротностью. */
export function filtered(ctx, type, f, q = 1) {
  const bq = ctx.createBiquadFilter();
  bq.type = type;
  bq.frequency.value = f;
  bq.Q.value = q;
  return bq;
}

/** Барабаны: (ctx, out, t, gain); gain 1 — удар «x», 0.55 — тихий «o». */
export const DRUMS = {
  /** Бочка: синус, скользящий вниз, — мягкий «бум», не клубный удар. */
  kick(ctx, out, t, gain) {
    const o = osc(ctx, 'sine', 140, t, t + 0.22);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.16);
    o.connect(env(ctx, t, gain * 0.32, 0.003, 0.18)).connect(out);
  },
  /** Малый: шум в полосе и короткий тон — сухой «тщ». */
  snare(ctx, out, t, gain) {
    noise(ctx, t, 0.14).connect(filtered(ctx, 'bandpass', 1800, 0.7))
      .connect(env(ctx, t, gain * 0.13, 0.002, 0.12)).connect(out);
    osc(ctx, 'triangle', 190, t, t + 0.08).connect(env(ctx, t, gain * 0.06, 0.002, 0.06)).connect(out);
  },
  /** Хэт: верх шума, очень коротко. */
  hat(ctx, out, t, gain) {
    noise(ctx, t, 0.05).connect(filtered(ctx, 'highpass', 7000))
      .connect(env(ctx, t, gain * 0.05, 0.001, 0.035)).connect(out);
  },
};

// ---------------------------------------------------------------------------
// Короткие заставки на конец боя — в ладу последней темы.
// Каждая — (ctx, out, t, root): root — тоника темы, номер MIDI-ноты.
// ---------------------------------------------------------------------------

export const STINGS = {
  /** Победа: взлёт по трезвучию шестнадцатыми и звонкий мажорный аккорд с бочкой. */
  victory(ctx, out, t, root) {
    const s = 0.085;
    [0, 4, 7, 12, 16].forEach((k, i) => INSTRUMENTS.square(ctx, out, t + i * s, freq(root + 12 + k), s, 0.1));
    const hit = t + 5 * s;
    for (const k of [0, 4, 7, 12]) INSTRUMENTS.bell(ctx, out, hit, freq(root + 12 + k), 1.2, 0.07);
    INSTRUMENTS.bass(ctx, out, hit, freq(root - 12), 0.8, 0.22);
    DRUMS.kick(ctx, out, hit, 1);
    DRUMS.snare(ctx, out, hit, 0.8);
  },

  /** Поражение: мультяшное «ва-ва-ва-ваа» — пила вниз по полутонам, последняя дрожит. */
  defeat(ctx, out, t, root) {
    const notes = [7, 6, 5, 4];
    notes.forEach((k, i) => {
      const at = t + i * 0.36;
      const lastOne = i === notes.length - 1;
      const dur = lastOne ? 1.1 : 0.3;
      const f = freq(root + k);
      const o = osc(ctx, 'sawtooth', f, at, at + dur + 0.1);
      if (lastOne) {
        // Вибрато и проседание в конце — «ну вот…»
        const lfo = osc(ctx, 'sine', 6, at, at + dur + 0.1);
        const depth = ctx.createGain();
        depth.gain.value = f * 0.025;
        lfo.connect(depth).connect(o.frequency);
        o.frequency.setValueAtTime(f, at + dur * 0.5);
        o.frequency.exponentialRampToValueAtTime(f * 0.9, at + dur);
      }
      // Фильтр раскрывается и закрывается на каждой ноте — «уа» сурдины
      const lp = filtered(ctx, 'lowpass', 400, 3);
      lp.frequency.setValueAtTime(350, at);
      lp.frequency.exponentialRampToValueAtTime(1400, at + 0.08);
      lp.frequency.exponentialRampToValueAtTime(500, at + dur);
      o.connect(lp).connect(env(ctx, at, 0.13, 0.03, dur)).connect(out);
    });
  },
};
