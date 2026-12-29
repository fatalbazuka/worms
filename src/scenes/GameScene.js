/**
 * GameScene ('Game') — сцена боя для всех режимов: хотсит, бой с ботами,
 * кампания, «Подъём» с боссами, испытания, «Башня дня», онлайн-комнаты и
 * дуэли по переписке. Здесь — только каркас: preload() (ждёт фоновую
 * догрузку боевых картинок, BootScene), create() по шагам, кадр
 * update(), relayout() и _shutdown(). Остальное — части в src/scenes/game/,
 * их методы mixin() кладёт на GameScene.prototype под прежними именами:
 *
 *   setup.js       шаги create(): правила, обнуление, системы, первый ход   [ДЕТ]
 *   world.js       биом, небо, фон, земля, вода, потоп                       [ДЕТ]
 *   spawn.js       расстановка бойцов и монстров от зерна                    [ДЕТ]
 *   teams.js       «моя команда», бот или человек, скины, _vsOpponent
 *   turn.js        хуки хода TurnManager: ветер, патроны, арсенал, победа    [ДЕТ]
 *   crates.js      ящики: сброс от turnRng, содержимое, подбор               [ДЕТ]
 *   input.js       клавиатура, ходьба, прицел и заряд, resetAim              [ДЕТ: resetAim]
 *   camera.js      масштаб, слежение, кадр хода
 *   combat.js      выстрел, взрыв, газ, мины, батуты, гибель, причина KO     [ДЕТ]
 *   tactics.js     трос, запас шагов, отход, «Окопаться», подсказки
 *   net.js         онлайн: комната, ожидание, статус, живые шаги, итог серверу
 *   track.js       запись своего хода и показ чужого по записи (net/track*.js)
 *   duelUi.js      дуэль по переписке: кнопки повтора, плашки, статус
 *   emotes.js      эмоции бойцов
 *   share.js       кадр боя, клип, сторис
 *   battleStats.js задания, трюки и достижения за бой
 *   result.js      экран итога: заголовок, прогресс, рейтинг, кнопки, выход
 *   rewards.js     строки итога: KO, звёзды, Башня дня, опыт, цель, уровень
 *   puzzle.js      «Задача дня»: цель, подсказки, показ решения, свой итог
 *   story.js       «История»: союзы, правка земли миссии, итог, звёзды
 *   raid.js        «Пати на босса»: нокаут и спасение, клетка, ход босса       [ДЕТ]
 *
 * ЖИЗНЕННЫЙ ЦИКЛ. Экземпляр один на вкладку: scene.restart() и
 * scene.start('Game') зовут create() на том же объекте, а Phaser на
 * выключении уничтожает все объекты сцены. Всё, что живёт одну партию,
 * обнуляется в create() (Setup._initState) или в _shutdown(). Нарочно
 * переживают рестарт: myTeam (команда в сети), _slingUses/_hookUses,
 * _emoteAt; сетевая сессия живёт в registry ('net').
 *
 * КТО ЗОВЁТ СЦЕНУ (имена менять нельзя — TurnManager зовёт многие хуки как
 * scene.x?.(), и переименование молча выключит функцию, а не упадёт):
 *   • core/TurnManager.js — beginTurnRandom, maybeDropCrate, rollWind,
 *     resetAim, onTurnBegin, frameTurn, clearGuard, checkVictory,
 *     teamAlive, awaitingPeer, holdForPeer, cancelCharge, onRetreat,
 *     tickHazards, runMonsters, monstersBusy, onTurnResolved, onGameOver,
 *     landing, isBotTurn, isLocalTeam, haptic;
 *   • net/protocol.js, net/session.js, net/duel.js — replaying,
 *     fastForward, explosionLog/explosionHistory, followMove и _moveTrack,
 *     fireActiveWorm, remoteSplit, startNetMatch, onPeerRematch,
 *     showEmote, onDuelSent/onDuelUpdate/onDuelDiverge, setWind, aimAngle,
 *     charging/charge, remoteAim/remoteCharge, followTarget, battleStats;
 *   • сущности и оружие — explode, addMine, addGas, addFire, addSpring, addMonster, tagHit, _combo,
 *     boomerangHit, boomerangCaught, drawBeam, _countHit, onWormHurt, onWormDied, onWormDown,
 *     onMonsterDied, walkBudget, spendWalk, heldDirection, aimDirection,
 *     skinFor, cosmeticsFor, setGravityMul, myTeamIndex, turnRng; blastMul
 *     ставит Projectile.detonate, barrelsPending — Props;
 *   • ui/* и ai/Bot.js — canAct, canPlayerAct, canHook, hookAnchor,
 *     tryHook, canSplit, trySplit, digIn, focusCamera, shareInvite, toMenu,
 *     beginCharge/releaseCharge, adjustAim, slingHint/cancelHint/hookHint,
 *     waitingPeer, unsyncedPeer, moveInput, mouseFire, sling, slingAim, aimAnywhere,
 *     tactics, hooksLeft, hookPerTurn, loadout/loadoutIdx, coach;
 *   • тесты и tools/* — overButtons {ключ: {x, y}} и overHandlers {ключ: действие}
 *     (_overButton), waitUi,
 *     duelUi, rewatchBtn, skipBtn, netStatusText, xpGain, achGot,
 *     gameOverUi, onShot (крючок теста: выстрел зовёт this.onShot?.(cmd)),
 *     _impact (tools/record_promo.mjs и tools/ads/* подменяют на
 *     экземпляре), rewatchDuel, botFor, inviteLink; window.__WORMS__.
 *
 * ФЛАГИ ПОКАЗА. trackShow — чужой ход идёт по записи ходившего (trackPlay,
 * net/trackPlay.js): update не двигает бойцов, снаряды и предметы — их
 * ставит запись, trackFlying — у ходившего летел снаряд (камера); trackRec —
 * своя запись хода (net/trackRec.js). replaying — показываем чужой выстрел настоящей физикой,
 * но мимо журналов и своих счётчиков и без гибели (Worm.down/doomed), итог
 * и земля — снимком (net/protocol.applyState); replayId — номер показа
 * (отложенные взрывы показа после снимка не гремят); fastForward — дуэль
 * пересобирается из истории (без плашек и выкриков); net.showing/net.phase
 * — повтор хода в дуэли; waitingPeer — комната открыта, соперника ещё нет;
 * netLocal — сеть не поднялась, играем локально. DuelSession притворяется
 * сетевой сессией: net.connected у неё всегда true.
 *
 * МОЯ КОМАНДА — пять источников, бери нужный: myTeamIndex (геттер: в сети
 * — net.myTeam, иначе первая не-бот команда, -1 если людей нет); myTeam
 * (поле, переживает рестарт, верно только при registry 'net'); _myTeamHint()
 * (до появления сессии — для скинов); net.myTeam; net.recTeam (ход бота в
 * дуэли, разыгранный здесь).
 *
 * ДЕТЕРМИНИЗМ (сеть и дуэли сверяют turnHash/stateHash): порядок шагов
 * create() ниже; на ходу — TurnManager.begin: beginTurnRandom →
 * maybeDropCrate (_crateWeapon до turnRng.pick) → rollWind → resetAim
 * (applyFlood); воронки взрыва и гибели — по целым координатам; выстрел
 * уходит в сеть до симуляции. Соли subRng: 0xb055 — монстры, 0x57a2 —
 * звёзды космоса. Math.random — только украшения (голос, эмоции бота).
 * tools/passability.mjs повторяет create(), _buildTerrain и расстановку
 * вручную — правишь их, сверь и его.
 */
import { CFG, canvasSize } from '../config.js';
import { Hud } from '../ui/Hud.js';
import { CameraRig } from '../ui/CameraRig.js';
import { music, battleTheme } from '../audio/Music.js';
import { closeOverlay } from '../ui/Overlay.js';
import { setBattle } from '../platform/telegram.js';
import { mixin } from '../core/mixin.js';
import { Setup } from './game/setup.js';
import { World } from './game/world.js';
import { Spawn } from './game/spawn.js';
import { Teams } from './game/teams.js';
import { Turn } from './game/turn.js';
import { Crates } from './game/crates.js';
import { Input } from './game/input.js';
import { Camera } from './game/camera.js';
import { Combat } from './game/combat.js';
import { Tactics } from './game/tactics.js';
import { Net, WAIT_HINT } from './game/net.js';
import { Track } from './game/track.js';
import { DuelUi } from './game/duelUi.js';
import { Emotes } from './game/emotes.js';
import { Share } from './game/share.js';
import { BattleLog } from './game/battleLog.js';
import { BattleStats } from './game/battleStats.js';
import { Result } from './game/result.js';
import { Rewards } from './game/rewards.js';
import { Puzzle } from './game/puzzle.js';
import { Novel } from './game/novel.js';
import { Story } from './game/story.js';
import { Raid } from './game/raid.js';

export default class GameScene extends Phaser.Scene {
  /** Через сколько секунд ожидания соперника предложить выход. */
  static WAIT_HINT = WAIT_HINT;

  constructor() { super('Game'); }

  /**
   * Боевые картинки догружаются фоном после показа меню (BootScene). Не
   * догрузились к старту боя — экран «Загрузка…», пока не доедут: create()
   * без них построил бы бой на плейсхолдерах. Догружено — сразу create().
   */
  preload() {
    this._awaitBattleAssets();
  }

  /**
   * Сборка партии. ДЕТЕРМИНИЗМ: порядок шагов не менять и не вставлять
   * между ними вызовов rng — от него зависят карта и расстановка, а в сети
   * и в дуэли у обоих игроков они должны совпасть:
   *   1. _initRules — зерно, rng и turnRng, форма и мир, вид башни, правила;
   *   2. _chooseBiome — pickBiome тратит this.rng ровно раз (если биом не задан);
   *   3. _buildTerrain — Terrain тратит this.rng;
   *   4. _spawnWorms — this.rng; _spawnMonsters — subRng(seed, 0xb055);
   *   5. _buildTowerExtras — Props/Ambience/Affixes от зерна и мест бойцов;
   *      _buildBattleAffix — аффикс боя (свой поток; мины, островки);
   *   6. _applyAmmoRules → _applyLoadout (добавляет поверх правил);
   *   7. _startFirstTurn — turn.begin: ящик и ветер из turnRng, потоп;
   *   8. _setupNet — сессия (в дуэли — перемотка истории).
   */
  create() {
    globalThis.__BOOT?.mark('menu');   // первый экран — запуск удался (index.html)
    this._initRules();
    this._initState();

    // Риг камер создаётся первым: каждый последующий объект сразу
    // приписывается к своей камере.
    this.rig = new CameraRig(this);
    this._applyBaseZoom();

    const biome = this._chooseBiome();
    // Музыка места: у льда, лавы и космоса своя, остальное — обычная боевая.
    // Переигровка того же места тему не обрывает
    music.play(battleTheme(this.variant?.id, biome.id));

    this._buildSky(biome);
    this._buildTerrain(biome);
    this._buildWater(biome);
    this._buildSystems();

    this._spawnWorms();
    this._spawnMonsters();
    this._buildTowerExtras();
    this._buildBattleAffix();
    this._setupKeyboard();
    this._setupBots();
    this._applyAmmoRules();
    this._applyLoadout();
    if (this.raid) this._raidKit();

    this._startFirstTurn(biome);
    this._setupNet();
    this._introBanners();
    this._bindEvents();
  }

  /**
   * Пересобрать всё, что считалось от размера экрана: камеры, масштаб,
   * небо, фон, подложку панели, HUD (со строкой статуса) и плашку ожидания
   * (на следующем кадре). Экран итога (gameOverUi) и плашка дуэли (duelUi)
   * переезжают в новую середину (game/result.js _moveResult). Начатый жест и
   * заряд бросаем: кнопка под пальцем исчезает вместе со старым HUD, и её
   * отпускания никто бы не услышал — выстрел ушёл бы сам.
   */
  relayout() {
    this.aim?.cancel();
    if (this.charging && !this.isBotTurn()) this.cancelCharge();
    Object.assign(this.moveInput, { left: false, right: false, jumpQueued: false, aimUp: false, aimDown: false, fire: false });
    this.rig.resize();
    this._applyBaseZoom();
    const [cw, ch] = canvasSize();
    this.skyImage?.setDisplaySize(cw, Math.max(this.skyHeight ?? 0, ch));
    this._fitBg();
    this._buildBarBacking();

    // HUD проще собрать заново, чем двигать полсотни объектов поштучно
    const help = this.hud.helpVisible;
    this.hud.destroy();
    this.hud = new Hud(this);
    this.hud.setHelp(help);
    this.hud.setWeaponIndex(this.turn.weaponIndex);
    // Новый HUD — снова с «☺» и «⋯»: на экране итога им не место
    if (this.gameOverUi) this.hud.hideServiceButtons();
    // Строка статуса — в новый HUD, с прежним цветом (в дуэли room нет, а
    // строка есть). Плашку ожидания — заново под новый размер
    if (this.room || this.net?.isDuel) this._netStatus(undefined, this.netStatusColor);
    this.waitStage = null;
    this._moveResult();
    this._raidLayout();
    this.coach?.relayout();
  }

  /** Кадр боя. Порядок шагов — как есть: от него зависит, что видят оба игрока в сети. */
  update(time, delta) {
    // Перемотка хода, который считается вживую (ход соперника в дуэли,
    // net/duel.js skipShow): тот же ход, только шагов за кадр больше
    const n = this._turbo || 1;
    for (let i = 0; i < n; i++) {
      this._frameStep(delta, n > 1);
      if (!this._turbo) break;
    }
  }

  /** Перемотка: во сколько раз быстрее идёт всё, включая таймеры и твины сцены. */
  setTurbo(n) {
    this._turbo = n > 1 ? n : 0;
    this.time.timeScale = n > 1 ? n : 1;
    this.tweens.timeScale = n > 1 ? n : 1;
  }

  /** Один шаг кадра. turbo — системные часы заменены шагом физики. */
  _frameStep(delta, turbo) {
    // Физика идёт по dt самого Phaser, зажатому сверху: редкий тяжёлый кадр
    // не должен телепортировать тела сквозь землю, а замедление под нагрузкой
    // для физики безопаснее пропущенных столкновений.
    const physDt = Math.min(delta / 1000, CFG.MAX_DT);
    let dt = physDt;
    // Замедление на добивании: мир на полсекунды вязнет, интерфейс и часы
    // хода идут как шли
    // Стоп-кадр попадания — короче и сильнее замедления
    if (turbo) { /* перемотка — без стоп-кадров и замедлений */ }
    else if (this._stop && performance.now() < this._stop) dt *= 0.04;
    else if (this._slow && performance.now() < this._slow.until) dt *= this._slow.k;

    // Набор силы и поворот прицела считаются по системным часам: дельта
    // Phaser для этого не годится, он её сглаживает и под нагрузкой отдаёт
    // ровные 16.7 мс на кадр независимо от того, сколько времени реально
    // прошло. Часы хода — по игровому времени, но с пределом (_turnClock),
    // страховки полёта и разбора хода — по игровому (TurnManager.update).
    const now = performance.now();
    const realDt = turbo ? physDt : this._lastNow ? Math.min((now - this._lastNow) / 1000, 0.25) : 0;
    this._lastNow = now;

    // Свой ход в сети и дуэли — в запись (кадр — до физики этого кадра)
    this._trackRecTick(turbo ? physDt * 1000 : 0);
    this._handleMovement(dt, realDt);
    // Чужой ход по записи ходившего: бойцов, снаряды и предметы ставит она,
    // их физика ниже в это время стоит (show)
    this._tickTrack();
    const show = this.trackShow;
    this._tickMoveTrack();
    this._drawWalkBar();
    // Бот решает и «держит кнопку» до набора силы — оба шага на системных
    // часах, иначе доворот ствола шёл бы в разы медленнее задуманного.
    if (this.isBotTurn()) this.botFor(this.turn.currentTeam).update(realDt, dt);
    this._tickCharge(realDt);
    this._streamMove(realDt);

    if (!show) for (const w of this.worms) w.update(dt);

    if (!show) for (const c of this.crates) c.update(dt);
    // Живой бой, чужой ход: мину взрывает тот, кто ход ведёт, — снимок о её
    // фитиле не знает, и у ждущего она убила бы бойца всерьёз ещё до записи
    const watch = this.net?.connected && (!this.net.isDuel || this.net.isRaid) && this.awaitingPeer();
    if (!show && !watch) for (const m of this.mines) m.update(dt);
    if (this.mines.some((m) => !m.alive)) {
      this.mines = this.mines.filter((m) => m.alive);
    }
    this.props?.update(dt);
    this._scrollBg();
    if (this.coach) {
      // Бой кончился — плашка обучения не должна просвечивать сквозь итог
      if (this.gameOverUi) { this.coach.destroy(); this.coach = null; }
      else {
        this.coach.update();
        if (this.coach.finished) this.coach = null;
      }
    }
    if (!this.coach) this._tipsTick();
    this.ambience?.update(dt);
    // Чужой ход и ожидание в «Пати на босса»: чудищ двигает запись, здесь — только вид
    for (const m of this.monsters) { if (show || watch) m._sync(); else m.update(dt); }
    if (this.monsters.some((m) => !m.alive)) this.monsters = this.monsters.filter((m) => m.alive);
    for (const g of this.gas) g.update(dt);
    // Огонь перчика: вид — всегда, ожоги — только у ходящего (не в показе
    // чужого хода: там их приносит запись и снимок)
    for (const f of this.fire) f.update(dt);
    if (!show && !this.replaying) this._burnStep();
    // Метки «Маяка» и лёд «Ледышки» (game/novel.js)
    this._novelStep();
    if (this.raid) this._raidStep(dt, !show && !watch);
    if (!show) for (const sp of this.springs) sp.update(dt);
    if (this.springs.some((sp) => !sp.alive)) {
      this.springs = this.springs.filter((sp) => sp.alive);
    }
    if (!show) this._collectCrates();
    if (this.crates.some((c) => !c.alive)) {
      this.crates = this.crates.filter((c) => c.alive);
    }

    if (!show) for (const p of this.projectiles) p.update(dt);
    if (this.projectiles.some((p) => !p.alive)) {
      this.projectiles = this.projectiles.filter((p) => p.alive);
    }

    if (this.terrain.dirtyChunks.size) {
      // Кусок уходит в видеопамять целиком (640 × высота карты). Крот и плывущий
      // островок меняют его каждый кадр — им хватит и через кадр
      this._chunkFrame = (this._chunkFrame ?? 0) + 1;
      for (const i of [...this.terrain.dirtyChunks]) {
        const tex = this.terrainTextures[i];
        if (this._chunkFrame - (tex.sentAt ?? -9) < 2) continue;
        tex.sentAt = this._chunkFrame;
        tex.refresh();
        this.terrain.dirtyChunks.delete(i);
      }
    }

    this._updateCamera(dt, realDt);
    this.fx.updateWind(realDt);
    this.aim.update();
    this.shotTrace?.update();
    this.turn.update(realDt, dt, this._turnClock(realDt, physDt));
    this.hud.update();
    this.offscreen.update();
    this._updateNetStatus();
  }

  /**
   * Сколько часов хода прошло за кадр.
   *
   * По сети и в дуэли — системные часы, как и были: ход кончает тот, кто
   * ходит, и растянуть его на своём медленном телефоне значило бы держать
   * соперника лишние минуты и получать фору в рейтинговой партии.
   *
   * Вне сети — игровое время без замедления на добивании (оно для красоты,
   * часы хода идут как шли): на слабом телефоне за ход можно пройти и
   * подтянуться столько же, сколько на быстром. Но не медленнее чем в
   * TURN_CLOCK_STRETCH раз против системных часов — иначе на совсем
   * задыхающемся устройстве ход тянулся бы минутами.
   */
  _turnClock(realDt, physDt) {
    if (this.waitingPeer) return 0;
    // Дуэль: пока история не восстановлена и идёт повтор — часы стоят.
    // Раньше 25 секунд хода съедались загрузкой и показом хода соперника,
    // и свой ход «пропадал», едва начавшись
    // И пока игрок не начал свой ход (первое касание или клавиша): можно
    // спокойно осмотреть поле после повтора
    // Отход после выстрела (тактика) идёт всегда — и в повторе чужого хода
    if (this.net?.isDuel && this.turn.retreating && this.turn.retreated) return realDt;
    if (this.net?.isDuel && (!this.net.ready || !this.net.started)) return 0;
    if (this.net || this.room) return realDt;
    return Math.min(realDt, Math.max(physDt, realDt / CFG.TURN_CLOCK_STRETCH));
  }

  /** Скины доехали посреди боя (BootScene): переодеть тех, кого заменял обычный смайлик. */
  _dressUp() { for (const w of this.worms) w.dressUp(); }

  /** Сцена выключается (рестарт, выход в меню): отпустить то, что живёт вне её объектов. */
  _shutdown() {
    // Вышли, не доиграв, — тоже в журнал: пока бойцы ещё на месте
    this._blogEnd('quit');
    // Сессия дуэли живёт одну сцену: перезапуск собирает её заново
    if (this.net?.isDuel) { this.net.destroy(); this.net = null; }
    this.trackRec?.stop();
    this.trackRec = null;
    this.trackPlay?.stop();
    this.trackPlay = null;
    this.duelUi = null;
    this.waitUi = null;
    this.waitStage = null;
    this.clip?.destroy();
    this.clip = null;
    this.game.events.off('worms-resize', this.relayout, this);
    this.game.events.off('worms-skins', this._dressUp, this);
    globalThis.document?.body.classList.remove('in-battle');
    setBattle(false);
    closeOverlay();
    this.input?.setDefaultCursor?.('default');
    this.mouseFire = false;
    this.mines = [];
    this.springs = [];
    this.gas = [];
    this.fire = [];
    this.monsters = [];
    this.props = null;
    this.ambience = null;
    this.affixes = null;
    this.battleAffix?.destroy();
    this.battleAffix = null;
    this.aim?.destroy();
    this.shotTrace?.destroy();
    this.shotTrace = null;
    this.koLog = null;
    this.crates = [];
    this.rig?.destroy();
    this.offscreen?.destroy();
    this.projectiles = [];
    this.worms = [];
    this._freeTerrain();
  }

  /**
   * Земля боя — самое тяжёлое в памяти (холсты и текстуры карты, 25–40 МБ):
   * отдаём сразу, а не к следующему бою. Сам объект остаётся: запоздалый
   * ответ сети ещё может спросить у него землю.
   */
  _freeTerrain() {
    for (const tex of this.terrainTextures ?? []) this.textures.remove(tex.key);
    this.terrainTextures = [];
    const t = this.terrain;
    if (!t) return;
    t.dirtyChunks.clear();
    // Safari отдаёт память холста, только когда он сам стал маленьким
    for (const c of [t.maskCanvas, ...t.chunks.map((k) => k.canvas)]) { c.width = 1; c.height = 1; }
  }
}

mixin(GameScene, Setup, World, Spawn, Teams, Turn, Crates, Input, Camera, Combat, Tactics,
  Net, Track, DuelUi, Emotes, Share, BattleStats, BattleLog, Result, Rewards, Puzzle, Novel, Story, Raid);
