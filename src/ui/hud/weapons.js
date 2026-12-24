/**
 * Оружие в HUD (миксин Hud.prototype): плашка текущего ствола или лента,
 * шкала заряда, патроны, кружки тросов.
 *
 * Плашка (_buildWeapons, this.slot) — ПК и обычный телефон: видно одно
 * оружие, тап открывает арсенал (Inventory). Лента (_buildWeaponStrip,
 * this.strip) — арена с крюком на телефоне: шесть–восемь кружков под верхней
 * панелью, тап — сразу в руках; весь арсенал — в карточке ствола (hand.js). У ленты
 * плашки нет (tests/single.mjs: noPlate), у плашки — ленты.
 *
 * Оружие меняется только через scene.turn.setWeaponIndex — и только в свой
 * ход (canPlayerAct). TurnManager зовёт обратно hud.setWeaponIndex(i), чтобы
 * HUD показал выбор; этот метод ход не меняет.
 */
import { DEPTH } from '../../config.js';
import { WEAPONS, WEAPON_RARITY } from '../../weapons/index.js';
import { weaponIcon, fitScale } from '../../core/assets.js';
import { font, inkFont, ensureButton } from '../theme.js';
import { TOP_H } from './layout.js';

export const weapons = {
  /**
   * Плашка текущего оружия. Раньше тут лежал ряд из всех стволов, но с
   * дюжиной он перестал влезать и наезжал на кнопки. Теперь видно одно —
   * то, чем стреляешь, — а весь арсенал открывается тапом по нему.
   */
  _buildWeapons(W, H) {
    const s = this.scene;
    const bw = 278, bh = 75;
    // По центру, но не поверх служебных кнопок: на 16:9 им тесно
    const bx = Math.max(Math.round((W - bw) / 2), (this.serviceEnd ?? 0) + 16);
    const by = H - bh - 14;

    // Ключ без размера: плашка всегда 278×75
    ensureButton(s, 'ui-weapon-slot', bw, bh, 'active');
    const plate = this.fix(s.add.image(bx + bw / 2, by + bh / 2, 'ui-weapon-slot'));
    plate.setInteractive({ useHandCursor: true });
    // Как Tab в GameScene._hotkey: открыть — только в свой ход, закрыть — всегда.
    // Иначе в ход бота выбранный ствол уходил ему в руки
    this._register(plate, () => {
      if (this.inventory?.isOpen || s.canPlayerAct()) this.inventory?.toggle();
    }, null);

    this.slot = {
      plate,
      icon: this.fix(s.add.image(bx + 42, by + bh / 2, 'hand_bazooka')
        .setOrigin(0.5).setScale(1.3), DEPTH.HUD + 1),
      name: this.fix(s.add.text(bx + 78, by + 15, '', inkFont(20, 800, '#2a1c06')), DEPTH.HUD + 1),
      ammo: this.fix(s.add.text(bx + 78, by + 43, '', inkFont(16, 800, '#5a4413')), DEPTH.HUD + 1),
      hint: this.fix(s.add.text(bx + bw - 28, by + 18, 'арсенал',
        inkFont(13, 800, '#5a4413')).setOrigin(1, 0), DEPTH.HUD + 1),
      x: bx, y: by, w: bw, h: bh,
    };
    this.uiRects.push({ x: bx, y: by, w: bw, h: bh });
  },

  /**
   * Лента оружия под верхней панелью (макет A): шесть–восемь кружков — то,
   * что брал недавно, дополненное по порядку арсенала; тап — сразу в руках.
   * Порядок кружков — как в арсенале, чтобы оружие не прыгало с места на
   * место. Видна только в свой ход, пока ещё можно стрелять. Весь арсенал —
   * внизу, в карточке ствола (hand.js): туда палец достаёт, сюда — нет.
   * Строится после _buildCompactService: правый край — левее «☺» и «⋯».
   */
  _buildWeaponStrip(W) {
    const s = this.scene;
    // Кружок 76 и касание 84×92 — это 41 и 46 CSS-пикселей: прежние 64 (35)
    // мельче подушечки пальца, соседний ствол брался через раз
    const r = 38, step = 84;
    const y = TOP_H + 10 + r;
    const x0 = 12 + step / 2;
    const right = this.serviceLeft - 10;    // левее «☺» и «⋯»
    const n = Math.max(3, Math.min(8, Math.floor((right - 12) / step)));
    this.strip = { y, r, n, chips: [], recent: [], gfx: this.fix(s.add.graphics(), DEPTH.HUD) };
    // Низ ленты — под ним встают карточки Tips и панель Coach
    this.stripBottom = y + r;
    for (let i = 0; i < n; i++) {
      const cx = x0 + i * step;
      const icon = this.fix(s.add.image(cx, y, 'hand_bazooka'), DEPTH.HUD + 1).setVisible(false);
      const badge = this.fix(s.add.text(cx + r * 0.68, y + r * 0.66, '', font(21, 900, '#ffffff'))
        .setOrigin(0.5).setStroke('#10131a', 6), DEPTH.HUD + 2);
      const zone = this.fix(s.add.zone(cx - step / 2, y - r - 8, step, r * 2 + 16).setOrigin(0, 0).setInteractive(), DEPTH.HUD + 1);
      zone.on('pointerdown', () => {
        const c = this.strip.chips[i];
        if (c.index == null || !s.canPlayerAct() || !this.strip.shown) return;
        // «Окопаться»: первый тап — выбрать (подсказка снизу), второй — окопаться
        if (WEAPONS[c.index]?.id === 'guard' && s.turn.weaponIndex === c.index) { s.digIn?.(); return; }
        s.turn.setWeaponIndex(c.index);
      });
      this.uiRects.push({ x: cx - step / 2, y: y - r - 8, w: step, h: r * 2 + 16 });
      this.strip.chips.push({ cx, icon, badge, zone, index: null });
    }
    // Правый край ленты — от него встаёт панель обучения (Coach) в альбомной
    this.stripRight = x0 + (n - 0.5) * step;
  },

  /** Какие оружия на ленте: недавние и по порядку арсенала, только с патронами. */
  _stripWeapons(turn) {
    const st = this.strip;
    const team = turn.currentTeam;
    const has = (i) => turn.ammoOf(i) > 0;
    const out = [];
    // Арсенал боя — сразу на ленте: ради него он и выдан
    for (const i of [turn.weaponIndex, ...(st.recent[team] ?? []), ...(this.scene.loadoutIdx ?? [])]) {
      if (has(i) && !out.includes(i)) out.push(i);
    }
    for (let i = 0; i < WEAPONS.length && out.length < st.n; i++) if (has(i) && !out.includes(i)) out.push(i);
    // Тактика: «🛡 Окопаться» на ленте всегда — последним кружком
    const gi = WEAPONS.findIndex((w) => w.id === 'guard');
    if (this.scene.tactics && gi >= 0 && has(gi)) {
      const rest = out.filter((i) => i !== gi).slice(0, st.n - 1).sort((a, b) => a - b);
      return [...rest, gi];
    }
    return out.slice(0, st.n).sort((a, b) => a - b);
  },

  _drawStrip(scene) {
    const st = this.strip, g = st.gfx, turn = scene.turn;
    g.clear();
    // В отходе ствол уже не сменить — кружки только путали бы
    st.shown = scene.canPlayerAct() && !scene.isBotTurn?.() && !turn.retreating;
    const list = st.shown ? this._stripWeapons(turn) : [];
    // Сменили оружие — выбранный кружок подпрыгивает
    const bump = st.lastIdx !== undefined && st.lastIdx !== turn.weaponIndex;
    st.lastIdx = turn.weaponIndex;
    st.chips.forEach((c, i) => {
      const idx = list[i];
      c.index = idx ?? null;
      if (idx == null) { c.icon.setVisible(false); c.badge.setVisible(false); return; }
      const on = idx === turn.weaponIndex;
      g.fillStyle(on ? 0xffd166 : 0x10131a, on ? 1 : 0.78).fillCircle(c.cx, st.y, st.r);
      // Ободок — цвет редкости оружия
      const rc = WEAPON_RARITY[WEAPONS[idx].rarity]?.color ?? 0xffffff;
      const plain = WEAPONS[idx].rarity === 'common' || !WEAPONS[idx].rarity;
      g.lineStyle(on ? 4 : 3, on ? 0x1a1410 : plain ? 0xffffff : rc, on ? 1 : plain ? 0.3 : 0.95).strokeCircle(c.cx, st.y, st.r);
      const key = weaponIcon(scene, WEAPONS[idx]);
      if (key) {
        if (c.icon.texture.key !== key) c.icon.setTexture(key);
        const k = fitScale(scene, key, st.r * 1.5);
        if (on && bump) {
          c.popUntil = scene.time.now + 260;
          scene.haptic?.('select');
        }
        const pop = Math.max(0, (c.popUntil ?? 0) - scene.time.now) / 260;
        c.icon.setScale(k * (1 + Math.sin(pop * Math.PI) * 0.35)).setVisible(true);
      } else c.icon.setVisible(false);
      // Арсенал боя — золотая точка сверху слева
      if (scene.loadoutIdx?.includes(idx)) {
        g.fillStyle(0xffd23f, 1).fillCircle(c.cx - st.r * 0.7, st.y - st.r * 0.7, 7);
        g.lineStyle(2, 0x10131a, 1).strokeCircle(c.cx - st.r * 0.7, st.y - st.r * 0.7, 7);
      }
      const n = turn.ammoOf(idx);
      // Без счёта — без числа: «∞» у каждого второго кружка только шумел
      c.badge.setText(Number.isFinite(n) ? String(n) : '').setVisible(true);
    });
  },

  /**
   * Показать выбранное оружие (зовёт TurnManager.setWeaponIndex, сеть и
   * пересборка HUD). Ход не меняет; на ленте запоминает «недавние» команды.
   */
  setWeaponIndex(i) {
    const w = WEAPONS[i];
    if (this.strip && w) {
      const team = this.scene.turn?.currentTeam ?? 0;
      const rec = (this.strip.recent[team] ?? []).filter((x) => x !== i);
      this.strip.recent[team] = [i, ...rec].slice(0, 8);
    }
    if (!w || !this.slot) return;
    this.slot.name.setText(w.name);
    // Длинное имя занимает всю строку — слово «арсенал» ему уступает
    this.slot.hint.setVisible(this.slot.name.x + this.slot.name.width + 8 < this.slot.hint.x - this.slot.hint.width);
    const key = weaponIcon(this.scene, w);
    if (key) {
      this.slot.icon.setTexture(key).setVisible(true)
        .setScale(fitScale(this.scene, key, 46));
    } else {
      this.slot.icon.setVisible(false);
    }
  },

  /**
   * Шкала силы над плашкой оружия (ПК: кнопки «Огонь» с дугой там нет) и
   * графика заряда. На арене с крюком плашки нет — powerBar не будет.
   */
  _buildPowerBar() {
    const sl = this.slot;
    if (sl) this.powerBar = { x: sl.x, y: sl.y - 16, w: sl.w, h: 10 };
    this.chargeGfx ??= this.fix(this.scene.add.graphics(), DEPTH.HUD + 2);
  },

  /** Заряд: полоса над плашкой (powerBar) или дуга вокруг «Огня» (_fireButton). */
  _updateCharge(scene) {
    const g = this.chargeGfx;
    g.clear();
    // Свой заряд или заряд соперника в его ход — дуга одна и та же
    const c = Phaser.Math.Clamp(Math.max(scene.charge, scene.remoteCharge ?? 0), 0, 1);
    if (c <= 0) return;
    const color = c > 0.85 ? 0xff6b6b : c > 0.55 ? 0xffa34d : 0xffd166;
    if (this.powerBar) {
      const b = this.powerBar;
      g.fillStyle(0x11151d, 0.92).fillRoundedRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4, 5);
      g.fillStyle(color, 1).fillRoundedRect(b.x, b.y, Math.max(4, b.w * c), b.h, 4);
      return;
    }
    // Рогатка на арене с крюком: ни плашки, ни «Огня» — сила видна только
    // в мире, шариками у бойца (AimController)
    if (this.chargeR === undefined) return;
    g.lineStyle(7, color, 1);
    g.beginPath();
    g.arc(this.chargeCx, this.chargeCy, this.chargeR,
      -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * c);
    g.strokePath();
  },

  _updateAmmo(turn) {
    if (!this.slot) return;
    const n = turn.ammoOf(turn.weaponIndex);
    const shots = turn.shotsLeft > 1 ? ` · выстрелов ${turn.shotsLeft}` : '';
    this.slot.ammo.setText(
      (Number.isFinite(n) ? `патронов ${n}` : 'патронов ∞') + shots,
    );
  },

  /** Кружки тросов: полные — остались, пустые — истрачены в этот ход. */
  _updateHooks(scene) {
    const g = this.hookGfx;
    g.clear();
    const n = scene.hookPerTurn;
    for (let i = 0; i < n; i++) {
      const x = this.hookX - 11 - (n - 1 - i) * 30;
      if (i < scene.hooksLeft) g.fillStyle(0xffe27a, 1).fillCircle(x, this.hookY, 10);
      else g.lineStyle(2.5, 0xffe27a, 0.35).strokeCircle(x, this.hookY, 9);
    }
    // Потратил трос — плашка вздрагивает: глаз ловит, что счёт изменился
    if (this._hooksShown != null && scene.hooksLeft < this._hooksShown) {
      scene.tweens.add({ targets: this.hookPlate, scaleX: 1.08, scaleY: 1.18, duration: 110, yoyo: true });
    }
    this._hooksShown = scene.hooksLeft;
    this.hookPlate.setAlpha(scene.hooksLeft > 0 ? 1 : 0.55);
  },
};
