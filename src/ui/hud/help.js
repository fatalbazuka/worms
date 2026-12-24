/**
 * Памятка управления и строка подсказки (миксин Hud.prototype).
 *
 * Памятка (_buildHelp) — плашка по центру со списком жестов или клавиш под
 * текущую раскладку (_helpLines). На ПК и обычном телефоне она открыта при
 * входе в бой, на арене с крюком — только по кнопке «?». Пока открыта,
 * isOverUI перекрывает всё поле; закрывается любым касанием или клавишей,
 * и это касание дальше не идёт (_swallowDown).
 *
 * Строка подсказки (_updateHint) — жёлтая плашка под верхней панелью на
 * арене с крюком: «окопаться», что сделает тап (weapon.tapHint), батут,
 * рогатка, трос.
 *
 * Подсказка ствола (weaponTip) — на всех раскладках: взял оружие в руки —
 * на пару секунд его строка weapon.hint («что делает»). Зовёт
 * TurnManager.setWeaponIndex, когда ствол сменил сам игрок в свой ход.
 *
 * Русские строки — ключи словаря src/i18n/en.js: менять только вместе с ним.
 */
import { CFG, DEPTH } from '../../config.js';
import { UI, font, inkFont, ensureButton } from '../theme.js';
import { TOP_H } from './layout.js';

export const help = {
  /** Строки памятки для раскладки и режима боя. */
  _helpLines() {
    const s = this.scene;
    if (this.compact && !s.slingAim) {
      return [
        'ОГОНЬ — держи, набирается сила; отпустил — выстрел',
        '▲▼ — угол прицела, правится прямо на заряде',
        'свайп от бойца к цели — быстрый выстрел',
        'коснись стены или потолка — крюк подтянет бойца туда',
        'стрелки — шаг, круглая кнопка — прыжок или отцепиться',
        'тяни фон — камера · рогатка — в меню, «Прицел»',
      ];
    }
    if (this.compact) {
      return [
        'жёлтый рычаг справа: тяни ОТ цели и отпусти — выстрел',
        'чем дальше тянешь, тем сильнее; вернул в центр — отмена',
        s.aimAnywhere ? 'тянуть можно с любого места поля — рычаг вырастет под пальцем' : 'можно тянуть и прямо с бойца',
        'коснись стены или потолка — крюк подтянет бойца туда',
        'стрелки — шаг, круглая кнопка — прыжок или отцепиться',
        s.aimAnywhere ? 'камера: два пальца — двигать и масштаб; в чужой ход — один палец' : 'тяни фон — камера, два пальца — масштаб',
      ];
    }
    if (this.desktop && s.sling) {
      return [
        'мышь — прицел · ЛКМ держать — сила, отпустить — выстрел',
        'ПКМ по стене или потолку — крюк подтянет бойца туда',
        'A/D — шаг · Enter — прыжок или отцепиться',
        'ПКМ тянуть — карта · колесо — зум',
        '1–9 или Q/E — оружие · Tab — арсенал · F1 — подсказка',
      ];
    }
    if (this.desktop) {
      return [
        'мышь — прицел: боец смотрит туда, где курсор',
        'ЛКМ или Пробел — держать: копится сила; отпустил — выстрел',
        'W/S или ↑/↓ — точная подстройка угла, прямо на заряде',
        'A/D или ←/→ — ходьба · Enter — прыжок',
        'ПКМ или средняя кнопка — тянуть карту · колесо — зум',
        '1–9 или Q/E — оружие · Tab — арсенал',
        'F — камера к бойцу · V — обзор карты · M — звук',
        'F1 или H — эта подсказка · Esc — закрыть',
      ];
    }
    return [
      'ОГОНЬ — держи, набирается сила; отпустил — выстрел',
      'вверх/вниз слева — угол прицела, правится прямо на заряде',
      'влево/вправо слева — ходьба, прыжок — круг у «ОГНЯ»',
      'тянуть фон — камера, два пальца — приблизить',
      'кнопки слева сверху — обзор карты и возврат к бойцу',
      'свайп прямо по бойцу — быстрый выстрел',
      'маленькие кнопки внизу — подсказка, звук, меню, полный экран',
      ...(s.match?.mode === 'online' ? ['звенья цепи — позвать второго по ссылке'] : []),
    ];
  },

  /** Плашка памятки и закрытие её любым касанием. */
  _buildHelp(W, H) {
    const s = this.scene;
    const lines = this._helpLines();
    // Под палец — крупно и с переносом: 17 точек одной строкой на телефоне
    // выходили девятью CSS-пикселями
    const big = this.compact;
    const w = Math.min(W - 24, this.desktop ? 620 : big ? (H > W ? 680 : 1000) : 560);
    const rows = lines.map((line) => {
      const t = this.fix(s.add.text(0, 0, `·  ${line}`, font(big ? 24 : 14, 700)), DEPTH.HUD + 21);
      return big ? t.setWordWrapWidth(w - 60) : t;
    });
    const heights = rows.map((t) => (big ? t.height + 12 : 27));
    const headH = big ? 74 : 56, footH = big ? 56 : 40;
    const h = Math.round(heights.reduce((a, b) => a + b, 0) + headH + footH);
    const x = Math.round((W - w) / 2), y = Math.round((H - h) / 2);

    // Размер — в ключе: текстуры общие на всю игру, а высота памятки зависит
    // от раскладки и режима (башня на ПК — 5 строк, обычная карта — 8)
    const key = `ui-help-${w}x${h}`;
    ensureButton(s, key, w, h, 'normal');
    this.helpPanel = [
      this.fix(s.add.image(x + w / 2, y + h / 2, key), DEPTH.HUD + 20),
      this.fix(s.add.text(x + w / 2, y + 18, 'УПРАВЛЕНИЕ', font(big ? 28 : 19, 800, UI.accent))
        .setOrigin(0.5, 0), DEPTH.HUD + 21),
      this.fix(s.add.text(x + w / 2, y + h - 24, this.desktop
        ? 'клик или любая клавиша — закрыть'
        : 'коснись экрана, чтобы закрыть',
      font(big ? 20 : 12, 700, UI.textDim)).setOrigin(0.5, 0.5), DEPTH.HUD + 21),
    ];
    let ly = y + headH;
    rows.forEach((t, i) => {
      t.setPosition(x + (big ? 30 : 26), ly);
      ly += heights[i];
      this.helpPanel.push(t);
    });
    // Там, где жесты показывает сама игра (рогатка, трос), памятка с текстом
    // при входе не нужна — она остаётся под кнопкой «?»
    this.setHelp(!this.compact);

    // Подсказка закрывается любым касанием — искать кнопку не нужно.
    // Обработчик именованный: при пересборке HUD его надо снять, иначе
    // старый останется висеть и будет закрывать уже новую подсказку.
    // Нажатие, которым закрыли подсказку, дальше не идёт: иначе на ПК тот
    // же клик начинал бы набор силы, а на телефоне — протяжку камеры.
    this._closeHelp = (pointer) => {
      if (!this.helpVisible || (this._helpDown != null && pointer?.downTime === this._helpDown)) return;
      this.setHelp(false);
      this._swallowDown = pointer?.downTime ?? null;
    };
    this.scene.input.on('pointerdown', this._closeHelp);
  },

  /** Показать/спрятать памятку (GameScene: F1/H/Esc, пересборка HUD). */
  setHelp(on) {
    this.helpVisible = on;
    for (const o of this.helpPanel) o.setVisible(on);
  },

  toggleHelp() {
    this.setHelp(!this.helpVisible);
    // Касание, которым открыли, памятку не закрывает: общий pointerdown идёт следом
    const p = this.scene.input.activePointer;
    this._helpDown = this.helpVisible && p?.isDown ? p.downTime : null;
  },

  // --------------------------------------------------- строка подсказки

  /** Текст строки подсказки или null — сейчас подсказывать нечего. */
  _hintLine(scene) {
    const sling = !!scene.slingHint;
    // Батут ведёт себя не как снаряд — подсказка, пока он в руках
    const spring = scene.slingAim && scene.turn.weapon?.id === 'spring';
    // Своя сплит-ракета, граната, магнит или овца в полёте: тап по экрану
    const splitting = !scene.replaying && !scene.isBotTurn?.() && scene.isLocalTeam?.(scene.turn.currentTeam)
      && scene.projectiles?.find((p) => p.alive && (p.weapon.projectile.split || p.weapon.projectile.tapBoom));
    // Пока висит баннер Fx, строка прячется: они на одной высоте
    const bannerUp = (scene.fx?.bannerUntil ?? 0) > scene.time.now;
    // С карточкой ствола (hand.js) про «Окопаться» говорит она сама
    const guard = !this.hand && !scene.coach && scene.turn.weapon?.id === 'guard' && scene.canPlayerAct() && !scene.isBotTurn?.()
      && scene.isLocalTeam?.(scene.turn.currentTeam);
    // На тренировке своя панель с шагами — строка подсказки не нужна
    // Под раскрытым списком «⋯» и поверх строки ствола — тоже не нужна
    // И не из-под карточки совета (Tips) или экрана итога
    if (this.moreOpen || this.emotesOpen || scene.gameOverUi || scene.tips?.cur || (this.compact && this.tipText?.visible)) return null;
    const show = splitting || guard || (!this.helpVisible && !bannerUp && scene.canPlayerAct() && !scene.coach
      && (spring || sling || (scene.hookHint && scene.hooksLeft > 0)));
    if (!show) return null;
    if (guard) return 'ещё тап по 🛡 — окопаться: урон ×½ до твоего хода';
    // Что сделает тап — у каждого ствола своя строка (weapon.tapHint)
    if (splitting) return splitting.weapon.tapHint || 'тапни по экрану — ракета разделится на три';
    if (spring) return 'батут: тяни рычаг — полетишь сам по дуге, пружина останется';
    if (sling) return scene.aimAnywhere ? 'тяни пальцем где угодно ОТ цели и отпусти' : 'тяни жёлтый рычаг от цели и отпусти';
    return 'коснись светящейся точки — трос подтянет туда';
  },

  /** Строка подсказки: сначала про рогатку, потом про трос. */
  _updateHint(scene) {
    const text = this._hintLine(scene);
    if (text) this.hintText.setText(text);
    this.hintText.setVisible(Boolean(text));
    // Подсказка новичку стоит там же — строка партии уходит под неё
    if (this.netCompact && this.netText) this.netText.setY(TOP_H + (text ? 152 : 98));
  },

  // --------------------------------------------------- подсказка ствола

  /**
   * Взял оружие в руки — его строка weapon.hint на пару секунд: что оно
   * делает, одной фразой. Зовёт TurnManager.setWeaponIndex — только когда
   * ствол сменился в ход игрока (арсенал, лента, клавиши), не боту. Плашка
   * над плашкой оружия (ПК, обычный телефон) или под верхней панелью
   * (арена с крюком).
   */
  weaponTip(w) {
    if (!w?.hint) return;
    // Через « · »: перевод (i18n) найдёт название и строку по отдельности
    this._showTip(`${w.name} · ${w.hint}`, 2600);
  },

  /** Плашка подсказки ствола: одна на HUD, новая строка заменяет старую. */
  _showTip(text, ms) {
    const s = this.scene;
    if (!this.tipText) {
      const W = CFG.VIEW_W;
      this.tipText = this.fix(s.add.text(Math.round(W / 2), 0, '', inkFont(this.compact ? 23 : 16))
        .setOrigin(0.5, this.slot ? 1 : 0).setPadding(10, 5, 10, 5).setBackgroundColor(UI.hint)
        .setWordWrapWidth(Math.max(240, W - 40)), DEPTH.HUD + 3);
    }
    s.tweens.killTweensOf(this.tipText);
    // На арене с крюком — на место строки подсказки (она уступает), но под
    // строкой сети
    const card = s.tips?.cur?.rect;   // карточка совета висит там же — встаём под неё
    this.tipText.setY(this.slot ? this.slot.y - 30 : card ? card.y + card.h + 10 : TOP_H + (this.netText?.text ? 154 : 98));
    this.tipText.setText(text).setAlpha(1).setVisible(true);
    s.tweens.add({ targets: this.tipText, alpha: 0, delay: ms, duration: 400, onComplete: () => this.tipText?.setVisible(false) });
  },
};
