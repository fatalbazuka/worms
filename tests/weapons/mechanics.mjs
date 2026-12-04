/**
 * Набор weapons, часть «mechanics». tests/weapons.mjs грузит части по очереди в одном
 * процессе и одном браузере: стенды первой страницы идут по карте подряд (nextSpot),
 * так что порядок частей важен.
 * Свои механики стволов: кадры вручную, на паузе сцены.
 */
import { check, page, nextSpot, shoot, settle } from './env.mjs';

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
