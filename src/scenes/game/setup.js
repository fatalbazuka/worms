/**
 * Шаги GameScene.create(): правила партии, обнуление состояния, системы
 * сцены (эффекты, HUD, очередь ходов, прицел…), жизнь башни, первый ход,
 * подписки. Сам порядок шагов — в GameScene.create(), здесь — их тела.
 *
 * Кто зовёт: GameScene.create() (и preload — _awaitBattleAssets: ждать
 * фоновую догрузку боевых картинок); setGravityMul — аффикс «скачок
 * гравитации» (entities/Affixes.js).
 *
 * ДЕТЕРМИНИЗМ. От зерна (_chooseSeed) зависят карта, расстановка, ящики и
 * ветер — в сети и в дуэли у обоих игроков всё это должно выйти одинаковым.
 * Поэтому: порядок шагов create() не менять, вызовов this.rng()/turnRng()
 * между ними не добавлять; Math.random — только для украшений и для зерна
 * без внешнего (одиночная игра).
 *
 * ГЛОБАЛЬНЫЙ CFG. Партия правит общий CFG: TEAMS, GRAVITY, HOOK_RANGE
 * (здесь), WORLD_* (applyWorld формы), WATER_Y/DROWN_Y (World.applyFlood).
 * Поэтому _initRules выставляет их заново на каждый create(): иначе одна
 * партия протекла бы в другую. BASE_GRAVITY/BASE_HOOK_RANGE снимаются один
 * раз при загрузке модуля — до того, как их тронет первая партия.
 *
 * СЦЕНА ОДНА НА ВКЛАДКУ: scene.restart() и scene.start('Game') зовут
 * create() на том же объекте, а Phaser на выключении сцены уничтожает все
 * её объекты. Всё, что живёт одну партию, обнуляется в _initState (или в
 * GameScene._shutdown). Кэш объекта через ??= между партиями — нельзя.
 */
import { CFG, DEPTH, applyWorld } from '../../config.js';
import { makeRng, subRng } from '../../core/rng.js';
import { pickShape, shapeVariant, islandLayout, islandsIntro } from '../../core/shapes.js';
import { TurnManager } from '../../core/TurnManager.js';
import { HOTSEAT } from '../../core/match.js';
import { Props } from '../../entities/Props.js';
import { Affixes, DEFAULT_AFFIXES } from '../../entities/Affixes.js';
import { BattleAffix } from '../../entities/BattleAffix.js';
import { battleAffixOf } from '../../core/battleAffix.js';
import { needsLiveGuide, onboardStage } from '../../platform/onboard.js';
import { Ambience } from '../../ui/Ambience.js';
import { Hud } from '../../ui/Hud.js';
import { Fx } from '../../ui/Fx.js';
import { AimController } from '../../ui/AimController.js';
import { ShotTrace } from '../../ui/ShotTrace.js';
import { KoLog } from '../../ui/KoLog.js';
import { OffscreenMarkers } from '../../ui/OffscreenMarkers.js';
import { AchToasts } from '../../ui/AchToast.js';
import { Coach } from '../../ui/Coach.js';
import { Tips } from '../../ui/Tips.js';
import { onAchievement } from '../../platform/achievements.js';
import { ClipRecorder, canClip } from '../../platform/clip.js';
import { setBattle } from '../../platform/telegram.js';
import { isDesktop, aimScheme } from '../../platform/device.js';
import { battleAssets, watchBattleAssets, askAllAssets, NEEDS_ALL } from '../../core/assets.js';

// Тяжесть и длина троса без правил партии: космос их меняет на один бой
const BASE_GRAVITY = CFG.GRAVITY;
const BASE_HOOK_RANGE = CFG.HOOK_RANGE;

// Шрифт экрана «Загрузка…» — тот же, что у BootScene
const LOADING_FONT = '"Worms UI", system-ui, sans-serif';

/**
 * Файл загрузчика Phaser, который ничего не качает, а ждёт фоновую догрузку
 * боевых картинок (BootScene): пока он «в пути», сцена стоит в LOADING —
 * ни create(), ни update(). Класс — при первом вызове: модуль читают и в
 * node (tools/passability.mjs), где Phaser нет.
 */
let WaitFile = null;
function waitFileClass() {
  WaitFile ??= class extends Phaser.Loader.File {
    constructor(loader, all, onProgress) {
      super(loader, { type: 'battleAssets', key: 'battleAssets', url: '' });
      this.all = all;   // ждать и боссов (NEEDS_ALL)
      this.onProgress = onProgress;
    }

    load() {
      this.state = Phaser.Loader.FILE_LOADING;
      let stop = null;
      stop = watchBattleAssets((st) => {
        // Сцену выключили, пока ждали: загрузчик сброшен, файл уже не в пути
        if (!this.loader?.inflight?.contains(this)) { stop?.(); return; }
        this.onProgress(this.all ? st.allProgress : st.progress);
        if (this.all ? st.all : st.ready) { stop?.(); this.loader.nextFile(this, true); }
      });
    }
  };
  return WaitFile;
}

export const Setup = {
  /**
   * GameScene.preload: боевые картинки ещё догружаются — ждать их в
   * загрузчике сцены, с надписью «Загрузка… N%» (как у BootScene).
   */
  _awaitBattleAssets() {
    const all = NEEDS_ALL.has(this.registry.get('match')?.mode);
    if (all) askAllAssets();
    if (all ? battleAssets.all : battleAssets.ready) return;
    const W = this.scale.width, H = this.scale.height;
    const label = this.add.text(W / 2, H / 2, 'Загрузка…', {
      fontFamily: LOADING_FONT, fontSize: '22px', fontStyle: '800', color: '#93a4bd',
    }).setOrigin(0.5);
    const show = (p) => label.setText(`Загрузка… ${Math.round(p * 100)}%`);
    show(all ? battleAssets.allProgress : battleAssets.progress);
    const Wait = waitFileClass();
    this.load.addFile(new Wait(this.load, all, show));
    // До create(): риг камер create() строит заново, надпись ему не нужна
    this.load.once('complete', () => label.destroy());
  },

  /**
   * Что за партия и по каким правилам. ДЕТЕРМИНИЗМ: зерно → rng и
   * turnRng → форма карты и размеры мира → вид башни и его правила →
   * тяжесть и трос. Ни одного вызова rng здесь нет: первый — в _chooseBiome.
   */
  _initRules() {
    // Что за партия — решает меню. Прямой заход по адресу описания не даёт,
    // и тогда игра ведёт себя как раньше: обычный хотсит на одном устройстве.
    this.match = this.registry.get('match') ?? HOTSEAT;
    // Команд обычно две; «Вечеринка» (partyMatch) — три-четыре. Число
    // ставится заново на каждую партию, чтобы одна не протекала в другую
    CFG.TEAMS = Math.max(2, Math.min(4, this.match.teams?.length ?? 2));
    this.rules = this.match.rules ?? {};
    this.turnTime = this.rules.turnTime ?? CFG.TURN_TIME;

    // Зерно задаётся снаружи (сеть, ?seed= в адресе) либо разыгрывается.
    // От него полностью зависят карта, расстановка и всё, что случайно.
    this.seed = this._chooseSeed();
    this.rng = makeRng(this.seed);
    this.turnRng = subRng(this.seed, 0);
    // Форма карты: из миссии или меню, иначе случайная от зерна (в сети у
    // обоих одна). Кампания без поля shape — всегда остров, как и была.
    // Выбирается первой: от формы зависят размеры мира, а от них — всё.
    this.shape = pickShape(this.seed,
      this.match.shape ?? (this.match.mode === 'campaign' ? 'island' : null));
    applyWorld(this.shape.world);
    // «Задача дня»: вода выше обычной — островки посреди моря (core/match.js
    // puzzleMatch). Только своё описание партии: остальным CFG — как у формы
    if (Number.isFinite(this.rules.waterY)) {
      CFG.WATER_Y = this.rules.waterY;
      CFG.DROWN_Y = CFG.WATER_Y + CFG.DROWN_DEPTH;
    }
    // Вид башни (ледяная, лавовая, ветреная) — от зерна, у обоих в сети один.
    // Его правило ложится поверх правил партии; миссия может задать свой.
    // У «Островков» — свой набор видов (ISLAND_VARIANTS), тоже от зерна
    // У «Островков» ?variant= из адреса не действует (как и было): явный вид
    // там задаёт только описание партии («История»)
    this.variant = shapeVariant(this.shape, this.seed, this.match.variant
      ?? (this.shape.id === 'islands' ? null : new URLSearchParams(location.search).get('variant')));
    // Раскладка «Островков» (мелкие, крупные, смешанные, лестница) — тоже от
    // зерна; World._buildTerrain отдаёт её земле (terrain.layout)
    this.isleLayout = this.shape.id === 'islands'
      ? islandLayout(this.seed, this.match.layout ?? new URLSearchParams(location.search).get('layout'))
      : null;
    if (this.variant) {
      const v = this.variant.rules;
      this.rules = { ...this.rules, ...v, flood: 'flood' in v ? v.flood : this.rules.flood };
    }
    // Тяжесть и длина троса — от правил (космос); иначе как всегда.
    // CFG общий на всю игру, поэтому выставляем каждый раз заново
    CFG.GRAVITY = this._baseGravity();
    // hookRangePx — длина «до правил места» (старые дуэли: 470), hookRange — множитель места
    CFG.HOOK_RANGE = (Number(this.rules.hookRangePx) || BASE_HOOK_RANGE) * (Number(this.rules.hookRange) || 1);
    // Крюк-трос: сколько раз за ход. Ноль — крюка в партии нет. Вместе с
    // ним приходит и новая схема под палец: рогатка, тап, любая ориентация
    this.hookPerTurn = Math.max(0, Number(this.rules.hook) || 0);
    this.hooksLeft = this.hookPerTurn;
    // rules.sling — рогатка и раскладка арены и без троса («Задача дня»)
    this.sling = this.hookPerTurn > 0 || this.rules.sling === true;
    // Схема прицела на башне — выбор игрока: рогатка (по умолчанию) или
    // прежние кнопки угла и «Огонь». Раскладка экрана от неё не зависит
    this.slingAim = this.sling && aimScheme() !== 'buttons';
    // Тактика (башня, онлайн, дуэли): трос один, шаги в запасе, ракета
    // вплотную не взводится, прямое попадание сильнее, отброс слабее,
    // отход после выстрела, «Окопаться», честный первый ход
    this.tactics = Boolean(this.rules.tactics);
    // rules.still — ни шагу («Задача дня»: решает выстрел, а не «подойти вплотную»)
    this.walkPerTurn = this.rules.still ? 0
      : this.tactics && Number(this.rules.walk) > 0 ? Number(this.rules.walk) : null;
    this.walkLeft = this.walkPerTurn;
    // Рогатка с любого места: протяжка пальцем по полю — натяжение, а не камера
    this.aimAnywhere = this.slingAim && aimScheme() === 'anywhere';
  },

  /**
   * Состояние одной партии — с нуля. Сцена одна на вкладку, поэтому сюда
   * — всё, что не должно перейти из прошлого боя. Нарочно НЕ обнуляются
   * _slingUses/_hookUses (счётчики за все партии, Tactics._uses) и
   * _emoteAt (перезарядка эмоций), myTeam (команда в сети, см. Teams).
   */
  _initState() {
    this.overButtons = null;
    this.overHandlers = null;
    // «Пати на босса»: состояние боя до расстановки (game/raid.js)
    this._raidInit();
    // Phaser на рестарте уничтожает все объекты сцены — ссылка на прошлую
    // полоску шагов (walkGfx) вела бы на мёртвый объект, и полоска пропадала
    this.walkGfx = null;
    this._highlight = null;
    this._turnShot = null;
    this._blog = null;
    // Бочка рванула, а из боя вышли: таймер Props погиб со сценой, счёт бы остался
    this.barrelsPending = 0;
    this._moveTrack = null;
    this._stop = 0;
    this.setTurbo(0);
    this._slow = null;
    this._jumpAt = 0;
    this.rewatchBtn = null;
    this.skipBtn = null;
    this._duelSub = null;
    this._daily = null;
    this.netStatusText = '';
    this.netStatusColor = undefined;
    this.myTurns = 0;            // своих ходов — для звёзд испытаний
    // Счётчики боя для ежедневных заданий: только за свою команду
    this._tasksDone = [];
    this.battleStats = { hits: 0, damage: 0, kills: 0, hooks: 0, crates: 0, grenadeHits: 0, combos: 0, comboCoins: 0 };
    // Достижения: открытые за бой (для экрана итога), трюк текущего своего
    // выстрела, досталось ли своим за бой и здоровье на старте
    this.achGot = [];
    this._trick = null;
    this._myHurt = false;
    this._hpAtStart = null;

    this.explosionLog = [];
    this.battleAffix = null;
    // Все воронки с начала партии — для соперника, вернувшегося после
    // обрыва: у него земля чистая, журнал одного хода ему не поможет
    this.explosionHistory = [];
    this.wind = 0;
    // Показываем чужой ход: настоящая физика, но итог — снимком, гибели нет
    // (net/protocol.applyCommand → applyState); replayId — номер показа
    this.replaying = false;
    this.showFate = null;   // повтор пересчётом: бойцы из снимка итога (net/duel.js _show)
    this.replayId = 0;
    // Запись своего хода и показ чужого по записи (game/track.js)
    this.trackRec = null;
    this.trackPlay = null;
    this.trackFlying = false;
    this.worms = [];
    this.projectiles = [];
    this.crates = [];
    this.mines = [];
    this.springs = [];
    this.gas = [];
    this.fire = [];
    this.marks = [];             // метки «Маяка» (game/novel.js)
    this.monsters = [];
    this.followTarget = null;
    this.moveInput = {
      left: false, right: false, jumpQueued: false,
      aimUp: false, aimDown: false, fire: false,
    };

    // Прицеливание кнопками: угол хранится в «математической» системе
    // (0 — горизонт, +π/2 — вверх) и разворачивается по facing бойца.
    this.aimAngle = CFG.AIM_ANGLE_START;
    this.charging = false;
    this.charge = 0;
    // Прицел и заряд соперника в его ход — только картинка
    this.remoteAim = false;
    this.remoteCharge = 0;
    this._moveClock = 0;
    this._lastMove = '';
    this._lastNow = 0;   // отметка системных часов для realDt
    this.gameOverUi = null;
    // Карточки начала боя: ждут показа / висят до (подсказки молчат, _tipsTick)
    this._cardsWait = false;
    this.cardsUntil = 0;
  },

  /** Системы боя: эффекты, HUD, очередь ходов, прицел, журналы, подсказки, обучение. */
  _buildSystems() {
    this.fx = new Fx(this);
    this.hud = new Hud(this);
    this.turn = new TurnManager(this);
    this.aim = new AimController(this);
    // След прошлого выстрела и журнал выбывших — чтобы бой был понятен
    this.shotTrace = new ShotTrace(this);
    this.koLog = new KoLog(this);
    this.kos = [];
    this.offscreen = new OffscreenMarkers(this);
    // Подсказки «один раз»: первая дуэль и новые правила боя
    this.tips = new Tips(this);
    // Новичок: пошаговая тренировка поверх «Первого выстрела»
    // Пришёл сразу по вызову (или открыл первый бой мимо обучения) — подсказки
    // по шагам прямо в первом бою: сам бой они не меняют (Coach live)
    const live = !this.match.tutorial && !this.match.puzzle && needsLiveGuide();
    this.coach = this.slingAim && (this.match.tutorial || live) ? new Coach(this, { live }) : null;
    // Обучение идёт уроками (итог боя ведёт к следующему) — только с тренером
    this.coachLessons = Boolean(this.coach && !live);
  },

  /**
   * Эмодзи на башне: фон и ломкие предметы на этажах, атмосфера места,
   * аффиксы. ДЕТЕРМИНИЗМ: всё от зерна и мест бойцов и монстров — у всех
   * одно; поэтому после расстановки.
   */
  _buildTowerExtras() {
    if (!this.terrain.tops) return;
    this.props = new Props(this, this.seed, this.variant?.id ?? 'classic', { painted: this.bgPainted })
      .build([...this.worms, ...this.monsters].map((w) => ({ x: w.x, y: w.y })));
    // Атмосфера вида башни: дальний фон, частицы, события между ходами
    this.ambience = new Ambience(this, this.variant?.id ?? 'classic', this.seed, { painted: this.bgPainted });
    // Аффиксы: свои у уровня, иначе — по виду башни. Только без сети
    const ids = this.match.affixes ?? DEFAULT_AFFIXES[this.variant?.id] ?? [];
    this.affixes = new Affixes(this, ids, this.seed);
    this.affixes.announce();
  },

  /**
   * Аффикс боя (core/battleAffix.js, entities/BattleAffix.js): одно особое
   * правило обычного боя, от зерна — у обоих клиентов одно. Где он включён,
   * решают правила партии (rules.affix, core/match.js); ?affix=id в адресе
   * фиксирует его (тесты). Новичку в бою без сети — нет: первые бои должны
   * решаться выстрелами (platform/onboard.js), а в сетевом бою оба клиента
   * обязаны прийти к одному, поэтому там стадия новичка не смотрится.
   * ДЕТЕРМИНИЗМ: свой поток (AFFIX_SALT); мины «Минного поля» и островки —
   * от зерна, после расстановки и укрытий, до первого хода.
   */
  _buildBattleAffix() {
    this.battleAffix = null;
    const want = this.match.rules?.affix;
    if (!want) return;
    const forced = new URLSearchParams(globalThis.location?.search ?? '').get('affix');
    const net = this.match.mode === 'online' || this.match.mode === 'duel';
    if (want === true && !forced && !net && onboardStage() === 'rookie') return;
    const id = battleAffixOf(this.match.rules, this.seed, { hasIsles: Boolean(this.terrain.islands?.length), forced });
    if (!id) return;
    this.battleAffix = new BattleAffix(this, id);
    this.battleAffix.setup();
    // Карточка — после плашки места, вместе с «Арсеналом боя»: по очереди
    // они закрывали поле первые десять секунд. Дуэль — только в начале
    if (this.mailTurns >= 2) return;
    this.battleAffix.announce(this.variant?.intro || this.isleLayout ? 3300 : 700);
  },

  /**
   * Первый ход. ДЕТЕРМИНИЗМ: turn.begin разыгрывает ящик и ветер из
   * turnRng и поднимает воду по номеру хода (TurnManager.begin →
   * beginTurnRandom, maybeDropCrate, rollWind, resetAim).
   */
  _startFirstTurn(biome) {
    this.rig.bgCam.setBackgroundColor(biome.fallback.sky[1]);
    // Дуэль по переписке начнёт с перемотки истории: табличка первого хода
    // была бы о чужом, давно сыгранном ходе
    this.fastForward = this.byMail;
    // Первым ходит человек: отдавать первый ход боту в миссии — почти то же,
    // что начать её с потери бойца.
    this.turn.begin(this._firstTeam());
    // Честный первый ход: кто ходит не первым — начинает окопавшимся, щит
    // снимется в начале его хода. Первый выстрел партию не решает
    if (this.tactics && !this.match.tutorial && !this.raid) {
      for (const w of this.worms) if (w.team !== this.turn.currentTeam) w.guard = true;
    }
  },

  /** Плашки в начале боя: вид башни и «соперник не нашёлся». */
  _introBanners() {
    // Пока вводная плашка не показана и не сошла, подсказки «один раз»
    // молчат (_tipsTick; дальше их держит fx.bannerUntil): у них одно место
    // под рядом оружия, и карточка закрывала плашку целиком. Счётчик, а не
    // время: time.now в create() ещё старый (0 у новой сцены)
    this._introPending = 0;
    // «Задача дня»: вместо плашки места — цель задачи и подсказки (game/puzzle.js)
    if (this.match.puzzle) { this._puzzleIntro(); return; }
    // «История»: строка миссии и плашка с её особенностью (game/story.js)
    if (this.match.mode === 'story') this._storyIntro();
    // «Пати на босса»: босс, его повадки и полоса здоровья (game/raid.js)
    if (this.raid) { this._raidBegin(); return; }
    const later = (ms, text) => {
      this._introPending++;
      this.time.delayedCall(ms, () => {
        this._introPending--;
        this.fx.banner(text, '#ffd166', 2600, null);
      });
    };
    // Плашка места «Островков»: вид, раскладка и когда пойдёт вода. Дуэль
    // показывает её только на первых ходах — каждому из двоих по разу,
    // потом не новость. Плашка вида башни — как была, всегда
    const fresh = this.mailTurns < 2;
    const intro = this.isleLayout ? (fresh ? islandsIntro(this.variant, this.isleLayout) : null) : this.variant?.intro;
    // «История»: вместо плашки места — особенность миссии (game/story.js)
    if (intro && this.match.mode !== 'story') later(this.match.fallback ? 3200 : 500, intro);
    if (this.match.fallback) later(400, 'Соперник не нашёлся — бой с ботом, без рейтинга');
  },

  /** Подписки сцены (снимаются на shutdown), плашки достижений, клип, класс страницы, курсор. */
  _bindEvents() {
    // Экран может поменять размер прямо посреди партии: повернули телефон,
    // уехала панель браузера. Логический размер тогда пересчитывается, и
    // интерфейс надо разложить заново.
    this.game.events.on('worms-resize', this.relayout, this);
    this.game.events.on('worms-skins', this._dressUp, this);
    // Первый вход: скины сами не качаются — попросить те, что в этом бою
    for (const w of this.worms) {
      const sheet = this.skinFor(w.team);
      if (!this.textures.exists(sheet)) this.scene.get('Boot')?.hurry?.(sheet);
    }
    this._viewSize = [CFG.VIEW_W, CFG.VIEW_H];   // под этот экран разложен итог (_moveResult)
    this.events.once('shutdown', this._shutdown, this);
    // Открытое достижение — плашкой сверху, сбоку от главного; после боя —
    // ещё и списком на экране итога
    this.achToasts = new AchToasts(this, {
      adopt: (o) => this.rig.ui(o.setDepth(DEPTH.HUD + 20)),
      place: () => this._achToastPlace(),
    });
    const offAch = onAchievement((list) => {
      this.achGot.push(...list);
      if (!this.gameOverUi) this.achToasts.push(list);
    });
    this.events.once('shutdown', offAch);
    // Клип своего красивого выстрела — для шортсов и сторис
    this.clip = canClip() ? new ClipRecorder(this.game.canvas) : null;

    // Обычный бой ландшафтный: в портрете страница показывает «поверни
    // телефон», а Telegram держит ландшафт. Арена с крюком играется как
    // угодно — ни просьбы, ни фиксации. Меню всего этого не касается.
    if (!this.sling) {
      globalThis.document?.body.classList.add('in-battle');
      setBattle(true);
    }
    // На ПК над полем — перекрестие: сразу видно, что курсор и есть прицел
    if (isDesktop()) this.input.setDefaultCursor('crosshair');
  },

  /**
   * Зерно партии. ДЕТЕРМИНИЗМ: внешнее (registry 'seed' — сеть, дуэль,
   * миссия; ?seed= в адресе) — как есть; иначе случайное (одиночная игра).
   */
  _chooseSeed() {
    const forced = this.registry.get('seed')
      ?? new URLSearchParams(location.search).get('seed');
    const n = Number.parseInt(forced, 10);
    if (Number.isFinite(n)) return n >>> 0;
    return (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0;
  },

  /** Тяжесть партии без аффиксов: обычная × rules.gravity (космос). */
  _baseGravity() {
    return BASE_GRAVITY * (Number(this.rules.gravity) || 1);
  },

  /** Множитель тяжести поверх правил партии (аффикс «скачок гравитации»). */
  setGravityMul(k) {
    CFG.GRAVITY = this._baseGravity() * k;
  },
};
