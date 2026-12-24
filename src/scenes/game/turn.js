import { rouletteWeapon } from '../../core/roulette.js';
import { rangeBalance } from '../../core/rangeBalance.js';
/**
 * Ход: кто может действовать, случайность и ветер хода, начало и конец
 * хода, патроны по правилам и «Арсенал боя», победа (с задачей миссии и
 * боссом), ход монстров и событий места.
 *
 * Кто зовёт: core/TurnManager.js — beginTurnRandom, rollWind, onTurnBegin,
 * onTurnResolved, checkVictory, runMonsters, monstersBusy, landing (часто
 * как scene.x?.(): переименование молча выключит хук); canAct/canPlayerAct
 * — ui/*, бот, тесты; GameScene.create() — _applyAmmoRules, _applyLoadout;
 * Monster — onMonsterDied.
 *
 * Аффикс боя (entities/BattleAffix.js): turnStart — из beginTurnRandom (у
 * обоих клиентов), ветер «Шторма» — в rollWind, фаза конца хода — в
 * runMonsters (у ходившего, и в сети), его ожидание — в monstersBusy.
 *
 * ДЕТЕРМИНИЗМ: beginTurnRandom (turnRng = subRng(seed, номер хода)),
 * rollWind (turnRng.range и, при windRange, ещё один turnRng()),
 * _applyAmmoRules и _applyLoadout (патроны — по индексу в WEAPONS, оружие
 * ищется по id) — порядок и число вызовов не менять.
 */
import { CFG, DEPTH } from '../../config.js';
import { subRng } from '../../core/rng.js';
import { STATE } from '../../core/TurnManager.js';
import { weaponIcon, fitScale } from '../../core/assets.js';
import { arsenalOf, battleLoadout, loadoutApplies, loadoutAmmo, WORKSHOP_WEAPON_COUNT } from '../../core/loadout.js';
import { WEAPONS } from '../../weapons/index.js';
import { MISSION_BY_ID } from '../../campaign/missions.js';
import { checkObjective, snapshot } from '../../campaign/objectives.js';
import { font, UI } from '../../ui/theme.js';
import { haptic } from '../../platform/telegram.js';
import { voice } from '../../audio/Voice.js';
import { tr } from '../../i18n/index.js';

export const Turn = {
  /**
   * Можно ли сейчас действовать вообще — этим пользуется и бот.
   * Ход чужой команды в сети сюда не попадает: там действует соперник.
   */
  canAct() {
    // Сцена ждёт боевые картинки (GameScene.preload) — хода ещё нет
    if (!this.turn) return false;
    if (this.turn.state !== STATE.AIM) return false;
    if (this.replaying) return false;         // идёт показ чужого хода
    if (this.net?.isDuel && !this.net.ready) return false;   // дуэль: история ещё восстанавливается
    if (this.waitingPeer) return false;        // соперник ещё не пришёл
    // Живой бой после (пере)спаривания: пока не пришёл полный снимок
    // соперника, ход не наш — снимок применится безусловно и сотрёт
    // сделанное. Часы идут: не придёт снимок — ход истечёт сам, а не повиснет
    if (this.unsyncedPeer) return false;
    if (this.landing()) return false;          // десант ещё в воздухе
    if (this.turn.activeWorm?.skipping) return false;  // замёрз — ход пропускает
    if (this.raid && this._raidCage(this.turn.activeWorm)) return false;   // в клетке — только трясёт прутья
    // В сетевой партии ходит только тот, чья команда сейчас на очереди
    // (в дуэли с ботом его ход разыгрывается здесь — тогда на очереди он)
    if (this.net?.connected && (this.net.recTeam ?? this.net.myTeam) !== this.turn.currentTeam) return false;
    return true;
  },

  /**
   * Можно ли действовать игроку. Отличается от canAct ровно одним: пока
   * ходит бот, кнопки и клавиши молчат — иначе игрок «помогал» бы ему
   * целиться, и ход уходил бы в никуда.
   */
  canPlayerAct() {
    // Показ решения «Задачи дня» стреляет сам — игрок только смотрит
    return this.canAct() && !this.isBotTurn() && !this.match.puzzle?.demo;
  },

  /** Кто-то ещё спускается на парашюте: ход не начинается и часы стоят. */
  landing() {
    return Boolean(this.worms?.some((w) => w.alive && w.parachuting));
  },

  /** Ветер хода (rollWind; по сети и в дуэли — из снимка соперника). */
  setWind(v) { this.wind = v; },

  /**
   * Новый поток случайности на ход. Журнал взрывов здесь не трогаем: он
   * доживает до снимка, который уходит уже после передачи очереди.
   * ДЕТЕРМИНИЗМ: случайность хода — функция (зерно, номер хода).
   */
  beginTurnRandom(turnNumber) {
    this.turnRng = subRng(this.seed, turnNumber);
    // Аффикс боя: начало хода у обоих клиентов (поток хода не трогает)
    this.battleAffix?.turnStart(turnNumber);
  },

  /**
   * Ветер на ход. Обычно случайный, но миссия может задать свой диапазон
   * или прибить ветер намертво — на этом построена «Пристрелка».
   * ДЕТЕРМИНИЗМ: turnRng после ящика (maybeDropCrate), до resetAim.
   */
  rollWind() {
    if (Number.isFinite(this.rules.wind)) return this.setWind(this.rules.wind);
    // Аффикс «Шторм»: свой ветер, но из того же числа потока хода
    const gale = this.battleAffix?.wind(this.turnRng, this.turn.turnNumber);
    if (Number.isFinite(gale)) return this.setWind(gale);
    const [lo, hi] = this.rules.windRange ?? [CFG.WIND_MIN, CFG.WIND_MAX];
    // Диапазон вида [190, 300] означает «сильно, в любую сторону»
    const v = this.turnRng.range(lo, hi);
    const sign = this.rules.windRange && lo > 0 ? (this.turnRng() < 0.5 ? -1 : 1) : 1;
    this.setWind(v * sign);
  },

  /**
   * Начало хода (TurnManager.begin, после ветра и сброса прицела): боту
   * нужен чистый план, чужой ему не годится; замёрзший пропускает ход;
   * свои ходы — в счёт для звёзд.
   */
  onTurnBegin() {
    for (const b of this.bots ?? []) b?.reset();
    this.fx.lastBlast = null;      // камера — к новому бойцу
    if (this.rules.roulette) this._spinRoulette();
    // Замёрзший боец ход пропускает — и оттаивает
    const fw = this.turn.activeWorm;
    if (fw?.frozen) {
      fw.frozen = false;
      fw.skipping = true;
      this.fx.banner('Заморожен — ход пропущен', '#9fd8ff', 1300);
      this.fx.flare(fw.x, fw.centerY, 'ice', 1);
      const turn = this.turn.turnNumber;
      this.time.delayedCall(1100, () => {
        fw.skipping = false;
        if (this.turn.turnNumber === turn && this.turn.state === STATE.AIM) this.turn.endTurn();
      });
    }
    if (this.turn.currentTeam === this.myTeamIndex) this.myTurns++;
    // Здоровье на старте — для «Ни царапины»
    this._hpAtStart ??= new Map(this.worms.map((w) => [w, w.health]));
    // Тот, чей ход, подпрыгивает на месте: глаз сразу находит своего
    const active = this.turn.activeWorm;
    if (active) active.squash = -0.9;
    // Твой ход — короткий сигнал в руку: телефон можно не держать перед глазами
    if (this.isLocalTeam(this.turn.currentTeam) && !this.botFor(this.turn.currentTeam)) haptic('turn');
  },

  /** «Рулетка» (core/roulette.js): в руках у стороны хода — только ствол этого круга и «Окопаться». */
  _spinRoulette() {
    const { turn } = this;
    const team = turn.currentTeam;
    const i = WEAPONS.findIndex((w) => w.id === rouletteWeapon(this.seed, turn.turnNumber));
    WEAPONS.forEach((w, k) => { if (w.id !== 'guard') turn.ammo[team][k] = k === i ? 1 : 0; });
    turn.shotsLeft = turn.weapon.shots;   // выбор ниже не должен упереться в недострелянный дробовик
    turn.setWeaponIndex(i);
    this.fx.banner(`Барабан: ${tr(WEAPONS[i].name)}`, '#ffd166', 1600);
  },

  /**
   * Ход отыгран и очередь передана — отдаём второму игроку итог (снимок
   * состояния; журнал воронок хода — в нём, потом обнуляется).
   */
  onTurnResolved(actedTeam) {
    // Соперник стрелял и никого не задел — над ним смеются
    const shot = this._turnShot;
    this._turnShot = null;
    this.clip?.finish();
    // Свой ход отыгран: трюк, если вышел, — плашкой, пока помнится выстрел
    this._finishTrick();
    if (shot && shot.team === actedTeam && shot.hits === 0 && !this.gameOverUi && !this.raid) {
      const mockers = this.worms.filter((w) => w.alive && w.team !== actedTeam);
      for (const w of mockers) w.taunt();
      if (mockers.length) voice.say('laugh', { team: mockers[0].team });
    }
    this.net?.sendState(actedTeam);
    this.explosionLog = [];
  },

  /**
   * Патроны по правилам партии: «Окопаться» только с тактикой,
   * rules.unlimited («Полигон»), rules.ammo/enemyAmmo, rules.only. ДЕТЕРМИНИЗМ: до _applyLoadout.
   */
  _applyAmmoRules() {
    // «Окопаться» — только в партиях с тактикой
    const gi = WEAPONS.findIndex((w) => w.id === 'guard');
    if (gi >= 0 && !this.tactics) this.turn.ammo.forEach((row) => { row[gi] = 0; });
    const set = (team, table) => {
      if (!table) return;
      for (const [id, count] of Object.entries(table)) {
        const i = WEAPONS.findIndex((w) => w.id === id);
        if (i >= 0 && this.turn.ammo[team][i] !== null) this.turn.ammo[team][i] = count;
      }
    };
    this.match.teams.forEach((t, team) => {
      // «Полигон»: у человека всё оружие без счёта (кроме «Окопаться» без тактики)
      if (this.rules.unlimited && t.control !== 'bot') {
        WEAPONS.forEach((w, i) => { if ((i < WORKSHOP_WEAPON_COUNT || rangeBalance(this)) && (i !== gi || this.tactics)) this.turn.ammo[team][i] = null; });
      }
      set(team, t.control === 'bot' ? this.rules.enemyAmmo : this.rules.ammo);
      // На уроке 3 оставляем только дальнобойные варианты, которыми можно
      // добить мишень. Обычное испытание и обучение с клавиатуры те же.
      if (this.coachLessons && this.match.lesson === 3 && t.control === 'human') {
        const lessonAmmo = { bazooka: null, grenade: null, shotgun: null };
        WEAPONS.forEach((w, i) => { this.turn.ammo[team][i] = w.id in lessonAmmo ? lessonAmmo[w.id] : 0; });
      }
      // rules.only: у игрока остаётся только это оружие (испытание «Только граната»)
      if (t.control !== 'bot' && Array.isArray(this.rules.only)) {
        WEAPONS.forEach((w, i) => { if (!this.rules.only.includes(w.id)) this.turn.ammo[team][i] = 0; });
      }
    });
  },

  /**
   * «Арсенал боя»: обеим сторонам — те же оружия по зерну партии
   * (core/loadout.js): пять в бою с ботом, восемь — с человеком (онлайн и
   * дуэль); у дуэлей, начатых до COMPAT 5 (rules.arsenal 1), — прежние
   * три и пять из прежних стволов. В сети у обоих зерно одно, а патроны
   * сверяет снимок хода.
   * ДЕТЕРМИНИЗМ: добавляет поверх _applyAmmoRules, набор — от зерна.
   */
  _applyLoadout() {
    this.loadout = [];
    this.loadoutIdx = [];
    if (!loadoutApplies(this.match)) return;
    // С человеком (онлайн, дуэль) арсенал шире
    // (и вдвоём на одном телефоне: бота в партии нет)
    const pvp = this.match.mode === 'online' || this.match.mode === 'duel' || this.match.mode === 'raid'
      || !this.match.teams.some((t) => t.control === 'bot');
    const ars = arsenalOf(this.rules);
    this.loadout = battleLoadout(this.seed, WEAPONS, pvp ? ars.pvp : ars.size, ars.count);
    this.loadoutIdx = this.loadout.map((id) => WEAPONS.findIndex((w) => w.id === id));
    for (const row of this.turn.ammo) {
      for (const i of this.loadoutIdx) if (row[i] !== null) row[i] += loadoutAmmo(WEAPONS[i]);
    }
    // В дуэли плашку показываем только в начале партии: открывают её десятки раз
    if (this.match.mode === 'duel' && (this.registry.get('duel')?.turns?.length ?? 0) >= 2) return;
    this.time.delayedCall(this.raid ? 3700 : this.variant?.intro || this.isleLayout ? 3300 : 700, () => this._announceLoadout());
    this._cardsWait = true;   // подсказки «один раз» ждут, пока плашка покажется (_tipsTick)
  },

  /** Плашка «Арсенал боя: …» с иконками — на пару секунд, бою не мешает. */
  _announceLoadout() {
    this._cardsWait = false;
    if (!this.loadout.length || this.gameOverUi || !this.sys.isActive()) return;
    const W = CFG.VIEW_W, H = CFG.VIEW_H;
    // Карточка аффикса выходит тогда же, над плашкой (BattleAffix.showCard):
    // в портрете им тесно не бывает, в ландшафте плашка встаёт ниже
    const y = Math.round(H * (H > W ? 0.4 : this.battleAffix ? 0.62 : 0.44));
    this.cardsUntil = this.time.now + 2700;
    const parts = [];
    const add = (o, d = 6) => { this.rig.ui(o.setScrollFactor(0).setDepth(DEPTH.HUD + d)); parts.push(o); return o; };
    const g = add(this.add.graphics(), 5);
    const title = add(this.add.text(0, y - 30, this.raid ? 'Арсенал боя — у всей пати' : 'Арсенал боя — у обеих сторон', font(20, 800, '#ffe27a')).setOrigin(0.5));
    // Ряд: иконка и название каждого оружия
    const row = this.loadoutIdx.map((i) => {
      const wpn = WEAPONS[i];
      const key = weaponIcon(this, wpn);
      const icon = key ? add(this.add.image(0, y + 14, key).setScale(fitScale(this, key, 40))) : null;
      const n = this.turn.ammo[this.myTeamIndex >= 0 ? this.myTeamIndex : 0][i];
      const name = add(this.add.text(0, y + 14, `${wpn.name}${n > 1 ? ` ×${n}` : ''}`, font(20, 800, UI.text)).setOrigin(0, 0.5));
      return { icon, name, w: (icon ? 46 : 0) + name.width };
    });
    const gap = 26;
    // Пять-восемь оружий в одну строку на телефоне не влезают — по три в
    // строке; в ландшафте — по четыре-пять
    const per = H > W ? 3 : (row.length > 5 ? 4 : 5);
    const lines = [];
    for (let i = 0; i < row.length; i += per) lines.push(row.slice(i, i + per));
    const lineH = 46;
    let total = 0;
    lines.forEach((line, li) => {
      const lw = line.reduce((a, r) => a + r.w, 0) + gap * (line.length - 1);
      total = Math.max(total, lw);
      let x = W / 2 - lw / 2;
      const ly = y + 14 + li * lineH;
      for (const r of line) {
        if (r.icon) { r.icon.setPosition(x + 20, ly); x += 46; }
        r.name.setPosition(x, ly);
        x += r.name.width + gap;
      }
    });
    title.setX(W / 2);
    const bw = Math.max(total, title.width) + 48, bh = 104 + (lines.length - 1) * lineH;
    g.setPosition(W / 2, y);
    g.fillStyle(0x10131a, 0.88).fillRoundedRect(-bw / 2, -56, bw, bh, 20);
    g.lineStyle(3, 0xffd23f, 0.85).strokeRoundedRect(-bw / 2, -56, bw, bh, 20);
    // Не влезло (узкий портрет) — сжимаем всю плашку
    const k = Math.min(1, (W - 24) / bw);
    for (const o of parts) { o.setPosition(W / 2 + (o.x - W / 2) * k, y + (o.y - y) * k); if (o !== g) o.setScale(o.scaleX * k); }
    g.setScale(k);
    for (const o of parts) o.setAlpha(0);
    this.tweens.add({ targets: parts, alpha: 1, duration: 220 });
    this.tweens.add({
      targets: parts, alpha: 0, delay: 2300, duration: 400,
      onComplete: () => parts.forEach((o) => o.destroy()),
    });
  },

  /**
   * Итог миссии по её задаче. У кампании победа не всегда «выбить всех»:
   * бывает «продержаться», «без потерь», «уложиться в N ходов».
   * @returns {'win'|'lose'|null}
   */
  missionOutcome() {
    if (this.match.mode !== 'campaign') return null;
    const mission = MISSION_BY_ID[this.match.missionId];
    if (!mission?.objective) return null;
    return checkObjective(mission.objective, snapshot({
      turn: this.turn.turnNumber,
      playerTeam: this.myTeamIndex,
      worms: this.worms,
      teams: this.match.teams,
    }));
  },

  /**
   * null — играем дальше; иначе индекс победившей команды или -1 (ничья).
   * atTurnEnd — зовёт TurnManager.next (ход затих); без него — гибель
   * посреди хода (Combat.onWormDied): «Задача дня» решается только в конце.
   */
  checkVictory(atTurnEnd = false) {
    // «Задача дня» (game/puzzle.js): один выстрел, итог — по цели задачи
    if (this.match.mode === 'puzzle') {
      const v = this.puzzleOutcome(atTurnEnd);
      if (v === 'win') return this.myTeamIndex;
      if (v === 'lose') return this.myTeamIndex === 0 ? 1 : 0;
      return null;
    }
    // «История» (game/story.js): союзы, босс, «продержаться»
    if (this.match.mode === 'story') return this.storyVictory(atTurnEnd);
    // «Осада» (game/siege.js): конец — только когда свои кончились
    if (this.match.mode === 'siege') return this.siegeVictory();
    // «Пати на босса» (game/raid.js): повалили — победа всем, все лежат — конец
    if (this.raid) return this.raidVictory();
    // Бой с Великаном: повалил — победа, выбили своих — поражение
    if (this.match.boss) {
      const mine = this.myTeamIndex;
      if (!this.teamAlive(mine)) return mine === 0 ? 1 : 0;
      return this.monsters.some((m) => m.def.boss && m.alive) ? null : mine;
    }
    // Задача миссии решает раньше обычного «кого выбили»
    const outcome = this.missionOutcome();
    if (outcome === 'win') return this.myTeamIndex;
    if (outcome === 'lose') return this.myTeamIndex === 0 ? 1 : 0;

    const alive = [];
    for (let t = 0; t < CFG.TEAMS; t++) if (this.teamAlive(t)) alive.push(t);
    if (alive.length === 1) return alive[0];
    if (alive.length === 0) return -1;
    return null;
  },

  /**
   * Ход монстров (зовёт TurnManager, когда ход бойца затих). Слизни
   * ползут, Великан кидает камень. @returns {boolean} есть ли чего ждать
   */
  runMonsters() {
    // Аффикс боя — и в сети: фазу считает ходивший, итог уходит снимком
    let any = Boolean(this.battleAffix?.endTurn(this.turn.turnNumber));
    if (this.net && !this.raid) return any;
    for (const m of [...this.monsters]) if (m.alive && m.act()) any = true;
    // Событие места: метель, извержение, метеориты (ui/Ambience.js)
    if (this.affixes?.run(this.turn.turnNumber)) any = true;
    // «Осада»: волна отбита — ещё не конец хода, дальше держит _siegeHold
    if (this.siege && this._siegeDone()) any = true;
    return any;
  },

  /** Ещё идёт ход монстров или событие места — TurnManager ждёт. */
  monstersBusy() {
    if (this.affixes?.busy || this.battleAffix?.busy) return true;
    return this.monsters.some((m) => m.alive && m.busy) || (Boolean(this.siege) && this._siegeHold());
  },

  /** Монстр погиб (Monster): босс — победная вибрация. */
  onMonsterDied(m) {
    if (m.def.boss) haptic('win');
    // В «Осаде» чудища — вместо бойцов: идут и в задания дня
    if (this.siege && m.hp <= 0) { this.siege.kills += 1; this.battleStats.kills++; }
  },
};
