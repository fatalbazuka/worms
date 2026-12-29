/**
 * Агент симуляции внутри страницы игры. Грузится в страницу через
 * import('/tools/sim/agent.js') (tools/sim/harness.mjs openSimPage, bench-bot),
 * поэтому файл обычный браузерный модуль: только пути от корня сайта.
 *
 * window.__sim:
 *   start(cfg)            — (async) собрать бой {kind: tower|islands|classic|ascent|challenge|
 *                           campaign|daily|story, id, level0, level1, variant, shape,
 *                           seed, rand} и обвесить сцену счётчиками;
 *   run(кадров, {fps})    — прокрутить кадры виртуального времени; ответ
 *                           {done, over, stuck, limit, lost, …};
 *                           cfg.turnLog — вести журнал ходов (ствол, урон, что было в запасе),
 *                           cfg.ban = {team, weapon} — запретить ствол команде (tools/sim/balance.mjs);
 *   result()              — сводка боя (урон по стволам, аномалии, время решений);
 *   lab({weapon, aim, place}) — после start: один выстрел любым стволом без бота
 *                           (стволы, которыми бот не стреляет; balance.mjs lab);
 *   toMenu(), counts()    — в меню; сколько висит текстур, слушателей, узлов.
 * window.__simRealNow — настоящие часы (performance.now подменён).
 * window.__simRenderEvery (до загрузки) — рисовать каждый N-й кадр, 0 — никакой.
 *
 * Время виртуальное: цикл Phaser усыплён, performance.now подменён, кадры
 * шагаем сами (game.headlessStep, раз в RENDER_EVERY кадров — с отрисовкой,
 * чтобы ошибки рендера тоже ловились). Партия идёт с той же физикой и тем
 * же ботом, что у игрока, только без ожидания реальных секунд.
 *
 * За командой человека тоже играет бот (Bot.js) — подставляется в
 * scene.bots после create. Описание партии при этом остаётся «человек
 * против бота», и сцена ведёт себя ровно как у игрока: ход человека первый,
 * его патроны, его победа.
 *
 * Ничего в игре не правится — только обёртки над методами на время боя.
 */

const realNow = performance.now.bind(performance);
let virt = realNow();
performance.now = () => virt;

window.__simRealNow = realNow;
const g = window.__WORMS__;
g.loop.sleep();

const [{ Bot, BOT_LEVELS }, { Worm }, { WEAPONS, BOMBLET, AIR_MISSILE, SPLITLET, STATUE }, { CFG }, M, { STATE },
  { GasCloud }, { FirePatch }, { STYLES }] = await Promise.all([
  import('/src/ai/Bot.js'),
  import('/src/entities/Worm.js'),
  import('/src/weapons/index.js'),
  import('/src/config.js'),
  import('/src/core/match.js'),
  import('/src/core/TurnManager.js'),
  import('/src/entities/Gas.js'),
  import('/src/entities/Fire.js'),
  import('/src/ai/styles.js'),
]);
const WEAPON_INDEX = Object.fromEntries(WEAPONS.map((w, i) => [w.id, i]));

// Тестовый уровень: точность и стволы «Снайпера», но патронов на всё, что
// бот умеет, — не меньше двух: иначе до редких стволов дело не доходило бы
BOT_LEVELS.sim_all = { ...BOT_LEVELS.sniper, id: 'sim_all', name: 'Все стволы' };

// Сколько кадров на один отрисованный (0 — не рисовать вовсе)
const RENDER_EVERY = window.__simRenderEvery ?? 8;

/**
 * Бот за сторону человека. Человек бьёт и монстров: в бою с боссом врагов-
 * бойцов нет вовсе, и обычный Bot пропускал бы каждый ход. Поэтому к целям
 * добавляются монстры — в бою с боссом все, иначе только подползшие близко.
 */
class SimBot extends Bot {
  bestShot(worm, maxTargets = 2) {
    const real = super.bestShot(worm, maxTargets);
    const s = this.scene;
    const boss = !!s.match.boss;
    const mons = (s.monsters ?? []).filter((m) => m.alive
      && (boss || Math.hypot(m.x - worm.x, m.y - worm.y) < 260))
      .map((m) => ({ x: m.x, y: m.y, centerY: m.centerY, health: Math.min(m.hp, 100), alive: true, team: -1, boss: !!m.def.boss }))
      .sort((a, b) => (b.boss - a.boss) || this.targetScore(worm, a) - this.targetScore(worm, b))
      .slice(0, 2);
    let best = null;
    for (const t of mons) {
      for (const wi of this.weaponChoices()) {
        const shot = this.solve(worm, t, wi);
        if (shot && (!best || shot.score < best.score)) best = shot;
      }
    }
    if (!best) return real;
    if (!real || boss || best.score < real.score * 0.5) return best;
    return real;
  }
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let cur = null;          // текущий бой

function game() {
  const s = g.scene.getScene('Game');
  return s && g.scene.isActive('Game') && s.turn ? s : null;
}

// --- урон и смерти: по причине и по стволу, от которого пришёл урон ---
//
// Ствол берём не из «чем стреляли в этот ход», а из самого удара: взрыв
// узнаём по его описанию (у каждого ствола своё, у бомблетов, осколков и
// ракет авиаудара — тоже), биту и бумеранг — по причине урона. Иначе
// дробовик и бита, которые бьют внутри fire() ещё до onFired, писались
// в «env», а мина, сработавшая в чужой ход, — на ствол того, кто на неё
// наступил.
const BLAST_OWNER = new Map(WEAPONS.map((w) => [w.explosion, w.id]));
BLAST_OWNER.set(BOMBLET.explosion, 'cluster');
BLAST_OWNER.set(AIR_MISSILE.explosion, 'airstrike');
BLAST_OWNER.set(SPLITLET.explosion, 'mortar');
BLAST_OWNER.set(STATUE.explosion, 'statue');
const CAUSE_OWNER = {
  'бита': 'bat', 'бумеранг': 'boomerang', 'апперкот': 'uppercut', 'огонь': 'pepper', 'вихрь': 'twister',
  'пузырь': 'bubble', 'вантуз': 'plunger', 'тряска': 'quake', 'газ': 'gas', 'вуду': 'voodoo', 'ком': 'dirtball',
};
// fallFoe — урон чужим от падения после выстрела (входит и в foeDamage):
// бита, апперкот, магнит, пузырь, вихрь, трясучка бьют в основном им
const newStat = () => ({ shots: 0, hitTurns: 0, foeDamage: 0, selfDamage: 0, kills: 0, fallFoe: 0, selfKills: 0 });

// Газ и огонь жгут в чужие ходы: урон — тому, кто их пустил, а не тому, чей ход
for (const [Cls, method, id] of [[GasCloud, 'tick', 'gas'], [FirePatch, '_burn', 'pepper']]) {
  const orig = Cls.prototype[method];
  Cls.prototype[method] = function (...a) {
    if (!cur) return orig.apply(this, a);
    const prev = cur.blast;
    cur.blast = { id, team: this.owner?.team ?? null };
    try { return orig.apply(this, a); } finally { cur.blast = prev; }
  };
}

const origDamage = Worm.prototype.damage;
Worm.prototype.damage = function (amount, cause = '') {
  const before = this.health;
  const wasAlive = this.alive;
  origDamage.call(this, amount, cause);
  if (!cur || !wasAlive) return;
  const lost = before - this.health;
  if (lost <= 0) return;
  const t = cur.turn;
  if (cause === 'падение') {
    cur.fallDamage += lost;
    // Падение после выстрела этого хода — на ствол хода (сброс битой, магнитом…)
    if (!t?.fired || !t.weapon || cur.monsterPhase) return;
    const fw = (cur.weapons[t.weapon] ??= newStat());
    if (this.team === t.team) { fw.selfDamage += lost; t.selfDamage = (t.selfDamage ?? 0) + lost; if (!this.alive) fw.selfKills++; return; }
    fw.foeDamage += lost; fw.fallFoe += lost; t.foeDamage += lost;
    (t.hit ??= new Set()).add(t.weapon);
    if (!this.alive) { fw.kills++; t.kills = (t.kills ?? 0) + 1; }
    return;
  }
  const src = cur.blast ?? (CAUSE_OWNER[cause] ? { id: CAUSE_OWNER[cause], team: t?.team } : null);
  // Монстры и события места ходят после выстрела — их урон не на ствол
  // Лучи (лазер, дробовик, молния) бьют внутри fire() — ещё до onFired, а взрыв
  // у них составлен на месте (не weapon.explosion): тогда — на то, что в руках
  const hand = game()?.turn.weapon;
  const key = src?.id ?? (cur.monsterPhase ? 'monsters'
    : t?.weapon && t.fired ? t.weapon : t && hand?.instant ? hand.id : 'env');
  // «Свои» — свои тому, чей это заряд: мина бьёт в чужой ход
  const team = src ? src.team : t?.team;
  const own = team != null && this.team === team;
  const w = (cur.weapons[key] ??= newStat());
  if (own) w.selfDamage += lost; else w.foeDamage += lost;
  // Бита и дробовик бьют внутри fire(), ещё до onFired: ствол хода — тот, что в руках
  const turnWeapon = t?.weapon ?? (t && !cur.monsterPhase ? game()?.turn.weapon?.id : null);
  if (t && !own && key === turnWeapon) t.foeDamage += lost;
  if (t && !own) (t.hit ??= new Set()).add(key);
  if (t && own) t.selfDamage = (t.selfDamage ?? 0) + lost;
  if (!this.alive && !own) { w.kills++; if (t) t.kills = (t.kills ?? 0) + 1; }
  if (!this.alive && own) w.selfKills++;
};
const origKill = Worm.prototype.kill;
Worm.prototype.kill = function (cause = '') {
  if (cur && this.alive) {
    cur.deaths[cause || '?'] = (cur.deaths[cause || '?'] ?? 0) + 1;
    // Утонул после толчка — добил тот ствол, которым стреляли в этот ход
    const t = cur.turn;
    if (cause === 'утонул' && t?.fired && t.weapon && !cur.monsterPhase) {
      if (this.team !== t.team) { (cur.weapons[t.weapon] ??= newStat()).kills++; t.kills = (t.kills ?? 0) + 1; }
      else (cur.weapons[t.weapon] ??= newStat()).selfKills++;
    }
  }
  return origKill.call(this, cause);
};

// --- время бота на решение: настоящее, не виртуальное ---
const origDecide = Bot.prototype.decide;
Bot.prototype.decide = function (...a) {
  const t0 = realNow();
  const r = origDecide.apply(this, a);
  if (cur) (cur.decideMs[this.level.id] ??= []).push(Math.round((realNow() - t0) * 10) / 10);
  return r;
};

function anomaly(kind, detail = {}) {
  if (!cur) return;
  if (cur.anomalies.length > 40) return;
  const s = game();
  cur.anomalies.push({
    kind, turn: s?.turn.turnNumber ?? null, t: Math.round(cur.gameTime * 10) / 10, ...detail,
  });
}

const wormInfo = (w) => ({
  i: w.scene.worms.indexOf(w), team: w.team, x: Math.round(w.x), y: Math.round(w.y),
  vx: Math.round(w.vx), vy: Math.round(w.vy), grounded: w.grounded, zip: !!w.zip, hang: w.hang ?? null,
  hp: w.health,
});
const projInfo = (p) => ({
  w: p.weapon?.id, x: Math.round(p.x), y: Math.round(p.y), vx: Math.round(p.vx), vy: Math.round(p.vy),
  age: Math.round((p.age ?? 0) * 10) / 10, resting: !!p.resting, digging: !!p.digging,
});

function finishTurn() {
  if (cur) cur.monsterPhase = false;
  const t = cur?.turn;
  if (!t) return;
  // Ход с попаданием — для каждого ствола, чей удар в этот ход задел чужих
  for (const k of t.hit ?? []) (cur.weapons[k] ??= newStat()).hitTurns++;
  cur.turns.push({ n: t.n, team: t.team, weapon: t.weapon, first: t.first ?? null, shots: t.shots, dmg: t.foeDamage, self: t.selfDamage ?? 0,
    kills: t.kills ?? 0, end: t.end, booms: t.booms, from: t.from, aim: t.aim, level: t.level ?? null, avail: t.avail ?? null });
  cur.turn = null;
}

/**
 * Запрет ствола одной стороне (cfg.ban = {team, weapon}) — для замера
 * «вклада в победу»: у команды патронов этого ствола нет, ящик его не
 * вернёт (запрет держится каждый кадр, см. run).
 */
function enforceBan(s) {
  const b = cur?.cfg.ban;
  if (!b) return;
  const i = WEAPON_INDEX[b.weapon];
  if (i == null) return;
  if (s.turn.ammo[b.team][i] !== 0) s.turn.ammo[b.team][i] = 0;
  // Ствол уже в руках (остался с прошлого хода) — не страшно: выбрать его
  // нельзя (setWeaponIndex проверяет патроны), а бот выбирает заново
}

/**
 * Какие из известных боту стволов есть у ходящей команды в начале хода:
 * доля выбора считается от ходов, где ствол был доступен.
 */
function noteAvail(s) {
  const t = cur?.turn;
  if (!t) return;
  const bot = s.botFor(t.team);
  if (!bot?.level?.weapons) return;
  t.level = bot.level.id;
  t.avail = bot.level.weapons.filter((id) => {
    const i = WEAPON_INDEX[id];
    return i != null && s.turn.ammoOf(i, t.team) > 0;
  });
}

/** Обёртки на экземпляр сцены: ход, выстрел, конец хода, итог. */
function instrument(s, cfg) {
  // Бот за «человека»: та же сцена, только кнопки жмёт Bot
  s.bots[0] = new SimBot(s, cfg.level0);
  // Характеры (ai/styles.js) — только по просьбе: сводки меряют ровного бота
  for (const team of [0, 1]) if (s.bots[team]) s.bots[team].style = STYLES.find((x) => x.id === cfg[`style${team}`]) ?? null;
  if (cfg.level0 === 'sim_all' || cfg.level1 === 'sim_all') {
    for (const team of [0, 1]) {
      if ((team === 0 ? cfg.level0 : cfg.level1) !== 'sim_all') continue;
      WEAPONS.forEach((w, i) => {
        if (BOT_LEVELS.sim_all.weapons.includes(w.id) && s.turn.ammo[team][i] !== null) {
          s.turn.ammo[team][i] = Math.max(s.turn.ammo[team][i], 2);
        }
      });
    }
  }
  const tm = s.turn;
  enforceBan(s);
  // Сцена в Phaser одна на все запуски: обёртки на экземпляре пережили бы
  // бой и легли бы друг на друга (со старым TurnManager внутри). Поэтому
  // каждый раз заворачиваем исходные методы класса
  const proto = Object.getPrototypeOf(s);
  const begin = proto.onTurnBegin.bind(s);
  s.onTurnBegin = () => {
    finishTurn();
    cur.turn = { n: tm.turnNumber, team: tm.currentTeam, weapon: null, fired: false, shots: 0, foeDamage: 0, end: null };
    const r = begin();
    enforceBan(s);
    noteAvail(s);
    return r;
  };
  // Первый ход уже начался в create — заводим его вручную
  cur.turn = { n: tm.turnNumber, team: tm.currentTeam, weapon: null, fired: false, shots: 0, foeDamage: 0, end: null };
  noteAvail(s);
  const runMonsters = proto.runMonsters.bind(s);
  s.runMonsters = () => { cur.monsterPhase = true; return runMonsters(); };
  const fired = tm.onFired.bind(tm);
  tm.onFired = () => {
    const t = cur.turn;
    const id = tm.weapon.id;
    if (t) {
      t.fired = true; t.weapon = id; t.shots++;
      t.first ??= id;
      const w = tm.activeWorm;
      if (w && !t.from) t.from = { x: Math.round(w.x), y: Math.round(w.y), hang: w.hang ?? null };
      if (!t.aim) t.aim = { angle: +s.aimAngle.toFixed(2), facing: w?.facing };
    }
    (cur.weapons[id] ??= newStat()).shots++;
    // Чем стреляет каждый уровень бота — для сводки «до и после»
    const lv = s.botFor(tm.currentTeam)?.level.id ?? '?';
    const u = (cur.usage[lv] ??= {});
    u[id] = (u[id] ?? 0) + 1;
    return fired();
  };
  const end = tm.endTurn.bind(tm);
  tm.endTurn = () => {
    const t = cur.turn;
    if (tm.state === STATE.AIM && t && !t.end) {
      if (tm.timeLeft <= 0) {
        t.end = tm.retreating ? 'retreat' : (t.fired ? 'timeout-after-shot' : 'timeout');
        // Бот не выстрелил за всё время хода — это и есть «ход вышел за таймер»
        if (t.end === 'timeout') {
          const bot = s.botFor(tm.currentTeam);
          anomaly('turnTimeout', { team: tm.currentTeam, phase: bot?.phase ?? null, worm: tm.activeWorm ? wormInfo(tm.activeWorm) : null,
            landing: s.landing?.() ?? null });
        }
      } else {
        const bot = s.botFor(tm.currentTeam);
        t.end = bot?.phase === 'give-up' || bot?.phase === 'done' ? 'pass' : 'ended';
        // Мишень (dummy) пропускает ход нарочно — это не считается
        if (t.end === 'pass' && !t.fired && !bot?.level.passive) cur.passes++;
      }
    }
    return end();
  };
  const explode = proto.explode.bind(s);
  s.explode = (x, y, c, o) => {
    const t = cur.turn;
    if (t && !cur.monsterPhase) (t.booms ??= []).length < 4 && t.booms.push({ x: Math.round(x), y: Math.round(y), r: c.radius });
    const id = BLAST_OWNER.get(c);
    const prev = cur.blast;
    cur.blast = id ? { id, team: o?.team ?? t?.team } : null;
    try { return explode(x, y, c, o); } finally { cur.blast = prev; }
  };
  const over = proto.onGameOver.bind(s);
  s.onGameOver = (winner) => {
    if (cur && cur.winner === undefined) {
      finishTurn();
      cur.winner = winner;
      cur.turnCount = tm.turnNumber;
      cur.endTime = cur.gameTime;
    }
    return over(winner);
  };
}

/** Проверки на кадр: зависшие фазы хода, бойцы в земле и за краем, вечные снаряды. */
function monitor(s, dt) {
  const tm = s.turn;
  const m = cur.mon;
  // Фаза хода
  const key = `${tm.turnNumber}:${tm.state}`;
  if (key !== m.stateKey) {
    // Страховка срабатывает в том же кадре, где полёт кончается, и последнего
    // значения часов мы уже не видим — поэтому порог чуть раньше
    if (m.prevState === STATE.FLYING && m.flyMax >= CFG.FLY_TIMEOUT - 0.3) {
      anomaly('flyTimeout', { projectiles: m.flySnap });
    }
    if (m.prevState === STATE.RESOLVE && m.resolveSnap) {
      anomaly('resolveTimeout', m.resolveSnap);
    }
    m.stateKey = key; m.prevState = tm.state; m.stateTime = 0; m.flyMax = 0; m.flySnap = null; m.resolveSnap = null;
  }
  m.stateTime += dt;
  if (tm.state === STATE.FLYING) {
    m.flyMax = Math.max(m.flyMax, tm.flyTimer);
    if (tm.flyTimer > CFG.FLY_TIMEOUT - 0.3 && !m.flySnap) m.flySnap = s.projectiles.slice(0, 6).map(projInfo);
  }
  if (tm.state === STATE.RESOLVE && tm.resolveTimer > CFG.RESOLVE_TIMEOUT - 0.1 && !m.resolveSnap) {
    m.resolveSnap = {
      projectiles: s.projectiles.slice(0, 6).map(projInfo),
      unsettled: s.worms.filter((w) => !w.settled).map(wormInfo),
      barrels: s.barrelsPending ?? 0,
      monstersBusy: !!s.monstersBusy?.(),
      monsters: (s.monsters ?? []).filter((x) => x.alive).map((x) => ({ kind: x.def?.id ?? x.kind, x: Math.round(x.x), y: Math.round(x.y), busy: !!x.busy })),
    };
  }
  if (tm.state !== STATE.OVER && m.stateTime > 90 && !m.stuckReported) {
    m.stuckReported = true;
    anomaly('stuckState', { state: tm.state, landing: s.landing?.() ?? null, timeLeft: tm.timeLeft,
      worms: s.worms.filter((w) => w.alive).map(wormInfo), projectiles: s.projectiles.slice(0, 6).map(projInfo) });
    cur.stuck = true;
  }

  // Бойцы
  const W = s.terrain.width, H = s.terrain.height;
  for (const w of s.worms) {
    if (!w.alive) continue;
    const st = (m.worm[s.worms.indexOf(w)] ??= { inside: 0, out: 0, rep: {} });
    if (!Number.isFinite(w.x) || !Number.isFinite(w.y)) {
      if (!st.rep.nan) { st.rep.nan = 1; anomaly('wormNaN', { worm: wormInfo(w) }); }
      continue;
    }
    const inside = !w.zip && !w.bodyClear(w.x, w.y);
    st.inside = inside ? st.inside + dt : 0;
    if (st.inside > 1 && !st.rep.inside) { st.rep.inside = 1; anomaly('wormInTerrain', { worm: wormInfo(w) }); }
    // За краем мира боец может быть, пока падает в воду (секунда-две);
    // дольше четырёх секунд — значит, висит там, где его не достать
    const out = w.x < -10 || w.x > W + 10 || w.y > CFG.DROWN_Y + 4 || w.y < -400;
    st.out = out ? st.out + dt : 0;
    if (st.out > 4 && !st.rep.out) { st.rep.out = 1; anomaly('wormOutOfBounds', { worm: wormInfo(w), W, H, drownY: CFG.DROWN_Y }); }
  }

  // Снаряды: сколько живут (age считает сам снаряд)
  for (const p of s.projectiles) {
    if (!p.alive || p.__simRep) continue;
    if ((p.age ?? 0) > 20) { p.__simRep = 1; anomaly('longProjectile', projInfo(p)); }
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) { p.__simRep = 1; anomaly('projectileNaN', projInfo(p)); }
  }
  cur.maxProjectiles = Math.max(cur.maxProjectiles, s.projectiles.length);
}

function stepFrame(dt, render) {
  virt += dt;
  if (render) g.step(virt, dt);
  else g.headlessStep(virt, dt);
}

function buildMatch(cfg) {
  let m;
  if (cfg.kind === 'tower') m = M.towerMatch(cfg.level1);
  else if (cfg.kind === 'islands') m = { ...M.islandsMatch(cfg.level1), ...(cfg.layout ? { layout: cfg.layout } : {}) };
  else if (cfg.kind === 'classic') m = M.quickMatch(cfg.level1, { shape: cfg.shape, worms: cfg.worms ?? 2 });
  else if (cfg.kind === 'ascent') m = M.ascentMatch(cfg.id);
  else if (cfg.kind === 'challenge') m = M.challengeMatch(cfg.id);
  else if (cfg.kind === 'campaign') m = M.campaignMatch(cfg.id);
  else if (cfg.kind === 'daily') m = M.dailyMatch(cfg.day);
  else if (cfg.kind === 'story') m = M.storyMatch(cfg.id);
  else if (cfg.kind === 'raid') m = M.raidMatch({ boss: cfg.id, seats: ['human', ...new Array((cfg.seats ?? 2) - 1).fill('bot')] });
  if (cfg.variant) m.variant = cfg.variant;
  if (cfg.seed != null && m.seed == null) m.seed = cfg.seed;
  // Аффикс боя (core/battleAffix.js): 'id' — этот, 'none' — без (tools/sim/affixes.mjs)
  // Правила арсенала (core/loadout.js arsenalOf): 4 — со стволами мастерской
  if (cfg.arsenal) m.rules = { ...m.rules, arsenal: cfg.arsenal };
  if (cfg.affix) m.rules = { ...m.rules, affix: cfg.affix };
  return m;
}

window.__sim = {
  /** Перейти в меню, если открыт бой, и прокрутить пару кадров. */
  async toMenu() {
    const s = g.scene.getScene('Game');
    if (g.scene.isActive('Game')) s.toMenu();
    for (let i = 0; i < 30; i++) stepFrame(1000 / 60, i % 8 === 0);
    return g.scene.isActive('Menu');
  },

  async start(cfg) {
    // Бой ещё открыт — сначала в меню: иначе перезапуск сцены встал бы
    // в очередь, и обёртки легли бы на старый бой
    if (g.scene.isActive('Game')) this.toMenu();
    Math.random = mulberry(cfg.rand ?? cfg.seed ?? 1);
    const match = buildMatch(cfg);
    const menu = g.scene.getScene('Menu');
    cur = {
      id: cfg.id, gameTime: 0, frames: 0, turns: [], turn: null, weapons: {}, anomalies: [],
      deaths: {}, fallDamage: 0, passes: 0, decideMs: {}, maxProjectiles: 0, winner: undefined, usage: {}, blast: null,
      mon: { worm: {}, stateKey: '', stateTime: 0, flyMax: 0 }, stuck: false, cfg,
    };
    menu.start(match);
    // create отрабатывает на следующем шаге — если сцене боя не надо ничего
    // догружать. Загрузчик сцены (картинки места) ждёт настоящих событий
    // сети, а цикл Phaser тут усыплён: шагаем кадры и отдаём управление
    // браузеру, пока сцена не поднимется (до 20 с настоящего времени)
    for (let i = 0; i < 3 && !game(); i++) stepFrame(1000 / 60, true);
    const t0 = realNow();
    while (!game() && realNow() - t0 < 20000) {
      await new Promise((r) => setTimeout(r, 15));
      stepFrame(1000 / 60, true);
    }
    const s = game();
    if (!s) return { ok: false, error: 'сцена боя не поднялась' };
    instrument(s, cfg);
    return {
      ok: true, seed: s.seed, shape: s.shape.id, variant: s.variant?.id ?? null, biome: s.terrain.biome?.id,
      worms: s.worms.length, monsters: s.monsters.length, affixes: s.affixes?.ids ?? s.match.affixes ?? null,
      affix: s.battleAffix?.id ?? null,
    };
  },

  /** Прокрутить до maxFrames кадров или до конца боя. */
  run(maxFrames, { fps = 60, maxGameTime = 2400, maxTurns = 200 } = {}) {
    const dt = 1000 / fps;
    const t0 = realNow();
    for (let i = 0; i < maxFrames; i++) {
      const s = game();
      if (!s) break;
      if (cur.winner !== undefined) {
        // Экран итога: ещё секунда, чтобы он отрисовался
        if (cur.gameTime - cur.endTime > 1.5) break;
      } else if (cur.stuck || cur.gameTime > maxGameTime || s.turn.turnNumber > maxTurns) break;
      if (cur.cfg.ban) enforceBan(s);
      stepFrame(dt, RENDER_EVERY > 0 && cur.frames % RENDER_EVERY === 0);
      cur.frames++;
      cur.gameTime += dt / 1000;
      if (cur.winner === undefined) monitor(s, dt / 1000);
    }
    const s = game();
    return {
      done: cur.winner !== undefined && cur.gameTime - cur.endTime > 1.5,
      over: cur.winner !== undefined,
      stuck: cur.stuck,
      limit: cur.winner === undefined && !!s && (cur.gameTime > maxGameTime || s.turn.turnNumber > maxTurns),
      lost: !s,
      gameTime: cur.gameTime, turn: s?.turn.turnNumber ?? null, realMs: realNow() - t0,
    };
  },

  result() {
    const s = game();
    finishTurn();
    const r = {
      id: cur.id, winner: cur.winner ?? null, turns: cur.turnCount ?? s?.turn.turnNumber ?? null,
      gameTime: Math.round((cur.endTime ?? cur.gameTime) * 10) / 10, frames: cur.frames,
      weapons: cur.weapons, usage: cur.usage, anomalies: cur.anomalies, deaths: cur.deaths, fallDamage: cur.fallDamage,
      passes: cur.passes, maxProjectiles: cur.maxProjectiles,
      decideMs: cur.decideMs,
      selfTurns: cur.turns.filter((t) => t.self > 0),
      // Ходы целиком (для замера баланса): ствол, урон, добивания, что было в запасе
      turnLog: cur.cfg.turnLog ? cur.turns.map(({ booms, from, aim, ...t }) => t) : undefined,
      timeouts: cur.turns.filter((t) => t.end === 'timeout').length,
      survivors: s ? s.worms.filter((w) => w.alive).map((w) => `${w.team}:${w.health}`) : [],
    };
    return r;
  },

  /**
   * Лаборатория одного выстрела (tools/sim/balance.mjs lab): сразу после
   * start(cfg) — боты обеих сторон выключены, первый боец стреляет стволом
   * weapon в ближайшего чужого, и ход доигрывается до начала следующего.
   * Так меряются и стволы, которыми бот не умеет стрелять.
   *
   *   aim: {elev, power} — угол над горизонтом к цели (градусы) и сила 0…1;
   *        {direct, power} — прямо на цель, повёрнуто на direct градусов вверх;
   *   place: 'adjacent' — сперва поставить стрелка вплотную к цели (бита, апперкот).
   *
   * Ответ: урон чужим/своим (снятое здоровье, гибель — всё оставшееся),
   * гибели, расстояние до цели. Газ и огонь меряются только за этот ход.
   */
  async lab({ weapon, aim, place = null, maxTime = 30 }) {
    const s = game();
    if (!s) return { ok: false, error: 'нет боя' };
    const stub = { level: { id: 'lab', passive: true, weapons: [] }, phase: 'lab', update() {}, reset() {} };
    s.bots = s.bots.map(() => stub);
    const tm = s.turn;
    const dt = 1000 / 60;
    const step = (sec, until) => {
      for (let i = 0; i < sec * 60; i++) {
        if (until?.()) return true;
        stepFrame(dt, false);
        cur.frames++; cur.gameTime += dt / 1000;
      }
      return !!until?.();
    };
    if (!step(15, () => s.canAct())) return { ok: false, error: 'ход не начался' };
    const w = tm.activeWorm;
    const foes = s.worms.filter((x) => x.alive && x.team !== w.team);
    if (!foes.length) return { ok: false, error: 'нет целей' };
    const near = (from) => foes.reduce((m, f) => (Math.hypot(f.x - from.x, f.y - from.y) < Math.hypot(m.x - from.x, m.y - from.y) ? f : m));
    let target = near(w);
    if (place === 'adjacent') {
      let placed = false;
      for (const side of [-1, 1]) {
        const x = target.x + side * 26;
        for (let dy = -40; dy <= 4 && !placed; dy += 4) {
          if (w.bodyClear(x, target.y + dy)) { w.x = x; w.y = target.y + dy; placed = true; }
        }
        if (placed) break;
      }
      if (!placed) return { ok: false, error: 'некуда встать' };
      w.vx = 0; w.vy = 0; w.fallStartY = w.y; w.grounded = false;
      step(3, () => w.grounded && Math.abs(w.vx) < 1 && Math.abs(w.vy) < 1);
      if (!w.alive) return { ok: false, error: 'стрелок упал' };
      w.fallStartY = w.y;
      target = near(w);
      if (!s.canAct()) return { ok: false, error: 'ход ушёл' };
    }
    const i = WEAPON_INDEX[weapon];
    tm.ammo[w.team][i] = 5;
    tm.setWeaponIndex(i);
    if (tm.weaponIndex !== i) return { ok: false, error: 'ствол не взят' };
    const dx = target.x - w.x, dy = target.centerY - w.centerY;
    const facing = dx >= 0 ? 1 : -1;
    w.facing = facing;
    const P = (aim.power ?? 0.7) * CFG.AIM_MAX_POWER;
    let ang;   // угол вектора выстрела в координатах экрана
    if (aim.direct != null) ang = Math.atan2(dy, dx) - facing * aim.direct * Math.PI / 180;
    else ang = facing > 0 ? -aim.elev * Math.PI / 180 : Math.PI + aim.elev * Math.PI / 180;
    s.aimAngle = ang;
    const hp = s.worms.map((x) => (x.alive ? x.health : 0));
    const n0 = tm.turnNumber;
    const deaths0 = { ...cur.deaths };
    s.fireActiveWorm(Math.cos(ang) * P, Math.sin(ang) * P);
    if (!cur.turn?.fired) return { ok: false, error: 'не выстрелил' };
    step(maxTime, () => tm.turnNumber !== n0 || cur.winner !== undefined);
    const out = { ok: true, dist: Math.round(Math.hypot(dx, dy)), dx: Math.round(dx), dy: Math.round(dy), foe: 0, self: 0, foeKills: 0, selfKills: 0,
      targetLost: 0, causes: {} };
    s.worms.forEach((x, k) => {
      const lost = hp[k] - (x.alive ? x.health : 0);
      if (lost <= 0) return;
      if (x.team === w.team) { out.self += lost; if (!x.alive && hp[k] > 0) out.selfKills++; } else { out.foe += lost; if (!x.alive && hp[k] > 0) out.foeKills++; }
      if (x === target) out.targetLost = lost;
    });
    for (const [k, v] of Object.entries(cur.deaths)) if (v - (deaths0[k] ?? 0) > 0) out.causes[k] = v - (deaths0[k] ?? 0);
    out.done = tm.turnNumber !== n0 || cur.winner !== undefined;
    return out;
  },

  /** Сколько чего висит в игре — для проверки утечек между боями. */
  counts() {
    let listeners = 0;
    for (const n of g.events.eventNames()) listeners += g.events.listenerCount(n);
    const menu = g.scene.getScene('Menu');
    return {
      textures: g.textures.getTextureKeys().length,
      domNodes: document.getElementsByTagName('*').length,
      gameListeners: listeners,
      menuChildren: menu?.children?.length ?? null,
      menuTweens: menu?.tweens?.getTweens?.().length ?? null,
      canvases: document.getElementsByTagName('canvas').length,
      cacheAudio: g.cache.audio?.entries?.size ?? null,
    };
  },
};
