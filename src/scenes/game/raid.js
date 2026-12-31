/**
 * «Пати на босса» на стороне сцены (match.mode 'raid', core/match.js
 * raidMatch): 2–4 игрока одной стороной против босса. Правила и числа —
 * core/raid.js, решения боссов — entities/raidBosses.js.
 *
 * Главное — выручать друг друга:
 *   • сбитый не гибнет: лежит (Worm.ko — сколько кругов осталось), стреляет
 *     вполсилы, ходить не может; поднимает его касание друга в свой ход,
 *     грелка или аптечка (_raidRevive). Не дождался — выбыл совсем;
 *   • пленник клетки (_raidCage) в свой ход только трясёт прутья (_raidShake),
 *     ломают её друзья — выстрелом, а вантуз и рокировка выдёргивают;
 *   • свои взрывы друзей не ранят, только толкают (_raidHurt): спихнуть друга
 *     с метки — приём, а не подстава;
 *   • по боссу складывается связка: чем больше разных игроков попало за круг,
 *     тем больнее каждый следующий (_raidHit).
 *
 * Круг — все живые походили по разу (_raidRoundEnds): после хода последнего
 * босс делает особое действие, а _raidRoundEnd роняет удары на метки, снимает
 * круг лежащим, кусает пленника и сводит проклятие.
 *
 * С друзьями — по переписке (net/raids.js): чудищ, нокауты и урон считает только
 * тот, кто ведёт ход; остальные видят его запись (net/trackRec.js, тела 'o') и снимок
 * (captureRaid / applyRaid — поле raid в net/protocol.js). Поэтому всё состояние
 * — в scene.raid и m.mem простыми числами, а виды собираются из него заново.
 *
 * Кто зовёт: setup (_initState, _introBanners), GameScene._frameStep
 * (_raidStep), turn.js, combat.js, Worm и Monster (scene.raid && …), Bot.
 * Поле сцены raid — только в этом режиме. Русские строки — ключи en.js.
 */
import { CFG, DEPTH, TEAM_COLORS, TEAM_NAMES } from '../../config.js';
import { animSprite } from '../../core/assets.js';
import {
  RAID_BOSSES, KO_ROUNDS, REVIVE_HP, REVIVE_R, KO_DAMAGE, FALL_MAX, CAGE, CURSE, TOTEM_OPEN, bossMul, chainMul, newRaid, raidBoss,
} from '../../core/raid.js';
import { STATE } from '../../core/TurnManager.js';
import { WORKSHOP_WEAPON_COUNT } from '../../core/loadout.js';
import { battleXp } from '../../core/levels.js';
import { raidMatch } from '../../core/match.js';
import { subRng } from '../../core/rng.js';
import { gainXp } from '../../platform/levels.js';
import { recordRaid } from '../../platform/raid.js';
import { checkAchievements } from '../../platform/achievements.js';
import { haptic } from '../../platform/telegram.js';
import { track } from '../../net/server.js';
import { music } from '../../audio/Music.js';
import { voice } from '../../audio/Voice.js';
import { Projectile } from '../../entities/Projectile.js';
import { RAID_KINDS } from '../../entities/raidBosses.js';
import { WEAPONS } from '../../weapons/index.js';
import { RAID_SHOTS } from '../../weapons/raidShots.js';
import { TOP_H } from '../../ui/Hud.js';
import { UI, font, cssColor } from '../../ui/theme.js';
import { bossBarTexture, zone } from '../../ui/bossFx.js';

/** Что спасает — сверх «Арсенала боя»: вантуз, рокировка, грелка, ком земли. */
const KIT = { plunger: 2, swap: 1, work_firstaid: 2, dirtball: 1 };
/** Какие чудища бывают в снимке: чужому клиенту на слово не верим. */
const KNOWN = new Set([...Object.keys(RAID_KINDS), 'drone']);
const int = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

export const Raid = {
  /** Где сейчас можно встать: standSpots земли помнит карту до взрывов, здесь — по нынешней тверди. */
  _raidSpots() {
    const t = this.terrain, out = [];
    for (let x = 40; x < t.width - 40; x += 10) {
      for (let y = 61; y < CFG.DROWN_Y - 70; y++) {
        if (!t.solidAt(x, y) || t.solidAt(x, y - 1)) continue;
        if (t.solidInRect(x - 14, y - 46, x + 14, y - 5)) continue;
        if (!t.solidAt(x - 12, y + 10) || !t.solidAt(x + 12, y + 10)) continue;
        out.push({ x, y: y - 1 });
      }
    }
    return out;
  },

  // ------------------------------------------------------------ начало боя

  /** Состояние боя — до расстановки (setup._initState): боссу оно нужно с рождения. */
  _raidInit() {
    this.raid = this.match.mode === 'raid'
      ? newRaid(raidBoss(this.match.raid?.boss, this.seed), this.match.teams.length) : null;
    this.raidUi = null;
    this._raidViews = { marks: [], key: '', signs: [] };
    this._raidTurn = -1;        // ход, который этот клиент уже начал (_raidTurnStart)
    this._raidShakes = 0;       // сколько рывков клетки осталось за ход
    this._raidClock = 0;        // бот трясёт клетку раз в 0.4 с
  },

  /** Патроны спасателя: поверх «Арсенала боя», всем одинаково (setup, до первого хода). */
  _raidKit() {
    const all = RAID_BOSSES[this.raid.boss].arsenal;     // Джинну нужен весь арсенал — особых «гостей» нет
    if (all) this.loadout = this.loadoutIdx = [];
    for (const row of this.turn.ammo) {
      if (all) for (let i = 0; i < WORKSHOP_WEAPON_COUNT; i++) if (row[i] !== null) row[i] = Math.max(row[i], 3);
      for (const [id, n] of Object.entries(KIT)) {
        const i = WEAPONS.findIndex((w) => w.id === id);
        if (i >= 0 && row[i] !== null) row[i] += n;
      }
    }
  },

  /** Вводная: кто босс и что делать; тап в свой ход трясёт клетку. */
  _raidBegin() {
    const b = RAID_BOSSES[this.raid.boss];
    this._raidLayout();
    this._raidSync();
    this.input.on('pointerdown', () => this._raidTap());
    this.input.keyboard?.on('keydown', (e) => { if (!e.repeat) this._raidTap(); });
    // По переписке бой открывают десятки раз: кто босс — только в первом круге
    if (this.mailTurns < this.match.teams.length) {
      this._introPending++;
      this.time.delayedCall(500, () => {
        this._introPending--;
        this.fx.banner(`${b.title}: ${b.hint}`, '#ffd166', 3000, null);
      });
    }
    this.tips?.show('raid_help', '🤝 Друг упал — подойди к нему в свой ход, и он встанет. Попали по боссу по очереди — урон растёт');
  },

  /** Плашка босса: идёт и в запись хода (trackRec TAPS.scene) — её увидят все. */
  raidSay(text, color = '#ffe27a', ms = 1500) { this.fx.banner(text, color, ms); },

  /** Имя игрока команды t: друга по переписке, иначе «Ты» и цвет команды. */
  _raidName(t) {
    const seat = this.match.partySeats?.[t];
    if (seat) return seat.name;
    return t === this.myTeamIndex ? 'Ты' : TEAM_NAMES[t] ?? '';
  },

  // ------------------------------------------------------------ кто как

  /** На ногах: жив и не сбит. */
  _raidUp(w) { return Boolean(w?.alive && !w.down && !w.ko); },

  /** Остался ли на ногах и лёжа только один игрок: вскрыть панцирь вдвоём не с кем. */
  _raidAlone() { return this.worms.filter((w) => w.alive).length < 2; },

  _raidBoss() { return this.monsters.find((m) => m.alive && m.def.boss) ?? null; },

  /**
   * Кто держит бойца — клетка или часть босса (raidKit.js holds) — или null.
   * Из клетки отдёрнули в сторону — уже свободен.
   */
  _raidCage(w) {
    if (!w?.alive) return null;
    return this.monsters.find((m) => m.alive && m.def.holds && m.mem.held === w.team + 1
      && (m.def.grips || (Math.abs(m.x - w.x) < 56 && Math.abs(m.y - w.y) < 64))) ?? null;
  },

  /** Чей пленник у чудища m: вантуз и рокировка хватают его и сквозь прутья. */
  _raidPrisoner(m) {
    return m?.def?.holds && m.mem.held ? this.worms.find((w) => w.alive && w.team === m.mem.held - 1) ?? null : null;
  },

  /** Вантуз и рокировка (weapons/instant.js) дотянулись до держащего: он отпускает, пленник — им. */
  _raidPluck(m) {
    const w = this._raidPrisoner(m);
    if (w) { m.lastBy = this.turn.activeWorm?.team; this._raidLetGo(m); }
    return w;
  },

  /** Чудище отпускает пленника: клетка рассыпается, часть босса — просто разжимается. */
  _raidLetGo(m) {
    if (!m?.alive) return;
    if (m.brain.release) { this._raidUncaged(m); m.brain.release(m); m.mem.held = 0; this._raidSync(); } else m.die();
  },

  /** Схватить бойца w чудищем m (raidKit.js holds): из рук и с троса — тоже. */
  _raidGrab(m, w) {
    if (w.hang) w.letGo();
    w.zip = null; w.bubble = null; w.guard = false;
    w.vx = 0; w.vy = 0;
    m.mem.held = w.team + 1;
    m.lastBy = null;
  },

  /** Лечение лежащего (Worm.heal): чужая грелка поднимает, своя — нет. */
  _raidHeal(w) {
    const by = this.turn.activeWorm;
    if (by && by !== w) this._raidRevive(w, by.team);
  },

  /** Цель ли чудище для самонаводки (core/storyTargets.js). */
  _raidAimable(m) { return m.brain?.aimable?.(m, this.turn.currentTeam) ?? true; },

  _raidTotems() { return this.monsters.filter((m) => m.alive && m.kind === 'raid_totem'); },

  /** Последним в круге ходил этот: дальше ход у того, кто раньше по порядку. */
  _raidRoundEnds() { return this._storyNextTeam() <= this.turn.currentTeam; },

  /** В кого бросит босс: кто ударил последним, иначе ближний на ногах и не в клетке. */
  _raidAggro(m) {
    const up = this.worms.filter((w) => this._raidUp(w) && !this._raidCage(w));
    const near = (w) => Math.hypot(w.x - m.x, w.y - m.y);
    return up.find((w) => w.team === m.mem.aim - 1) ?? up.sort((a, b) => near(a) - near(b))[0] ?? null;
  },

  // ------------------------------------------------------------ урон

  /**
   * Удар игрока по чудищу (мозги raidBosses.js): лежачий бьёт вполсилы, k —
   * панцирь или неуязвимость, связка — за разных игроков в круге. Свои
   * снаряды босса и стихия ему не страшны. @returns {number} урон
   */
  _raidHit(m, amount, src, k = 1) {
    const by = src?.owner;
    if (!by || k <= 0) return 0;
    const r = this.raid;
    let dmg = amount * k * (by.ko ? KO_DAMAGE : 1);
    if (m.def.boss || m.def.part) {
      const fresh = !r.chain.includes(by.team);
      if (fresh) r.chain.push(by.team);
      const n = r.chain.indexOf(by.team) + 1;
      dmg *= chainMul(n);
      if (fresh && n > 1) this.fx.callout(m.x, m.top - 56, `Связка ×${chainMul(n)}`, '#ffd166', 30 + n * 4);
      const boss = this._raidBoss();
      if (boss) boss.mem.aim = by.team + 1;
    }
    dmg = Math.max(1, Math.round(dmg));
    m.lastBy = by.team;
    r.dmg[by.team] += Math.min(dmg, m.hp);
    this._blogHit((this._weaponOf(this._blastCfg) ?? {}).id ?? 'env', by.team, -1, Math.min(dmg, m.hp), 'hit');
    if (by.team === this.myTeamIndex && this._myStrike()) {
      this.battleStats.hits++;
      this.battleStats.damage += Math.min(dmg, m.hp);
    }
    return dmg;
  },

  /** Чей это урон: боец, 'env' — босс и место, null — падение. */
  _raidSource(cause) {
    const burn = this._burnBy ?? this._gasBy;
    if (burn) return burn.owner ?? 'env';
    if (this._blastBy !== undefined) return this._blastBy;
    return this._raidEnvNow || ['падение', 'кактус', 'утонул'].includes(cause) ? 'env' : this.turn.activeWorm;
  },

  /** Урон бойцу (Worm.damage): друзья не ранят, босс со временем злее, лежачему — минус круг. */
  _raidHurt(w, amount, cause) {
    const by = this._raidSource(cause);
    if (w.ko) {
      // Удар босса рядом с лежачим: не уводи огонь на него
      if (by === 'env' && this._blastBy === 'env' && w.koHit !== this.raid.round) {
        w.koHit = this.raid.round;
        this._raidFade(w);
      }
      return 0;
    }
    if (by && by !== 'env' && by.team !== w.team) return 0;
    if (cause === 'падение') return Math.min(amount, FALL_MAX);
    // Проглоченного снаружи не достать — только сам босс (_raidEnv)
    if (!this._raidEnvNow && this._raidCage(w)?.def.hides) return 0;
    if (this._blastBy === 'env') {
      return Math.round(amount * bossMul(this.raid.round, Boolean(this._raidBoss()?.mem.rage)));
    }
    return amount;
  },

  /** Лежачий теряет круг; кругов не осталось — выбыл совсем. */
  _raidFade(w) {
    w.ko -= 1;
    if (w.ko > 0) { this.fx.pickup?.(w.x, w.y - 46, `осталось кругов: ${w.ko}`, '#ff9a9a'); return; }
    w.koOut = true;
    w.kill('не дождался');
  },

  /**
   * Вместо гибели (Worm.kill): боец падает и ждёт друга. Утонувшего вытаскивает
   * на ближний берег. @returns {boolean} true — не погиб
   */
  _raidCatch(w, cause) {
    if (this.stateKill || w.koOut) return false;
    if (cause === 'утонул') {
      const p = this._raidShore(w);
      if (!p) return false;
      this._raidLand(w, p);
      w.vx = 0; w.vy = 0; w.grounded = true;
    }
    if (w.ko) { if (cause === 'утонул') this._raidFade(w); return true; }
    w.health = 0;
    w.ko = KO_ROUNDS;
    w.koRound = this.raid.round;
    w.zip = null; w.hang = null; w.bubble = null; w.guard = false;
    this._raidLetGo(this._raidCage(w));
    if (this.raid.curse === w.team) this.raid.curse = -1;
    this.fx.callout(w.x, w.y - 60, 'Сбит! Спасайте', '#ff9a9a', 30);
    this.fx.sound('defeat');
    voice.say('hurt', { team: w.team });
    haptic(w.team === this.myTeamIndex ? 'hurt' : 'warn');
    if (this.turn.state === STATE.AIM && this.turn.activeWorm === w) this.turn.endTurn();
    return true;
  },

  /** Где можно встать ближе всего к утонувшему (или боссу, свалившемуся в воду). */
  _raidShore(w) {
    const d = (p) => Math.abs(p.x - w.x) + Math.max(0, w.y - p.y) * 0.5;
    return this._raidSpots().reduce((a, b) => (!a || d(b) < d(a) ? b : a), null);
  },

  /** Поставить бойца на берег: место проверено по середине, на склоне край земли достаёт до боков. */
  _raidLand(w, p) {
    w.x = p.x; w.y = p.y;
    for (let i = 0; i < 12 && !w.bodyClear(w.x, w.y); i++) w.y -= 1;
    w.fallStartY = w.y;
  },

  _raidBossSwim(m) {
    const p = this._raidShore(m);
    if (!p) return false;
    m.x = p.x; m.y = p.y; m.vy = 0;
    this.raidSay(`${m.name} снова на берегу`, '#9fd8ff', 1300);
    return true;
  },

  /** Поднять сбитого: by — команда спасителя (ему в зачёт). */
  _raidRevive(w, by = null) {
    if (!w.ko || !w.alive) return;
    w.ko = 0;
    w.health = w.shownHealth = REVIVE_HP;
    const who = by ?? this.turn.activeWorm?.team ?? null;
    if (who != null && who !== w.team) this._raidSaved(who);
    this.fx.callout(w.x, w.y - 60, 'Снова в строю!', '#8ef0a0', 32);
    this.fx.healGlow?.(w.x, w.centerY);
    this.fx.sound('crate');
    haptic('win');
  },

  _raidSaved(team) { this.raid.saves[team] = (this.raid.saves[team] ?? 0) + 1; },

  /** Выбыл насовсем (Combat.onWormDied): без воронки, трюков и «решающего» — это не враг. */
  _raidDied(w, cause) {
    this.trackRec?.died(w, cause);
    if (!w.down) this.fx.explosion(w.x, w.centerY, 26);
    this.koLog?.add(w.team, `${this._raidName(w.team)}: выбыл`);
    if (!this.replaying && w.team === this.myTeamIndex) this._myHurt = true;
    if (this.turn.state === STATE.AIM && this.turn.activeWorm === w) this.turn.endTurn();
  },

  // ------------------------------------------------------------ каждый кадр

  /** Кадр боя: метки и проклятие видят все, решает — только ведущий ход (own). */
  _raidStep(dt, own) {
    this._raidMarksView();
    this._raidSignsView();
    this._raidHide();
    this._raidBar();
    if (!own || this.turn.state === STATE.OVER || this.gameOverUi) return;
    if (this._raidTurn !== this.turn.turnNumber) this._raidTurnStart();
    if (this.turn.state === STATE.AIM || this.turn.state === STATE.FLYING) this._raidTouch();
    for (const m of this.monsters) {
      if (!m.alive || !m.def.holds) continue;
      const w = this._raidPrisoner(m);
      const kept = w && !w.ko && this._raidCage(w) === m;
      // Пленника выдернули — пустая клетка рассыпается, часть босса разжимается
      if (!kept) { if (m.kind === 'raid_cage') m.die(); else m.mem.held = 0; continue; }
      if (m.def.grips) {
        const p = m.brain.holdAt(m);
        w.x = p.x; w.y = w.fallStartY = p.y;
        w.vx = 0; w.vy = 0;
        w.grounded = true;      // висит спокойно — ход его не ждёт (Worm.settled)
      }
    }
    if (this.turn.state !== STATE.AIM || !this._raidCage(this.turn.activeWorm)) return;
    if (this.isBotTurn()) {
      this._raidClock += dt;
      if (this._raidClock > 0.4) { this._raidClock = 0; this._raidShake(); }
    }
  },

  /** Ход начался здесь: пленнику — короткий ход на прутья. */
  _raidTurnStart() {
    this._raidTurn = this.turn.turnNumber;
    this._raidShakes = 0;
    this._raidClock = 0;
    const w = this.turn.activeWorm;
    if (!w) return;
    for (const m of this.monsters) if (m.alive) m.brain?.turnStart?.(m, w);
    const held = this._raidCage(w);
    if (held) {
      this._raidShakes = CAGE.shakes;
      this.turn.timeLeft = CAGE.time;
      if (w.team === this.myTeamIndex) this.fx.banner(held.def.plea ?? 'Ты в клетке! Тапай — тряси прутья', '#ffb15a', 2200);
    } else if (w.ko) {
      this.walkLeft = 0;
      this.hooksLeft = 0;
      if (w.team === this.myTeamIndex) this.fx.banner('Ты сбит: стрелять можно, ждём друга', '#ff9a9a', 2000);
    }
  },

  /** Касание: тот, чей ход, поднимает лежащего рядом — или его самого поднимает друг. */
  _raidTouch() {
    const a = this.turn.activeWorm;
    if (!a?.alive) return;
    const close = (w) => w !== a && w.alive && Math.hypot(w.x - a.x, w.y - a.y) <= REVIVE_R;
    if (a.ko) {
      const mate = this.worms.find((w) => close(w) && this._raidUp(w) && !this._raidCage(w));
      if (mate) this._raidRevive(a, mate.team);
      return;
    }
    if (this._raidCage(a)) return;
    for (const w of this.worms) if (w.ko && close(w)) this._raidRevive(w, a.team);
  },

  /** Тап или клавиша в свой ход: сидим в клетке — трясём. */
  _raidTap() {
    if (!this.raid || this.turn?.state !== STATE.AIM || this.replaying || this.awaitingPeer?.()) return;
    if (this.turn.currentTeam !== this.myTeamIndex || this.isBotTurn()) return;
    this._raidShake();
  },

  /** Рывок пленника: клетке немного урона; рывки кончились — ход отдан. */
  _raidShake() {
    const w = this.turn.activeWorm;
    const cage = this._raidCage(w);
    if (!cage || this._raidShakes <= 0) return;
    this._raidShakes -= 1;
    cage.damage(CAGE.shake, { x: w.x, y: w.centerY, owner: w, weapon: null });
    this.fx.sound('thunk');
    this.rig.shake(70, 0.003);
    if (w.team === this.myTeamIndex) haptic('tap');
    if (this._raidCage(w) && this._raidShakes <= 0) this.turn.endTurn();
  },

  /** Пленник свободен (клетка сломана, _raidLetGo): кто выручил — тому спасение; сам — ход продолжается. */
  _raidUncaged(m) {
    const w = this._raidPrisoner(m);
    if (!w || w.ko) return;
    const by = m.lastBy ?? this.turn.activeWorm?.team ?? w.team;
    if (by !== w.team) this._raidSaved(by);
    this.fx.callout(w.x, w.y - 64, 'Свобода!', '#8ef0a0', 32);
    this.fx.debris(m.x, m.centerY, 26);
    if (this.turn.state === STATE.AIM && this.turn.activeWorm === w) this.turn.timeLeft = Math.max(this.turn.timeLeft, 20);
  },

  // ------------------------------------------------------------ ход босса

  /** Конец круга, до особого действия: метки, лежащие, клетка, проклятие. */
  _raidRoundEnd() {
    const r = this.raid;
    for (const w of this.worms) if (w.alive && w.ko && w.koRound !== r.round) this._raidFade(w);
    for (const m of this.monsters) {
      const w = m.alive ? this._raidPrisoner(m) : null;
      if (w) this._raidEnv(w, m.def.bite, m.def.cause);
    }
    if (r.curse >= 0) this._raidCurseEnds();
    for (const k of r.marks) this._raidStrike(k);
    r.marks = [];
    this._raidTotemsEnd();
    r.chain = [];
    r.round += 1;
  },

  /** Урон «от места»: не взрыв и не от того, чей ход. */
  _raidEnv(w, amount, cause) {
    const prev = this._blastBy;
    this._blastBy = undefined;
    this._raidEnvNow = true;
    w.damage(amount, cause);
    this._raidEnvNow = false;
    this._blastBy = prev;
  },

  _raidCurseEnds() {
    const w = this.worms.find((x) => x.team === this.raid.curse);
    this.raid.curse = -1;
    if (!this._raidUp(w)) return;
    const mate = this.worms.some((x) => x !== w && x.alive && Math.hypot(x.x - w.x, x.y - w.y) <= CURSE.near);
    if (mate) { this.fx.callout(w.x, w.y - 60, 'Вместе — проклятие снято', '#8ef0a0', 26); return; }
    this.fx.callout(w.x, w.y - 60, 'Проклятие!', '#c69cff', 30);
    this._raidEnv(w, CURSE.hit, 'проклятие');
  },

  /** Удар с неба в метку: из-под ближнего потолка, чтобы остров сверху не спасал. */
  _raidStrike({ x, y }, weapon = RAID_SHOTS.strike) {
    let top = y - 60;
    while (top > y - 640 && !this.terrain.solidAt(x, top - 24)) top -= 12;
    this.projectiles.push(new Projectile(this, x, top, 0, 520, weapon, null));
    this.fx.sound('shot');
  },

  /** Тотемы, сломанные не все, к концу круга встают заново. */
  _raidTotemsEnd() {
    const all = this._raidTotems();
    if (!all.some((t) => t.mem.broken)) return;
    for (const t of all) if (t.mem.broken) { t.mem.broken = 0; t.hp = Math.ceil(t.maxHp / 2); }
    this.raidSay('Близнец поднял тотем! Ломайте за один круг', '#c69cff', 1700);
  },

  /** Тотем сломан (raidBosses.js): последний — рушатся все, босс открыт. */
  _raidTotemBroke(m) {
    const all = this._raidTotems();
    if (all.some((t) => !t.mem.broken)) {
      this.fx.callout(m.x, m.top - 20, 'Сломан! Теперь — близнеца', '#c69cff', 26);
      this._raidSync();
      return;
    }
    for (const t of all) { this.fx.explosion(t.x, t.centerY, 30); t.alive = false; t.busy = false; t.destroyView(); }
    const boss = this.monsters.find((x) => x.def.boss && x.alive);
    if (boss) boss.mem.open = TOTEM_OPEN;
    this.raidSay('Тотемы пали — босс открыт!', '#8ef0a0', 1600);
    this._raidSync();
  },

  /**
   * Особое действие босса (raidBosses.js special). @returns {boolean} false —
   * сейчас не к месту (некого сажать в клетку, тотемы ещё стоят).
   */
  _raidSpecial(what, m, own) {
    const seats = this.match.teams.length;
    const near = (w) => Math.hypot(w.x - m.x, w.y - m.y);
    const free = this.worms.filter((w) => this._raidUp(w) && !this._raidCage(w)).sort((a, b) => near(a) - near(b));
    // Последнего на ногах в клетку не сажают и не проклинают: спасать некому
    const helped = this.worms.filter((w) => w.alive).length > 1 && free.length > 1;
    const target = free.find((w) => w.team === m.mem.aim - 1) ?? free[0];
    if (!target) return false;
    const mark = (w) => this.raid.marks.push({ x: Math.round(w.x), y: Math.round(w.y) });
    if (own.specials?.[what]) return own.specials[what](m, { seats, free, helped, target, mark });
    if (what === 'marks') {
      for (const w of free.slice(0, seats > 2 ? 2 : 1 + (m.mem.rage ? 1 : 0))) mark(w);
      this.raidSay('⚠️ Удар с неба — уходите с меток!', '#ff9a6a', 1500);
      return true;
    }
    if (what === 'cage') {
      if (!helped || this.monsters.some((x) => x.alive && x.kind === 'raid_cage')) return false;
      const c = this.addMonster('raid_cage', target.x, target.y, Math.round(CAGE.hp * (seats > 2 ? 1.2 : 1)));
      this._raidGrab(c, target);
      this.fx.sound('thunk');
      this.raidSay(`${this._raidName(target.team)} в клетке — ломайте прутья!`, '#ffb15a', 1700);
      return true;
    }
    if (what === 'shell') {
      m.mem.shell = 1; m.mem.crack = 0;
      this.raidSay('Краб в панцире: вскрыть — двоим за круг', '#9fd8ff', 1700);
      return true;
    }
    if (what === 'curse') {
      if (!helped) return false;
      this.raid.curse = target.team;
      this.raidSay(`${this._raidName(target.team)} проклят — встаньте рядом!`, '#c69cff', 1700);
      return true;
    }
    if (what === 'totems') return own.canTotems(m) && this._raidRaiseTotems(m, seats);
    if (what === 'drones') {
      const n = seats > 2 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        this.addMonster('drone', int(m.x + (i ? 70 : -70), 40, this.terrain.width - 40), m.y - 30);
      }
      this.raidSay('Дроны! Сбейте, пока не доползли', '#cfd8e8', 1500);
      return true;
    }
    return false;
  },

  /** Тотемы-близнецы: на один меньше, чем игроков (не меньше двух), врозь — одному не успеть. */
  _raidRaiseTotems(m, seats) {
    const rng = subRng(this.seed >>> 0, 0x70e3 + this.turn.turnNumber);
    const n = Math.max(2, seats - 1);     // один игрок запасной: кто-то сбит — остальные справятся
    const busy = [...this.worms.filter((w) => w.alive), ...this.monsters.filter((x) => x.alive)];
    const spots = this._raidSpots().filter((p) => busy.every((o) => Math.hypot(o.x - p.x, o.y - p.y) > 90)
      && !this.terrain.solidInRect(p.x - 20, p.y - 78, p.x + 20, p.y - 6));
    // Каждому бойцу — свой, до которого он достанет: рядом со всеми сразу не встать
    const mates = this.worms.filter((w) => w.alive);
    const put = [];
    for (let i = 0; i < n; i++) {
      const w = mates[i % mates.length];
      const lane = spots.filter((p) => put.every((q) => Math.hypot(q.x - p.x, q.y - p.y) > 240))
        .map((p) => ({ ...p, v: Math.abs(Math.hypot(w.x - p.x, w.y - p.y) - 260) + rng() * 200 }));
      if (lane.length) put.push(lane.reduce((a, b) => (b.v < a.v ? b : a)));
    }
    if (put.length < 2) return false;
    for (const p of put) this.addMonster('raid_totem', p.x, p.y);
    this.raidSay('Тотемы-близнецы: сломайте все за один круг', '#c69cff', 1900);
    return true;
  },

  /** Итог: босс повален — победа каждому из пати; на ногах никого — поражение. */
  raidVictory() {
    const mine = this.myTeamIndex;
    if (!this.monsters.some((m) => m.def.boss && m.alive)) return mine;
    return this.worms.some((w) => this._raidUp(w)) ? null : (mine === 0 ? 1 : 0);
  },

  // ------------------------------------------------------------ боты-друзья

  /** Во что стрелять боту: клетка с другом, тотемы, босс, подползшие дроны. */
  _raidFoes(worm) {
    const rank = (m) => m.brain?.rank?.(m, worm)
      ?? (m.def.boss ? 2 : Math.hypot(m.x - worm.x, m.y - worm.y) < 300 ? 3 : -1);
    return this.monsters.filter((m) => m.alive && rank(m) >= 0)
      .sort((a, b) => rank(a) - rank(b) || Math.hypot(a.x - worm.x, a.y - worm.y) - Math.hypot(b.x - worm.x, b.y - worm.y))
      .map((m) => ({
        x: m.x, y: m.y, centerY: m.centerY, health: Math.min(m.hp, 100), alive: true, team: -1, guard: false, boss: true, monster: m,
        only: m.brain?.only?.(m) ?? null,
      }));
  },

  /**
   * Насколько плохо бойцу стоять в точке (ai/raid.js): далеко от лежащего
   * друга или, под проклятием, от любого; на метке удара — хуже всего.
   */
  _raidCost(worm, x, y) {
    const far = (w) => Math.hypot(w.x - x, w.y - y);
    let cost = 0;
    const down = this.worms.filter((w) => w.alive && w.ko && w !== worm);
    if (down.length) cost += Math.max(0, Math.min(...down.map((w) => far(w) + w.ko * 60)) - REVIVE_R);
    const mates = this.worms.filter((w) => w.alive && w !== worm);
    if (this.raid.curse === worm.team && mates.length) cost += Math.max(0, Math.min(...mates.map(far)) - CURSE.near + 20);
    const cursed = this.raid.curse >= 0 && this.raid.curse !== worm.team && this.worms.find((w) => w.team === this.raid.curse && w.alive);
    if (cursed && !down.length) cost += Math.max(0, far(cursed) - CURSE.near + 20) * 0.6;
    // Совсем уйти некуда — хоть на край метки: там бьёт слабее
    for (const k of this.raid.marks) cost += Math.max(0, 104 - Math.hypot(k.x - x, k.y - y)) * 5;
    for (const m of this.monsters) if (m.alive) cost += m.brain?.cost?.(m, worm, x, y) ?? 0;
    return cost;
  },

  // ------------------------------------------------------------ сеть

  /** Поле raid снимка хода (net/protocol.js captureState). */
  captureRaid() {
    const r = this.raid;
    return {
      ...r, chain: r.chain.slice(), dmg: r.dmg.slice(), saves: r.saves.slice(), marks: r.marks.map((k) => ({ ...k })),
      ko: this.worms.map((w) => w.ko || 0),
      kr: this.worms.map((w) => w.koRound || 0),
      mon: this.monsters.filter((m) => m.alive && m.rid).map((m) => ({
        id: m.rid, k: m.kind, x: Math.round(m.x), y: Math.round(m.y), hp: m.hp, max: m.maxHp, f: m.facing > 0 ? 1 : 0, mem: { ...m.mem },
      })),
    };
  },

  /** Принять поле raid чужого снимка: чудищ сверяем по номеру, лишних убираем. */
  applyRaid(st) {
    const r = this.raid;
    if (!r || !st || typeof st !== 'object') return;
    const n = this.match.teams.length;
    const nums = (a, len) => Array.from({ length: len }, (_, i) => int(a?.[i], 0, 1e6));
    r.round = int(st.round, 1, 999);
    r.ids = int(st.ids, 0, 1e6);
    r.chain = (Array.isArray(st.chain) ? st.chain : []).filter((t) => Number.isInteger(t) && t >= 0 && t < n).slice(0, 4);
    r.dmg = nums(st.dmg, n);
    r.saves = nums(st.saves, n);
    r.curse = int(st.curse, -1, n - 1);
    r.marks = (Array.isArray(st.marks) ? st.marks : []).slice(0, 8).map((k) => ({ x: int(k?.x, 0, 1e4), y: int(k?.y, 0, 1e4) }));
    this.worms.forEach((w, i) => {
      w.ko = w.alive ? int(st.ko?.[i], 0, 9) : 0;
      w.koRound = int(st.kr?.[i], 0, 999);
    });
    const keep = new Set();
    for (const s of (Array.isArray(st.mon) ? st.mon : []).slice(0, 24)) {
      if (!KNOWN.has(s?.k)) continue;
      let m = this.monsters.find((o) => o.alive && o.rid === s.id && o.kind === s.k);
      if (!m) { m = this.addMonster(s.k, int(s.x, 0, 1e4), int(s.y, -1e3, 1e4)); m.rid = int(s.id, 0, 1e6); }
      keep.add(m);
      m.x = int(s.x, 0, 1e4); m.y = int(s.y, -1e3, 1e4); m.vy = 0;
      m.maxHp = int(s.max, 1, 1e5); m.hp = int(s.hp, 0, m.maxHp);
      m.facing = s.f ? 1 : -1;
      m.busy = false; m.walkLeft = 0;
      for (const [k, size] of m.brain?.pack ?? []) m.mem[k] = int(s.mem?.[k], 0, size - 1);
    }
    for (const m of this.monsters) if (m.alive && !keep.has(m)) m.vanish();
    this.monsters = this.monsters.filter((m) => m.alive);
    // Недостающих завёл addMonster — счётчик возвращаем снимку
    r.ids = Math.max(int(st.ids, 0, 1e6), ...this.monsters.map((m) => m.rid ?? 0));
    this._raidSync();
  },

  /**
   * Чудище из записи чужого хода (net/trackPlay.js, тело 'o'): своё — по
   * номеру, незнакомое — новое. info — ['o', вид, здоровье, номер].
   */
  _raidTrackBorn([, kind, max, rid], v) {
    if (!this.raid || !KNOWN.has(kind)) return null;
    let m = this.monsters.find((o) => o.alive && o.rid === rid && o.kind === kind);
    if (!m) { m = this.addMonster(kind, v.x, v.y); m.rid = int(rid, 0, 1e6); }
    m.maxHp = int(max, 1, 1e5);
    return m;
  },

  // ------------------------------------------------------------ виды

  _raidSync() { for (const m of this.monsters) if (m.alive) m.brain?.sync?.(m); },

  /** Проглоченного (raidKit.js hides) не видно — ни у ходящего, ни у зрителя. */
  _raidHide() {
    for (const w of this.worms) {
      const on = Boolean(this._raidCage(w)?.def.hides);
      if (on || w.swallowed) w.setHidden(on);
      w.swallowed = on;
    }
  },

  /** Подпись над чудищем: что с ним и что дальше. */
  _raidLabel(m, text, color) {
    if (!m.label) {
      if (!text) return;
      m.label = this.rig.world(this.add.text(m.x, m.top - 34, '', font(17, 800, color))
        .setOrigin(0.5, 1).setAlign('center').setStroke('#10131a', 5).setDepth(DEPTH.WORM + 3));
    }
    const key = `${text}|${color}`;
    if (m.labelText === key) return;
    m.labelText = key;
    m.label.setText(text).setColor(color);
  },

  /** Не чаще раза за ход: «неуязвим» на каждый осколок — шум. */
  _raidOnce(m, text) {
    if (m.saidAt === this.turn.turnNumber) return;
    m.saidAt = this.turn.turnNumber;
    this.fx.pickup?.(m.x, m.top - 10, text, '#c69cff');
  },

  /** Метки ударов — по состоянию, пересобираются при перемене. */
  _raidMarksView() {
    const r = this.raid, v = this._raidViews;
    const key = r.marks.map((k) => `${k.x}:${k.y}`).join('|');
    if (key !== v.key) {
      v.key = key;
      for (const o of v.marks) o.destroy();
      v.marks = r.marks.map(({ x, y }) => {
        const a = animSprite(this, 'anim_warn', x, y + 6, { size: 72 });
        if (a) return this.rig.world(a.setOrigin(0.5, 0.85).setDepth(DEPTH.FX));
        return this.rig.world(this.add.circle(x, y - 3, 22, 0xff4a2a, 0.35).setStrokeStyle(3, 0xffd166, 0.9).setDepth(DEPTH.FX));
      });
    }
  },

  /**
   * Знаки над бойцами: {team, text, color, r} — проклятие и то, что показывает
   * мозг чудища (raidKit.js sign). r — круг, в который зовут друзей.
   */
  _raidSignsView() {
    const want = this.monsters.map((m) => (m.alive ? m.brain?.sign?.(m) : null));
    if (this.raid.curse >= 0) want.push({ team: this.raid.curse, text: 'ПРОКЛЯТ · друг, встань рядом', color: '#c69cff', r: CURSE.near });
    const views = this._raidViews.signs;
    let n = 0;
    for (const q of want) {
      const w = q && this.worms.find((x) => x.team === q.team && x.alive);
      if (!w) continue;
      const v = views[n++] ??= {
        text: this.rig.world(this.add.text(0, 0, '', font(17, 900)).setOrigin(0.5, 1).setStroke('#10131a', 5).setDepth(DEPTH.WORM + 3)),
      };
      const key = `${q.text}|${q.color}`;
      if (v.key !== key) {
        v.key = key;
        v.ring?.destroy();
        v.ring = zone(this, w.x, w.y, q.r, q.r, parseInt(q.color.slice(1), 16), DEPTH.WORM - 1).setAlpha(0.8);
        v.text.setText(q.text).setColor(q.color);
      }
      v.ring.setPosition(Math.round(w.x), Math.round(w.y));
      const half = v.text.width / 2 + 6;
      v.text.setPosition(Math.round(Math.max(half, Math.min(this.terrain.width - half, w.x))), Math.round(w.y - CFG.WORM_H - 44));
    }
    for (const v of views.splice(n)) { v.ring.destroy(); v.text.destroy(); }
  },

  /** Полоса босса под верхней панелью (relayout зовёт заново). */
  _raidLayout() {
    if (!this.raid) return;
    for (const o of Object.values(this.raidUi ?? {})) o.destroy?.();
    // В альбомной слева лента оружия, справа — «☺» и «⋯»: полоса между ними;
    // в портрете лента во всю ширину — полоса под ней, подсказки ещё ниже
    const W = CFG.VIEW_W, tall = CFG.VIEW_H > W, hud = this.hud, h = 44;
    let y = TOP_H + 6;
    if (tall && hud?.strip) {
      hud.stripEnd ??= hud.stripBottom;
      y = hud.stripEnd + 14;
      hud.stripBottom = y + h;
    }
    const from = !tall && hud?.strip ? hud.stripRight + 14 : 14, to = !tall && hud?.serviceLeft ? hud.serviceLeft - 14 : W - 14;
    const w = Math.round(tall ? W - 28 : Math.min(to - from, W * 0.5, 640));
    const x = Math.round(tall ? 14 : Math.min(Math.max((W - w) / 2, from), to - w));
    const ui = (o, d) => this.rig.ui(o.setScrollFactor(0).setDepth(DEPTH.HUD + d));
    this.raidUi = {
      bg: ui(this.add.image(x, y, bossBarTexture(this, w, h, false)).setOrigin(0), 2),
      bar: ui(this.add.image(x, y, bossBarTexture(this, w, h, true)).setOrigin(0), 3),
      text: ui(this.add.text(x + w / 2, y + h / 2, '', font(22, 900)).setOrigin(0.5).setStroke('#10131a', 5), 4),
      w: { v: w }, k: { v: 1 }, key: { v: '' },
    };
  },

  _raidBar() {
    const u = this.raidUi;
    if (!u?.bar?.active) return;
    const m = this._raidBoss();
    // Жизнь разборного босса — в его частях (raidKit.js bar)
    const { hp, max } = m ? m.brain.bar?.(m) ?? { hp: m.hp, max: m.maxHp } : { hp: 0, max: 1 };
    const key = `${hp}|${this.raid.round}`;
    if (key === u.key.v) return;
    u.key.v = key;
    this.tweens.add({ targets: u.k, v: hp / max, duration: 260, onUpdate: () => u.bar.active && u.bar.setCrop(0, 0, u.w.v * u.k.v, 99) });
    u.text.setText(`${RAID_BOSSES[this.raid.boss].title} ${hp} · круг ${this.raid.round}`);
  },

  // ------------------------------------------------------------ итог

  /** Экран итога: кто сколько нанёс и скольких выручил, спасатель боя, награда. */
  _raidOver(won) {
    const r = this.raid;
    this.gameOverUi = [];
    for (const o of Object.values(this.raidUi ?? {})) o.destroy?.();
    this.raidUi = null;
    for (const w of this.worms) if (w.alive && !w.ko) w.mood = won ? 'worm_win' : 'worm_cry';
    this.fx.raiseBanners();
    this.koLog?.clear();
    const W = CFG.VIEW_W, H = CFG.VIEW_H, cx = W / 2;
    const ui = (o, d = 11) => { this.rig.ui(o.setScrollFactor(0).setDepth(DEPTH.HUD + d)); this.gameOverUi.push(o); return o; };
    ui(this.add.rectangle(0, 0, W, H, 0x070b14, 0.45).setOrigin(0, 0), 9);
    const n = r.dmg.length, row = 38, top = H / 2 - 92 - n * row;
    this._resultCard(H / 2 - top + 74, won ? 0xffc247 : 0xff7b7b);
    ui(this.add.text(cx, top - 38, won ? 'Босс повержен!' : 'Босс победил', font(46, 900, won ? '#ffe27a' : '#ff9a9a')).setOrigin(0.5));
    const best = Math.max(...r.saves);
    r.dmg.forEach((dmg, t) => {
      const y = top + 12 + t * row;
      ui(this.add.text(cx - 280, y, this._raidName(t), font(23, 900, cssColor(TEAM_COLORS[t]))).setOrigin(0, 0.5));
      ui(this.add.text(cx + 80, y, `урон ${dmg}`, font(21, 800, UI.text)).setOrigin(1, 0.5));
      ui(this.add.text(cx + 280, y, best > 0 && r.saves[t] === best ? `спасатель · ${r.saves[t]}` : `спас: ${r.saves[t]}`,
        font(21, 800, best > 0 && r.saves[t] === best ? '#8ef0a0' : UI.textDim)).setOrigin(1, 0.5));
    });
    // По переписке бой открывают и потом: награда — один раз (net/duel.js claimReward)
    const mail = this.net?.isRaid ? this.net : null;
    const paid = !mail || mail.claimReward();
    const daily = paid ? this._recordDaily(won) : null;
    const extra = paid ? recordRaid(r.boss, { won, rounds: r.round }).coins : 0;
    const coins = (daily?.coins ?? 0) + extra;
    ui(this.add.text(cx, H / 2 - 58, [`кругов: ${r.round}`, coins ? `+${coins} монет` : ''].filter(Boolean).join(' · '),
      font(22, 800, UI.accent)).setOrigin(0.5));
    this.fx.sound(won ? 'victory' : 'defeat');
    music.sting(won ? 'victory' : 'defeat');
    if (won) this.fx.confetti();
    haptic(won ? 'win' : 'lose');
    if (paid) {
      track('battle', { mode: 'raid', won, turns: this.turn.turnNumber });
      this.xpGain = gainXp(battleXp({ won, online: Boolean(mail), damage: this.battleStats.damage }).total);
      this._xpResult(this.xpGain);
    }
    this.achToasts.clear();
    checkAchievements({ kills: 0 });
    this._achResult();
    this.time.delayedCall(500, () => {
      if (!this.gameOverUi) return;
      this._mainButton('Ещё раз', () => (mail ? this._raidAgain()
        : this._startNext(raidMatch({ boss: this.match.raid?.boss, seats: this.match.raid?.seats }))), 'again');
      this._sideButton('В меню', () => this.toMenu(), 'menu');
    });
  },
};
