import { CFG } from '../config.js';
import { WEAPONS } from '../weapons/index.js';
import { ClusterWeapon } from '../weapons/Weapon.js';
import { LUNGE } from '../weapons/instant.js';
import { BOT_LEVELS, MOVE_WEAPONS, kindOf } from './levels.js';
import { positionMethods } from './position.js';
import { solverMethods } from './solvers.js';
import { scoringMethods, SCORE } from './scoring.js';
import { specialMethods } from './special.js';
import { styleMethods } from './styles.js';
import { raidMethods } from './raid.js';
import { proMethods } from './pro.js';
import { mixin } from '../core/mixin.js';

export { BOT_LEVELS };

/**
 * Бот.
 *
 * Ход бота выглядит как ход человека: он поворачивается к цели, поднимает
 * ствол, набирает силу и стреляет — теми же методами сцены, что и игрок.
 * Отдельного «читерского» пути в игру у него нет: он не двигает снаряд
 * руками и не знает, где окажется взрыв, — только считает.
 *
 * Как выбирается выстрел:
 *   1. цель — живой чужой боец, ближние и раненые ценнее;
 *   2. по сетке углов и сил гоняется настоящая траектория (ballistics.js),
 *      каждая оценивается по тому, куда снаряд реально прилетел;
 *   3. лучший вариант уточняется мелким шагом вокруг найденного;
 *   4. к нему добавляется промах по уровню сложности — иначе снайпер
 *      попадал бы всегда, и играть было бы не с кем.
 *
 * Уровни различаются не «читом», а точностью и терпением: слабый бот
 * перебирает грубее, ошибается сильнее и знает меньше стволов.
 *
 * Ствол. Выстрел оценивается не расстоянием до цели, а ожидаемым уроном:
 * сколько снимет у чужих (с добиванием), сколько у своих, во что обойдётся
 * патрон. Базука бесконечна и бесплатна, остальное — по редкости, поэтому
 * редкий ствол идёт в ход, только если он заметно лучше: граната и
 * кассета — за бугор и в яму, дробовик и бита — вплотную, самонаводка и
 * бумеранг — за угол, авиаудар — по открытому сверху, мина и динамит — к
 * кучке врагов. Каждый ствол просчитывается своей физикой (simulateFlight).
 * Оружие «со своим лицом» — тоже по делу, а не подряд: призрак и бур — когда
 * цель за землёй или под перекрытием, цепная молния — по кучке, кукла вуду —
 * когда свой боец слаб, а враг здоров, ледышка — когда своим грозит
 * добивание, магнит — у глубокой воды, лазер — через тонкую стенку или
 * рикошетом (оценки — special.js; что бот не берёт вовсе и почему — levels.js).
 * Слабые уровни видят не все стволы и выбирают с шумом: новичок знает
 * только базуку и гранату и о гранате вспоминает от случая к случаю —
 * дробовик бьёт лучом без всякой баллистики, и с ним «Пристрелка» стала бы
 * заметно злее.
 *
 * Позиция. Если с места хорошего выстрела нет (цель за холмом, ствол
 * упирается в склон), боец и снайпер прикидывают пару точек в шаге-двух
 * по обе стороны — ровно тех, куда можно дойти ногами, не падая с обрыва
 * и не заходя в воду, — и, если оттуда выстрел заметно лучше, сначала
 * идут туда, а потом заново целятся уже с нового места. Новичок стоит.
 *
 * Крюк. Там, где он есть, к точкам «дойти ногами» добавляются точки «куда
 * подтянет трос»: бот пускает лучи по кругу, для каждого зацепа считает,
 * где окажется после рывка (тем же шагом, каким летит боец), и оценивает
 * выстрел оттуда. Трос тратится, только если с новой точки заметно лучше.
 * Не достать ниоткуда, а телепорт есть — бот переносится туда, откуда
 * следующим ходом будет хороший выстрел.
 *
 * УСТРОЙСТВО. Класс Bot собран из групп методов (все — на Bot.prototype):
 *   Bot.js       — ход по фазам (update и _think/_walk/_zip/_aim/_charge/
 *                  _giveUp), план хода (decide), выбор цели и ствола,
 *                  промах по уровню (withError), случайности хода (mind);
 *   levels.js    — BOT_LEVELS, цена патрона, kindOf (как обращаться со стволом);
 *   position.js  — куда дойти ногами и подтянуться тросом;
 *   solvers.js   — лучший выстрел одним стволом по одной цели (solve*);
 *   scoring.js   — оценка исхода полёта (score*), шкала SCORE;
 *   styles.js    — характер соперника: любимые стволы, укрытие после
 *                  выстрела, «Окопаться» (только обычный бой и дуэли);
 *   special.js   — оружие со своим лицом: лучи цепной молнии, вуду и лазера,
 *                  оценки пчёл, магнита, газа, ледышки и маяка;
 *   pro.js       — «Профи»: свой поиск хода и расчёт отброса.
 *
 * РАЗДУМЬЕ ПО КУСОЧКАМ. Полный перебор на слабом телефоне — до секунды, и
 * игра замирала перед ходом бота. Поэтому decideSteps, bestShotSteps и
 * bestAgainstSteps — генераторы: в бою _decide крутит их по несколько
 * миллисекунд за кадр (фаза plan), начиная сразу, а не после паузы.
 * decide, bestShot и bestAgainst докручивают их разом — так зовут
 * симуляция, тесты и перемотка. Порядок вызовов turnRng тот же.
 *
 * КТО ЗОВЁТ. GameScene создаёт Bot(scene, level, style) на команду бота и каждый
 * кадр его хода зовёт update(realDt, dt); в начале хода — reset().
 * net/duel.js _botTurn — так же для хода соперника-бота в дуэли (его
 * команды пишутся как ход человека). Снаружи читают и зовут как API:
 * tests/single.mjs — solve(shooter, target, 0); tools/sim/agent.js —
 * наследник SimBot переопределяет bestShot, зовёт targetScore,
 * weaponChoices, solve, читает phase и level, оборачивает
 * Bot.prototype.decide; tools/sim/bench-bot.mjs — decide, noHook, noWalk;
 * tools/ads/* — solve. Имена методов и полей не менять; новые методы — на
 * prototype (не стрелками в конструкторе), иначе подмены перестанут работать.
 *
 * ЧТО НУЖНО ОТ СЦЕНЫ: turn.{activeWorm, weaponIndex, setWeaponIndex, ammoOf,
 * shotsLeft, state, retreating, weapon, endTurn, turnNumber}; aimAngle,
 * charging, charge, beginCharge(), releaseCharge(), projectiles; tryHook,
 * canHook, hookAnchor, hooksLeft; rules.flood, tactics, wind, worms;
 * terrain.{raycast, surfaceYAt, solidAt, solid, width, height}; turnRng.
 * От бойца — x, y, centerY, team, health, guard, alive, grounded, zip,
 * facing, walk, footYAt, bodyClear, supported, zipEnd, containsPoint.
 *
 * ИНВАРИАНТЫ.
 *   • Порядок и число вызовов scene.turnRng: mind() тянет лениво, по одному
 *     на ствол в порядке weaponChoices; withError — угол, потом сила. От
 *     этого зависят воспроизводимые симуляции (docs/ascent-curve.md,
 *     docs/sim-report.md) — изменил порядок, перемеряй.
 *   • Шкала оценки — в scoring.js; пороги здесь (12, 14, 30, 40, 60, 110,
 *     150, here·0.6−10) рассчитаны на неё.
 *   • weaponChoices ставит бесконечные стволы (startAmmo === null —
 *     «базука») первыми: worthTrying отсекает остальное по её оценке.
 *   • CFG.WATER_Y / DROWN_Y читаются живыми: потоп двигает их по ходу боя.
 *
 * ИЗВЕСТНЫЕ ПРОБЛЕМЫ (оставлены нарочно — исправление меняет выбор бота и
 * замеры docs/ascent-curve.md):
 *   • Бот тянет из scene.turnRng — того же потока, что разлёт кассеты и
 *     ящики. При повторе хода бота в дуэли из команд (бота там нет) бомблеты
 *     ложатся иначе, пока снимок не выровняет. Исправление — свой поток
 *     бота (subRng от зерна и номера хода).
 *   • Монстров бот не видит: foes() — только бойцы (SimBot добавляет их сам);
 *     исключение — «История»: бот на стороне игрока видит и монстров
 *     (scene.storyMonsterFoes). Союзы команд (scene.allied) — там же, isOwn.
 */

/** Сколько миллисекунд кадра отдать раздумью: пока идёт пауза и когда уже пора ходить. */
const THINK_MS = 6;
const LATE_MS = 12;
/** Докрутить генератор до конца. */
const drain = (steps) => { for (;;) { const r = steps.next(); if (r.done) return r.value; } };

export class Bot {
  /** style — характер (ai/styles.js styleFor); null — прежний ровный бот кампаний и симуляций. */
  constructor(scene, level = 'fighter', style = null) {
    this.scene = scene;
    this.level = BOT_LEVELS[level] ?? BOT_LEVELS.fighter;
    this.style = this.level.passive ? null : this.level.style ?? style;
    this.lastShot = null;     // чем стрелял в прошлый ход (styles.js fondness)
    this.reset();
  }

  /** Начало хода: чистый план, трос и ноги снова разрешены, случайности — заново. */
  reset() {
    this.plan = null;
    this.phase = 'idle';
    this.timer = 0;
    this.noHook = false;
    this.noWalk = false;
    this.lastX = 0;           // где стоял кадр назад (фаза walk)
    this.stuck = 0;           // сколько секунд не сдвинулся с места (фаза walk)
    this._mind = null;
    this.job = null;          // идущее раздумье (_decide)
    this.grid = null;         // грубая сетка решателя на время прикидки (pro.js)
    this.whim = null;         // захотелось ли любимого ствола (styles.js fondness)
    this.errands = 0;         // сколько раз за ход уже ходил выручать (raid.js)
    this.leaving = 0;         // сколько раз выбирал, куда отойти (pro.js proLeave)
    this.looking = null;      // выбирает прямо сейчас (генератор proLook)
    this.coverTo = null;      // куда отойти после выстрела (styles.js wantsCover); null — стоять
  }

  // ------------------------------------------------------------ ход по фазам

  /**
   * Ход бота по шагам, чтобы он не «телепортировал» выстрел: сначала пауза
   * на раздумье, потом видимый доворот прицела, потом сам выстрел.
   *
   * Фазы (строки читает tools/sim/agent.js): idle → think → (walk | zip)* →
   * aim → charge → done; give-up — стрелять некуда, ход отдаётся; plan —
   * раздумье по кусочкам (_decide), вместо think и после walk и zip.
   *
   * dt — системные часы (пауза, доворот, заряд), walkDt — игровые: ноги
   * идут той же физикой, что у игрока, и на медленном телефоне не бегут.
   */
  update(dt, walkDt = dt) {
    const worm = this.scene.turn.activeWorm;
    if (!worm || !worm.alive) return;
    if (this.scene.canAct?.() === false) return;

    this.frameDt = dt;
    this.timer += dt;

    switch (this.phase) {
      case 'idle':
        this.phase = 'think';
        this.timer = 0;
        if (this._sliced() && !this.level.passive) this._decideMove(worm, CFG.BOT_THINK);
        break;
      case 'plan': this._tickPlan(worm); break;
      case 'think': this._think(worm); break;
      case 'walk': this._walk(worm, dt, walkDt); break;
      case 'zip': this._zip(worm); break;
      case 'aim': this._aim(dt); break;
      case 'charge': this._charge(worm); break;
      case 'give-up': this._giveUp(); break;
      case 'done': this._afterShot(worm, walkDt); break;
      default: break;
    }
  }

  /** Подумали — решаем: трос, ноги или сразу целиться. */
  _think(worm) {
    if (this.timer < CFG.BOT_THINK) return;
    if (this.level.passive) { this._toGiveUp(); return; }
    this._decideMove(worm, 0);
  }

  /** Главное решение хода: трос, ноги или сразу целиться. wait — сколько секунд делать вид, что думает. */
  _decideMove(worm, wait) {
    this._decide(worm, { allowMove: this.level.moves }, () => {
      if (!this.plan) { this._toGiveUp(); return; }
      if (this.plan.hookTo) { this._startHook(); return; }
      // Ранен, а выстрел в никуда — осторожный лучше окопается
      if (this.plan.miss && this.style && worm.health <= this.style.dig && this.canDigIn()
        && !(this.scene.battleAffix?.danger(worm.x, worm.y) > 0)) { this._toGiveUp(); return; }
      if (this.plan.moveTo != null) { this._startWalk(worm); return; }
      this._toAim(worm);
    }, wait);
  }

  _startWalk(worm) {
    this.phase = 'walk';
    this.timer = 0;
    this.lastX = worm.x;
    this.stuck = 0;
  }

  /**
   * По кусочкам — только вживую: симуляция подменяет decide, перемотка не ждёт
   * кадров. «Профи» думает секундами — он и в перемотке по кусочкам: разом экран бы замер.
   */
  _sliced() {
    return this.decide === plainDecide && this.bestShot === plainBestShot && (!this.scene._turbo || Boolean(this.level.pro));
  }

  /**
   * Решить (plan) и продолжить then. Вживую — фаза plan: по THINK_MS за
   * кадр, и then — не раньше, чем через wait секунд от начала фазы.
   */
  _decide(worm, opts, then, wait = 0) {
    if (!this._sliced()) { this.plan = this.decide(worm, opts); then(); return; }
    this.job = { opts, then, wait, x: worm.x, y: worm.y, steps: this.decideSteps(worm, opts), at: null, done: false };
    this.phase = 'plan';
    this.timer = 0;
  }

  _tickPlan(worm) {
    const job = this.job;
    if (!job) { this._toGiveUp(); return; }
    // Боец сдвинулся (осыпалась земля) — думать заново
    if (worm.x !== job.x || worm.y !== job.y) {
      Object.assign(job, { x: worm.x, y: worm.y, steps: this.decideSteps(worm, job.opts), at: null, done: false });
    }
    if (!job.done) {
      const until = performance.now() + (this.timer < job.wait ? THINK_MS : LATE_MS);
      // Прикидка ставит бойца в чужие точки: на кадр он возвращается к себе
      if (job.at) { worm.x = job.at.x; worm.y = job.at.y; }
      try {
        do {
          const r = job.steps.next();
          if (r.done) { job.done = true; this.plan = r.value; }
        } while (!job.done && performance.now() < until);
      } finally {
        job.at = { x: worm.x, y: worm.y };
        worm.x = job.x;
        worm.y = job.y;
      }
    }
    if (!job.done || this.timer < job.wait) return;
    this.job = null;
    job.then();
  }

  /**
   * Идём ногами, как игрок: теми же шагами по склону. Дошли, упёрлись
   * или идём слишком долго — целимся заново уже с того места, где стоим.
   */
  _walk(worm, dt, walkDt) {
    const dx = this.plan.moveTo - worm.x;
    const moved = Math.abs(worm.x - this.lastX);
    this.lastX = worm.x;
    this.stuck = moved < 0.2 ? this.stuck + dt : 0;
    if (Math.abs(dx) <= 3 || this.stuck > 0.5 || this.timer > 3.5 || !worm.grounded) {
      if (!worm.grounded && this.timer < 4.5) return;     // докатимся — тогда целимся
      this._decide(worm, { allowMove: false }, () => {
        if (!this.plan) { this._toGiveUp(); return; }
        // Пока шли, подошла вода: план — только трос наверх (без ствола),
        // целиться им нечем. Пускаем трос, как из раздумья
        if (this.plan.hookTo) { this._startHook(); return; }
        if (this.plan.errand) { this._startWalk(worm); return; }    // ещё не дошли до друга (raid.js)
        this._toAim(worm);
      });
      return;
    }
    const dir = dx > 0 ? 1 : -1;
    const hop = this.plan.jumpAt?.[0];      // через яму — прыжком (raid.js)
    if (hop !== undefined && (hop - worm.x) * dir <= 1) {
      this.plan.jumpAt = this.plan.jumpAt.slice(1);
      worm.jump(dir);
      return;
    }
    worm.walk(dir, walkDt);
  }

  /** Летим по тросу; долетели — короткая пауза и целимся с нового места. */
  _zip(worm) {
    if (worm.zip || this.timer < 0.35) return;
    const scene = this.scene;
    // Крюки ещё есть — можно подтянуться и второй раз, ногами уже не идём
    this.noWalk = !scene.raid;       // к лежащему другу последние шаги — ногами
    this._decide(worm, { allowMove: scene.hooksLeft > 0 }, () => {
      if (!this.plan) { this._toGiveUp(); return; }
      if (this.plan.moveTo != null) { this._startWalk(worm); return; }
      if (!this.plan.hookTo) { this._toAim(worm); return; }
      const ok = scene.tryHook(this.plan.hookTo.x, this.plan.hookTo.y);
      if (ok) { this.phase = 'zip'; this.timer = 0; return; }
      // Не зацепился — трос больше не пробуем: иначе у воды decide снова
      // вернул бы план «только трос», а целиться им нечем
      this.noHook = true;
      this._decide(worm, { allowMove: false }, () => {
        if (!this.plan) this._toGiveUp();
        else if (this.plan.errand) this._startWalk(worm);
        else this._toAim(worm);
      });
    });
  }

  /** Доводим ствол с той же скоростью, с какой это делает игрок. */
  _aim(dt) {
    const scene = this.scene;
    const diff = this.plan.angle - scene.aimAngle;
    const step = CFG.AIM_ANGLE_RATE * dt;
    if (Math.abs(diff) <= step) {
      scene.aimAngle = this.plan.angle;
      this.phase = 'charge';
      this.timer = 0;
    } else {
      scene.aimAngle += Math.sign(diff) * step;
    }
  }

  /** Заряд копится видимо, как у игрока на удержании кнопки. */
  _charge(worm) {
    const scene = this.scene;
    if (this.plan.power >= 1 && scene.charging
      && scene.charge + Math.min(this.frameDt, CFG.CHARGE_MAX_DT) / CFG.CHARGE_TIME >= 1) {
      // _tickCharge срабатывает после Bot.update; иначе он выпустит
      // полный заряд сам, и бот не поставит рассчитанный тап снаряду.
      scene.charge = 1;
    }
    if (!scene.charging) scene.beginCharge();
    if (scene.charge >= this.plan.power) {
      // Сила копится кадрами и проскакивает нужную на процент-другой; профи отпускает ровно
      if (this.level.pro) scene.charge = this.plan.power;
      scene.releaseCharge();
      // Сплит-ракета и граната: «тап» в нужный момент полёта — тем же
      // полем, каким делит ракету соперник по сети (граната на тап рвётся)
      if (this.plan.splitAt != null) {
        const p = scene.projectiles.find((x) => x.alive && (x.weapon.projectile.split || x.weapon.projectile.tapBoom)
          && x.owner === worm);
        if (p) { p.splitAt = this.plan.splitAt; p.splitSend = true; }
      }
      this.phase = 'done';
      this.timer = 0;
    }
  }

  /** Стрелять некуда — не зависаем: окапываемся (если есть характер) или отдаём ход. */
  _giveUp() {
    if (this.timer <= 0.6) return;
    this.plan = null;
    this.phase = 'done';
    if (!this._digIn()) this.scene.turn.endTurn();
  }

  _toGiveUp() {
    this.phase = 'give-up';
    this.timer = 0;
  }

  /**
   * Пустить трос по плану тем же вызовом, что и игрок тапом. Не зацепился —
   * назад к раздумью, уже без троса: выстрелим с места, как умеем.
   */
  _startHook() {
    const ok = this.scene.tryHook(this.plan.hookTo.x, this.plan.hookTo.y);
    this.phase = ok ? 'zip' : 'think';
    this.timer = ok ? 0 : CFG.BOT_THINK;
    if (!ok) this.noHook = true;
  }

  /** Повернуться, взять ствол плана и перейти к доводке прицела. */
  _toAim(worm) {
    worm.facing = this.plan.facing;
    // Ствол уже в руках — не перевыбираем: выбор заново взводит выстрелы
    // хода, и второй выстрел дробовика превращался бы в третий
    if (this.scene.turn.weaponIndex !== this.plan.weapon) this.scene.turn.setWeaponIndex(this.plan.weapon);
    this.lastShot = WEAPONS[this.plan.weapon].id;
    this.phase = 'aim';
    this.timer = 0;
  }

  /**
   * Ход после выстрела ещё не кончился: от динамита надо уйти, у
   * дробовика остался второй выстрел.
   */
  _afterShot(worm, walkDt) {
    const turn = this.scene.turn;
    if (turn.state !== 'aim' || !this.plan) return;
    if (turn.retreating) {
      if (turn.retreated && this.level.pro) { if (!this.proLeave(worm, walkDt)) turn.endTurn(); return; }
      // Отход после обычного выстрела (retreated): куда — уже решил wantsCover
      const to = turn.retreated ? this.coverTo : this.plan.retreatTo;
      if (to != null && Math.abs(to - worm.x) > 3) { if (worm.grounded) worm.walk(to > worm.x ? 1 : -1, walkDt); }
      else if (turn.retreated && worm.grounded) turn.endTurn();
      return;
    }
    if (turn.shotsLeft > 0 && turn.weapon.instant && this.timer > 0.45) {
      const shot = this.secondShot(worm);
      if (!shot) { turn.endTurn(); return; }
      this.plan = this.withError(shot);
      this._toAim(worm);
    }
  }

  /** Второй выстрел дробовика: по тому, кто ближе и ещё жив. */
  secondShot(worm) {
    const wi = this.scene.turn.weaponIndex;
    let best = null;
    for (const t of this.foes(worm).slice(0, 2)) {
      const shot = this.solve(worm, t, wi);
      if (shot && shot.score < 60 && (!best || shot.score < best.score)) best = shot;
    }
    return best;
  }

  // ------------------------------------------------------------- план хода

  /**
   * План хода: откуда и чем стрелять. allowMove — можно ли сначала дойти
   * или подтянуться (уровень с moves, и только из think/zip).
   *
   * Бывает план «только трос» — { hookTo } без ствола: спасение от воды и
   * «подобраться ближе». Его понимают _think, _walk и _zip; в _toAim он
   * попадать не должен.
   *
   * На время прикидки боец стоит в чужих точках (worm.x/y), потом
   * возвращается на место — см. «Известные проблемы» в шапке.
   * @returns {{angle:number, power:number, facing:number, weapon:number,
   *            moveTo?:number, hookTo?:object, retreatTo?:number, splitAt?:number}
   *           |{hookTo:object}|null}
   */
  decide(worm, opts = {}) { return drain(this.decideSteps(worm, opts)); }

  /** То же по шагам: yield — где можно прерваться до следующего кадра. */
  * decideSteps(worm, { allowMove = false } = {}) {
    // «Пати на босса»: сперва выручить друга и уйти с метки, потом стрелять
    const errand = this.raidErrand(worm);
    if (errand) return errand;
    if (this.level.pro) {
      const plan = yield* this.proSteps(worm, allowMove);
      if (plan) return plan;
    }
    // Вода подходит к ногам — сперва наверх, стрелять потом
    const flood = this.scene.rules?.flood;
    const drowning = !!flood && this.floodNear() && worm.y > CFG.WATER_Y - flood.step * 2 - 40;
    if (drowning && !this.noHook && this.scene.hooksLeft > 0 && this.scene.canHook?.()) {
      // Из-под плиты прямо вверх не уйти — лучи пускаем по всему кругу
      let up = null;
      for (const h of this.hookSpots(worm, true)) {
        if (h.end.y < worm.y - 30 && (!up || h.end.y < up.end.y)) up = h;
      }
      if (up) return { hookTo: up.anchor };
    }
    const here = yield* this._shotSteps(worm);
    // Аффикс боя: метка удара под ногами — плохо, источник рядом — хорошо
    // (entities/BattleAffix.danger); оценка места прибавляется к оценке выстрела
    // («Пати на босса»: уходить с кнопки или от друга ради выстрела — тоже)
    const risk = (x, y) => (this.scene.battleAffix?.danger(x, y) ?? 0) + (this.scene.raid ? this.scene._raidCost(worm, x, y) * 0.5 : 0);
    const hereRisk = risk(worm.x, worm.y);
    const hs = here ? here.score + hereRisk : Infinity;
    const rush = allowMove ? this.rushWeapons(worm, here) : null;
    if (!allowMove || (here && hs < 30 && !rush)) return this.withError(here);

    // С места плохо: прикидываем пару точек рядом, куда можно дойти ногами.
    // С чужой точки считаем только дешёвые стволы: дошли — прицелимся
    // заново уже всем, что есть
    // («Рулетка»: ствол один, его и считаем)
    const quick = this.scene.rules?.roulette ? {} : { weapons: rush ? [...MOVE_WEAPONS, ...rush] : MOVE_WEAPONS };
    let move = null;
    const x0 = worm.x, y0 = worm.y;
    const walkBudget = Number.isFinite(this.scene.walkLeft) ? this.scene.walkLeft : 120;
    for (const spot of this.noWalk || walkBudget < 45 ? [] : this.walkableSpots(worm, Math.min(120, walkBudget))) {
      worm.x = spot.x; worm.y = spot.y;
      const shot = yield* this._shotSteps(worm, 1, quick);
      const sc = shot ? shot.score + risk(spot.x, spot.y) : Infinity;
      if (shot && (!move || sc < move.s)) move = { x: spot.x, shot, s: sc };
    }
    // Трос считаем от настоящего положения бойца, а не от последней примерки
    worm.x = x0; worm.y = y0;
    // И точки, куда подтянет трос.
    let hook = null;
    let closer = null;      // точка, откуда до цели просто ближе
    if (!this.noHook && this.scene.hooksLeft > 0 && this.scene.canHook?.()) {
      const target = this.foes(worm)[0];
      const far = (x, y) => (target ? Math.hypot(target.x - x, target.y - y) : 0);
      for (const h of this.hookSpots(worm)) {
        worm.x = h.end.x; worm.y = h.end.y;
        const shot = yield* this._shotSteps(worm, 1, quick);
        const sc = shot ? shot.score + risk(h.end.x, h.end.y) : Infinity;
        if (shot && (!hook || sc < hook.s)) hook = { at: h.anchor, shot, s: sc };
        const d = far(h.end.x, h.end.y);
        if (!closer || d < closer.d) closer = { at: h.anchor, d };
      }
      if (closer && closer.d > far(x0, y0) - 90) closer = null;
    }
    worm.x = x0; worm.y = y0;
    // Идти стоит, только если оттуда заметно лучше: суета ради пары
    // пикселей выглядит глупо и тратит время хода. Трос — тем более
    const better = (c) => c && (!here || c.s < (rush ? hs - 4 : hs * 0.6 - 10));
    if (better(hook) && (!better(move) || hook.s < move.s - 15)) {
      return { ...this.withError(hook.shot), hookTo: hook.at };
    }
    if (better(move)) return { ...this.withError(move.shot), moveTo: move.x };
    // Достать не выходит ниоткуда (цель тремя этажами выше): тогда просто
    // подбираемся ближе, а стрелять будем уже оттуда. Иначе бот до конца
    // партии палил бы в потолок
    if (closer && (!here || here.score > 150)) return { hookTo: closer.at };
    // Ни ногами, ни тросом — телепорт туда, откуда следующим ходом попадём
    if (!here || here.score > 110 || drowning) {
      const tp = this.teleportShot(worm, here, drowning);
      if (tp) return this.withError(tp);
    }
    return this.withError(here);
  }

  /**
   * Пойдёт ли вода вверх в ближайшие ход-два. У башни потоп — по номеру
   * хода, и бот лез наверх заранее, с первых ходов: так и оставлено. У
   * «Островков» (flood.death) нижняя земля — поле боя, пока вода стоит: бот
   * лезет наверх, только когда подъём начался или вот-вот начнётся.
   */
  floodNear() {
    const flood = this.scene.rules?.flood;
    if (!flood) return false;
    if (!flood.death) return true;
    const turn = this.scene.turn?.turnNumber ?? 0;
    return (this.scene.floodLevel ?? 0) > 0 || turn >= flood.after - 1;
  }

  /**
   * Живые враги, ближние и раненые первыми. В «Истории» (match.mode 'story')
   * бот на стороне игрока бьёт ещё и монстров: там у союзника других
   * врагов может не быть вовсе (game/story.js storyMonsterFoes). Босс —
   * первым: победа — когда он упал, а слизни подходят без конца.
   */
  foes(worm) {
    if (this.scene.raid) return this.scene._raidFoes(worm);
    const list = this.scene.worms.filter((w) => w.alive && !this.isOwn(w, worm));
    const mons = this.scene.storyMonsterFoes?.(worm);
    if (mons?.length) {
      list.push(...mons);
      return list.sort((a, b) => (Number(Boolean(b.boss)) - Number(Boolean(a.boss)))
        || this.targetScore(worm, a) - this.targetScore(worm, b));
    }
    return list.sort((a, b) => this.targetScore(worm, a) - this.targetScore(worm, b));
  }

  /**
   * Свой ли боец w для бойца self: та же команда или союзная (rules.allies
   * «Истории», scene.allied — game/story.js). Без союзов — ровно прежнее
   * сравнение команд: остальные режимы считают бой как раньше.
   */
  isOwn(w, self) {
    return w.team === self.team || Boolean(this.scene.allied?.(w.team, self.team));
  }

  /**
   * Лучший выстрел из текущей позиции бойца — без промаха.
   * opts.weapons — ограничить список стволов (прикидка с чужой точки).
   * Переопределяет SimBot (tools/sim/agent.js): добавляет монстров в цели.
   */
  bestShot(worm, maxTargets = 2, opts = {}) { return drain(this.bestShotSteps(worm, maxTargets, opts)); }

  /** Подменённый bestShot (SimBot) — как есть, свой — по шагам. */
  * _shotSteps(worm, maxTargets = 2, opts = {}) {
    if (this.bestShot !== plainBestShot) return this.bestShot(worm, maxTargets, opts);
    return yield* this.bestShotSteps(worm, maxTargets, opts);
  }

  * bestShotSteps(worm, maxTargets = 2, opts = {}) {
    const targets = this.foes(worm);
    if (!targets.length) return null;

    let best = null;
    for (const [i, target] of targets.slice(0, maxTargets).entries()) {
      // По второй цели — только базукой и гранатой, если по первой уже есть
      // приличный выстрел: полный перебор стволов дважды — это лишний
      // кадр раздумий на слабом телефоне
      const o = i > 0 && best && best.score < 40 && !opts.weapons ? { ...opts, weapons: ['bazooka', 'grenade'] } : opts;
      const shot = yield* this.bestAgainstSteps(worm, target, o);
      if (shot && (!best || shot.score < best.score)) best = shot;
      // Хорошее попадание искать дальше незачем
      if (best && best.score < 12) break;
    }
    return best;
  }

  /** Лучший ствол против одной цели: сначала базука, потом то, что к месту. */
  bestAgainst(worm, target, opts = {}) { return drain(this.bestAgainstSteps(worm, target, opts)); }

  * bestAgainstSteps(worm, target, opts = {}) {
    const mind = this.mind();
    const ctx = this.situation(worm, target);
    let best = null;
    for (const wi of this.weaponChoices(target.only ?? opts.weapons, Boolean(target.only))) {
      if (best && !this.worthTrying(wi, ctx, best.score)) continue;
      const shot = this.solve(worm, target, wi);
      yield;
      if (!shot) continue;
      // Редкий патрон не для промаха: никого не заденет — остаёмся при базуке
      if (best && shot.score >= SCORE.BASE && this._sparesAmmo(WEAPONS[wi])) continue;
      // Слабый бот путается в стволах: оценка с шумом, свой на каждый ствол,
      // — иногда хватается не за лучший
      if (this.level.pickNoise) shot.score += (mind.noise(wi) - 0.5) * this.level.pickNoise;
      // Вкус характера — если ствол вообще достаёт
      if (shot.score < SCORE.BASE) shot.score -= this.fondness(WEAPONS[wi]);
      if (!best || shot.score < best.score) best = shot;
    }
    return best;
  }

  /**
   * Что известно о цели до перебора: далеко ли, видно ли её по прямой,
   * открыта ли сверху, есть ли враги рядом с ней, стоит ли она у воды,
   * насколько она здоровее стрелка (hpGap), слаб ли сам стрелок (weak),
   * заморожена ли уже цель (iced). По этому решается, какие
   * стволы вообще стоит считать.
   */
  situation(worm, target) {
    const t = this.scene.terrain;
    const dist = Math.hypot(target.x - worm.x, target.centerY - worm.centerY);
    const los = !t.raycast(worm.x, worm.centerY - 4, target.x, target.centerY).hit;
    const top = t.surfaceYAt(Math.round(target.x), 0);
    const openSky = top === null || top >= target.y - 8;
    let crowd = 0;
    for (const w of this.scene.worms) {
      if (w.alive && w !== target && !this.isOwn(w, worm) && Math.hypot(w.x - target.x, w.y - target.y) < 140) crowd++;
    }
    // Цель у воды — магнит стоит прикинуть и при чистом выстреле: поле утопит
    let nearWater = false;
    if (this.level.weapons.includes('magnet')) {
      for (const off of [-170, -130, -90, -60, 60, 90, 130, 170]) {
        const x = target.x + off;
        if (x > 10 && x < t.width - 10 && this.deepWater(x, target.centerY - 30)) { nearWater = true; break; }
      }
    }
    return {
      dist, los, openSky, crowd, nearWater,
      hpGap: (target.health ?? 0) - (worm.health ?? 0),
      weak: (worm.health ?? 100) <= 45, iced: Boolean(target.iced),
    };
  }

  /** Ствол с запасом, у которого промах — просто промах (не поле, облако, метка или мина). */
  _sparesAmmo(w) {
    return w.startAmmo !== null && !this.scene.rules?.roulette && ['ballistic', 'ghost'].includes(kindOf(w))
      && w.explosion.damage > 0 && !w.fieldWeapon && !w.gas && !w.shellWeapon;
  }

  /**
   * Стоит ли считать этот ствол, когда уже есть выстрел с оценкой score.
   * Чистое попадание базукой перебить можно только тем, что бьёт сильнее
   * или сразу по нескольким, — остальное не считаем: это время хода на
   * слабом телефоне.
   */
  worthTrying(wi, ctx, score) {
    const w = WEAPONS[wi];
    const clean = score < 14 && !this.loves(w) && !this.whimsical();
    switch (kindOf(w)) {
      case 'beam': return ctx.los && ctx.dist < 260;
      case 'bat': return ctx.dist < w.range + LUNGE;
      case 'placed': return ctx.dist < 110;
      case 'air': return ctx.openSky && (!clean || ctx.crowd > 0);
      case 'mine': return !clean && (ctx.crowd > 0 || !ctx.los);
      case 'teleport': return false;
      // Лучи со своим правилом: цепь — к кучке или когда базука не достаёт;
      // вуду — когда у цели здоровья заметно больше или хотя бы уколоть; лазер и призрак —
      // когда чистого выстрела нет (за стенкой, за горой)
      case 'chain': return ctx.los && ctx.dist < w.range && (!clean || ctx.crowd > 0);
      case 'voodoo': return ctx.los && ctx.dist < w.range && (!clean || ctx.hpGap >= 2 * w.pin);
      case 'laser': case 'ghost': return !clean;
      default:
        if (w.projectile.homing || w.projectile.boomerang) {
          return !clean && (this.loves(w) || !ctx.los || Math.abs(this.scene.wind) > 150 || ctx.dist > 600);
        }
        if (w.fieldWeapon && ctx.nearWater) return true;
        // Стрелок на волоске — заморозить того, кто добьёт, стоит и при чистом выстреле
        if (w.freeze && ctx.weak && !ctx.iced) return true;
        return !clean || (ctx.crowd > 0 && (w instanceof ClusterWeapon || w.explosion.damage >= 60));
    }
  }

  /**
   * Промах по уровню поверх идеального решения. Врать в оценке нельзя —
   * врём в исполнении, ровно как человек, у которого дрогнула рука.
   * Тянет из scene.turnRng ровно два числа: угол, потом сила.
   */
  withError(best) {
    if (!best) return null;
    const rng = this.scene.turnRng;
    let angle = best.angle + (rng() * 2 - 1) * this.level.angleErr;
    angle = Math.max(-CFG.AIM_ANGLE_LIMIT, Math.min(CFG.AIM_ANGLE_LIMIT, angle));
    const power = Math.min(1, Math.max(CFG.CHARGE_MIN + 0.05,
      best.power * (1 + (rng() * 2 - 1) * this.level.powerErr)));
    const out = { angle, power, facing: best.facing, weapon: best.weapon };
    // Урона не ждём (_decideMove); у телепорта оценка — не про урон
    if (best.score >= SCORE.BASE && kindOf(WEAPONS[best.weapon]) !== 'teleport') out.miss = true;
    if (best.retreatTo != null) out.retreatTo = best.retreatTo;
    if (best.splitAt != null) out.splitAt = best.splitAt;
    return out;
  }

  /** Меньше — привлекательнее: ближние и раненые. */
  targetScore(worm, target) {
    const d = Math.hypot(target.x - worm.x, target.y - worm.y);
    return d + target.health * (this.style?.prey ?? 4);
  }

  /**
   * Доступное оружие этого уровня с патронами, базука первой. Не-базучные
   * стволы слабый уровень «вспоминает» не каждый ход (level.sense), и
   * решение держится весь ход — иначе бот передумывал бы на каждом
   * пересчёте. only — ограничить список; forced — брать и незнакомое
   * (Джинн пускает к себе один ствол, entities/raidGenie.js).
   * @returns {number[]} индексы в WEAPONS
   */
  weaponChoices(only = null, forced = Boolean(this.scene.rules?.roulette)) {
    const mind = this.mind();
    const out = [];
    for (let i = 0; i < WEAPONS.length; i++) {
      const w = WEAPONS[i];
      if (!forced && !this.knows(w)) continue;
      if (only && !only.includes(w.id)) continue;
      if (this.scene.turn.ammoOf(i) <= 0) continue;
      if (!kindOf(w)) continue;
      if (!forced && w.startAmmo !== null && !mind.remembers(i)) continue;
      out.push(i);
    }
    // Базука — первой: по её выстрелу решается, стоит ли считать остальное
    out.sort((a, b) => (WEAPONS[a].startAmmo === null ? 0 : 1) - (WEAPONS[b].startAmmo === null ? 0 : 1));
    return out;
  }

  /**
   * Случайности решения на этот ход: что вспомнил и как путается. Каждое
   * число тянется лениво, при первом вопросе про ствол, и держится до
   * конца хода (по turn.turnNumber). Без turnRng (не в бою) — Math.random.
   */
  mind() {
    const turn = this.scene.turn?.turnNumber ?? 0;
    if (this._mind?.turn === turn) return this._mind;
    const rng = () => (this.scene.turnRng ? this.scene.turnRng() : Math.random());
    const sense = this.level.sense ?? 1;
    const seen = new Map();
    const noise = new Map();
    this._mind = {
      turn,
      remembers: (i) => {
        if (!seen.has(i)) seen.set(i, sense >= 1 || rng() < sense);
        return seen.get(i);
      },
      noise: (i) => {
        if (!noise.has(i)) noise.set(i, rng());
        return noise.get(i);
      },
    };
    return this._mind;
  }
}

// Настоящие, не подменённые симуляцией (tools/sim/agent.js) — см. _sliced
const plainDecide = Bot.prototype.decide;
const plainBestShot = Bot.prototype.bestShot;

// Группы методов — на Bot.prototype, как если бы они были в теле класса:
// this, переопределения в наследниках (SimBot) и подмены на прототипе
// (tools/sim/agent.js оборачивает decide) работают как прежде (core/mixin.js)
mixin(Bot, positionMethods, solverMethods, scoringMethods, specialMethods, styleMethods, proMethods, raidMethods);
