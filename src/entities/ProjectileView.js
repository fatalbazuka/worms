/**
 * Картинка снаряда — методы Projectile, примешанные к Projectile.prototype
 * (Projectile.js).
 *
 * Вид выбирается по наличию текстур: своя картинка shot_<id> (или
 * weapon.shotKey) → спрайтшит weapon.spriteKey (rotational — кадры это 32
 * поворота) → кружок цвета оружия. Своя картинка кувыркается в полёте, а
 * «острая» (projectile.pointed) смотрит носом по курсу с поправкой
 * projectile.tilt (рад) — так нарисован файл. След — по украшению
 * стрелка (core/cosmetics.js). Над зарядом с фитилём — секунды до
 * взрыва цифрой (граната, святая, динамит, липучка, овца), у базуки на
 * прямом участке — пламя двигателя, у поля магнита — кольца, что
 * сходятся к нему, и молнии к пойманным. На физику ничего здесь не влияет.
 */
import { DEPTH } from '../config.js';
import { item } from '../core/cosmetics.js';
import { has, rotFrame, meta, fitScale } from '../core/assets.js';
import { font } from '../ui/theme.js';

export const ProjectileView = {
  _buildView() {
    const s = this.scene;
    const p = this.weapon.projectile;
    const key = this.weapon.spriteKey;
    this.sprited = Boolean(key) && has(s, key);
    // Своя картинка снаряда: одна на все повороты. Ракеты и мины смотрят
    // носом по курсу, остальное кувыркается в полёте
    const own = this.weapon.shotKey ?? `shot_${this.weapon.id}`;
    if (has(s, own)) {
      this.own = true;
      this.sprited = false;
      this.pointed = Boolean(p.pointed);
      this.tilt = p.tilt ?? 0;
      const size = Math.max(14, (meta(key)?.frameWidth ?? p.radius * 4) * 1.35);
      this.view = s.add.image(this.x, this.y, own).setScale(fitScale(s, own, size));
      if (this.pointed) this.view.setRotation(Math.atan2(this.vy, this.vx) + this.tilt);
    } else if (this.sprited) {
      this.view = s.add.sprite(this.x, this.y, key);
      // rotational — кадры это 32 предрассчитанных поворота, а не анимация
      if (this.weapon.rotational) this.view.setFrame(rotFrame(this.vx, this.vy));
      else if (s.anims.exists(key)) this.view.play(key);
    } else {
      this.view = s.add.circle(this.x, this.y, p.radius, this.weapon.color);
      this.view.setStrokeStyle(2, 0x1a1a24, 0.6);
    }
    s.rig.world(this.view.setDepth(DEPTH.PROJECTILE));

    if (p.trail || p.cruise > 0 || p.field) {
      this.trail = s.rig.world(s.add.graphics().setDepth(DEPTH.PROJECTILE - 1));
    }
  },

  /** Секунды до взрыва цифрой над зарядом; смена цифры — тик. */
  _syncFuse() {
    if (this.weapon.projectile.field) return;
    if (!(this.fuseLeft > 0)) { this.fuseText?.setVisible(false); return; }
    const n = Math.ceil(this.fuseLeft);
    if (!this.fuseText) {
      this.fuseText = this.scene.rig.world(this.scene.add.text(0, 0, '', font(18, 800, '#ffe27a'))
        .setOrigin(0.5, 1).setDepth(DEPTH.PROJECTILE + 1));
    }
    if (n !== this._fuseShown) {
      if (this._fuseShown != null) this.scene.fx?.sound('tick');
      this._fuseShown = n;
      this.fuseText.setText(String(n)).setColor(n <= 1 ? '#ff6b6b' : '#ffe27a');
    }
    this.fuseText.setVisible(true).setPosition(this.x, this.y - this.weapon.projectile.radius - 10);
  },

  /** Поле магнита: кольца сходятся к точке, к пойманным — дрожащие молнии. */
  _drawField(g) {
    const f = this.weapon.projectile.field;
    const t = this.age;
    const left = Math.max(0, this.fuseLeft);
    const total = this.weapon.projectile.fuse || 1;
    // Последние полсекунды — мигает: сейчас отпустит
    const warn = left < 0.5 && Math.sin(t * 40) > 0;
    const color = warn ? 0x8ad4ff : 0xff5a6e;
    for (let i = 0; i < 3; i++) {
      const k = 1 - (((t * 1.6) + i / 3) % 1);
      g.lineStyle(3, color, 0.25 + 0.5 * (1 - k)).strokeCircle(this.x, this.y, f.radius * k);
    }
    g.lineStyle(2, color, 0.18).strokeCircle(this.x, this.y, f.radius);
    // Сколько осталось — дуга вокруг магнита
    g.lineStyle(4, 0xffe27a, 0.9).beginPath();
    g.arc(this.x, this.y, 16, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (left / total));
    g.strokePath();
    const cy = this.y - f.lift;
    for (const w of this.scene.worms) {
      if (!w.alive) continue;
      // У зрителя поле никого не ловит (см. _fieldStep) — рисуем по радиусу
      const held = this.scene.replaying
        ? Math.hypot(w.x - this.x, w.centerY - cy) <= f.radius
        : this.caught?.has(w);
      if (!held) continue;
      g.lineStyle(2, 0xffe9a8, 0.85).beginPath();
      g.moveTo(this.x, this.y);
      const n = 6;
      for (let j = 1; j < n; j++) {
        const q = j / n;
        const jx = Math.sin(t * 50 + j * 2.3) * 5, jy = Math.cos(t * 43 + j * 1.7) * 5;
        g.lineTo(this.x + (w.x - this.x) * q + jx, this.y + (w.centerY - this.y) * q + jy);
      }
      g.lineTo(w.x, w.centerY);
      g.strokePath();
    }
  },

  /** Пламя базуки на прямом участке: язык огня позади ракеты. */
  _drawFlame(g) {
    const sp = Math.hypot(this.vx, this.vy) || 1;
    const ux = this.vx / sp, uy = this.vy / sp;
    const flick = 0.75 + 0.25 * Math.sin(this.age * 60);
    const L = 46 * flick;
    const bx = this.x - ux * 8, by = this.y - uy * 8;
    // Ореол — чтобы двигатель читался и на мелком экране телефона
    g.fillStyle(0xff9a3c, 0.25).fillCircle(bx - ux * 10, by - uy * 10, 14);
    g.fillStyle(0xff5a1f, 0.85).fillTriangle(
      bx + uy * 8, by - ux * 8, bx - uy * 8, by + ux * 8, bx - ux * L, by - uy * L);
    g.fillStyle(0xffe27a, 0.95).fillTriangle(
      bx + uy * 4, by - ux * 4, bx - uy * 4, by + ux * 4, bx - ux * L * 0.55, by - uy * L * 0.55);
  },

  /** Точка следа (не больше 60 последних). */
  _pushTrail() {
    if (!this.trail) return;
    this.trailPts.push(this.x, this.y);
    if (this.trailPts.length > 120) this.trailPts.splice(0, 2);
  },

  /** Кадр: позиция, поворот или кувырок, мигание фитиля, след. */
  _syncView() {
    this.view.setPosition(this.x, this.y);
    if (this.weapon.projectile.boomerang) this.view.rotation += 0.45;
    if (this.walking) {
      // Бежит: смотрит по ходу (эмодзи 🐑 нарисована мордой влево) и
      // подпрыгивает на каждом шаге
      // Запасной круг (картинка не загрузилась) отражать не умеет
      this.view.setFlipX?.(this.dir > 0);
      this.view.setRotation(this.air ? 0 : Math.sin(this.age * 18) * 0.12);
      this.view.y -= this.air ? 0 : Math.abs(Math.sin(this.age * 18)) * 2;
    } else if (this.own && !this.resting && !this.stuck && (this.vx || this.vy)) {
      if (this.pointed) this.view.setRotation(Math.atan2(this.vy, this.vx) + this.tilt);
      else this.view.rotation += (this.vx >= 0 ? 1 : -1) * 0.14;
    }
    if (this.sprited && this.weapon.rotational && !this.resting) {
      this.view.setFrame(rotFrame(this.vx, this.vy));
    }
    if (this.fuseLeft > 0 && !this.weapon.projectile.field) {
      // мигание фитиля
      const blink = Math.sin(this.age * 22) > 0;
      this.view.setAlpha(blink ? 1 : 0.55);
    }
    this._syncFuse();
    if (this.weapon.projectile.field) {
      // Магнит дрожит, пока тянет
      this.view.setRotation(Math.sin(this.age * 45) * 0.12);
      this.trail.clear();
      this._drawField(this.trail);
      return;
    }
    if (this.trail) {
      this.trail.clear();
      if (this.cruiseLeft > 0) this._drawFlame(this.trail);
      const pts = this.trailPts;
      // След по украшению стрелка: свой цвет, радуга или точки-звёздочки
      const cos = this.owner?.cos && item('trail', this.owner.cos.trail);
      const n = pts.length;
      for (let i = 2; i < n; i += 2) {
        const a = (i / n) * (cos?.price ? 0.85 : 0.45);
        let color = cos?.color ?? this.weapon.color;
        if (cos?.rainbow) color = Phaser.Display.Color.HSVToRGB(((i / n) + this.age) % 1, 0.8, 1).color;
        if (cos?.dots) {
          if (i % 8 === 0) this.trail.fillStyle(color, a).fillCircle(pts[i], pts[i + 1], 3.5);
          continue;
        }
        this.trail.lineStyle(cos?.price ? 3 : 2, color, a);
        this.trail.lineBetween(pts[i - 2], pts[i - 1], pts[i], pts[i + 1]);
      }
    }
  },

  _cleanupView() {
    this.view.destroy();
    if (this.trail) this.trail.destroy();
    this.fuseText?.destroy();
  },
};
