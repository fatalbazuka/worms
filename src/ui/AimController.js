/**
 * Прицеливание и протяжка камеры: весь ввод указателем по полю боя.
 *
 * Экспорт: AimController (GameScene: this.aim). Снаружи читают и зовут:
 * computeShot(), cancel(), update(); поля crosshair, mode, desktop,
 * padHint/padHintDir (Hud.padHit/_drawSlingPad), _hints (Coach, шаг «Трос»).
 * CameraRig зовёт cancel() при пинче.
 *
 * Схемы (какая работает — решают scene.slingAim и платформа):
 *
 * 1. Мышь на ПК (this.desktop): боец смотрит на курсор (aimAtPointer), ЛКМ
 *    в свой ход — набор силы (mode 'charge', scene.mouseFire; выстрел на
 *    отпускании делает GameScene), ПКМ/средняя или ЛКМ в чужой ход — карта.
 * 2. Кнопки (телефон без рогатки): угол — ▲▼ HUD, сила — удержание «Огонь»
 *    (scene.charging); здесь только рисуются прицел и шкала силы.
 * 3. Свайп по бойцу (там же, одновременно с кнопками): направление — угол,
 *    длина — сила, отпустил — выстрел. Мировые координаты.
 * 4. Рогатка (scene.slingAim, по умолчанию на арене с крюком): тянешь НАЗАД,
 *    от цели; длина натяжения в экранных пикселях — сила, отпустил —
 *    выстрел; вернул палец в круг или на «✕» рычага — отмена. Хват — тремя
 *    способами: рычаг HUD над прыжком (hud.padHit, главный: в бойца
 *    попадать не надо), сам боец (быстрый мазок с него — это камера, а не
 *    натяжение) и «с любого места» (scene.aimAnywhere: повёл пальцем по
 *    полю в свой ход — рычаг вырастает под пальцем, hud.padFloat).
 *
 * Тап в полёте (сплит-ракета, граната, овца — scene.canSplit/trySplit):
 * только короткий тап, как у троса — нажал и отпустил без сдвига, быстрее
 * TAP_TIME; палец, который ведёт камеру, снаряд не трогает.
 *
 * Крюк (где scene.hookPerTurn > 0): касание поля без движения, короче
 * TAP_TIME, — трос в эту точку (scene.tryHook). Пока палец прижат, виден
 * пунктир до точки зацепа; повёл пальцем — это уже протяжка камеры.
 *
 * Что рисуется: прицел-крестик на постоянном расстоянии и шкала «шариков»
 * силы, как в оригинале; подсказка рогатки («палец» тянет сам) и точки для
 * троса новичку; начало дуги у брошенного рукой (граната, батут) и у
 * лазера; метка цели у авиаудара и телепорта. Траектории до точки падения
 * нет: куда упадёт снаряд с поправкой на ветер, игрок угадывает сам.
 *
 * Граница с игрой: наружу выстрел уходит только через
 * scene.fireActiveWorm(vx, vy) (там же снимается команда для сети); кроме
 * этого контроллер пишет лишь scene.aimAngle, worm.facing, scene.mouseFire
 * и hud.padPull/padCancelOn/padFloat.
 *
 * Подводные камни:
 * - pointer.worldX/worldY смотрит на камеру неба — мировая точка только
 *   через rig.worldPoint(pointer). Натяжение рогатки — в экранных px: в мире
 *   рисовать с делением на rig.zoom.
 * - computeShot (рогатка: длина ↔ сила) обращена в coachAim.solveShot —
 *   менять обе вместе.
 * - onDown молчит над интерфейсом (hud.isOverUI) и во время пинча; второй
 *   палец отменяет начатое прицеливание.
 * - Жест ведёт один палец (pointerId из onDown): pointermove/pointerup
 *   приходят от всех пальцев сцены, чужие (стик, кнопки) onMove/onUp
 *   пропускают — иначе отпущенный стик стрелял из натянутой рогатки.
 *
 * Здесь — ввод (жест и его состояние) и цикл update(); всё рисование —
 * миксин aimDraw.js на том же прототипе.
 */
import { CFG, DEPTH } from '../config.js';
import { isDesktop } from '../platform/device.js';
import { aimDraw } from './aimDraw.js';
import { mixin } from '../core/mixin.js';

export class AimController {
  constructor(scene) {
    this.scene = scene;
    // 'aim' — тянут свайп или рогатку, 'pan' — камеру (или возможный тап
    // троса), 'charge' — ЛКМ набирает силу на ПК, null — ничего
    this.mode = null;
    this.startX = 0; this.startY = 0;
    this.dragX = 0; this.dragY = 0;

    this.gfx = scene.rig.world(scene.add.graphics().setDepth(DEPTH.AIM));

    // На ПК своя схема: прицел — курсором, сила — удержанием левой кнопки,
    // карта тянется правой или средней. Свайп по бойцу там не нужен.
    this.desktop = isDesktop();
    if (this.desktop) scene.input.mouse?.disableContextMenu();

    scene.input.on('pointerdown', this.onDown, this);
    scene.input.on('pointermove', this.onMove, this);
    scene.input.on('pointerup', this.onUp, this);
    scene.input.on('pointerupoutside', this.onUp, this);
  }

  get worm() { return this.scene.turn.activeWorm; }

  origin() {
    const w = this.worm;
    return w ? { x: w.x, y: w.centerY } : { x: 0, y: 0 };
  }

  onDown(pointer) {
    if (this.scene.hud.isOverUI(pointer) || this.scene.rig.pinching) return;
    // Жест ведёт этот палец: движения и отпускание других (стик, кнопки)
    // его не трогают — см. onMove/onUp
    this.pointerId = pointer.id;
    // Свой снаряд с тапом в полёте (сплит, граната, овца…): срабатывает от
    // КОРОТКОГО тапа — нажал и отпустил без сдвига (onUp). Повёл пальцем —
    // это камера, снаряд летит дальше
    this.splitTap = this.scene.canSplit?.()
      ? { x: pointer.x, y: pointer.y, at: performance.now(), id: pointer.id } : null;
    if (this.desktop) { this._mouseDown(pointer); return; }

    const w = this.worm;
    const canAim = this.scene.canPlayerAct() && w && w.alive;
    const o = this.origin();
    // pointer.worldX смотрит на камеру неба — мировую точку берём у рига
    const p = this.scene.rig.worldPoint(pointer);

    // Отход после выстрела: рычаг стал кнопкой «ГОТОВО» — закончить ход раньше
    if (this.scene.turn.retreating && this.scene.hud.padHit?.(pointer) && this.scene.canEndRetreat()) {
      this.scene.endRetreat();
      return;
    }
    // Бита и апперкот: натяжки нет — рычаг или касание бойца работают как
    // кнопка шкалы удара (game/input.js tapTiming); остальное — камера
    if (this.scene.turn.weapon?.timing) {
      const rig = this.scene.rig;
      const onWorm = w && Math.hypot(pointer.x - rig.screenX(o.x), pointer.y - rig.screenY(o.y)) <= CFG.SLING_GRAB;
      if (canAim && (this.scene.hud.padHit?.(pointer) || onWorm)) { this.scene.tapTiming(); return; }
      this._beginPan(pointer);
      return;
    }

    if (this.scene.slingAim) {
      // Рычаг: касание в нём — всегда натяжение, без угадывания по скорости
      // Тренировка: до шага «Выстрел» рычаг заперт
      const locked = Boolean(this.scene.coach?.lockShot);
      if (this.scene.hud.padHit?.(pointer)) {
        if (canAim && !locked && !w.zip && !this.scene.turn.retreating) {
          this._startPull(pointer.x, pointer.y, true);
          this.pad = true;
          this.scene.haptic?.('tap');
        }
        return;
      }
      // Рогатка: хват и натяжение — в экранных пикселях, зум не мешает
      const rig = this.scene.rig;
      const sx = rig.screenX(o.x), sy = rig.screenY(o.y);
      const grab = canAim && !locked && !w.zip && !this.scene.turn.retreating
        && Math.hypot(pointer.x - sx, pointer.y - sy) <= CFG.SLING_GRAB;
      if (grab) {
        // Пока не ясно, натяжение это или мазок по камере, начавшийся на
        // бойце: решит скорость пальца в первые полторы десятых секунды
        this._startPull(pointer.x, pointer.y, false);
        this.downPointer = { x: pointer.x, y: pointer.y };
      } else {
        this._beginPan(pointer);
        // «С любого места»: в свой ход касание поля — возможное натяжение.
        // Не сдвинул палец — это по-прежнему тап (трос); сдвинул — рогатка
        // вырастает под пальцем. Камера в свой ход — двумя пальцами
        this.anyStart = Boolean(this.scene.aimAnywhere && canAim && !locked && !w.zip
          && !this.scene.turn.retreating);
        if (this.anyStart && !this.tap) {
          this.scene.rig.panEnd();
          this.tap = { x: pointer.x, y: pointer.y, moved: false, at: performance.now() };
        }
      }
      return;
    }

    const near = canAim && Math.hypot(p.x - o.x, p.y - o.y) <= CFG.AIM_GRAB_RADIUS;

    if (near) {
      this.mode = 'aim';
      this.startX = p.x;
      this.startY = p.y;
      this.dragX = 0; this.dragY = 0;
    } else {
      this._beginPan(pointer);
    }
  }

  /**
   * Касание мимо бойца: протяжка камеры. Там, где есть крюк, она начинается
   * не сразу, а когда палец действительно поехал, — до того это возможный
   * тап, то есть крюк.
   */
  _beginPan(pointer) {
    this.mode = 'pan';
    if (this.scene.hookPerTurn > 0) {
      this.tap = { x: pointer.x, y: pointer.y, moved: false, at: performance.now() };
    } else {
      this.tap = null;
      this.scene.rig.panStart(pointer);
    }
  }

  onMove(pointer) {
    if (this.splitTap && pointer.id === this.splitTap.id
      && Math.hypot(pointer.x - this.splitTap.x, pointer.y - this.splitTap.y) >= CFG.TAP_MOVE) this.splitTap = null;
    if (this.desktop && this.mode !== 'pan') this.aimAtPointer(pointer);
    if (!this.mode || !pointer.isDown) return;
    if (!this._ownPointer(pointer)) return;

    if (this.mode === 'pan') {
      if (this.tap && !this.tap.moved) {
        if (Math.hypot(pointer.x - this.tap.x, pointer.y - this.tap.y) < CFG.TAP_MOVE) return;
        this.tap.moved = true;
        if (this.anyStart) {
          this._beginAnywhere();
          // Быстрый жест приходит одним-двумя событиями: это движение — уже
          // натяжение, иначе короткий рывок не стрелял
          if (this.mode === 'aim') this.onMove(pointer);
          return;
        }
        this.scene.rig.panStart(pointer);
      }
      this.scene.rig.panMove(pointer);
      return;
    }
    if (this.scene.rig.pinching) { this.cancel(); return; }

    if (this.scene.slingAim && this.pad) {
      // Рычаг короче рогатки: его ход растягиваем до полной силы рогатки
      const dx = pointer.x - this.startX, dy = pointer.y - this.startY;
      this.scene.hud.padPull = { dx, dy };
      // Палец на круге «✕» — отпустит без выстрела
      const hud = this.scene.hud;
      const inCancel = hud.padCancelHit?.(pointer) ?? false;
      if (inCancel && !hud.padCancelOn) this.scene.haptic?.('warn');
      hud.padCancelOn = inCancel;
      const k = CFG.SLING_MAX / CFG.SLING_PAD_MAX;
      this.dragX = dx * k; this.dragY = dy * k;
      if (Math.hypot(this.dragX, this.dragY) > CFG.SLING_MIN) this.wasOut = true;
      return;
    }
    if (this.scene.slingAim) {
      this.dragX = pointer.x - this.startX;
      this.dragY = pointer.y - this.startY;
      const len = Math.hypot(this.dragX, this.dragY);
      if (!this.armed) {
        const quick = performance.now() - this.downAt < CFG.SLING_FLICK_MS;
        if (quick && len > CFG.SLING_FLICK_PX) {
          // Быстрый мазок: это камеру тянули. Переводим в протяжку с той
          // точки, где палец коснулся, — кадр не дёрнется
          this.mode = 'pan';
          this.tap = null;
          this.dragX = 0; this.dragY = 0;
          this.scene.rig.panStart(this.downPointer);
          this.scene.rig.panMove(pointer);
          return;
        }
        if (!quick) this.armed = true;
      }
      if (len > CFG.SLING_MIN) this.wasOut = true;
      return;
    }
    const p = this.scene.rig.worldPoint(pointer);
    this.dragX = p.x - this.startX;
    this.dragY = p.y - this.startY;
  }

  /**
   * Протяжка по полю стала натяжением: дальше она ведёт себя как рычаг,
   * только рычаг нарисован там, где палец коснулся экрана.
   */
  _beginAnywhere() {
    const t = this.tap;
    this.anyStart = false;
    this.tap = null;
    this._startPull(t.x, t.y, true);
    this.pad = true;
    this.scene.hud.padFloat = this.scene.rig.uiPoint(t);
    this.scene.haptic?.('tap');
  }

  /**
   * Начало натяжения рогатки из точки x, y (экранные px). armed — уже ясно,
   * что это натяжение (рычаг, «с любого места»): минимальное удержание
   * SLING_MIN_HOLD тогда считается набранным. Хват за бойца — не armed:
   * решит скорость пальца (onMove).
   */
  _startPull(x, y, armed) {
    this.mode = 'aim';
    this._lastStep = 0;
    this.startX = x; this.startY = y;
    this.dragX = 0; this.dragY = 0;
    this.armed = armed;
    this.downAt = armed ? performance.now() - CFG.SLING_MIN_HOLD : performance.now();
    this.wasOut = false;
  }

  /** Палец ушёл с рычага: HUD перестаёт рисовать натяжку и круг «✕». */
  _releasePad() {
    const hud = this.scene.hud;
    this.pad = false;
    hud.padPull = null;
    hud.padCancelOn = false;
    hud.padFloat = null;
  }

  /** Жест кончился (выстрел, отмена, отпустили). */
  _endGesture() {
    this.mode = null;
    this.dragX = 0; this.dragY = 0;
    this.gfx.clear();
  }

  /**
   * Палец — тот, что начал жест. Второй палец на стике или кнопке шлёт свои
   * pointermove/pointerup на всю сцену: без этой проверки шаг стиком
   * перетягивал натяжение рогатки к себе, а отпущенный стик стрелял.
   */
  _ownPointer(pointer) {
    return !pointer || this.pointerId == null || pointer.id === this.pointerId;
  }

  onUp(pointer) {
    if (!this._ownPointer(pointer)) return;
    this.pointerId = null;
    const st = this.splitTap;
    this.splitTap = null;
    if (st && st.id === pointer.id && performance.now() - st.at < CFG.TAP_TIME && this.scene.trySplit?.()) {
      this.scene.rig.panEnd();
      this.mode = null; this.tap = null; this.anyStart = false;
      return;
    }
    this.scene.rig.panEnd();
    this.anyStart = false;
    // Палец не двигался и не задержался — это тап: трос в сторону точки.
    // Подержал и отпустил — передумал, ничего не делаем. Только в свой ход:
    // tryHook/canHook открыты и боту (canAct), и тап по полю в ход бота
    // кидал трос ЕГО бойцом в точку пальца
    if (this.mode === 'pan' && this.tap && !this.tap.moved
      && performance.now() - this.tap.at < CFG.TAP_TIME && this.scene.canPlayerAct()) {
      const p = this.scene.rig.worldPoint(this.tap);
      this.scene.tryHook(p.x, p.y);
    }
    this.tap = null;
    if (this.mode === 'charge') this.scene.mouseFire = false;
    const cancelled = this.pad && this.scene.hud.padCancelOn;
    if (this.pad) this._releasePad();
    if (this.mode === 'aim' && cancelled) { this._endGesture(); return; }
    if (this.mode === 'aim') {
      const shot = this.computeShot();
      // Отпустил до того, как стало ясно, что это натяжение, или всё касание
      // было коротким мазком — не стреляем
      if (shot && this.scene.slingAim
        && (!this.armed || performance.now() - this.downAt < CFG.SLING_MIN_HOLD)) {
        this._endGesture();
        return;
      }
      if (shot) {
        // Синхронизируем угол кнопочной схемы со свайпом, иначе после
        // выстрела свайпом ▲▼ продолжали бы крутить со старого значения
        const w = this.worm;
        if (w) {
          w.facing = shot.vx >= 0 ? 1 : -1;
          this.scene.aimAngle = Phaser.Math.Clamp(
            Math.atan2(-shot.vy, Math.abs(shot.vx)),
            -CFG.AIM_ANGLE_LIMIT, CFG.AIM_ANGLE_LIMIT,
          );
        }
        if (this.scene.slingAim) this.scene.fx.sound('twang');
        // Бита и апперкот бьют только шкалой удара, не жестом
        if (!this.scene.turn.weapon?.timing) this.scene.fireActiveWorm(shot.vx, shot.vy);
      }
    }
    this._endGesture();
  }

  // ------------------------------------------------------- мышь на ПК

  /**
   * Левая кнопка в свой ход — набор силы (отпустил — выстрел), в чужой —
   * протяжка карты. Правая и средняя тянут карту всегда.
   */
  _mouseDown(pointer) {
    const left = pointer.leftButtonDown?.() ?? true;
    const w = this.worm;
    if (left && this.scene.canPlayerAct() && w && w.alive) {
      this.aimAtPointer(pointer);
      this.mode = 'charge';
      this.scene.mouseFire = true;
      return;
    }
    this._beginPan(pointer);
  }

  /** Боец смотрит на курсор: разворот и угол — как если бы целился рукой. */
  aimAtPointer(pointer) {
    const scene = this.scene;
    const w = this.worm;
    if (!w || !w.alive || !scene.canPlayerAct()) return;
    if (scene.hud.isOverUI(pointer)) return;
    const o = this.origin();
    const p = scene.rig.worldPoint(pointer);
    const dx = p.x - o.x, dy = p.y - o.y;
    if (Math.hypot(dx, dy) < 12) return;   // курсор на самом бойце — угол не определён
    if (Math.abs(dx) > 3) w.facing = dx >= 0 ? 1 : -1;
    scene.aimAngle = Phaser.Math.Clamp(Math.atan2(-dy, Math.abs(dx)),
      -CFG.AIM_ANGLE_LIMIT, CFG.AIM_ANGLE_LIMIT);
  }

  /** Бросить начатый жест без выстрела (пинч, смена хода, поворот экрана, тесты). */
  cancel() {
    if (this.mode === 'charge') this.scene.mouseFire = false;
    if (this.pad) this._releasePad();
    this.tap = null;
    this.anyStart = false;
    this.splitTap = null;   // пинч — не тап по своему снаряду
    this._endGesture();
  }

  /** Вектор выстрела из текущего свайпа, либо null, если свайп слишком короткий. */
  computeShot() {
    const len = Math.hypot(this.dragX, this.dragY);
    if (this.scene.slingAim) {
      // Рогатка: летит в сторону, обратную натяжению
      if (len < CFG.SLING_MIN) return null;
      const k = Math.min(1, (len - CFG.SLING_MIN) / (CFG.SLING_MAX - CFG.SLING_MIN));
      const power = Math.max(CFG.CHARGE_MIN, k) * CFG.AIM_MAX_POWER;
      const dirX = -this.dragX / len, dirY = -this.dragY / len;
      return { vx: dirX * power, vy: dirY * power, power, angle: Math.atan2(-dirY, dirX) };
    }
    if (len < CFG.AIM_MIN_DRAG) return null;

    const sign = CFG.AIM_INVERT ? -1 : 1;
    const dirX = (this.dragX / len) * sign;
    const dirY = (this.dragY / len) * sign;
    const power = Math.min(len, CFG.AIM_MAX_DRAG) / CFG.AIM_MAX_DRAG * CFG.AIM_MAX_POWER;

    return {
      vx: dirX * power,
      vy: dirY * power,
      power,
      angle: Math.atan2(-dirY, dirX),
    };
  }

  update() {
    this.gfx.clear();
    // Подпись отмены живёт кадр: её снова поставит _drawSwipe, пока тянут
    if (this._cancelShown) this._cancelShown = false;
    else this.cancelText?.setVisible(false);
    const w = this.worm;
    const scene = this.scene;
    this.voodooLabel?.setVisible(false);   // покажет _drawVoodoo, если луч на ком-то
    // Ход соперника по сети: его прицел и заряд приходят живьём и рисуются
    // так же, как свои, — только читать их надо из remote*, а не из ввода
    if (w && scene.remoteAim && scene.awaitingPeer?.() && scene.turn.state === 'aim') {
      this._drawButtonAim(scene.remoteCharge);
      return;
    }
    if (!w || !scene.canPlayerAct()) {
      this.timingLabel?.setVisible(false);
      if (this.crosshair) this.crosshair.setVisible(false);
      this.hintLabel?.setVisible(false);
      return;
    }

    // Бита и апперкот: вместо прицела — шкала удара над бойцом (в отходе бить уже нечем)
    const timing = scene.turn.weapon?.timing && !scene.turn.retreating;
    if (!timing) this.timingLabel?.setVisible(false);
    if (timing) {
      if (this.crosshair) this.crosshair.setVisible(false);
      this.hintLabel?.setVisible(false);
      this._drawTiming();
      return;
    }
    // Свайп имеет приоритет; иначе показываем прицел кнопочной схемы
    if (this.mode === 'aim') { this.padHint = null; this.hintLabel?.setVisible(false); this._drawSwipe(); }
    else if (scene.slingAim && !this.desktop && !scene.charging) {
      // У рогатки прицела «в покое» нет: направления ещё никто не задал
      if (this.crosshair) this.crosshair.setVisible(false);
      this._drawSlingHint();
      this._drawHookHints();
      this._drawHookPreview();
    } else {
      this._drawButtonAim(scene.charging ? scene.charge : 0);
      // Кнопочная схема на башне: точки, куда достанет трос, — те же
      if (scene.sling && !this.desktop && !scene.charging) this._drawHookHints();
      this._drawHookPreview();
    }
  }

  destroy() {
    const i = this.scene.input;
    i.off('pointerdown', this.onDown, this);
    i.off('pointermove', this.onMove, this);
    i.off('pointerup', this.onUp, this);
    i.off('pointerupoutside', this.onUp, this);
    this.gfx.destroy();
    this.hintLabel?.destroy();
    this.cancelText?.destroy();
    if (this.crosshair) this.crosshair.destroy();
  }
}

mixin(AimController, aimDraw);
