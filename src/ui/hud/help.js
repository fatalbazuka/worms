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
import { UI, font, ensureButton } from '../theme.js';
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
    const lh = this.compact ? 34 : 27;
    const w = Math.min(W - 24, this.desktop ? 620 : this.compact ? 680 : 560), h = lines.length * lh + 96;
    const x = Math.round((W - w) / 2), y = Math.round((H - h) / 2);

    // Размер — в ключе: текстуры общие на всю игру, а высота памятки зависит
    // от раскладки и режима (башня на ПК — 5 строк, обычная карта — 8)
    const key = `ui-help-${w}x${h}`;
    ensureButton(s, key, w, h, 'normal');
    this.helpPanel = [
      this.fix(s.add.image(x + w / 2, y + h / 2, key), DEPTH.HUD + 20),
      this.fix(s.add.text(x + w / 2, y + 18, 'УПРАВЛЕНИЕ', font(19, 800, UI.accent))
        .setOrigin(0.5, 0), DEPTH.HUD + 21),
      this.fix(s.add.text(x + w / 2, y + h - 24, this.desktop
        ? 'клик или любая клавиша — закрыть'
        : 'коснись экрана, чтобы закрыть',
      font(12, 700, UI.textDim)).setOrigin(0.5, 0.5), DEPTH.HUD + 21),
    ];
    lines.forEach((line, i) => {
      this.helpPanel.push(this.fix(
        s.add.text(x + 26, y + 56 + i * lh, `·  ${line}`, font(this.compact ? 17 : 14, 700)), DEPTH.HUD + 21,
      ));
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
      if (!this.helpVisible) return;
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

  toggleHelp() { this.setHelp(!this.helpVisible); },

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
    const guard = !scene.coach && scene.turn.weapon?.id === 'guard' && scene.canPlayerAct() && !scene.isBotTurn?.()
      && scene.isLocalTeam?.(scene.turn.currentTeam);
    // На тренировке своя панель с шагами — строка подсказки не нужна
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
    if (this.netCompact && this.netText) this.netText.setY(TOP_H + (text ? 150 : 92));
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
      const y = this.slot ? this.slot.y - 30 : TOP_H + (this.hintText ? 150 : 96);
      this.tipText = this.fix(s.add.text(Math.round(W / 2), y, '', font(this.compact ? 20 : 16, 800, UI.ink))
        .setOrigin(0.5, this.slot ? 1 : 0).setPadding(10, 5, 10, 5).setBackgroundColor(UI.hint)
        .setWordWrapWidth(Math.max(240, W - 40)), DEPTH.HUD + 3);
    }
    s.tweens.killTweensOf(this.tipText);
    this.tipText.setText(text).setAlpha(1).setVisible(true);
    s.tweens.add({ targets: this.tipText, alpha: 0, delay: ms, duration: 400, onComplete: () => this.tipText?.setVisible(false) });
  },
};
