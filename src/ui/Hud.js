/**
 * Интерфейс боя (HUD): ход, таймер, здоровье команд, ветер, оружие,
 * тач-кнопки, служебные кнопки, памятка управления.
 *
 * Экспорт: Hud, TOP_H. Создаёт и пересобирает GameScene (create, relayout
 * при повороте экрана: destroy() + new Hud). Читают: GameScene, AimController
 * (isOverUI, padHit, padCancelHit, padPull/padCancelOn/padFloat), Coach,
 * Tips, тесты (buttons, strip, stick, slingPad, slot, powerBar, hand, turnText,
 * windText, helpVisible, uiRects, inventory, desktop, compact).
 *
 * Сам класс — только сборка и цикл; методы по темам — миксины в src/ui/hud/:
 *   topBar.js  верхняя панель        buttons.js  тач-кнопки и их нажатие
 *   pads.js    стик и рычаг рогатки  service.js  служебные кнопки, эмоции, сеть
 *   help.js    памятка и подсказка   weapons.js  оружие, заряд, патроны, тросы
 *   hand.js    карточка «что сейчас»    layout.js  TOP_H, координаты и слои HUD
 *
 * Три раскладки, выбор в конструкторе:
 *   compact — телефон на арене с крюком (scene.sling): стик, рогатка или
 *             кнопки, лента оружия, карточка ствола и хода внизу между
 *             пальцами (hand), служебные кнопки под «⋯»;
 *   desktop — мышь: служебная полоса и плашка оружия, без тач-кнопок
 *             (this.buttons нет, есть powerBar — tests/desktop.mjs);
 *   touch   — обычный телефон: кнопки ходьбы, угла, «Огонь», прыжок.
 * Порядок сборки — инвариант: кнопки → служебный ряд → памятка → оружие.
 * Служебный ряд пишет в this.buttons (их создают кнопки) и serviceEnd/
 * serviceLeft, по которым встаёт оружие. Порядок создания объектов к тому
 * же задаёт порядок отрисовки внутри одного depth.
 *
 * Всё живёт в интерфейсной камере (rig.ui): не масштабируется зумом и не
 * трясётся при взрывах. Container не используем — хит-тест интерактивных
 * объектов внутри контейнера ведёт себя непредсказуемо. Каждый объект
 * проходит через this.fix — так destroy() находит всё для пересборки.
 *
 * uiRects — [{x, y, w, h, round?}] в координатах интерфейса: касание в них
 * не целится и не двигает камеру (isOverUI). Спрятанная кнопка выключается
 * через rect.h = 0. Пересборка HUD начинает новый массив — прямоугольники,
 * добавленные снаружи (Tips), в нём пропадают.
 *
 * Кнопки — картинки из theme.js: скруглённые плашки с фаской и тенью.
 * Русские строки — ключи словаря src/i18n/en.js.
 */
import { CFG, DEPTH } from '../config.js';
import { Inventory } from './Inventory.js';
import { isDesktop } from '../platform/device.js';
import { TOP_H } from './hud/layout.js';
import { topBar } from './hud/topBar.js';
import { buttons } from './hud/buttons.js';
import { pads } from './hud/pads.js';
import { service } from './hud/service.js';
import { help } from './hud/help.js';
import { weapons } from './hud/weapons.js';
import { hand } from './hud/hand.js';
import { mixin } from '../core/mixin.js';

export { TOP_H };

export class Hud {
  constructor(scene) {
    this.scene = scene;
    this.uiRects = [];
    this.holdButtons = [];

    const W = CFG.VIEW_W;
    const H = CFG.VIEW_H;
    // Через fix проходит каждый объект интерфейса, поэтому здесь же он и
    // запоминается: иначе пересобрать HUD после поворота экрана нечем.
    this.items = [];
    this.fix = (o, d = DEPTH.HUD) => {
      this.items.push(o);
      return scene.rig.ui(o.setScrollFactor(0).setDepth(d));
    };

    this.desktop = isDesktop();
    // Арена с крюком на телефоне: рогатка и тап вместо «Огня» и стрелок
    // угла, кнопок втрое меньше, раскладка годится и вертикальному экрану
    this.compact = !this.desktop && !!scene.sling;

    // Инвентарь создаётся до плашки оружия: она его открывает
    this.inventory = new Inventory(scene);
    if (this.compact) {
      this._buildTopBarCompact(W);
      this._buildCompactControls(W, H);
      this._buildCompactService(W, H);
      this._buildHelp(W, H);
      // Оружие — лентой под верхней панелью: низ остаётся стику и рычагу
      this._buildWeaponStrip(W);
      this._buildHand(W, H);
      this._buildPowerBar();
    } else if (this.desktop) {
      this._buildTopBar(W);
      // На ПК крупные кнопки под пальцы не нужны: ходьба, прицел и выстрел
      // — мышью и клавиатурой, внизу только плашка оружия и служебная полоса
      this._buildDesktopBar(W, H);
      this._buildHelp(W, H);
      this._buildWeapons(W, H);
      this._buildPowerBar();
    } else {
      this._buildTopBar(W);
      this._buildControls(W, H);
      // Оружие — после служебных кнопок: на узком экране плашка уступает
      // им место, а для этого надо знать, где они кончились
      this._buildTouchService(W, H);
      this._buildHelp(W, H);
      this._buildWeapons(W, H);
    }

    // Кнопки повтора дуэли стоят от карточки ствола (game/duelUi.js)
    scene._placeDuelButtons?.(this);
    scene.input.on('pointerup', this._releaseAll, this);
    scene.input.on('pointerupoutside', this._releaseAll, this);
  }

  /** Попал ли указатель в интерфейс — тогда это не прицеливание и не камера. */
  isOverUI(pointer) {
    // Указатель — в координатах канваса, интерфейс — внутри рамки
    const { x: px, y: py } = this.scene.rig.uiPoint(pointer);
    if (py < TOP_H) return true;
    if (this.helpVisible) return true;   // подсказка перекрывает всё поле
    if (pointer.isDown && this._swallowDown != null && pointer.downTime === this._swallowDown) return true;
    if (this.inventory?.isOpen) return true;   // и арсенал тоже
    if (this.moreOpen || this.emotesOpen) return true;   // касание мимо их закрывает
    for (const r of this.uiRects) {
      // Круглые кнопки и проверяются по кругу: по прямоугольнику углы
      // «Огня» и «Прыжка» задевали бы соседа, которого там нет.
      if (r.round) {
        const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
        if (Math.hypot(px - cx, py - cy) <= r.w / 2) return true;
      } else if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
        return true;
      }
    }
    return false;
  }

  /** Каждый кадр (GameScene.update): всё, что зависит от хода и ввода. */
  update() {
    const scene = this.scene;
    const turn = scene.turn;

    if (this.turnText) this._updateTurn(scene);
    if (this.hookGfx) this._updateHooks(scene);
    if (this.hintText) this._updateHint(scene);
    if (this.padGfx) this._drawSlingPad(scene);
    if (this.strip) this._drawStrip(scene);
    if (this.hand) this._updateHand(scene);
    if (this.stickGfx) this._drawStick();
    if (this.moveControls) this._dimControls(scene);

    this._updateTimer(turn);
    this._updateWind(scene.wind);
    this._updateTeams(scene);
    this._updateCharge(scene);
    this._updateAmmo(turn);
  }

  /** Снести интерфейс целиком — перед пересборкой под новый размер экрана. */
  destroy() {
    this.inventory?.destroy();
    this.inventory = null;
    this.scene.input.off('pointerup', this._releaseAll, this);
    this.scene.input.off('pointerupoutside', this._releaseAll, this);
    if (this._closeHelp) this.scene.input.off('pointerdown', this._closeHelp);
    if (this._closeMenus) this.scene.input.off('pointerdown', this._closeMenus);
    if (this._stickMove) {
      this._stickUp();
      this.scene.input.off('pointermove', this._stickMove);
      this.scene.input.off('pointerup', this._stickUp);
      this.scene.input.off('pointerupoutside', this._stickUp);
    }
    for (const o of this.items) o.destroy();
    this.items = [];
    this.holdButtons = [];
    this.uiRects = [];
    this.helpPanel = [];
  }
}

// Методы по темам — на прототип, как если бы они были написаны в классе
mixin(Hud, topBar, buttons, pads, service, help, weapons, hand);
