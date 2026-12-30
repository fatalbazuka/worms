/**
 * Расстановка от зерна: бойцы (на этажах башни или десантом на парашюте)
 * и монстры «Подъёма» (с боссом на вершине).
 *
 * Кто зовёт: GameScene.create() (_spawnWorms, _spawnMonsters);
 * готовая позиция «Задачи дня» — _placeWorms (match.placement);
 * addMonster — ещё и аффиксы/монстры по ходу боя (Великан зовёт слизней).
 *
 * ДЕТЕРМИНИЗМ: места бойцов — из this.rng, монстров — из subRng(seed,
 * 0xb055); у обоих игроков в сети они должны совпасть. Число и порядок
 * вызовов rng (перемешивание, окно расселения, высота десанта) не менять.
 * tools/passability.mjs повторяет _findFloorSpots, _findSpawnSpots и
 * _spawnMonsters вручную (а _findTeamSpots — нет: он берёт точки этажей,
 * хотя партии с тактикой на башне стартуют с _findTeamSpots), и
 * _findIslandSpots («Островки»: обе команды на нижней земле, по краям).
 */
import { LESSON_COUNT } from '../../platform/onboard.js';
import { CFG } from '../../config.js';
import { subRng } from '../../core/rng.js';
import { Worm } from '../../entities/Worm.js';
import { Monster, isBoss } from '../../entities/Monster.js';
import { pickIslandStarts } from '../../core/islandsLayout.js';
import { RAID_BOSSES, raidBossHp } from '../../core/raid.js';

/**
 * Перемешать массив на месте (Фишер — Йетс) генератором rng: по одному
 * rng.int(0, i) на шаг, i — от конца к началу. ДЕТЕРМИНИЗМ: этот порядок
 * вызовов и есть расстановка — не менять.
 */
export function shuffleInPlace(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export const Spawn = {
  /**
   * Расстановка. Состав команд берётся из описания партии: в миссиях
   * стороны бывают неравными, и «по два бойца всем» тут не годится.
   * Команды чередуются слева направо, пока у кого-то не кончились бойцы.
   * ДЕТЕРМИНИЗМ: места и высота десанта — из this.rng.
   */
  _spawnWorms() {
    // «Задача дня»: бойцы на своих местах и со своим здоровьем (core/match.js
    // puzzleMatch), без генератора — позицию проверил tools/puzzles.mjs
    if (this.match.placement) { this._placeWorms(this.match.placement); return; }
    const sizes = this.match.teams.map((t) => t.worms ?? CFG.WORMS_PER_TEAM);
    const order = [];
    for (let i = 0; i < Math.max(...sizes); i++) {
      sizes.forEach((n, team) => { if (i < n) order.push({ team, idx: i }); });
    }

    // Многоэтажная карта: бойцы сразу стоят на своих этажах. Десант сверху
    // посадил бы всех на крышу
    if (this.terrain.tops) {
      // Тренировка — со старых мест: под них подобраны мишень, флажок и трос
      // Островки — на нижней земле, команды по разные стороны
      const spots = this.terrain.islands ? this._findIslandSpots(order)
        : this.tactics && !this.match.tutorial ? this._findTeamSpots(order) : this._findFloorSpots(order.length);
      order.forEach(({ team, idx }, i) => {
        const p = spots[i] ?? { x: CFG.WORLD_W / 2, y: 100 };
        const worm = new Worm(this, p.x, p.y, team, idx);
        worm.snapToGround();
        worm.fallStartY = worm.y;
        if (this.coachLessons && this.match.lesson === LESSON_COUNT && team !== this.myTeamIndex) {
          worm.health = worm.shownHealth = 25;
        }
        this.worms.push(worm);
      });
      return;
    }

    const spots = this._findSpawnSpots(order.length);
    order.forEach(({ team, idx }, i) => {
      const x = spots[i] ?? this.rng.range(300, CFG.WORLD_W - 300);
      const top = this.terrain.surfaceYAt(x, 0) ?? CFG.GROUND_BASE - 100;
      // Десант: боец появляется над землёй и спускается на парашюте. Высота
      // из общего генератора — у обоих игроков в сети одинаковая
      const drop = this.rng.range(CFG.SPAWN_DROP_MIN, CFG.SPAWN_DROP_MAX);
      const worm = new Worm(this, x, top - 1 - drop, team, idx);
      worm.deployChute();
      this.worms.push(worm);
    });
  },

  /**
   * Готовая позиция: [{team, x, y, hp}] по порядку — номер в команде по
   * порядку появления. this.rng не трогает. Здоровье — своё (не больше
   * CFG.MAX_HEALTH: полоска здоровья рассчитана на него).
   */
  _placeWorms(list) {
    const idx = [];
    for (const p of list) {
      const n = idx[p.team] = (idx[p.team] ?? -1) + 1;
      const worm = new Worm(this, p.x, p.y, p.team, n);
      // «История»: y — откуда опустить на землю под собой (game/story.js)
      if (this.match.mode === 'story') this._storyLand(worm);
      worm.snapToGround();
      worm.fallStartY = worm.y;
      // Здоровье — с порога, без «тающего» числа (WormView досчитывает вниз)
      if (Number(p.hp) > 0) worm.health = worm.shownHealth = Math.min(CFG.MAX_HEALTH, Math.round(Number(p.hp)));
      this.worms.push(worm);
    }
  },

  /**
   * Тактика: команды стартуют далеко друг от друга — за первый ход до
   * соперника не добраться. Свои — не вплотную. Перемешивание то же, что
   * в _findFloorSpots: зерно у обоих одно, точки совпадают.
   */
  _findTeamSpots(order) {
    const all = shuffleInPlace(this.terrain.standSpots(), this.rng);
    for (let far = 1100; far >= 250; far -= 50) {
      const picked = [];
      for (const { team } of order) {
        const p = all.find((q) => !picked.some((o) => o.p === q) && picked.every((o) => Math.hypot(o.p.x - q.x, o.p.y - q.y)
          >= (o.team === team ? 120 : far)));
        if (!p) break;
        picked.push({ p, team });
      }
      if (picked.length === order.length) return picked.map((o) => o.p);
    }
    return this._findFloorSpots(order.length);
  },

  /**
   * Островки: обе команды на нижней земле — команда 0 слева, соперник
   * справа (islandsLayout.js pickIslandStarts). Перемешивание то же, что
   * в _findFloorSpots; не нашлось — точки этажей из того же списка.
   * tools/passability.mjs повторяет это дословно.
   */
  _findIslandSpots(order) {
    const all = shuffleInPlace(this.terrain.standSpots(), this.rng);
    return pickIslandStarts(this.terrain, all, order) ?? this._pickFloorSpots(all, order.length);
  },

  /** Точки старта на этажах: случайные, но подальше друг от друга. */
  _findFloorSpots(count) {
    return this._pickFloorSpots(shuffleInPlace(this.terrain.standSpots(), this.rng), count);
  },

  /** Из перемешанных точек — count подальше друг от друга (без генератора). */
  _pickFloorSpots(all, count) {
    for (let minDist = 420; minDist >= 60; minDist -= 40) {
      const picked = [];
      for (const p of all) {
        if (picked.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= minDist)) picked.push(p);
        if (picked.length === count) return picked;
      }
    }
    return all.slice(0, count);
  },

  /**
   * Точки старта: разнесены друг от друга, но все внутри окна шириной
   * CFG.SPAWN_SPAN — иначе противник может оказаться дальше максимальной
   * дальности выстрела, и ход будет нечем занять.
   */
  _findSpawnSpots(count) {
    const all = [];
    for (let x = 180; x < CFG.WORLD_W - 180; x += 6) {
      if (this.terrain.isSpawnable(x)) all.push(x);
    }
    if (!all.length) return [];

    // Случайное окно расселения внутри пригодной части острова
    const lo = all[0], hi = all[all.length - 1];
    const span = Math.min(CFG.SPAWN_SPAN, hi - lo);
    const start = lo + this.rng() * Math.max(0, (hi - lo) - span);
    let pool = all.filter((x) => x >= start && x <= start + span);
    if (pool.length < count) pool = all;

    // Перемешиваем и жадно набираем разнесённые точки
    const shuffled = shuffleInPlace(pool.slice(), this.rng);

    for (let minDist = CFG.SPAWN_MIN_DIST; minDist >= 40; minDist -= 40) {
      const picked = [];
      for (const x of shuffled) {
        if (picked.every((p) => Math.abs(p - x) >= minDist)) picked.push(x);
        if (picked.length === count) break;
      }
      if (picked.length === count) {
        picked.sort((a, b) => a - b); // команды чередуются слева направо
        return picked;
      }
    }
    return shuffled.slice(0, count).sort((a, b) => a - b);
  },

  /**
   * Монстры из описания партии (кампания «Подъём»): match.monsters —
   * сколько каких, match.boss — Великан на вершине (или у match.bossAt —
   * «История»). Места — от зерна,
   * подальше от бойцов и друг от друга. ДЕТЕРМИНИЗМ: свой поток
   * subRng(seed, 0xb055) — this.rng не трогает.
   */
  _spawnMonsters() {
    const want = this.match.monsters ?? {};
    // «Пати на босса»: босс — посередине, до него всем одинаково
    const raid = this.raid ? RAID_BOSSES[this.raid.boss].kind : null;
    const boss = raid ?? this.match.boss;
    if (!this.terrain.tops || (!boss && !Object.keys(want).length)) return;
    const rng = subRng(this.seed >>> 0, 0xb055);
    const spots = shuffleInPlace(this.terrain.standSpots(10, 40), rng);
    const taken = this.worms.map((w) => ({ x: w.x, y: w.y, r: 150 }));
    // k — насколько строго держать дистанцию; на тесных башнях (вулкан)
    // её постепенно ослабляем, чтобы все монстры нашли место
    let k = 1;
    const free = (p, r) => taken.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= Math.max(r, q.r) * k);
    if (boss) {
      // Великан — на самом верхнем месте, где хватает простора над головой
      const roomy = spots.filter((p) => !this.terrain.solidInRect(p.x - 46, p.y - 104, p.x + 46, p.y - 6)
        && free(p, 260));
      // match.bossAt («История», campaign/story.js) — место ближе всего к
      // точке миссии; без него — как было (ГПСЧ не тратится ни там, ни там)
      const at = raid ? { x: this.terrain.width / 2, y: CFG.WATER_Y * 0.5 } : this.match.bossAt;
      const near = (p) => Math.hypot(p.x - at.x, p.y - at.y);
      const top = (roomy.length ? roomy : spots).reduce(at
        ? (a, b) => (near(b) < near(a) ? b : a)
        : (a, b) => (b.y < a.y ? b : a));
      // boss: true — тролль; иначе имя босса главы (yeti, golem, slimeking)
      const hp = raid ? raidBossHp(this.raid.boss, this.match.teams.length) : this.match.bossHp ?? null;
      const b = this.addMonster(isBoss(boss) ? boss : 'boss', top.x, top.y, hp);
      if (raid) b.brain.setup(b);       // части тела — сразу
      taken.push({ x: top.x, y: top.y, r: 160 });
    }
    for (const [kind, n] of Object.entries(want)) {
      let placed = 0;
      for (k = 1; k >= 0.4 && placed < n; k -= 0.2) {
        for (const p of spots) {
          if (placed >= n) break;
          if (!free(p, 90)) continue;
          this.addMonster(kind, p.x, p.y);
          taken.push({ x: p.x, y: p.y, r: 90 });
          placed++;
        }
      }
    }
  },

  /** Монстр в сцене (kind — entities/Monster.js); hp — своё здоровье вместо обычного. */
  addMonster(kind, x, y, hp = null) {
    const m = new Monster(this, kind, x, y, hp);
    // Номер чудища в «Пати на босса» — по нему снимок и запись находят его у зрителя
    if (this.raid) m.rid = ++this.raid.ids;
    this.monsters.push(m);
    return m;
  },
};
