/**
 * Записанный звук: какие файлы assets/audio на какой звук игры ложатся и
 * как они догружаются фоном.
 *
 * Экспорты:
 *   SFX_SAMPLES — имя звука игры (то, что передают в sfx.play) → запись:
 *                 { file, gain, rate, jitter, gap, synth, vary };
 *   MUSIC_FILES — тема музыки (id из musicThemes.js) → варианты файлов;
 *   STING_FILES — заставка конца боя → файл;
 *   samples     — загрузчик: samples.get(file) отдаёт готовый AudioBuffer
 *                 эффекта или undefined, samples.music(file) — Promise
 *                 буфера музыки (null, если не вышло).
 * Вызывают Sfx.js (эффекты, attach) и Music.js (музыка).
 *
 * КАК ГРУЗИТСЯ. Ничего из этого не нужно, чтобы показать меню или начать
 * бой: пока записи нет, звучит прежний синтез (Sfx.js SOUNDS, темы
 * musicThemes.js) — он же запасной путь, если файл не доехал или не
 * разобрался. Загрузка начинается только после всей картинки — меню
 * показано и боевая графика догружена (core/assets.js watchBattleAssets,
 * тот же сигнал, которого ждёт GameScene.preload): сначала эффекты, по
 * PARALLEL за раз, в порядке таблицы (частые — первыми), потом музыка —
 * и только та, которую уже попросили (Music.js). Разбор (decodeAudioData)
 * идёт через общий AudioContext из Sfx.js; до первого жеста контекста
 * нет — скачанные байты ждут его в памяти (attach зовёт Sfx._context).
 *
 * Подводные камни:
 *   — в поле file — имя сырого эффекта из assets/raw/audio/sfx/manifest.json.
 *     tools/build_audio.py собирает ровно те эффекты, чьи имена встречаются
 *     в этом файле строкой в кавычках. Добавил строку — перезапусти скрипт;
 *   — synth — рецепт из SOUNDS, который звучит, пока записи нет. У новых
 *     имён (без своего рецепта) он обязателен, иначе до загрузки — тишина
 *     (для 'snow', 'gust', 'gravity' так и задумано: раньше звука не было);
 *   — gain подобран по уровням синтеза: файлы выровнены скриптом до пика
 *     −1 дБ, и без множителя щелчок кнопки звучал бы громче взрыва;
 *   — музыка хранится в памяти сжатой (байты), а не разобранной: минута
 *     музыки — это ~12 МБ отсчётов, держать все темы сразу телефону тяжело.
 *     Разобранный буфер живёт у Music.js, пока тема звучит;
 *   — случайность (jitter) — Math.random: звук не трогает ГПСЧ симуляции.
 */
import { assetUrl, watchBattleAssets } from '../core/assets.js';

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/**
 * Звук игры → запись.
 *   file   — assets/audio/sfx/<file>.mp3;
 *   gain   — громкость относительно общего регулятора;
 *   rate   — скорость (и высота) воспроизведения, 1 — как записано;
 *   jitter — случайный разброс скорости ±доля, чтобы повторы не были близнецами;
 *   gap    — не чаще, чем раз в столько мс (по умолчанию — общий порог Sfx.js);
 *   synth  — рецепт SOUNDS на время, пока записи нет (по умолчанию — то же имя);
 *   vary(opts) — поправки к записи по параметрам вызова (радиус взрыва).
 * Порядок строк — порядок загрузки: сверху то, что звучит чаще.
 */
export const SFX_SAMPLES = {
  // --- прежние имена: запись вместо синтеза ---
  select: { file: 'ui_click', gain: 0.4 },
  explosion: {
    file: 'explosion_big', gain: 0.9, jitter: 0.04,
    // Радиус: мелкий взрыв — короткий хлопок, крупный бьёт ниже и громче
    vary(opts) {
      const r = clamp(Number(opts?.radius) || 40, 10, 90);
      if (r < 30) return { file: 'explosion_small', rate: 0.9, gain: 0.8 };
      return { rate: clamp(1.25 - (r - 30) / 150, 0.85, 1.25), gain: 0.7 + r / 300 };
    },
  },
  smallExplosion: { file: 'explosion_small', gain: 0.6, jitter: 0.1 },
  shot: { file: 'shotgun_blast', gain: 0.7, jitter: 0.04 },
  launch: { file: 'bazooka_launch', gain: 0.75, jitter: 0.04 },
  jump: { file: 'jump_boing', gain: 0.4, jitter: 0.06 },
  thunk: { file: 'fall_thud', gain: 0.6, jitter: 0.08 },
  turnStart: { file: 'turn_start', gain: 0.5 },
  tick: { file: 'timer_tick', gain: 0.45 },
  pickup: { file: 'crate_pickup', gain: 0.5 },
  splash: { file: 'water_splash', gain: 0.75, jitter: 0.05 },
  crateDrop: { file: 'crate_land', gain: 0.6 },
  punch: { file: 'punch_hit', gain: 0.8, jitter: 0.05 },
  boing: { file: 'jump_boing', gain: 0.5, rate: 0.82 },
  choir: { file: 'holy_choir', gain: 0.6 },
  fuse: { file: 'dynamite_fuse', gain: 0.5 },
  whistle: { file: 'airstrike_whistle', gain: 0.5 },
  zap: { file: 'laser_beam', gain: 0.5 },
  whirl: { file: 'twister_wind', gain: 0.6 },
  rumble: { file: 'ground_crumble', gain: 0.8 },
  sizzle: { file: 'fire_crackle', gain: 0.5, gap: 250 },
  achievement: { file: 'achievement', gain: 0.55 },
  toss: { file: 'throw_whoosh', gain: 0.45, jitter: 0.08 },
  plop: { file: 'plunger_pop', gain: 0.6, jitter: 0.05 },
  blub: { file: 'bubble_blow', gain: 0.55, jitter: 0.06 },
  pop: { file: 'bubble_pop', gain: 0.5, jitter: 0.08 },

  // --- новые имена: звук своего ствола или события; synth — прежний звук ---
  teleport: { file: 'teleport', gain: 0.55, synth: 'pickup' },
  batHit: { file: 'bat_hit', gain: 0.75, synth: 'swing' },
  boomerang: { file: 'boomerang_whirl', gain: 0.55, synth: 'swing' },
  bees: { file: 'bees_swarm', gain: 0.55, synth: 'toss' },
  drill: { file: 'drill', gain: 0.5, synth: 'toss' },
  sheep: { file: 'sheep_baa', gain: 0.6, synth: 'toss' },
  magnet: { file: 'magnet_zap', gain: 0.5, synth: 'toss' },
  gas: { file: 'gas_hiss', gain: 0.5, synth: 'toss' },
  ghost: { file: 'ghost_whoosh', gain: 0.55, synth: 'shot' },
  iceFreeze: { file: 'ice_freeze', gain: 0.6, synth: 'pop', gap: 200 },
  chainZap: { file: 'tesla_chain', gain: 0.55, synth: 'zap', gap: 400 },
  bite: { file: 'vampire_bite', gain: 0.6, synth: 'blub', gap: 300 },
  curse: { file: 'voodoo_curse', gain: 0.6, synth: 'pickup', gap: 300 },
  beacon: { file: 'beacon_beep', gain: 0.45, synth: 'whistle' },
  dirt: { file: 'dirt_thud', gain: 0.7, synth: 'thunk' },
  snow: { file: 'snow_impact', gain: 0.7, synth: null },
  thunder: { file: 'thunder_strike', gain: 0.9, synth: 'explosion' },
  gust: { file: 'wind_gust', gain: 0.6, synth: null },
  gravity: { file: 'gravity_shift', gain: 0.55, synth: null },
  coin: { file: 'coin', gain: 0.45, synth: 'pickup' },
  chest: { file: 'chest_open', gain: 0.6, synth: 'pickup' },
  bounce: { file: 'grenade_bounce', gain: 0.6, synth: 'thunk', jitter: 0.08, gap: 60 },
  mineBeep: { file: 'mine_beep', gain: 0.5, synth: 'tick' },
  iceBreak: { file: 'ice_shatter', gain: 0.6, synth: 'pop' },
  heal: { file: 'spring_heal', gain: 0.55, synth: 'pickup' },
  meteor: { file: 'meteor_impact', gain: 0.45, synth: 'explosion', gap: 250 },
  skyStrike: { file: 'sky_strike', gain: 0.5, synth: 'whistle' },
  creak: { file: 'island_creak', gain: 0.7, synth: 'rumble' },
  levelUp: { file: 'level_up', gain: 0.6, synth: 'achievement' },
  // выстрел своего ствола (sound в weapons/defs)
  grenade: { file: 'grenade_throw', gain: 0.5, synth: 'toss', jitter: 0.04 },
  cluster: { file: 'cluster_throw', gain: 0.55, synth: 'toss', jitter: 0.04 },
  mortar: { file: 'mortar_launch', gain: 0.75, synth: 'launch', jitter: 0.04 },
  homing: { file: 'homing_launch', gain: 0.65, synth: 'launch' },
  spring: { file: 'spring_twang', gain: 0.55, synth: 'twang' },
  uppercut: { file: 'uppercut_swing', gain: 0.6, synth: 'swing' },
  icicle: { file: 'icicle_throw', gain: 0.55, synth: 'toss' },
  dirtToss: { file: 'dirt_toss', gain: 0.6, synth: 'toss' },
  snowRoll: { file: 'snow_roll', gain: 0.6, synth: 'toss' },
  // удар о землю (landSound) и работа ствола
  mineArm: { file: 'mine_arm', gain: 0.6, synth: 'thunk' },
  clang: { file: 'weight_clang', gain: 0.8, synth: 'thunk', jitter: 0.04 },
  splat: { file: 'sticky_splat', gain: 0.65, synth: 'thunk', jitter: 0.08 },
  statue: { file: 'statue_slam', gain: 0.8, synth: 'thunk', jitter: 0.05 },
  quake: { file: 'quake_slam', gain: 0.8, synth: 'rumble', jitter: 0.06 },
  dig: { file: 'mole_dig', gain: 0.6, synth: 'rumble', gap: 300 },
  flame: { file: 'pepper_flame', gain: 0.6, synth: 'sizzle', gap: 200 },
  swap: { file: 'swap_zip', gain: 0.6, synth: 'teleport', gap: 200 },
  digIn: { file: 'dig_in', gain: 0.6, synth: 'thunk' },
};

/**
 * Тема музыки → файлы assets/audio/music/<имя>.mp3 (варианты одной темы:
 * на запуск игры берётся один, случайно). id — те же, что в musicThemes.js:
 * точки переключения в игре прежние. Набор записан один на все места боя,
 * поэтому лёд и космос делят вторую боевую тему, а лава — тревожную.
 */
export const MUSIC_FILES = {
  menu: ['menu_1', 'menu_2'],
  battle: ['battle_1', 'battle_2'],
  ice: ['battle_b_1', 'battle_b_2'],
  space: ['battle_b_1', 'battle_b_2'],
  lava: ['tense_1', 'tense_2'],
};

/** Заставка конца боя (music.sting) → файл. */
export const STING_FILES = { victory: 'victory', defeat: 'defeat' };

const PARALLEL = 3;            // столько файлов эффектов качается разом

class Samples {
  constructor() {
    this.buffers = new Map();     // файл эффекта → AudioBuffer
    this.failed = new Set();      // что не загрузилось или не разобралось
    this.ctx = null;
    this._raw = new Map();        // скачанные байты эффектов, ждущие контекста
    this._music = new Map();      // файл музыки → Promise<ArrayBuffer|null>
    this._pick = new Map();       // список вариантов → выбранный на этот запуск
    this._started = false;
    this._go = null;
    /** Сигнал «картинки догружены, можно качать звук». */
    this.gate = new Promise((ok) => { this._go = ok; });
    /** Все эффекты скачаны (или отвалились) — очередь за музыкой. */
    this.sfxDone = this.gate.then(() => this._loadSfx());
    try {
      watchBattleAssets((b) => { if (b.ready) this.start(); });
    } catch { /* без сигнала звук останется синтезированным */ }
  }

  /** Начать фоновую загрузку (зовётся сам, когда догружена боевая графика). */
  start() {
    if (this._started) return;
    this._started = true;
    this._go();
  }

  /** Готовый буфер эффекта по имени файла — или undefined. */
  get(file) { return this.buffers.get(file); }

  /** Контекст появился (первый жест): разобрать всё, что уже скачано. */
  attach(ctx) {
    if (!ctx || this.ctx === ctx) return;
    this.ctx = ctx;
    for (const [file, data] of [...this._raw]) {
      this._raw.delete(file);
      this._decode(data).then(
        (buf) => this.buffers.set(file, buf),
        () => this.failed.add(file),
      );
    }
  }

  /** Вариант темы на этот запуск: один и тот же, чтобы не качать оба. */
  musicFile(theme) {
    const list = MUSIC_FILES[theme];
    if (!list) return null;
    // Ключ — сам список: темы с общими файлами (лёд и космос) берут один вариант
    const key = list.join();
    if (!this._pick.has(key)) this._pick.set(key, list[Math.floor(Math.random() * list.length)]);
    return this._pick.get(key);
  }

  /** Музыка уже скачана (байты в памяти)? Тогда её разбор — доли секунды. */
  musicCached(file) { return this._music.get(file)?.done === true; }

  /**
   * Разобранный буфер музыки. Байты качаются один раз (после эффектов) и
   * остаются в памяти сжатыми; разбор — на каждый вызов заново (см. шапку).
   * @returns {Promise<AudioBuffer|null>}
   */
  async music(file) {
    if (!this._music.has(file)) {
      const p = this.sfxDone.then(() => this._fetch(`assets/audio/music/${file}.mp3`, 90000)).then(
        (data) => { p.done = true; return data; },
        // Не скачалось — забываем попытку: следующая просьба о теме попробует снова
        () => { this.failed.add(file); this._music.delete(file); return null; },
      );
      this._music.set(file, p);
    }
    const data = await this._music.get(file);
    if (!data || !this.ctx) return null;
    try {
      // decodeAudioData забирает переданный буфер себе — отдаём копию
      return await this._decode(data.slice(0));
    } catch {
      this.failed.add(file);
      return null;
    }
  }

  // --- внутренности ---

  /** Скачать файл; зависший запрос обрываем — за ним ждёт вся очередь. */
  async _fetch(path, timeoutMs = 20000) {
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ac && setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetch(assetUrl(path), ac ? { signal: ac.signal } : undefined);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.arrayBuffer();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  _decode(data) {
    const ctx = this.ctx;
    // Старый Safari знает только форму с колбэками
    return new Promise((ok, fail) => {
      const p = ctx.decodeAudioData(data, ok, fail);
      if (p?.then) p.then(ok, fail);
    });
  }

  async _loadSfx() {
    if (typeof fetch === 'undefined') return;
    const files = [];
    const add = (f) => { if (f && !files.includes(f)) files.push(f); };
    for (const s of Object.values(SFX_SAMPLES)) add(s.file);
    add('explosion_small');                     // вариант взрыва из vary
    let next = 0;
    const worker = async () => {
      while (next < files.length) {
        const file = files[next++];
        try {
          const data = await this._fetch(`assets/audio/sfx/${file}.mp3`);
          if (this.ctx) this.buffers.set(file, await this._decode(data));
          else this._raw.set(file, data);
        } catch {
          this.failed.add(file);                // без этой записи — останется синтез
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
  }
}

/** Синглтон: записи одни на всю игру. */
export const samples = new Samples();
