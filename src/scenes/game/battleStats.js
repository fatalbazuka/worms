/**
 * Статистика боя для достижений и «Башни дня»: свои попадания, трюки
 * (длинный выстрел, рикошет, несколько бойцов за раз), одиночные
 * достижения по ходу боя и итог боя для core/achievements.js.
 *
 * Кто зовёт: Worm.damage (onWormHurt), Combat и Gas (_countHit), Combat
 * (_trickShot), Turn (_finishTrick), Result.onGameOver (_achBattleEnd,
 * _recordDaily). Место тостов достижений — _achToastPlace (из Setup),
 * под верхней полосой HUD (TOP_H).
 * На симуляцию не влияет: только считает и показывает.
 */
import { CFG } from '../../config.js';
import { battleEndStats, isLongShot, shotStats } from '../../core/achievements.js';
import { bumpAch, checkAchievements } from '../../platform/achievements.js';
import { recordBattle, bumpDaily } from '../../platform/daily.js';
import { TASK_BY_ID, isLiveStat } from '../../core/daily.js';
import { WEAPONS } from '../../weapons/index.js';
import { TOP_H } from '../../ui/Hud.js';

/** Удары вплотную: к вибрации — короткая пауза и наезд, как у взрыва. */
const MELEE = new Set(['бита', 'апперкот', 'вантуз']);

export const BattleStats = {
  /** Сейчас ходит моя команда — то, что случится, засчитывается мне. */
  _myStrike() {
    return !this.replaying && !this.isBotTurn() && this.turn?.currentTeam === this.myTeamIndex;
  },

  /** Попадание по чужому бойцу в свой ход. */
  _countHit(worm, dmg) {
    if (!this._myStrike() || worm.team === this.myTeamIndex) return;
    this.battleStats.hits++;
    this.battleStats.damage += dmg;
    if (this.turn.weapon?.id === 'grenade') this.battleStats.grenadeHits++;
  },

  /**
   * Итог боя — в задания и кошелёк. Вдвоём на одном телефоне не считаем:
   * там обе стороны свои, и задания выполнялись бы игрой с самим собой.
   * @returns {{coins:number, done:string[]}|null}
   */
  _recordDaily(won) {
    if (!this._vsOpponent) return null;
    this._finishTrick();   // последний выстрел — тоже в задания
    const res = recordBattle({
      ...this.battleStats, battles: 1, wins: won ? 1 : 0, online: this.net?.connected ? 1 : 0,
    }, won);
    return { ...res, done: [...(this._tasksDone ?? []), ...res.done] };
  },

  /** Задания, которые засчитываются сразу: выполнил — плашка, как у достижения. */
  _bumpTasks(stats) {
    if (!this._achSolo) return;
    const live = Object.fromEntries(Object.entries(stats).filter(([k]) => isLiveStat(k)));
    if (!Object.keys(live).length) return;
    const done = bumpDaily(live);
    if (!done.length) return;
    (this._tasksDone ??= []).push(...done);
    if (this.gameOverUi) return;
    this.achToasts?.push(done.map((id) => ({ ...TASK_BY_ID[id], task: true })));
  },

  /**
   * Враг выбит: чем — в задание оружия. Задели его в этот ход — по
   * последнему удару, если он мой (мина и огонь перчика добивают и в ход
   * соперника); столкнули без урона в мой ход — по оружию в руке.
   */
  _taskKill(worm) {
    const hit = worm.lastHit;
    const now = hit && hit.turn === this.turn.turnNumber;
    if (now ? hit.team !== this.myTeamIndex : !this._myStrike()) return;
    const w = now ? WEAPONS.find((x) => x.name === hit.weapon) : this.turn.weapon;
    if (w) this._bumpTasks({ [`kill_${w.id}`]: 1 });
  },

  /**
   * Идут ли бои в достижения. Как и задания — только против бота или
   * человека: вдвоём на одном телефоне обе стороны свои. И не в обучении:
   * новичку там нужен один выстрел, а не плашки.
   */
  get _achSolo() {
    return this._vsOpponent && !this.match.tutorial;
  },

  /** Где встать плашке достижения: под лентой оружия, сбоку от плашки хода. */
  _achToastPlace() {
    const W = CFG.VIEW_W, H = CFG.VIEW_H;
    const top = this.hud?.compact ? TOP_H + 98 : TOP_H + 16;
    // В портрете плашка «Твой ход» ниже, на трети экрана, — можно по центру;
    // в ландшафте она под лентой, поэтому — слева
    if (H > W) return { x: W / 2, y: top + 40, center: true };
    return { x: 16 + (CFG.CORNER || 0), y: top, center: false };
  },

  /** Идёт ли сейчас свой выстрел, из которого может выйти трюк. */
  _trickLive() {
    const t = this._trick;
    return Boolean(t) && !this.replaying && t.turn === this.turn.turnNumber
      && this.turn.currentTeam === this.myTeamIndex;
  },

  /** Свой выстрел: запомнить, как стрелял (на тросе, с батута, откуда). */
  _trickShot(w) {
    if (!this._achSolo || !this._myStrike() || !w) return;
    // Трюк — один выстрел: второй выстрел дробовика считается отдельно
    this._finishTrick();
    this._trick = {
      turn: this.turn.turnNumber, hit: new Set(), kills: 0, drowns: 0, far: false, back: false,
      weapon: this.turn.weapon?.id ?? null,
      // Авиаудар бьёт в выбранную точку — «через полкарты» им не считается
      targeted: Boolean(this.turn.weapon?.targeted),
      hang: Boolean(w.hang),
      // С батута — летит после пружины в этот же ход, ещё не приземлился
      sprung: !w.grounded && !w.hang && w.sprungTurn === this.turn.turnNumber,
      x: w.x, y: w.centerY,
    };
  },

  /** Бойцу досталось (Worm.damage): для трюков и «Ни царапины». */
  onWormHurt(w, amount, cause = '') {
    if (amount <= 0) return;
    // Кто задел — и в показе чужого хода: гибель по снимку назовёт причину
    // («добит: Базука (соперник)»), а не безликое «выбыл». Трюки и «Ни
    // царапины» — только свои
    this._noteHit(w, cause);
    this._blogWorm(w, amount, cause === 'падение' ? 'fall' : 'hit');
    // Удар без взрыва (бита, вантуз, огонь, газ, падение) тоже отдаёт в руку;
    // внутри взрыва _blastBy задан, и там отдача своя (combat.explode)
    if (this._blastBy === undefined) {
      this.hapticHurt(w);
      if (MELEE.has(cause) && !this.replaying && !this.fastForward) {
        this.rig.punch(0.03, 170);
        this._stop = performance.now() + 80;
      }
    }
    if (this.replaying) return;
    // Задели врага не взрывом (бита, вихрь, вантуз…) — это не промах: над стрелком не смеются
    if (this._turnShot && w.team !== this._turnShot.team && cause !== 'падение') this._turnShot.hits++;
    if (w.team === this.myTeamIndex) this._myHurt = true;
    else if (this._trickLive()) {
      const t = this._trick;
      t.hit.add(w);
      if (!t.far && !t.targeted && isLongShot(Math.hypot(w.x - t.x, w.centerY - t.y), CFG.WORLD_W, CFG.WORLD_H)) {
        t.far = true;
        // Дальний выстрел — комбо: выкрик, замедление, бонус (combat._combo)
        this._combo?.('Через полкарты!', '#ffd166', w.x, w.centerY - 70, 36);
      }
    }
  },

  /** Ход отыгран или бой кончился: что вышло из своего выстрела — в трюки. */
  _finishTrick() {
    const t = this._trick;
    this._trick = null;
    if (!t) return;
    const add = shotStats({
      weapon: t.weapon, hang: t.hang, sprung: t.sprung, hits: t.hit.size,
      kills: t.kills, drowns: t.drowns, far: t.far, back: t.back,
    });
    if (Object.keys(add).length) { bumpAch(add); this._bumpTasks(add); }
  },

  /**
   * Конец боя: победы, добитые, «Блиц», «На волоске», «Ни царапины» — и
   * заодно вехи по прогрессу (уровень, звёзды, главы уже записаны).
   */
  _achBattleEnd(winner) {
    this._finishTrick();
    if (!this._achSolo) { checkAchievements(); return; }
    const mine = this.worms.filter((w) => w.team === this.myTeamIndex);
    // В сети урон своим приходит снимком мимо Worm.damage — сверяем ещё и
    // здоровье с тем, что было на старте
    const hurt = this._myHurt || mine.some((w) => !w.alive || w.health < (this._hpAtStart?.get(w) ?? w.health));
    checkAchievements(battleEndStats({
      won: winner >= 0 && winner === this.myTeamIndex, mode: this.match.mode, myTurns: this.myTurns, hurt,
      mine: mine.map((w) => ({ alive: w.alive, health: w.health })), kills: this.battleStats.kills,
    }));
  },
};
