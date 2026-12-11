/**
 * Фоновая музыка: записанные темы (assets/audio/music), а пока они не
 * доехали или не разобрались — синтез WebAudio, как раньше. Звучит в том же
 * аудиоконтексте, что и эффекты (Sfx.js).
 *
 *   import { music, battleTheme } from '../audio/Music.js';
 *   music.play('menu');
 *   music.play(battleTheme('ice'));
 *   music.sting('victory');
 *
 * ЗАПИСЬ. Какой файл на какую тему — MUSIC_FILES и STING_FILES в
 * samples.js; id тем и точки переключения прежние (меню, бой по месту,
 * заставка конца боя). Файл темы качается, только когда тему попросили, и
 * после эффектов (samples.music); разобранный буфер держим один — текущей
 * темы (минута стерео — десятки мегабайт), сжатые байты остаются в памяти у
 * samples, так что вернуться к теме — это разбор, а не новая загрузка.
 * Пока файл первый раз качается, звучит синтез той же темы, и запись
 * сменяет его перекрёстным переходом; уже скачанную тему ждём молча те
 * доли секунды, что идёт разбор. Круг записи — RecTrack (recorded.js).
 *
 * СИНТЕЗ (запасной путь). Тема — это данные: темп, лад, аккорды по тактам,
 * мелодия цифрами ступеней и рисунки баса, аккомпанемента и барабанов.
 * Форма — пять кусков по четыре такта, круг около минуты. Ноты назначаются
 * наперёд по часам контекста: таймер раз в ~0.1 с дописывает то, что
 * должно прозвучать в ближайшие 0.3 с (и проходы записи — тем же таймером).
 *
 * Где что лежит:
 *   samples.js     — таблица файлов и их фоновая загрузка;
 *   recorded.js    — дорожка записи (круг с перекрытием) и заставка;
 *   musicThemes.js — темы синтеза как данные (лад, аккорды, мелодии);
 *   instruments.js — инструменты, барабаны и синтезированные заставки;
 *   musicTrack.js  — разбор темы и дорожка, назначающая ноты;
 *   Music.js       — этот файл: плеер (какая тема, запись или синтез,
 *                    громкость, таймер, сворачивание страницы) и
 *                    battleTheme. Публичный путь импорта — только он.
 * Вызывают MenuScene, GameScene, Hud и AccountDialog (переключатель «Музыка»).
 *
 * Правила поведения:
 *   — до первого жеста не звучит (контекст создаёт и будит sfx);
 *   — общий «звук выкл» (sfx.setMuted) глушит и музыку, а отдельный
 *     переключатель «Музыка» (worms.music.v1) — только её;
 *   — свернули страницу — музыка встаёт, контекст засыпает; вернулись —
 *     тема начинается заново с плавного входа;
 *   — смена темы — перекрёстный переход, без обрыва.
 *
 * Подводные камни:
 *   — шина музыки подключена к ctx.destination мимо sfx.master, громкость
 *     считается вручную: LEVEL × sfx.volume (и 0 при «звук выкл»);
 *   — контекст создаёт sfx, и его слушатель жеста должен быть повешен
 *     раньше нашего: Sfx.js импортируется первым (строка ниже);
 *   — music.theme — id темы и для записи, и для синтеза; что именно звучит,
 *     говорит music.source ('recorded' | 'synth' | null);
 *   — случайность только из Math.random: звук не трогает ГПСЧ симуляции.
 */
import { sfx } from './Sfx.js';
import { THEMES } from './musicThemes.js';
import { STINGS } from './instruments.js';
import { Track, compileTheme } from './musicTrack.js';
import { samples, STING_FILES } from './samples.js';
import { RecTrack, playOnce } from './recorded.js';

const STORE_KEY = 'worms.music.v1';

// Громкость музыки относительно общего регулятора эффектов: заметно тише
// взрывов, иначе после пары боёв её выключат совсем
const LEVEL = 0.3;
const FADE = 1.2;              // перекрёстный переход между темами, с
const LOOKAHEAD = 0.3;         // насколько вперёд назначать ноты, с
const TICK_MS = 90;            // как часто дописывать
const START_LEAD = 0.08;       // первая нота новой темы — чуть позже «сейчас»
// Громкость записи на шине музыки. Файлы выровнены скриптом до −16 LUFS и
// плотнее синтеза: при множителе 1 замер на шине давал −32 дБ RMS против −41
// у синтезированной темы (пики равные, ~0.1). 0.7 — середина: запись слышнее
// прежней темы, но её пик остаётся в разы ниже взрыва (~0.5 на master)
const REC_LEVEL = 0.7;
const STING_LEVEL = 1;

/**
 * Тема боя по месту: вид башни, а без башни — по земле (снега звучат
 * льдом, преисподняя — лавой). Всё прочее — обычная боевая.
 */
export function battleTheme(variant = null, biome = null) {
  if (variant === 'ice' || variant === 'lava' || variant === 'space') return variant;
  if (!variant || variant === 'classic' || variant === 'wind') {
    if (biome === 'snow') return 'ice';
    if (biome === 'hell') return 'lava';
  }
  return 'battle';
}

function loadEnabled() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? JSON.parse(raw)?.on !== false : true;
  } catch {
    return true;
  }
}

class Music {
  constructor() {
    this._enabled = loadEnabled();
    this._want = null;              // какую тему просили (её может быть не слышно)
    this._last = null;              // тема, что играла последней, — по ней тональность заставки
    this.tracks = [];               // звучащие дорожки; последняя — текущая
    this.bus = null;
    this._timer = null;
    this._hidden = false;
    this._hooked = null;            // контекст, на statechange которого подписаны
    this._compiled = new Map();
    this._buf = null;               // запись желаемой темы: { file, buffer, failed }
    this._stings = new Map();       // заставка → разобранный буфер
    this._stingsAsked = false;
    this._sting = null;             // звучащая записанная заставка
    // Общий «звук выкл» и громкость живут в sfx — узнаём о них оттуда
    sfx.watch?.(() => this._sync());
    this.arm();
    this._away = { page: false, tg: false };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange',
        () => this._setAway('page', document.visibilityState === 'hidden'));
    }
    // Telegram сворачивает мини-приложение, не всегда пряча страницу: на
    // это у него свои события (Bot API 8.0). У старых клиентов их нет
    try {
      const tg = globalThis.Telegram?.WebApp;
      tg?.onEvent?.('deactivated', () => this._setAway('tg', true));
      tg?.onEvent?.('activated', () => this._setAway('tg', false));
    } catch { /* старый клиент */ }
  }

  /**
   * Как у sfx: ждём первого жеста. Контекст будит sfx (его слушатель
   * повешен раньше), а мы после жеста только сверяемся с ним. После
   * возврата на страницу iOS иногда не даёт разбудить контекст без
   * касания — тогда ждём жеста снова.
   */
  arm() {
    if (this._armed || typeof window === 'undefined') return;
    this._armed = true;
    const events = ['pointerdown', 'keydown', 'touchstart'];
    const unlock = () => {
      for (const e of events) window.removeEventListener(e, unlock, true);
      this._armed = false;
      sfx.resume();
      this._sync();
    };
    for (const e of events) window.addEventListener(e, unlock, true);
  }

  get enabled() { return this._enabled; }

  /** Тема, что звучит сейчас (null — тишина). Для отладки и тестов. */
  get theme() {
    const t = this.tracks[this.tracks.length - 1];
    return t && t.stopAt === Infinity ? t.theme.id : null;
  }

  /** Что звучит: 'recorded' — запись, 'synth' — синтез, null — тишина. Для отладки и проверок. */
  get source() {
    const t = this.tracks[this.tracks.length - 1];
    if (!t || t.stopAt !== Infinity) return null;
    return t.recorded ? 'recorded' : 'synth';
  }

  /** Тема, которую просили, — даже если её сейчас не слышно (звук выключен). */
  get wanted() { return this._want; }

  setEnabled(on) {
    this._enabled = Boolean(on);
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ on: this._enabled }));
    } catch { /* инкогнито — просто не запоминаем */ }
    this._sync();
    return this._enabled;
  }

  toggle() { return this.setEnabled(!this._enabled); }

  /** Играть тему: та же — продолжается как шла, другая — перекрёстным переходом. */
  play(id) {
    if (!THEMES[id]) return;
    this._want = id;
    this._sync();
  }

  /** Тишина с плавным уходом. */
  stop() {
    this._want = null;
    this._sync();
  }

  /**
   * Заставка конца боя: тема уходит, через delay секунд — короткая
   * мелодия (победа или поражение). Дальше тишина до следующей темы.
   */
  sting(kind, delay = 1.1) {
    const fn = STINGS[kind];
    this._want = null;
    const ctx = this._live();
    if (!ctx) return false;
    this._switch(null, 0.6);
    if (!fn || !this._audible()) return false;
    const root = THEMES[this._last ?? 'battle'].root;
    try {
      const buffer = this._stings.get(kind);
      if (buffer) this._sting = playOnce(ctx, this.bus, buffer, ctx.currentTime + delay, STING_LEVEL);
      else fn(ctx, this.bus, ctx.currentTime + delay, root);
    } catch {
      return false;
    }
    return true;
  }

  // --- внутренности ---

  _audible() { return this._enabled && !sfx.muted; }

  /** Контекст, если в него сейчас можно играть, иначе null. */
  _live() {
    const ctx = sfx.ctx;
    if (!ctx || this._hidden || ctx.state !== 'running') return null;
    this._bus(ctx);
    return ctx;
  }

  _bus(ctx) {
    if (this.bus?.context === ctx) return;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0;
    this.bus.connect(ctx.destination);
  }

  _theme(id) {
    if (!this._compiled.has(id)) this._compiled.set(id, compileTheme(id));
    return this._compiled.get(id);
  }

  /** Привести звучание к желаемому: громкость, тема, таймер. */
  _sync() {
    const ctx = sfx.ctx;
    // Контекст уснул или проснулся (свернули, iOS прервал звук) — узнаем сами
    if (ctx && this._hooked !== ctx && ctx.addEventListener) {
      this._hooked = ctx;
      ctx.addEventListener('statechange', () => this._sync());
    }
    const live = this._live();
    if (!live) { this._halt(); return; }
    const level = this._audible() ? LEVEL * sfx.volume : 0;
    this.bus.gain.setTargetAtTime(level, live.currentTime, 0.08);
    const want = this._audible() ? this._want : null;
    // Запись желаемой темы: готова — играем её; доехала, пока звучал синтез, — сменяем
    const buffer = want ? this._request(want) : null;
    if (!want) this._buf = null;                // тишина — разобранный буфер не держим
    if (this.theme !== want || (buffer && this.source !== 'recorded')) this._switch(want, FADE);
  }

  /**
   * Разобранная запись темы — или null, пока её нет. Первый вызов для темы
   * запускает загрузку и разбор; по готовности — снова _sync.
   */
  _request(id) {
    const file = samples.musicFile(id);
    if (!file) return null;
    if (this._buf?.file === file) return this._buf.buffer;
    const slot = this._buf = { file, buffer: null, failed: false };
    samples.music(file).then((buffer) => {
      if (this._buf !== slot) return;           // пока грузилось, попросили другую тему
      slot.buffer = buffer;
      slot.failed = !buffer;
      if (buffer && id !== 'menu') this._loadStings();
      this._sync();
    }, () => { slot.failed = true; });
    return null;
  }

  /** Заставки конца боя — заранее, как только заиграла боевая тема: в конце ждать некогда. */
  _loadStings() {
    if (this._stingsAsked) return;
    this._stingsAsked = true;
    for (const [kind, file] of Object.entries(STING_FILES)) {
      samples.music(file).then((buffer) => { if (buffer) this._stings.set(kind, buffer); }, () => {});
    }
  }

  _switch(id, fade) {
    const ctx = sfx.ctx;
    for (const t of this.tracks) if (t.stopAt === Infinity) t.fadeOut(fade);
    const slot = id && this._buf?.file === samples.musicFile(id) ? this._buf : null;
    // Файл уже скачан и вот-вот разберётся — ждём молча, синтез на полсекунды не заводим
    const waiting = slot && !slot.buffer && !slot.failed && samples.musicCached(slot.file);
    if (id && !waiting) {
      // Новая тема — недоигравшая заставка прошлого боя уходит
      this._sting?.stop(fade);
      this._sting = null;
      const start = ctx.currentTime + START_LEAD;
      // Первая тема после тишины входит быстрее, при смене — на весь переход
      const busy = this.tracks.some((t) => t.endAt > ctx.currentTime);
      const fadeIn = busy ? fade : 0.6;
      this.tracks.push(slot?.buffer
        ? new RecTrack(ctx, this.bus, id, slot.buffer, start, fadeIn, REC_LEVEL)
        : new Track(ctx, this.bus, this._theme(id), start, fadeIn));
      this._last = id;
    }
    if (this.tracks.length && !this._timer) {
      this._timer = setInterval(() => this._tick(), TICK_MS);
      this._tick();
    }
  }

  _tick() {
    const ctx = sfx.ctx;
    if (!ctx || ctx.state !== 'running') { this._halt(); return; }
    const now = ctx.currentTime;
    for (const t of this.tracks) {
      // Таймер проспал (вкладку душили) — не догоняем пачкой, а идём от «сейчас»
      if (t.next < now - 0.25) t.next = now + 0.05;
      try {
        t.schedule(now + LOOKAHEAD);
      } catch {
        t.stopAt = now;                // сломалась тема — молча гасим её, игра важнее
        t.endAt = now;
      }
    }
    const done = this.tracks.filter((t) => t.endAt <= now);
    if (done.length) {
      for (const t of done) t.destroy();
      this.tracks = this.tracks.filter((t) => !done.includes(t));
    }
    if (!this.tracks.length) this._stopTimer();
  }

  /** Сразу всё в тишину: контекст спит, назначенное потом прозвучало бы залпом. */
  _halt() {
    for (const t of this.tracks) t.destroy();
    this.tracks = [];
    this._sting?.stop(0);
    this._sting = null;
    this._stopTimer();
  }

  _stopTimer() {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  }

  /** Свернули — тишина и спящий контекст (батарея); вернулись — будим и играем заново. */
  _setAway(why, away) {
    const ctx = sfx.ctx;
    this._away[why] = away;
    const was = this._hidden;
    this._hidden = this._away.page || this._away.tg;
    if (was === this._hidden) return;
    if (this._hidden) {
      this._halt();
      if (ctx?.state === 'running') ctx.suspend?.().catch(() => {});
      return;
    }
    if (ctx && ctx.state !== 'running') {
      ctx.resume().catch(() => {});
      // Без жеста iOS может отказать — тогда разбудит первое касание
      this.arm();
    }
    this._sync();
  }
}

/** Синглтон: музыка одна на всю игру и живёт поверх сцен. */
export const music = new Music();
