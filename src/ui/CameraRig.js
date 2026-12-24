/**
 * Три камеры вместо одной.
 *
 * Одна камера не годится: как только мир начинает масштабироваться, вместе
 * с ним уезжают небо и весь интерфейс — кнопки уползают в середину экрана
 * крошечными, по краям пустота. Поэтому рендер разделён:
 *
 *   bgCam    — небо. Не масштабируется, всегда на весь экран.
 *   worldCam — земля, бойцы, снаряды, эффекты. Только она зумится и скроллится.
 *   uiCam    — HUD поверх. Тоже не масштабируется и не трясётся при взрывах.
 *
 * Камеры рисуются в порядке добавления, поэтому bgCam (это cameras.main)
 * идёт первой. Принадлежность задаётся не слоями, а вызовом ignore на
 * каждый объект: порядок отрисовки по depth остаётся ровно прежним, а
 * забытый объект сразу заметен — он рисуется всеми тремя камерами.
 *
 * Важно: pointer.worldX/worldY Phaser считает относительно cameras.main,
 * то есть теперь относительно неба. Мировые координаты указателя брать
 * только через worldPoint().
 *
 * Безопасная область. Канвас занимает весь экран, включая «чёлку» и
 * полосу под кнопками Telegram: небо и мир рисуются до краёв. Интерфейс
 * же под кнопками не нужен, поэтому uiCam получает вьюпорт, сдвинутый
 * внутрь на рамку CFG.FRAME, а его собственные координаты остаются
 * (0,0)…(VIEW_W,VIEW_H) — HUD ничего про рамку не знает.
 *
 * Экспорт: CameraRig (GameScene: this.rig; им пользуются весь src/ui,
 * сущности и оружие — world()/ui()/bg(), пересчёт координат, punch/shake).
 *
 * Подводные камни:
 * - Каждый объект — ровно одной камере: rig.world()/ui()/bg().
 * - worldCam.scrollX/Y — не левый верхний угол вида (зум вокруг центра):
 *   только viewLeft/viewTop и setViewLeft/setViewTop.
 * - При смене размера канваса — resize(): сама подстраивается только
 *   главная камера.
 * - punch() меняет только зум камеры; логический масштаб — this.zoom.
 * - «Обзор» — overviewZoom, не fitZoom: на башне в портрете fitZoom ≈ 1
 *   (= обычный масштаб). Проверки «мы в обзоре?» — только через overviewZoom.
 * - Запас за краем мира: сверху headroom (небо над шапкой), снизу footroom
 *   (вода под пультом). Рукой (clampTop с sky) — весь запас; сама камера
 *   (_applyScrollY) — только чтобы цель вышла из-под шапки или пульта.
 * - frame() не прыгает, а плывёт (glide, ~300 мс по системным часам): пока
 *   идёт переход, update() кадр не ведёт. Палец, пинч, колесо, обзор, focus,
 *   смена зума и полёт снаряда переход обрывают — камера у игрока сразу.
 * - Пинч опрашивает pointer1/pointer2; палец, нажатый на HUD (стик, кнопки,
 *   рычаг), в пинч не идёт (_onHud) — иначе ходьба стиком зумила кадр.
 */
import { CFG, canvasSize } from '../config.js';

/** Переход кадра к бойцу в начале хода (frame), мс. Только вид: симуляцию не трогает. */
const FRAME_GLIDE_MS = 300;

export class CameraRig {
  constructor(scene) {
    this.scene = scene;
    const [W, H] = canvasSize();
    const f = CFG.FRAME;

    this.bgCam = scene.cameras.main;
    this.worldCam = scene.cameras.add(0, 0, W, H);
    this.uiCam = scene.cameras.add(f.left, f.top, CFG.VIEW_W, CFG.VIEW_H);

    // Границы не ставим: setBounds вместе с зумом дерётся с ручным
    // скроллом, поэтому clamp считаем сами.
    this.zoom = 1;
    this.freeY = false;       // вертикаль пальцем, даже если мир влез (башня)
    this.baseZoom = 1;        // обычный масштаб партии (у башни свой)
    this.manual = false;      // камеру увели рукой
    this.idle = 0;
    this.pinching = false;
    this.panning = false;

    scene.input.on('wheel', this._onWheel, this);
  }

  /**
   * Экран сменил размер (поворот телефона, панель браузера уехала).
   * Своим камерам размер надо задать руками: автоматически подстраивается
   * только главная.
   */
  resize() {
    this.glide = null;
    const [W, H] = canvasSize();
    const f = CFG.FRAME;
    this.bgCam.setSize(W, H);
    this.worldCam.setSize(W, H);
    this.uiCam.setViewport(f.left, f.top, CFG.VIEW_W, CFG.VIEW_H);
  }

  /** Размер мировой камеры — весь канвас, с рамкой. */
  get W() { return this.worldCam.width; }
  get H() { return this.worldCam.height; }

  // ------------------------------------------------------- принадлежность

  /** Объект мира: его не рисуют ни небо, ни интерфейс. */
  world(o) { this.bgCam.ignore(o); this.uiCam.ignore(o); return o; }

  /** Объект интерфейса: экранные координаты, без зума и тряски. */
  ui(o) { this.bgCam.ignore(o); this.worldCam.ignore(o); return o; }

  /** Фон: только небо. */
  bg(o) { this.worldCam.ignore(o); this.uiCam.ignore(o); return o; }

  /**
   * Короткий «наезд» на взрыв: мир на мгновение приближается и отпускает.
   * Меняется только зум самой камеры, расчёты вида идут по прежнему
   * масштабу — доли секунды картинка чуть крупнее, и только. Слабый наезд
   * не перебивает идущий сильный: на добивании их приходит три подряд.
   */
  punch(amount = 0.03, ms = 170) {
    const now = performance.now();
    if (now < (this._punchTill ?? 0) && amount < this._punchAmp) return;
    this._punchTill = now + ms;
    this._punchAmp = amount;
    const cam = this.worldCam;
    const st = { k: 1 + amount };
    this.punchTween?.stop();
    this.punchTween = this.scene.tweens.add({
      targets: st, k: 1, duration: ms, ease: 'Quad.easeOut',
      onUpdate: () => cam.setZoom(this.zoom * st.k),
      onComplete: () => cam.setZoom(this.zoom),
    });
  }

  /** Трясём только мир — интерфейс стоит на месте. Сильная тряска перебивает слабую, слабая сильную — нет. */
  shake(duration, intensity) {
    const e = this.worldCam.shakeEffect;
    this.worldCam.shake(duration, intensity, !e?.isRunning || intensity >= e.intensity.x);
  }

  /**
   * Мировая точка под указателем.
   *
   * Считаем сами, а не через positionToCamera: тот опирается на матрицу
   * камеры, которая обновляется только при отрисовке, и сразу после смены
   * зума (пинч, колесо) отдаёт координаты от старого масштаба. Поворота у
   * камеры нет, так что формула точная.
   */
  worldPoint(pointer) {
    return {
      x: this.viewLeft + pointer.x / this.zoom,
      y: this.viewTop + pointer.y / this.zoom,
    };
  }

  // ------------------------------------------------------------------ зум

  get visibleW() { return this.W / this.zoom; }
  get visibleH() { return this.H / this.zoom; }

  /**
   * Масштаб, при котором в кадр влезает вся карта: по ширине, а у высокой
   * карты — ещё и по высоте. Обычной карте (3200x720) второе условие не
   * мешает: её высота и так равна экрану.
   */
  get fitZoom() { return Math.min(this.W / CFG.WORLD_W, this.H / CFG.WORLD_H); }

  /** Мир выше кадра: по вертикали есть куда вести камеру. */
  get tall() { return this.visibleH < CFG.WORLD_H; }

  /**
   * Вертикаль ведётся пальцем: у высокой карты всегда, а у высокой арены
   * (башня, freeY — ставит GameScene) даже когда она ровно влезла в кадр.
   * В портрете башня влезает почти впритык, и на экране чуть выше
   * эмулятора tall уже ложь — а верхний этаж сидит под шапкой и рядом
   * оружия, и опустить кадр было бы нечем.
   */
  get panY() { return this.tall || this.freeY; }

  // --- Видимая область ---
  // Внимание: cam.scrollX/scrollY — это НЕ левый верхний угол вида. Phaser
  // масштабирует вокруг центра камеры, поэтому угол считается отдельно,
  // иначе при зуме камера уезжает мимо мира.
  get viewLeft() { return this.worldCam.scrollX + (this.W - this.visibleW) / 2; }
  get viewTop() { return this.worldCam.scrollY + (this.H - this.visibleH) / 2; }

  setViewLeft(left) {
    this.worldCam.scrollX = this.clampLeft(left) + (this.visibleW - this.W) / 2;
  }

  setViewTop(top) {
    this.worldCam.scrollY = top + (this.visibleH - this.H) / 2;
  }

  // --- Пересчёт координат ---
  // Три системы: мир (worldPoint), канвас (pointer.x/y, screenX/Y) и
  // интерфейс — канвас минус рамка CFG.FRAME (uiX/uiY/uiPoint), в нём живёт
  // весь HUD. Забытая рамка — классическая ошибка: в Telegram она ненулевая.

  /** Координата мировой точки на канвасе — нужна указателям у краёв. */
  screenX(worldX) { return (worldX - this.viewLeft) * this.zoom; }

  screenY(worldY) { return (worldY - this.viewTop) * this.zoom; }

  /** То же в координатах интерфейса: канвас минус рамка. */
  uiX(worldX) { return this.screenX(worldX) - CFG.FRAME.left; }

  uiY(worldY) { return this.screenY(worldY) - CFG.FRAME.top; }

  /** Указатель (координаты канваса) → координаты интерфейса. */
  uiPoint(pointer) { return { x: pointer.x - CFG.FRAME.left, y: pointer.y - CFG.FRAME.top }; }

  /**
   * Самый мелкий масштаб: CFG.ZOOM_MIN, а у высокой арены (freeY), которая
   * и при нём не влезает («Островки» 2000 px в портрете — 720 px экрана), —
   * масштаб, при котором влезает: «Обзор» показывает всю карту.
   */
  get minZoom() { return this.freeY ? Math.min(CFG.ZOOM_MIN, this.fitZoom) : CFG.ZOOM_MIN; }

  setZoom(z, anchorX = null, anchorY = null) {
    const next = Phaser.Math.Clamp(z, this.minZoom, CFG.ZOOM_MAX);
    if (next === this.zoom) return;
    // Переход кадра считан под прежний масштаб
    this.glide = null;

    // Точка мира под пальцем (или под курсором) должна остаться на месте,
    // иначе зум «уезжает» и им невозможно пользоваться прицельно.
    const ax = anchorX ?? this.W / 2;
    const ay = anchorY ?? this.H / 2;
    const worldUnderAnchor = this.viewLeft + ax / this.zoom;
    const worldYUnderAnchor = this.viewTop + ay / this.zoom;

    this.zoom = next;
    this.worldCam.setZoom(next);
    this.setViewLeft(worldUnderAnchor - ax / next);
    this.setViewTop(this.clampTop(worldYUnderAnchor - ay / next));
  }

  /**
   * Масштаб «Обзора карты». Обычно это fitZoom. Но башня в портрете и так
   * влезает (fitZoom ≈ baseZoom ≈ 1), и кнопка обзора ничего не делала, а
   * верх арены сидел под шапкой, низ — под пультом. Тогда обзор — вся арена
   * в полосе между шапкой и пультом.
   */
  get overviewZoom() {
    const fit = Math.max(this.minZoom, this.fitZoom);
    if (fit < this.baseZoom * 0.95) return fit;
    const f = CFG.FRAME;
    const free = this.H - f.top - CFG.CAM_HUD_TOP - f.bottom - CFG.CAM_BOTTOM_PAD;
    return Math.max(this.minZoom, Math.min(fit, free / CFG.WORLD_H));
  }

  toggleOverview() {
    const zoom = this.overviewZoom;
    const overview = this.zoom > zoom * 1.05;
    this.setZoom(overview ? zoom : this.baseZoom);
    this.manual = overview;   // в обзоре камера не дёргается за бойцом
    this.idle = 0;
  }

  _onWheel(pointer, objs, dx, dy) {
    this.setZoom(this.zoom * (dy > 0 ? 0.9 : 1.1), pointer.x, pointer.y);
    this.manual = true;
    this.idle = 0;
  }

  /** Пинч двумя пальцами. Опрашивается, а не ловится событиями. */
  _updatePinch() {
    const input = this.scene.input;
    const p1 = input.pointer1, p2 = input.pointer2;
    if (!p1 || !p2 || !p1.isDown || !p2.isDown) { this.pinching = false; return; }
    // Палец, коснувшийся интерфейса (стик, кнопки, рычаг рогатки), — не
    // половина пинча: иначе «иду стиком + жму прыжок или тяну рычаг» зумило
    // и двигало кадр при каждом шаге и отменяло натяжение рогатки
    if (!this.pinching && (this._onHud(p1) || this._onHud(p2))) return;

    const dist = Phaser.Math.Distance.Between(p1.x, p1.y, p2.x, p2.y);
    const mid = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;

    if (!this.pinching) {
      this.pinching = true;
      this.pinchDist = dist;
      this.pinchZoom = this.zoom;
      this.scene.aim.cancel();   // второй палец отменяет начатое прицеливание
      this.manual = true;
      this.idle = 0;
      this.pinchMid = { x: mid, y: midY };
      return;
    }
    if (this.pinchDist > 12) this.setZoom(this.pinchZoom * (dist / this.pinchDist), mid, midY);
    // Два пальца ещё и двигают кадр: в схеме «с любого места» один палец
    // в свой ход занят рогаткой, камере нужен свой жест
    if (this.pinchMid) {
      this.setViewLeft(this.viewLeft - (mid - this.pinchMid.x) / this.zoom);
      this.setViewTop(this.clampTop(this.viewTop - (midY - this.pinchMid.y) / this.zoom));
    }
    this.pinchMid = { x: mid, y: midY };
    this.idle = 0;
  }

  /** Касание указателя началось на интерфейсе боя (по точке нажатия, координаты канваса). */
  _onHud(pointer) {
    const hud = this.scene.hud;
    if (!hud) return false;
    const at = { x: pointer.downX, y: pointer.downY };
    return hud.isOverUI(at) || Boolean(hud.padHit?.(at));
  }

  // --------------------------------------------------------------- скролл

  clampLeft(left) {
    const vw = this.visibleW;
    if (vw >= CFG.WORLD_W) return (CFG.WORLD_W - vw) / 2;  // карта уже кадра
    return Phaser.Math.Clamp(left, 0, CFG.WORLD_W - vw);
  }

  /**
   * Вертикаль ведём сами. Когда в кадр влезает больше мира, чем в нём есть,
   * центрируемся на полосе земли: сверху остаётся небо, снизу — вода
   * (её прямоугольник специально уходит намного ниже мира).
   */
  _applyScrollY(targetY, k = 1, { keep = false } = {}) {
    // Сама камера неба над миром не показывает (на высоком экране это
    // срезало бы низ башни) — только за снарядом, улетевшим выше мира
    const y = targetY ?? CFG.WORLD_H / 2;
    let want = this.clampTop(y - this.visibleH / 2, y < 0);
    // Цель не выше низа шапки с рядом оружия (экранные px → мировые)
    const below = (CFG.FRAME.top + CFG.CAM_HUD_TOP + CFG.CAM_TARGET_PAD) / this.zoom;
    // Высокая арена (башня) выше кадра: цель по центру, но у верха мира центр
    // упирается в ноль, и верхний этаж уходил под шапку. Так было в портрете
    // на 390x844: башня не влезала на 1 px (tall), ветка ниже не работала, и
    // боец с верхнего этажа стоял под рядом оружия. Опускаем кадр в небо
    // ровно настолько, чтобы цель вышла из-под шапки (не дальше headroom)
    // Низ — зеркально: у низа мира цель уходила под пульт (стик, рычаг,
    // «Огонь») — боец на нижнем этаже башни стоял под ним. Опускаем кадр
    // ниже мира (больше воды) ровно настолько, чтобы цель была над пультом
    if (this.tall && targetY != null && y >= 0) {
      want = Math.max(want, Math.min(y - this.visibleH + this.footroom, CFG.WORLD_H - this.visibleH + this.footroom));
    }
    if (this.freeY && this.tall && targetY != null) {
      want = Math.max(Math.min(want, y - below), Math.min(-this.headroom, want));
    }
    // Высокая арена влезла целиком: кадр стоит как есть, но бойца не прячет —
    // цель у верха опускает кадр ровно настолько, чтобы она была под шапкой
    // и рядом оружия (иначе ходьба с верхнего этажа уводила его под панель)
    if (this.freeY && !this.tall && targetY != null) {
      const base = want;
      // …и не ниже верха пульта: цель у низа поднимает её над пультом,
      // опуская кадр ниже мира (не дальше footroom)
      const lo = y - this.visibleH + this.footroom, hi = y - below;
      // keep — ведём идущего бойца: кадр стоит, где его поставили, пока боец
      // виден между шапкой и пультом, и сдвигается только у края. Без keep
      // (начало хода, focus) — обычное место, но бойца под шапкой и пультом не прячет
      const w = Phaser.Math.Clamp(keep ? this.viewTop : base, lo, hi);
      want = Phaser.Math.Clamp(w, Math.min(-this.headroom, base), this._bottomTop(base));
    }
    this.setViewTop(k >= 1 ? want : this.viewTop + (want - this.viewTop) * k);
  }

  /** Допустимый верх кадра для желаемого. */
  clampTop(top, sky = true) {
    const vh = this.visibleH;
    // Центрируемся на полосе земли, но не опускаем вид ниже нуля: при
    // зуме 1 высота вида ровно равна миру, и любое смещение резало бы
    // небо сверху и показывало лишнюю воду снизу.
    if (vh >= CFG.WORLD_H) {
      const base = Math.min(CFG.WORLD_FOCUS_Y - vh / 2, 0);
      // Высокая арена влезла целиком: рукой можно опустить кадр, чтобы
      // верхний этаж вышел из-под шапки; сама камера держит base
      return this.freeY && sky ? Phaser.Math.Clamp(top, Math.min(-this.headroom, base), this._bottomTop(base)) : base;
    }
    return Phaser.Math.Clamp(top, sky ? -this.headroom : 0, CFG.WORLD_H - vh + (sky ? this.footroom : 0));
  }

  /** Самый низкий верх кадра у влезшей высокой арены: base или низ мира + footroom. */
  _bottomTop(base) {
    return Math.max(base, CFG.WORLD_H - this.visibleH + this.footroom);
  }

  /**
   * Сколько неба над миром можно показать. Верх мира — это верхний этаж
   * башни, а сверху кадр закрыт полосой счёта и рядом оружия: упрись камера
   * в ноль, верхний этаж сидел бы под ними, а улетевший вверх снаряд
   * пропадал бы из виду. Поэтому запас — высота шапки на экране плюс небо.
   */
  get headroom() {
    return (CFG.FRAME.top + CFG.CAM_HUD_TOP + CFG.CAM_SKY) / this.zoom;
  }

  /**
   * Сколько воды под миром можно показать — зеркало headroom. Низ экрана
   * закрыт пультом (стик, рычаг, «Огонь») и рамкой Telegram: упрись камера
   * в низ мира, боец на нижнем этаже башни стоял бы под пультом. Сама
   * камера уходит в этот запас, только когда цель иначе была бы под пультом.
   */
  get footroom() {
    return (CFG.FRAME.bottom + CFG.CAM_BOTTOM_PAD) / this.zoom;
  }

  // ------------------------------------------------------------ протяжка

  panStart(pointer) {
    this.panning = true;
    this.panPointerX = pointer.x;
    this.panPointerY = pointer.y;
    this.panLeft = this.viewLeft;
    this.panTop = this.viewTop;
    this.manual = true;
    this.idle = 0;
  }

  panMove(pointer) {
    if (!this.panning || this.pinching) return;
    this.setViewLeft(this.panLeft - (pointer.x - this.panPointerX) / this.zoom);
    if (this.panY) this.setViewTop(this.clampTop(this.panTop - (pointer.y - this.panPointerY) / this.zoom));
    this.idle = 0;
  }

  panEnd() { this.panning = false; }

  /** Снять ручной режим и мгновенно навестись. */
  focus(target) {
    this.manual = false;
    this.idle = 0;
    this.glide = null;
    if (!target) return;
    this.setViewLeft(target.x - this.visibleW / 2);
    this._applyScrollY(target.y ?? target.centerY);
  }

  /**
   * Поставить кадр по центру между точками (начало хода). Кадр не прыгает,
   * а за ms (easeOut) плывёт от прежнего места; ms = 0 — сразу.
   */
  frame(centerX, centerY, ms = FRAME_GLIDE_MS) {
    this.manual = false;
    this.idle = 0;
    this.glide = null;
    const fromL = this.viewLeft, fromT = this.viewTop;
    this.setViewLeft(centerX - this.visibleW / 2);
    this._applyScrollY(centerY);
    const toL = this.viewLeft, toT = this.viewTop;
    if (!ms || Math.abs(toL - fromL) + Math.abs(toT - fromT) < 2) return;
    this.glide = { fromL, fromT, toL, toT, t: 0, ms };
    this._glideStep(0);
  }

  /**
   * Шаг перехода кадра (frame) на realMs по системным часам. Конец — glide
   * = null, дальше кадр ведёт update как обычно.
   */
  _glideStep(realMs) {
    const g = this.glide;
    g.t += realMs;
    const k = Math.min(1, g.t / g.ms);
    const e = 1 - (1 - k) ** 3;   // easeOut
    this.setViewLeft(g.fromL + (g.toL - g.fromL) * e);
    this.setViewTop(g.fromT + (g.toT - g.fromT) * e);
    if (k >= 1) this.glide = null;
  }

  // ------------------------------------------------------------------ цикл

  update(dt, realDt, target, follow) {
    this._updatePinch();

    // Переход к бойцу в начале хода: камеру взял палец (протяжка, пинч,
    // колесо — manual) или полетел снаряд — переход обрывается
    if (this.glide) {
      if (this.manual || this.pinching || this.panning || follow === 'center') this.glide = null;
      else { this._glideStep(realDt * 1000); return; }
    }

    if (this.manual) {
      if (this.scene.input.activePointer.isDown || this.pinching) this.idle = 0;
      else this.idle += realDt;
      // В обзоре камера остаётся там, где её поставили. Обзор — по
      // overviewZoom, а не fitZoom: на башне в портрете fitZoom ≈ 1, и
      // обычный масштаб считался обзором — уведённый кадр не возвращался никогда
      if (this.idle < CFG.CAM_IDLE_RETURN || this.zoom <= this.overviewZoom * 1.05) {
        // Высокую карту по вертикали тоже ведут рукой — там её не трогаем
        if (this.panY) this.setViewTop(this.clampTop(this.viewTop));
        else this._applyScrollY(target ? (target.y ?? target.centerY) : null);
        return;
      }
      this.manual = false;
    }

    if (target) {
      let desired = null;
      if (follow === 'center') {
        desired = target.x - this.visibleW / 2;
      } else {
        // Мёртвая зона: камера трогается, только когда цель подходит к краю
        const sx = this.screenX(target.x);
        const m = CFG.CAM_DEADZONE;
        if (sx < m) desired = target.x - m / this.zoom;
        else if (sx > this.W - m) desired = target.x - (this.W - m) / this.zoom;
      }
      if (desired !== null) {
        const lerp = follow === 'center' ? CFG.CAM_LERP_FAST : CFG.CAM_LERP;
        const to = this.clampLeft(desired);
        this.setViewLeft(this.viewLeft + (to - this.viewLeft) * Math.min(1, lerp * dt * 60));
      }
      // По вертикали за целью идём плавно, когда есть куда идти: рывок по
      // тросу на три этажа иначе дёргал бы кадр
      // Плавно и на влезшей башне (freeY): ручной кадр после «пошли» не прыгает
      this._applyScrollY(target.y ?? target.centerY,
        this.panY ? Math.min(1, CFG.CAM_LERP_FAST * dt * 60) : 1, { keep: true });
    }
  }

  destroy() {
    this.scene.input.off('wheel', this._onWheel, this);
  }
}
