/**
 * Подсказки «один раз»: жёлтая карточка под верхней панелью боя.
 *
 * Экспорт: Tips (класс, один на бой: GameScene.tips), markTipsSeen(ids),
 * tipSeen(id). Зовут: GameScene (первая дуэль: повтор, свой ход, ход
 * отправлен, итог; новые правила боя: трос и шаги, взвод ракеты, «Окопаться»)
 * и Coach (отмечает правила, которые тренировка уже показала).
 *
 * Каждая подсказка показывается игроку один раз на устройстве (id в
 * localStorage). Несколько сразу — по очереди. Карточка уходит по тапу
 * («Понятно») или сама через 7 с + 25 мс на букву. Показанной считается
 * при показе, а не при закрытии.
 *
 * Подводные камни:
 * - Ключ 'worms.tips.v1' — техническое имя (как все worms.*): не менять,
 *   иначе всем покажутся заново все подсказки.
 * - Прямоугольник карточки кладётся в hud.uiRects (касание мимо поля), но
 *   GameScene.relayout() собирает новый HUD — там его уже нет, а карточка
 *   остаётся на прежнем месте. Касание самой карточки всё равно не уходит
 *   в поле: её зона удаляет себя в своём pointerdown, и Phaser после этого
 *   общий pointerdown сцены не шлёт.
 */
import { CFG, DEPTH } from '../config.js';
import { inkFont, font, drawHintCard, ensureButton } from './theme.js';
import { haptic } from '../platform/telegram.js';

const KEY = 'worms.tips.v1';
const SHOW_MS = 7000;

function seenSet() {
  try { return new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]')); } catch { return new Set(); }
}

function markSeen(id) {
  const s = seenSet();
  s.add(id);
  try { localStorage.setItem(KEY, JSON.stringify([...s])); } catch { /* инкогнито */ }
}

/** Отметить подсказки показанными (тренировка уже научила). */
export function markTipsSeen(ids) {
  for (const id of ids) markSeen(id);
}

/** Видел ли игрок подсказку (для проверок снаружи). */
export function tipSeen(id) { return seenSet().has(id); }

export class Tips {
  constructor(scene) {
    this.scene = scene;
    this.queue = [];
    this.cur = null;
    this.asked = new Set();
  }

  /** Показать один раз: уже видел или уже в очереди — ничего. text — русский (ключ en.js). */
  show(id, text) {
    if (this.asked.has(id) || tipSeen(id)) return;
    this.asked.add(id);
    this.queue.push({ id, text });
    if (!this.cur) this._next();
  }

  get busy() { return Boolean(this.cur) || this.queue.length > 0; }

  /**
   * Снять подсказки ids, которые ещё ждут очереди (и закрыть показанную,
   * если она из них): ход отправлен — «Твой ход!» после «Ход отправлен»
   * только путает. Снятые не считаются показанными — придут в другой раз;
   * в этом бою их больше не спрашивают (asked).
   */
  cancel(ids) {
    const drop = new Set(ids);
    if (this.queue.length) this.queue = this.queue.filter((t) => !drop.has(t.id));
    if (this.cur && drop.has(this.cur.id)) this._next();
  }

  _next() {
    this._clear();
    const t = this.queue.shift();
    if (!t) return;
    const s = this.scene;
    markSeen(t.id);
    const W = CFG.VIEW_W;
    const hud = s.hud;
    let top = (hud?.strip ? hud.stripBottom + 14 : 120);
    // Строка «что делает ствол» стоит на том же месте — уступает
    if (hud?.compact) hud.tipText?.setVisible(false);
    const w = Math.min(W - 40, 640), x = (W - w) / 2;
    const fix = (o, d) => s.rig.ui(o.setScrollFactor(0).setDepth(d));
    const body = fix(s.add.text(x + 20, top + 16, t.text, inkFont(23))
      .setWordWrapWidth(w - 186), DEPTH.HUD + 13);
    const h = Math.max(70, body.height + 32);
    // Свой боец на верхнем этаже — под карточкой его не видно: встаём ниже него
    const me = s.turn?.activeWorm;
    const my = me ? s.rig.uiY(me.centerY) : -1, mx = me ? s.rig.uiX(me.x) : -1;
    if (mx > x - 20 && mx < x + w + 20 && my > top - 50 && my < top + h + 60) {
      top = Math.round(Math.min(my + 60, CFG.VIEW_H * 0.6));
      body.setY(top + 16);
    }
    const g = fix(s.add.graphics(), DEPTH.HUD + 12);
    drawHintCard(g, x, top, w, h, 16);
    // «Понятно» — кнопкой: зелёным словом на жёлтом его не принимали за неё
    const plate = fix(s.add.image(x + w - 82, top + h / 2, ensureButton(s, 'ui-tip-ok', 140, 56, 'green')), DEPTH.HUD + 12);
    const ok = fix(s.add.text(x + w - 82, top + h / 2, 'Понятно', font(22, 900, '#ffffff')).setOrigin(0.5), DEPTH.HUD + 13);
    const zone = fix(s.add.zone(x, top, w, h).setOrigin(0, 0).setInteractive({ useHandCursor: true }), DEPTH.HUD + 14);
    zone.on('pointerdown', () => { haptic('tap'); this._next(); });
    const rect = { x, y: top, w, h };
    hud?.uiRects?.push(rect);
    const parts = [g, plate, body, ok, zone];
    for (const o of parts) o.setAlpha(0);
    s.tweens.add({ targets: parts, alpha: 1, duration: 180 });
    s.fx?.sound?.('select');
    const timer = s.time.delayedCall(SHOW_MS + t.text.length * 25, () => { if (this.cur?.timer === timer) this._next(); });
    this.cur = { id: t.id, parts, rect, timer };
  }

  _clear() {
    if (!this.cur) return;
    const { parts, rect, timer } = this.cur;
    timer?.remove?.();
    for (const o of parts) o.destroy();
    const r = this.scene.hud?.uiRects;
    if (r) { const i = r.indexOf(rect); if (i >= 0) r.splice(i, 1); }
    this.cur = null;
  }

  destroy() {
    this.queue = [];
    this._clear();
  }
}
