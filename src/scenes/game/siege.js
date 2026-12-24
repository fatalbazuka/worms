/**
 * «Осада» на стороне сцены (match.mode 'siege', core/match.js siegeMatch):
 * волны чудищ одна за другой, между волнами — одно усиление из трёх,
 * итог — сколько волн отбито. Правила и состав волн — core/siege.js.
 *
 * Кто зовёт: setup._introBanners (_siegeBegin), turn.checkVictory
 * (siegeVictory), turn.monstersBusy (_siegeHold), turn.onMonsterDied,
 * Monster.damage (_siegeHit), result.onGameOver (_siegeOver),
 * GameScene.relayout (_siegeLayout) и _shutdown (_siegeLeave). Поле сцены
 * siege — только в этом режиме, обнуляет его setup._initState.
 *
 * Выбор усиления: волна кончается, когда всё затихло; тогда _siegeHold
 * держит разбор хода (обнуляет turn.resolveTimer, иначе сработал бы его
 * потолок), пока игрок не тронет карточку. Потом — новая волна и ход.
 *
 * ДЕТЕРМИНИЗМ: режим офлайн; места чудищ — subRng(зерно, волна), this.rng
 * не трогает. Русские строки — ключи src/i18n/en.js.
 */
import { CFG, DEPTH } from '../../config.js';
import { waveOf, perkChoices, WAVE_TURNS } from '../../core/siege.js';
import { subRng } from '../../core/rng.js';
import { shuffleInPlace } from './spawn.js';
import { siegeMatch } from '../../core/match.js';
import { battleXp } from '../../core/levels.js';
import { gainXp } from '../../platform/levels.js';
import { recordSiege, siegeRecord, keepSiegeRun, sendSiegeRun } from '../../platform/siege.js';
import { checkAchievements } from '../../platform/achievements.js';
import { track, trackStep } from '../../net/server.js';
import { haptic, refLink } from '../../platform/telegram.js';
import { music } from '../../audio/Music.js';
import { WEAPONS } from '../../weapons/index.js';
import { Worm } from '../../entities/Worm.js';
import { UI, font, ensureButton } from '../../ui/theme.js';

export const Siege = {
  _siegeBegin() {
    this.siege = { wave: 0, cleared: 0, kills: 0, power: 1, taken: {}, pick: null, ui: [], best0: siegeRecord().best, coins: 0 };
    this._siegeWave();
  },

  /**
   * Где сейчас можно встать: standSpots земли помнит карту до взрывов, а к
   * десятой волне от неё остаётся половина — здесь по нынешней тверди.
   */
  _siegeSpots() {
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

  /** После босса земля зарастает: насыпи там, где карта была, а теперь дыра. */
  _siegeRegrow() {
    const t = this.terrain, r = 44;
    const rng = subRng(this.seed >>> 0, 0x6709 + this.siege.wave);
    const busy = [...this.worms, ...this.monsters].filter((w) => w.alive);
    let left = 16;
    for (const p of shuffleInPlace(t.standSpots(20, 60), rng)) {
      if (!left) break;
      const y = p.y + r;
      if (t.solidAt(p.x, p.y + 12) || busy.some((w) => Math.hypot(w.x - p.x, w.y - 20 - y) < r + 46)) continue;
      t.fillCircle(p.x, y, r);
      left -= 1;
    }
    if (left < 16) this.fx.banner('Земля заросла', '#8ef0a0', 1400);
  },

  /** Следующая волна: чудища по местам карты, подальше от бойцов. */
  _siegeWave() {
    const st = this.siege;
    st.wave += 1;
    st.from = this.myTurns ?? 0;
    const w = waveOf(this.seed, st.wave);
    const rng = subRng(this.seed >>> 0, 0x51e6 ^ (st.wave * 7919));
    const spots = shuffleInPlace(this._siegeSpots(), rng);
    const mine = this.worms.filter((x) => x.alive);
    const near = (p) => Math.min(...mine.map((x) => Math.hypot(x.x - p.x, x.y - p.y)));
    const taken = this.monsters.filter((m) => m.alive).map((m) => ({ x: m.x, y: m.y }));
    /** Место не ближе min к бойцам и не дальше max; строгость ослабляем, пока не найдётся. */
    const place = (min, max, gap, ok = () => true) => {
      for (let k = 1; k > 0.3; k -= 0.15) {
        const p = spots.find((q) => near(q) >= min * k && near(q) <= max / k && ok(q)
          && taken.every((t) => Math.hypot(t.x - q.x, t.y - q.y) >= gap * k));
        if (p) { taken.push(p); return p; }
      }
      return null;
    };
    if (w.boss) {
      const p = place(420, 1100, 200, (q) => !this.terrain.solidInRect(q.x - 46, q.y - 104, q.x + 46, q.y - 6)) ?? place(300, 2000, 60);
      if (p) this.addMonster(w.boss, p.x, p.y, w.bossHp);
    }
    for (const kind of w.list) {
      const p = place(240, 800, 80);
      if (!p) continue;   // тесно — волна меньше; пустой не бывает, см. ниже
      const m = this.addMonster(kind, p.x, p.y);
      m.hp = m.maxHp = Math.round(m.hp * w.hp);
    }
    // Земли почти не осталось: слизень падает рядом с бойцом, иначе пустая
    // волна засчиталась бы сразу — и так без конца
    if (!this._siegeLeft()) this.addMonster('slime', mine[0].x + (mine[0].x > this.terrain.width / 2 ? -130 : 130), 60);
    this.fx.banner(w.boss ? `Волна ${st.wave} — босс!` : `Волна ${st.wave}`, w.boss ? '#ff9a6a' : '#ffe27a', 1800, null);
    this._siegeLayout();
  },

  /** Конец круга (turn.runMonsters): отбита ли волна; затянулась — последние двое разбегаются. */
  _siegeDone() {
    const left = this.monsters.filter((m) => m.alive && m.kind !== 'cactus');
    if (left.length && left.length <= 2 && !left.some((m) => m.def.boss) && this.myTurns - this.siege.from >= WAVE_TURNS) {
      for (const m of left) {
        this.fx.puff?.(m.x, m.centerY);
        m.alive = false; m.busy = false; m.destroyView();
      }
      this.fx.banner('Чудища разбежались!', '#8ef0a0', 1400);
      return true;
    }
    return !left.length;
  },

  /** Сколько чудищ ещё держат волну (кактусы стоят и не в счёт). */
  _siegeLeft() { return this.monsters.filter((m) => m.alive && m.kind !== 'cactus').length; },

  siegeVictory() {
    const mine = this.myTeamIndex;
    return this.teamAlive(mine) ? null : (mine === 0 ? 1 : 0);
  },

  /** Держать ли разбор хода: идёт выбор усиления. Волна отбита — открыть его. */
  _siegeHold() {
    const st = this.siege;
    if (!st || this.gameOverUi) return false;
    if (!st.pick) {
      if (!this.turn.monstersActed || this._siegeLeft() || !this.teamAlive(this.myTeamIndex)) return false;
      st.cleared = st.wave;
      this._siegeSave(false);
      const camp = st.taken.camp ?? 0;
      if (camp) this._siegeHeal(12 * camp);
      const dead = this.worms.filter((w) => w.team === this.myTeamIndex && !w.alive).length;
      st.pick = perkChoices(this.seed, st.wave, { taken: st.taken, dead });
      haptic('win');
      this.fx.sound('crate');
      this._siegeLayout();
    }
    this.turn.resolveTimer = 0;
    return true;
  },

  /** Отбитые волны — в рекорд, кошелёк и очередь на отправку: и посреди забега, и в конце. */
  _siegeSave(done) {
    const st = this.siege;
    st.coins += recordSiege(st.cleared, st.kills, { done }).coins;
    if (this.match.siegeWeek && st.cleared) keepSiegeRun({ week: this.match.siegeWeek, waves: st.cleared, kills: st.kills });
  },

  /** Вышли посреди забега: опыт, задания и место недели — за то, что отбито. */
  _siegeLeave() {
    const st = this.siege;
    if (!st?.cleared || this.gameOverUi) return;
    this._siegeSave(true);
    sendSiegeRun();
    const won = st.cleared > st.best0;
    this._recordDaily(won);
    gainXp(battleXp({ won, damage: this.battleStats.damage, waves: st.cleared }).total);
  },

  /** Удар по чудищу (Monster.damage): «Заточка» и счёт для опыта и заданий. @returns {number} урон */
  _siegeHit(amount, src) {
    const dmg = Math.round(amount * this.siege.power);
    if (src?.owner?.team === this.myTeamIndex && this._myStrike()) {
      this.battleStats.hits++;
      this.battleStats.damage += dmg;
      if (src.weapon?.id === 'grenade') this.battleStats.grenadeHits++;
    }
    return dmg;
  },

  _siegeHeal(n) {
    for (const w of this.worms) {
      if (!w.alive || w.team !== this.myTeamIndex || w.health >= CFG.MAX_HEALTH) continue;
      w.heal(n);
      this.fx.pickup?.(w.x, w.y - 44, `+${n}`, '#8ef0a0');
    }
  },

  /** Игрок выбрал карточку: усилить — и новая волна. */
  _siegeTake(perk) {
    const st = this.siege;
    if (!st?.pick) return;
    st.pick = null;
    st.taken[perk.id] = (st.taken[perk.id] ?? 0) + 1;
    this.fx.sound('select');
    const team = this.myTeamIndex;
    for (const [id, n] of Object.entries(perk.ammo ?? {})) {
      const i = WEAPONS.findIndex((w) => w.id === id);
      if (i >= 0) this.turn.addAmmo(i, n, team);
    }
    if (perk.id === 'heal') this._siegeHeal(40);
    if (perk.id === 'power') st.power += 0.15;
    if (perk.id === 'rope') this.hookPerTurn += 1;
    if (perk.id === 'time') this.turnTime = (this.turnTime ?? CFG.TURN_TIME) + 10;
    if (perk.id === 'revive') this._siegeRevive();
    if (waveOf(this.seed, st.wave).boss) this._siegeRegrow();
    this._siegeWave();
  },

  /** Павший возвращается рядом с живым: новый боец на месте прежнего в списке. */
  _siegeRevive() {
    const i = this.worms.findIndex((w) => w.team === this.myTeamIndex && !w.alive);
    const mate = this.worms.find((w) => w.team === this.myTeamIndex && w.alive);
    if (i < 0 || !mate) return;
    const old = this.worms[i];
    const spot = this._siegeSpots()
      .filter((p) => this.worms.every((w) => !w.alive || Math.hypot(w.x - p.x, w.y - p.y) > 50))
      .reduce((a, b) => (!a || Math.hypot(b.x - mate.x, b.y - mate.y) < Math.hypot(a.x - mate.x, a.y - mate.y) ? b : a), null);
    const w = new Worm(this, spot?.x ?? mate.x, spot?.y ?? mate.y - 4, old.team, old.index);
    w.snapToGround();
    w.fallStartY = w.y;
    w.health = w.shownHealth = 60;
    this.worms[i] = w;
    this.fx.pickup?.(w.x, w.y - 44, 'снова в строю!', '#8ef0a0');
  },

  /** Карточки усилений (счёт волны — в шапке, ui/hud/topBar.js) — заново под размер экрана. */
  _siegeLayout() {
    const st = this.siege;
    if (!st) return;
    for (const o of st.ui) o.destroy();
    st.ui = [];
    if (!st.pick || this.gameOverUi) return;
    const W = CFG.VIEW_W, H = CFG.VIEW_H, cx = W / 2;
    const ui = (o, d) => { this.rig.ui(o.setScrollFactor(0).setDepth(DEPTH.HUD + d)); st.ui.push(o); return o; };
    ui(this.add.rectangle(0, 0, W, H, 0x070b14, 0.6).setOrigin(0, 0), 14).setInteractive();
    const w = Math.min(W - 40, 560), h = H > W ? 104 : 88, step = h + 14;
    const y0 = H / 2 - step + 30;
    ui(this.add.text(cx, y0 - h / 2 - 74, `Волна ${st.wave} отбита!`, font(36, 900, '#8ef0a0')).setOrigin(0.5), 15);
    ui(this.add.text(cx, y0 - h / 2 - 34, 'выбери одно усиление', font(20, 800, UI.text)).setOrigin(0.5), 15);
    this.siegeCards = {};
    st.pick.forEach((perk, i) => {
      const y = y0 + i * step, variant = perk.id === 'revive' ? 'primary' : 'normal';
      ensureButton(this, `ui-over-${w}x${h}-${variant}`, w, h, variant);
      const img = ui(this.add.image(cx, y, `ui-over-${w}x${h}-${variant}`), 15);
      this._tapButton(img, () => this._siegeTake(perk));
      this.siegeCards[perk.id] = { x: cx, y };
      for (const t of [
        this.add.text(cx, y - h * 0.18, perk.title, font(28, 900)),
        this.add.text(cx, y + h * 0.2, perk.hint, font(20, 800, UI.text)),
      ]) {
        ui(t.setOrigin(0.5), 16);
        if (t.width > w - 30) t.setScale((w - 30) / t.width);
      }
    });
  },

  /** Экран итога: волны, рекорд, монеты, опыт и «Ещё раз». */
  _siegeOver() {
    const st = this.siege;
    st.pick = null;
    this.gameOverUi = [];
    this._siegeLayout();
    const W = CFG.VIEW_W, H = CFG.VIEW_H, cx = W / 2;
    const ui = (o, d = 11) => { this.rig.ui(o.setScrollFactor(0).setDepth(DEPTH.HUD + d)); this.gameOverUi.push(o); return o; };
    this.fx.raiseBanners();
    this.koLog?.clear();
    this._siegeSave(true);
    const record = st.cleared > st.best0;
    ui(this.add.rectangle(0, 0, W, H, 0x070b14, 0.55).setOrigin(0, 0), 10);
    ui(this.add.text(cx, H / 2 - 90, record ? 'Новый рекорд!' : 'Осада окончена', font(46, 900, record ? '#ffe27a' : UI.text)).setOrigin(0.5));
    ui(this.add.text(cx, H / 2 - 32, `отбито волн: ${st.cleared} · чудищ: ${st.kills}`, font(26, 800, UI.text)).setOrigin(0.5));
    // «Осада недели»: место в общей таблице — строкой, когда ответит сервер
    // (нет связи — забег уйдёт позже, с экрана «Осада»)
    if (this.match.siegeWeek && st.cleared) {
      const over = this.gameOverUi;
      sendSiegeRun().then((r) => {
        if (this.gameOverUi !== over || !this.scene.isActive()) return;
        ui(r?.me
          ? this.add.text(cx, H / 2 + 42, `место недели: ${r.me.place} из ${r.players}`, font(20, 800, '#8ef0a0')).setOrigin(0.5)
          : this.add.text(cx, H / 2 + 42, 'нет связи — в таблицу недели запишем позже', font(18, 800, UI.textDim)).setOrigin(0.5));
      });
    }
    const daily = this._recordDaily(record);
    const coins = (daily?.coins ?? 0) + st.coins;
    ui(this.add.text(cx, H / 2 + 8, coins ? `+${coins} монет` : `рекорд: ${Math.max(st.best0, st.cleared)}`, font(22, 800, UI.accent)).setOrigin(0.5));
    this.fx.sound(record ? 'victory' : 'defeat');
    music.sting(record ? 'victory' : 'defeat');
    if (record) this.fx.confetti();
    haptic(record ? 'win' : 'lose');
    track('battle', { mode: 'siege', won: record, turns: this.turn.turnNumber });
    this.xpGain = gainXp(battleXp({ won: record, damage: this.battleStats.damage, waves: st.cleared }).total);
    this._xpResult(this.xpGain);
    // Достижения «Осады» — после рекорда: списком на экране итога
    this.achToasts.clear();
    checkAchievements({ kills: 0 });
    this._achResult();
    this.time.delayedCall(500, () => {
      if (!this.gameOverUi) return;
      this._overButton(-140, 'Ещё раз', () => this._startNext(siegeMatch(this.match.siegeWeek)), 'again');
      this._overButton(140, 'В меню', () => this.toMenu(), 'menu');
      // «Осада недели» у всех одна — зовём побить; без входа ссылки нет
      const link = st.cleared > 0 ? refLink() : null;
      if (link) {
        this._overButton(0, 'Поделиться', () => {
          trackStep('invite');
          this._shareLink(link, this.match.siegeWeek
            ? `Отбил волн в «Осаде недели»: ${st.cleared} 🛡 Волны у всех одни — побьёшь?`
            : `Отбил волн в «Осаде»: ${st.cleared} 🛡 Сколько продержишься ты?`);
        }, 'share', 92);
      }
    });
  },
};
