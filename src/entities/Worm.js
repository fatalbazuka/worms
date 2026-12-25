/**
 * Боец: состояние, геометрия корпуса и своя пиксельная физика.
 *
 * Здесь — то, от чего зависит бой: ходьба по склонам, полёт подшагами,
 * приземление и урон от падения, вода, парашют, трос (рывок, повис,
 * отцепиться), толчки взрывов, урон и гибель, пузырь (bubble: заперт —
 * всплывает, лопнул — падает). Картинка (смайлик или
 * спрайт, число здоровья, полоски, стрелка хода, трос, оружие в руках,
 * позы, надгробие) — в WormView.js и примешана к этому же прототипу:
 * у класса один набор методов, просто в двух файлах.
 *
 * Единицы: пиксели мира, секунды (dt), px/с для скоростей; y растёт вниз.
 *
 * Кто зовёт: GameScene (создание, update каждый кадр, walk/jump/startZip
 * по вводу, damage/kill/applyImpulse из explode), оружие (launch, бита),
 * батут, кактус, газ, net/protocol.applyState (координаты и здоровье из
 * снимка), ai/Bot (zipEnd, bodyClear/supported — «в уме»).
 *
 * Подводные камни:
 *   • tools/passability.mjs гоняет физику бойца без браузера:
 *     Object.create(Worm.prototype), заглушки _syncView/damage/foldChute/
 *     _drown/bodyClear/rectClear/supported, вызовы footYAt/snapToGround/
 *     startZip/_zipMove/_hangSide/jump/letGo/dropFromHang/update. Поэтому
 *     физика трогает только this.terrain и this.scene.rules/fx/time.now
 *     (fx — с ?.), а имена этих методов менять нельзя;
 *   • tools/sim/agent.js оборачивает Worm.prototype.damage и kill;
 *   • причины урона ('падение', 'утонул', 'бита', 'бумеранг', 'газ',
 *     'кактус', 'взрыв', 'сеть', 'огонь', 'вихрь', 'пузырь', 'вантуз',
 *     'тряска', 'апперкот', 'ком') — машинные ключи: их читают GameScene,
 *     core/knockouts.js и tools/sim, это не текст интерфейса;
 *   • kill() необратим, а protocol.applyState мёртвого не воскрешает.
 *     Поэтому в показе чужого хода (scene.replaying) боец сам не гибнет:
 *     смертельный урон или вода делают его «выбывшим в показе» (_downInShow:
 *     down — физика стоит, вид гибели как у ходившего, doomed — причина),
 *     а погибает он по снимку — applyState зовёт kill(doomed) и снимает оба
 *     флага; выжил у ходившего — снимок его возвращает (_surfaceView). Вне
 *     показа флаги не ставятся, и физика ходящего от них не зависит.
 */
import { CFG } from '../config.js';
import { WormView } from './WormView.js';
import { mixin } from '../core/mixin.js';

/** Насколько повтор пересчётом может недодать урона погибшему, hp (Worm._fateDamage). */
const FATE_SLACK = 8;

/** На сколько корпус уже прямоугольника WORM_W с каждой стороны (ходьба, опора). */
const INSET = 2;

/**
 * Координата (x, y): x — центр по горизонтали, y — нижняя строка корпуса
 * (ноги). У бойца три разных прямоугольника, и разница между ними
 * нарочная — «исправлять» её значит поменять ходьбу, проходимость всех
 * башен (tools/passability.mjs, BODY) и попадания:
 *   корпус  — столбцы round(x)-10 … round(x)+10 (21 px: WORM_W/2 минус
 *             INSET с каждой стороны), строки y-WORM_H+1 … y. По нему
 *             bodyClear/rectClear/footYAt, опора supported — та же ширина
 *             в строке y+1. Подъём за шаг — не выше CFG.STEP_UP;
 *   мишень  — для снарядов и лучей (containsPoint, left/right/top):
 *             round(x)-12 … round(x)+11 (24 px), строки top … y;
 *   касание — touching(): ±12 по x и строки y-WORM_H … y+1 (на пиксель
 *             вокруг корпуса) — держится ли висящий за что-нибудь.
 * Падение выше CFG.FALL_SAFE наносит урон (кроме парашюта и рывка).
 */
export class Worm {
  constructor(scene, x, y, team, index) {
    this.scene = scene;
    this.terrain = scene.terrain;
    this.team = team;
    this.index = index;
    this.name = `${team + 1}-${index + 1}`;

    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;

    this.health = CFG.MAX_HEALTH;
    this.alive = true;
    this.ko = 0;                // «Пати на босса»: сбит и ждёт друга столько кругов (game/raid.js)
    this.grounded = false;
    this.facing = 1;
    this.walking = false;
    this.fallStartY = y;
    this.parachuting = false;   // спускается на парашюте: медленно и без урона
    this.chute = null;
    // Крюк-трос: zip — летит по тросу к точке; hang — висит, зацепившись
    // за стену или потолок ('ceil' | 'left' | 'right'), и не падает
    this.zip = null;
    this.hang = null;

    this._buildView();
  }

  /**
   * Раскрыть парашют: спуск равномерный (CFG.CHUTE_SPEED), приземление
   * без урона. Купол рисует _chuteView.
   */
  deployChute() {
    this.parachuting = true;
    this.grounded = false;
    this.vy = Math.min(this.vy, CFG.CHUTE_SPEED);
    if (this.chute) return;
    this._chuteView();
  }

  /** Сложить парашют: приземлились или сняли извне. */
  foldChute() {
    this.parachuting = false;
    this._foldChuteView();
  }

  // ------------------------------------------------------------ геометрия

  get left() { return Math.round(this.x) - (CFG.WORM_W >> 1); }
  get right() { return Math.round(this.x) + (CFG.WORM_W >> 1) - 1; }
  get top() { return Math.round(this.y) - CFG.WORM_H + 1; }
  get centerY() { return this.y - CFG.WORM_H / 2; }

  /** Попал ли снаряд или луч в бойца: прямоугольник-мишень (24 px). */
  containsPoint(px, py) {
    return px >= this.left && px <= this.right && py >= this.top && py <= this.y;
  }

  /**
   * Свободен ли прямоугольник бойца в позиции (cx, cy) — в полёте.
   * Ширина та же, что у ходьбы (bodyClear): была на пиксель шире, и боец,
   * дошедший вплотную до камня, уже «упирался» в него в позиции покоя —
   * прыжок у препятствия гас на первом же кадре. Отдельный метод, хоть и
   * копия bodyClear: tools/passability.mjs подменяет оба.
   */
  rectClear(cx, cy) {
    return this.bodyClear(cx, cy);
  }

  /** Есть ли твердь прямо под ногами (строка cy + 1, ширина корпуса). */
  supported(cx, cy) {
    const hw = CFG.WORM_W >> 1;
    return this.terrain.solidInRow(
      Math.round(cx) - hw + INSET, Math.round(cx) + hw - INSET, Math.round(cy) + 1,
    );
  }

  /**
   * Свободно ли туловище, если ноги стоят на (cx, cy).
   *
   * Ширина берётся та же, что у проверки опоры: разница даже в пиксель
   * означала бы, что боец «стоит», но при этом «упирается» — ровно на этом
   * ходьба и застревала.
   */
  bodyClear(cx, cy) {
    const hw = CFG.WORM_W >> 1;
    return !this.terrain.solidInRect(
      Math.round(cx) - hw + INSET, Math.round(cy) - CFG.WORM_H + 1,
      Math.round(cx) + hw - INSET, Math.round(cy),
    );
  }

  /**
   * На какой высоте окажутся ноги в точке cx.
   *
   * Боец стоит на самой высокой тверди под своей шириной, а не на земле
   * ровно под центром: корпус шире точки, и на склоне земля под передним
   * краем выше, чем под задним. Поиск идёт сверху вниз от «на шаг выше
   * текущего» и не глубже шага вниз — так не запрыгнуть на потолок и не
   * провалиться.
   *
   * @returns {number|null} y ног или null, если опоры рядом нет (обрыв).
   */
  footYAt(cx, fromY = this.y) {
    const hw = CFG.WORM_W >> 1;
    const x0 = Math.round(cx) - hw + INSET, x1 = Math.round(cx) + hw - INSET;
    const top = Math.round(fromY) - CFG.STEP_UP;
    const bottom = Math.round(fromY) + CFG.STEP_UP;
    for (let y = top; y <= bottom; y++) {
      if (this.terrain.solidInRow(x0, x1, y)) return y - 1;
    }
    return null;
  }

  /** Поставить ноги на землю там, где боец стоит сейчас. */
  snapToGround() {
    const y = this.footYAt(this.x, this.y);
    if (y !== null && this.bodyClear(this.x, y)) this.y = y;
    this.grounded = this.supported(this.x, this.y);
    if (this.grounded && this.parachuting) this.foldChute();
  }

  // ---------------------------------------------------------------- крюк

  /** Касается ли корпус тверди хоть с какой-то стороны (на пиксель вокруг). */
  touching(cx = this.x, cy = this.y) {
    const hw = CFG.WORM_W >> 1;
    return this.terrain.solidInRect(
      Math.round(cx) - hw, Math.round(cy) - CFG.WORM_H,
      Math.round(cx) + hw, Math.round(cy) + 1,
    );
  }

  /** За что держится: потолок над головой, иначе стена сбоку. */
  _hangSide(cx = this.x, cy = this.y) {
    const hw = CFG.WORM_W >> 1;
    const x = Math.round(cx), y = Math.round(cy);
    const t = this.terrain;
    if (t.solidInRow(x - hw + INSET, x + hw - INSET, y - CFG.WORM_H)) return 'ceil';
    if (t.solidInRect(x + hw, y - CFG.WORM_H + 3, x + hw, y - 2)) return 'right';
    if (t.solidInRect(x - hw, y - CFG.WORM_H + 3, x - hw, y - 2)) return 'left';
    return this.touching(cx, cy) ? 'ceil' : null;
  }

  /**
   * Рывок по тросу к точке (ax, ay) на тверди. Летит по прямой; если корпус
   * задел выступ — скользит вдоль него, пока приближается к точке.
   * Запас пути (budget) — полтора расстояния с хвостиком: обход выступа
   * не бесконечен.
   */
  startZip(ax, ay) {
    if (!this.alive || this.ko) return;
    this.foldChute();
    const d = Math.hypot(ax - this.x, ay - this.centerY);
    this.zip = { ax, ay, budget: d * 1.6 + 40 };
    this.hang = null;
    this.grounded = false;
    this.vx = 0; this.vy = 0;
    if (Math.abs(ax - this.x) > 4) this.facing = ax >= this.x ? 1 : -1;
  }

  /**
   * Один шаг рывка длиной dist (px), внутри — по пикселю. Вынесен
   * отдельно: бот прогоняет рывок целиком «в уме» (zipEnd), и шагать он
   * должен ровно так же.
   * @returns {boolean} true — ещё летим
   */
  _zipMove(dist) {
    const z = this.zip;
    let remaining = dist;
    while (remaining > 0) {
      const step = Math.min(1, remaining);
      remaining -= step;
      const dx = z.ax - this.x, dy = z.ay - this.centerY;
      const d = Math.hypot(dx, dy);
      if (d < 3 || z.budget <= 0) return false;
      z.budget -= step;
      const nx = this.x + (dx / d) * step, ny = this.y + (dy / d) * step;
      if (this.rectClear(nx, ny)) { this.x = nx; this.y = ny; continue; }
      // Упёрлись: пробуем проскользнуть по одной оси — по той, по которой
      // до точки дальше
      const tryX = () => (Math.abs(dx) > 2 && this.rectClear(nx, this.y) ? ((this.x = nx), true) : false);
      const tryY = () => (Math.abs(dy) > 2 && this.rectClear(this.x, ny) ? ((this.y = ny), true) : false);
      const moved = Math.abs(dx) >= Math.abs(dy) ? (tryX() || tryY()) : (tryY() || tryX());
      if (!moved) return false;
    }
    return true;
  }

  /** Рывок кончился: встал на опору или повис на том, во что упёрся. */
  _endZip() {
    this.zip = null;
    this.vx = 0; this.vy = 0;
    this.fallStartY = this.y;           // рывок — не падение: урона нет
    // Впился в стену: пыль из-под крюка, глухой удар, отдача в руку
    this.squash = 0.9;
    this.scene.fx?.dust(this.x, this.centerY, 7);
    this.scene.fx?.sound('thunk');
    if (this.scene.isLocalTeam?.(this.team)) this.scene.haptic?.('hit');
    if (this.supported(this.x, this.y)) { this.grounded = true; this.hang = null; return; }
    this.hang = this._hangSide();
    this.grounded = false;
    // Повис — прицел по умолчанию не должен смотреть в камень: со стены —
    // лицом от неё, с потолка — не выше горизонта. Иначе первый же выстрел
    // рвался в лицо и сбрасывал бойца
    const s = this.scene;
    if (s.turn?.activeWorm === this && s.canPlayerAct?.()) {
      if (this.hang === 'left') this.facing = 1;
      else if (this.hang === 'right') this.facing = -1;
      else if (this.hang === 'ceil') s.aimAngle = Math.min(s.aimAngle, 0);
    }
  }

  /** Где окажется боец после рывка к точке — не двигая его самого (бот, прицел троса). */
  zipEnd(ax, ay) {
    const keep = { x: this.x, y: this.y, zip: this.zip };
    const d = Math.hypot(ax - this.x, ay - this.centerY);
    this.zip = { ax, ay, budget: d * 1.6 + 40 };
    while (this._zipMove(40)) { /* до упора */ }
    const out = { x: this.x, y: this.y, grounded: this.supported(this.x, this.y) };
    out.hang = out.grounded ? null : this._hangSide();
    this.x = keep.x; this.y = keep.y; this.zip = keep.zip;
    return out;
  }

  /**
   * Отцепиться шагом в сторону dir: с потолка — вниз с небольшим сносом,
   * со стены — отскок, если шагнул от неё, иначе просто вниз вдоль неё.
   */
  dropFromHang(dir) {
    if (!this.hang) return;
    const side = this.hang;
    this.hang = null;
    this.grounded = false;
    this.fallStartY = this.y;
    this.facing = dir;
    const away = (side === 'left' && dir > 0) || (side === 'right' && dir < 0);
    if (away) {
      this.vx = dir * CFG.JUMP_VX * 0.7;
      this.vy = CFG.JUMP_VY * 0.4;
    } else {
      this.vx = side === 'ceil' ? dir * CFG.JUMP_VX * 0.4 : 0;
      this.vy = 0;
    }
    this.squash = -0.4;
  }

  /** Отцепиться: прыжок от стены или просто вниз с потолка. */
  letGo() {
    if (!this.hang) return;
    const side = this.hang;
    this.hang = null;
    this.fallStartY = this.y;
    if (side === 'left' || side === 'right') {
      this.facing = side === 'left' ? 1 : -1;
      this.vx = this.facing * CFG.JUMP_VX;
      this.vy = CFG.JUMP_VY * 0.7;
    } else {
      this.vx = this.facing * CFG.JUMP_VX * 0.5;
      this.vy = 0;
    }
  }

  // ------------------------------------------------------------- механика

  /**
   * Кадр физики (dt — секунды игрового времени). Порядок: рывок по тросу,
   * повис, опора под ногами, скольжение по земле или полёт, вода — и в
   * конце картинка (_syncView: без браузера её подменяют заглушкой).
   */
  update(dt) {
    // Выбыл в показе чужого хода — лежит и ждёт снимка (_downInShow)
    if (!this.alive || this.down) return;

    // Заперт в пузыре: всплывает и дрейфует, пока не лопнет
    if (this.bubble) {
      this._bubbleStep(dt);
      if (this.y > CFG.DROWN_Y) this._drown();
      this._syncView();
      return;
    }

    if (this.zip) {
      if (!this._zipMove(CFG.HOOK_SPEED * dt)) this._endZip();
      if (this.y > CFG.DROWN_Y) this._drown();
      this._syncView();
      return;
    }
    if (this.hang) {
      // Стену или потолок снесли — держаться не за что, падаем
      if (this.touching()) {
        this.vx = 0; this.vy = 0;
        // Висящего вода тоже достаёт: поднялась выше — утонул
        if (this.y > CFG.DROWN_Y) this._drown();
        this._syncView();
        return;
      }
      this.hang = null;
      this.fallStartY = this.y;
    }

    if (this.grounded && !this.supported(this.x, this.y)) {
      // Под ногами взорвали землю
      this.grounded = false;
      this.fallStartY = this.y;
    }

    if (this.grounded) {
      this.vy = 0;
      // На льду (rules.groundFriction) после толчка катишься далеко
      const damp = Math.exp(-(this.scene.rules?.groundFriction ?? CFG.GROUND_FRICTION) * dt);
      this.vx *= damp;
      if (Math.abs(this.vx) < 6) this.vx = 0;
      if (this.vx !== 0) this._slideStep(dt);
    } else {
      this._airStep(dt);
    }

    if (this.y > CFG.DROWN_Y) this._drown();

    this._syncView();
  }

  /**
   * Ходьба по команде игрока или бота. Возвращает true, если сдвинулся.
   * Учитывает запас ходьбы на ход (тактика: GameScene.walkBudget): запас
   * кончился — стоит; иначе идёт не дальше остатка и списывает пройденное.
   */
  walk(dir, dt) {
    if (this.ko) return false;
    const left = this.scene.walkBudget?.(this);
    if (left == null || this.hang) return this._walk(dir, dt);
    if (left <= 0) { this.walking = false; return false; }
    const x0 = this.x;
    const r = this._walk(dir, Math.min(dt, left / CFG.WALK_SPEED));
    this.scene.spendWalk?.(Math.abs(this.x - x0));
    return r;
  }

  /** Шаги по пикселю на CFG.WALK_SPEED * dt: вверх по склону до STEP_UP, обрыв — падение. */
  _walk(dir, dt) {
    // Висит на потолке или стене — шаг отцепляет: не застревать вниз головой
    if (this.alive && this.hang) { this.dropFromHang(dir); return true; }
    if (!this.alive || !this.grounded) return false;
    this.facing = dir;
    this.walking = true;

    let remaining = CFG.WALK_SPEED * dt;
    let moved = false;

    while (remaining > 0) {
      const step = Math.min(1, remaining);
      remaining -= step;
      const nx = this.x + dir * step;

      // Куда встанут ноги: на самую высокую твердь под новой позицией
      const ny = this.footYAt(nx, this.y);

      // Опоры в пределах шага нет — это обрыв, шагаем и падаем
      if (ny === null) {
        this.x = nx;
        this.grounded = false;
        this.fallStartY = this.y;
        return true;
      }

      // Туловище упирается — стена. Подъём выше STEP_UP сюда же и попадает:
      // ноги встали бы внутрь склона, и он пересёк бы корпус.
      if (!this.bodyClear(nx, ny)) break;

      this.x = nx;
      this.y = ny;
      moved = true;
      // Звук шага не на каждый пиксель: движок сам глушит частые повторы,
      // но лишние вызовы всё равно ни к чему
      if ((this._stepPhase = (this._stepPhase ?? 0) + step) > 14) {
        this._stepPhase = 0;
        this.scene.fx?.sound('step');
      }
    }

    // Уперлись — стоим, а не перебираем ногами на месте
    if (!moved) this.walking = false;
    return moved;
  }

  /** Прыжок вперёд-вверх (CFG.JUMP_VX/JUMP_VY); висящего — отцепляет. */
  jump(dir = this.facing) {
    if (!this.alive || this.ko) return;
    if (this.hang) { this.scene.fx?.sound('jump'); this.letGo(); return; }
    if (!this.grounded) return;
    this.scene.fx?.sound('jump');
    this.squash = -0.7;                  // вытянулся в прыжке
    this.grounded = false;
    this.fallStartY = this.y;
    this.vy = CFG.JUMP_VY;
    this.vx = dir * CFG.JUMP_VX;
    this.jumping = true;
  }

  /**
   * Бросок батутом: скорость задаётся целиком, падение считается от старта.
   * applyImpulse(0, 0) — не толчок, а «оторвать»: снимает с троса, стены и
   * земли (под щитом импульс умножается, но ноль остаётся нулём).
   */
  launch(vx, vy) {
    if (!this.alive) return;
    this.applyImpulse(0, 0);
    this.fallStartY = this.y;
    this.vx = vx;
    this.vy = vy;
    this.squash = -0.9;
    if (vx) this.facing = vx > 0 ? 1 : -1;
  }

  /**
   * Пузырь (BubbleWeapon): заперт — всплывает со скоростью rise, по ветру
   * дрейфует (wind × drift), через time с или о потолок лопается
   * (popBubble), и боец падает с той высоты. Урон за поимку — damage.
   * Пока в пузыре, ход ждёт (settled).
   */
  trapBubble(cfg, owner = null) {
    if (!this.alive || this.down) return;
    this.applyImpulse(0, 0);
    this.foldChute();
    this.bubble = { t: 0, time: cfg.time ?? 2.4, rise: cfg.rise ?? 100, drift: cfg.drift ?? 0.4 };
    this.vx = 0;
    this.vy = -30;
    this.squash = -0.6;
    this.scene.fx?.flare(this.x, this.centerY, 'bubble', 1);
    if (cfg.damage) this.damage(cfg.damage, 'пузырь');
  }

  /** Шаг в пузыре: скорость — к всплытию и сносу ветром; упёрся — лопнул. */
  _bubbleStep(dt) {
    const b = this.bubble;
    b.t += dt;
    const wind = this.scene.wind ?? 0;
    const tvx = Math.max(-110, Math.min(110, wind * b.drift));
    const a = 1 - Math.exp(-3 * dt);
    this.vx += (tvx - this.vx) * a;
    this.vy += (-b.rise - this.vy) * a;
    const dx = this.vx * dt, dy = this.vy * dt;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
    for (let i = 0; i < steps; i++) {
      const nx = this.x + dx / steps, ny = this.y + dy / steps;
      if (!this.rectClear(nx, ny)) { this.popBubble(); return; }
      this.x = nx; this.y = ny;
    }
    this.grounded = false;
    this.fallStartY = this.y;
    if (b.t >= b.time || this.y < 40) this.popBubble();
  }

  /** Пузырь лопнул: боец падает отсюда (урон от падения — с этой высоты). */
  popBubble() {
    if (!this.bubble) return;
    this.bubble = null;
    this.vy = 0;
    this.vx *= 0.5;
    this.grounded = false;
    this.fallStartY = this.y;
    this.squash = 0.5;
    this.scene.fx?.flare(this.x, this.centerY, 'pop', 1);
  }

  /** Импульс от взрыва (px/с, прибавляется к скорости). Срывает с троса и стены. */
  applyImpulse(ix, iy) {
    if (!this.alive) return;
    // «Пати на босса»: из клетки не вытолкнуть — её ломают
    if (this.scene.raid && this.scene._raidCage(this)) return;
    // Взрыв или удар лопает пузырь
    if (this.bubble) this.popBubble();
    // Окопался — почти не сдвинуть
    if (this.guard) { ix *= 0.3; iy *= 0.3; }
    if (this.grounded || this.hang || this.zip) this.fallStartY = this.y;
    // Взрыв срывает со стены и обрывает рывок
    this.hang = null;
    this.zip = null;
    this.grounded = false;
    this.jumping = false;
    this.vx += ix;
    this.vy += iy;
  }

  /** Скольжение по земле после несильного толчка. */
  _slideStep(dt) {
    const dir = Math.sign(this.vx);
    let remaining = Math.abs(this.vx) * dt;
    while (remaining > 0) {
      const step = Math.min(1, remaining);
      remaining -= step;
      const nx = this.x + dir * step;
      let done = false;
      for (let dy = 0; dy >= -CFG.STEP_UP; dy--) {
        const ny = this.y + dy;
        if (this.rectClear(nx, ny) && this.supported(nx, ny)) {
          this.x = nx; this.y = ny; done = true; break;
        }
      }
      if (done) continue;
      if (this.rectClear(nx, this.y)) {
        this.x = nx;
        this.grounded = false;
        this.fallStartY = this.y;
        return;
      }
      this.vx = 0;
      break;
    }
  }

  /** Полёт: те же мелкие подшаги (CFG.SUBSTEPS), что и у снаряда, внутри — по пикселю. */
  _airStep(dt) {
    const sdt = dt / CFG.SUBSTEPS;
    for (let i = 0; i < CFG.SUBSTEPS && this.alive && !this.grounded; i++) {
      this.vy += CFG.GRAVITY * sdt;
      // Парашют держит скорость спуска, вбок не сносит
      if (this.parachuting) { this.vy = Math.min(this.vy, CFG.CHUTE_SPEED); this.vx = 0; }
      this.vx *= Math.exp(-CFG.AIR_FRICTION * sdt);

      const dx = this.vx * sdt;
      const dy = this.vy * sdt;
      const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
      const stepX = dx / steps;
      const stepY = dy / steps;

      for (let s = 0; s < steps; s++) {
        // Горизонталь
        const nx = this.x + stepX;
        if (this.rectClear(nx, this.y)) {
          this.x = nx;
        } else {
          // Пробуем перешагнуть выступ, иначе гасим горизонтальную скорость
          let slid = false;
          for (let dyy = -1; dyy >= -CFG.STEP_UP; dyy--) {
            if (this.rectClear(nx, this.y + dyy)) {
              this.x = nx; this.y += dyy; slid = true; break;
            }
          }
          // Свой прыжок на подъёме прижимается к стенке и перелезает через
          // невысокое препятствие, а не отлетает назад; от взрыва — отскок
          if (!slid && !(this.jumping && this.vy < 0)) this.vx *= -0.25;
        }

        // Вертикаль
        const ny = this.y + stepY;
        if (this.rectClear(this.x, ny)) {
          this.y = ny;
        } else if (stepY > 0) {
          this._land();
          break;
        } else {
          this.vy = 0;
          break;
        }
      }
    }
  }

  /** Приземление: гасим скорость (rules.landKeep), урон за высоту падения. */
  _land() {
    this.grounded = true;
    this.jumping = false;
    const drop = this.y - this.fallStartY;
    this.vy = 0;
    this.vx *= this.scene.rules?.landKeep ?? 0.3;
    if (this.parachuting) { this.foldChute(); this.fallStartY = this.y; return; }
    if (drop > 26) {
      this.squash = Math.min(1, 0.4 + drop / 260);
      this.scene.fx?.dust(this.x, this.y, drop > 90 ? 9 : 5);
    }
    if (drop > CFG.FALL_SAFE) {
      const dmg = Math.min(CFG.FALL_DMG_MAX, (drop - CFG.FALL_SAFE) * CFG.FALL_DMG_PER_PX);
      this.damage(Math.round(dmg), 'падение');
    }
  }

  /** Ниже CFG.DROWN_Y — утонул: мимо урона, сразу kill (в показе чужого хода — _downInShow). */
  _drown() {
    if (this.scene.replaying) {
      if (this.down) return;
      this.scene.fx?.splash(this.x, CFG.WATER_Y, 1.35);
      this._downInShow('утонул');
      return;
    }
    this.scene.fx.splash(this.x, CFG.WATER_Y, 1.35);
    this.health = 0;
    this.kill('утонул');
  }

  /**
   * Урон (hp). cause — машинный ключ причины (см. шапку файла). Под щитом
   * (guard) вдвое меньше, в обучении свой боец неуязвим. Довёл до нуля —
   * kill(cause).
   */
  damage(amount, cause = '') {
    // down — уже выбыл в показе чужого хода (_downInShow): у ходившего он мёртв
    if (!this.alive || this.down || amount <= 0) return;
    // В обучении своего бойца не ранит: проиграть урок собственным взрывом
    // нельзя — «Поражение» на первой минуте игры закрывало вкладку
    if (this.scene.match?.tutorial && this.team === this.scene.myTeamIndex) return;
    // Окопался — вдвое меньше (вода топит мимо урона, через kill)
    if (this.guard && cause !== 'вуду') amount = Math.ceil(amount / 2);
    // «Пати на босса»: друг не ранит, сбитому урона нет (game/raid.js)
    if (this.scene.raid) {
      amount = this.scene._raidHurt(this, amount, cause);
      if (amount <= 0) return;
    }
    amount = this._fateDamage(amount);
    this.health = Math.max(0, this.health - amount);
    // Показ чужого хода: урон по-настоящему, но гибель — только по снимку
    // (kill необратим, а снимок мёртвого не воскрешает): _downInShow ниже
    const downInShow = this.health <= 0 && this.scene.replaying;
    if (downInShow) this.health = 1;
    // Пару секунд лицо помнит, что было больно; после падения — кружится голова
    this.hurtPose = cause === 'падение' ? 'worm_dizzy' : 'worm_hurt';
    this.hurtUntil = this.scene.time.now + 1300;
    this.flashUntil = this.scene.time.now + 110;     // белая вспышка: «попали»
    this.squash = 0.8;
    this.scene.fx.damageNumber(this.x, this.centerY - 10, amount);
    if (this.guard) this.scene.fx.flare(this.x, this.centerY, 'guard', 1);
    // Сцене — для достижений: кого задел выстрел, досталось ли своим
    this.scene.onWormHurt?.(this, amount, cause);
    if (downInShow) this._downInShow(cause || 'взрыв');
    if (this.health <= 0) this.kill(cause);
  }

  /**
   * Повтор пересчётом (без записи кадрами) расходится с настоящим ходом на
   * пару hp: погибший вставал с 1 hp и пропадал уже по снимку, «ни за что».
   * Итог хода известен (scene.showFate, net/duel.js _show): кто погиб, того
   * добивает удар, после которого осталось бы не больше FATE_SLACK; кто
   * уцелел — не падает. Только вид: здоровье и гибель ставит снимок.
   */
  _fateDamage(amount) {
    const fate = this.scene.replaying && !this.scene.raid && this.scene.showFate?.[this.scene.worms.indexOf(this)];
    if (!fate) return amount;
    const left = this.health - amount;
    if (!fate.alive) return left > 0 && left <= FATE_SLACK ? this.health : amount;
    return left <= 0 ? Math.max(0, this.health - Math.max(1, fate.hp)) : amount;
  }

  heal(amount) {
    if (!this.alive) return;
    if (this.ko) { this.scene._raidHeal(this); return; }
    this.health = Math.min(CFG.MAX_HEALTH, this.health + amount);
  }

  /**
   * Гибель — необратимо (см. шапку). Сначала сцене (onWormDied: выбывание,
   * конец хода), потом картинка: призрак или надгробие (_dieView).
   */
  kill(cause = '') {
    this.foldChute();
    if (!this.alive) return;
    // «Пати на босса»: вместо гибели — сбит и ждёт друга
    if (this.scene.raid && this.scene._raidCatch(this, cause)) return;
    this.zip = null;
    this.hang = null;
    this.bubble = null;
    this._dropGear();
    this.alive = false;
    this.health = 0;
    this.scene.onWormDied(this, cause);
    this._dieView();
  }

  /**
   * Выбыл в показе чужого хода (смертельный урон, вода): у ходившего в этот
   * миг сработал kill — здесь то же на вид (GameScene.onWormDown: взрыв,
   * воронка под точкой отката, выкрик; _downView: призрак, тает), но боец
   * жив: down — физика и мишени его не видят, doomed — причина для
   * kill(doomed), когда снимок подтвердит гибель (protocol.applyState).
   * quiet — показ по записи (net/trackPlay.js): взрыв, воронка и выкрик
   * гибели уже в записи событиями, здесь — только вид бойца.
   */
  _downInShow(cause, { quiet = false } = {}) {
    if (this.down) return;
    this.down = true;
    this.doomed = cause;
    this.zip = null;
    this.hang = null;
    this.bubble = null;
    this.vx = 0; this.vy = 0;
    this.foldChute();
    if (!quiet) this.scene.onWormDown?.(this, cause);
    this._downView();
  }

  /** Успокоился ли боец: разбор хода ждёт, пока встанут все. Висящий — спокоен. */
  get settled() {
    if (this.alive && !this.down && this.bubble) return false;
    if (!this.alive || this.hang || this.down) return true;
    return !this.zip && this.grounded && Math.abs(this.vx) < 4;
  }
}

mixin(Worm, WormView);
