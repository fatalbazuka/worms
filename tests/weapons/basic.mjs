/**
 * Набор weapons, часть «basic». tests/weapons.mjs грузит части по очереди в одном
 * процессе и одном браузере: стенды первой страницы идут по карте подряд (nextSpot),
 * так что порядок частей важен.
 * Взрывное, стрелковое, ближний бой (бита в упор и с прицелом 45°), снаряжение, мина.
 */
import { check, page, nextSpot, shoot, settle } from './env.mjs';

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
    check('дробовик: вплотную ложится вся дробь (3 × 11)', r.damage >= 28, `${r.damage} hp`);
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
