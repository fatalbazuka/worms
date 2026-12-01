/**
 * Каждое оружие по отдельности: что оно делает с мишенью и с землёй.
 *
 * Проверять оружие через обычный ход дорого и ненадёжно: очередь уходит
 * другой команде, снаряд летит по настоящей карте и попадает то в холм, то
 * в воду. Здесь бой ставится вручную — стрелок и мишень на ровной площадке
 * на известном расстоянии, — а выстрел делается прямым вызовом оружия, мимо
 * очереди. Измеряется то, что игрок видит: сколько снял здоровья, сколько
 * выгрыз земли, насколько отбросил.
 *
 * Ожидания заданы по смыслу оружия, а не по текущим числам: базука обязана
 * рыть, бита — толкать и не рыть, мина — не подрываться под тем, кто её
 * поставил. Числа в реестре можно менять, набор от этого не покраснеет.
 *
 *   node tests/run.mjs weapons
 *   node tests/weapons.mjs http://127.0.0.1:5173   (против уже поднятого сервера)
 */
import { chromium } from 'playwright';
import { checker, launchOptions, waitMenu, watchErrors, advancedMenu } from './browser.mjs';

const URL = process.argv[2] || 'http://127.0.0.1:5173';

const { check, failures } = checker();

const browser = await chromium.launch(launchOptions());
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await advancedMenu(page);
const errors = [];
watchErrors(page, errors);

await page.goto(`${URL}/?biome=forest&seed=777`, { waitUntil: 'domcontentloaded' });

const menuReady = () => waitMenu(page);
await menuReady();

// Хотсит: боты не должны вмешиваться в измерение
await page.evaluate(async () => {
  const { HOTSEAT } = await import('/src/core/match.js');
  window.__WORMS__.scene.getScene('Menu').start(HOTSEAT);
});
await page.waitForFunction(
  () => window.__WORMS__?.scene.isActive('Game')
    && window.__WORMS__.scene.getScene('Game').turn?.activeWorm && !window.__WORMS__.scene.getScene('Game').landing(),
  null, { timeout: 40000 },
);
await page.waitForTimeout(800);

// Ветер сбивает настильный выстрел в упор — на стенде он только мешает
await page.evaluate(() => { window.__WORMS__.scene.getScene('Game').wind = 0; });

/**
 * Каждому оружию — своя нетронутая площадка.
 *
 * Перезапускать сцену под каждое оружие оказалось и долго, и ненадёжно.
 * Вместо этого стенд едет по карте: следующее оружие ищет ровное место
 * правее предыдущего, за пределами старых воронок. Здоровье обоих бойцов
 * перед каждым выстрелом возвращается к сотне, иначе мишень не доживает
 * до конца списка.
 */
let spot = 300;
const nextSpot = () => (spot += 420);

/**
 * Готовит стенд под один выстрел и делает его.
 *
 * Площадку ищем сами: ровный участок, где под обоими бойцами есть земля и
 * оба стоят выше воды. Стрелок и мишень разводятся на `gap`, целимся точно
 * в мишень — так измеряется само оружие, а не меткость.
 */
const shoot = (weaponId, gap, aimAtTarget, fromX) => page.evaluate(
  async ([id, dist, aimAt, startX]) => {
    const s = window.__WORMS__.scene.getScene('Game');
    const { WEAPONS_BY_ID } = await import('/src/weapons/index.js');
    const weapon = WEAPONS_BY_ID[id];

    // Ровная площадка: ищем x, где поверхность почти не меняется на 200 px
    // Идём от заданного места вправо и, если не нашли, по кругу с начала:
    // стендов больше, чем помещается на карте в один проход. Кратеры от
    // прошлых выстрелов сами отсеиваются проверкой на ровность.
    // Ровность меряем по всей площадке, а не по её краям: бугор посередине
    // упирал луч дробовика в землю в двадцати пикселях от стрелка, и
    // проверка ругалась на оружие вместо стенда.
    let base = null;
    const span = s.terrain.width - 400;
    for (let k = 0; k < span / 20 && !base; k++) {
      const x = 200 + ((startX - 200 + k * 20) % span);
      const a = s.terrain.surfaceYAt(x, 0);
      if (a === null || a >= 560) continue;
      // Требуем не идеальной плоскости — после первой же воронки такой на
      // карте не остаётся, — а двух вещей: мишень стоит примерно на той же
      // высоте, и между ними нет бугра выше площадки, в который упёрся бы
      // настильный выстрел. Понижения рельефа не мешают.
      let ok = true;
      for (let d = 10; d < dist && ok; d += 10) {
        const h = s.terrain.surfaceYAt(x + d, 0);
        if (h === null || h < a - 4) ok = false;              // бугор на пути
      }
      const end = s.terrain.surfaceYAt(x + dist, 0);
      if (end === null || Math.abs(end - a) > 8) ok = false;  // мишень не вровень
      if (ok) base = { x, y: a };
    }
    if (!base) return { error: 'ровной площадки не нашлось' };

    const shooter = s.turn.activeWorm;
    if (!shooter?.alive) return { error: 'стрелок не жив' };
    const target = s.worms.find((w) => w.alive && w.team !== shooter.team);
    if (!target) return { error: 'некому быть мишенью' };

    // Остальных убираем с площадки, чтобы не ловили осколки
    for (const w of s.worms) {
      if (w === shooter || w === target) continue;
      w.x = 60; w.y = 200; w.vx = 0; w.vy = 0;
    }

    shooter.x = base.x; shooter.y = base.y; shooter.vx = 0; shooter.vy = 0;
    shooter.grounded = true; shooter.health = 100;
    target.x = base.x + dist; target.y = s.terrain.surfaceYAt(base.x + dist, 0);
    target.vx = 0; target.vy = 0; target.grounded = true; target.health = 100;
    shooter.facing = 1;

    // Прицел: либо точно в мишень, либо навесом — как просит проверка
    const dx = target.x - shooter.x;
    const dy = target.centerY - shooter.centerY;
    const len = Math.hypot(dx, dy) || 1;
    // Быстро и настильно: на дистанции стенда снаряд не успевает провиснуть,
    // и попадание зависит от оружия, а не от того, угадали ли мы навес.
    const speed = 900;
    const dir = aimAt
      ? { x: dx / len, y: dy / len }
      : { x: Math.cos(-0.7), y: Math.sin(-0.7) };

    const before = {
      health: target.health,
      x: target.x,
      solid: s.terrain.solid.reduce((a, v) => a + v, 0),
      shooterHealth: shooter.health,
      mines: s.mines.length,
    };

    // Стреляем мимо очереди: очередь тут не проверяется, а её передача
    // сбросила бы стенд на следующего бойца.
    const shots = weapon.fire(s, shooter.x, shooter.centerY,
      dir.x * speed, dir.y * speed, shooter);
    s.projectiles.push(...shots);

    window.__probe = { before, shooter, target, weapon };
    return { ok: true, flying: shots.length, gap: Math.round(dist) };
  }, [weaponId, gap, aimAtTarget, fromX],
);

/** Ждём, пока снаряды отработают, и снимаем итог. */
async function settle(ms = 6000) {
  await page.waitForFunction(
    () => window.__WORMS__.scene.getScene('Game').projectiles.length === 0,
    null, { timeout: ms },
  ).catch(() => {});
  await page.waitForTimeout(400);
  return page.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    const { before, target, shooter } = window.__probe;
    // Где рвануло относительно мишени. Без этого «ноль урона» ничего не
    // объясняет: то ли оружие не бьёт, то ли снаряд улетел мимо.
    const last = s.explosionLog[s.explosionLog.length - 1] ?? null;
    return {
      boom: last ? `взрыв в ${Math.round(last.x - target.x)},`
        + `${Math.round(last.y - target.centerY)} от мишени r=${last.r}` : 'взрыва не было',
      damage: before.health - target.health,
      selfDamage: before.shooterHealth - shooter.health,
      crater: before.solid - s.terrain.solid.reduce((a, v) => a + v, 0),
      moved: Math.round(Math.abs(target.x - before.x)),
      mines: s.mines.length - before.mines,
      targetAlive: target.alive,
    };
  });
}

// ---------------------------------------------------------------- взрывное
// Оружие прямого выстрела: целимся в мишень и ждём и урона, и воронки.
for (const id of ['bazooka', 'grenade', 'cluster', 'mole', 'banana', 'holy', 'mortar']) {
  const start = await shoot(id, 90, true, nextSpot());
  if (start.error) { check(`${id}: стенд собрался`, false, start.error); continue; }
  const r = await settle();
  check(`${id}: наносит урон в упор`, r.damage > 0,
    `${r.damage} hp, воронка ${r.crater} px, отбросило на ${r.moved} px, ${r.boom}`);
  check(`${id}: рвёт землю`, r.crater > 100, `${r.crater} px`);
}

// ------------------------------------------------------------- стрелковое
{
  const start = await shoot('shotgun', 90, true, nextSpot());
  if (start.error) check('дробовик: стенд собрался', false, start.error);
  else {
    check('дробовик: попадание считается сразу', start.flying === 0,
      `снарядов в воздухе: ${start.flying}`);
    const r = await settle(1500);
    check('дробовик: наносит урон', r.damage > 0, `${r.damage} hp, ${r.boom}`);
    check('дробовик: вплотную ложится вся дробь (3 × 8)', r.damage >= 20, `${r.damage} hp`);
  }
}

// ------------------------------------------------------------ ближний бой
// Бита бьёт в упор: мишень ставим вплотную, как это и бывает в бою.
{
  const start = await shoot('bat', 34, true, nextSpot());
  if (start.error) check('бита: стенд собрался', false, start.error);
  else {
    const r = await settle(1500);
    check('бита: отбрасывает соседа', r.moved > 20, `сдвинуло на ${r.moved} px`);
    check('бита: наносит урон', r.damage > 0, `${r.damage} hp`);
    check('бита: земля цела', r.crater === 0, `${r.crater} px`);
  }
}

// А теперь так, как бьют в настоящем бою: прицел в начале хода стоит на
// 45°, и никто его не опускает ради удара в упор. Раньше бита в этом
// случае промахивалась всегда — удар уходил соседу над головой.
{
  const start = await shoot('bat', 30, false, nextSpot());
  if (start.error) check('бита под углом: стенд собрался', false, start.error);
  else {
    const r = await settle(1500);
    check('бита достаёт соседа и при прицеле в 45°', r.damage > 0 && r.moved > 10,
      `${r.damage} hp, сдвинуло на ${r.moved} px`);
  }
}

// -------------------------------------------------------------- снаряжение
{
  const start = await shoot('dynamite', 40, true, nextSpot());
  if (start.error) check('динамит: стенд собрался', false, start.error);
  else {
    // Фитиль 4 с игрового времени; в безголовом браузере игра идёт медленнее часов
    const r = await settle(25000);
    check('динамит: рвёт землю и задевает соседа', r.crater > 100 && r.damage > 0,
      `${r.damage} hp, воронка ${r.crater} px`);
  }
}

// Мина — единственное оружие, которое переживает ход. Главное к ней
// требование: поставивший должен успеть уйти. Проверяем оба случая —
// стрелок остаётся рядом и стрелок отходит.
{
  const start = await shoot('mine', 200, true, nextSpot());
  if (start.error) check('мина: стенд собрался', false, start.error);
  else {
    // Магнитная мина бросается: летит и становится миной там, где легла
    check('мина: бросается и ложится на землю', start.flying === 1 && start.gap === 200);
    await page.waitForFunction(() => window.__WORMS__.scene.getScene('Game').mines.length > 0,
      null, { timeout: 8000 }).catch(() => {});
    const placed = await page.evaluate(
      () => window.__WORMS__.scene.getScene('Game').mines.length);
    check('мина: появилась в мире', placed > 0, `мин на карте: ${placed}`);

    // Ждём не по часам, а по состоянию мины: игровое время под нагрузкой
    // идёт втрое медленнее реального, и фиксированная пауза проверяла бы
    // не мину, а скорость машины.
    await page.waitForFunction(
      () => window.__WORMS__.scene.getScene('Game').mines[0]?.armed !== false,
      null, { timeout: 30000 },
    ).catch(() => {});
    // Взведённая мина, под которой стоит хозяин, должна молчать
    await page.waitForTimeout(1500);
    const own = await page.evaluate(() => {
      const s = window.__WORMS__.scene.getScene('Game');
      const { shooter, before } = window.__probe;
      return { selfDamage: before.shooterHealth - shooter.health, mines: s.mines.length };
    });
    check('мина: не подрывается под своим же хозяином', own.selfDamage === 0,
      `хозяин потерял ${own.selfDamage} hp, мин осталось ${own.mines}`);

    // А на чужого обязана сработать
    await page.evaluate(() => {
      const s = window.__WORMS__.scene.getScene('Game');
      const m = s.mines[0];
      const { target } = window.__probe;
      if (m) { target.x = m.x; target.y = m.y; target.vx = 0; target.vy = 0; }
    });
    // Опять по состоянию, а не по часам: фитиль тикает игровым временем
    await page.waitForFunction(() => {
      const s = window.__WORMS__.scene.getScene('Game');
      const { target } = window.__probe;
      return s.mines.length === 0 || target.health < 100 || !target.alive;
    }, null, { timeout: 30000 }).catch(() => {});
    const foe = await page.evaluate(() => {
      const s = window.__WORMS__.scene.getScene('Game');
      const { target } = window.__probe;
      const m = s.mines[0];
      return {
        health: target.health, mines: s.mines.length, alive: target.alive,
        state: m
          ? `взведена=${m.armed} фитиль=${m.fuse.toFixed(2)} хозяинушёл=${m.ownerLeft}`
            + ` до мишени=${Math.round(Math.hypot(target.x - m.x, target.centerY - m.y))}`
          : 'мины нет',
      };
    });
    check('мина: срабатывает на чужого', foe.health < 100 || !foe.alive,
      `у мишени ${foe.health} hp, мин ${foe.mines}, ${foe.state}`);
  }
}

// ------------------------------------------------------- оружие с целью
// Авиаудар и телепорт бьют не по траектории, а в точку: сторона — куда
// смотрит ствол, дальность — сила. Стенд тот же, но точку задаём силой.
{
  const start = await shoot('bat', 120, true, nextSpot());   // только расставить
  await settle(1500);
  if (start.error) check('авиаудар: стенд собрался', false, start.error);
  else {
    const fired = await page.evaluate(async () => {
      const s = window.__WORMS__.scene.getScene('Game');
      const { CFG } = await import('/src/config.js');
      const { WEAPONS_BY_ID } = await import('/src/weapons/index.js');
      const w = WEAPONS_BY_ID.airstrike;
      const { shooter, target } = window.__probe;
      target.health = 100; shooter.health = 100;
      window.__probe.before.health = 100;
      window.__probe.before.solid = s.terrain.solid.reduce((a, v) => a + v, 0);
      window.__probe.before.x = target.x;
      // Сила так, чтобы точка удара пришлась ровно на мишень. Угол ствола
      // авиаудару не важен — берём крутой, как в бою из-за холма.
      const p = (target.x - shooter.x) / w.reach;
      const vx = Math.cos(-1.2) * p * CFG.AIM_MAX_POWER;
      const vy = Math.sin(-1.2) * p * CFG.AIM_MAX_POWER;
      const point = w.targetPoint(s, shooter, vx, vy);
      const shots = w.fire(s, shooter.x, shooter.centerY, vx, vy, shooter);
      s.projectiles.push(...shots);
      return { missiles: shots.length, aimDx: Math.round(point.x - target.x), allAbove: shots.every((m) => m.y < 0) };
    });
    check('авиаудар: пять ракет сверху', fired.missiles === 5 && fired.allAbove, JSON.stringify(fired));
    const r = await settle(9000);
    check('авиаудар: накрывает мишень и рвёт землю', r.damage > 0 && r.crater > 100,
      `${r.damage} hp, воронка ${r.crater} px, ${r.boom}`);
    check('авиаудар: стрелка не задевает', r.selfDamage === 0, `${r.selfDamage} hp`);
  }
}

{
  const start = await shoot('bat', 120, true, nextSpot());   // только расставить
  await settle(1500);
  if (start.error) check('телепорт: стенд собрался', false, start.error);
  else {
    const tp = await page.evaluate(async () => {
      const s = window.__WORMS__.scene.getScene('Game');
      const { CFG } = await import('/src/config.js');
      const { WEAPONS_BY_ID } = await import('/src/weapons/index.js');
      const w = WEAPONS_BY_ID.teleport;
      const { shooter } = window.__probe;
      shooter.health = 100;
      const from = { x: shooter.x, y: shooter.y };
      // Вверх и вправо на полсилы: точка в воздухе, встать надо на землю
      const vx = Math.cos(-1.0) * 0.5 * CFG.AIM_MAX_POWER;
      const vy = Math.sin(-1.0) * 0.5 * CFG.AIM_MAX_POWER;
      const point = w.targetPoint(s, shooter, vx, vy);
      const shots = w.fire(s, shooter.x, shooter.centerY, vx, vy, shooter);
      return {
        shots: shots.length, from, to: { x: shooter.x, y: shooter.y }, point,
        onGround: shooter.supported(shooter.x, shooter.y), clear: shooter.bodyClear(shooter.x, shooter.y),
      };
    });
    await page.waitForTimeout(1500);
    const after = await page.evaluate(() => {
      const { shooter } = window.__probe;
      return { health: shooter.health, x: Math.round(shooter.x), alive: shooter.alive };
    });
    check('телепорт: переносит бойца в точку прицела',
      tp.shots === 0 && Math.abs(tp.to.x - tp.point.x) < 1 && Math.abs(tp.to.x - tp.from.x) > 100,
      `${Math.round(tp.from.x)} → ${Math.round(tp.to.x)}`);
    check('телепорт: встаёт на землю, а не в землю и не в воздух', tp.onGround && tp.clear,
      `опора ${tp.onGround}, свободно ${tp.clear}`);
    check('телепорт: без урона от падения', after.alive && after.health === 100, `${after.health} hp`);
  }
}

// --------------------------------------------------- свои механики стволов
// Кадры — вручную, на паузе сцены: проверяется правило оружия, а не
// скорость машины. Стенд (shoot) лишь расставляет бойцов; выстрел здесь же.
{
  // Базука: на вершине дуги двигатель — полка без падения; бот знает то же
  const baz = await page.evaluate(async () => {
    const s = window.__WORMS__.scene.getScene('Game');
    s.scene.pause();
    const { WEAPONS_BY_ID } = await import('/src/weapons/index.js');
    const { Projectile } = await import('/src/entities/Projectile.js');
    const { simulateShot } = await import('/src/ai/ballistics.js');
    const B = WEAPONS_BY_ID.bazooka;
    const out = [];
    for (const [ang, pw] of [[0.8, 0.6], [0.35, 0.8]]) {
      const vx = Math.cos(ang) * pw * 1200, vy = -Math.sin(ang) * pw * 1200;
      // Прикидка бота — до настоящего полёта: тот выгрызет воронку
      const sim = simulateShot(s, 300, 60, vx, vy, B, null);
      const p = new Projectile(s, 300, 60, vx, vy, B, null);
      p.insideGround = false;
      let ys = [];
      for (let i = 0; i < 400 && p.alive; i++) {
        p.update(1 / 60);
        if (p.cruiseLeft > 0) ys.push(p.y);
      }
      out.push({ cruised: Boolean(p.cruised), flat: ys.length ? Math.round(Math.max(...ys) - Math.min(...ys)) : -1,
        frames: ys.length, miss: Math.round(Math.hypot(sim.x - p.x, sim.y - p.y)) });
      p.destroy();
    }
    s.scene.resume();
    return out;
  });
  check('базука: на вершине дуги двигатель — почти полсекунды летит ровно',
    baz.every((b) => b.cruised && b.frames >= 20 && b.flat <= 4), JSON.stringify(baz));
  check('базука: бот считает полёт с двигателем так же (simulateShot)', baz.every((b) => b.miss < 12), JSON.stringify(baz));
}
{
  // Граната: цифра фитиля над ней; тап — взрыв сразу, не ждёт фитиля
  const start = await shoot('bat', 120, true, nextSpot());   // только расставить
  await settle(1500);
  if (start.error) check('граната: стенд собрался', false, start.error);
  else {
    const g = await page.evaluate(async () => {
      const s = window.__WORMS__.scene.getScene('Game');
      s.scene.pause();
      const { WEAPONS_BY_ID } = await import('/src/weapons/index.js');
      const { shooter, target } = window.__probe;
      target.health = 100;
      const p = WEAPONS_BY_ID.grenade.fire(s, target.x - 60, target.centerY - 110, 90, 0, shooter)[0];
      p.insideGround = false;
      p.update(1 / 60);
      const digit = p.fuseText?.text ?? null;
      let best = 1e9, at = 0;
      for (let i = 0; i < 60 && p.alive; i++) {
        p.update(1 / 60);
        const d = Math.hypot(p.x - target.x, p.y - target.centerY);
        if (d < best) { best = d; at = p.age; }
        if (d < 45 && p.vy > 0) break;
      }
      const age = p.age;
      const tapped = p.alive && p.split();
      s.scene.resume();
      return { digit, tapped, gone: !p.alive, age: +age.toFixed(2), dmg: 100 - target.health, best: Math.round(best), at: +at.toFixed(2) };
    });
    check('граната: секунды до взрыва видны цифрой', g.digit === '3', JSON.stringify(g));
    check('граната: тап в полёте — взрыв сразу, задевает мишень', g.tapped && g.gone && g.age < 2.5 && g.dmg > 0, JSON.stringify(g));
  }
}
{
  // Святая: своих не ранит и не толкает, а лечит; чужих — как прежде
  const start = await shoot('bat', 70, true, nextSpot());    // только расставить
  await settle(1500);
  if (start.error) check('святая: стенд собрался', false, start.error);
  else {
    const h = await page.evaluate(async () => {
      const s = window.__WORMS__.scene.getScene('Game');
      const { WEAPONS_BY_ID } = await import('/src/weapons/index.js');
      const { shooter, target } = window.__probe;
      shooter.health = 60; target.health = 100;
      shooter.vx = 0; shooter.vy = 0;
      WEAPONS_BY_ID.holy.onDetonate(s, { owner: shooter }, (shooter.x + target.x) / 2, target.centerY);
      return { own: shooter.health, foe: target.health, ownV: Math.round(Math.hypot(shooter.vx, shooter.vy)), foeV: Math.round(Math.hypot(target.vx, target.vy)) };
    });
    check('святая: свои целы, не отброшены и подлечены; врагу — полной мерой',
      h.own === 80 && h.ownV === 0 && h.foe < 70 && h.foeV > 100, JSON.stringify(h));
  }
}
{
  // Магнит: поле над врагом отрывает его от земли, держит, разряд — и он
  // падает с высоты. Над водой у берега так топят
  const start = await shoot('bat', 120, true, nextSpot());   // только расставить
  await settle(1500);
  if (start.error) check('магнит: стенд собрался', false, start.error);
  else {
    const m = await page.evaluate(async () => {
      const s = window.__WORMS__.scene.getScene('Game');
      s.scene.pause();
      const { WEAPONS_BY_ID } = await import('/src/weapons/index.js');
      const { Projectile } = await import('/src/entities/Projectile.js');
      const { shooter, target } = window.__probe;
      target.health = 100;
      const y0 = target.y;
      // Тап в полёте: магнит летит и зависает над мишенью
      const mg = new Projectile(s, target.x - 50, target.centerY - 140, 40, 0, WEAPONS_BY_ID.magnet, shooter);
      mg.insideGround = false;
      s.projectiles.push(mg);
      mg.update(1 / 60);
      mg.split();
      const field = s.projectiles.find((p) => p.alive && p.weapon.projectile.field);
      let top = y0;
      for (let i = 0; i < 400 && (field?.alive || !target.grounded); i++) {
        for (const w of s.worms) w.update(1 / 60);
        for (const p of s.projectiles) p.update(1 / 60);
        s.projectiles = s.projectiles.filter((p) => p.alive);
        top = Math.min(top, target.y);
      }
      s.scene.resume();
      return { field: Boolean(field), lifted: Math.round(y0 - top), dmg: 100 - target.health, landed: target.grounded, alive: target.alive };
    });
    check('магнит: тап — зависает, поле поднимает врага и роняет: разряд и падение',
      m.field && m.lifted > 80 && m.dmg > 10 && m.landed, JSON.stringify(m));
  }
}

{
  // Дробь веером: вплотную в бойца ложится вся, издалека — одна дробина.
  // Лучами в воздухе над картой: земля тут ни при чём
  const fan = await page.evaluate(async () => {
    const s = window.__WORMS__.scene.getScene('Game');
    const { WEAPONS_BY_ID } = await import('/src/weapons/index.js');
    const S = WEAPONS_BY_ID.shotgun;
    const { shooter, target } = window.__probe;
    const keep = { sx: shooter.x, sy: shooter.y, tx: target.x, ty: target.y };
    const out = {};
    for (const gap of [70, 320]) {
      shooter.x = 400; shooter.y = 60; target.x = 400 + gap; target.y = 60;
      out[gap] = S.pelletDirs(1, 0).filter(({ dx, dy }) => S.beam(s, shooter.x, shooter.centerY, dx, dy, shooter).worm === target).length;
    }
    shooter.x = keep.sx; shooter.y = keep.sy; target.x = keep.tx; target.y = keep.ty;
    return out;
  });
  check('дробовик: дробь веером — вплотную все три в цель, за 320 px одна', fan[70] === 3 && fan[320] === 1, JSON.stringify(fan));
}

// --- оружие башни и эмодзи-предметы: на настоящей башне ---
{
  const tp = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await advancedMenu(tp);
  tp.on('pageerror', (e) => errors.push(`pageerror(башня): ${e.message}`));
  await tp.addInitScript(() => localStorage.setItem('worms.play.v1', JSON.stringify({ level: 'rookie' })));
  await tp.goto(`${URL}/?seed=4242`, { waitUntil: 'domcontentloaded' });
  await tp.waitForFunction(() => window.__WORMS__?.scene.isActive('Menu'), null, { timeout: 40000 });
  await tp.evaluate(async () => {
    const { towerMatch } = await import('/src/core/match.js');
    // Без ступенек (правило climb): проверки оружия опираются на геометрию
    // этой башни (мине есть куда ползти, лазеру — от чего отразиться), а
    // ступеньки меняют и карту, и расстановку
    const m = towerMatch('dummy');
    window.__WORMS__.scene.getScene('Menu').start({ ...m, rules: { ...m.rules, climb: false } });
  });
  await tp.waitForFunction(() => window.__WORMS__.scene.getScene('Game')?.canPlayerAct?.(), null, { timeout: 40000 });
  const r = await tp.evaluate(async () => {
    const s = window.__WORMS__.scene.getScene('Game');
    s.hud.setHelp(false);
    const { WEAPONS_BY_ID } = await import('/src/weapons/index.js');
    const { Projectile } = await import('/src/entities/Projectile.js');
    const w = s.turn.activeWorm;
    const step = (p, n, f) => { for (let i = 0; i < n && p.alive; i++) { p.update(1 / 60); f?.(p); } };
    // Гиря сверху на пол рядом с бойцом: проламывает и рвётся ниже
    const pw = new Projectile(s, w.x + 60, w.y - 200, 0, 0, WEAPONS_BY_ID.weight, null);
    let at = null;
    step(pw, 400, (p) => { if (p.pierced && at === null) at = p.y; });
    const weight = { pierced: Boolean(pw.pierced), exploded: !pw.alive, below: pw.y > (at ?? 1e9) };
    // Липучка: прилипает и рвётся сама
    const ps = new Projectile(s, w.x, w.y - 40, 300, -100, WEAPONS_BY_ID.sticky, null);
    let stuck = false;
    step(ps, 600, (p) => { stuck ||= p.stuck; });
    // Батут под ногами: подбрасывает
    s.addSpring(w.x, w.y - 2, null);
    const y0 = w.y; let minY = y0;
    for (let i = 0; i < 60; i++) { s.springs[0]?.update(1 / 60); w.update(1 / 60); minY = Math.min(minY, w.y); }
    // Батут-оружие: боец летит по прицелу, под ногами пружина с тем же броском.
    // Бросок — на пару сотен пикселей вправо и вверх, а старт — от зерна, и
    // после правки генерации он может оказаться под потолком: ставим бойца
    // туда, где над ним и справа пусто, — такое место на башне есть всегда
    const roomy = s.terrain.standSpots().find((p) => !s.terrain.solidInRect(p.x - 20, p.y - 300, p.x + 280, p.y - 40));
    if (roomy) { w.x = roomy.x; w.y = roomy.y; w.vx = 0; w.vy = 0; w.snapToGround(); w.fallStartY = w.y; }
    const other = s.worms.find((o) => o !== w && o.alive);
    const n0 = s.springs.length;
    const wx = w.x;
    WEAPONS_BY_ID.spring.fire(s, w.x, w.y, 400, -700, w);
    const pad = s.springs[n0];
    const launched = { vx: w.vx, vy: w.vy };
    for (let i = 0; i < 20; i++) w.update(1 / 60);
    pad._launch(other);
    const second = { vx: other.vx, vy: other.vy, uses: pad.uses };
    const springFire = {
      flew: launched.vx > 0 && launched.vy < 0 && w.x > wx + 20,
      pad: Boolean(pad?.launch) && pad.x === wx,
      same: second.vx === pad.launch.vx && second.vy === pad.launch.vy && second.uses === 0,
    };
    // Удар чувствуется: стоп-кадр, здоровье над головой тает, а не прыгает
    const hitW = s.worms.find((o) => o.alive && o !== w && o !== other) ?? other;
    hitW.shownHealth = hitW.health;
    s.explode(hitW.x, hitW.centerY, { radius: 8, damageRadius: 40, damage: 50, knockback: 0, shake: 0 });
    hitW.update(1 / 60);
    const juice = { stop: (s._stop ?? 0) > performance.now(), lag: hitW.shownHealth > hitW.health, hp: hitW.health };
    // Укрытия впечатаны в землю: твердь там, где предмет, взрыв её выгрызает
    const st = s.props.stamped[0];
    const solidIn = () => {
      let n = 0;
      for (let y = Math.round(st.y - st.size * 0.6); y < st.y - 2; y += 2) {
        for (let x = Math.round(st.x - st.size * 0.2); x < st.x + st.size * 0.2; x += 2) n += s.terrain.solidAt(x, y) ? 1 : 0;
      }
      return n;
    };
    const before = solidIn();
    s.explode(st.x, st.y - st.size * 0.35, { radius: 22, damageRadius: 30, damage: 0, knockback: 0, shake: 0 });
    return {
      weight, sticky: { stuck, exploded: !ps.alive }, rise: y0 - minY, springFire, juice,
      stamped: s.props.stamped.length, before, after: solidIn(), name: st.name,
    };
  });
  check('гиря: проламывает пол и рвётся этажом ниже',
    r.weight.pierced && r.weight.exploded && r.weight.below, JSON.stringify(r.weight));
  check('липучка: прилипает к поверхности и взрывается по фитилю', r.sticky.stuck && r.sticky.exploded);
  check('батут: подбрасывает вставшего на него бойца', r.rise > 60, `${Math.round(r.rise)} px`);
  check('сильное попадание: стоп-кадр, здоровье над головой тает постепенно',
    r.juice.stop && r.juice.lag, JSON.stringify(r.juice));
  check('батут-оружие: боец летит по прицелу, пружина один раз бросает следующего так же',
    r.springFire.flew && r.springFire.pad && r.springFire.same, JSON.stringify(r.springFire));
  check('укрытия впечатаны в землю, взрыв выгрызает из них кусок',
    r.stamped >= 3 && r.before > 20 && r.after < r.before * 0.7, `${r.name}: ${r.before} → ${r.after} (всего ${r.stamped})`);
  // Новые механики снарядов — шагами вручную, без ожидания по часам
  const m = await tp.evaluate(async () => {
    const s = window.__WORMS__.scene.getScene('Game');
    const { WEAPONS, WEAPONS_BY_ID, WEAPON_RARITY } = await import('/src/weapons/index.js');
    const { Projectile } = await import('/src/entities/Projectile.js');
    const w = s.turn.activeWorm;
    // Как и выше: туда, где справа и сверху пусто (бумеранг летит вправо)
    const roomy = s.terrain.standSpots().find((p) => !s.terrain.solidInRect(p.x - 20, p.y - 300, p.x + 280, p.y - 40));
    if (roomy) { w.x = roomy.x; w.y = roomy.y; w.vx = 0; w.vy = 0; w.snapToGround(); w.fallStartY = w.y; }
    const foe = s.worms.find((o) => o.alive && o.team !== w.team);
    const step = (p, n, f) => { for (let i = 0; i < n && p.alive; i++) { p.update(1 / 60); f?.(p); } };
    // Сплит-ракета: тап — три осколка веером
    const n0 = s.projectiles.length;
    const sp = new Projectile(s, w.x, w.y - 300, 300, -200, WEAPONS_BY_ID.mortar, w);
    s.projectiles.push(sp);
    step(sp, 10);
    const split = sp.split();
    const kids = s.projectiles.slice(n0).filter((p) => p.alive && p.weapon.id === 'splitlet');
    for (const k of kids) k.destroy();
    s.projectiles.length = n0;
    // Попрыгунчик: в коробке из стен рвётся сам на пятом отскоке
    const bp = new Projectile(s, w.x + 90, w.y - 60, 0, 900, WEAPONS_BY_ID.banana, null);
    let maxB = 0;
    step(bp, 900, (p) => { maxB = Math.max(maxB, p.bounces ?? 0); });
    // Остальных врагов — подальше, чтобы цель была одна
    const benched = s.worms.filter((o) => o !== foe && o.alive && o.team !== w.team);
    for (const o of benched) o.alive = false;
    // Самонаводка: пущенная вверх, доворачивает к врагу
    foe.x = w.x + 300; foe.y = w.y;
    // Курс считаем без земли: этажи башни поймали бы ракету раньше доворота
    const hp = new Projectile(s, w.x, w.y - 200, 0, -400, WEAPONS_BY_ID.homing, w);
    for (let i = 0; i < 20; i++) hp._steer(1 / 30, hp.weapon.projectile);
    const homing = { vx: Math.round(hp.vx), toward: hp.vx > 100 };
    hp.destroy();
    // Бумеранг: пролетает сквозь врага, возвращается и бьёт его второй раз
    const hits = [];
    const orig = s.boomerangHit.bind(s);
    s.boomerangHit = (t, dmg) => hits.push(t === foe ? 'foe' : 'other');
    foe.x = w.x + 120; foe.y = w.y - 140;
    const br = new Projectile(s, w.x, foe.centerY, 700, 0, WEAPONS_BY_ID.boomerang, w);
    br.insideGround = false;
    step(br, 300);
    s.boomerangHit = orig;
    for (const o of benched) o.alive = true;
    // Магнитная мина: взведена — ползёт к врагу
    s.addMine(w.x + 60, w.y - 2, WEAPONS_BY_ID.mine, w, { magnetic: true });
    const mine = s.mines[s.mines.length - 1];
    mine.armed = true; mine.armTimer = 0;
    foe.x = mine.x + 150; foe.y = w.y;
    const mx0 = mine.x;
    for (let i = 0; i < 30; i++) mine._crawl(1 / 60);
    const crawled = Math.round(mine.x - mx0);
    mine.destroy?.(); s.mines = s.mines.filter((x) => x !== mine);
    // Динамит под ногами: секунду спустя лежит и ждёт фитиля, стрелок цел
    const dyn = WEAPONS_BY_ID.dynamite.fire(s, w.x, w.centerY, 0, 0, w)[0];
    const hp0 = w.health;
    for (let i = 0; i < 60 && dyn.alive; i++) dyn.update(1 / 60);
    const dynamite = { alive: dyn.alive, resting: dyn.resting, selfHit: hp0 - w.health };
    dyn.destroy?.();
    // Ящики: редкость по шансам, внутри оружие этой редкости
    const tally = { common: 0, rare: 0, epic: 0, legendary: 0 };
    let match = true;
    for (let i = 0; i < 400; i++) {
      const c = s._crateWeapon();
      tally[c.rarity]++;
      if (WEAPONS[c.index].rarity !== c.rarity) match = false;
    }
    return { dynamite, split, kids: kids.length, maxB, bounced: !bp.alive, homing, hits, crawled, tally, match,
      odds: Object.keys(WEAPON_RARITY).join(',') };
  });
  check('динамит: лёг под ноги и ждёт фитиля, а не рвётся сразу в стрелке',
    m.dynamite.alive && m.dynamite.resting && m.dynamite.selfHit === 0, JSON.stringify(m.dynamite));
  check('сплит-ракета: тап делит её на три осколка', m.split && m.kids === 3, JSON.stringify(m));
  check('попрыгунчик: отскакивает и рвётся сам', m.bounced && m.maxB >= 1, `отскоков ${m.maxB}`);
  check('самонаводка: доворачивает к врагу', m.homing.toward, JSON.stringify(m.homing));
  check('бумеранг: бьёт врага по пути туда и обратно', m.hits.filter((h) => h === 'foe').length === 2, m.hits.join(','));
  check('магнитная мина: ползёт к врагу', m.crawled > 5, `${m.crawled} px`);
  check('ящики: редкость по шансам, оружие той же редкости',
    m.match && m.tally.common > m.tally.rare && m.tally.rare > m.tally.epic && m.tally.legendary > 0, JSON.stringify(m.tally));
  // Пчёлы, бур, магнит — тоже шагами вручную
  const nw = await tp.evaluate(async () => {
    const s = window.__WORMS__.scene.getScene('Game');
    const { WEAPONS_BY_ID } = await import('/src/weapons/index.js');
    const { Projectile } = await import('/src/entities/Projectile.js');
    const w = s.turn.activeWorm;
    const foe = s.worms.find((o) => o.alive && o.team !== w.team);
    const step = (p, n, f) => { for (let i = 0; i < n && p.alive; i++) { p.update(1 / 60); f?.(p); } };
    // Бур сверху: проходит несколько перекрытий и только потом рвётся
    const dr = new Projectile(s, w.x + 60, w.y - 400, 0, 0, WEAPONS_BY_ID.drill, null);
    let pierced = 0;
    step(dr, 900, (p) => { pierced = Math.max(pierced, p.pierced ?? 0); });
    const drill = { pierced, exploded: !dr.alive };
    // Магнит: где лёг — поле; оно ловит врага рядом и тянет к себе даже
    // окопавшегося (втрое слабее), потом разряд. Кадры — вручную, сцена
    // на паузе: иначе её цикл двигал бы бойцов вторым шагом
    s.scene.pause();
    // Поле ловит всех рядом, и стрелка тоже: после проверки вернём его на место
    const keep = { x: w.x, y: w.y, hang: w.hang, grounded: w.grounded, health: w.health };
    foe.x = w.x + 110; foe.y = w.y; foe.vx = 0; foe.vy = 0; foe.grounded = true;
    const hp0 = foe.health;
    const field = WEAPONS_BY_ID.magnet.onDetonate(s, { owner: w }, w.x + 40, w.centerY - 40)[0];
    const fd0 = Math.hypot(field.x - foe.x, field.y - foe.centerY);
    for (let i = 0; i < 150 && field.alive; i++) { for (const o of s.worms) o.update(1 / 60); field.update(1 / 60); }
    const magnet = {
      caught: field.caught?.has(foe) ?? false, field: field.weapon.id, gone: !field.alive,
      closer: Math.round(fd0 - Math.hypot(field.x - foe.x, field.y - foe.centerY)), hit: hp0 - foe.health, guard: Boolean(foe.guard),
    };
    Object.assign(w, keep, { vx: 0, vy: 0, fallStartY: keep.y });
    s.scene.resume();
    // Пчёлы: горшок рассыпается на рой, пчёлы летят к врагу
    foe.x = w.x + 260; foe.y = w.y - 200;
    const swarm = WEAPONS_BY_ID.bees.onDetonate(s, { owner: w, vx: 0, vy: 0 }, w.x, w.y - 260)
      .filter((p) => p.weapon.id === 'bee');
    const d0 = swarm.map((b) => Math.hypot(b.x - foe.x, b.y - foe.centerY));
    for (const b of swarm) { b.insideGround = false; step(b, 50); }
    const closer = swarm.filter((b, i) => !b.alive || Math.hypot(b.x - foe.x, b.y - foe.centerY) < d0[i]).length;
    for (const b of swarm) b.destroy?.();
    return { drill, magnet, bees: swarm.length, closer };
  });
  check('бур: проходит больше одного перекрытия и рвётся', nw.drill.pierced >= 2 && nw.drill.exploded, JSON.stringify(nw.drill));
  check('магнит: поле ловит врага на этаже и тянет к себе, разряд кусается слабо',
    nw.magnet.field === 'magnetfield' && nw.magnet.caught && nw.magnet.closer > 25 && nw.magnet.gone && nw.magnet.hit <= 30,
    JSON.stringify(nw.magnet));
  check('пчёлы: рой из шести, пчёлы доворачивают к врагу', nw.bees === 6 && nw.closer >= 4, JSON.stringify(nw));
  // Овца, лазер, газ — оружие со своей механикой
  const mx = await tp.evaluate(async () => {
    const s = window.__WORMS__.scene.getScene('Game');
    const { WEAPONS_BY_ID } = await import('/src/weapons/index.js');
    const { Projectile } = await import('/src/entities/Projectile.js');
    const { captureState, applyState } = await import('/src/net/protocol.js');
    const w = s.turn.activeWorm;
    const foe = s.worms.find((o) => o.alive && o.team !== w.team);
    // Овца: падает на пол и бежит по нему сама, тап — взрыв
    const spot = s.terrain.standSpots().find((q) => !s.terrain.solidInRect(q.x - 10, q.y - 120, q.x + 10, q.y - 20)
      && s.worms.every((o) => Math.abs(o.x - q.x) > 80));
    const sh = new Projectile(s, spot.x, spot.y - 60, 40, 0, WEAPONS_BY_ID.sheep, null);
    let landedAt = null, walked = 0;
    for (let i = 0; i < 150 && sh.alive; i++) {
      sh.update(1 / 60);
      if (sh.walking && landedAt === null) landedAt = sh.x;
      if (landedAt !== null) walked = Math.max(walked, Math.abs(sh.x - landedAt));
    }
    const tapped = sh.alive && sh.split();
    const sheep = { walking: Boolean(sh.walking), walked: Math.round(walked), tapped, gone: !sh.alive };
    // Лазер: в пол под углом — отскакивает; рикошет бьёт сильнее прямого
    const L = WEAPONS_BY_ID.laser;
    const down = L.trace(s, w.x, w.centerY - 20, 0.6, 0.8, w);
    const laser = { bounces: down.bounces, segs: down.segs.length, max: L.bounces };
    // Газ: травит стоящего в облаке в конце хода, живёт 3 хода, едет в снимке
    for (const g of s.gas) g.destroy();
    s.gas = [];
    foe.guard = false;          // ходит вторым — начал окопавшимся (тактика)
    const hp0 = foe.health;
    s.addGas(foe.x, foe.centerY, WEAPONS_BY_ID.gas.gas, w);
    const t1 = s.tickHazards();
    const lost = hp0 - foe.health;
    const snap = captureState(s);
    s.gas[0].destroy(); s.gas = [];
    const restore = JSON.parse(JSON.stringify(snap));
    restore.over = true;          // очередь не трогаем — нужен только газ
    applyState(s, restore);
    const back = s.gas.length === 1 && s.gas[0].turns === 2;
    s.tickHazards(); s.tickHazards();
    const gas = { t1, lost, inSnap: snap.gas.length, back, after: s.gas.length };
    return { sheep, laser, gas };
  });
  check('овца: приземлилась и бежит по полу, тап — взрыв',
    mx.sheep.walking && mx.sheep.walked > 30 && mx.sheep.tapped && mx.sheep.gone, JSON.stringify(mx.sheep));
  check('лазер: отражается от пола', mx.laser.bounces >= 1 && mx.laser.segs === mx.laser.bounces + 1, JSON.stringify(mx.laser));
  check('газ: травит в облаке, едет в снимке, через три хода рассеивается',
    mx.gas.t1 && mx.gas.lost === 10 && mx.gas.inSnap === 1 && mx.gas.back && mx.gas.after === 0, JSON.stringify(mx.gas));
  await tp.close();
}

check('нет ошибок в консоли', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
console.log(failures.length
  ? `\nПРОВАЛЕНО: ${failures.length} — ${failures.join(', ')}`
  : '\nпроверки оружия пройдены');
process.exit(failures.length ? 1 : 0);
