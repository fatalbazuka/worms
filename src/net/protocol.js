import { CFG } from '../config.js';
import { Crate } from '../entities/Crate.js';
import { Mine } from '../entities/Mine.js';
import { Spring } from '../entities/Spring.js';
import { GasCloud } from '../entities/Gas.js';
import { FirePatch } from '../entities/Fire.js';
import { WEAPONS, WEAPONS_BY_ID } from '../weapons/index.js';

/**
 * Формат обмена ходом — общий для живого боя (net/session.js) и дуэлей
 * по переписке (net/duel.js).
 *
 * За ход передаётся две вещи, и обе нужны:
 *
 *   ПРИКАЗ (command) — что сделал игрок: кто стрелял, откуда, чем и куда.
 *   По нему второй клиент проигрывает выстрел с анимацией, иначе снаряд
 *   просто телепортировался бы в результат.
 *
 *   СНИМОК (state) — чем ход кончился: позиции и здоровье бойцов, воронки,
 *   патроны, ящики, ветер. Это истина.
 *
 * Одним приказом обойтись нельзя: физика идёт по кадровой дельте, и на
 * разных устройствах траектории неизбежно разойдутся. Одним снимком —
 * можно, но тогда чужой ход выглядел бы как мгновенная телепортация.
 * Поэтому: показываем по приказу, состояние берём из снимка. Между ними
 * идёт живой ход (move) — где боец, куда целится, — только для картинки.
 *
 * С COMPAT 4 чужой ход показывается записью ходившего (net/track.js,
 * net/trackPlay.js) — зритель ничего не пересчитывает. Приказ, живой ход
 * и их показ здесь остаются для ходов дуэлей без записи (старые ходы в
 * истории; запись не влезла в тело запроса).
 *
 * Экспорты:
 *   captureCommand / applyCommand — приказ на выстрел и его показ;
 *   captureMove / applyMove, smoothable / lerpMove — живой ход и его
 *     плавный показ (GameScene.followMove, очередь net/playback.js);
 *   captureState / applyState — снимок конца хода;
 *   stateHash, mixAmmo, LEGACY_WEAPONS — свёртка (живут в net/hash.js,
 *     отсюда реэкспорт: тесты берут их из этого файла);
 *   matchConfig — что обязано совпасть у обоих (tests/smoke.mjs).
 *
 * Инварианты. Поля приказа {type,turn,worm,x,y,facing,hang,weapon,vx,vy},
 * живого хода {turn,worm,x,y,facing,hang,zip,aim,charge,weapon,timeLeft} и
 * снимка (turn, team, worm, cursors, over, weapon, wind, explosions, terrain,
 * worms[], ammo, crates (+extra), mines, springs, gas, fire, affix, novel — метки и лёд
 * game/novel.js; explosions[].f — насыпь, не воронка) лежат в истории дуэлей на
 * сервере и приходят от клиентов старых версий: новое — только добавочным
 * полем, а applyState обязан переживать его отсутствие (как gas). Строки
 * патронов у старых клиентов короче — их добивают нулями (WEAPONS только
 * дописываются в конец). Координаты всюду округляются до целых: воронки
 * должны совпасть у обоих. server/bot.mjs читает cmd.weapon. Запись журнала
 * взрывов бывает не воронкой, а сдвигом островка {isle, ox} (аффикс боя,
 * Terrain.moveIsle): её применяют по порядку вместе с воронками. Воронка
 * гибели бойца — {x, y, r, d: номер бойца} (combat.onWormDied): режется в
 * свой миг, по порядку с остальными, а не потом, по месту из снимка, —
 * иначе островок, уехавший после гибели, увозил воронку только у ходившего.
 * Снимок без d (старый клиент) — воронка гибели, как раньше, в kill.
 *
 * Перенос бойца (applyCommand, applyMove, applyState) обязан сбросить
 * fallStartY: иначе местная физика зрителя считает «падение» со старой
 * высоты и снимает hp, которых соперник не терял, — вплоть до гибели.
 *
 * Сцена дёргается по именам: fireActiveWorm, turn.forceTurn,
 * hud.setWeaponIndex, awaitingPeer, setWind, foldChute, crate._land.
 */

export { LEGACY_WEAPONS, mixAmmo, stateHash } from './hash.js';

/** Приказ на выстрел: всё, что нужно, чтобы повторить его визуально. */
export function captureCommand(scene, vx, vy) {
  const w = scene.turn.activeWorm;
  return {
    type: 'shot',
    turn: scene.turn.turnNumber,
    worm: scene.worms.indexOf(w),
    x: Math.round(w.x),
    y: Math.round(w.y),
    facing: w.facing,
    hang: w.hang ?? null,
    weapon: scene.turn.weaponIndex,
    vx: Math.round(vx),
    vy: Math.round(vy),
  };
}

/**
 * Показать чужой выстрел — настоящей физикой сцены: воронки, отброс, урон,
 * падения, ящики, мины, бочки. Итог всё равно приносит снимок (applyState).
 *
 * Состояние хода здесь навязывается приказом, а не сверяется с ним: часы
 * двух клиентов расходятся, и если наш таймер успел оборвать ход, чужой
 * выстрел всё равно обязан проиграться. Ставит scene.replaying (до снимка)
 * и точку отката земли (Terrain.checkpoint). Пока показ идёт: взрывы — мимо
 * журналов и счётчиков своего игрока (GameScene._replayExplode), гибели нет
 * (смертельный урон или вода — Worm._downInShow: вид гибели, а боец жив) —
 * её, как и землю, приносит снимок.
 * @returns {boolean} false — стрелок уже мёртв, показывать нечего
 */
export function applyCommand(scene, cmd) {
  const w = scene.worms[cmd.worm];
  if (!w || !w.alive) return false;

  w.x = cmd.x;
  w.y = cmd.y;
  w.facing = cmd.facing;
  // Стрелял вися или сразу после рывка — у зрителя так же: иначе его копия
  // ещё летела по тросу, пока показывался выстрел
  w.zip = null; w.vx = 0; w.vy = 0;
  if ('hang' in cmd) w.hang = cmd.hang;
  w.grounded = !w.hang && w.supported(w.x, w.y);
  // Перенесли — падать отсюда (см. applyMove: фантомный урон от падения)
  w.fallStartY = w.y;
  scene.turn.state = 'aim';
  scene.turn.currentTeam = w.team;
  scene.turn.activeWorm = w;
  scene.turn.weaponIndex = cmd.weapon;
  scene.hud.setWeaponIndex(cmd.weapon);

  scene.remoteAim = false;
  scene.remoteCharge = 0;
  // Второй выстрел того же хода (дробовик) — тот же показ и та же точка отката
  if (!scene.replaying) scene.replayId = (scene.replayId ?? 0) + 1;
  scene.replaying = true;
  scene.terrain.checkpoint?.();
  scene.fireActiveWorm(cmd.vx, cmd.vy);
  return true;
}

/**
 * Живой ход: где сейчас боец, куда он целится и сколько набрал. Снимает
 * ходящий раз в 100 мс (GameScene._streamMove), зритель показывает.
 *
 * Без этого зритель видел бы соперника застывшим до самого выстрела, а
 * потом сразу результат — «ходы отображаются, когда кончаются».
 * @returns {object|null} null — активного бойца нет
 */
export function captureMove(scene) {
  const w = scene.turn.activeWorm;
  if (!w) return null;
  return {
    turn: scene.turn.turnNumber,
    worm: scene.worms.indexOf(w),
    x: Math.round(w.x),
    y: Math.round(w.y),
    facing: w.facing,
    hang: w.hang ?? null,
    // Летит по тросу: куда. Зритель доводит рывок сам и видит трос, а не
    // бойца, скачущего по воздуху раз в десятую секунды
    zip: w.zip ? [Math.round(w.zip.ax), Math.round(w.zip.ay)] : null,
    aim: Math.round(scene.aimAngle * 1000) / 1000,
    charge: scene.charging ? Math.round(scene.charge * 100) / 100 : 0,
    weapon: scene.turn.weaponIndex,
    timeLeft: Math.round(scene.turn.timeLeft),
  };
}

/**
 * Показать живой ход соперника. Здесь ничего авторитетного нет: позиция и
 * прицел только рисуются, итог хода всё равно принесёт снимок. Поэтому
 * применяем, лишь пока у нас тот же ход и мы действительно ждём соперника
 * (scene.awaitingPeer): опоздавшее движение из прошлого хода или движение
 * во время показа выстрела дёрнуло бы бойца не туда. Тихий отказ — норма.
 * @returns {boolean} применён ли шаг
 */
export function applyMove(scene, m) {
  const t = scene.turn;
  if (!m || m.turn !== t.turnNumber || t.state !== 'aim') return false;
  const w = scene.worms[m.worm];
  if (!w || !w.alive || t.currentTeam !== w.team) return false;
  if (!scene.awaitingPeer?.()) return false;

  if (w.x !== m.x || w.y !== m.y) w.remoteWalkUntil = scene.time.now + 180;
  w.x = m.x;
  w.y = m.y;
  w.facing = m.facing;
  w.vx = 0;
  w.vy = 0;
  // Координаты чужие, земля своя: если они хоть на пиксель разошлись,
  // боец окажется в склоне. Поднимаем ноги до ближайшей свободной точки
  // над местной поверхностью — картинке важнее не провалиться, чем
  // совпасть с соперником до пикселя
  if (!w.bodyClear(w.x, w.y)) {
    for (let dy = 1; dy <= 48; dy++) {
      if (w.bodyClear(w.x, w.y - dy)) { w.y -= dy; break; }
    }
  }
  w.grounded = w.supported(w.x, w.y);
  // Высота, с которой считается урон от падения, — отсюда. Иначе она
  // оставалась прежней (место появления, прошлое падение): шаг соперника,
  // снятый в прыжке или на сходе с уступа, ставил бойца в воздух, местная
  // физика роняла его на пару пикселей, а урон Worm._land считал со старой
  // высоты — десятки hp у зрителя, а на исходе партии и гибель (необратима:
  // воронка не там, свёртка хода у зрителей разная). Урон соперника приходит
  // снимком (applyState), свой зритель не считает.
  w.fallStartY = w.y;
  // Висит на стене или потолке — у нас тоже, иначе боец падал бы у зрителя
  if (m.zip) {
    w.hang = null;
    w.grounded = false;
    if (!w.zip || w.zip.ax !== m.zip[0] || w.zip.ay !== m.zip[1]) {
      w.zip = { ax: m.zip[0], ay: m.zip[1], budget: 3000 };
    }
  } else {
    w.zip = null;
    w.hang = m.hang ?? null;
  }
  // Приземлился у соперника — складываем парашют и у нас: иначе боец
  // «на земле» с раскрытым куполом висел бы так вечно, а с ним и ход
  if (w.grounded && w.parachuting) w.foldChute();

  scene.aimAngle = m.aim;
  scene.remoteAim = true;
  scene.remoteCharge = m.charge ?? 0;
  if (m.weapon !== undefined && m.weapon !== t.weaponIndex) {
    t.weaponIndex = m.weapon;
    scene.hud.setWeaponIndex(m.weapon);
  }
  // Часы хода — его, а не наши: у зрителя таймер иначе застывал бы на нуле
  if (Number.isFinite(m.timeLeft)) t.timeLeft = m.timeLeft;
  return true;
}

/**
 * Можно ли вести бойца плавно между двумя записями: тот же боец и ход, оба
 * на земле или оба висят на одном и том же (полёт по тросу доводит сам
 * applyMove — его не трогаем).
 */
export function smoothable(a, b) {
  return a.worm === b.worm && a.turn === b.turn && !a.zip && !b.zip && (a.hang ?? null) === (b.hang ?? null)
    && Math.hypot(b.x - a.x, b.y - a.y) < 160;
}

/** Промежуточный шаг между записями a и b: позиция, прицел и заряд — по прямой. */
export function lerpMove(a, b, k) {
  const mix = (x, y) => x + (y - x) * k;
  return {
    ...b,
    // Без округления: по целым пикселям боец шёл «лесенкой» — ступенька в кадр
    x: mix(a.x, b.x), y: mix(a.y, b.y),
    aim: mix(a.aim ?? 0, b.aim ?? 0), charge: mix(a.charge ?? 0, b.charge ?? 0),
    timeLeft: Math.round(mix(a.timeLeft ?? 0, b.timeLeft ?? 0)),
    weapon: k < 1 ? a.weapon : b.weapon,
  };
}

/** Снимок партии: итог хода и то, кому ходить дальше. */
export function captureState(scene) {
  return {
    turn: scene.turn.turnNumber,
    team: scene.turn.currentTeam,
    worm: scene.worms.indexOf(scene.turn.activeWorm),
    cursors: scene.turn.teamCursor.slice(),
    over: scene.turn.state === 'over',
    weapon: scene.turn.weaponIndex,
    wind: Math.round(scene.wind),
    explosions: scene.explosionLog.slice(),
    terrain: scene.terrain.hash(),
    worms: scene.worms.map((w) => ({
      x: Math.round(w.x),
      y: Math.round(w.y),
      hp: w.health,
      alive: w.alive,
      facing: w.facing,
      hang: w.hang ?? null,
      // Окопался (тактика) — до своего хода; поле только когда есть
      ...(w.guard ? { guard: 1 } : {}),
    })),
    ammo: scene.turn.ammo.map((row) => row.slice()),
    crates: scene.crates
      .filter((c) => c.alive)
      .map((c) => ({
        x: Math.round(c.x), y: Math.round(c.y), kind: c.kind, landed: c.landed,
        weapon: c.weaponIndex ?? null, rarity: c.rarity ?? null,
        // Двойной ящик (правила арсенала 2, game/crates.js) — второе оружие
        ...(c.extraIndex != null ? { extra: c.extraIndex } : {}),
      })),
    // Мины переживают ход, поэтому едут в снимке наравне с ящиками
    mines: (scene.mines ?? [])
      .filter((m) => m.alive)
      .map((m) => ({
        x: Math.round(m.x), y: Math.round(m.y),
        weapon: m.weapon.id, armed: m.armed, owner: scene.worms.indexOf(m.owner), magnetic: Boolean(m.magnetic),
      })),
    springs: (scene.springs ?? [])
      .filter((sp) => sp.alive)
      .map((sp) => ({
        x: Math.round(sp.x), y: Math.round(sp.y), uses: sp.uses,
        launch: sp.launch ? { vx: Math.round(sp.launch.vx), vy: Math.round(sp.launch.vy) } : null,
      })),
    // Облака газа — тоже между ходами
    gas: (scene.gas ?? [])
      .filter((g) => g.alive)
      .map((g) => ({ x: Math.round(g.x), y: Math.round(g.y), r: g.r, turns: g.turns, dmg: g.dmg, owner: scene.worms.indexOf(g.owner) })),
    // Огонь перчика (entities/Fire.js) — тоже между ходами; в свёртку не
    // идёт (формат заморожен), сверяется по следствиям: здоровью бойцов
    fire: (scene.fire ?? [])
      .filter((f) => f.alive)
      .map((f) => ({ x: f.x, y: f.y, r: f.r, turns: f.turns, dmg: f.dmg, owner: scene.worms.indexOf(f.owner) })),
    // Метки «Маяка» и лёд «Ледышки» (game/novel.js); поле только когда есть
    ...(scene.captureNovel?.() ? { novel: scene.captureNovel() } : {}),
    // Аффикс боя (entities/BattleAffix.js): метки ударов, ход островков — поле
    // только когда аффикс есть; в свёртку не идёт, сверяется по следствиям
    ...(scene.battleAffix ? { affix: scene.battleAffix.capture() } : {}),
    // «Пати на босса» (game/raid.js): чудища, нокауты, связка, метки — поле только
    // в этом режиме; в свёртку не идёт, сверяется по следствиям
    ...(scene.raid ? { raid: scene.captureRaid() } : {}),
  };
}

/**
 * Привести партию к снимку. Показ чужого хода резал землю по-настоящему,
 * но под точкой отката: здесь земля сперва возвращается к ней
 * (Terrain.rollback), потом режутся воронки снимка — итог тот же, что без
 * показа, даже если у зрителя снаряд лёг на пиксель иначе. Снаряды показа
 * уничтожаются, ящики, мины, батуты и газ пересоздаются, бойцы встают по
 * снимку (погибшие — kill с причиной из показа, утонувшие в показе, но
 * живые — всплывают), очередь навязывается forceTurn. Цифры урона —
 * остаток, которого показ не насчитал сам, — только после показа
 * выстрела (scene.replaying) или в дуэли (scene.net.isDuel), и никогда при
 * перемотке истории (fastForward).
 */
export function applyState(scene, state) {
  // Снаряд показа мог не долететь — например, вкладку свернули и кадры
  // перестали идти. Долетев потом, он взорвался бы уже по-настоящему.
  for (const p of scene.projectiles) p.destroy();
  scene.projectiles.length = 0;

  // Земля — как до показа: дальше её режут только воронки снимка
  scene.terrain.rollback?.();
  // Бойцы, чья воронка гибели уже в журнале (d) — kill ниже её не режет
  const craterLogged = new Set();
  for (const e of state.explosions ?? []) {
    // f — насыпь «Кома земли» (Terrain.fillCircle), не воронка
    if (e.f) { scene.terrain.fillCircle(e.x, e.y, e.r); continue; }
    // Сдвиг островка (аффикс «Плывущие острова»): куда встал — по порядку с воронками
    if (e.isle != null) { scene.terrain.moveIsle?.(e.isle, e.ox); continue; }
    // Воронка гибели (combat.onWormDied): только земля — предметы она и у ходившего не задела
    if (e.d != null) { scene.terrain.destroyCircle(e.x, e.y, e.r); craterLogged.add(e.d); continue; }
    scene.terrain.destroyCircle(e.x, e.y, e.r);
    scene.props?.hit(e.x, e.y, e.r * 1.8, false);
  }

  state.worms.forEach((s, i) => {
    const w = scene.worms[i];
    if (!w) return;
    // Координаты ставим и мёртвому: от места гибели остаётся воронка,
    // и она обязана совпасть с воронкой у соперника.
    w.x = s.x;
    w.y = s.y;
    w.facing = s.facing;
    w.vx = 0;
    w.vy = 0;
    // Выбыл в показе (Worm._downInShow): гибель — здесь, по снимку, с
    // причиной из показа и без второго призрака и выкрика (kill читает
    // down); у ходившего уцелел — вид обратно. Флаги показа — снимаем
    const down = w.down;
    if (!s.alive) {
      // Гибель по снимку: в журнал не пишется; воронку режет, только если
      // её нет в журнале (старый снимок) — тогда по месту из снимка
      if (w.alive) {
        scene.stateKill = craterLogged.has(i) ? 'logged' : 'crater';
        try { w.kill(w.doomed ?? 'сеть'); } finally { scene.stateKill = null; }
      }
      w.down = false;
      w.doomed = null;
      return;
    }
    w.down = false;
    w.doomed = null;
    // Пузырь живёт один ход (ход ждёт, пока лопнет): по снимку его нет
    w.bubble = null;
    if (down) w._surfaceView?.();
    // Урон показ насчитал сам, по ходу (цифрой и вспышкой в миг попадания);
    // снимок показывает только остаток — если у зрителя вышло меньше.
    // Не при мгновенной сборке партии из истории (fastForward)
    const lost = w.health - s.hp;
    // и не при досинхронизации живой партии (там показа выстрела не было)
    if (lost > 0 && w.alive && !scene.fastForward && (scene.replaying || scene.net?.isDuel) && w.showHurt) {
      w.showHurt(lost);
    }
    w.health = s.hp;
    w.guard = Boolean(s.guard);
    w.grounded = w.supported(w.x, w.y);
    // Снимок ставит бойца на место: падать отсюда, а не с прошлой высоты (applyMove)
    w.fallStartY = w.y;
    w.zip = null;
    w.hang = s.hang ?? null;
    // У соперника десант уже приземлился, а у нас парашют ещё раскрыт
    if (w.grounded && w.parachuting) w.foldChute();
  });

  // Снимок старого клиента короче (оружия добавляются в конец): недостающие
  // стволы — по нулям, а не undefined
  scene.turn.ammo = state.ammo.map((row) => {
    const r = row.slice();
    while (r.length < WEAPONS.length) r.push(0);
    return r;
  });
  scene.setWind(state.wind);

  // Ящики пересоздаём: они появляются и исчезают по ходу партии
  for (const c of scene.crates) c.destroy();
  scene.crates = (state.crates ?? []).map((c) => {
    const crate = new Crate(scene, c.x, c.kind, c.weapon ?? null, c.rarity ?? null, c.extra ?? null);
    crate.y = c.y;
    if (c.landed) crate._land();
    return crate;
  });

  // Мины пересобираем так же, как ящики: их состав меняется по ходу партии
  for (const m of scene.mines ?? []) m.destroy();
  scene.mines = (state.mines ?? []).map((m) => {
    const mine = new Mine(scene, m.x, m.y,
      WEAPONS_BY_ID[m.weapon] ?? WEAPONS_BY_ID.mine, scene.worms[m.owner] ?? null, { magnetic: Boolean(m.magnetic) });
    if (m.armed) { mine.armed = true; mine.armTimer = 0; }
    return mine;
  });

  // Батуты — так же: ставят и ломают по ходу партии
  for (const sp of scene.springs ?? []) sp.destroy();
  scene.springs = (state.springs ?? []).map((sp) => {
    const spring = new Spring(scene, sp.x, sp.y, null, sp.launch ?? null);
    if (Number.isFinite(sp.uses)) spring.uses = sp.uses;
    return spring;
  });

  // Газ — так же. Старый снимок без поля облака не трогает
  if (state.gas || scene.gas?.length) {
    for (const g of scene.gas ?? []) g.destroy();
    scene.gas = (state.gas ?? []).map((g) => new GasCloud(scene, g.x, g.y,
      { radius: g.r, turns: g.turns, damage: g.dmg }, scene.worms[g.owner] ?? null));
  }

  // Огонь — так же. Старый снимок без поля огня не трогает
  if (state.fire || scene.fire?.length) {
    for (const f of scene.fire ?? []) f.destroy();
    scene.fire = (state.fire ?? []).map((f) => new FirePatch(scene, f.x, f.y,
      { r: f.r, turns: f.turns, damage: f.dmg }, scene.worms[f.owner] ?? null));
  }

  // Метки и лёд — так же (старый снимок без поля: меток и льда нет)
  scene.applyNovel?.(state.novel);
  if (state.raid) scene.applyRaid?.(state.raid);

  scene.replaying = false;
  scene.explosionLog = [];
  // Аффикс боя: метки и островки — по снимку. Старый снимок без поля не трогает
  if (state.affix) scene.battleAffix?.restore(state.affix);

  // Очередь принимаем как есть. Если ходивший объявил конец партии,
  // очередь навязывать нечему — победу клиент увидит сам по трупам.
  if (!state.over && state.worm >= 0) {
    scene.turn.forceTurn({
      turn: state.turn, team: state.team, worm: state.worm,
      weapon: state.weapon, cursors: state.cursors,
    });
  }
}

/** Параметры партии, которые обязаны совпасть у обоих игроков. */
export function matchConfig(scene) {
  return {
    seed: scene.seed,
    biome: scene.terrain.biome.id,
    worldW: CFG.WORLD_W,
    worldH: CFG.WORLD_H,
  };
}
