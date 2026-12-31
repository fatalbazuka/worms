/**
 * Ввод в бою: клавиатура и горячие клавиши, ходьба и прыжок, угол
 * прицела, набор силы и выстрел по отпусканию, куда боец держит оружие,
 * сброс всего этого в начале хода.
 *
 * Кто зовёт: GameScene.create() — _setupKeyboard; GameScene.update() —
 * _handleMovement, _tickCharge; ui/Hud.js и ui/AimController.js
 * (moveInput, beginCharge/releaseCharge, adjustAim, mouseFire), бот
 * (beginCharge, adjustAim, aimAngle), Worm (heldDirection, aimDirection),
 * TurnManager — resetAim и cancelCharge.
 *
 * Тач-кнопки и стик пишут в this.moveInput, клавиатура читается опросом
 * this.keys — так кнопка и клавиша не разъезжаются по порядку событий.
 */
import { CFG } from '../../config.js';
import { STATE } from '../../core/TurnManager.js';
import { WEAPONS } from '../../weapons/index.js';
import { isDesktop } from '../../platform/device.js';

/** Полный размах стрелки шкалы удара (бита, апперкот) туда и обратно, мс. */
export const TIMING_PERIOD = 1100;

export const Input = {
  /** Клавиши боя (this.keys — опрос в _handleMovement) и обработчик горячих клавиш. */
  _setupKeyboard() {
    const kb = this.input.keyboard;
    this.keys = kb.addKeys({
      left: Phaser.Input.Keyboard.KeyCodes.LEFT,
      right: Phaser.Input.Keyboard.KeyCodes.RIGHT,
      a: Phaser.Input.Keyboard.KeyCodes.A,
      d: Phaser.Input.Keyboard.KeyCodes.D,
      up: Phaser.Input.Keyboard.KeyCodes.UP,
      down: Phaser.Input.Keyboard.KeyCodes.DOWN,
      w: Phaser.Input.Keyboard.KeyCodes.W,
      s: Phaser.Input.Keyboard.KeyCodes.S,
      fire: Phaser.Input.Keyboard.KeyCodes.SPACE,   // держать = набор силы
      jump: Phaser.Input.Keyboard.KeyCodes.ENTER,
      restart: Phaser.Input.Keyboard.KeyCodes.R,
    });
    // Пробел и стрелки не должны скроллить страницу под игрой
    kb.addCapture([
      Phaser.Input.Keyboard.KeyCodes.SPACE, Phaser.Input.Keyboard.KeyCodes.UP,
      Phaser.Input.Keyboard.KeyCodes.DOWN, Phaser.Input.Keyboard.KeyCodes.LEFT,
      Phaser.Input.Keyboard.KeyCodes.RIGHT,
    ]);
    // Tab и F1 у браузера заняты (фокус, справка) — в бою они наши
    kb.addCapture([
      Phaser.Input.Keyboard.KeyCodes.TAB, Phaser.Input.Keyboard.KeyCodes.F1,
    ]);
    kb.on('keydown', (e) => this._hotkey(e));
  },

  /**
   * Горячие клавиши. Оружие меняется только в свой ход: раньше цифры
   * работали всегда, и в сетевой партии можно было «переключить» ствол
   * сопернику прямо посреди его хода.
   */
  _hotkey(e) {
    const hud = this.hud;
    const key = e.key;
    // Подсказка закрывается любой клавишей, сама клавиша при этом не теряется
    if (hud.helpVisible && key !== 'F1' && key !== 'h' && key !== 'H' && key !== 'р' && key !== 'Р') {
      hud.setHelp(false);
    }
    if (key === 'r' || key === 'R' || key === 'к' || key === 'К') {
      // Только без сети: по сети и в дуэли рестарт врозь ломает партию
      if (this.turn.state === STATE.OVER && !this.net?.connected) this.scene.restart();
      return;
    }
    const code = e.code;
    if (code === 'F1' || code === 'KeyH') { hud.toggleHelp(); return; }
    if (code === 'KeyM') { hud.toggleSound(); return; }
    if (code === 'KeyF') { this.focusCamera(); return; }
    if (code === 'KeyV') { this.rig.toggleOverview(); return; }
    if (code === 'Escape') {
      if (hud.helpVisible) hud.setHelp(false);
      return;   // арсенал закрывается сам (Inventory)
    }

    const mine = this.canPlayerAct();
    if (code === 'Tab') { if (mine || hud.inventory?.isOpen) hud.inventory?.toggle(); return; }
    if (!mine) return;
    const digit = /^Digit(\d)$/.exec(code);
    if (digit) {
      const n = Number(digit[1]);
      this.turn.setWeaponIndex(n === 0 ? 9 : n - 1);
      return;
    }
    if (code === 'KeyQ' || code === 'KeyE') this._cycleWeapon(code === 'KeyE' ? 1 : -1);
  },

  /** Соседний ствол, у которого остались патроны. */
  _cycleWeapon(dir) {
    const n = WEAPONS.length;
    let i = this.turn.weaponIndex;
    for (let k = 0; k < n; k++) {
      i = (i + dir + n) % n;
      if (this.turn.ammoOf(i) > 0) { this.turn.setWeaponIndex(i); return; }
    }
  },

  /**
   * Кадр ввода своего бойца: ходьба (из запаса шагов при тактике), прыжок
   * с памятью 150 мс, угол прицела, набор силы «держишь — копится,
   * отпустил — выстрел». Не свой ход — гасит прыжок и свой заряд.
   */
  _handleMovement(dt, realDt) {
    const w = this.turn.activeWorm;
    if (!this.canPlayerAct() || !w || !w.alive) {
      this.moveInput.jumpQueued = false;
      // Гасим только заряд игрока: у бота он набирается своим чередом,
      // и сброс тут оставил бы его держать кнопку вечно.
      if (this.charging && !this.isBotTurn()) this.cancelCharge();
      return;
    }
    const k = this.keys;
    const left = this.moveInput.left || k.left.isDown || k.a.isDown;
    const right = this.moveInput.right || k.right.isDown || k.d.isDown;

    if (left !== right) {
      // Стик: чем дальше палец, тем быстрее; клавиши и кнопки — всегда полный шаг
      w.walk(left ? -1 : 1, dt * (this.moveInput.walkScale ?? 1));
      this.rig.manual = false; // пошли — камера снова ведёт бойца
    }

    // Прыжок помним 150 мс: нажал за миг до приземления — прыгнет, приземлившись
    if (this.moveInput.jumpQueued || Phaser.Input.Keyboard.JustDown(k.jump)) this._jumpAt = this.time.now;
    if (this._jumpAt && (w.grounded || w.hang) && this.time.now - this._jumpAt < 150) {
      // Прыжок тоже из запаса шагов: иначе кончились ноги — допрыгал бы
      if (this.walkLeft == null || this.walkLeft > 0) {
        w.jump();
        this.spendWalk(40);
      }
      this._jumpAt = 0;
    }
    this.moveInput.jumpQueued = false;

    // Угол прицела
    const up = this.moveInput.aimUp || k.up.isDown || k.w.isDown;
    const down = this.moveInput.aimDown || k.down.isDown || k.s.isDown;
    if (up !== down) this.adjustAim((up ? 1 : -1) * CFG.AIM_ANGLE_RATE * realDt);

    // Сила: держим «Огонь» — шкала набирается, отпустили — выстрел.
    // Состояние читаем опросом, а не событиями: так тач-кнопка и пробел
    // не могут разъехаться по порядку событий.
    const pressed = this.moveInput.fire || k.fire.isDown || this.mouseFire;
    // Отход: стрелять нечем — «Огонь» (пробел) заканчивает ход раньше
    if (this.turn.retreating) {
      if (pressed && !this._firePressed) this.endRetreat();
      this._firePressed = pressed;
      return;
    }
    // Бита и апперкот — не заряд, а шкала удара: нажал — стрелка пошла,
    // нажал ещё раз — удар (tapTiming). Ловим только нажатие, не удержание
    if (this.turn.weapon?.timing && !this.isBotTurn()) {
      if (pressed && !this._firePressed) this.tapTiming();
      this._firePressed = pressed;
      if (this.charging) this.cancelCharge();
      return;
    }
    this._firePressed = pressed;
    if (pressed && !this.charging) this.beginCharge();
    else if (!pressed && this.charging) this.releaseCharge();
  },

  /**
   * Набор силы вынесен из обработки ввода: шкалу копит и игрок, держащий
   * «Огонь», и бот, который её «держит» из своего кода.
   */
  _tickCharge(realDt) {
    if (!this.charging) return;
    if (!this.canAct()) { this.cancelCharge(); return; }
    const step = Math.min(realDt, CFG.CHARGE_MAX_DT);
    this.charge = Math.min(1, this.charge + step / CFG.CHARGE_TIME);
    if (this.charge >= 1) this.releaseCharge();
  },

  /** Повернуть угол прицела на delta радиан (в пределах AIM_ANGLE_LIMIT). */
  adjustAim(delta) {
    this.aimAngle = Phaser.Math.Clamp(
      this.aimAngle + delta, -CFG.AIM_ANGLE_LIMIT, CFG.AIM_ANGLE_LIMIT,
    );
  },

  /** Единичный вектор выстрела с учётом того, куда смотрит боец. */
  aimDirection() {
    const w = this.turn.activeWorm;
    const face = w ? w.facing : 1;
    return { x: Math.cos(this.aimAngle) * face, y: -Math.sin(this.aimAngle) };
  },

  /**
   * Куда боец сейчас держит оружие. Рогатку тянут — по её направлению;
   * целятся кнопками, мышью или ходит бот — по прицелу; иначе просто
   * перед собой, в сторону, куда смотрит.
   */
  heldDirection() {
    const w = this.turn.activeWorm;
    const face = { x: w ? w.facing : 1, y: 0 };
    if (!this.slingAim) return this.aimDirection();
    if (this.aim?.mode === 'aim') {
      const shot = this.aim.computeShot();
      if (!shot) return face;
      const d = Math.hypot(shot.vx, shot.vy) || 1;
      return { x: shot.vx / d, y: shot.vy / d };
    }
    if (this.charging || this.isBotTurn() || isDesktop() || this.remoteAim) return this.aimDirection();
    return face;
  },

  /**
   * Шкала удара (бита, апперкот): первое нажатие пускает стрелку по шкале
   * «красное — зелёное — красное», второе останавливает её и бьёт. Чем
   * ближе к центру, тем сильнее (timingPower). Направление — куда смотрит
   * боец, под 30° вверх. Стрелка — только интерфейс (performance.now):
   * в бой уходит обычный вектор выстрела, как у всего оружия.
   */
  tapTiming() {
    if (!this.canPlayerAct?.() || this.turn.retreating) return;
    const w = this.turn.activeWorm;
    if (!w || !w.alive || w.zip) return;
    if (!this.timing) {
      this.timing = { t0: performance.now() };
      this.haptic?.('tap');
      return;
    }
    const p = this.timingPower();
    this.timing = null;
    const a = Math.PI / 6;
    const speed = p * CFG.AIM_MAX_POWER;
    this.fireActiveWorm(w.facing * Math.cos(a) * speed, -Math.sin(a) * speed);
  },

  /** Где стрелка: −1…1 (0 — центр), полный размах туда-обратно за TIMING_PERIOD мс. */
  timingNeedle() {
    if (!this.timing) return 0;
    const t = (performance.now() - this.timing.t0) / TIMING_PERIOD;
    return Math.sin(t * Math.PI * 2 - Math.PI / 2);
  },

  /** Сила удара по стрелке: центр — 1, край — 0.2. */
  timingPower() {
    return 0.2 + 0.8 * (1 - Math.abs(this.timingNeedle()));
  },

  /** Начать набор силы (игрок держит «Огонь» или бот «нажал» кнопку). */
  beginCharge() {
    if (!this.canAct()) return;      // заряд набирает и бот, той же кнопкой
    if (this.coach?.lockShot && !this.isBotTurn()) return;   // обучение: до выстрела ещё не дошли
    this.charging = true;
    this.charge = 0;
  },

  /** Сбросить заряд без выстрела. */
  cancelCharge() {
    this.charging = false;
    this.charge = 0;
  },

  /** Отпустили «Огонь»: выстрел по прицелу с набранной силой (слишком слабый — не в счёт). */
  releaseCharge() {
    if (!this.charging) return;
    const power = this.charge;
    this.charging = false;
    this.charge = 0;
    // Слишком короткое нажатие — скорее всего задели случайно, ход не тратим
    if (power < CFG.CHARGE_MIN) return;
    const d = this.aimDirection();
    const speed = power * CFG.AIM_MAX_POWER;
    this.fireActiveWorm(d.x * speed, d.y * speed);
  },

  /**
   * Сброс на начало хода (зовёт TurnManager.begin/forceTurn): прицел,
   * тросы и шаги на ход (первый ход каждой команды с тактикой — один трос), потоп,
   * заряд, чужой прицел. ДЕТЕРМИНИЗМ: applyFlood — уровень воды как
   * функция номера хода (правит CFG.WATER_Y/DROWN_Y).
   */
  resetAim() {
    this.aimAngle = CFG.AIM_ANGLE_START;
    this.timing = null;
    this.hooksLeft = this.hookPerTurn;
    this.walkLeft = this.walkPerTurn;
    // Первый ход каждой команды — ровно один трос: и у начавшего, и у
    // ответившего (раньше первый ходивший оставался совсем без троса)
    if (this.tactics && this.turn.turnNumber <= this.match.teams.length) this.hooksLeft = Math.min(1, this.hookPerTurn);
    this.applyFlood();
    this.cancelCharge();
    this.mouseFire = false;
    this.remoteAim = false;
    this.remoteCharge = 0;
    this._lastMove = '';
  },
};
