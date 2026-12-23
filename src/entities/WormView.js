/**
 * Картинка бойца — методы Worm, примешанные к Worm.prototype (Worm.js).
 *
 * Только вид: смайлик или спрайт червяка (нет листов — прямоугольник с
 * глазом), цвет команды свечением или кольцом у ног, число здоровья с
 * досчитывающей полоской, стрелка хода, купол парашюта, трос с крюком,
 * оружие в руках, позы и мимика, шлейф в полёте, призрак или надгробие.
 * Позицию и физику эти методы не меняют (кроме сброса флага walking в
 * конце _syncView — его ставит _walk на каждый кадр ходьбы).
 *
 * Кто зовёт: Worm (конструктор → _buildView, update → _syncView,
 * deployChute/foldChute/kill → свои части вида), TurnManager
 * (setActiveMarker), GameScene (startle/taunt, mood), net/protocol
 * (hurtPose/flashUntil для показа урона из снимка).
 *
 * Без браузера (tools/passability.mjs) _syncView подменяется заглушкой, а
 * _buildView не вызывается вовсе: боец собирается через Object.create.
 * Модуль не импортирует Worm.js — цикла нет.
 */
import { CFG, DEPTH, TEAM_COLORS } from '../config.js';
import { item } from '../core/cosmetics.js';
import { has, meta, fitScale, weaponIcon, AIMED } from '../core/assets.js';
import { font } from '../ui/theme.js';
import { holidayHat, placeHat } from '../ui/holiday.js';

/** Ширина полоски здоровья над бойцом, px. */
const HP_BAR_W = 26;

export const WormView = {
  /**
   * Собрать картинку: лист скина команды (сцена знает, чей) → обычный
   * смайлик → спрайт червяка → прямоугольник. Плюс число здоровья,
   * полоски, стрелка хода; всё — в мировую камеру (rig.world).
   */
  _buildView() {
    const s = this.scene;
    const color = TEAM_COLORS[this.team % TEAM_COLORS.length];
    // Лист бойца — скин его команды (сцена знает, чей); нет такого листа —
    // обычный смайлик, нет и его — червяк
    const wanted = s.skinFor?.(this.team) ?? 'smiley';
    // Украшения: цвет троса, след снаряда, надгробие (core/cosmetics.js)
    this.cos = s.cosmeticsFor?.(this.team) ?? null;
    this.sheet = has(s, wanted) ? wanted : 'smiley';
    this.smiley = has(s, this.sheet);
    this.sprited = this.smiley || has(s, 'worm_idle');

    if (this.smiley) {
      // Смайлик: один лист на все позы, рисуется вдвое мельче кадра
      const m = meta(this.sheet);
      this.view = s.add.sprite(this.x, this.y, this.sheet, 0).setScale(m.scale);
      this.view.setOrigin(0.5, m.originY);
      this.view.play(`${this.sheet}_idle`);
      this.anim = `${this.sheet}_idle`;
      // Смайлики одинаковые, поэтому команду красим контуром: цветное
      // свечение видно и на земле, и на стене, и в полёте. Нет WebGL —
      // нет свечения, тогда остаётся кольцо у ног (ниже)
      if (this.view.preFX) {
        this.view.preFX.setPadding(10);
        this.view.preFX.addGlow(color, 3.2, 0, false, 0.12, 9);
        this.glow = true;
      }
    } else if (this.sprited) {
      // Спрайты WA нарисованы «мордой влево», ноги — не по низу кадра,
      // поэтому точка привязки берётся из sprite-meta.
      const m = meta('worm');
      this.view = s.add.sprite(this.x, this.y, 'worm_idle');
      this.view.setOrigin(0.5, m.originY);
      this.view.play('worm_idle');
      this.anim = 'worm_idle';
    } else {
      this.view = s.add.rectangle(this.x, this.y, CFG.WORM_W, CFG.WORM_H, color);
      this.view.setStrokeStyle(2, 0x141821, 0.85);
      this.view.setOrigin(0.5, 1);
      this.eye = s.add.rectangle(this.x, this.y - CFG.WORM_H + 9, 5, 5, 0x141821)
        .setDepth(DEPTH.WORM + 1);
    }
    s.rig.world(this.view.setDepth(DEPTH.WORM));
    if (this.eye) s.rig.world(this.eye);
    if (this.smiley) this.hat = holidayHat(s, this.sheet);
    if (this.hat) s.rig.world(this.hat.setDepth(DEPTH.WORM));
    if (this.smiley && !this.glow) {
      this.ring = s.rig.world(s.add.ellipse(this.x, this.y, 34, 11)
        .setStrokeStyle(3, color, 0.95).setDepth(DEPTH.WORM - 1));
    }

    // Червяки в оригинале одинаковые, поэтому команду показываем цветом
    // числа здоровья и полоской под ним — как в самой игре.
    this.label = s.add.text(this.x, this.y - CFG.WORM_H - 20, `${this.health}`,
      font(this.smiley ? 19 : 15, 800, hexColor(color))).setOrigin(0.5, 0.5).setDepth(DEPTH.WORM + 2);
    this.label.setStroke('#10131a', 4);
    s.rig.world(this.label);

    this.barBg = s.add.rectangle(this.x, this.y - CFG.WORM_H - 6, HP_BAR_W + 2, 5, 0x101420, 0.85)
      .setOrigin(0.5, 0.5).setDepth(DEPTH.WORM + 2);
    s.rig.world(this.barBg);
    // Белый «хвост» под полоской: здоровье тает, а не исчезает разом
    this.barGhost = s.add.rectangle(this.x - HP_BAR_W / 2, this.y - CFG.WORM_H - 6, HP_BAR_W, 3, 0xffffff)
      .setOrigin(0, 0.5).setDepth(DEPTH.WORM + 2);
    s.rig.world(this.barGhost);
    this.shownHealth = this.health;
    this.bar = s.add.rectangle(this.x - HP_BAR_W / 2, this.y - CFG.WORM_H - 6, HP_BAR_W, 3, color)
      .setOrigin(0, 0.5).setDepth(DEPTH.WORM + 3);
    s.rig.world(this.bar);

    // Нарисованные стрелки — только красная и синяя; зелёным и жёлтым
    // (вечеринка на 3–4) — простой треугольник своего цвета
    const markerKey = `marker_${this.team % 2}`;
    if (this.team < 2 && has(s, markerKey)) {
      this.marker = s.add.sprite(this.x, this.y - CFG.WORM_H - 40, markerKey)
        .setDepth(DEPTH.WORM + 2).setVisible(false);
      s.rig.world(this.marker);
      this.marker.play(markerKey);
      this.markerSprited = true;
    } else {
      this.marker = s.rig.world(s.add.triangle(this.x, this.y - CFG.WORM_H - 40, 0, 0, 14, 0, 7, 12, color)
        .setDepth(DEPTH.WORM + 2).setVisible(false));
    }
  },

  /** Переключить анимацию, если она отличается от текущей. */
  _setAnim(name) {
    // Имена анимаций исторически червячьи; у смайлика тот же набор и свои
    const key = this.smiley ? name.replace('worm_', `${this.sheet}_`) : name;
    if (!this.sprited || this.anim === key) return;
    this.anim = key;
    this.view.play(key, true);
  },

  /**
   * Купол парашюта (deployChute). Спрайт из оригинала — червяк уже висит
   * под куполом, поэтому на время спуска обычный вид прячется и рисуется
   * он один (chuteWhole). Без спрайта — купол от ящика над головой.
   */
  _chuteView() {
    const s = this.scene;
    if (!this.smiley && has(s, 'worm_chute')) {
      this.chute = s.rig.world(s.add.image(this.x, this.y + 2, 'worm_chute')
        .setOrigin(0.5, 1).setDepth(DEPTH.WORM));
      this.chuteWhole = true;
      this.view.setVisible(false);
      this.eye?.setVisible(false);
    } else if (has(s, 'shot_chute') || has(s, 'crate_chute')) {
      const key = has(s, 'shot_chute') ? 'shot_chute' : 'crate_chute';
      this.chute = s.rig.world(s.add.image(this.x, this.y - CFG.WORM_H - 8, key)
        .setOrigin(0.5, 1).setDepth(DEPTH.WORM + 1));
      if (key === 'shot_chute') this.chute.setScale(fitScale(s, key, 62));
      this.chuteWhole = false;
    }
  },

  /** Убрать купол (foldChute) и вернуть обычный вид, если прятали. */
  _foldChuteView() {
    if (this.chute) { this.chute.destroy(); this.chute = null; }
    if (this.chuteWhole) {
      this.view.setVisible(this.alive);
      this.eye?.setVisible(this.alive);
      this.chuteWhole = false;
    }
  },

  /** Рядом рвануло, а не задело: подпрыгнул от испуга (поза на 650 мс). */
  startle() {
    if (!this.alive || this.scene.time.now < (this.hurtUntil ?? 0)) return;
    this.startleUntil = this.scene.time.now + 650;
  },

  /**
   * Только картинка попадания: цифра урона, белая вспышка, лицо «больно»,
   * сжатие. Здоровье не трогает — так снимок (protocol.applyState)
   * показывает остаток урона, которого показ чужого хода не насчитал сам.
   */
  showHurt(amount) {
    if (!this.alive || amount <= 0) return;
    this.hurtPose = 'worm_hurt';
    this.hurtUntil = this.scene.time.now + 1300;
    this.flashUntil = this.scene.time.now + 110;
    this.squash = 0.8;
    this.scene.fx?.damageNumber?.(this.x, this.centerY - 10, amount);
  },

  /** Части вида, которые гаснут, когда боец уходит под воду или гибнет. */
  _fadeParts() {
    return [this.view, this.label, this.bar, this.barBg, this.barGhost, this.eye, this.ring, this.guardIcon, this.held, this.hat, this.bag,
      ...this._statusParts()].filter(Boolean);
  },

  /**
   * Выбыл в показе чужого хода (Worm._downInShow): та же картинка гибели,
   * что у ходившего (_dieView), — призрак, «нокаут», вид тает, — но без
   * уничтожения: боец ещё жив. Надгробие поставит kill из снимка
   * (_dieView, ветка down), а если у ходившего он уцелел — _surfaceView.
   */
  _downView() {
    const s = this.scene;
    const grave = this.cos && item('grave', this.cos.grave);
    if (this.smiley && !grave?.emoji) this._ghost();
    s.fx?.knockout(this.x, this.centerY);
    this.marker.setVisible(false);
    this._downTween = s.tweens.add({ targets: this._fadeParts(), alpha: 0, duration: 400 });
  },

  /** Снимок говорит, что выбывший в показе жив: вернуть вид. */
  _surfaceView() {
    this._downTween?.stop();
    this._downTween = null;
    for (const o of this._fadeParts()) o.setAlpha(1);
  },

  /** Соперник промахнулся: посмеяться (поза на ms мс). */
  taunt(ms = 1400) {
    if (!this.alive || this.mood) return;
    this.tauntUntil = this.scene.time.now + ms;
  },

  /** Стрелка «чей ход» над бойцом (TurnManager). */
  setActiveMarker(on) {
    if (!this.alive) return;
    this.marker.setVisible(on);
  },

  /**
   * Отлетает от взрыва — за ним шлейф из полупрозрачных копий. Только
   * картинка: позиция и физика не трогаются.
   */
  _trail() {
    if (!this.smiley || !this.alive || this.grounded || this.zip || this.hang) return;
    if (Math.hypot(this.vx, this.vy) < 420) return;
    const now = this.scene.time.now;
    if (now - (this._ghostAt ?? 0) < 45) return;
    this._ghostAt = now;
    const v = this.view;
    const g = this.scene.rig.world(this.scene.add.image(v.x, v.y, v.texture.key, v.frame.name)
      .setOrigin(v.originX, v.originY).setScale(v.scaleX, v.scaleY).setFlipX(v.flipX)
      .setRotation(v.rotation).setAlpha(0.38).setDepth(DEPTH.WORM - 1).setTintFill(0xffffff));
    this.scene.tweens.add({ targets: g, alpha: 0, scale: v.scaleX * 0.8, duration: 260, onComplete: () => g.destroy() });
  },

  /** Гибель (kill), до сцены: трос, крюк, оружие в руках и стрелка хода пропадают. */
  _dropGear() {
    this.bubbleView?.destroy();
    this.bubbleView = null;
    this.rope?.destroy();
    this.rope = null;
    this.hookTip?.destroy();
    this.hookTip = null;
    this.held?.destroy();
    this.held = null;
    this.marker.setVisible(false);
  },

  /**
   * Гибель (kill), после сцены: призрак, тающий вид, потом надгробие.
   * Выбывший в показе чужого хода (down: призрак уже был, вид погас,
   * _downView) — сразу надгробие, на месте из снимка.
   */
  _dieView() {
    const s = this.scene;
    const gx = Math.round(this.x), gy = Math.round(this.y);
    const remove = () => {
      this.view.destroy();
      this.label.destroy();
      this.guardIcon?.destroy();
      for (const o of this._statusParts()) o.destroy();
      this.iceView = null;
      this.statusIcons = {};
      this.bar.destroy();
      this.barBg.destroy();
      this.barGhost?.destroy();
      if (this.eye) this.eye.destroy();
      this.ring?.destroy();
      this.hat?.destroy();
      this.hat = null;
      this.bag?.destroy();
      this.bag = null;
      this.marker.destroy();
      this._placeGrave(gx, gy);
    };
    if (this.down) { this._downTween?.stop(); remove(); return; }
    const grave = this.cos && item('grave', this.cos.grave);
    if (this.smiley && !grave?.emoji) this._ghost();
    s.fx?.knockout(this.x, this.centerY);
    s.tweens.add({
      targets: [this.view, this.label, this.bar, this.barBg, this.barGhost, this.eye, this.ring, this.hat, this.bag].filter(Boolean),
      alpha: 0,
      y: '+=6',
      duration: 400,
      onComplete: remove,
    });
  },

  /**
   * Пузырь вокруг бойца (Worm.bubble; у зрителя — бит записи WF.BUBBLE):
   * прозрачный шар с бликом, чуть дышит. Нет пузыря — картинку долой.
   */
  _syncBubble(rx, ry) {
    if (!this.bubble || !this.alive) {
      if (this.bubbleView) { this.bubbleView.destroy(); this.bubbleView = null; }
      return;
    }
    const s = this.scene;
    if (!this.bubbleView && has(s, 'fx_bubble')) {
      // Рисованный радужный пузырь (лист weapons4_hands, клетка 16)
      this.bubbleView = s.rig.world(s.add.image(0, 0, 'fx_bubble').setScale(fitScale(s, 'fx_bubble', 58))
        .setAlpha(0.78).setDepth(DEPTH.WORM + 1));
      this.bubbleBase = this.bubbleView.scaleX;
    }
    if (!this.bubbleView) {
      this.bubbleBase = 1;
      const g = s.add.graphics();
      g.fillStyle(0x9fe3ff, 0.18).fillCircle(0, 0, 26);
      g.lineStyle(3, 0xe8fbff, 0.9).strokeCircle(0, 0, 26);
      g.lineStyle(2, 0xb8f0ff, 0.6).strokeCircle(0, 0, 22);
      g.fillStyle(0xffffff, 0.85).fillEllipse(-10, -13, 10, 6);
      g.fillStyle(0xffffff, 0.6).fillCircle(11, 12, 2.5);
      this.bubbleView = s.rig.world(g.setDepth(DEPTH.WORM + 1));
    }
    const k = 1 + Math.sin(s.time.now / 140) * 0.05;
    const b = this.bubbleBase ?? 1;
    this.bubbleView.setPosition(rx, ry - CFG.WORM_H / 2).setScale(b * k, b * (2 - k));
  },

  /**
   * Состояния бойца рисованными значками справа от числа здоровья (только
   * вид, по уже известному состоянию): замёрз (frozen/iced — ещё и глыба
   * льда fx_iceblock вокруг), в ядовитом газе, в огне, под меткой «Маяка».
   * Значка нет (картинка не загрузилась) — состояние видно, как раньше
   * (голубой оттенок, облако, пламя, прицел на земле).
   */
  _syncStatus(rx, ry, ly) {
    const s = this.scene;
    const on = this.alive && !this.down;
    const iced = on && Boolean(this.frozen || this.iced);
    if (iced && !this.iceView && has(s, 'fx_iceblock')) {
      this.iceView = s.rig.world(s.add.image(0, 0, 'fx_iceblock').setScale(fitScale(s, 'fx_iceblock', CFG.WORM_H * 1.9))
        .setAlpha(0.8).setDepth(DEPTH.WORM + 1));
    }
    if (this.iceView) {
      this.iceView.setVisible(iced);
      if (iced) this.iceView.setPosition(rx, ry - CFG.WORM_H / 2 + 1).setAlpha(0.8);
    }
    const want = [];
    if (on) {
      if (iced) want.push('st_frozen');
      if (s.gas?.some((g) => g.alive && g.contains(this))) want.push('st_poison');
      if (s.fire?.some((f) => f.alive && f.contains(this))) want.push('st_burn');
      if (s.marks?.some((m) => m.alive && Math.abs(m.x - this.x) < 34 && Math.abs(m.y - this.y) < 30)) want.push('st_marked');
    }
    this.statusIcons ??= {};
    let i = 0;
    for (const key of ['st_frozen', 'st_poison', 'st_burn', 'st_marked']) {
      const show = want.includes(key);
      let ic = this.statusIcons[key];
      if (show && !ic && has(s, key)) {
        ic = this.statusIcons[key] = s.rig.world(s.add.image(0, 0, key).setScale(fitScale(s, key, 20))
          .setDepth(this.label.depth));
      }
      if (!ic) continue;
      ic.setVisible(show);
      if (show) ic.setPosition(rx + this.label.width / 2 + 13 + 21 * i++, ly + 1);
    }
  },

  /** Значки состояний и лёд — для гибели и ухода под воду. */
  _statusParts() {
    return [this.iceView, ...Object.values(this.statusIcons ?? {})].filter(Boolean);
  },

  /** Надгробие на месте гибели — если под ним осталась земля. */
  _placeGrave(x, y) {
    const s = this.scene;
    // Купленное надгробие-эмодзи — встаёт на месте гибели и остаётся
    const bought = this.cos && item('grave', this.cos.grave);
    if (bought?.emoji && has(s, `emoji_${bought.emoji}`)) {
      const top = this.terrain.surfaceYAt(x, Math.max(0, y - 60));
      if (top === null || top > CFG.DROWN_Y) return;
      const g = s.rig.world(s.add.image(x, top + 2, `emoji_${bought.emoji}`).setOrigin(0.5, 1)
        .setScale(0.3).setDepth(DEPTH.WORM - 1).setAlpha(0));
      s.tweens.add({ targets: g, alpha: 1, scale: 0.42, duration: 360, ease: 'Back.easeOut' });
      return;
    }
    // У смайлика вместо надгробия улетает призрак
    if (this.smiley || !has(s, 'grave')) return;
    const top = this.terrain.surfaceYAt(x, Math.max(0, y - 60));
    if (top === null || top > CFG.DROWN_Y) return;
    const grave = s.rig.world(s.add.image(x, top + 1, 'grave')
      .setOrigin(0.5, 1).setDepth(DEPTH.WORM - 1).setAlpha(0));
    s.tweens.add({ targets: grave, alpha: 1, duration: 300 });
  },

  /** Призрак: поднимается с места гибели и тает. */
  _ghost() {
    const s = this.scene;
    const m = meta(this.sheet);
    const g = s.rig.world(s.add.image(this.x, this.centerY, this.sheet, m.ghost)
      .setScale(m.scale).setDepth(DEPTH.WORM + 4).setAlpha(0.95));
    if (g.setFlipX) g.setFlipX(this.facing > 0);
    s.tweens.add({
      targets: g, y: this.centerY - 90, alpha: 0, duration: 1800, ease: 'Sine.easeOut',
      onComplete: () => g.destroy(),
    });
  },

  /**
   * Каждый кадр: вид за бойцом. Поворот на стене и потолке, сплющивание,
   * вспышка урона и голубой лёд, отражение по взгляду, поза, глаз и кольцо,
   * купол, число здоровья с полосками, щит, шлейф, стрелка хода.
   */
  _syncView() {
    const rx = Math.round(this.x);
    const ry = Math.round(this.y);
    // На стене и потолке боец «стоит» на них ногами: поворачиваем вид
    // вокруг точки ног и ставим её на ту поверхность, за которую держится
    const hw = CFG.WORM_W >> 1;
    if (this.hang === 'ceil') { this.view.setPosition(rx, ry - CFG.WORM_H + 1); this.view.setRotation(Math.PI); }
    else if (this.hang === 'left') { this.view.setPosition(rx - hw, ry - CFG.WORM_H / 2); this.view.setRotation(Math.PI / 2); }
    else if (this.hang === 'right') { this.view.setPosition(rx + hw, ry - CFG.WORM_H / 2); this.view.setRotation(-Math.PI / 2); }
    else { this.view.setPosition(rx, ry); this.view.setRotation(0); }
    this._drawRope();
    this._syncHeld(rx);
    // Сплющивание и вытягивание: приземлился, получил, прыгнул. Затухает
    // само за несколько кадров; знак минус — вытянут вверх
    const base = this.smiley ? meta(this.sheet).scale : 1;
    const sq = this.squash ?? 0;
    this.view.setScale(base * (1 + 0.24 * sq), base * (1 - 0.24 * sq));
    this.squash = Math.abs(sq) < 0.02 ? 0 : sq * 0.82;
    if (this.view.setTintFill) {
      if (this.scene.time.now < (this.flashUntil ?? 0)) this.view.setTintFill(0xffffff);
      else if (this.frozen || this.iced) this.view.setTint(0x9fd8ff);   // замёрз — голубой, пропустит ход
      else if (this.view.isTinted) this.view.clearTint();
    }

    // Спрайты нарисованы мордой влево, поэтому отражаем при движении вправо
    // Поворот на π у потолка уже зеркалит картинку — второй раз не надо,
    // иначе лицо смотрит в одну сторону, а ствол в другую
    const flip = this.sprited ? this.facing > 0 : this.facing < 0;
    if (this.view.setFlipX) this.view.setFlipX(this.hang === 'ceil' ? !flip : flip);

    if (this.smiley) this._syncSmiley(rx);
    else if (this.sprited) {
      if (this.posed) this._setAnim(this.posed);
      else if (this.hang) this._setAnim('worm_idle');
      else if (!this.grounded) this._setAnim('worm_fall');
      else if (this.walking || this.scene.time.now < (this.remoteWalkUntil ?? 0)) this._setAnim('worm_walk');
      else this._setAnim('worm_idle');
    }

    if (this.eye) this.eye.setPosition(rx + this.facing * 6, ry - CFG.WORM_H + 9);
    if (this.ring) this.ring.setPosition(rx, ry).setVisible(this.grounded && !this.zip);
    // Купол: под ним боец целиком — покачиваем; над головой — просто держим
    // Праздничный колпак — число здоровья и стрелка хода чуть выше него
    let lift = this.hat && !this.hang ? 13 : 0;
    if (this.chute) {
      if (this.chuteWhole) {
        this.chute.setPosition(rx, ry + 2);
        this.chute.setRotation(Math.sin(this.scene.time.now / 320) * 0.14);
        if (this.chute.setFlipX) this.chute.setFlipX(this.facing > 0);
        lift = this.chute.displayHeight - CFG.WORM_H + 4;
      } else {
        this.chute.setPosition(rx, ry - CFG.WORM_H - 8);
        lift = this.chute.displayHeight + 4;
      }
    }

    // Число здоровья досчитывает вниз, а пока тает — подрагивает
    const frameDt = Math.min(0.05, (this.scene.game?.loop?.delta ?? 16) / 1000);
    const drop = this.shownHealth - this.health;
    if (drop > 0.5) this.shownHealth = Math.max(this.health, this.shownHealth - Math.max(40, drop * 2.5) * frameDt);
    else this.shownHealth = this.health;
    const shake = drop > 0.5 ? Math.sin(this.scene.time.now / 28) * 2.5 : 0;
    // Висит на потолке — здоровье под ним, а не внутри камня
    const ceil = this.hang === 'ceil';
    const ly = ceil ? ry + 30 : ry - CFG.WORM_H - 20 - lift;
    const by = ceil ? ry + 17 : ry - CFG.WORM_H - 7 - lift;
    this.label.setPosition(rx + shake, ly);
    this.label.setText(`${Math.round(this.shownHealth)}`);
    // Окопался — щит у числа здоровья, до своего следующего хода:
    // рисованный значок st_shield, эмодзи 🛡 или текст
    if (this.guard && !this.guardIcon) {
      const s = this.scene;
      this.guardIcon = s.rig.world(has(s, 'st_shield')
        ? s.add.image(0, 0, 'st_shield').setScale(fitScale(s, 'st_shield', 22))
        : s.textures.exists('emoji_shield')
          ? s.add.image(0, 0, 'emoji_shield').setScale(22 / 128)
          : s.add.text(0, 0, '🛡', { fontSize: '18px' }).setOrigin(0.5));
      this.guardIcon.setDepth(this.label.depth);
    }
    if (this.guardIcon) {
      this.guardIcon.setVisible(Boolean(this.guard) && this.alive);
      this.guardIcon.setPosition(rx - this.label.width / 2 - 14, ly + 1);
    }
    this._syncStatus(rx, ry, ly);
    this.barBg.setPosition(rx, by);
    this.bar.setPosition(rx - HP_BAR_W / 2, by);
    this.bar.width = HP_BAR_W * (this.health / CFG.MAX_HEALTH);
    this.barGhost.setPosition(rx - HP_BAR_W / 2, by);
    this.barGhost.width = HP_BAR_W * (this.shownHealth / CFG.MAX_HEALTH);
    this._trail();
    if (this.hat) placeHat(this.scene, this.hat, this.view, this.sheet);
    this.bag?.setPosition(rx - this.facing * 17, ry - 11).setVisible(this.view.visible);
    this._syncBubble(rx, ry);

    if (this.marker.visible) {
      const bob = Math.sin(this.scene.time.now / 220) * 4;
      const dx = this.markerSprited ? 0 : -7;
      // Выше числа здоровья: раньше стрелка садилась прямо на него («1⬇0»)
      this.marker.setPosition(rx + dx, ry - CFG.WORM_H - 58 - lift + bob);
    }
    this.walking = false;
  },

  /**
   * Поза смайлика: у него лицо, и оно должно отвечать на происходящее —
   * летит по тросу, больно, целится, победил. Полёт рисуется вокруг центра
   * и разворачивается по направлению рывка; остальное стоит на ногах.
   * Math.random здесь — только взгляд по сторонам, на бой не влияет.
   */
  _syncSmiley(rx) {
    const scene = this.scene;
    const m = meta(this.sheet);
    const now = scene.time.now;
    if (this.zip) {
      const dx = this.zip.ax - this.x, dy = this.zip.ay - this.centerY;
      this._setAnim('worm_fly');
      this.view.setOrigin(0.5, 0.5);
      this.view.setPosition(rx, Math.round(this.centerY));
      this.view.setFlipX(dx > 0);
      this.view.setRotation(dx > 0 ? Math.atan2(dy, dx) : Math.atan2(-dy, -dx));
      return;
    }
    this.view.setOrigin(0.5, m.originY);
    const aiming = scene.turn?.activeWorm === this
      && (scene.charging || scene.aim?.mode === 'aim');
    // posed — поза из записи хода (net/trackPlay.js): у ходившего была эта
    if (this.posed) this._setAnim(this.posed);
    else if (this.mood) this._setAnim(this.mood);
    else if (now < (this.hurtUntil ?? 0)) this._setAnim(this.hurtPose);
    else if (now < (this.startleUntil ?? 0) && this.grounded) this._setAnim('worm_surprised');
    else if (now < (this.tauntUntil ?? 0) && this.grounded) this._setAnim('worm_win');
    else if (this.hang) this._setAnim(aiming ? 'worm_aim' : 'worm_idle');
    else if (!this.grounded) this._setAnim('worm_fall');
    else if (aiming) this._setAnim('worm_aim');
    else if (this.walking || now < (this.remoteWalkUntil ?? 0)) this._setAnim('worm_walk');
    else this._setAnim('worm_idle');

    // Испуг — подпрыгнул на месте (только картинка)
    const st = (this.startleUntil ?? 0) - now;
    if (st > 0 && this.grounded) this.view.y -= Math.sin((1 - st / 650) * Math.PI) * 12;
    // Взгляд: кто не ходит — следит за летящим снарядом, а в тишине иногда
    // оглядывается. Только отражение картинки, facing не трогаем
    if (scene.turn?.activeWorm !== this && this.grounded && !this.hang) {
      const p = scene.projectiles?.find((x) => x.alive);
      let look = 0;
      if (p && Math.abs(p.x - this.x) > 6) look = Math.sign(p.x - this.x);
      else if (now < (this._glanceUntil ?? 0)) look = -this.facing;
      else if (now > (this._glanceNext ??= now + 2500 + Math.random() * 4000)) {
        this._glanceUntil = now + 700 + Math.random() * 500;
        this._glanceNext = now + 3500 + Math.random() * 5000;
      }
      if (look) this.view.setFlipX(look > 0);
    }
  },

  /**
   * Оружие в руках. Держит его только тот, чей сейчас ход: выбранное оружие
   * в перчатке висит у бойца со стороны, куда он целится. Стволы (базука,
   * дробовик, бита, крот) поворачиваются по прицелу, остальное — граната,
   * мина, пульт — просто держат перед собой.
   */
  _syncHeld(rx) {
    const s = this.scene;
    const turn = s.turn;
    const mine = turn?.activeWorm === this && turn.state === 'aim' && !this.zip && !s.landing?.();
    const key = mine ? weaponIcon(s, turn.weapon) : null;
    if (!key || !key.startsWith('hand_')) { this.held?.setVisible(false); return; }
    if (!this.held) {
      this.held = s.rig.world(s.add.image(0, 0, key).setDepth(DEPTH.WORM + 1));
    }
    if (this.heldKey !== key) {
      this.heldKey = key;
      this.held.setTexture(key).setScale(fitScale(s, key, 34));
    }
    const d = s.heldDirection?.() ?? { x: this.facing, y: 0 };
    const left = d.x < 0;
    const cy = this.centerY + 2;
    if (AIMED.has(turn.weapon.id)) {
      this.held.setPosition(rx + d.x * 17, cy + d.y * 17);
      this.held.setRotation(Math.atan2(d.y, d.x));
      this.held.setFlipX(false).setFlipY(left);      // влево — не вверх ногами
    } else {
      this.held.setPosition(rx + (left ? -17 : 17), cy + 2);
      this.held.setRotation(0);
      this.held.setFlipY(false).setFlipX(left);
    }
    this.held.setVisible(true);
  },

  /** Трос рывка: тёмная подложка, цветная нить по украшению, крюк в стене. */
  _drawRope() {
    if (!this.zip) {
      if (this.rope) this.rope.clear();
      this.hookTip?.setVisible(false);
      return;
    }
    const s = this.scene;
    if (!this.rope) this.rope = s.rig.world(s.add.graphics().setDepth(DEPTH.WORM - 1));
    const g = this.rope;
    const { ax, ay } = this.zip;
    g.clear();
    g.lineStyle(4, 0x1a1208, 0.55).lineBetween(this.x, this.centerY, ax, ay);
    g.lineStyle(2, ropeColor(this.cos, s.time.now), 1).lineBetween(this.x, this.centerY, ax, ay);
    // На конце троса — крюк, носом в стену
    if (has(s, 'shot_hook')) {
      if (!this.hookTip) {
        this.hookTip = s.rig.world(s.add.image(0, 0, 'shot_hook').setDepth(DEPTH.WORM)
          .setOrigin(0.8, 0.5).setScale(fitScale(s, 'shot_hook', 30)));
      }
      this.hookTip.setPosition(ax, ay).setVisible(true)
        .setRotation(Math.atan2(ay - this.centerY, ax - this.x));
    } else {
      g.fillStyle(0xe8d9a8, 1).fillCircle(ax, ay, 4);
    }
  },
};

/** Цвет троса по украшению; радужный переливается со временем. */
function ropeColor(cos, now) {
  const it = cos && item('rope', cos.rope);
  if (it?.rainbow) return Phaser.Display.Color.HSVToRGB(((now / 900) % 1), 0.75, 1).color;
  return it?.color ?? 0xe8d9a8;
}

/** 0xff5a5a → '#ff5a5a' (цвет команды для текста). */
function hexColor(n) {
  return `#${n.toString(16).padStart(6, '0')}`;
}
