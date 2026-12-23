/**
 * Сцена 'Boot': загрузка картинок, эмодзи (SVG) и спрайтшитов, анимации,
 * потом старт Menu — или сразу Game, если открыли по ссылке на комнату
 * (?room= или startapp=КОД, platform/telegram.js startRoom).
 *
 * ДВА ЗАХОДА. До меню грузится только то, что рисует меню (assets.js
 * forMenu: UI-кит, эмодзи, задник, обычный смайлик) и надетый скин.
 * Остальные скины и портреты боссов — первыми в фоне (forMenuLate, событие
 * 'worms-skins'), следом боевое (земля, фоны мест, оружие, снаряды, эффекты) догружается
 * фоном, уже при показанном меню: Boot на это время остаётся запущенной,
 * но невидимой, а в конце сама выключается. Бой (GameScene.preload) ждёт
 * эту догрузку — экран «Загрузка…», если игрок нажал «в бой» раньше.
 * Вход прямо в комнату грузит всё сразу, как раньше: бою нужно всё.
 *
 * Отсутствие любого файла не ломает игру: ключ попадает в общий Set
 * missing (core/assets.js), и вместо спрайта рисуется плейсхолдер. Что не
 * догрузилось, грузится ещё до двух раз с паузой 0.7 и 1.5 с (в каждом
 * заходе, RETRY_DELAYS); не догрузились даже так бойцы — экран с причиной
 * и кнопками «Повторить» и «играть без них».
 *
 * Размеры кадров спрайтшитов берутся из sprite-meta.js, который
 * генерирует tools/build_assets.py вместе с самими картинками.
 *
 * Подводные камни: create() вызывается повторно (после догрузки и по
 * «играть без них») — счётчик tries и флаги shownFail, started не дают
 * зациклиться; анимации листа создаются, только когда лист загружен
 * (_makeAnims зовётся после каждого захода); этап журнала запуска
 * 'boot_scene' — из server/bootlog.mjs STAGES.
 */
import { IMAGES, SHEETS, EMOJI, assetUrl, meta, missing, forMenu, forMenuLate, reportBattleAssets } from '../core/assets.js';
import { onlineMatch } from '../core/match.js';
import { startRoom } from '../platform/telegram.js';
import { equippedSkin } from '../platform/skins.js';

// Шрифт экрана загрузки. Не UI.fontFamily: там запасной "Trebuchet MS", и
// без приехавшего «Worms UI» экран загрузки выглядел бы иначе, чем всегда
const FONT = '"Worms UI", system-ui, sans-serif';

// Паузы перед повторами недогруженного: обрыв на плохой сети часто
// длится долю секунды, повтор сразу же попадал в тот же обрыв
const RETRY_DELAYS = [700, 1500];

/** Все ключи манифеста по порядку: картинки, эмодзи, листы (с размерами кадра). */
function manifestKeys() {
  const keys = [...Object.keys(IMAGES), ...EMOJI.map((name) => `emoji_${name}`)];
  for (const key of Object.keys(SHEETS)) {
    if (!meta(key)) { console.warn(`[assets] нет размеров кадра для ${key}`); continue; }
    keys.push(key);
  }
  return keys;
}

export default class BootScene extends Phaser.Scene {
  constructor() { super('Boot'); }

  /** Поставить файл в очередь загрузчика по его ключу: картинка, эмодзи или лист. */
  _queue(key) {
    if (IMAGES[key]) {
      this.load.image(key, assetUrl(IMAGES[key]));
    } else if (key.startsWith('emoji_')) {
      this.load.svg(key, assetUrl(`assets/emoji/${key.slice(6)}.svg`), { width: 128, height: 128 });
    } else if (SHEETS[key] && meta(key)) {
      const m = meta(key);
      this.load.spritesheet(key, assetUrl(`assets/${SHEETS[key].file ?? key}.png`), { frameWidth: m.frameWidth, frameHeight: m.frameHeight });
    }
  }

  preload() {
    const W = this.scale.width, H = this.scale.height;
    this.add.rectangle(0, 0, W, H, 0x0b1021).setOrigin(0, 0);
    const label = this.add.text(W / 2, H / 2, 'Загрузка…', {
      fontFamily: FONT, fontSize: '22px',
      fontStyle: '800', color: '#93a4bd',
    }).setOrigin(0.5);

    this.load.on('loaderror', (file) => {
      missing.add(file.key);
      // Что именно и почему: статус ответа виден в диагностике на экране
      const st = file.xhrLoader?.status;
      this.failInfo = this.failInfo ?? {};
      this.failInfo[file.key] = st ? `HTTP ${st}` : 'сеть';
    });
    this.load.on('progress', (p) => label.setText(`Загрузка… ${Math.round(p * 100)}%`));
    this.label = label;

    // Прямо в комнату — бою нужно всё, грузим разом. Иначе — то, что
    // рисует меню; боевое догрузит _loadBattle при показанном меню
    const all = manifestKeys();
    this.direct = Boolean(startRoom());
    const mine = equippedSkin().sheet;
    const first = (key) => this.direct || key === mine || forMenu(key);
    this.battleKeys = all.filter((key) => !first(key));
    for (const key of all.filter(first)) this._queue(key);
  }

  /**
   * Повторы за тем, что не догрузилось. На слабом мобильном интернете
   * часть картинок обрывалась, и вместо бойцов рисовались зелёные
   * квадраты-заглушки до следующего запуска. Повтор почти всегда спасает:
   * обрыв случайный, а не «файла нет». До двух повторов с паузой.
   */
  create() {
    globalThis.__BOOT?.mark('boot_scene');   // журнал запуска (index.html)
    this.tries = this.tries ?? 0;
    if (missing.size && this.tries < RETRY_DELAYS.length) {
      const delay = RETRY_DELAYS[this.tries++];
      this.label?.setText('Догружаю…');
      this.time.delayedCall(delay, () => {
        const again = [...missing];
        missing.clear();
        for (const key of again) this._queue(key);
        this.load.once('complete', () => this.create());
        this.load.start();
      });
      return;
    }
    this._makeAnims();

    // Не загрузились даже со второго раза бойцы — не молчим: на экране
    // строка, что и почему, и кнопка «Повторить». Так видно причину на
    // телефоне, где у нас нет консоли
    const fighters = [...missing].filter((k) => k === 'smiley' || k.startsWith('skin_'));
    if (fighters.length && !this.shownFail) {
      this.shownFail = true;
      const why = fighters.slice(0, 4).map((k) => `${k} (${this.failInfo?.[k] ?? '?'})`).join(', ');
      const W = this.scale.width, H = this.scale.height;
      this.label?.setText(`Не загрузились картинки бойцов: ${fighters.length}\n${why}`).setFontSize(20).setAlign('center')
        .setWordWrapWidth(W - 40);
      const btn = this.add.text(W / 2, H / 2 + 90, 'Повторить', {
        fontFamily: FONT, fontSize: '24px', fontStyle: '800', color: '#1a1408',
        backgroundColor: '#ffd166', padding: { x: 22, y: 12 },
      }).setOrigin(0.5).setInteractive();
      btn.on('pointerup', () => location.reload());
      const go = this.add.text(W / 2, H / 2 + 160, 'играть без них', {
        fontFamily: FONT, fontSize: '18px', color: '#93a4bd',
      }).setOrigin(0.5).setInteractive();
      go.on('pointerup', () => this.create());
      return;
    }
    if (this.started) return;
    this.started = true;

    // Ссылка-приглашение ведёт прямо в партию, минуя меню: открыл — играешь
    const room = startRoom();
    const online = Boolean(room);
    if (online) this.registry.set('match', onlineMatch(room));
    if (!this.battleKeys.length) {
      this._reportMissing();
      reportBattleAssets(1, true);
      this.scene.start(online ? 'Game' : 'Menu');
      return;
    }
    // Меню — поверх, Boot остаётся грузить боевое (невидимой: под меню
    // её прямоугольник только зря рисовался бы). Первый кадр меню — без
    // соперников за сеть и разбор картинок, догрузка — со следующего
    this.scene.launch('Menu');   // в комнату (online) всё грузилось разом — выше
    this.scene.setVisible(false);
    this.input.enabled = false;   // кнопки экрана сбоя бойцов — уже под меню
    this.time.delayedCall(0, () => this._loadSkins());
  }

  /** Первый фоновый заход: скины и боссы для разделов меню. Не доехавшее повторит _loadBattle. */
  _loadSkins() {
    const late = this.battleKeys.filter(forMenuLate);
    const share = late.length / this.battleKeys.length;
    const onProgress = (p) => reportBattleAssets(p * share);
    this.load.on('progress', onProgress);
    for (const key of late) this._queue(key);
    this.load.once('complete', () => {
      this.load.off('progress', onProgress);
      this._makeAnims();
      this.game.events.emit('worms-skins');
      const failed = late.filter((key) => missing.has(key));
      for (const key of failed) missing.delete(key);
      this.battleKeys = this.battleKeys.filter((key) => !forMenuLate(key)).concat(failed);
      this.time.delayedCall(0, () => this._loadBattle(share));
    });
    this.load.start();
  }

  /**
   * Второй фоновый заход: боевые картинки, со своими повторами того, что не
   * доехало (до двух, с паузой RETRY_DELAYS). В конце — анимации их листов, сигнал «готово» для
   * GameScene.preload (reportBattleAssets) и выключение Boot.
   */
  _loadBattle(from = 0) {
    const keys = this.battleKeys;
    let tries = 0;
    const onProgress = (p) => reportBattleAssets(tries ? 0.99 : Math.min(from + p * (1 - from), 0.99));
    const done = () => {
      const failed = keys.filter((key) => missing.has(key));
      if (failed.length && tries < RETRY_DELAYS.length) {
        this.time.delayedCall(RETRY_DELAYS[tries++], () => {
          for (const key of failed) { missing.delete(key); this._queue(key); }
          this.load.once('complete', done);
          this.load.start();
        });
        return;
      }
      this.load.off('progress', onProgress);
      this._makeAnims();
      this._reportMissing();
      reportBattleAssets(1, true);
      this.scene.stop();
    };
    this.load.on('progress', onProgress);
    for (const key of keys) this._queue(key);
    this.load.once('complete', done);
    this.load.start();
  }

  /** Анимации загруженных листов (ещё не созданные): после каждого захода. */
  _makeAnims() {
    for (const [key, def] of Object.entries(SHEETS)) {
      if (!def.anims || missing.has(key) || !this.textures.exists(key)) continue;
      const total = this.textures.get(key).frameTotal - 1; // минус служебный __BASE
      for (const [animKey, a] of Object.entries(def.anims)) {
        if (this.anims.exists(animKey)) continue;
        const start = a.start ?? 0;
        const end = a.end ?? total - 1;
        if (end < start) continue;
        this.anims.create({
          key: animKey,
          // Либо отрезок кадров подряд, либо явный список номеров
          frames: a.frames
            ? a.frames.map((frame) => ({ key, frame }))
            : this.anims.generateFrameNumbers(key, { start, end }),
          frameRate: a.frameRate,
          repeat: a.repeat,
        });
      }
    }
  }

  /** Сводка в консоль: что так и не загрузилось (рисуется плейсхолдером). */
  _reportMissing() {
    if (!missing.size) return;
    const total = Object.keys(IMAGES).length + Object.keys(SHEETS).length;
    console.info(
      `[assets] загружено ${total - missing.size}/${total}. ` +
      `Плейсхолдеры для: ${[...missing].join(', ')}`,
    );
  }
}
