/**
 * Сцена 'Boot': загрузка картинок, эмодзи (SVG) и спрайтшитов, анимации,
 * потом старт Menu — или сразу Game, если открыли по ссылке на комнату
 * (?room= или startapp=КОД, platform/telegram.js startRoom).
 *
 * ЗАХОДЫ. До меню грузится только то, что видно на главном экране (assets.js
 * forMenu без forMenuRest: UI-кит, задник, обычный смайлик), и надетый скин.
 * Остальное — фоном, уже при показанном меню, по очереди (_loadNext):
 *   0) картинки других разделов меню (forMenuRest: эмодзи, лиги, «Подъём»);
 *   1) боевое: земля, оружие, снаряды, эффекты (2 МБ) — готов обычный бой;
 *   2) остальные скины и портреты боссов (forMenuLate) — событие 'worms-skins';
 *   3) позы боссов, чудища, «Кампания» (forBosses) — готовы все бои.
 * ПЕРВЫЙ ВХОД с устройства: сами идут только заходы до 1-го, а скины и боссы
 * (5 МБ) ждут, пока понадобятся (_waitAsked): открыли раздел меню, начали бой
 * (скины) или вернулись из него (боссы), бой сам ждёт всех (askAllAssets). Нужный скин качается сразу (hurry).
 * В сборке картинки меню приходят одной пачкой (core/menuPack.js).
 * Boot на это время остаётся запущенной, но невидимой, а в конце сама
 * выключается. Бой (GameScene.preload) ждёт свой заход — экран «Загрузка…»,
 * если игрок нажал «в бой» раньше. Вход прямо в комнату: боевое грузится
 * до боя, скины и боссы — так же фоном. Фоны мест здесь не грузятся
 * (onDemand).
 *
 * Отсутствие любого файла не ломает игру: ключ попадает в общий Set
 * missing (core/assets.js), и вместо спрайта рисуется плейсхолдер. Что не
 * догрузилось, грузится ещё до двух раз с паузой 0.7 и 1.5 с (в каждом
 * заходе, RETRY_DELAYS); не догрузились даже так бойцы — экран с причиной
 * и кнопками «Повторить» и «играть без них».
 *
 * Размеры кадров спрайтшитов — meta() из core/assets.js.
 *
 * Подводные камни: create() вызывается повторно (после догрузки и по
 * «играть без них») — счётчик tries и флаги shownFail, started не дают
 * зациклиться; анимации листа создаются, только когда лист загружен
 * (_makeAnims зовётся после каждого захода); этап журнала запуска
 * 'boot_scene' — из server/bootlog.mjs STAGES.
 */
import { IMAGES, SHEETS, EMOJI, assetUrl, meta, missing, forMenu, forMenuRest, forMenuLate, forBosses, onDemand, battleAssets, reportBattleAssets, allAssetsAsked } from '../core/assets.js';
import { packUrl, dropPacked, loadMenuMore } from '../core/menuPack.js';
import { onlineMatch } from '../core/match.js';
import { startRoom } from '../platform/telegram.js';
import { equippedSkin } from '../platform/skins.js';

// Шрифт экрана загрузки. Не UI.fontFamily: там запасной "Trebuchet MS", и
// без приехавшего «Worms UI» экран загрузки выглядел бы иначе, чем всегда
const FONT = '"Worms UI", system-ui, sans-serif';

// Паузы перед повторами недогруженного: обрыв на плохой сети часто
// длится долю секунды, повтор сразу же попадал в тот же обрыв
const RETRY_DELAYS = [700, 1500];

// Сколько файлов качать разом. Phaser на Android берёт 6 (остальным — 32):
// когда-то Chrome там ронял часть запросов. На сотнях мелких картинок это
// лишние 10 секунд до скинов (замер: 19 с против 9,5). Берём 16, а если
// что-то всё же не доехало, повторы идут осторожно, по 6
const PARALLEL = 16;
const PARALLEL_SAFE = 6;

// Устройство уже скачало всё однажды: картинки в кэше, качать фоном дёшево.
// Нет отметки — первый вход, и лишнего не качаем (_waitAsked)
const WARM_KEY = 'worms.warm.v1';
const warm = () => { try { return localStorage.getItem(WARM_KEY) === '1'; } catch { return false; } };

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
      this.load.image(key, packUrl(key) ?? assetUrl(IMAGES[key]));
    } else if (key.startsWith('emoji_')) {
      this.load.svg(key, packUrl(key) ?? assetUrl(`assets/emoji/${key.slice(6)}.svg`), { width: 128, height: 128 });
    } else if (SHEETS[key] && meta(key)) {
      const m = meta(key);
      this.load.spritesheet(key, packUrl(key) ?? assetUrl(`assets/${SHEETS[key].file ?? key}.png`), { frameWidth: m.frameWidth, frameHeight: m.frameHeight });
    }
  }

  preload() {
    this.load.maxParallelDownloads = Math.max(this.load.maxParallelDownloads, PARALLEL);
    const W = this.scale.width, H = this.scale.height;
    this.add.rectangle(0, 0, W, H, 0x0b1021).setOrigin(0, 0);
    const label = this.add.text(W / 2, H / 2, 'Загрузка…', {
      fontFamily: FONT, fontSize: '22px',
      fontStyle: '800', color: '#93a4bd',
    }).setOrigin(0.5);

    this.load.on('loaderror', (file) => {
      missing.add(file.key);
      dropPacked(file.key);   // повтор — обычным файлом
      // Что именно и почему: статус ответа виден в диагностике на экране
      const st = file.xhrLoader?.status;
      this.failInfo = this.failInfo ?? {};
      this.failInfo[file.key] = st ? `HTTP ${st}` : 'сеть';
    });
    // Обычно поверх — заставка страницы (index.html #splash), эту строку видно
    // только после экрана входа и при сбое
    this.load.on('progress', (p) => {
      label.setText(`Загрузка… ${Math.round(p * 100)}%`);
      if (!this.started) globalThis.__BOOT?.progress?.(0.68 + p * 0.25);
    });
    this.label = label;

    // Прямо в комнату — к картинкам меню сразу и боевые
    const all = manifestKeys().filter((key) => !onDemand(key));
    this.direct = Boolean(startRoom());
    const mine = equippedSkin().sheet;
    const first = (key) => key === mine || (forMenu(key) && (this.direct || !forMenuRest(key))) || (this.direct && !forMenuLate(key) && !forBosses(key));
    const rest = all.filter((key) => !first(key));
    const menu = rest.filter(forMenuRest);
    const skins = rest.filter(forMenuLate);
    const bosses = rest.filter((key) => !forMenuLate(key) && forBosses(key));
    const battle = rest.filter((key) => !forMenuRest(key) && !forMenuLate(key) && !forBosses(key));
    this.total = rest.length;
    this.loaded = 0;
    this.queues = [
      { keys: menu, pack: loadMenuMore, done: () => this._menuArt() },
      { keys: battle, done: () => reportBattleAssets({ ready: true, progress: 1 }) },
      { keys: skins, wait: 'battle', done: () => this.game.events.emit('worms-skins') },
      { keys: bosses, wait: 'menu', done: () => {
        reportBattleAssets({ all: true, allProgress: 1 });
        this.game.events.emit('worms-skins');   // карта «Кампании» ждёт обложки и портреты
      } },
    ];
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
        this.load.maxParallelDownloads = PARALLEL_SAFE;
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
      globalThis.__BOOT?.hide?.();   // иначе заставка закрыла бы кнопки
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
    // Прогресс с сервера (на новом устройстве) и шрифт — main.js. Игру без них
    // уже создали, чтобы не ждать по очереди
    Promise.resolve(this.registry.get('ready')).catch(() => {}).then(() => this._wornSkin(() => this._open()));
  }

  /** Свод принёс другой надетый скин — догрузить его до меню: первым делом видно именно его. */
  _wornSkin(next) {
    const key = equippedSkin().sheet;
    if (!SHEETS[key] || this.textures.exists(key) || missing.has(key)) { next(); return; }
    this._queue(key);
    this.load.once('complete', () => { this._makeAnims(); next(); });
    this.load.start();
  }

  _open() {
    // Ссылка-приглашение ведёт прямо в партию, минуя меню: открыл — играешь
    const room = startRoom();
    const online = Boolean(room);
    if (online) this.registry.set('match', onlineMatch(room));
    if (this.direct) this._endQueue();   // боевое приехало с первым заходом
    // Меню (или бой) — поверх, Boot остаётся догружать (невидимой: под меню
    // её прямоугольник только зря рисовался бы). Первый кадр меню — без
    // соперников за сеть и разбор картинок, догрузка — со следующего
    this.scene.launch(online ? 'Game' : 'Menu');
    this._revealFirst(online ? 'Game' : 'Menu');
    this.scene.setVisible(false);
    this.input.enabled = false;   // кнопки экрана сбоя бойцов — уже под меню
    this.cold = !warm();
    this.time.delayedCall(0, () => this._loadNext());
  }

  /** Первый кадр меню (или боя) нарисован — убрать заставку страницы: раньше она пряталась до него, и экран чернел. */
  _revealFirst(key) {
    const scene = this.scene.get(key);
    scene.events.once('create', () => this.game.events.once('postrender', () => globalThis.__BOOT?.reveal?.()));
  }

  /**
   * Первый вход: скины и боссы ждут, пока понадобятся — открыт раздел меню,
   * идёт бой (скины) или сыгран (боссы), бой ждёт всех картинок (askAllAssets).
   */
  _waitAsked(what) {
    const timer = this.time.addEvent({ delay: 300, loop: true, callback: () => {
      const menu = this.scene.get('Menu');
      const inMenu = menu?.scene.isActive();
      if (this.scene.isActive('Game')) this.battled = true;
      const roaming = inMenu && menu.section && menu.section !== menu.showRoot;
      if (!allAssetsAsked() && !roaming && !(this.battled && (what === 'battle' || inMenu))) return;
      timer.remove();
      this.queues[0].wait = null;
      this._loadNext();
    } });
  }

  /** Картинки остальных разделов доехали: открытый раздел (не главный) — перерисовать с ними. */
  _menuArt() {
    const menu = this.scene.get('Menu');
    if (!menu?.section || menu.section === menu.showRoot) return;
    menu.lateArt = true;
    this.game.events.emit('worms-skins');
  }

  /** Заход окончен: его сигнал — и в очередь следующий. */
  _endQueue() {
    const q = this.queues.shift();
    this.loaded += q.keys.length;
    q.done();
  }

  /**
   * Следующий фоновый заход, со своими повторами того, что не доехало (до
   * двух, с паузой RETRY_DELAYS). В конце захода — анимации его листов и
   * сигнал; после последнего Boot выключается.
   */
  _loadNext() {
    if (!this.queues.length) {
      try { localStorage.setItem(WARM_KEY, '1'); } catch { /* инкогнито */ }
      this._reportMissing();
      this.scene.stop();
      return;
    }
    const q = this.queues[0];
    if (this.cold && q.wait) { this._waitAsked(q.wait); return; }
    const { keys } = q;
    // Приходит пачкой — сперва она; не доехала — те же картинки по одной
    if (q.pack && keys.length) {
      const load = q.pack;
      q.pack = null;
      load().catch(() => {}).then(() => { if (this.scene.isActive()) this._loadNext(); });
      return;
    }
    const battle = keys.length && !forMenu(keys[0]);   // доля боевого — без картинок меню перед ним
    let tries = 0;
    const onProgress = (p) => {
      const part = tries ? 0.99 : Math.min(p, 0.99);
      reportBattleAssets({ allProgress: (this.loaded + part * keys.length) / this.total,
        ...(battleAssets.ready || !battle ? {} : { progress: part }) });
    };
    const done = () => {
      const failed = keys.filter((key) => missing.has(key));
      if (failed.length && tries < RETRY_DELAYS.length) {
        this.load.maxParallelDownloads = PARALLEL_SAFE;
        this.time.delayedCall(RETRY_DELAYS[tries++], () => {
          for (const key of failed) { missing.delete(key); this._queue(key); }
          this.load.once('complete', done);
          this.load.start();
        });
        return;
      }
      this.load.off('progress', onProgress);
      this._makeAnims();
      this._endQueue();
      this.time.delayedCall(0, () => this._loadNext());
    };
    if (!keys.length) { done(); return; }
    this.load.on('progress', onProgress);
    for (const key of keys) this._queue(key);
    this.load.once('complete', done);
    this.load.start();
  }

  /**
   * Эти листы уже нужны на экране (бойцы в рейтинге и у друзей —
   * menu/widgets.js _skinSheet): вперёд очереди, а не после всех боевых
   * картинок. Доехали все — тот же сигнал 'worms-skins'. Свой заход потом
   * их пропустит: картинка на месте, Phaser второй раз не качает.
   */
  hurry(key) {
    if (!SHEETS[key] || missing.has(key) || !this.queues?.length || !this.scene.isActive()) return;
    this.urgent = this.urgent ?? new Set();
    if (this.urgent.has(key)) return;
    this._queue(key);
    // Очередь загрузчика — по порядку добавления: новое — в начало
    const list = this.load.list.entries;
    const i = list.findIndex((f) => f.key === key);
    if (i < 0) return;   // уже качается своим заходом
    list.unshift(...list.splice(i, 1));
    this.urgent.add(key);
    if (!this.load.isLoading()) this.load.start();   // первый вход: загрузчик простаивал
    const done = () => {
      this.load.off('loaderror', lost);
      this.urgent.delete(key);
      if (this.urgent.size) return;
      this._makeAnims();
      this.game.events.emit('worms-skins');
    };
    // Не доехал — остальных не держим; повторит свой заход скинов
    const lost = (file) => { if (file.key === key) done(); };
    this.load.on('loaderror', lost);
    this.load.once(`filecomplete-spritesheet-${key}`, done);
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
