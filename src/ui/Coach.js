/**
 * Обучение новичка по шагам: «нажми сюда — пойдёшь, сюда — выстрелишь».
 * Одно действие — одна строка, и к нужному месту экрана прыгает стрелка.
 * Создаёт GameScene (setup.js), два режима:
 *
 * УРОКИ (match.tutorial, номер — match.lesson, core/match.js tutorialMatch):
 * четыре коротких боя с мишенью, по одной теме:
 *   1 «Ходьба»   — hello: где ты и кто мишень; walk: до флажка; jump: прыжок;
 *   2 «Выстрел»  — shoot: «палец» показывает точный жест, строка ведёт руку
 *                  («тяни дальше», «отпускай!»); boom: посмотреть взрыв;
 *   3 «Ход и время» — clock: что ходят по очереди и где часы; timed: часы
 *                  идут по-настоящему, надо успеть выстрелить; hide: отход
 *                  после выстрела;
 *   4 «Оружие»   — pick: сменить ствол; finish: добить мишень.
 * Между уроками — карточка «Урок пройден» с «Дальше» (номер запоминает
 * platform/onboard.js markLesson). Последний кончается победой — обычный итог.
 * Лишнее закрыто плотной тенью. «Пропустить ›» — обучение больше не зовёт.
 *
 * ПЕРВЫЙ БОЙ (live): человек пришёл сразу по вызову и ни разу не играл
 * (onboard.js needsLiveGuide). Те же подсказки идут поверх настоящего боя в
 * его первый ход, один раз за всё время. Бой они НЕ меняют: часы идут
 * (не ждут; только против бота, без сети, ход до выстрела не сгорает),
 * рычаг не заперт, мишень не двигается, точный жест не показывается —
 * это бой с живым соперником. Выстрелил раньше срока — идём к отходу.
 *
 * Шаг засчитывается сам, как только игрок это сделал; шаги «прочитай»
 * (tap) — кнопкой «Понятно». В уроках ход не сгорает (кроме timed/hide), а на
 * шагах без выстрела рычаг и заряд заперты (lockShot).
 *
 * Наружу: lockShot, wantsSlingHint, wantsHookHint (GameScene, Hud,
 * AimController), aimSolution (AimController._drawSlingHint), panelBottom
 * (Fx.turnPlate встаёт под панель), onShot() и update() — GameScene.
 *
 * Подводные камни:
 * - В уроках UI меняет игру (turn.timeLeft, базука в руке, placeTarget из
 *   coachAim.js) — можно только потому, что тренировка офлайн. В live — ни за что.
 *   Своя команда в уроках — всегда 0, в live — scene.myTeamIndex.
 * - На компьютере джойстика и рычага нет: у шага своя строка (pc), стрелки к
 *   кнопкам не рисуются.
 * - Раскладка считается один раз в _build() по геометрии Hud (лента,
 *   арсенал, serviceLeft) — после GameScene.relayout() панель
 *   собирается заново (relayout).
 * - Русские тексты шагов — ключи словаря src/i18n/en.js.
 */
import { CFG, DEPTH } from '../config.js';
import { WEAPONS } from '../weapons/index.js';
import { font, inkFont, drawHintCard } from './theme.js';
import { haptic } from '../platform/telegram.js';
import { solveShot, placeTarget } from './coachAim.js';
import { LESSON_COUNT, markLesson, markLiveGuide, skipTutorial } from '../platform/onboard.js';
import { tutorialMatch } from '../core/match.js';
import { isDesktop } from '../platform/device.js';
import { ARM_DIST } from '../entities/Projectile.js';

const LESSONS = {
  1: { title: 'Ходьба', next: 'Дальше — выстрел: попади в мишень', steps: [
    { id: 'hello', tap: true, text: 'Это ты — твой боец под стрелкой. Рядом стоит мишень: её надо выбить' },
    { id: 'walk', text: 'Нажми на джойстик слева и тяни к флажку. Боец идёт, пока держишь',
      pc: 'Дойди до флажка: держи клавишу D — вправо или A — влево' },
    { id: 'jump', text: 'А теперь прыгни — нажми кнопку справа', pc: 'А теперь прыгни — нажми Enter' },
  ] },
  2: { title: 'Выстрел', next: 'Дальше — ход и время', steps: [
    { id: 'shoot', text: 'Нажми на жёлтый кружок справа, тяни его НАЗАД, как рогатку, и отпусти — повтори за пальцем',
      pc: 'Наведи мышь чуть выше мишени, зажми левую кнопку — копится сила — и отпусти' },
    { id: 'boom', text: 'Смотри, куда прилетит!' },
  ] },
  3: { title: 'Ход и время', next: 'Дальше — оружие: выбери и добей мишень', steps: [
    { id: 'clock', tap: true, text: (sec) => `Ходят по очереди: сначала ты, потом соперник. На ход — ${sec} секунд, вот часы. Не успел — ход пропал` },
    { id: 'timed', text: 'Часы пошли! Выстрели в мишень, пока время не вышло' },
    { id: 'hide', text: 'После выстрела есть 3 секунды — отойди в сторону, чтобы в тебя не попали' },
  ] },
  4: { title: 'Оружие', next: '', steps: [
    { id: 'pick', text: 'Выбери гранату или дробовик в верхней полосе', pc: 'Смени оружие: нажми цифру 2 или 3' },
    { id: 'finish', text: 'Мишень с 25 здоровья. Потяни рычаг и отпусти, чтобы добить её.',
      pc: 'У мишени 25 здоровья. Наведи мышь, зажми левую кнопку и отпусти — добей её' },
  ] },
};
/** Первый бой по вызову: шаги поверх настоящего боя (live). */
const LIVE = { title: 'Твой первый бой', steps: [
  { id: 'hello', tap: true, text: 'Это ты — твой боец под стрелкой. Задача — выбить бойцов соперника: взрывом или столкнуть в воду' },
  { id: 'clock', tap: true, text: (sec) => `Ходите по очереди. На ход — ${sec} секунд, вот часы. За ход можно пройтись и один раз выстрелить` },
  { id: 'walk', tap: true, text: 'Ходьба — джойстик слева: нажми и тяни. Прыжок — кнопка справа',
    pc: 'Ходьба — клавиши A и D, прыжок — Enter' },
  { id: 'shoot', text: 'Выстрел: нажми на жёлтый кружок, тяни его НАЗАД от соперника и отпусти. Тянешь дальше — летит дальше',
    pc: 'Выстрел: наведи мышь на соперника, зажми левую кнопку — копится сила — и отпусти' },
  { id: 'hide', text: 'После выстрела есть 3 секунды — отойди в сторону, чтобы в тебя не попали' },
  { id: 'bye', text: 'Готово, ты умеешь всё главное! Теперь ходит соперник' },
] };
const SHOOTS = new Set(['shoot', 'timed', 'finish']);
/** Шаги уроков, где часы идут по-настоящему. */
const CLOCK_RUNS = new Set(['timed', 'hide']);

export class Coach {
  constructor(scene, { live = false } = {}) {
    this.scene = scene;
    this.live = live;
    this.pc = isDesktop();
    this.step = 0;
    this.items = [];
    this.flag = null;
    this.doneAt = 0;
    this.misses = 0;
    this.lesson = LESSONS[scene.match?.lesson] ? scene.match.lesson : 1;
    this.steps = (live ? LIVE : LESSONS[this.lesson]).steps;
    this.card = null;       // карточка «Урок пройден»
    this.closed = false;
    this._build();
  }

  get current() { return this.steps[this.step] ?? null; }
  /** Тренер больше не нужен (GameScene его снимает): только после destroy. */
  get finished() { return this.closed; }

  /** Рычаг и натяжка с бойца — только на шагах выстрела. */
  get lockShot() { return !this.live && !this.finished && (Boolean(this.cardDue) || !SHOOTS.has(this.current?.id)); }
  /** Подсказки игры — только к своему шагу, иначе две вещи сразу. */
  get wantsSlingHint() { return SHOOTS.has(this.current?.id); }
  get wantsHookHint() { return this.current?.id === 'hook'; }

  /** Строка шага: на компьютере — своя (клавиши и мышь). */
  _text(st = this.current) {
    const t = (this.pc && st?.pc) || st?.text || '';
    return typeof t === 'function' ? t(Math.round(this.scene.turnTime ?? CFG.TURN_TIME)) : t;   // срок хода у боёв разный
  }

  _build() {
    const s = this.scene;
    const W = CFG.VIEW_W;
    const hud = s.hud;
    const topH = (hud.strip ? hud.stripBottom + 10 : 110);
    const L = this._layout(W, topH);
    const y = L.y;
    const fix = (o, d = DEPTH.HUD + 6) => { s.rig.ui(o.setScrollFactor(0).setDepth(d)); this.items.push(o); return o; };
    this.panel = fix(s.add.graphics());
    this.titleText = fix(s.add.text(L.cx, y + L.titleY, '', inkFont(L.title, 800, '#5a4413')).setOrigin(0.5, 0), DEPTH.HUD + 7);
    this.bodyText = fix(s.add.text(L.cx, y + L.bodyY, '', inkFont(L.body))
      .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(L.w - L.pad * 2), DEPTH.HUD + 7);
    this.arrow = fix(s.add.graphics(), DEPTH.HUD + 8);
    this.cheer = fix(s.add.text(L.cx, L.cheerY, '', font(40, 800, '#8ef0a0')).setOrigin(0.5).setStroke('#10131a', 6).setAlpha(0), DEPTH.HUD + 8);
    // Лишнее на первой минуте — закрыть плотной тенью: верхняя полоса (ветер,
    // таймер, команды, лента оружия), плашка тросов, прыжок, а стик — пока
    // до ходьбы не дошли. Касания проходят насквозь: это только тень
    const DIM = 0.85;
    // В уроке оружия лента сверху нужна — её не закрываем
    this.dimTop = this.live || this.lesson >= 3 || this.pc ? null
      : fix(s.add.rectangle(0, -400, W, topH + 400, 0x0b1021, DIM).setOrigin(0, 0), DEPTH.HUD + 5);
    // Карточка ствола внизу — тоже только в уроке оружия: до него арсенал ни
    // к чему. Прятать, а не затенять: иначе она бы нажималась
    if (hud.hand && !this.live) hud.hand.hidden = this.lesson !== LESSON_COUNT;
    // Памятка с десятком строк поверх первого шага только пугает
    if (this.pc) hud.setHelp?.(false);
    const hp = this.live ? null : hud.hookPlate;
    this.dimHook = hp
      ? fix(s.add.rectangle(hp.x, hp.y, hp.displayWidth + 8, hp.displayHeight + 8, 0x0b1021, DIM), DEPTH.HUD + 5)
      : null;
    const st = this.live ? null : hud.stick, jp = this.live ? null : hud.jumpPad;
    this.dimStick = st ? fix(s.add.circle(st.cx, st.cy, st.R + 12, 0x0b1021, DIM), DEPTH.HUD + 5) : null;
    this.dimJump = jp ? fix(s.add.circle(jp.x, jp.y, jp.r + 8, 0x0b1021, DIM), DEPTH.HUD + 5) : null;
    this.flagGfx = s.rig.world(s.add.graphics().setDepth(DEPTH.WORM - 2));
    this.items.push(this.flagGfx);
    this.layout = L;
    this.panelY = y;
    // «Пропустить ›» — под панелью справа, всегда под рукой
    this.skip = fix(s.add.text(L.x + L.w - 4, y, 'Пропустить ›', font(L.title + 1, 800, '#ffffff'))
      .setOrigin(1, 0).setStroke('#10131a', 5).setAlpha(0.9).setPadding(14, 10, 4, 12), DEPTH.HUD + 7);
    s._tapButton(this.skip, () => {
      if (this.live) { markLiveGuide(); this.destroy(); return; }
      skipTutorial(); this.destroy(); s.toMenu();
    });
    // «Понятно» — на шагах, где надо только прочитать
    this.okText = fix(s.add.text(L.cx, y, 'Понятно', font(L.body, 800, '#ffffff')).setOrigin(0.5).setStroke('#14421f', 5), DEPTH.HUD + 8);
    this.okZone = fix(s.add.zone(L.cx, y, 260, L.okH), DEPTH.HUD + 9);
    s._tapButton(this.okZone, () => { if (this.current?.tap && this.shown) { haptic('tap'); this._next(''); } });
    this.panelRect = { x: 0, y: 0, w: 0, h: 0 };
    hud.uiRects.push(this.panelRect);
    this.skipRect = { x: 0, y: 0, w: 0, h: 0 };
    hud.uiRects.push(this.skipRect);
    this._show();
    // Низ панели нужен сразу: плашка первого хода встаёт под неё
    this.panelBottom = y + this._panelH();
  }

  /**
   * Где панель. В портрете — во всю ширину под лентой оружия: экран
   * высокий, боец и мишень далеко внизу. В альбомной высота всего 720, и
   * та же панель на y=214 ложилась ровно на этаж бойца, а плашка хода под
   * ней — на него самого. Поэтому в альбомной панель компактная и встаёт
   * в верхнюю полосу, между лентой оружия и кнопками «☺ ⋯»: полоса на
   * время обучения всё равно приглушена.
   */
  _layout(W, topH) {
    const hud = this.scene.hud;
    const port = { y: 214, x: 28, w: W - 56, title: 23, body: 28, titleY: 14, bodyY: 50, pad: 17, tail: 18, okH: 66 };
    if (W <= CFG.VIEW_H) return { ...port, cx: W / 2, cheerY: port.y + 190 };
    const st = hud.strip;
    // Между лентой оружия и «☺ ⋯»
    const left = (hud.stripRight ?? 0) + 16;
    const right = hud.serviceLeft - 18;
    const land = { title: 18, body: 24, titleY: 7, bodyY: 29, pad: 22, tail: 9, okH: 48 };
    // Полосы не хватает (узкий экран) — под ней, но тоже компактно
    const inStrip = st && right - left >= 520;
    const x = inStrip ? left : 28;
    const w = inStrip ? right - left : W - 56;
    const y = inStrip ? st.y - st.r - 4 : topH + 4;
    return { ...land, x, w, y, cx: x + w / 2, cheerY: Math.round(CFG.VIEW_H * 0.3) + 4 };
  }

  _panelH() {
    const L = this.layout;
    return L.bodyY + this.bodyText.height + L.tail + (this.current?.tap ? L.okH + 10 : 0);
  }

  _show() {
    const st = this.current;
    if (!st) return;
    this.titleText.setText(this.live ? LIVE.title : `Урок ${this.lesson} из ${LESSON_COUNT} · ${LESSONS[this.lesson].title}`);
    this.bodyText.setText(this._text(st));
  }

  /**
   * Точный жест: на первом выстреле — сразу, на «Добей» — после промаха
   * (сначала пусть попробует сам). Считается раз на ход
   * и место бойца: перебор баллистики каждый кадр был бы лишним.
   */
  get aimSolution() {
    const id = this.current?.id;
    if (this.live || this.pc) return null;   // в бою с человеком готовый выстрел не подсказываем
    if (!SHOOTS.has(id) || (id === 'finish' && this.misses < 1)) return null;
    const s = this.scene, w = s.turn.activeWorm;
    if (!w || !s.canPlayerAct()) return null;
    const key = `${s.turn.turnNumber}:${Math.round(w.x / 8)}:${Math.round(w.y / 8)}:${s.turn.weaponIndex}`;
    if (this._solKey !== key) {
      this._solKey = key;
      const foe = s.worms.find((f) => f.alive && f.team !== w.team);
      this._sol = solveShot(s, w, foe, s.turn.weapon);
    }
    return this._sol;
  }

  /** Игрок выстрелил (GameScene): шаг выстрела сделан. */
  onShot() {
    // Шаг «Добей» не закрывается выстрелом: он длится до конца боя, а после
    // промаха панель подсказывает, как поправиться
    if (this.live) { this._shotLive(); return; }
    if (this.current?.id === 'timed') { this._next('Успел!'); return; }
    if (this.current?.id === 'shoot') { this.boomTurn = this.scene.turn.turnNumber; this._next('Бабах!'); }
  }

  /** Первый бой: выстрелил — дальше отход, на каком бы шаге ни был. */
  _shotLive() {
    markLiveGuide();
    const i = this.steps.findIndex((x) => x.id === 'hide');
    if (this.step >= i) return;
    this.step = i - 1;
    this._next('Бабах!');
  }

  /** Шаг сделан: «Отлично!», звук, вибрация — и к следующему. */
  _next(cheer = null) {
    const s = this.scene;
    s.fx?.sound('pickup');
    haptic('win');
    this.cheer.setText(cheer ?? ['Отлично!', 'Есть!', 'Так держать!', 'Супер!'][this.step % 4]).setAlpha(1).setScale(0.6);
    s.tweens.add({ targets: this.cheer, scale: 1, duration: 260, ease: 'Back.easeOut' });
    s.tweens.add({ targets: this.cheer, alpha: 0, delay: 800, duration: 300 });
    this.step++;
    this.doneAt = s.time.now;
    this.shotTurn = undefined;   // промах считаем от хода, в который начался шаг
    if (!this.current) { if (this.live) this.destroy(); else this._lessonDone(); return; }
    this._show();
  }

  /**
   * Флажок на том же этаже, где пол тянется дальше, — и прочь от мишени:
   * вплотную ракета не взводится, учить подходить к цели незачем.
   */
  _placeFlag(w) {
    const foe = this.scene.worms.find((f) => f.alive && f.team !== w.team);
    const away = foe ? (foe.x >= w.x ? -1 : 1) : 1;
    for (const dir of [away, -away]) {
      let ok = true;
      for (let d = 10; d <= 120; d += 10) {
        const y = w.footYAt(w.x + dir * d, w.y);
        if (y === null || Math.abs(y - w.y) > 26) { ok = false; break; }
      }
      if (ok) return { x: w.x + dir * 110, y: w.footYAt(w.x + dir * 110, w.y) };
    }
    return { x: w.x + 60, y: w.y };
  }

  /** Мировая точка → координаты интерфейса. */
  _ui(x, y) {
    const r = this.scene.rig;
    return [r.uiX(x), r.uiY(y)];
  }

  update() {
    const s = this.scene;
    if (this.finished || !this.items.length) return;
    if (this.cardDue) { this._cardTick(); return; }
    const w = s.turn.activeWorm;
    const mine = Boolean(w && w.team === (this.live ? s.myTeamIndex : 0) && s.canPlayerAct());
    // Пока учимся и целимся, ход не сгорает (отход после выстрела — по часам)
    // Первый бой с ботом — тоже: торопить некого. С человеком часы идут как всем
    if ((!this.live || !s.net) && mine && s.turn.state === 'aim' && !s.turn.retreating) {
      if (!CLOCK_RUNS.has(this.current.id)) s.turn.timeLeft = Math.max(s.turn.timeLeft, 25);
      // Час идёт с полного круга: пока читали про время, оно не убегало
      else if (!this.live && this.clockStep !== this.step) { this.clockStep = this.step; s.turn.timeLeft = Math.max(s.turn.timeLeft, s.turnTime ?? CFG.TURN_TIME); }
    }
    if (!this._place(mine)) return;
    this._drawPanel(mine);
    // Мишень — на виду и в досягаемости: один раз, когда все приземлились
    if (!this.live && mine && !this.targetPlaced && !s.landing()) {
      this.targetPlaced = true;
      const foe = s.worms.find((f) => f.alive && f.team !== w.team);
      placeTarget(s, w, foe, WEAPONS.find((x) => x.id === 'bazooka'));
    }
    // Стик нужен с ходьбы (и на «Добей» — отойти, если подошёл вплотную),
    // прыжок — со своего шага
    this.dimStick?.setVisible(this.lesson === 2 || (this.lesson === 1 && this.current.id === 'hello'));
    this.dimJump?.setVisible(this.lesson === 2 || ['hello', 'walk'].includes(this.current.id));
    this.arrow.clear();
    this.flagGfx.clear();
    if (this._turnsOver(mine, w)) return;
    if (!mine) return;
    // Свежий шаг — дать полсекунды, чтобы «Отлично!» не съел следующее действие
    if (s.time.now - this.doneAt < 350) return;

    const hud = s.hud;
    switch (this.current.id) {
      case 'hello': {
        const [mx, my] = this._ui(w.x, w.y - 74);
        this._drawArrow(mx, my, 'down');
        break;
      }
      case 'clock': {
        this._drawArrow(hud.timerCx, hud.timerCy + 34, 'up');
        break;
      }
      case 'hide': {
        if (!s.turn.retreating) break;
        this.hideX ??= w.x;
        if (hud.stick) this._drawArrow(hud.stick.cx, hud.stick.cy - hud.stick.R - 22, 'down');
        break;
      }
      case 'walk': {
        if (this.live) {
          if (hud.stick) this._drawArrow(hud.stick.cx, hud.stick.cy - hud.stick.R - 22, 'down');
          this.walkX ??= w.x;
          if (Math.abs(w.x - this.walkX) > 45) this._next();
          break;
        }
        this.flag ??= this._placeFlag(w);
        this._drawFlag(this.flag);
        const [fx, fy] = this._ui(this.flag.x, this.flag.y - 70);
        this._drawArrow(fx, fy, 'down');
        // Стрелка над стиком смотрит туда же, куда идти, — к флажку
        const dir = this.flag.x >= w.x ? 1 : -1;
        if (hud.stick) this._drawArrow(hud.stick.cx + dir * 44, hud.stick.cy - hud.stick.R - 30, dir > 0 ? 'right' : 'left');
        if (Math.abs(w.x - this.flag.x) < 18 && w.grounded) this._next();
        break;
      }
      case 'jump': {
        const jp = hud.jumpPad;
        if (jp) this._drawArrow(jp.x, jp.y - jp.r - 22, 'down');
        // Засчитать, когда оторвался от пола после того, как стоял на шаге
        if (w.grounded) this.jumpReady = true;
        else if (this.jumpReady) this._next('Прыжок!');
        break;
      }
      case 'boom': {
        // Ход ушёл к мишени и вернулся — взрыв посмотрели
        if (s.turn.turnNumber > (this.boomTurn ?? s.turn.turnNumber)) this._next();
        break;
      }
      case 'pick': {
        const gi = WEAPONS.findIndex((x) => x.id === 'bazooka');
        if (!this.armed) {
          if (gi >= 0 && s.turn.weaponIndex !== gi) s.turn.setWeaponIndex(gi);
          this.armed = true;
          break;
        }
        const ar = hud.strip?.chips?.[1]?.cx != null ? { x: hud.strip.chips[1].cx, y: hud.strip.y } : hud.buttons?.arsenal;
        if (ar) this._drawArrow(ar.x, ar.y + (hud.strip?.r ?? 30) + 22, 'up');
        if (s.turn.weaponIndex !== gi) this._next('Есть!');
        break;
      }
      case 'shoot':
      case 'timed':
      case 'finish': {
        // Базука — сразу в руке: рвётся при ударе, взрыв виден сразу. Граната
        // с запалом лежала три секунды, и новички решали, что выстрела не было
        if (!this.live && !this.armed && this.current.id !== 'finish') {
          const gi = WEAPONS.findIndex((x) => x.id === 'bazooka');
          if (gi >= 0 && s.turn.weaponIndex !== gi) s.turn.setWeaponIndex(gi);
          this.armed = true;
        }
        const p = hud.slingPad;
        if (p && !this._pullText()) this._drawArrow(p.x, p.y - p.r - 26, 'down');
        // Промах на добивании: ход ушёл к мишени и вернулся — подбодрить и поправить
        if (this.current.id === 'finish' && s.turn.turnNumber > (this.shotTurn ?? s.turn.turnNumber)) {
          this.misses++;
          // Задел, но не добил — так и сказать: «мимо» при минус 34 у мишени
          // сбивало с толку
          const foe = s.worms.find((f) => f.team !== 0);
          const hit = foe && this.foeHp != null && foe.health < this.foeHp;
          this.bodyText.setText(hit
            ? 'Попал! Мишень ещё стоит — стреляй ещё раз так же'
            : 'Мимо — не беда! Повтори за пальцем: тяни рычаг так же далеко и отпусти');
        }
        if (this.shotTurn !== s.turn.turnNumber) this.foeHp = s.worms.find((f) => f.team !== 0)?.health ?? null;
        this.shotTurn = s.turn.turnNumber;
        // Подошёл вплотную — ракета не взведётся: так и сказать, пока не выстрелил
        const tgt = s.worms.find((f) => f.alive && f.team !== 0);
        const close = this.current.id === 'finish' && tgt && Math.hypot(tgt.x - w.x, tgt.y - w.y) < ARM_DIST + 30;
        if (close !== Boolean(this.closeNote)) {
          this.closeNote = close;
          this.bodyText.setText(close ? 'Слишком близко: ракета не взведётся — отойди стиком подальше' : this._text());
        }
        if (close && hud.stick) this._drawArrow(hud.stick.cx + hud.stick.R + 14, hud.stick.cy, 'left');
        break;
      }
      default: break;
    }
  }

  /**
   * Ведём руку, пока тянут рычаг: «тяни дальше» — «отпускай!». Где есть точный
   * жест (урок), сверяемся с ним, в живом бою — просто с половиной силы.
   * @returns {boolean} сейчас тянут
   */
  _pullText() {
    const a = this.scene.aim;
    const pull = !this.pc && a?.mode === 'aim' && Math.hypot(a.dragX, a.dragY) > 6;
    if (!pull) {
      if (this.pulling) { this.pulling = false; this.bodyText.setText(this._text()); }
      return false;
    }
    this.pulling = true;
    const shot = a.computeShot(), sol = this.aimSolution;
    const k = (shot?.power ?? 0) / CFG.AIM_MAX_POWER;
    const len = Math.hypot(shot?.vx ?? 0, shot?.vy ?? 0) || 1;
    const side = !sol || !shot || (shot.vx * sol.dx + shot.vy * sol.dy) / len > 0.94;
    const need = sol ? sol.pf : 0.5;
    this.bodyText.setText(!shot || k < need - 0.08 ? 'Тяни дальше…'
      : !side ? 'Не туда! Веди палец туда же, куда белый кружок'
        : sol && k > need + 0.12 ? 'Чуть ближе — слишком сильно' : 'Отпускай!');
    return true;
  }

  /** Ход кончился сам: время вышло или отход прошёл. @returns {boolean} шаг сменился */
  _turnsOver(mine, w) {
    const s = this.scene, id = this.current.id;
    if (id === 'hide') {
      // Отошёл или три секунды вышли — урок сделан
      const moved = this.hideX != null && mine && w && Math.abs(w.x - this.hideX) > 25;
      const over = this.hideTurn != null && s.turn.turnNumber > this.hideTurn;
      this.hideTurn ??= s.turn.turnNumber;
      if (moved || over || (this.hideX != null && !s.turn.retreating)) { this._next(moved ? 'Отлично!' : ''); return true; }
    }
    if (id === 'bye' && s.time.now - this.doneAt > 4500) { this.destroy(); return true; }
    if (id === 'timed' && mine) {
      if (this.timedTurn != null && s.turn.turnNumber > this.timedTurn) {
        this.bodyText.setText('Время вышло, и ход ушёл сопернику. Не страшно — твой ход снова, стреляй!');
        this.clockStep = null;
      }
      this.timedTurn = s.turn.turnNumber;
    }
    // Первый бой: ход пропал, а выстрела не было — подсказки больше не держим
    if (this.live && mine) {
      this.liveTurn ??= s.turn.turnNumber;
      if (s.turn.turnNumber > this.liveTurn) { markLiveGuide(); this.destroy(); return true; }
    }
    return false;
  }

  /**
   * Первый бой: пока ход не свой (соперник ходит, идёт повтор) — панели нет:
   * она ждёт своего хода. Прощальная строка видна и на чужом ходу.
   * @returns {boolean} панель на экране
   */
  _place(mine) {
    const on = !this.live || mine || ['hide', 'bye'].includes(this.current.id);
    this.shown = on;
    for (const o of [this.panel, this.titleText, this.bodyText, this.skip]) o.setVisible(on);
    const ok = Boolean(on && this.current.tap);
    this.okText.setVisible(ok);
    this.okZone.setVisible(ok);
    if (!on) {
      this.arrow.clear();
      this.panelBottom = 0;
      Object.assign(this.panelRect, { w: 0, h: 0 });
      Object.assign(this.skipRect, { w: 0, h: 0 });
    }
    return on;
  }

  _drawPanel(own) {
    const mine = own || this.live;   // прощальная строка — уже на чужом ходу, но читать её надо
    const L = this.layout, y = this.panelY;
    const h = this._panelH();
    const g = this.panel;
    g.clear();
    this.panelBottom = y + h;
    const r = L.title < 20 ? 14 : 18;
    drawHintCard(g, L.x, y, L.w, h, r, mine ? 0.97 : 0.6);
    Object.assign(this.panelRect, { x: L.x, y, w: L.w, h });
    if (this.current.tap) {
      const by = y + h - L.tail - L.okH / 2 + 4, bw = 260;
      g.fillStyle(0x1a1408, 1).fillRoundedRect(L.cx - bw / 2 - 3, by - L.okH / 2 - 3, bw + 6, L.okH + 9, 16);
      g.fillStyle(0x3fa45b, 1).fillRoundedRect(L.cx - bw / 2, by - L.okH / 2, bw, L.okH, 14);
      this.okText.setPosition(L.cx, by);
      this.okZone.setPosition(L.cx, by);
    }
    // Кружки шагов
    const right = L.x + L.w - (L.title < 20 ? 18 : 28);
    const dy = L.title < 20 ? 15 : 24;
    // Кружки уроков: пройденные — зелёные, текущий — тёмный
    const cur = this.live ? this.step : this.lesson - 1;
    const dots = this.live ? this.steps.length : LESSON_COUNT;
    for (let i = 0; i < dots; i++) {
      g.fillStyle(i < cur ? 0x3fa45b : 0x1a1408, i <= cur ? 1 : 0.25)
        .fillCircle(right - (dots - 1 - i) * (L.title < 20 ? 15 : 18), y + dy, L.title < 20 ? 5 : 6);
    }
    if (this.skip) {
      this.skip.setY(y + h + 2);
      Object.assign(this.skipRect, { x: this.skip.x - this.skip.width, y: y + h + 2, w: this.skip.width, h: this.skip.height });
    }
    this.titleText.setAlpha(mine ? 1 : 0.6);
    this.bodyText.setAlpha(mine ? 1 : 0.6);
  }

  /** Прыгающая стрелка: остриём в точку (x, y); dir — куда смотрит остриё. */
  _drawArrow(x, y, dir) {
    const g = this.arrow;
    const b = Math.sin(this.scene.time.now / 160) * 9;
    // Стрелка «вниз» в своих осях: (u — поперёк, v — вдоль, от острия назад)
    const [ax, ay] = { down: [0, -1], up: [0, 1], left: [1, 0], right: [-1, 0] }[dir];
    const tx = x - ax * b, ty = y - ay * b;
    const P = (u, v) => [tx + ay * u * -1 + ax * v, ty + ax * u + ay * v];
    const pts = [P(0, 0), P(-24, 28), P(-10, 28), P(-10, 56), P(10, 56), P(10, 28), P(24, 28)];
    g.fillStyle(0xffd166, 1).lineStyle(4, 0x1a1408, 1);
    g.beginPath();
    g.moveTo(...pts[0]);
    for (const p of pts.slice(1)) g.lineTo(...p);
    g.closePath();
    g.fillPath();
    g.strokePath();
  }

  _drawFlag({ x, y }) {
    const g = this.flagGfx;
    const wave = Math.sin(this.scene.time.now / 200) * 3;
    g.lineStyle(4, 0x3b2a1a, 1).lineBetween(x, y, x, y - 46);
    g.fillStyle(0xff5a5a, 1).lineStyle(3, 0x1a1410, 1);
    g.beginPath(); g.moveTo(x, y - 46); g.lineTo(x + 30, y - 38 + wave); g.lineTo(x, y - 28); g.closePath();
    g.fillPath(); g.strokePath();
    g.fillStyle(0xffffff, 0.35).fillEllipse(x, y + 2, 34, 8);
  }

  /**
   * Урок сделан (все, кроме последнего): запомнить следующий, убрать панель и через
   * мгновение показать карточку «Урок пройден» — чтобы «Отлично!» дочиталось.
   */
  _lessonDone() {
    const s = this.scene;
    markLesson(this.lesson + 1);
    this.arrow.clear();
    this.flagGfx.clear();
    for (const o of [this.panel, this.titleText, this.bodyText, this.skip, this.okText, this.okZone]) o?.setVisible(false);
    Object.assign(this.panelRect, { w: 0, h: 0 });
    this.cardDue = s.time.now + 900;
  }

  /** Пока карточка на экране: ход не сгорает; сама карточка — по сроку. */
  _cardTick() {
    const s = this.scene;
    if (s.turn.state === 'aim' && !s.turn.retreating) s.turn.timeLeft = Math.max(s.turn.timeLeft, 25);
    if (this.card || s.time.now < this.cardDue) return;
    const W = CFG.VIEW_W, H = CFG.VIEW_H;
    const fix = (o, d) => { s.rig.ui(o.setScrollFactor(0).setDepth(d)); this.items.push(o); return o; };
    const D = DEPTH.HUD + 20;
    // Тень на весь экран: поле и кнопки под карточкой касаний не получают
    const shade = fix(s.add.rectangle(0, -400, W, H + 800, 0x0b1021, 0.72).setOrigin(0, 0), D);
    shade.setInteractive();
    s.hud.uiRects.push({ x: 0, y: -400, w: W, h: H + 800 });
    const cw = Math.min(W - 56, 560), ch = 330;
    const cx = W / 2, top = Math.round(H / 2 - ch / 2);
    const g = fix(s.add.graphics(), D + 1);
    drawHintCard(g, cx - cw / 2, top, cw, ch, 22, 1);
    fix(s.add.text(cx, top + 30, `Урок ${this.lesson} из ${LESSON_COUNT} пройден!`, inkFont(34)).setOrigin(0.5, 0), D + 2);
    fix(s.add.text(cx, top + 92, LESSONS[this.lesson].next, inkFont(26, 800, '#5a4413'))
      .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(cw - 56), D + 2);
    const bw = cw - 80, bh = 92, by = top + ch - 34 - bh / 2;
    g.fillStyle(0x1a1408, 1).fillRoundedRect(cx - bw / 2 - 4, by - bh / 2 - 4, bw + 8, bh + 12, 22);
    g.fillStyle(0x3fa45b, 1).fillRoundedRect(cx - bw / 2, by - bh / 2, bw, bh, 18);
    fix(s.add.text(cx, by, 'Дальше ▶', font(40, 800, '#ffffff')).setOrigin(0.5).setStroke('#14421f', 6), D + 2);
    const zone = fix(s.add.zone(cx, by, bw, bh + 12), D + 3);
    s._tapButton(zone, () => { haptic('tap'); s._startNext(tutorialMatch(this.lesson + 1)); });
    this.card = { zone, x: cx, y: by };
    s.fx?.sound('pickup');
  }

  /** Повернули экран: HUD уже новый — панель, тени и карточку собираем под него, шаг тот же. */
  relayout() {
    if (this.closed) return;
    this._drop();
    this.card = null;
    this._build();
    if (this.cardDue) for (const o of [this.panel, this.titleText, this.bodyText, this.skip, this.okText, this.okZone]) o?.setVisible(false);
  }

  /** Убрать всё нарисованное (сперва анимации: твин по убранному роняет кадр). */
  _drop() {
    for (const o of this.items) { if (o) this.scene.tweens.killTweensOf(o); o?.destroy?.(); }
    this.items = [];
  }

  destroy() {
    this._drop();
    if (this.scene.hud?.hand) this.scene.hud.hand.hidden = false;
    this.closed = true;
  }
}
