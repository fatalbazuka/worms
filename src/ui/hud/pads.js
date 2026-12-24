/**
 * Стик ходьбы и рычаг рогатки (миксин Hud.prototype) — только раскладка
 * арены с крюком на телефоне (_buildCompactControls).
 *
 * Стик пишет прямо в scene.moveInput (left/right/walkScale/jumpQueued).
 * Рычаг сам ничего не делает: касание ловит AimController (padHit), он же
 * пишет padPull/padCancelOn/padFloat, а HUD их только рисует.
 *
 * Наружу (тесты, Coach, AimController): stick {cx, cy, R, id, ax, ay, dx, dy},
 * slingPad {x, y, r}, padCancel {x, y, r}, padPull {dx, dy}|null — палец
 * тянет, экранные пиксели; padCancelOn — палец на круге «✕»; padFloat
 * {x, y}|null — схема «с любого места»: рычаг нарисован под пальцем.
 */
import { CFG, DEPTH } from '../../config.js';
import { font } from '../theme.js';

export const pads = {
  /**
   * Стик ходьбы: зона снизу слева. Палец в зону — там центр стика; повёл
   * вбок — боец идёт, чем дальше, тем быстрее; рывком вверх — прыжок.
   * Висит на потолке или стене — шаг отцепляет (Worm.walk).
   * Слушатели move/up — на всей сцене (палец уходит из зоны); destroy() их снимает.
   */
  _buildStick(x0, y0, w, h, cx, cy) {
    const s = this.scene;
    const R = CFG.STICK_R;
    this.stick = { cx, cy, R, id: null, ax: cx, ay: cy, dx: 0, dy: 0, jumped: false };
    this.stickGfx = this.fix(s.add.graphics(), DEPTH.HUD);
    const zone = this.fix(s.add.zone(x0, y0, w, h).setOrigin(0, 0).setInteractive(), DEPTH.HUD);
    this.uiRects.push({ x: x0, y: y0, w, h });
    zone.on('pointerdown', (p) => {
      const st = this.stick;
      if (st.id !== null) return;
      ({ x: st.ax, y: st.ay } = s.rig.uiPoint(p));
      st.id = p.id; st.dx = 0; st.dy = 0; st.jumped = false;
    });
    this._stickMove = (p) => {
      const st = this.stick;
      if (st.id === null || p.id !== st.id) return;
      const { x: px, y: py } = s.rig.uiPoint(p);
      st.dx = px - st.ax; st.dy = py - st.ay;
      const mi = s.moveInput;
      const ax = Math.abs(st.dx);
      // Вбок — только если палец ушёл в сторону заметнее, чем вверх: иначе
      // рывок вверх с лёгким сдвигом разворачивал бойца и прыжок уходил назад
      const side = ax > CFG.STICK_DEAD && ax > -st.dy * 0.5;
      mi.left = side && st.dx < 0;
      mi.right = side && st.dx > 0;
      // Скорость набирается быстро: на полпути к краю — уже полный шаг
      mi.walkScale = Math.max(0.6, Math.min(1, (ax - CFG.STICK_DEAD) / (R * 0.4)));
      // Прыжок — когда палец ушёл именно вверх, а не дугой при ходьбе вбок
      if (!st.jumped && st.dy < -R * CFG.STICK_JUMP && -st.dy > ax * 0.8) { mi.jumpQueued = true; st.jumped = true; }
      if (st.dy > -R * 0.3) st.jumped = false;
    };
    this._stickUp = (p) => {
      const st = this.stick;
      if (st.id === null || (p && p.id !== st.id)) return;
      st.id = null; st.dx = 0; st.dy = 0;
      s.moveInput.left = false; s.moveInput.right = false; s.moveInput.walkScale = 1;
    };
    s.input.on('pointermove', this._stickMove);
    s.input.on('pointerup', this._stickUp);
    s.input.on('pointerupoutside', this._stickUp);
  },

  _drawStick() {
    const g = this.stickGfx, st = this.stick;
    g.clear();
    const on = st.id !== null;
    const x = on ? st.ax : st.cx, y = on ? st.ay : st.cy, R = st.R;
    g.fillStyle(0x10131a, on ? 0.55 : 0.4).fillCircle(x, y, R);
    g.lineStyle(3, 0xffffff, on ? 0.5 : 0.3).strokeCircle(x, y, R);
    // Стрелки по бокам и вверху — что умеет стик
    g.fillStyle(0xffffff, on ? 0.45 : 0.6);
    g.fillTriangle(x - R + 10, y, x - R + 26, y - 11, x - R + 26, y + 11);
    g.fillTriangle(x + R - 10, y, x + R - 26, y - 11, x + R - 26, y + 11);
    g.fillTriangle(x, y - R + 10, x - 10, y - R + 25, x + 10, y - R + 25);
    const len = Math.hypot(st.dx, st.dy) || 1;
    const k = Math.min(len, R * 0.75) / len;
    g.fillStyle(0xffd166, 1).fillCircle(x + st.dx * k, y + st.dy * k, 30);
    g.lineStyle(3, 0x1a1410, 0.9).strokeCircle(x + st.dx * k, y + st.dy * k, 30);
  },

  /**
   * Рычаг рогатки над прыжком. Стоит правее середины, чтобы тянуть было
   * куда в любую сторону: вправо — на полную силу, вниз — через кнопки.
   * В uiRects его нет: касание ловит AimController (padHit).
   */
  _buildSlingPad(W, top) {
    const R = CFG.SLING_PAD_R;
    const x = Math.round(W - CFG.SLING_PAD_MAX - 30);
    const y = Math.round(top - 26 - R);
    this.slingPad = { x, y, r: R };
    this.padCancel = { x, y: y - CFG.SLING_PAD_MAX - 70, r: CFG.SLING_CANCEL_R };
    this.padCancelOn = false;
    this.padPull = null;       // {dx, dy} — палец тянет, экранные пиксели
    this.padGfx = this.fix(this.scene.add.graphics(), DEPTH.HUD);
    // Подпись под кругом отмены — пока игрок не привык (GameScene.cancelHint)
    this.cancelLabel = this.fix(this.scene.add.text(0, 0, 'отпусти здесь — отмена', font(21, 800, '#ffe0e0'))
      .setOrigin(0.5, 0).setStroke('#10131a', 5).setVisible(false), DEPTH.HUD + 1);
    // Надпись на кнопке удара (бита, апперкот — game/input.js tapTiming)
    this.padLabel = this.fix(this.scene.add.text(0, 0, '', font(22, 900, '#1a1410'))
      .setOrigin(0.5).setVisible(false), DEPTH.HUD + 1);
  },

  /** Попал ли палец в рычаг (с запасом вокруг). */
  padHit(pointer) {
    const p = this.slingPad;
    if (!p) return false;
    const { x: px, y: py } = this.scene.rig.uiPoint(pointer);
    // Пока подсказка тянет «палец» от рычага, хватать можно и там, где он
    // нарисован: новичок берётся за то, что видит
    if (Math.hypot(px - p.x, py - p.y) <= p.r + CFG.SLING_PAD_SLOP) return true;
    const h = this.scene.slingHint && this.scene.aim?.padHintDir;
    if (!h) return false;
    // Отрезок от рычага туда, куда уезжает «палец» подсказки, — и 36 px вокруг
    const ux = h.dx, uy = h.dy, L = CFG.SLING_PAD_MAX * 0.72;
    const t = Math.max(0, Math.min(L, (px - p.x) * ux + (py - p.y) * uy));
    return Math.hypot(px - (p.x + ux * t), py - (p.y + uy * t)) <= 36;
  },

  /** Отмена выстрела рычагом: круг «✕» над рычагом. */
  padCancelHit(pointer) {
    const c = this.padCancel;
    if (!c) return false;
    const { x: px, y: py } = this.scene.rig.uiPoint(pointer);
    return Math.hypot(px - c.x, py - c.y) <= c.r;
  },

  _drawSlingPad(scene) {
    // «С любого места»: пока тянут по полю, рычаг нарисован под пальцем
    const g = this.padGfx, p = this.padFloat ? { ...this.padFloat, r: this.slingPad.r } : this.slingPad;
    g.clear();
    const w = scene.turn.activeWorm;
    const ready = scene.canPlayerAct() && w && !w.zip && !scene.turn.retreating && !scene.coach?.lockShot;
    // Отход: тянуть нечего — на месте рычага «ГОТОВО»: закончить ход, не дожидаясь трёх секунд
    if (scene.turn.retreating && scene.canEndRetreat?.()) {
      g.fillStyle(0x10131a, 0.35).fillCircle(p.x, p.y + 4, p.r);
      g.fillStyle(0x7ddc7a, 1).fillCircle(p.x, p.y, p.r);
      g.lineStyle(4, 0x1a1410, 0.9).strokeCircle(p.x, p.y, p.r);
      this.padLabel.setPosition(p.x, p.y).setText('ГОТОВО').setAlpha(1).setVisible(true);
      this.cancelLabel.setVisible(false);
      return;
    }
    // Бита и апперкот: вместо рычага — кнопка. Первое нажатие пускает
    // стрелку шкалы, второе бьёт; от шкалы зависит только дальность отброса
    if (scene.turn.weapon?.timing && !scene.isBotTurn?.()) {
      const run = Boolean(scene.timing), r = p.r + 6;
      g.fillStyle(0x10131a, 0.35).fillCircle(p.x, p.y + 4, r);
      g.fillStyle(run ? 0xff7a45 : 0xffd166, ready ? 1 : 0.4).fillCircle(p.x, p.y, r);
      g.lineStyle(4, 0x1a1410, ready ? 0.9 : 0.3).strokeCircle(p.x, p.y, r);
      this.padLabel.setPosition(p.x, p.y).setText(run ? 'УДАР!' : 'ПУСК')
        .setAlpha(ready ? 1 : 0.5).setVisible(true);
      this.cancelLabel.setVisible(false);
      return;
    }
    this.padLabel?.setVisible(false);
    // Палец на рычаге — показываем его; иначе подсказка тянет сама
    let pull = this.padPull;
    if (!pull && ready && scene.aim?.padHint) pull = scene.aim.padHint;
    g.fillStyle(0x10131a, ready ? 0.5 : 0.25).fillCircle(p.x, p.y, p.r);
    g.lineStyle(3, 0xffffff, ready ? 0.55 : 0.2).strokeCircle(p.x, p.y, p.r);
    // Две «рогульки» рогатки по краям круга — чтобы было ясно, что это
    g.lineStyle(4, 0xffd166, ready ? 0.8 : 0.3);
    g.lineBetween(p.x - 20, p.y - p.r + 6, p.x - 14, p.y - p.r + 18);
    g.lineBetween(p.x + 20, p.y - p.r + 6, p.x + 14, p.y - p.r + 18);
    let kx = p.x, ky = p.y;
    if (pull) {
      const len = Math.hypot(pull.dx, pull.dy) || 1;
      const k = Math.min(len, CFG.SLING_PAD_MAX) / len;
      kx = p.x + pull.dx * k; ky = p.y + pull.dy * k;
      g.lineStyle(4, 0xffffff, 0.6).lineBetween(p.x - 14, p.y - p.r + 18, kx, ky);
      g.lineBetween(p.x + 14, p.y - p.r + 18, kx, ky);
    }
    g.fillStyle(0xffd166, ready ? 1 : 0.4).fillCircle(kx, ky, 22);
    g.lineStyle(3, 0x1a1410, ready ? 0.9 : 0.3).strokeCircle(kx, ky, 22);
    // Пока тянешь — над рычагом круг «✕»: дотянул туда и отпустил — отмена
    if (this.padPull) {
      const c = this.padCancel, on = this.padCancelOn;
      // Пока палец не на «✕» — только тонкий контур: круг висит над полем и
      // заливкой закрывал бойца вместе с прицелом. Под ним боец — ещё бледнее
      const rig = scene.rig;
      const wx = w ? rig.uiX(w.x) : -999;
      const wy = w ? rig.uiY(w.centerY) : -999;
      const covers = Math.hypot(wx - c.x, wy - c.y) < c.r + 50;
      const a = on ? 1 : covers ? 0.3 : 0.6;
      if (on) g.fillStyle(0xd23b3b, 0.95).fillCircle(c.x, c.y, c.r + 6);
      g.lineStyle(on ? 4 : 3, on ? 0xffffff : 0xff8a8a, a).strokeCircle(c.x, c.y, on ? c.r + 6 : c.r);
      const d = c.r * 0.38;
      g.lineStyle(on ? 7 : 4, on ? 0xffffff : 0xff8a8a, a);
      g.lineBetween(c.x - d, c.y - d, c.x + d, c.y + d);
      g.lineBetween(c.x + d, c.y - d, c.x - d, c.y + d);
    }
    const hint = Boolean(this.padPull && scene.cancelHint);
    this.cancelLabel.setVisible(hint);
    if (hint) {
      const c = this.padCancel;
      this.cancelLabel.setPosition(c.x, c.y + c.r + 10).setText(this.padCancelOn ? 'отпусти — выстрела не будет' : 'передумал? веди сюда — отмена');
    }
  },
};
