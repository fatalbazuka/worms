/**
 * Камера боя поверх ui/CameraRig.js: обычный масштаб партии, слежение за
 * снарядом или бойцом, кадр в начале хода, ручной режим.
 *
 * Кто зовёт: GameScene.create()/relayout() — _applyBaseZoom;
 * GameScene.update() — _updateCamera; TurnManager — frameTurn;
 * Hud/клавиша F — focusCamera; выстрел и трос — setCameraManual(false).
 *
 * Подводные камни:
 * - Цель после взрыва (RESOLVE, отход) — сначала место взрыва и кого оттуда
 *   сдуло (_blastHold, до 1,5 с), потом снова activeWorm, то есть стрелок:
 *   activeWorm сменяется только началом следующего хода (TurnManager
 *   _activate) и обнуляется в конце боя. followTarget — лишь когда бойца
 *   хода нет.
 * - frameTurn кадрирует по worm.centerY, focus — по target.y (ноги бойца);
 *   у снаряда centerY нет, поэтому CameraRig берёт y ?? centerY.
 * - frameTurn не прыгает, а плывёт ~300 мс (CameraRig.frame, glide):
 *   проверка «боец в кадре» сразу после начала хода видит середину перехода.
 * - Башня и «Островки»: rig.freeY ставит _applyBaseZoom (по shape.world);
 *   от него зависят вертикаль пальцем и «не прятать бойца под шапкой»
 *   (CameraRig). Масштаб островков — shape.world.zoom (1 в любой ориентации).
 */
import { CFG } from '../../config.js';
import { STATE } from '../../core/TurnManager.js';

export const Camera = {
  /**
   * Обычный масштаб партии. На широкой карте это 1. Башня уже экрана в
   * ландшафте и шире — в портрете: там отдаляемся ровно настолько, чтобы
   * она влезла по ширине, и тогда в вертикальном телефоне видна вся арена.
   */
  _applyBaseZoom() {
    const rig = this.rig;
    // У формы бывает свой масштаб (world.zoom): «Островки» шире и выше
    // экрана в любой ориентации — бойцы того же размера, что на башне, а
    // карта ведётся по обеим осям
    const own = Number(this.shape.world?.zoom) || 0;
    rig.baseZoom = own || (this.shape.world
      ? Phaser.Math.Clamp(rig.W / CFG.WORLD_W, 0.6, 1)
      : 1);
    rig.freeY = Boolean(this.shape.world);
    rig.setZoom(rig.baseZoom);
    if (this.turn?.activeWorm) rig.focus(this.turn.activeWorm);
  },

  /** Кадр камеры: в полёте снаряда — по центру за ним, иначе — с «мёртвой зоной» за бойцом. */
  _updateCamera(dt, realDt) {
    // Показ по записи: у зрителя очередь стоит в прицеливании, летит ли — по записи
    const flying = (this.turn.state === STATE.FLYING || this.trackFlying) && this.projectiles.length > 0;
    this.rig.update(dt, realDt, this._cameraTarget(), flying ? 'center' : 'deadzone');
  },

  /** За кем камера следит сейчас: за снарядом в полёте, иначе за бойцом. */
  _cameraTarget() {
    if ((this.turn.state === STATE.FLYING || this.trackFlying) && this.projectiles.length) {
      return this.projectiles[0];
    }
    // Кто-то в пузыре (оружие «Пузырь») — смотрим, как он всплывает и где лопнет
    const bubbled = this.worms.find((w) => w.alive && w.bubble);
    if (bubbled) return bubbled;
    const blast = this._blastHold();
    if (blast) return blast;
    if (this.turn.activeWorm) return this.turn.activeWorm;
    return this.followTarget;
  },

  /**
   * После взрыва камера не уезжает сразу: кого-то сдуло — летит за ним,
   * нет — ещё 0,9 с стоит на месте попадания, чтобы увидеть урон. Там, где
   * игрок уже действует (второй выстрел, отход), не мешает.
   */
  _blastHold() {
    const b = this.fx?.lastBlast;
    if (!b || this.fastForward || this._turbo) return null;
    const age = performance.now() - b.at;
    if (age > 1500) return null;
    const show = this.replaying || this.trackShow;
    if (!show && this.turn.state === STATE.AIM) {
      // Пошёл сам — камера сразу к нему
      const x = this.turn.activeWorm?.x ?? 0;
      b.from ??= x;
      if (!this.turn.retreating || age > 600 || Math.abs(x - b.from) > 2) return null;
    }
    const flown = this.worms.find((w) => w.alive && !w.down && !w.grounded && !w.hang && !w.zip
      && w !== this.turn.activeWorm && Math.hypot(w.x - b.x, w.centerY - b.y) < 320);
    return flown ?? (age < 900 ? b : null);
  },

  /** Кнопка «к бойцу»: снимает ручной режим и мгновенно наводится на цель. */
  focusCamera() {
    if (this.fx) this.fx.lastBlast = null;
    this.rig.focus(this._cameraTarget());
  },

  /**
   * Кадрирование в начале хода: показываем бойца и, если влезает,
   * ближайшего противника — чтобы было видно, по кому стрелять.
   */
  frameTurn(worm) {
    // «Задача дня»: в кадре вся позиция разом (game/puzzle.js)
    if (this.match.puzzle) { this._puzzleFrame(worm); return; }
    const enemies = this.worms.filter((w) => w.alive && w.team !== worm.team);
    let center = worm.x;
    if (enemies.length) {
      const near = enemies.reduce((a, b) =>
        (Math.abs(b.x - worm.x) < Math.abs(a.x - worm.x) ? b : a));
      // Оба влезают в кадр — центрируем между ними, иначе держим бойца
      if (Math.abs(near.x - worm.x) < this.rig.visibleW - 260) {
        center = (worm.x + near.x) / 2;
      }
    }
    // Кадр плывёт к бойцу (CameraRig.frame); в перемотке дуэли — сразу
    this.rig.frame(center, worm.centerY, this.fastForward ? 0 : undefined);
  },

  /** Ручной режим камеры (игрок двигает её сам) — вкл/выкл, отсчёт простоя заново. */
  setCameraManual(on) { this.rig.manual = on; this.rig.idle = 0; },
};
