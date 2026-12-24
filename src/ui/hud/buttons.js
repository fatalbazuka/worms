/**
 * Кнопки HUD (миксин Hud.prototype): раскладки тач-кнопок и сами кнопки.
 *
 * _buildControls — обычный телефон: ходьба и угол слева, «Огонь» и прыжок
 * справа. _buildCompactControls — арена с крюком: стик, прыжок, рычаг
 * рогатки (или ▲▼ и «Огонь» в кнопочной схеме) и плашка тросов. На ПК
 * тач-кнопок нет вовсе — и this.buttons тоже (tests/desktop.mjs это проверяет).
 *
 * this.buttons — центры кнопок в координатах интерфейса, ключи fire, jump,
 * aimUp, aimDown, overview, focus, left, right (+ more, emote, emote-<id>,
 * arsenal из service.js и weapons.js): по ним жмут тесты и GameScene.
 *
 * Кнопка = картинка + запись в uiRects (касание в ней не целится и не
 * двигает камеру). Нажатие ловится на pointerdown, отпускание — только тем
 * пальцем, что нажал (_register), плюс глобально (_releaseAll).
 * На картинке-плашке висят свои поля: plateSize и iconImage — их меняют
 * toggleSound/toggleMusic/setMore.
 */
import { CFG, DEPTH } from '../../config.js';
import { font, ensureButton, ensureRoundButton, ensureIcon } from '../theme.js';

export const buttons = {
  _buildControls(W, H) {
    const s = this.scene;
    // Размеры под палец на телефоне: были 62/54/38, стали на 40% больше —
    // на iPhone в ландшафте логический пиксель это ~0.5 CSS-пикселя, и
    // квадрат 62 выходил 31 pt, меньше рекомендуемых 44
    const B = 87;         // сторона квадратной кнопки
    const FR = 76;        // радиус «Огня»
    const gap = 14;

    const JR = 53;        // радиус «Прыжка»

    // Левая рука — прицел и ходьба: угол крутится левым большим пальцем,
    // а правый в это время держит «Огонь» и не мешает.
    const lx = 24, lx2 = lx + B + gap, lx3 = lx2 + B + gap;
    const rowLow = H - B - 14;
    const rowHigh = rowLow - B - gap;

    this._hold(lx, rowLow, B, 'left', 'left');
    this._hold(lx2, rowLow, B, 'right', 'right');
    this._hold(lx3, rowHigh, B, 'up', 'aimUp');
    this._hold(lx3, rowLow, B, 'down', 'aimDown');
    this._tap(lx, rowHigh, B, 'overview', () => s.rig.toggleOverview());
    this._tap(lx2, rowHigh, B, 'focus', () => s.focusCamera());

    // Правая рука — только выстрел и прыжок, оба кругом. Прыжок вплотную к
    // «Огню» по диагонали: подпрыгнуть и ударить с высоты — один приём,
    // и палец между ними ходить не должен.
    const fireCx = W - 30 - FR, fireCy = H - 30 - FR;
    const d = (FR + gap + JR) * 0.7071;
    const jumpCx = Math.round(fireCx - d), jumpCy = Math.round(fireCy - d);

    this._holdRound(jumpCx, jumpCy, JR, 'jump', 'jumpQueued');
    this._fireButton(fireCx, fireCy, FR);

    // Центры кнопок наружу: раскладка зависит от пропорций экрана, и
    // тестам незачем повторять её вычисления у себя.
    this.buttons = {
      fire: { x: fireCx, y: fireCy },
      jump: { x: jumpCx, y: jumpCy },
      aimUp: { x: lx3 + B / 2, y: rowHigh + B / 2 },
      aimDown: { x: lx3 + B / 2, y: rowLow + B / 2 },
      overview: { x: lx + B / 2, y: rowHigh + B / 2 },
      focus: { x: lx2 + B / 2, y: rowHigh + B / 2 },
      left: { x: lx + B / 2, y: rowLow + B / 2 },
      right: { x: lx2 + B / 2, y: rowLow + B / 2 },
    };
  },

  /**
   * Кнопки арены с крюком: шаг влево-вправо под левой рукой, прыжок — под
   * правой. Стрельба и крюк — пальцем по полю, кнопок для них нет.
   */
  _buildCompactControls(W, H) {
    const B = 96, gap = 14, JR = 62;
    const lx = 20, lx2 = lx + B + gap;
    const rowLow = H - B - 18;
    // Ходьба — стик под левым большим пальцем вместо двух мелких стрелок
    const SR = CFG.STICK_R;
    const stickCx = lx + SR + 6, stickCy = H - 22 - SR;
    // Ни шагу («Задача дня», rules.still): ни стика, ни прыжка, ни плашки
    // тросов — только рогатка. Пустые места: Hud.update и Coach их обходят
    const still = this.scene.walkPerTurn === 0;
    if (!still) this._buildStick(0, stickCy - SR - 10, lx2 + B + 10, H - (stickCy - SR - 10), stickCx, stickCy);
    // Кнопочная схема (выбор в меню): справа от стрелок — угол ▲▼, в углу
    // «Огонь», прыжок по диагонали от него, как в прежней раскладке
    const withButtons = !this.scene.slingAim;
    const FR = 76;
    const fireCx = W - 24 - FR, fireCy = H - 24 - FR;
    const dj = (FR + gap + JR) * 0.7071;
    const jumpCx = withButtons ? Math.round(fireCx - dj) : W - 24 - JR;
    const jumpCy = withButtons ? Math.round(fireCy - dj) : H - 24 - JR;
    // Что бледнеет, пока ход не твой (_dimControls)
    this.moveControls = this.stickGfx ? [this.stickGfx] : [];
    if (!still) this.moveControls.push(...this._holdRound(jumpCx, jumpCy, JR, 'jump', 'jumpQueued'));
    // Где прыжок — обучение (ui/Coach.js) прикрывает его тенью
    this.jumpPad = still ? null : { x: jumpCx, y: jumpCy, r: JR };
    this.serviceEnd = lx2 + B;
    if (!withButtons) this._buildSlingPad(W, jumpCy - JR);

    // Тросы — как патроны: плашка над стрелками, по кружку на каждый
    // оставшийся в этом ходу. Стоит у большого пальца, а не в углу панели:
    // там её не замечали
    const s = this.scene;
    const pw = B * 2 + gap, ph = 52, py = stickCy - SR - 14 - ph;
    if (s.hookPerTurn > 0) {
      ensureButton(s, `ui-hooks-${pw}x${ph}`, pw, ph, 'flat');
      this.hookPlate = this.fix(s.add.image(lx + pw / 2, py + ph / 2, `ui-hooks-${pw}x${ph}`));
      const label = this.fix(s.add.text(lx + 16, py + ph / 2, 'ТРОС', font(20, 800)).setOrigin(0, 0.5), DEPTH.HUD + 1);
      this.hookGfx = this.fix(s.add.graphics(), DEPTH.HUD + 1);
      this.moveControls.push(this.hookPlate, label, this.hookGfx);
      this.hookX = lx + pw - 14;
      this.hookY = py + ph / 2;
      this.uiRects.push({ x: lx, y: py, w: pw, h: ph });
    }
    this.buttons = {
      left: { x: lx + B / 2, y: rowLow + B / 2 },
      right: { x: lx2 + B / 2, y: rowLow + B / 2 },
      jump: { x: jumpCx, y: jumpCy },
    };
    if (withButtons) {
      const lx3 = lx2 + B + gap, rowHigh = rowLow - B - gap;
      this._hold(lx3, rowHigh, B, 'up', 'aimUp');
      this._hold(lx3, rowLow, B, 'down', 'aimDown');
      this._fireButton(fireCx, fireCy, FR);
      this.serviceEnd = lx3 + B;
      Object.assign(this.buttons, {
        fire: { x: fireCx, y: fireCy },
        aimUp: { x: lx3 + B / 2, y: rowHigh + B / 2 },
        aimDown: { x: lx3 + B / 2, y: rowLow + B / 2 },
      });
    }
  },

  /**
   * Чужой ход, полёт, разбор — стик, прыжок и тросы бледнеют, как рычаг:
   * яркие, но мёртвые кнопки читались как «игра зависла».
   */
  _dimControls(scene) {
    const live = scene.canPlayerAct();
    if (live === this.controlsLive) return;
    this.controlsLive = live;
    for (const o of this.moveControls) o.setAlpha(live ? 1 : 0.4);
  },

  // ---------------------------------------------------------- сами кнопки

  /** Квадратная плашка size×size со значком iconName; левый верхний угол x, y. */
  _plate(x, y, size, iconName) {
    const s = this.scene;
    const key = `ui-sq-${size}`;
    ensureButton(s, key, size, size, 'normal');
    const img = this.fix(s.add.image(x + size / 2, y + size / 2, key));
    img.setInteractive({ useHandCursor: true });
    img.plateSize = size;
    const iconKey = ensureIcon(s, iconName, Math.round(size * 0.62));
    if (iconKey) img.iconImage = this.fix(s.add.image(x + size / 2, y + size / 2, iconKey), DEPTH.HUD + 1);
    this.uiRects.push({ x, y, w: size, h: size });
    return img;
  },

  /**
   * Регистрирует кнопку, которую можно держать.
   *
   * Кнопка запоминает палец, который её нажал, и отпускается только им.
   * Иначе получалось так: держишь «Огонь» одним пальцем, поправляешь угол
   * другим — и на отпускании второго пальца выстрел уходил сам.
   */
  _register(img, onDown, onUp) {
    const entry = { pointerId: null, release: null };
    entry.release = (pointer) => {
      if (pointer && entry.pointerId !== null && pointer.id !== entry.pointerId) return;
      entry.pointerId = null;
      this._unpress(img);
      onUp?.();
    };
    img.on('pointerdown', (pointer) => {
      entry.pointerId = pointer?.id ?? null;
      this._press(img);
      onDown?.();
    });
    img.on('pointerup', (pointer) => entry.release(pointer));
    img.on('pointerout', (pointer) => entry.release(pointer));
    this.holdButtons.push(entry);
    return entry;
  },

  /** Кнопка-удержание: пока прижата, scene.moveInput[action] = true. */
  _hold(x, y, size, iconName, action) {
    const s = this.scene;
    const img = this._plate(x, y, size, iconName);
    this._register(img,
      () => { s.moveInput[action] = true; },
      // jumpQueued — одноразовый флаг, его сцена сама сбрасывает за кадр
      () => { if (action !== 'jumpQueued') s.moveInput[action] = false; });
  },

  /** Кнопка-действие: onTap срабатывает на нажатии (pointerdown), не на отпускании. */
  _tap(x, y, size, iconName, onTap) {
    const img = this._plate(x, y, size, iconName);
    this._register(img, onTap, null);
    return img;
  },

  /** Круглая кнопка-удержание: то же, что _hold, но формой под «Огонь». */
  _holdRound(cx, cy, r, iconName, action) {
    const s = this.scene;
    const key = `ui-round-${r}`;
    ensureRoundButton(s, key, r, 'normal');
    const img = this.fix(s.add.image(cx, cy, key));
    img.setInteractive(new Phaser.Geom.Circle(img.width / 2, img.height / 2, r),
      Phaser.Geom.Circle.Contains);
    const iconKey = ensureIcon(s, iconName, Math.round(r * 1.05));
    const icon = iconKey ? this.fix(s.add.image(cx, cy, iconKey), DEPTH.HUD + 1) : null;
    this.uiRects.push({ x: cx - r, y: cy - r, w: r * 2, h: r * 2, round: true });

    this._register(img,
      () => { s.moveInput[action] = true; },
      () => { if (action !== 'jumpQueued') s.moveInput[action] = false; });
    return icon ? [img, icon] : [img];
  },

  /**
   * Кнопка выстрела: удержание набирает силу, отпускание стреляет.
   * Отпускание ловится и глобально (_releaseAll), иначе увод пальца
   * за пределы кнопки оставил бы заряд висеть навсегда.
   */
  _fireButton(cx, cy, r) {
    const s = this.scene;
    // Ключ без радиуса: «Огонь» во всех раскладках радиуса 76 (см. theme.js о кэше)
    ensureRoundButton(s, 'ui-fire', r, 'primary');
    const img = this.fix(s.add.image(cx, cy, 'ui-fire'));
    img.setInteractive(new Phaser.Geom.Circle(img.width / 2, img.height / 2, r),
      Phaser.Geom.Circle.Contains);
    this.fix(s.add.text(cx, cy, 'ОГОНЬ', font(22, 800)).setOrigin(0.5), DEPTH.HUD + 1);

    this._register(img,
      () => { s.moveInput.fire = true; },
      () => { s.moveInput.fire = false; });
    this.uiRects.push({ x: cx - r, y: cy - r, w: r * 2, h: r * 2, round: true });

    // Шкала заряда — дугой вокруг самой кнопки: видно, не отводя глаз
    this.chargeGfx = this.fix(s.add.graphics(), DEPTH.HUD + 2);
    this.chargeR = r + 11;
    this.chargeCx = cx;
    this.chargeCy = cy;
  },

  _press(img) {
    img.setScale(0.94).setTint(0xc9c9c9);
    this.scene.haptic?.('tap');
  },

  /** Отпустили — кнопка пружинит обратно, а не встаёт на место рывком. */
  _unpress(img) {
    img.clearTint();
    this.scene.tweens.add({ targets: img, scale: { from: 1.08, to: 1 }, duration: 180, ease: 'Back.easeOut' });
  },

  /**
   * Глобальное отпускание: палец мог уйти с кнопки до того, как его подняли,
   * и тогда своего события кнопка не получит. Отпускаем только то, что
   * держал именно этот палец, — остальные кнопки других пальцев не трогаем.
   */
  _releaseAll(pointer) { for (const b of this.holdButtons) b.release(pointer); },
};
