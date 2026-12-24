import { rangeProjectile } from '../core/rangeBalance.js';
/**
 * Рисование прицеливания (миксин AimController.prototype): прицел, шкала
 * силы, подсказка рогатки, точки и пунктир троса, начало дуги броска,
 * луч лазера, метка цели. Только картинка: состояние жеста (mode, dragX/Y,
 * pad, tap, armed, wasOut) пишет AimController.js, здесь его лишь читают.
 *
 * Всё рисуется в мире (this.gfx, камера мира) и каждый кадр заново:
 * AimController.update() чистит gfx и зовёт нужные _draw*. Пиксели экрана
 * (натяжение рогатки, размер точек) переводятся в мир делением на rig.zoom.
 *
 * Наружу: crosshair (тесты), padHint/padHintDir (Hud: рычаг тянется так
 * же, как «палец» подсказки), _hints (Coach: стрелка к точке троса).
 */
import { CFG, DEPTH, TEAM_COLORS } from '../config.js';
import { font, UI } from './theme.js';
import { has, fitScale } from '../core/assets.js';
import { SPRING_LAUNCH } from '../entities/Spring.js';

/**
 * Шкала силы как в Worms Armageddon: 16 «шариков» от бойца вдоль прицела,
 * каждый следующий крупнее, от тёмно-красного к бледно-жёлтому. Радиусы и
 * цвета сняты с оригинального спрайта (raw/general/Effects/blob.png), а
 * рисуются своими средствами — сам спрайт в игру не копируется.
 */
const POWER_BLOBS = [
  [3.5, 0xaa0000], [4.0, 0xae0f06], [4.5, 0xb41f0e], [5.0, 0xb82f16],
  [5.5, 0xbe3f1e], [6.0, 0xc44f24], [6.5, 0xc85f2c], [7.0, 0xce6f34],
  [7.5, 0xd47f3c], [8.0, 0xd88f42], [8.5, 0xde9f4a], [9.0, 0xe4af52],
  [9.5, 0xe8bf5a], [10.0, 0xeecf60], [10.5, 0xf4df68], [11.0, 0xf8ef70],
];
const BLOB_START = 14;     // от центра бойца до первого шарика
const BLOB_STEP = 4.6;     // шаг между шариками: соседние перекрываются клином

export const aimDraw = {
  /**
   * Подсказка рогатки: «палец» берёт бойца и тянет назад от ближайшего
   * врага, шкала силы растёт в сторону выстрела, палец отпускает — и по
   * кругу. Показывает жест целиком, без единого слова.
   */
  _drawSlingHint() {
    const scene = this.scene;
    const w = this.worm;
    this.padHint = null;
    if (!scene.slingHint || !w || this.tap || w.zip || scene.turn.retreating) return;
    const foes = scene.worms.filter((f) => f.alive && f.team !== w.team);
    if (!foes.length) return;
    const foe = foes.reduce((a, b) =>
      (Math.hypot(b.x - w.x, b.y - w.y) < Math.hypot(a.x - w.x, a.y - w.y) ? b : a));
    // Целимся чуть выше врага — так и надо стрелять навесом
    let dx = foe.x - w.x, dy = foe.centerY - w.centerY - 90;
    const d = Math.hypot(dx, dy) || 1;
    dx /= d; dy /= d;
    // Обучение после промаха: не жест вообще, а тот, что попадёт
    const sol = scene.coach?.aimSolution;
    const full = sol ? sol.frac : 0.72;
    if (sol) { dx = sol.dx; dy = sol.dy; }
    const t = (scene.time.now % 2000) / 2000;
    const pull = t < 0.15 ? 0 : t < 0.7 ? (t - 0.15) / 0.55 : t < 0.85 ? 1 : 0;
    const k = pull * pull * (3 - 2 * pull);
    const reach = (CFG.SLING_MAX * full * k) / scene.rig.zoom;
    const o = this.origin();
    const fx = o.x - dx * reach, fy = o.y - dy * reach;
    // Рычаг на экране тянется так же — видно, за что браться
    const padReach = CFG.SLING_PAD_MAX * full * k;
    this.padHint = { dx: -dx * padReach, dy: -dy * padReach };
    // Куда «палец» уезжает целиком — рычаг ловит касание и на этом пути
    this.padHintDir = { dx: -dx, dy: -dy };
    const g = this.gfx;
    if (k > 0.02) {
      g.lineStyle(3, 0xffffff, 0.35).lineBetween(o.x, o.y, fx, fy);
      this._drawPower(o, { x: dx, y: dy }, k * full);
    }
    // «Палец»: кружок с ободком; в момент отпускания вспыхивает
    const released = t >= 0.85;
    g.fillStyle(0xffffff, released ? 0.25 : 0.85).fillCircle(fx, fy, released ? 26 : 17);
    g.lineStyle(3, 0x1a1408, released ? 0.2 : 0.7).strokeCircle(fx, fy, released ? 26 : 17);
  },

  /**
   * Подсказка новичку: до трёх светящихся точек, куда трос точно достанет
   * и где боец удержится. Считается один раз на позицию бойца.
   */
  _hintSpots(w) {
    const key = `${Math.round(w.x)}:${Math.round(w.y)}:${w.hang ?? ''}`;
    if (this._hintKey === key) return this._hints;
    this._hintKey = key;
    const scene = this.scene;
    const out = [];
    // Сначала вверх, потом веером в обе стороны; ближнее кольцо, потом дальнее
    // (этаж над головой бывает выше 200 px — тогда точек не было вовсе)
    for (let i = 0; i < 32 && out.length < 3; i++) {
      const k = i % 16, r = i < 16 ? 200 : 330;
      const off = Math.ceil(k / 2) * (Math.PI / 10) * (k % 2 ? 1 : -1);
      const a = -Math.PI / 2 + off;
      const anchor = scene.hookAnchor(w, w.x + Math.cos(a) * r, w.centerY + Math.sin(a) * r);
      if (!anchor) continue;
      const end = w.zipEnd(anchor.x, anchor.y);
      if (!end.grounded && !end.hang) continue;
      if (Math.hypot(end.x - w.x, end.y - w.y) < 90) continue;
      if (out.some((o) => Math.hypot(o.x - anchor.x, o.y - anchor.y) < 130)) continue;
      out.push(anchor);
    }
    this._hints = out;
    return out;
  },

  _drawHookHints() {
    const scene = this.scene;
    const w = this.worm;
    const on = scene.hookHint && w && !this.tap && scene.canHook() && !scene.turn.retreating;
    if (!on) { this.hintLabel?.setVisible(false); return; }
    const spots = this._hintSpots(w);
    const g = this.gfx;
    const pulse = Math.sin(scene.time.now / 260);
    for (const p of spots) {
      g.lineStyle(3, 0xffe27a, 0.55 + pulse * 0.3).strokeCircle(p.x, p.y, 15 + pulse * 4);
      g.fillStyle(0xffe27a, 0.95).fillCircle(p.x, p.y, 5);
    }
    if (!spots.length) { this.hintLabel?.setVisible(false); return; }
    if (!this.hintLabel) {
      // Nunito игра не загружает: обычно здесь системный шрифт, а не «Worms UI»
      this.hintLabel = scene.rig.world(scene.add.text(0, 0, 'коснись', {
        fontFamily: 'Nunito, system-ui, sans-serif', fontSize: '20px', fontStyle: '800',
        color: UI.ink, backgroundColor: UI.hint, padding: { x: 7, y: 3 },
      }).setOrigin(0.5, 1).setDepth(DEPTH.AIM));
    }
    this.hintLabel.setVisible(true).setPosition(spots[0].x, spots[0].y - 24 - pulse * 3);
  },

  /**
   * Начало дуги для того, что бросают рукой (граната, банан): тем же
   * счётом, что и у настоящего снаряда, но только первая половина пути до
   * земли (и не дольше 0.6 с). Куда она в итоге ляжет, не видно — только
   * как пойдёт из руки.
   */
  _drawThrowArc(o, vx, vy, weapon) {
    const p = rangeProjectile(this.scene, weapon);
    const terrain = this.scene.terrain;
    const d = Math.hypot(vx, vy) || 1;
    // Точка вылета — как у настоящего выстрела: у потолка ствол упирается в
    // камень, и без луча дуга начиналась внутри него и не рисовалась
    const r0 = terrain.raycast(o.x, o.y, o.x + (vx / d) * CFG.MUZZLE_OFFSET, o.y + (vy / d) * CFG.MUZZLE_OFFSET);
    let x = r0.hit ? r0.freeX : r0.x, y = r0.hit ? r0.freeY : r0.y;
    const dt = 1 / 60;
    // Сначала — весь путь до первого касания земли (или ухода за карту),
    // рисуем только первую половину: иначе дуга упиралась в цель и
    // граната попадала «по линейке». Не длиннее прежних 36 кадров
    const pts = [];
    for (let i = 1; i <= 600; i++) {
      vx += this.scene.wind * (p.windScale ?? 1) * dt;
      vy += CFG.GRAVITY * (p.gravityScale ?? 1) * dt;
      x += vx * dt; y += vy * dt;
      if (terrain.solidAt(x, y) || y > terrain.height || x < 0 || x > terrain.width) break;
      pts.push([x, y]);
    }
    const steps = Math.min(36, Math.floor(pts.length / 2));
    for (let i = 3; i <= steps; i += 3) {
      this.gfx.fillStyle(0xffffff, 0.9 * (1 - i / (steps + 6)));
      this.gfx.fillCircle(pts[i - 1][0], pts[i - 1][1], 3.2);
    }
  },

  /** Пока палец прижат и не поехал — пунктир троса до точки зацепа. */
  _drawHookPreview() {
    const scene = this.scene;
    const w = this.worm;
    if (!this.tap || this.tap.moved || !w || !scene.canHook()) return;
    const p = scene.rig.worldPoint(this.tap);
    const a = scene.hookAnchor(w, p.x, p.y);
    const g = this.gfx;
    const ox = w.x, oy = w.centerY;
    const tx = a ? a.x : p.x, ty = a ? a.y : p.y;
    const d = Math.hypot(tx - ox, ty - oy) || 1;
    const n = Math.min(Math.floor(d / 14), Math.floor(CFG.HOOK_RANGE / 14));
    g.fillStyle(a ? 0xe8d9a8 : 0xff8a8a, a ? 0.95 : 0.6);
    for (let i = 1; i <= n; i++) {
      const k = (i * 14) / d;
      g.fillCircle(ox + (tx - ox) * k, oy + (ty - oy) * k, 2.4);
    }
    if (a) {
      g.lineStyle(3, 0xe8d9a8, 1).strokeCircle(a.x, a.y, 9);
      g.fillStyle(0xe8d9a8, 1).fillCircle(a.x, a.y, 3.5);
    }
  },

  /** Прицел и — во время набора силы — шкала силы для кнопочной схемы. */
  _drawButtonAim(charge) {
    const scene = this.scene;
    const o = this.origin();
    const d = scene.aimDirection();
    const weapon = scene.turn.weapon;

    this._ensureCrosshair();
    this.crosshair.setVisible(true);
    this.crosshair.setPosition(o.x + d.x * CFG.AIM_RAY_LEN, o.y + d.y * CFG.AIM_RAY_LEN);
    if (weapon.trace) this._drawLaserPath(o, d.x, d.y, weapon);

    if (!(charge > 0)) return;
    // Пошёл заряд — стрелка «чей ход» своё сказала, убираем её
    if (this.worm?.marker?.visible) this.worm.setActiveMarker(false);

    this._drawPower(o, d, charge);
    if (weapon.targeted) {
      const speed = charge * CFG.AIM_MAX_POWER;
      this._drawTarget(d.x * speed, d.y * speed, weapon);
    }
  },

  /**
   * Шкала удара (бита, апперкот) над бойцом: красное по краям, зелёное в
   * центре, стрелка ходит туда-обратно (scene.timingNeedle). До первого
   * нажатия стрелка стоит у края и висит подсказка; стрелка «куда
   * смотрит» — в какую сторону полетит сосед. Размеры — в экранных px.
   */
  _drawTiming() {
    const scene = this.scene;
    const w = this.worm;
    if (!w || w.zip) { this.timingLabel?.setVisible(false); return; }
    const z = scene.rig.zoom;
    const o = this.origin();
    const W = 150 / z, H = 16 / z;
    const cx = o.x, cy = o.y - 64 / z;
    const g = this.gfx;
    const bands = [0xe0453a, 0xf08a2c, 0xf2d03b, 0x48c95a, 0xf2d03b, 0xf08a2c, 0xe0453a];
    const sizes = [0.18, 0.14, 0.12, 0.12, 0.12, 0.14, 0.18];
    g.fillStyle(0x0b1018, 0.75).fillRoundedRect(cx - W / 2 - 4 / z, cy - H / 2 - 4 / z, W + 8 / z, H + 8 / z, 6 / z);
    let x = cx - W / 2;
    bands.forEach((c, i) => { g.fillStyle(c, 1).fillRect(x, cy - H / 2, W * sizes[i], H); x += W * sizes[i]; });
    const running = Boolean(scene.timing);
    const nx = cx + (running ? scene.timingNeedle() : -1) * (W / 2);
    g.fillStyle(0xffffff, 1).fillTriangle(nx - 7 / z, cy - H / 2 - 10 / z, nx + 7 / z, cy - H / 2 - 10 / z, nx, cy - H / 2 + 2 / z);
    g.fillRect(nx - 1.5 / z, cy - H / 2, 3 / z, H);
    // Куда полетит сосед: стрелка от бойца в сторону взгляда
    const side = w.facing >= 0 ? 1 : -1;
    g.lineStyle(3 / z, 0xffffff, 0.7).lineBetween(o.x + side * 14 / z, o.y - 4 / z, o.x + side * 40 / z, o.y - 18 / z);
    g.fillStyle(0xffffff, 0.7).fillCircle(o.x + side * 40 / z, o.y - 18 / z, 4 / z);
    // Враг в шаге за размахом: боец сам сделает рывок (BatWeapon.lunge) — пунктир до места удара
    const to = scene.turn?.weapon?.lunge?.(scene, w, side);
    if (to) {
      g.fillStyle(0x8ef0a0, 0.9);
      for (let d = 10; d < Math.abs(to.x - w.x); d += 9) g.fillCircle(w.x + side * d, w.y - 3 / z, 2.4 / z);
      g.lineStyle(2.5 / z, 0x8ef0a0, 0.9).strokeCircle(to.x, to.y - 14, 15);
    }
    if (!this.timingLabel) {
      this.timingLabel = scene.rig.world(scene.add.text(0, 0, '', font(22, 800, '#ffffff')).setOrigin(0.5, 1)
        .setDepth(DEPTH.AIM).setStroke('#0b1018', 5));
    }
    this.timingLabel.setText(running ? 'жми, когда в зелёном!' : 'жми — пустить стрелку')
      .setScale(1 / z).setPosition(cx, cy - H / 2 - 12 / z).setVisible(true);
  },

  /** Шкала силы: столько шариков, сколько набрано, от бойца вдоль прицела. */
  _drawPower(o, d, charge) {
    const n = Math.min(POWER_BLOBS.length, Math.ceil(charge * POWER_BLOBS.length));
    for (let i = 0; i < n; i++) {
      const [r, color] = POWER_BLOBS[i];
      const dist = BLOB_START + i * BLOB_STEP;
      this.gfx.fillStyle(color, 1);
      this.gfx.fillCircle(o.x + d.x * dist, o.y + d.y * dist, r * 0.8);
    }
  },

  /** Подпись у круга отмены рогатки (в мире, над бойцом). */
  _cancelLabel(x, y, on) {
    const s = this.scene;
    if (!this.cancelText) {
      this.cancelText = s.rig.world(s.add.text(0, 0, '', font(19, 800, '#ffd0d0'))
        .setOrigin(0.5, 1).setStroke('#10131a', 5).setDepth(DEPTH.AIM + 1));
    }
    this.cancelText.setText(on ? 'отпусти — выстрела не будет' : 'передумал? верни палец в круг')
      .setPosition(x, y).setScale(1 / s.rig.zoom).setVisible(true);
    this._cancelShown = true;
  },

  _ensureCrosshair() {
    const s = this.scene;
    const team = s.turn.currentTeam;
    if (this.crosshair && this.crosshairTeam === team) return;

    if (!this.crosshair) {
      this.crosshair = s.rig.world(has(s, 'mk_aim')
        ? s.add.image(0, 0, 'mk_aim').setScale(fitScale(s, 'mk_aim', 34)).setDepth(DEPTH.AIM)
        : s.add.circle(0, 0, 6).setStrokeStyle(2, 0xffffff, 0.8).setDepth(DEPTH.AIM));
    }
    this.crosshair.setTint?.(TEAM_COLORS[team] ?? 0xffffff); // прицел — под цвет команды
    this.crosshairTeam = team;
  },

  /**
   * Оружие с целью (авиаудар, телепорт): вместо траектории — метка там,
   * куда придётся удар или где появится боец. Точку считает само оружие,
   * той же функцией, что и при выстреле, — метка не врёт.
   */
  _drawTarget(vx, vy, weapon) {
    const w = this.worm;
    if (!w) return;
    const t = weapon.targetPoint(this.scene, w, vx, vy);
    const g = this.gfx;
    const c = weapon.color;
    if (weapon.id === 'teleport') {
      // Силуэт бойца в точке появления; над водой — красный: утонет
      const col = t.water ? 0xff6b6b : c;
      g.lineStyle(2, col, 0.9);
      g.strokeRoundedRect(t.x - CFG.WORM_W / 2, t.y - CFG.WORM_H, CFG.WORM_W, CFG.WORM_H, 8);
      g.fillStyle(col, 0.18);
      g.fillRoundedRect(t.x - CFG.WORM_W / 2, t.y - CFG.WORM_H, CFG.WORM_W, CFG.WORM_H, 8);
      for (let i = 1; i <= 6; i++) {
        const k = i / 7;
        g.fillStyle(c, 0.25 + k * 0.5);
        g.fillCircle(w.x + (t.x - w.x) * k, w.centerY + (t.y - CFG.WORM_H / 2 - w.centerY) * k, 2.2);
      }
      return;
    }
    if (weapon.cutWidth) {
      const color = t.valid ? c : 0xff6b6b;
      g.lineStyle(3, color, 0.92);
      g.lineBetween(t.x - weapon.cutWidth, t.y + 1, t.x + weapon.cutWidth, t.y + 1);
      g.strokeCircle(t.x, t.y - 5, 10);
      return;
    }
    // Авиаудар: пунктир сверху до земли и полоса накрытия
    // На башне ракеты идут с высоты drop над этажом — оттуда и пунктир
    const top = Math.max(0, this.scene.rig.viewTop, t.tall ? t.y - (weapon.drop ?? 520) : 0);
    for (let y = top; y < t.y - 8; y += 18) {
      g.fillStyle(c, 0.55);
      g.fillRect(t.x - 1, y, 2, 10);
    }
    const half = ((weapon.missiles ?? 5) - 1) / 2 * (weapon.spacing ?? 26) + 20;
    g.lineStyle(3, c, 0.85);
    g.lineBetween(t.x - half, t.y + 2, t.x + half, t.y + 2);
    g.strokeCircle(t.x, t.y - 6, 10);
  },

  _drawSwipe() {
    if (this.worm?.marker?.visible) this.worm.setActiveMarker(false);
    // Палец на «✕» — выстрела не будет, прицел не рисуем
    if (this.pad && this.scene.hud.padCancelOn) { this.crosshair?.setVisible(false); return; }
    const shot = this.computeShot();
    // Рогатка: пока палец в круге отмены, круг виден — отпусти здесь, и
    // выстрела не будет. Особенно ясно, когда натянул и вернул обратно
    if (this.scene.slingAim) {
      const o = this.origin();
      const r = CFG.SLING_MIN / this.scene.rig.zoom;
      const inside = !shot;
      // Красным — только когда это правда отмена (натянул и вернул). С
      // первого касания красное кольцо под пальцем пугало и прятало прицел
      const cancel = inside && this.wasOut;
      this.gfx.lineStyle(3, cancel ? 0xff8a8a : 0xffffff, cancel ? 0.85 : 0.22).strokeCircle(o.x, o.y, r);
      // Первые выстрелы — подпись: как отменить, никто не догадывался сам
      if (this.scene.cancelHint && !this.pad) this._cancelLabel(o.x, o.y - r - 8, cancel);
      if (inside && this.wasOut) {
        this.gfx.lineStyle(4, 0xff8a8a, 0.9);
        this.gfx.lineBetween(o.x - 9, o.y - 9, o.x + 9, o.y + 9);
        this.gfx.lineBetween(o.x + 9, o.y - 9, o.x - 9, o.y + 9);
      }
    }
    if (!shot) return;

    // Свайп — тот же прицел и та же шкала силы, только направление и сила
    // берутся из движения пальца
    const o = this.origin();
    const len = Math.hypot(shot.vx, shot.vy);
    const d = { x: shot.vx / len, y: shot.vy / len };
    this._ensureCrosshair();
    this.crosshair.setVisible(true);
    // Рогатка: крестик за кольцом и за пальцем, в экранных px — на отдалении
    // он не съёживается под палец; к нему — пунктир направления
    const zoom = this.scene.rig.zoom;
    const ray = this.scene.slingAim
      ? Math.max(CFG.AIM_RAY_LEN, (CFG.SLING_MIN + 50) / zoom) : CFG.AIM_RAY_LEN;
    this.crosshair.setPosition(o.x + d.x * ray, o.y + d.y * ray);
    if (this.scene.slingAim) {
      this.gfx.fillStyle(0xffffff, 0.6);
      for (let s = 22; s < ray - 10; s += 12) this.gfx.fillCircle(o.x + d.x * s, o.y + d.y * s, 2.2 / zoom);
    }
    this._drawPower(o, d, shot.power / CFG.AIM_MAX_POWER);
    if (this.scene.slingAim) {
      // Резинка «щёлкает» на каждом шаге шкалы — сила слышна и чувствуется
      // в руке, глаз можно держать на цели
      const stepN = Math.ceil((shot.power / CFG.AIM_MAX_POWER) * POWER_BLOBS.length);
      if (stepN !== this._lastStep) {
        this._lastStep = stepN;
        this.scene.fx.sound('stretch', { power: shot.power / CFG.AIM_MAX_POWER });
        if (stepN % 4 === 0) this.scene.haptic?.('select');
      }
      // Резинка рогатки: от бойца назад, к пальцу
      const pull = Math.min(Math.hypot(this.dragX, this.dragY), CFG.SLING_MAX) / this.scene.rig.zoom;
      this.gfx.lineStyle(3, 0xffffff, 0.35)
        .lineBetween(o.x, o.y, o.x - d.x * pull, o.y - d.y * pull);
      this.gfx.fillStyle(0xffffff, 0.5).fillCircle(o.x - d.x * pull, o.y - d.y * pull, 7);
      const pr = rangeProjectile(this.scene, this.scene.turn.weapon);
      if (pr?.fuse > 0 && pr.bounciness > 0) this._drawThrowArc(o, shot.vx, shot.vy, this.scene.turn.weapon);
      // Батут бросает самого бойца: начало его дуги, без ветра
      if (this.scene.turn.weapon.id === 'spring') {
        this._drawThrowArc(o, shot.vx * SPRING_LAUNCH, shot.vy * SPRING_LAUNCH, { projectile: { windScale: 0 } });
      }
    }
    const weapon = this.scene.turn.weapon;
    if (weapon.targeted) this._drawTarget(shot.vx, shot.vy, weapon);
    if (weapon.trace) this._drawLaserPath(o, d.x, d.y, weapon);
  },

  /** Кукла вуду: чем кончится попадание — здоровье стрелка и цели после выстрела. */
  _drawVoodoo(w, weapon) {
    const me = this.worm;
    const show = Boolean(w && weapon.outcome && me);
    if (!show) { this.voodooLabel?.setVisible(false); return; }
    const mate = !w.isMonster && w.team === me.team;
    const out = mate ? null : weapon.outcome(w, me.health);
    const sum = me.health + w.health;
    const text = mate ? `${Math.ceil(sum / 2)} | ${Math.floor(sum / 2)}` : out.pin ? `-${out.pin}` : `+${out.mine - me.health} | -${out.take}`;
    if (!this.voodooLabel) {
      this.voodooLabel = this.scene.rig.world(this.scene.add.text(0, 0, '', font(22, 800, '#e3b8ff')).setOrigin(0.5, 1)
        .setDepth(DEPTH.AIM).setStroke('#0b1018', 5));
    }
    this.voodooLabel.setText(text).setScale(1 / (this.scene.rig.zoom || 1))
      .setPosition(w.x, w.centerY - 34).setVisible(true);
  },

  /**
   * Лазер: пунктир луча до первой стены и начало отскока — куда отразится,
   * видно, а дальше уже расчёт игрока.
   */
  _drawLaserPath(o, dx, dy, weapon) {
    const s = this.scene;
    const ray = s.terrain.raycast(o.x, o.y, o.x + dx * CFG.MUZZLE_OFFSET, o.y + dy * CFG.MUZZLE_OFFSET);
    const sx = ray.hit ? ray.freeX : ray.x, sy = ray.hit ? ray.freeY : ray.y;
    const path = weapon.trace(s, sx, sy, dx, dy, this.worm);
    const zoom = s.rig.zoom || 1;
    this.gfx.fillStyle(weapon.color, 0.8);
    path.segs.slice(0, 2).forEach(([x0, y0, x1, y1], i) => {
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      const max = i === 0 ? len : Math.min(len, 140);
      for (let t = i === 0 ? 24 : 0; t < max; t += 10) {
        this.gfx.fillCircle(x0 + ((x1 - x0) * t) / len, y0 + ((y1 - y0) * t) / len, (i === 0 ? 2.2 : 1.8) / Math.min(1, zoom));
      }
    });
    this._drawVoodoo(path.hit, weapon);
  },
};
