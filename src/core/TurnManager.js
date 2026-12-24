/**
 * Очередь ходов: AIM (ходит и целится) → FLYING (снаряд в воздухе) →
 * RESOLVE (всё успокаивается: газ, монстры) → следующая команда; в конце
 * — OVER. Здесь же патроны команд, выбранное каждой командой оружие,
 * курсоры бойцов, выстрелы хода (у дробовика два), окна отхода и часы.
 *
 * Кто зовёт: GameScene (создаёт после CFG.TEAMS, update каждый кадр,
 * onFired после выстрела, endTurn), HUD и арсенал (setWeaponIndex),
 * бот, net/protocol (forceTurn — очередь по сети, ammo в снимке).
 *
 * Сеть: очередь считает не каждый клиент сам. Ходивший сам передаёт ход
 * (next → _activate: поток случайности хода, ящик, ветер) и шлёт снимок;
 * второй принимает её через forceTurn — только поток случайности, ящики и
 * ветер приходят снимком. Пока ждём соперника (scene.awaitingPeer),
 * очередь не двигаем сами.
 *
 * Сцена, на которую опирается очередь: checkVictory, teamAlive, worms,
 * clearGuard, beginTurnRandom, maybeDropCrate, rollWind, resetAim,
 * onTurnBegin, frameTurn, followTarget, hud.setWeaponIndex, fx (sound,
 * banner, turnPlate), haptic, isBotTurn, isLocalTeam, bots, net,
 * fastForward, landing, awaitingPeer, holdForPeer, tickHazards,
 * runMonsters, monstersBusy, barrelsPending, projectiles, tactics,
 * onRetreat, onTurnResolved, cancelCharge, aim.cancel, onGameOver, turnTime.
 *
 * Подводные камни:
 *   • строки STATE ('aim', 'flying', …) сравнивают как литералы
 *     net/protocol.js и WormView._syncHeld;
 *   • ammo — [команда][индекс оружия] в порядке WEAPONS (null — бесконечно),
 *     едет в снимке и в свёртке (protocol.mixAmmo);
 *   • массивы по командам размером CFG.TEAMS — на момент создания.
 */
import { CFG, TEAM_COLORS, TEAM_NAMES } from '../config.js';
import { WEAPONS } from '../weapons/index.js';
import { STANDARD_WEAPON_COUNT } from './loadout.js';

/** Тактика: секунд на отход после выстрела. */
export const RETREAT_AFTER_SHOT = 3;

export const STATE = {
  AIM: 'aim',         // игрок ходит и целится
  FLYING: 'flying',   // снаряд в воздухе
  RESOLVE: 'resolve', // ждём, пока всё успокоится
  OVER: 'over',       // игра окончена
};

/** Очередь ходов: команды по кругу, свой таймер хода (scene.turnTime, с) и ветер на каждый ход. */
export class TurnManager {
  constructor(scene) {
    this.scene = scene;
    this.state = STATE.RESOLVE;
    this.currentTeam = 0;
    this.activeWorm = null;
    this.timeLeft = this.scene.turnTime ?? CFG.TURN_TIME;   // секунд до конца хода
    this.resolveTimer = 0;
    this.quietTimer = 0;       // сколько длится затишье в разборе хода
    this.flyTimer = 0;
    this.holdTimer = 0;     // сколько ждём ход соперника
    this.weaponIndex = 0;
    // Что держала в руках каждая команда: ход соперника не меняет твоё оружие
    this.teamWeapon = new Array(CFG.TEAMS).fill(0);
    this.shotsLeft = 1;     // сколько выстрелов осталось этим ходом
    this.retreating = false;   // заряд поставлен, осталось уйти
    this.teamCursor = new Array(CFG.TEAMS).fill(0);
    this.turnNumber = 0;
    // Патроны общие на команду, как в оригинале
    this.ammo = Array.from({ length: CFG.TEAMS }, () =>
      WEAPONS.map((w) => w.startAmmo));
  }

  /** Сколько осталось у текущей команды. Infinity — безлимитное оружие. */
  ammoOf(index, team = this.currentTeam) {
    const n = this.ammo[team][index];
    return n === null ? Infinity : n;
  }

  addAmmo(index, count, team = this.currentTeam) {
    if (this.ammo[team][index] === null) return;
    this.ammo[team][index] += count;
  }

  /** Индекс случайного оружия с конечным запасом — для ящика (старые ящики без weaponIndex). */
  randomCrateWeapon(rng) {
    const limited = WEAPONS.slice(0, STANDARD_WEAPON_COUNT).map((w, i) => (w.startAmmo === null ? -1 : i))
      .filter((i) => i >= 0);
    return limited[rng.int(0, limited.length - 1)];
  }

  get weapon() { return WEAPONS[this.weaponIndex]; }

  /** Выбрать оружие текущей команды (HUD, арсенал, клавиши, бот). */
  setWeaponIndex(i) {
    if (i < 0 || i >= WEAPONS.length) return;
    if (this.ammoOf(i) <= 0) return;      // пустое оружие не выбирается
    // Дробовик выстрелил первый раз — ствол до конца хода не меняется:
    // выбор заново взводил выстрелы хода, и за тот же ход уходило второе
    // оружие (или ещё два выстрела дробовика)
    if (this.shotsLeft > 0 && this.shotsLeft < this.weapon.shots) return;
    const changed = i !== this.weaponIndex;
    this.weaponIndex = i;
    this.teamWeapon[this.currentTeam] = i;
    this.shotsLeft = WEAPONS[i].shots;
    this.scene.fx?.sound('select');
    if (!this.scene.isBotTurn?.()) this.scene.haptic?.('select');
    this.scene.hud.setWeaponIndex(i);
    // Игрок взял другой ствол — строка «что он делает» (Hud.weaponTip)
    if (changed && !this.scene.isBotTurn?.() && this.scene.canPlayerAct?.()) this.scene.hud.weaponTip?.(WEAPONS[i]);
  }

  /** Списать патрон текущего оружия (бесконечное не тратится). */
  spendAmmo() {
    const i = this.weaponIndex;
    if (this.ammo[this.currentTeam][i] === null) return;
    this.ammo[this.currentTeam][i] = Math.max(0, this.ammo[this.currentTeam][i] - 1);
  }

  /** Первый ход. */
  begin(startTeam = 0) {
    this.currentTeam = startTeam;
    this.setWeaponIndex(0);
    this._activate(startTeam, /* advanceTeam */ false);
  }

  /** Передать ход следующей команде. */
  next() {
    // true — ход затих: «Задача дня» сверяет цель только здесь (game/turn.js)
    const winner = this.scene.checkVictory(true);
    if (winner !== null) { this._gameOver(winner); return; }
    this._activate(this.currentTeam, /* advanceTeam */ true);
  }

  /** Начать ход сам: следующая живая команда, её боец по кругу, поток хода, ящик, ветер. */
  _activate(fromTeam, advanceTeam) {
    let team = fromTeam;
    if (advanceTeam) {
      for (let i = 1; i <= CFG.TEAMS; i++) {
        const t = (fromTeam + i) % CFG.TEAMS;
        if (this.scene.teamAlive(t)) { team = t; break; }
      }
    }
    const worm = this._pickWorm(team);
    if (!worm) {
      const winner = this.scene.checkVictory();
      this._gameOver(winner);
      return;
    }

    this.currentTeam = team;
    this.activeWorm = worm;
    this.turnNumber++;
    this.monstersActed = false;
    this._resetTurn(team);

    // У команды — её оружие; могло кончиться — откатываемся на доступное
    this._takeWeapon(this.teamWeapon[team] ?? 0);

    // Случайность хода — функция от (зерно, номер хода), а не общий поток:
    // лишний вызов генератора у одного из игроков разъехал бы всю партию.
    this.scene.beginTurnRandom(this.turnNumber);
    this.scene.maybeDropCrate();
    // Ветер разыгрывает сцена: у миссии он может быть свой или вовсе нулевой
    this.scene.rollWind();
    this.scene.resetAim();
    this.scene.onTurnBegin?.();

    this._focus(worm, team);
  }

  /**
   * Сбросить часы и флаги нового хода (общая часть _activate и forceTurn).
   * monstersActed сбрасывает только _activate, holdTimer — только forceTurn:
   * монстры бывают лишь без сети, а ждать соперника в свой ход некого.
   */
  _resetTurn(team) {
    this.hazardsActed = false;
    this.retreated = false;
    this.scene.clearGuard?.(team);
    this.timeLeft = this.scene.turnTime ?? CFG.TURN_TIME;
    this.state = STATE.AIM;
    this.retreating = false;
  }

  /** Взять в руки оружие index; патронов нет — первое, где они есть. */
  _takeWeapon(index) {
    this.weaponIndex = index;
    if (this.ammoOf(this.weaponIndex) <= 0) {
      const ok = WEAPONS.findIndex((w, i) => this.ammoOf(i) > 0);
      this.weaponIndex = ok >= 0 ? ok : 0;
    }
    this.shotsLeft = this.weapon.shots;
    this.scene.hud.setWeaponIndex(this.weaponIndex);
  }

  /** Стрелка над бойцом хода, камера к нему, плашка хода. */
  _focus(worm, team) {
    for (const w of this.scene.worms) w.setActiveMarker(w === worm);
    this.scene.followTarget = worm;
    this.scene.frameTurn(worm);
    this._announce(worm, team);
  }

  /** Плашка хода с лицом бойца: «Твой ход!» против бота и по сети, иначе — команда. */
  _announce(worm, team) {
    // Дуэль перематывает историю: табличка на каждый прошлый ход — шум
    if (this.scene.fastForward) return;
    const solo = this.scene.bots?.some(Boolean) || this.scene.net?.connected || this.scene.match?.teams?.length === 1;
    const mine = this.scene.isLocalTeam?.(team);
    // Лобби 3–4: соперников несколько — называем, чей ход
    const party = this.scene.net?.isParty ? this.scene.net : null;
    const title = solo ? (mine ? 'Твой ход!' : party ? `Ход: ${party.nameOf(team)}` : 'Ход соперника') : TEAM_NAMES[team];
    if (this.scene.fx.turnPlate) this.scene.fx.turnPlate(worm, title, `${worm.name} · ход ${this.turnNumber}`, hex(TEAM_COLORS[team]));
    else this.scene.fx.banner(`${TEAM_NAMES[team]} — ход ${this.turnNumber}`, hex(TEAM_COLORS[team]), 1200);
  }

  /**
   * Навязать ход снаружи — так очередь передаётся в сетевой партии.
   * info: { worm (индекс в scene.worms), team, turn, cursors?, weapon? }.
   *
   * Очередь считает не каждый клиент сам по себе: на смертях и досрочных
   * концах хода два счёта неизбежно разъезжаются, а от номера хода зависит
   * и ветер, и ящики. Поэтому ходивший передаёт очередь, а второй её просто
   * принимает.
   * @returns {boolean} false — такого живого бойца нет, ход не принят
   */
  forceTurn(info) {
    const worm = this.scene.worms[info.worm];
    if (!worm || !worm.alive) return false;

    this.currentTeam = info.team;
    this.activeWorm = worm;
    this.turnNumber = info.turn;
    this.teamCursor = info.cursors ? info.cursors.slice() : this.teamCursor;
    this.holdTimer = 0;
    this._resetTurn(info.team);

    // Своё оружие этой команды, а не то, с которым ходил передавший очередь
    this._takeWeapon(this.teamWeapon[info.team] ?? info.weapon ?? this.weaponIndex);

    // Ящики и ветер приходят снимком, поэтому здесь только поток случайности
    this.scene.beginTurnRandom(this.turnNumber);
    this.scene.resetAim();

    this._focus(worm, info.team);
    return true;
  }

  /**
   * Ждём ли сейчас соперника. Ждём — значит очередь не двигаем сами.
   * Сколько ждать и что делать, если он пропал, решает сцена: там есть
   * сеть, а здесь только часы.
   */
  _holding(dt) {
    if (!this.scene.awaitingPeer?.()) { this.holdTimer = 0; return false; }
    this.holdTimer = (this.holdTimer ?? 0) + dt;
    return this.scene.holdForPeer?.(this.holdTimer) ?? true;
  }

  /** Следующий живой боец команды по кругу. */
  _pickWorm(team) {
    const list = this.scene.worms.filter((w) => w.team === team);
    if (!list.length) return null;
    for (let i = 0; i < list.length; i++) {
      const idx = (this.teamCursor[team] + i) % list.length;
      if (list[idx].alive) {
        this.teamCursor[team] = (idx + 1) % list.length;
        return list[idx];
      }
    }
    return null;
  }

  /**
   * Вызывается сценой сразу после выстрела: ход уже не вернуть.
   *
   * У дробовика два выстрела за ход. Патрон списывается один раз, за
   * первый: иначе не выстрелив второй раз (кончилось время), игрок терял
   * бы боезапас впустую. Задержаться в прицеливании можно только с
   * мгновенным оружием — снаряда в воздухе нет, ждать нечего.
   */
  onFired() {
    const weapon = this.weapon;
    const first = this.shotsLeft === weapon.shots;
    if (first) this.spendAmmo();
    this.shotsLeft = Math.max(0, this.shotsLeft - 1);
    this.scene.cancelCharge();

    // Заряд под ногами: даём уйти. Ход не кончается, но и стрелять больше
    // нельзя — остаются только ноги. Без этого окна мина взводилась под
    // тем, кто её поставил, и убивала своего.
    if (weapon.retreat > 0) {
      this.retreating = true;
      this.timeLeft = weapon.retreat;
      // Батут безопасен — от него бежать не надо
      if (weapon.explosion?.damage > 0) this.scene.fx.banner('Уходи!', '#ff8a8a', 1200);
      return;
    }

    if (this.shotsLeft > 0 && weapon.instant) {
      // Второй выстрел того же хода: даём на него хотя бы несколько секунд
      this.timeLeft = Math.max(this.timeLeft, 6);
      this.scene.fx.banner(`ещё выстрел: ${this.shotsLeft}`, '#ffd166', 900);
      return;
    }

    this.state = STATE.FLYING;
    this.flyTimer = 0;
    this.activeWorm?.setActiveMarker(false);
  }

  /** Досрочно завершить ход (таймер, смерть активного бойца). */
  endTurn() {
    if (this.state === STATE.OVER) return;
    this.retreating = false;
    this.state = STATE.RESOLVE;
    this.resolveTimer = 0;
    this.activeWorm?.setActiveMarker(false);
    this.scene.aim.cancel();
  }

  _gameOver(winner) {
    this.state = STATE.OVER;
    this.activeWorm = null;
    for (const w of this.scene.worms) w.setActiveMarker(false);
    this.scene.onGameOver(winner);
  }

  /**
   * Три часа, и у каждого своё дело (все — секунды кадра):
   *   dt      — системные: ожидание соперника по сети;
   *   clockDt — часы хода (таймер, отход от заряда), их выбирает сцена;
   *   gameDt  — игровое время, по которому летят снаряды, горят фитили и
   *             падают бойцы. На нём же страховки полёта и разбора хода:
   *             на слабом телефоне игровое время идёт медленнее системного,
   *             и по системным часам ход обрывался раньше, чем граната
   *             успевала догореть.
   */
  update(dt, gameDt = dt, clockDt = dt) {
    const scene = this.scene;

    switch (this.state) {
      case STATE.AIM: {
        if (scene.landing?.()) break;   // десант ещё спускается
        const was = Math.ceil(this.timeLeft);
        this.timeLeft = Math.max(0, this.timeLeft - clockDt);
        // Последние пять секунд тикаем — по разу на секунду
        const now = Math.ceil(this.timeLeft);
        // Свои — громко и в руку, чужие — еле слышно. В отходе телефон не жужжит
        const mine = !scene.replaying && scene.isLocalTeam?.(this.currentTeam);
        if (now !== was && now <= 5 && now > 0) {
          scene.fx?.sound('tick', mine ? undefined : { gain: 0.25 });
          if (mine && !this.retreating) scene.haptic?.(now <= 3 ? 'tap' : 'select');
        }
        // Чужой ход кончает сам соперник: наши часы могут отстать от его на
        // доли секунды, и обрывать ход по ним — значит сбить чужой выстрел.
        if (this._holding(dt)) break;
        if (!this.activeWorm || !this.activeWorm.alive) { this.endTurn(); break; }
        if (this.timeLeft <= 0) {
          // Отход после выстрела кончился — это не «поздно», а просто конец хода
          if (!this.retreating) {
            scene.fx.banner('Время вышло', '#ffd166', 1000);
            if (mine) scene.haptic?.('warn');
          }
          this.endTurn();
        }
        break;
      }

      case STATE.FLYING: {
        this.flyTimer += gameDt;
        // Снаряды сами себя ограничивают по времени жизни, но если что-то
        // всё же застряло — ход всё равно должен сдвинуться.
        if (this.flyTimer >= CFG.FLY_TIMEOUT) {
          for (const p of scene.projectiles) p.destroy();
          scene.projectiles.length = 0;
        }
        if (scene.projectiles.length === 0) {
          // Тактика: после выстрела — три секунды отойти в укрытие (трос,
          // если остался, тоже можно). Бот отходит, только если у него есть
          // характер и куда идти (ai/styles.js wantsCover), и ждать его
          // долго не приходится: дошёл — ход кончен.
          // Бой уже решён — отходить не от кого: сразу к итогу
          // (down — стрелок выбыл в показе чужого хода: у ходившего отхода нет)
          if (scene.tactics && !this.retreated && !this.weapon.noRetreat && this.activeWorm?.alive && !this.activeWorm.down
            && !scene.fastForward && scene.checkVictory() === null
            && (scene.botFor?.(this.currentTeam)?.wantsCover() ?? true)) {
            this.retreated = true;
            this.state = STATE.AIM;
            this.retreating = true;
            this.timeLeft = RETREAT_AFTER_SHOT;
            scene.onRetreat?.();
            break;
          }
          this.state = STATE.RESOLVE;
          this.resolveTimer = 0;
        }
        break;
      }

      case STATE.RESOLVE: {
        this.resolveTimer += gameDt;
        // Затишье: снаряды долетели, бойцы встали, бочки отгремели, монстры
        // доделали свой ход, взведённая мина отпищала. Пауза — от начала
        // затишья: иначе после долгого полёта ход уходил в самый миг падения
        const quiet = scene.projectiles.length === 0 && scene.worms.every((w) => w.settled)
          && !(scene.barrelsPending > 0) && !scene.monstersBusy?.()
          && !scene.mines?.some((m) => m.alive && m.fuse > 0);
        this.quietTimer = quiet && this.resolveTimer > gameDt ? this.quietTimer + gameDt : 0;
        if ((quiet && this.quietTimer >= CFG.RESOLVE_SETTLE)
          || this.resolveTimer >= CFG.RESOLVE_TIMEOUT) {
          if (this._holding(dt)) break;   // очередь передаст тот, кто ходил
          // Ядовитый газ травит стоящих в облаке — раз в конце каждого хода
          if (!this.hazardsActed) {
            this.hazardsActed = true;
            if (scene.tickHazards?.()) { this.resolveTimer = 0; break; }
          }
          // Ход монстров: раз после каждого хода бойца, пока все затихли
          if (!this.monstersActed) {
            this.monstersActed = true;
            if (scene.runMonsters?.()) { this.resolveTimer = 0; break; }
          }
          const acted = this.currentTeam;
          this.next();
          // Снимок уходит уже после передачи очереди: в нём и итог хода,
          // и то, кому ходить дальше — второй клиент это просто принимает.
          scene.onTurnResolved?.(acted);
        }
        break;
      }

      default:
        break;
    }
  }
}

/** 0xff5a5a → '#ff5a5a' (цвет команды для плашки хода). */
function hex(n) {
  return `#${n.toString(16).padStart(6, '0')}`;
}
