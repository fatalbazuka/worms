/**
 * Общие кирпичи меню: кнопки, заголовок, «назад», вкладки, окна поверх
 * раздела, всплывающие подписи, полосы прогресса, строки списков, монеты.
 *
 * Экспорт: WidgetsPart — методы для MenuScene.prototype (через src/core/mixin.js),
 * SUB_Y — высота подзаголовка раздела. Зовут все остальные части меню.
 *
 * Подводные камни:
 *   - Всё, что рисуется, кладётся в this.items: следующий раздел (_clear)
 *     уничтожает его целиком. Окна (_modal) — тоже там, поэтому любая
 *     перерисовка раздела закрывает открытое окно.
 *   - this.buttons[key] = {x, y, w, h, enabled} в экранных координатах
 *     (y + oy) — по ним тесты тапают мышью; заполнять его обязан каждый,
 *     кто рисует нажимаемое. buttonHandlers[key] — то же действие для вызова
 *     из кода; _clear его НЕ сбрасывает (старые ключи живут дальше).
 *   - Палец протянул прокручиваемый раздел — это не тап: кнопки и вкладки
 *     смотрят на this._dragging (ставит MenuScene._initScroll).
 *   - Подпись кнопки (вторая строка) не мельче hintMin (~11 CSS-пикселей) и
 *     ужимается по месту (_fitHint): меняешь её setText — зови _fitHint.
 *   - Текстура 'menu-coin' (_coinTexture) нужна и экрану итога в GameScene.
 */
import { UI, font, ensureButton, ensureIcon, hasArt, ensureArt } from '../../ui/theme.js';
import { CFG } from '../../config.js';
import { isNewbie } from '../../platform/onboard.js';
import { haptic } from '../../platform/telegram.js';
import { sfx } from '../../audio/Sfx.js';
import { leagueOf, nextLeague, leagueProgress, toNextLeague } from '../../platform/league.js';
import { isDesktop } from '../../platform/device.js';
import { SKIN_BY_ID } from '../../core/skins.js';
import { skinState } from '../../platform/skins.js';
import { dailyState } from '../../platform/daily.js';
import { fitScale } from '../../core/assets.js';
import { checkAchievements } from '../../platform/achievements.js';

/** Заголовок раздела и подзаголовок под ним — y в координатах раздела. */
const TITLE_Y = 54;
export const SUB_Y = 106;

export class WidgetsPart {
  /**
   * Начало любого раздела: убрать прежний, сбросить прокрутку и кнопки.
   * Заодно — проверка достижений: раздел перерисовывается после того, что
   * могло их сдвинуть (коробка, покупка, серия дней).
   */
  _clear() {
    // Сначала анимации: твин по убранному объекту ронял кадр (у круга сеттер
    // radius бросает на уничтоженном) — и игра замирала насовсем
    for (const o of this.items) { this.tweens.killTweensOf(o); o.destroy(); }
    // Новый раздел — снова сверху и без прокрутки, пока он сам не попросит
    this.scrollMax = 0;
    this.footH = null;
    this._setScroll?.(0);
    this.items = [];
    this.lateArt = false;
    this.drawn = (this.drawn ?? 0) + 1;   // номер построения — см. _still
    this.buttons = {};
    this.buttonTexts = {};
    this.copiedLabel = null;
    // Любой раздел рисуется заново после того, что могло сдвинуть вехи и
    // коллекцию (коробка, покупка, серия дней): тут их и проверяем
    checkAchievements();
  }

  /**
   * Сторож запоздалых ответов: «экран всё ещё этот самый». Раздела мало —
   * после повторного открытия или поворота он тот же, а нарисован заново, и
   * старый ответ дорисовал бы список вторым слоем. Звать после _clear().
   */
  _still() {
    const n = this.drawn, section = this.section;
    return () => this.drawn === n && this.section === section;
  }

  /**
   * Не ушёл ли игрок с раздела, пока шёл запрос (перерисовка того же
   * раздела — не уход): дуэль не должна открываться поверх другого экрана.
   */
  _staying() {
    const section = this.section;
    return () => this.section === section;
  }

  /**
   * Заголовок раздела и серый подзаголовок под ним. Подзаголовок
   * запоминается в this.titleSub — его заменяет строка сезона (_seasonLine).
   * @returns {Phaser.GameObjects.Text} заголовок
   */
  _title(text, sub = '') {
    const t = this.add.text(this.W / 2, TITLE_Y, text, font(this.fz(44), 800, UI.accent)).setOrigin(0.5, 0);
    this.items.push(t);
    this.titleSub = null;
    if (sub) {
      this.titleSub = this.add.text(this.W / 2, SUB_Y, sub, font(this.fz(this.fs(15)), 700, UI.textDim))
        .setOrigin(0.5, 0);
      this._fit(this.titleSub, this.W - 48);
      this.items.push(this.titleSub);
    }
    return t;
  }

  /**
   * Кнопка меню. Ширина фиксированная, чтобы столбец читался как список,
   * а не как набор разных плашек.
   *
   * key — имя в buttons/buttonTexts/buttonHandlers (по нему ходят тесты);
   * into — ещё один массив, куда сложить объекты кнопки (слой окна, строки
   * лобби); depth — глубина всех объектов кнопки (кнопка в окне поверх).
   * @returns {Phaser.GameObjects.Image} подложка кнопки
   */
  _button(key, x, y, label, hint, onTap, {
    w = 420, h = 66, variant = 'normal', enabled = true, into = null, big = false,
    titleSize = null, hintSize = null, icon = null, depth = null,
  } = {}) {
    const texKey = `menu-btn-${w}x${h}-${variant}`;
    ensureButton(this, texKey, w, h, variant);
    const img = this.add.image(x, y, texKey).setOrigin(0.5);
    const alpha = enabled ? 1 : 0.45;
    img.setAlpha(alpha);
    // На нарисованной дощечке подписи светлые: серый и бурый на дереве тонут
    const art = hasArt(this, variant);

    // big — главная кнопка экрана: надпись вдвое крупнее обычной
    const tSize = this.fz(titleSize ?? (big ? 42 : isDesktop() ? (hint ? 20 : h < 50 ? 17 : 22) : (hint ? 23 : h < 50 ? 20 : 25)));
    const title = this.add.text(x, big ? y - h * 0.13 : hint ? y - 10 : y, label,
      font(tSize, 800, enabled ? UI.text : UI.textDim))
      .setOrigin(0.5).setAlpha(alpha);
    // Крупный кегль на узкой кнопке: ужать до ширины, но не мельче tMin
    if (title.width > w - 24) title.setScale(Math.max((w - 24) / title.width, this.tMin / tSize));
    if (!big && hint && h >= 80) title.setY(y - h * 0.16);
    this.items.push(img, title);
    into?.push(img, title);
    // Значок слева от надписи (нарисованный предмет вместо эмодзи): пара
    // «значок + надпись» стоит по центру кнопки
    // На двухстрочной (с подписью) кнопке — значок у левого края, по высоте
    // кнопки: иначе он наезжает на подпись
    let ic = null;
    if (icon && this.textures.exists(icon)) {
      const side = Boolean(hint) && !big;
      const size = side ? Math.min(h * 0.72, 66) : Math.min(h * (big ? 0.62 : 0.74), big ? 84 : 58);
      ic = this.add.image(0, side ? y : title.y, icon).setScale(fitScale(this, icon, size)).setAlpha(alpha);
      if (side) {
        ic.setX(x - w / 2 + 22 + ic.displayWidth / 2);
      } else {
        const gap = 10;
        // Пара шире дощечки (ландшафт телефона, «С ДРУЗЬЯМИ») — ужать обе
        const over = (w - 28) / (ic.displayWidth + gap + title.displayWidth);
        if (over < 1) { ic.setScale(ic.scaleX * over); title.setScale(title.scaleX * over); }
        const total = ic.displayWidth + gap + title.displayWidth;
        ic.setX(x - total / 2 + ic.displayWidth / 2);
        title.setX(x - total / 2 + ic.displayWidth + gap + title.displayWidth / 2);
      }
      this.items.push(ic);
      into?.push(ic);
    }
    let sub = null;
    if (hint) {
      // Не мельче hintMin: на узком телефоне 12-й кегль выходил в 8 точек
      const base = hintSize ?? (big ? 20 : this.fs(12));
      sub = this.add.text(x, big ? y + h * 0.27 : h >= 80 ? y + h * 0.2 : y + 15, hint,
        font(Math.max(base, this.hintMin), 700,
          art ? '#fff1d6' : big ? '#ffe9c2' : variant === 'active' ? '#4a3408' : UI.textDim))
        .setOrigin(0.5).setAlpha(alpha);
      // Крупнее — значит шире: не влезла в кнопку — ужимаем (у кнопки со
      // значком сбоку место уже — его задаёт подгонка ниже)
      sub.fitRoom = w - 60;
      this._fitHint(sub);
      // …и выше: на низкой кнопке обе строки чуть поднимаются, иначе
      // подпись садилась на нижний край
      const grow = Math.max(0, Math.max(base, this.hintMin) * sub.scaleY - base);
      if (!big && h < 80 && grow) {
        title.setY(title.y - Math.min(6, grow));
        sub.setY(sub.y - Math.min(6, grow));
      }
      this.items.push(sub);
      into?.push(sub);
    }
    // Значок у левого края и надписи по центру не должны наезжать друг на
    // друга: на узкой кнопке (ландшафт телефона, «Режимы» в две колонки)
    // подпись шире места рядом со значком. Только тогда надпись встаёт в
    // свободную часть справа от значка и, если не влезает, ужимается.
    if (ic && Boolean(hint) && !big) {
      const left = ic.x + ic.displayWidth / 2 + 8, right = x + w / 2 - 20;
      for (const t of [title, sub]) {
        if (!t || t.x - t.displayWidth / 2 >= left) continue;
        if (t === sub) {
          sub.fitRoom = Math.min(sub.fitRoom, right - left);
          this._fitHint(sub);
        } else if (t.displayWidth > right - left) {
          t.setScale(Math.max((right - left) / t.width, this.tMin / tSize));
        }
        t.setX(Math.max(t.x, left + t.displayWidth / 2));
      }
    }
    if (depth != null) for (const o of [img, title, ic, sub]) o?.setDepth(depth);
    // Надписи кнопки — чтобы обновлять подсказку на месте (счётчик поиска)
    this.buttonTexts ??= {};
    this.buttonTexts[key] = { title, sub };
    // Действие кнопки — чтобы нажать её из кода (вызов друга с главного экрана)
    this.buttonHandlers ??= {};
    this.buttonHandlers[key] = enabled ? onTap : null;

    if (enabled) {
      img.setInteractive({ useHandCursor: true });
      img.on('pointerdown', () => { img.setScale(0.97).setTint(0xcccccc); haptic('tap'); });
      const release = () => img.setScale(1).clearTint();
      img.on('pointerout', release);
      img.on('pointerup', () => {
        release();
        if (this._dragging) return;
        sfx.play('select', { gain: 0.6 });
        onTap();
      });
    }
    // Координаты для тестов — экранные (раздел прокручен на oy)
    this.buttons[key] = { x, y: y + this.oy, w, h, enabled };
    return img;
  }

  /** Надпись не шире room: ужать не мельче tMin, дальше — «…» (_fitHint). */
  _fit(text, room) {
    text.fitRoom = room;
    this._fitHint(text);
    return text;
  }

  /**
   * Подпись кнопки — не шире её места (sub.fitRoom): не влезла — ужимается.
   * Кто меняет подпись на лету (счётчик поиска, online.js), зовёт снова.
   */
  _fitHint(sub) {
    sub.setScale(1);
    if (!sub.fitRoom || sub.width <= sub.fitRoom) return;
    // Ужимаем не мельче tMin; всё равно не влезла — обрезаем с «…»
    const size = parseFloat(sub.style.fontSize);
    const k = Math.max(sub.fitRoom / sub.width, Math.min(1, this.tMin / size));
    sub.setScale(k);
    let text = sub.text;
    while (sub.width * k > sub.fitRoom && text.length > 4) {
      text = text.slice(0, -2);
      sub.setText(`${text.trimEnd()}…`);
    }
  }

  /** Маленькая квадратная кнопка со значком (звук и музыка на главном). */
  _iconButton(key, x, y, icon, onTap, size = 52) {
    const texKey = `menu-icon-btn-${size}`;
    ensureButton(this, texKey, size, size, 'normal');
    const img = this.add.image(x, y, texKey).setOrigin(0.5);
    const glyph = this.add.image(x, y, ensureIcon(this, icon, Math.round(size * 0.62)));
    this.items.push(img, glyph);
    img.setInteractive({ useHandCursor: true });
    img.on('pointerdown', () => { img.setScale(0.94); haptic('tap'); });
    img.on('pointerout', () => img.setScale(1));
    img.on('pointerup', () => { img.setScale(1); if (!this._dragging) onTap(); });
    this.buttons[key] = { x, y: y + this.oy, w: size, h: size, enabled: true };
    return img;
  }

  /**
   * Прибить к экрану всё, что добавлено в items начиная с from: не уезжает
   * при прокрутке раздела (камера прокручена на oy — его и прибавляем) и
   * лежит поверх содержимого.
   */
  _pinToScreen(from, depth = 50) {
    for (const o of this.items.slice(from)) o.setScrollFactor(0).setY(o.y + this.oy).setDepth(depth);
  }

  /** «← назад» в левом нижнем углу; по умолчанию — на главный. */
  _back(onTap = () => this.showRoot()) {
    const n = this.items.length;
    this._button('back', 122, this.bottomY(54), '← назад', '', onTap, { w: 212, h: 78, titleSize: 27 });
    // Не прокручивается вместе с разделом: на своё экранное место, поверх содержимого
    this._pinToScreen(n);
  }

  /**
   * Вкладки внизу экрана — как в любой игре на телефоне: большой палец
   * достаёт до них без перехвата. Играть · Скины · Рейтинг · Профиль;
   * «Профиль» открывается окном поверх (openAccount). Дуэли — карточкой и
   * плашкой «Твой ход» на «Играть», отдельной вкладки у них нет.
   * Активная вкладка — приподнятая жёлтая плашка со значком.
   * Ключ «Играть» — 'battle' (контракт с тестами, бывшая «Бой»).
   * @returns {number} высота полосы (с травой полки, если она нарисована)
   */
  _tabs(active) {
    const W = this.W;
    const n = this.items.length;
    const h = this.portrait ? 124 : 100;
    const y0 = this.bottomY(h);
    // Полоса — нарисованная деревянная полка с травой поверху (трава
    // свешивается над краем); без картинки — прежняя тёмная плашка
    const shelf = hasArt(this, 'shelf');
    const f = CFG.FRAME;
    if (shelf) {
      const lip = 34;
      const key = `menu-shelf-${W}x${h}`;
      ensureArt(this, key, W + 8, h + lip + 30, 'shelf', 1);
      this.items.push(this.add.image(W / 2, y0 - lip + (h + lip + 30) / 2, key));
    } else {
      this.items.push(this.add.rectangle(0, y0, W, h + 600, 0x0b1018, 0.94).setOrigin(0, 0));
      this.items.push(this.add.rectangle(0, y0, W, 2, 0xffffff, 0.09).setOrigin(0, 0));
    }
    // Под полосой — безопасная зона iPhone (полоска «домой»): её рисует не
    // uiCam, а камера фона, и там оставалась пустая тёмная щель под вкладками
    if (f.bottom > 0) {
      this._addingBackdrop = true;
      const fill = this.add.rectangle(0, f.top + this.H - h, this.scale.width, h + f.bottom + 4, shelf ? 0x5a3519 : 0x0b1018, shelf ? 1 : 0.94)
        .setOrigin(0, 0).setDepth(5);
      this._addingBackdrop = false;
      this.items.push(fill);
    }
    const tabs = [
      ['battle', 'Играть', 'battle', () => this.showRoot()],
      ['skins', 'Скины', 'shirt', () => this.showShop()],
      // Топ и друзья — одна вкладка: сначала все и сезон, «Друзья» — переключателем
      ['top', 'Рейтинг', 'podium', () => this._openRating('all')],
      ['account', 'Профиль', 'profile', () => this.openAccount()],
    ];
    // Нарисованные значки вкладок: играть — базука с бомбой, скины — плащ
    // на вешалке, рейтинг — кубок, профиль — медаль-смайлик
    const ART_TAB = { battle: 'ui_tab_battle', top: 'ui_tab_rating', skins: 'ui_tab_skins', account: 'ui_tab_profile' };
    const span = Math.min(W, 860);
    const cell = span / tabs.length;
    const x0 = (W - span) / 2;
    const label = Math.max(this.tMin, this.portrait ? 26 : 22);
    tabs.forEach(([key, text, icon, onTap], i) => {
      const x = x0 + cell * (i + 0.5);
      const on = key === active;
      const drawn = this.textures.exists(ART_TAB[key]) ? ART_TAB[key] : null;
      const size = (this.portrait ? 58 : 48) * (on ? 1.2 : 1);
      // Активная — приподнята над полкой на жёлтой плашке
      const lift = on ? (this.portrait ? 30 : 22) : 0;
      const gy = y0 + h * 0.36 - lift;
      if (on) {
        const bs = Math.round(size * 1.42);
        const bub = this.add.image(x, gy, ensureButton(this, `menu-tab-on-${bs}`, bs, bs, 'yellow'));
        this.items.push(bub);
      }
      const glyph = drawn
        ? this.add.image(x, gy, drawn).setScale(fitScale(this, drawn, size))
        : this.add.image(x, gy, ensureIcon(this, icon, size)).setAlpha(on ? 1 : 0.7);
      const baseScale = glyph.scale;
      const t = this.add.text(x, y0 + h * 0.8, text,
        font(label, 800, on ? '#ffffff' : '#fff1d6')).setOrigin(0.5);
      if (t.width > cell - 8) t.setScale((cell - 8) / t.width);
      // Красная точка: на «Скинах» — неоткрытая коробка, на «Играть» — число
      // дуэлей и боёв с боссом, где твой ход. Только после первой победы: до неё новичку
      // нужна одна «Играть»
      const turns = (this.duelsTurn ?? 0) + (this.raidsTurn ?? 0);
      if (!on && !isNewbie()) {
        if (key === 'skins' && skinState().boxes > 0) this._dot(x + size * 0.48, gy - size * 0.4);
        if (key === 'battle' && turns > 0) this._dot(x + size * 0.48, gy - size * 0.4, String(turns));
      }
      const zone = this.add.zone(x, y0 + h / 2 - lift / 2, cell, h + lift).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', () => { glyph.setScale(baseScale * 0.9); haptic('tap'); });
      zone.on('pointerout', () => glyph.setScale(baseScale));
      // Палец протянул список и отпустил на полке — это прокрутка, не тап
      zone.on('pointerup', () => { glyph.setScale(baseScale); if (!this._dragging) onTap(); });
      this.items.push(glyph, t, zone);
      this.buttons[key] = { x, y: y0 + h / 2 + this.oy, w: cell, h, enabled: true };
    });
    // Как «назад»: не уезжают, когда раздел прокручивается (топ друзей)
    this._pinToScreen(n);
    // Трава полки свешивается над ней — содержимое раздела держим выше
    const total = shelf ? h + 22 : h;
    this.footH = total + 16;
    return total;
  }

  /**
   * Красная точка «есть новое» (с числом, если text): на вкладке, на
   * плитке «Задания». @returns {Phaser.GameObjects.GameObject[]} её объекты
   */
  _dot(x, y, text = '') {
    const r = text ? 19 : 13;
    const c = this.add.circle(x, y, r, 0xff3b30).setStrokeStyle(3, 0xffffff);
    this.items.push(c);
    if (!text) return [c];
    const t = this.add.text(x, y, text, font(Math.max(26, this.tMin), 900, '#ffffff')).setOrigin(0.5).setStroke('#7a0d08', 4);
    if (t.width > r * 2 + 6) c.setScale((t.width + 14) / (r * 2), 1);
    this.items.push(t);
    return [c, t];
  }

  /**
   * Окно поверх раздела: затемнение во весь экран (ловит касания — под ним
   * ничего не нажать), слой своих объектов и закрытие. Объекты лежат и в
   * items, так что перерисовка раздела убирает окно вместе с ним.
   * add(o, d = depth) ставит глубину, кладёт в слой и в items.
   * @returns {{add: Function, layer: object[], shade: Phaser.GameObjects.Rectangle, close: Function}}
   */
  _modal(depth, shadeAlpha) {
    const layer = [];
    const add = (o, d = depth) => { o.setDepth(d); layer.push(o); this.items.push(o); return o; };
    const shade = add(this.add.rectangle(0, this.topY(0), this.W, this.H, 0x05070c, shadeAlpha).setOrigin(0, 0));
    shade.setInteractive();
    return { add, layer, shade, close: () => { for (const o of layer) { this.tweens.killTweensOf(o); o.destroy(); } } };
  }

  /**
   * Подпись по центру сверху, гаснет сама: «не хватает монет», «куплено».
   * stroke — тёмная обводка (на светлом фоне раздела).
   */
  _toast(text, { y = 150, size = 22, color = '#ff9a9a', stroke = false, hold = 1400 } = {}) {
    const t = this.add.text(this.W / 2, y, text, font(this.fz(size), 800, color)).setOrigin(0.5).setDepth(60);
    if (stroke) t.setStroke('#140a20', 6);
    this.items.push(t);
    this.tweens.add({ targets: t, alpha: 0, delay: hold, duration: 400 });
    return t;
  }

  /**
   * Полоса прогресса: тёмный желобок и заливка на долю k от левого края x
   * (y — середина по высоте). Заливка не тоньше min; skipEmpty — при k = 0
   * без заливки вовсе.
   */
  _bar(x, y, w, h, k, color, { bgAlpha = 0.9, min = 4, skipEmpty = false } = {}) {
    this.items.push(this.add.rectangle(x, y, w, h, 0x0b1220, bgAlpha).setOrigin(0, 0.5));
    if (skipEmpty && k <= 0) return;
    this.items.push(this.add.rectangle(x, y, Math.max(min, w * k), h, color).setOrigin(0, 0.5));
  }

  /**
   * Полоса лиги: где игрок внутри своей ступени и сколько до следующей.
   *
   * Голое число рейтинга не говорит ни много это, ни мало. Полоса отвечает
   * на оба вопроса сразу — видно и положение внутри лиги, и цель.
   */
  _leagueBar(cx, y, rating, w = 420, size = 12) {
    const h = size > 12 ? 14 : 10;
    const cur = leagueOf(rating);
    const next = nextLeague(rating);
    const left = cx - w / 2;

    const fill = Math.max(3, Math.round(w * leagueProgress(rating)));
    if (hasArt(this, 'groove') && hasArt(this, 'fill')) {
      // Нарисованный желобок и золотая заливка: толще прежней полоски
      const gh = h + 12;
      this.items.push(this.add.image(left - 6, y - gh / 2 - 6, ensureArt(this, `menu-groove-${w}x${gh}`, w, gh, 'groove', 0.4)).setOrigin(0, 0));
      const fw = Math.max(gh, Math.round((w - 8) * leagueProgress(rating)));
      this.items.push(this.add.image(left - 2, y - (gh - 8) / 2 - 6, ensureArt(this, `menu-fill-${fw}x${gh - 8}`, fw, gh - 8, 'fill', 0.4)).setOrigin(0, 0));
    } else {
      this.items.push(this.add.rectangle(left, y, w, h, 0x0b1220, 0.85).setOrigin(0, 0.5));
      this.items.push(this.add.rectangle(left, y, fill, h, cur.color).setOrigin(0, 0.5));
    }

    this.items.push(this.add.text(left, y + 14, cur.name, font(this.fz(size), 800, cur.text))
      .setOrigin(0, 0));
    // Почти дотянул — одна победа: так и сказать, ярко и с пульсом
    const gap = next ? toNextLeague(rating) : null;
    const close = gap != null && gap <= 24;
    const hint = this.add.text(left + w, y + 14,
      next ? (close ? `одна победа до «${next.name}»!` : `до «${next.name}» ещё ${gap}`) : 'выше некуда',
      font(this.fz(size), close ? 900 : 700, close ? '#ffd166' : UI.textDim)).setOrigin(1, 0);
    this.items.push(hint);
    if (close) this.tweens.add({ targets: hint, alpha: 0.55, duration: 650, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  }

  /**
   * Плашка шапки (уровень, магазин): нарисованная деревянная табличка;
   * без картинки — прежняя тёмная «пилюля» с цветной обводкой.
   */
  _plate(cx, y, w, h, border) {
    if (hasArt(this, 'chip')) return this.add.image(cx, y, ensureArt(this, `menu-plate-${w}x${h}`, w, h + 6, 'chip', 0.62));
    const g = this.add.graphics();
    g.fillStyle(0x1c1440, 0.95).fillRoundedRect(cx - w / 2, y - h / 2, w, h, h / 2);
    g.lineStyle(3, border, 0.8).strokeRoundedRect(cx - w / 2, y - h / 2, w, h, h / 2);
    return g;
  }

  /**
   * Кегль для мелкого текста. На телефоне логический пиксель — около
   * половины экранного, и 12-й кегль выходит в шесть точек: не читается.
   * Под пальцы мелкие подписи на 30% крупнее, на ПК — как были.
   * isDesktop() — выбранный игроком режим управления, а не тип устройства.
   */
  fs(n) { return isDesktop() ? n : Math.round(n * 1.3); }

  /**
   * Наименьший кегль текста меню: 14 CSS-пикселей на экране. Логических
   * пикселей на CSS-пиксель — displayScale: на телефоне 360 px в ширину их
   * два, и прежние fs(12) выходили в 8 точек. На большом мониторе
   * displayScale < 1 — тогда не меньше 18 логических, чтобы не мельчить.
   * Мельче нельзя нигде в меню: длинное поясняющее — убрать, а не ужать.
   */
  get tMin() { return Math.max(18, Math.ceil(14 * (this.scale.displayScale?.y || 1))); }

  /** Кегль n, но не мельче tMin. */
  fz(n) { return Math.max(n, this.tMin); }

  /** Наименьший кегль подписи кнопки (вторая строка) — тот же tMin. */
  get hintMin() { return this.tMin; }

  /** Вертикальный телефон: кнопки во всю ширину и крупные, в столбик. */
  get roomy() { return this.portrait && !isDesktop(); }

  /** Размеры крупной кнопки-строки для вертикального экрана. */
  get rowStyle() {
    return { w: Math.min(this.W - 64, 620), h: 92, titleSize: 28, hintSize: 18 };
  }

  /**
   * Строка списка (топ, дуэли, друзья) — нарисованной дощечкой: x, y —
   * левый верхний угол. @returns {boolean} нарисована ли (нет картинки — нет)
   */
  _rowArt(add, x, y, w, h, tone = 'wood') {
    if (!hasArt(this, tone)) return false;
    const rw = Math.round(w), rh = Math.round(h);
    add(this.add.image(x + w / 2, y + h / 2, ensureArt(this, `menu-row-${tone}-${rw}x${rh}`, rw, rh, tone, 0.42)));
    return true;
  }

  /**
   * Подложка строки списка: дощечка tone, а без картинок — скруглённый
   * прямоугольник цвета fill с обводкой [толщина, цвет, прозрачность] в g.
   */
  _rowCard(add, g, x, y, w, h, tone, fill, [lineW, line, lineAlpha]) {
    if (this._rowArt(add, x, y, w, h, tone)) return;
    g.fillStyle(fill, 1).fillRoundedRect(x, y, w, h, 12);
    g.lineStyle(lineW, line, lineAlpha).strokeRoundedRect(x, y, w, h, 12);
  }

  /**
   * Моделька игрока в строке списка: стоит ногами на y, ростом k от высоты
   * строки h, смотрит вправо и дышит (анимация _idle его скина).
   */
  _rowHero(add, x, y, h, skin, k) {
    const sheet = this._skinSheet(skin);
    return add(this.add.sprite(x, y, sheet, 0).setOrigin(0.5, 0.92).setScale((h * k) / 100).setFlipX(true))
      .play(`${sheet}_idle`);
  }

  /** Коробка-сюрприз: нарисованный сундук, без него — прежний ящик. */
  get boxKey() { return this.textures.exists('ui_ic_box') ? 'ui_ic_box' : 'shot_crate_weapon'; }

  /**
   * Значок монеты, нарисованный один раз (текстура 'menu-coin' 44×44 —
   * её же берёт экран итога в GameScene). @returns {string} ключ текстуры
   */
  _coinTexture() {
    const key = 'menu-coin';
    if (!this.textures.exists(key)) {
      const tex = this.textures.createCanvas(key, 44, 44);
      const c = tex.getContext();
      // Нарисованная монета со смайликом — в тот же размер 44, что и прежняя
      if (this.textures.exists('ui_ic_coin')) {
        const img = this.textures.get('ui_ic_coin').getSourceImage();
        const k = 44 / Math.max(img.width, img.height);
        c.imageSmoothingQuality = 'high';
        c.drawImage(img, (44 - img.width * k) / 2, (44 - img.height * k) / 2, img.width * k, img.height * k);
        tex.refresh();
        return key;
      }
      c.fillStyle = '#b8860b'; c.beginPath(); c.arc(22, 23, 19, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#ffd23f'; c.beginPath(); c.arc(22, 21, 18, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#e0a800'; c.lineWidth = 3; c.beginPath(); c.arc(22, 21, 12, 0, Math.PI * 2); c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.65)'; c.beginPath(); c.arc(15, 14, 4, 0, Math.PI * 2); c.fill();
      tex.refresh();
    }
    return key;
  }

  /**
   * Монеты игрока: значок и число. right — прижать к правому краю по x.
   * Сколько показали в прошлый раз — в registry 'coinsShown'.
   */
  _coinBadge(x, y, right = false) {
    const n = dailyState().coins;
    // Прибавилось с прошлого раза (бой, задание, подарок) — досчитываем вверх
    // с россыпью монет: награда видна, а не просто другое число
    const prev = this.registry.get('coinsShown') ?? n;
    this.registry.set('coinsShown', n);
    const t = this.add.text(x, y, `${prev}`, font(this.fz(28), 800, '#ffe27a')).setOrigin(right ? 1 : 0, 0.5);
    const icon = this.add.image(right ? x - t.width - 24 : x - 26, y, this._coinTexture()).setScale(0.9);
    this.items.push(icon, t);
    if (n > prev) {
      const c = { v: prev };
      this.tweens.add({
        targets: c, v: n, delay: 350, duration: 900, ease: 'Cubic.easeOut',
        onUpdate: () => {
          if (!t.active) return;
          t.setText(`${Math.round(c.v)}`);
          if (right) icon.setX(x - t.width - 24);
        },
      });
      this.tweens.add({ targets: [t, icon], scale: '*=1.25', yoyo: true, delay: 350, duration: 160, repeat: 2 });
      this.time.delayedCall(350, () => { if (t.active) this._coinBurst(icon.x, icon.y); });
    }
    return { icon, text: t };
  }

  /** Россыпь монет — награда должна быть видна, а не только посчитана. */
  _coinBurst(x, y) {
    const em = this.add.particles(x, y, this._coinTexture(), {
      speed: { min: 180, max: 460 }, angle: { min: 200, max: 340 }, gravityY: 900,
      lifespan: { min: 700, max: 1100 }, scale: { start: 0.8, end: 0.5 }, rotate: { min: -180, max: 180 },
      emitting: false,
    }).setDepth(60);
    em.explode(18);
    this.time.delayedCall(1300, () => em.destroy());
  }

  /** Лист модельки по id скина; нет такого (или ещё не загружен) — обычный смайлик. */
  _skinSheet(skin) {
    const sheet = SKIN_BY_ID[skin]?.sheet;
    if (!sheet) return 'smiley';
    if (this.textures.exists(sheet)) return sheet;
    this.lateArt = true;   // ещё едет — перерисуемся по 'worms-skins'
    this.scene.get('Boot')?.hurry?.(sheet);
    return 'smiley';
  }
}
