/**
 * Картинка снаряда — методы Projectile, примешанные к Projectile.prototype
 * (Projectile.js).
 *
 * Вид выбирается по наличию текстур: своя картинка shot_<id> (или
 * weapon.shotKey) → спрайтшит weapon.spriteKey (rotational — кадры это 32
 * поворота) → кружок цвета оружия. Своя картинка кувыркается в полёте, а
 * «острая» (projectile.pointed) смотрит носом по курсу с поправкой
 * projectile.tilt (рад) — так нарисован файл. След — по украшению
 * стрелка (core/cosmetics.js). На физику ничего здесь не влияет.
 */
import { DEPTH } from '../config.js';
import { item } from '../core/cosmetics.js';
import { has, rotFrame, meta, fitScale } from '../core/assets.js';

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

    if (p.trail) {
      this.trail = s.rig.world(s.add.graphics().setDepth(DEPTH.PROJECTILE - 1));
    }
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
    if (this.fuseLeft > 0) {
      // мигание фитиля
      const blink = Math.sin(this.age * 22) > 0;
      this.view.setAlpha(blink ? 1 : 0.55);
    }
    if (this.trail) {
      this.trail.clear();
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
  },
};
