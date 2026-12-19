/**
 * Арсенал — всплывающая панель со всем оружием поверх боя (Phaser, камера
 * интерфейса).
 *
 * В HUD видно одно оружие: плашка текущего ствола (ПК, обычный телефон)
 * или лента из нескольких кружков (арена с крюком). Здесь же весь реестр
 * разложен сеткой по категориям: патроны, полоска редкости, цифра горячей
 * клавиши (на ПК), звезда у оружия из арсенала боя. Сверху — то, что есть
 * (запас > 0), по категориям; пустое — ниже, свёрнуто строкой «нет
 * патронов · ещё N ›», тап — раскрыть приглушённым. Раскладка
 * пересобирается при каждом открытии (запас меняется по ходу боя); порядок
 * показа — не индексы: WEAPONS и выбор по индексу не трогаются. Длинное
 * название — в две строки, мельче, но без обрезки. Выбор — и панель
 * закрывается; Esc или касание мимо — тоже.
 *
 * Экспорт: Inventory. Создаёт и уничтожает Hud (this.inventory, пересборка
 * при повороте экрана); открывают плашка/лента HUD и Tab (GameScene).
 * Наружу: isOpen (Hud.isOverUI: открытая панель перекрывает поле),
 * toggle/open/close, buttons (id оружия → центр плашки, плюс close) — для
 * тестов и tools/store_shots.mjs: раскладка зависит от пропорций экрана.
 *
 * Как и HUD, панель не пользуется Container: хит-тест интерактивных объектов
 * внутри контейнера ведёт себя непредсказуемо, а объекты всё равно надо
 * поимённо отдавать интерфейсной камере через rig.ui().
 *
 * Подводные камни:
 * - Мерки (K, BW, BH…) — переменные модуля, их переписывает applyScale() в
 *   каждом конструкторе и при каждой пересборке (_rebuild): два арсенала с
 *   разным масштабом сразу не живут.
 * - Ключ клетки ui-inv-cell-${BW}: BH считается от того же K, что и BW.
 * - Выбор меняет ствол только в свой ход (_choose): TurnManager правит
 *   оружие той команды, чей сейчас ход.
 */
import { CFG, DEPTH } from '../config.js';
import { rangeBalance } from '../core/rangeBalance.js';
import { STANDARD_WEAPON_COUNT, WORKSHOP_WEAPON_COUNT } from '../core/loadout.js';
import { WEAPONS, WEAPON_RARITY } from '../weapons/index.js';
import { weaponIcon, fitScale } from '../core/assets.js';
import { UI, font, ensureButton, ensureRoundButton } from './theme.js';
import { isDesktop } from '../platform/device.js';

// Слой инвентаря: выше всего HUD, включая подсказку управления (HUD + 21).
const D = DEPTH.HUD + 30;

// Размеры плашки: под иконкой помещается полное название, а не обрезок, и
// панель читается как список. Размеры — под мышь. Под палец всё в полтора
// раза крупнее (applyScale): на телефоне логический пиксель — около половины
// экранного, и клетка 96x64 выходила с ноготь, а подпись в ней не читалась.
let K = 1;
let BW = 96;
let BH = 64;
let GAP = 10;
const PAD = 20;         // поля панели
let HEAD_H = 44;        // строка заголовка «АРСЕНАЛ» + кнопка закрытия
let CAT_H = 24;         // строка названия категории
let CAT_GAP = 14;       // воздух между категориями
let FOOT_H = 24;        // подсказка «Esc — закрыть»
let MORE_H = 36;        // свёрнутая строка «нет патронов · ещё N ›»

function applyScale(k) {
  K = k;
  BW = Math.round(96 * k);
  BH = Math.round(64 * k);
  GAP = Math.round(10 * k);
  HEAD_H = Math.round(44 * k);
  CAT_H = Math.round(24 * k);
  CAT_GAP = Math.round(14 * k);
  FOOT_H = Math.round(24 * k);
  MORE_H = Math.round(36 * k);
}

/**
 * Длинное название — в две строки: разрыв у пробела или после дефиса,
 * ближе к середине. null — разорвать негде («Самонаводка»).
 */
function twoLines(text) {
  let best = -1;
  for (let i = 1; i < text.length - 1; i++) {
    const c = text[i];
    if ((c === ' ' || c === '-') && (best < 0 || Math.abs(i - text.length / 2) < Math.abs(best - text.length / 2))) best = i;
  }
  if (best < 0) return null;
  return text[best] === ' ' ? `${text.slice(0, best)}\n${text.slice(best + 1)}` : `${text.slice(0, best + 1)}\n${text.slice(best + 1)}`;
}
const fz = (n) => Math.round(n * K);

const SCREEN_MARGIN = 24;      // минимальный отступ панели от краёв экрана
const MAX_COLS_PREFERRED = 6;  // шире панель делать незачем: глаз теряет ряд

export class Inventory {
  constructor(scene) {
    this.scene = scene;
    this.items = [];        // всё созданное — для destroy() при повороте экрана
    this.cells = [];        // {index, weapon, plate, icon, name, ammo, enabled, x, y, tag?}
    this.buttons = {};
    this._open = false;
    this.showEmpty = false;  // раскрыта ли строка «нет патронов»

    this.fix = (o, d = D) => scene.rig.ui(o.setScrollFactor(0).setDepth(d));
    this.baseK = isDesktop() ? 1 : 1.5;
    applyScale(this.baseK);
    this._fitScale();

    this._build();
    this.close();

    // Esc — привычный выход из любого модального окна; в меню он уже так работает
    this._onEsc = () => { if (this._open) this.close(); };
    scene.input.keyboard?.on('keydown-ESC', this._onEsc);
  }

  get isOpen() { return this._open; }

  /**
   * Прокрутки у панели нет, поэтому она обязана влезть в экран целиком:
   * под палец плашки крупные, и при всём реестре (33 ствола, «Полигон»)
   * нижние ряды уезжали за край — долистать до них было нечем. Ужимаем
   * масштаб ступенями, пока панель не встанет, но не мельче 0.8.
   */
  _fitScale() {
    // Под то, что сейчас покажем: оружия с патронами обычно немного — плашки
    // крупнее и подписи читаются; раскрыли пустое — мельче
    const groups = this._groups();
    const availH = CFG.VIEW_H - SCREEN_MARGIN * 2;
    for (let k = K; k > 0.8 && this._panelHeight(groups, this._pickCols(groups)) > availH;) {
      k = Math.max(0.8, Math.round((k - 0.05) * 100) / 100);
      applyScale(k);
    }
  }

  // ------------------------------------------------------------- раскладка

  /**
   * Категории в порядке первого появления: реестр оружия задаёт и порядок
   * разделов, отдельного списка категорий заводить не нужно — он бы разъезжался
   * с реестром (WEAPONS только дописывается в конец). Категория без явной —
   * «взрывное» (умолчание Weapon).
   */
  _groups(all = false) {
    const order = [];
    const byName = new Map();
    const empty = [];
    WEAPONS.forEach((w, index) => {
      if (index >= STANDARD_WEAPON_COUNT && this.scene.match?.mode !== 'range') return;
      if (index >= WORKSHOP_WEAPON_COUNT && !rangeBalance(this.scene)) return;
      // Пустое — не в своей категории, а в общей строке «нет патронов» внизу
      if (!all && this._ammoOf(index) <= 0) { empty.push({ weapon: w, index }); return; }
      const cat = w.category;
      if (!byName.has(cat)) { byName.set(cat, []); order.push(cat); }
      byName.get(cat).push({ weapon: w, index });
    });
    const groups = order.map((name) => ({ name, entries: byName.get(name) }));
    if (empty.length) {
      groups.push(this.showEmpty
        ? { name: 'нет патронов', entries: empty, empty: true }
        : { name: 'нет патронов', entries: [], empty: true, collapsed: empty.length });
    }
    return groups;
  }

  /**
   * Число колонок. Сначала берём компактную сетку, но если панель по высоте
   * не влезает в экран, расширяем её вбок: лучше широкая панель, чем ряды,
   * уехавшие под нижние кнопки.
   */
  _pickCols(groups) {
    const availW = CFG.VIEW_W - SCREEN_MARGIN * 2;
    const availH = CFG.VIEW_H - SCREEN_MARGIN * 2;
    const maxCols = Math.max(1, Math.floor((availW - PAD * 2 + GAP) / (BW + GAP)));
    const biggest = Math.max(1, ...groups.map((g) => g.entries.length));

    let cols = Math.min(maxCols, biggest, MAX_COLS_PREFERRED);
    while (cols < maxCols && this._panelHeight(groups, cols) > availH) cols++;
    return cols;
  }

  _panelHeight(groups, cols) {
    let h = PAD + HEAD_H;
    groups.forEach((g, i) => {
      if (g.collapsed) h += MORE_H;
      else h += CAT_H + Math.ceil(g.entries.length / cols) * (BH + GAP) - GAP;
      if (i < groups.length - 1) h += CAT_GAP;
    });
    return h + FOOT_H + PAD;
  }

  // -------------------------------------------------------------- сборка

  _build() {
    const s = this.scene;
    const W = CFG.VIEW_W, H = CFG.VIEW_H;
    const groups = this._groups();
    const cols = this._pickCols(groups);

    const panelW = PAD * 2 + cols * BW + (cols - 1) * GAP;
    const panelH = this._panelHeight(groups, cols);
    const px = Math.round((W - panelW) / 2);
    const py = Math.max(SCREEN_MARGIN, Math.round((H - panelH) / 2));

    this._buildBackdrop(W, H);

    ensureButton(s, `ui-inv-${panelW}x${panelH}`, panelW, panelH, 'flat');
    this.items.push(this.fix(
      s.add.image(px + panelW / 2, py + panelH / 2, `ui-inv-${panelW}x${panelH}`), D + 1,
    ));

    this.items.push(this.fix(
      s.add.text(px + PAD, py + 14, 'АРСЕНАЛ', font(fz(19), 800, UI.accent)).setOrigin(0, 0), D + 2,
    ));
    this._buildClose(px + panelW - PAD - fz(15), py + 14 + fz(9));

    this.cellKey = `ui-inv-cell-${BW}`;
    ensureButton(s, this.cellKey, BW, BH, 'normal');
    ensureButton(s, `${this.cellKey}-on`, BW, BH, 'active');

    let y = py + PAD + HEAD_H;
    for (const g of groups) {
      // Пустое свёрнуто: одна строка «нет патронов · ещё N ›», тап — раскрыть
      if (g.collapsed) {
        this._buildMore(px + PAD, y, panelW - PAD * 2, g.collapsed);
        y += MORE_H + CAT_GAP;
        continue;
      }
      this.items.push(this.fix(
        s.add.text(px + PAD, y, g.name.toUpperCase(), font(fz(12), 800, UI.textDim))
          .setOrigin(0, 0), D + 2,
      ));
      y += CAT_H;

      g.entries.forEach((entry, k) => {
        const col = k % cols;
        const row = Math.floor(k / cols);
        // Неполный последний ряд центрируем: прижатый влево хвост читается
        // как обрыв списка, а не как его конец.
        const inRow = Math.min(cols, g.entries.length - row * cols);
        const rowW = inRow * BW + (inRow - 1) * GAP;
        const x0 = px + Math.round((panelW - rowW) / 2);
        this._buildCell(entry, x0 + col * (BW + GAP), y + row * (BH + GAP));
      });

      y += Math.ceil(g.entries.length / cols) * (BH + GAP) - GAP + CAT_GAP;
    }

    this.items.push(this.fix(
      s.add.text(px + panelW / 2, py + panelH - PAD - 6, isDesktop() ? 'Esc или клик мимо — закрыть' : 'касание мимо — закрыть',
        font(fz(12), 700, UI.textDim)).setOrigin(0.5, 1), D + 2,
    ));
  }

  /**
   * Затемнение на весь экран. Оно же ловит касание мимо панели: собственного
   * «фона» у сцены нет, а ловить pointerdown глобально нельзя — тот же тап,
   * которым инвентарь открыли, закрыл бы его в этом же кадре.
   */
  _buildBackdrop(W, H) {
    const back = this.scene.add.rectangle(0, 0, W, H, 0x070a10, 0.55).setOrigin(0, 0);
    back.setInteractive({ useHandCursor: false });
    back.on('pointerdown', () => this.close());
    this.backdrop = this.fix(back, D);
    this.items.push(this.backdrop);
  }

  _buildClose(cx, cy) {
    const s = this.scene;
    const r = fz(15);
    ensureRoundButton(s, `ui-inv-close-${r}`, r, 'primary');
    const img = this.fix(s.add.image(cx, cy, `ui-inv-close-${r}`), D + 2);
    img.setInteractive(new Phaser.Geom.Circle(img.width / 2, img.height / 2, r),
      Phaser.Geom.Circle.Contains);
    img.on('pointerdown', () => { img.setScale(0.94); });
    img.on('pointerup', () => { img.setScale(1); this.close(); });
    img.on('pointerout', () => img.setScale(1));
    this.items.push(img);
    this.items.push(this.fix(s.add.text(cx, cy - 1, '✕', font(fz(15), 800)).setOrigin(0.5), D + 3));
    this.buttons.close = { x: cx, y: cy };
  }

  /** Свёрнутая строка пустого оружия: тап — раскрыть (панель пересобирается). */
  _buildMore(x, y, w, n) {
    const s = this.scene;
    const t = this.fix(s.add.text(x + w / 2, y + MORE_H / 2, `нет патронов · ещё ${n} ›`,
      font(fz(15), 800, UI.accent)).setOrigin(0.5), D + 2);
    const zone = this.fix(s.add.zone(x, y, w, MORE_H).setOrigin(0, 0).setInteractive({ useHandCursor: true }), D + 2);
    zone.on('pointerup', () => { this.showEmpty = true; this._rebuild(); });
    this.items.push(t, zone);
    this.buttons.more = { x: x + w / 2, y: y + MORE_H / 2 };
  }

  /** Собрать панель заново по текущему запасу (открыта — остаётся открытой). */
  _rebuild() {
    const open = this._open;
    for (const o of this.items) o.destroy();
    this.items = [];
    this.cells = [];
    this.buttons = {};
    applyScale(this.baseK);
    this._fitScale();
    this._build();
    if (open) {
      this.refresh();
      for (const o of this.items) o.setVisible(true);
    } else {
      for (const o of this.items) o.setVisible(false);
    }
  }

  _buildCell({ weapon, index }, x, y) {
    const s = this.scene;
    const cx = x + BW / 2;

    const plate = this.fix(s.add.image(cx, y + BH / 2, this.cellKey), D + 1);
    plate.setInteractive({ useHandCursor: true });
    plate.on('pointerdown', () => plate.setScale(0.94).setTint(0xc9c9c9));
    const release = () => plate.setScale(1).clearTint();
    plate.on('pointerout', release);
    plate.on('pointerup', () => { release(); this._choose(index); });

    // Иконки может не быть (assets собираются отдельным скриптом и файла
    // может не оказаться) — тогда рисуем юникодный значок из реестра.
    const name = this.fix(s.add.text(cx, y + fz(43), weapon.name, font(fz(12), 700, UI.textDim))
      .setOrigin(0.5, 0), D + 2);
    // Длинное название («Магнитная мина», «Сплит-ракета») — в две строки
    // кеглем мельче, значок чуть меньше и выше; разорвать негде — только
    // мельче. Обрезки нет: иначе не понять, что это за оружие
    let two = false;
    if (name.width > BW - 8) {
      const split = twoLines(name.text);
      if (split) {
        two = true;
        name.setText(split).setFontSize(fz(11)).setAlign('center').setLineSpacing(-3).setY(y + fz(34));
      }
      if (name.width > BW - 8) name.setScale((BW - 8) / name.width);
    }
    const iy = y + fz(two ? 19 : 24);
    const iconKey = weaponIcon(s, weapon);
    const icon = iconKey
      ? this.fix(s.add.image(cx, iy, iconKey).setOrigin(0.5)
        .setScale(fitScale(s, iconKey, fz(two ? 30 : 38))), D + 2)
      : this.fix(s.add.text(cx, iy, weapon.icon, font(fz(two ? 17 : 20), 800)).setOrigin(0.5), D + 2);

    // Номер клавиши: с клавиатуры оружие по-прежнему выбирается цифрами
    if (index < 9) {
      // Цифра — горячая клавиша; под пальцами клавиш нет
      if (isDesktop()) {
        this.items.push(this.fix(s.add.text(x + 7, y + 3, `${index + 1}`,
          font(10, 700, UI.textDim)).setOrigin(0, 0), D + 2));
      }
    }
    const ammo = this.fix(s.add.text(x + BW - fz(7), y + fz(3), '', font(fz(12), 800, UI.accent))
      .setOrigin(1, 0), D + 2);

    this.items.push(plate, icon, name, ammo);
    // Полоска редкости внизу плашки: обычному не нужна
    const rar = WEAPON_RARITY[weapon.rarity];
    if (rar && weapon.rarity !== 'common') {
      this.items.push(this.fix(s.add.rectangle(cx, y + BH - fz(5), BW - fz(22), fz(4), rar.color)
        .setOrigin(0.5), D + 2));
    }
    this.cells.push({ index, weapon, plate, icon, name, ammo, enabled: true, x, y });
    this.buttons[weapon.id] = { x: cx, y: y + BH / 2 };
  }

  // ------------------------------------------------------------- поведение

  _choose(index) {
    const cell = this.cells.find((c) => c.index === index);
    if (cell && !cell.enabled) return;    // пустое оружие не выбирается
    // Ход ушёл, пока панель была открыта (таймер, бот, соперник по сети):
    // чужой команде ствол не меняем — TurnManager правит того, чей ход
    if (!this.scene.canPlayerAct?.()) { this.close(); return; }
    this.scene.turn?.setWeaponIndex(index);
    this.close();
  }

  /** Сколько патронов у текущей команды. Infinity — безлимитное оружие. */
  _ammoOf(index) {
    // HUD (а с ним и арсенал) создаётся раньше TurnManager
    const turn = this.scene.turn;
    return turn ? turn.ammoOf(index) : Infinity;
  }

  /** Перечитать патроны и подсветить выбранное. Вызывается при каждом открытии. */
  refresh() {
    const current = this.scene.turn?.weaponIndex;
    const guests = this.scene.loadout ?? [];
    for (const c of this.cells) {
      // Арсенал боя — звёздочкой: «это у обеих сторон только в этом бою»
      if (guests.includes(c.weapon.id) && !c.tag) {
        c.tag = this.fix(this.scene.add.text(c.x + fz(8), c.y + fz(22), '★', font(fz(16), 800, '#ffd23f'))
          .setOrigin(0.5), D + 3);
        this.items.push(c.tag);
      }
      const n = this._ammoOf(c.index);
      const empty = n <= 0;
      const on = c.index === current && !empty;

      c.enabled = !empty;
      c.plate.setTexture(on ? `${this.cellKey}-on` : this.cellKey);
      c.plate.setAlpha(empty ? 0.35 : 1);
      c.plate.input.enabled = !empty;
      c.ammo.setText(Number.isFinite(n) ? `${n}` : '∞');
      // На выбранной плашке фон янтарный — светлый текст на нём не читается
      c.ammo.setColor(empty ? '#ff7b7b' : on ? '#2a1c06' : UI.accent);
      c.name.setColor(on ? '#2a1c06' : UI.textDim);
      c.name.setAlpha(empty ? 0.5 : 1);
      if (c.icon.setColor) c.icon.setColor(on ? '#2a1c06' : UI.text);
      c.icon.setAlpha(empty ? 0.4 : 1);
    }
  }

  open() {
    if (this._open) return;
    // Запас поменялся с прошлого раза — сверху то, что есть; пустое свёрнуто
    this.showEmpty = false;
    this._rebuild();
    this._open = true;
    this.refresh();
    for (const o of this.items) o.setVisible(true);
  }

  close() {
    this._open = false;
    for (const o of this.items) o.setVisible(false);
  }

  toggle() { if (this._open) this.close(); else this.open(); }

  destroy() {
    this.scene.input.keyboard?.off('keydown-ESC', this._onEsc);
    for (const o of this.items) o.destroy();
    this.items = [];
    this.cells = [];
    this.buttons = {};
    this._open = false;
  }
}
