/**
 * Общее окружение набора weapons: браузер и первая страница с хотситом без ветра
 * (browser, page, URL, errors), стенд под выстрел (shoot, settle, nextSpot) и
 * check/failures. Зовут: tests/weapons.mjs (finish) и части tests/weapons/*.mjs.
 * Подводные камни: spot (место следующего стенда) двигает только nextSpot. URL —
 * адрес игры, он заслоняет глобальный класс URL: часть, которая забудет его
 * импортировать, молча получит класс (линтер этого не заметит).
 */
import { chromium } from 'playwright';
import { checker, launchOptions, waitMenu, watchErrors, advancedMenu } from '../browser.mjs';

export const URL = process.argv[2] || 'http://127.0.0.1:5173';

export const { check, failures } = checker();

export const browser = await chromium.launch(launchOptions());
export const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await advancedMenu(page);
export const errors = [];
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
export const nextSpot = () => (spot += 420);

/**
 * Готовит стенд под один выстрел и делает его.
 *
 * Площадку ищем сами: ровный участок, где под обоими бойцами есть земля и
 * оба стоят выше воды. Стрелок и мишень разводятся на `gap`, целимся точно
 * в мишень — так измеряется само оружие, а не меткость.
 */
export const shoot = (weaponId, gap, aimAtTarget, fromX) => page.evaluate(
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
export async function settle(ms = 6000) {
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

/** Последняя проверка (ошибки консоли), закрыть браузер, напечатать итог. */
export async function finish() {
  check('нет ошибок в консоли', errors.length === 0, errors.slice(0, 3).join(' | '));

  await browser.close();
  console.log(failures.length
    ? `\nПРОВАЛЕНО: ${failures.length} — ${failures.join(', ')}`
    : '\nпроверки оружия пройдены');
  process.exit(failures.length ? 1 : 0);
}
