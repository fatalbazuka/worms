/**
 * Карточка «что сейчас» (миксин Hud.prototype) — только арена с крюком на
 * телефоне: внизу, между стиком и рычагом, под большими пальцами.
 *
 * Раньше имя ствола в руках не было написано нигде, а арсенал открывался
 * кнопкой в самом верху — туда большой палец в портрете не достаёт. Одна
 * карточка отвечает на «что у меня в руках», «чей ход» и «что делать»:
 *   weapon  — свой ход: значок, название, патроны; тап — арсенал;
 *   guard   — в руках «Окопаться»: тап — окопаться (арсенал — кнопкой сбоку);
 *   tap     — свой снаряд ждёт тапа: тап по карточке работает как по полю;
 *   retreat — отход после выстрела: сколько секунд осталось;
 *   foe     — ход соперника: чей и что он делает;
 *   idle    — всё остальное (полёт, разбор хода): прежний ствол, бледно.
 *
 * Игру не решает: только читает ход и зовёт то же, что лента и поле
 * (inventory.toggle, digIn, trySplit). Перерисовка — когда сменилось
 * состояние (_handKey), а не каждый кадр.
 *
 * Наружу: this.hand {x, y, w, h, mode} — читают Coach (hidden — спрятать на
 * уроках без оружия) и game/duelUi.js (кнопки повтора встают над ней);
 * buttons.arsenal — куда тапнуть, чтобы открыть арсенал.
 */
import { DEPTH } from '../../config.js';
import { STATE } from '../../core/TurnManager.js';
import { weaponIcon, fitScale } from '../../core/assets.js';
import { WEAPON_RARITY } from '../../weapons/index.js';
import { UI, font, ensureButton, ensureIcon } from '../theme.js';

const HAND_H = 92;
/** Цвета состояний: заливка, её прозрачность, кайма. */
const LOOK = {
  weapon: [0x10131a, 0.86, 0xffd166],
  guard: [0x1f5a33, 0.96, 0x8ef0a0],
  tap: [0xffd166, 0.98, 0x1a1408],
  retreat: [0x17406b, 0.94, 0x9fd2ff],
  foe: [0x10131a, 0.74, 0x5a6478],
  idle: [0x10131a, 0.5, 0x5a6478],
};

export const hand = {
  /**
   * Место: в портрете — между стиком и прыжком, в альбомной — слева от
   * прыжка, под рычагом. С кнопками «Огонь» и ▲▼ низ портрета занят —
   * карточка встаёт над плашкой тросов.
   */
  _buildHand(W, H) {
    const s = this.scene;
    const portrait = H > W;
    const crowded = portrait && !this.slingPad;
    const right = Math.min(...[this.buttons.jump && this.jumpPad ? this.jumpPad.x - this.jumpPad.r : W - 20,
      this.buttons.fire ? this.buttons.fire.x - 76 : W - 20]) - 12;
    const w = crowded ? 316 : portrait ? Math.min(330, right - (this.stick ? 246 : 20)) : 340;
    const x = crowded ? 20 : right - w;
    const y = crowded ? (this.hookPlate ? this.hookPlate.y - 26 : H - 250) - 12 - HAND_H : H - 22 - HAND_H;
    const g = this.fix(s.add.graphics());
    const icon = this.fix(s.add.image(x + 48, y + HAND_H / 2, 'icon_bazooka'), DEPTH.HUD + 1);
    const title = this.fix(s.add.text(x, y + 30, '', font(25, 800)).setOrigin(0, 0.5), DEPTH.HUD + 1);
    const sub = this.fix(s.add.text(x, y + 64, '', font(20, 700, UI.textDim)).setOrigin(0, 0.5), DEPTH.HUD + 1);
    // Кнопка арсенала сбоку — когда тап по самой карточке занят другим. Слоем
    // выше zone: Phaser отдаёт касание верхнему, и тап по ней тратил бы ход
    ensureButton(s, 'ui-hand-bag', 76, 76, 'normal');
    const bag = this.fix(s.add.image(x + w - 46, y + HAND_H / 2, 'ui-hand-bag'), DEPTH.HUD + 2).setVisible(false);
    const bagIcon = this.fix(s.add.image(bag.x, bag.y, ensureIcon(s, 'arsenal', 44)), DEPTH.HUD + 3).setVisible(false);
    const zone = this.fix(s.add.zone(x, y, w, HAND_H).setOrigin(0, 0).setInteractive(), DEPTH.HUD + 1);
    bag.setInteractive();
    this.hand = { x, y, w, h: HAND_H, g, icon, title, sub, bag, bagIcon, zone, mode: '', hidden: false };
    this.uiRects.push(this.hand.rect = { x, y, w, h: HAND_H });
    zone.on('pointerdown', () => this._tapHand());
    bag.on('pointerdown', () => { s.haptic?.('tap'); this.inventory?.toggle(); });
    this.buttons.arsenal = { x: x + w / 2, y: y + HAND_H / 2 };
  },

  /** Тап по карточке: что она показывает, то и делает. */
  _tapHand() {
    const s = this.scene, h = this.hand;
    if (h.hidden) return;
    if (h.mode === 'tap') { s.trySplit?.(); return; }
    if (!s.canPlayerAct() || s.turn.retreating) return;
    s.haptic?.('tap');
    if (h.mode === 'guard') { s.digIn?.(); return; }
    this.inventory?.toggle();
  },

  /** Что показывать сейчас. @returns {[string, string, string]} состояние, заголовок, строка под ним */
  _handState(scene) {
    const turn = scene.turn, wpn = turn.weapon;
    const mine = scene.isLocalTeam(turn.currentTeam) && !scene.isBotTurn() && !scene.replaying;
    if (!mine && !this._handReplay(scene)) {
      const party = scene.net?.isParty ? scene.net : null;
      const who = party ? party.nameOf(turn.currentTeam) : scene.net?.opponent?.name;
      return ['foe', who ? `Ходит ${who}` : scene.raid ? 'Ход друга' : 'Ход соперника',
        turn.state === STATE.AIM ? (turn.retreating ? 'отходит в укрытие' : 'целится…') : 'смотри, куда летит'];
    }
    if (mine && turn.retreating && scene.canPlayerAct()) {
      return ['retreat', `Отход · ${Math.max(0, Math.ceil(turn.timeLeft))}`, 'успей в укрытие'];
    }
    const fly = mine && scene.canSplit?.() ? scene.projectiles.find((p) => p.alive && p.weapon.tapHint) : null;
    if (fly) return ['tap', 'Тапни по экрану', fly.weapon.name];
    const n = turn.ammoOf(turn.weaponIndex);
    const ammo = Number.isFinite(n) ? `патронов ${n}` : 'патронов ∞';
    if (!mine || !scene.canPlayerAct()) return ['idle', wpn.name, ammo];
    if (wpn.id === 'guard') return ['guard', 'Окопаться', 'урон ×½ · нажми'];
    return ['weapon', wpn.name, turn.shotsLeft > 1 ? `выстрелов ${turn.shotsLeft}` : ammo];
  },

  /** Показ чужого хода по записи: внизу своя кнопка «Пропустить повтор». */
  _handReplay(scene) { return Boolean(scene.net?.isDuel && scene.net.showing); },

  _updateHand(scene) {
    const h = this.hand;
    const on = !h.hidden && !scene.gameOverUi && !this._handReplay(scene) && Boolean(scene.turn.activeWorm);
    if (on !== h.on) {
      h.on = on;
      for (const o of [h.g, h.icon, h.title, h.sub]) o.setVisible(on);
      h.rect.h = on ? h.h : 0;
      h.key = '';
      if (!on) { h.bag.setVisible(false); h.bagIcon.setVisible(false); }
    }
    if (!on) return;
    // Тянут рычаг — карточка бледнеет: палец едет прямо над ней
    const fade = this.padPull ? 0.3 : 1;
    if (h.fade !== fade) {
      h.fade = fade;
      for (const o of [h.g, h.icon, h.title, h.sub, h.bag, h.bagIcon]) o.setAlpha(fade);
    }
    const [mode, title, sub] = this._handState(scene);
    const key = `${mode}|${title}|${sub}|${scene.turn.weaponIndex}`;
    if (key === h.key) return;
    const first = h.mode !== mode;
    h.key = key;
    h.mode = mode;
    this._drawHand(mode, title, sub, scene.turn.weapon);
    // Сменилось состояние — карточка подпрыгивает: глаз ловит, что пора
    if (first && (mode === 'tap' || mode === 'retreat')) {
      scene.tweens.add({ targets: [h.title], scale: { from: h.title.scale * 1.25, to: h.title.scale }, duration: 220, ease: 'Back.easeOut' });
    }
  },

  _drawHand(mode, title, sub, wpn) {
    const s = this.scene, h = this.hand;
    const [fill, alpha, line] = LOOK[mode];
    const rar = WEAPON_RARITY[wpn.rarity];
    const edge = mode === 'weapon' && rar && wpn.rarity !== 'common' ? rar.color : line;
    h.g.clear();
    h.g.fillStyle(fill, alpha).fillRoundedRect(h.x, h.y, h.w, h.h, 20);
    h.g.lineStyle(3, edge, mode === 'foe' || mode === 'idle' ? 0.45 : 0.95).strokeRoundedRect(h.x, h.y, h.w, h.h, 20);
    const iconKey = ['weapon', 'guard', 'idle', 'tap'].includes(mode) ? weaponIcon(s, wpn) : null;
    h.icon.setVisible(Boolean(iconKey));
    if (iconKey) h.icon.setTexture(iconKey).setScale(fitScale(s, iconKey, 62));
    const bag = mode === 'guard';
    h.bag.setVisible(bag);
    h.bagIcon.setVisible(bag);
    // «▲» справа: карточка раскрывается вверх, в арсенал
    if (mode === 'weapon') {
      const ax = h.x + h.w - 30, ay = h.y + h.h / 2;
      h.g.fillStyle(0xffd166, 1).fillTriangle(ax - 13, ay + 8, ax + 13, ay + 8, ax, ay - 10);
    }
    const dark = mode === 'tap';
    const left = h.x + (iconKey ? 88 : 24);
    const room = h.x + h.w - (bag ? 92 : mode === 'weapon' ? 54 : 16) - left;
    for (const [t, text] of [[h.title, title], [h.sub, sub]]) {
      s.tweens.killTweensOf(t);
      t.setText(text).setScale(1).setX(left);
      if (t.width > room) t.setScale(room / t.width);
    }
    h.title.setColor(dark ? UI.ink : mode === 'idle' || mode === 'foe' ? '#c9d3e6' : '#ffffff').setStroke('#141821', dark ? 0 : 4);
    h.sub.setColor(dark ? '#5a4413' : mode === 'weapon' || mode === 'idle' || mode === 'foe' ? UI.textDim : '#e8f0ff').setStroke('#141821', dark ? 0 : 3);
  },
};
