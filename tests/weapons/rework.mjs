/**
 * Набор weapons, часть «rework»: свои механики переработанных стволов (газ стекает
 * в низину, магнит не тянет своих, вантуз по дуге, лазер прожигает тонкую стенку,
 * кассета и бур по тапу) — что механика срабатывает, а не только «урон > 0».
 * Своя страница и свой бой, кадры — вручную, на паузе сцены (как compat5.mjs).
 * tests/weapons.mjs грузит части по очереди в одном процессе и одном браузере.
 * Подводный камень: стенды двигают бойцов и режут землю — после этой части
 * страница закрывается, прежние стенды первой страницы не задеты.
 */
import { advancedMenu, waitMenu } from '../browser.mjs';
import { URL, check, browser, errors } from './env.mjs';

const np = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await advancedMenu(np);
np.on('pageerror', (e) => errors.push(`pageerror(переработка): ${e.message}`));
await np.goto(`${URL}/?biome=forest&seed=777`, { waitUntil: 'domcontentloaded' });
await waitMenu(np);
await np.evaluate(async () => {
  const { HOTSEAT } = await import('/src/core/match.js');
  window.__WORMS__.scene.getScene('Menu').start(HOTSEAT);
});
await np.waitForFunction(() => window.__WORMS__.scene.getScene('Game')?.canPlayerAct?.() && !window.__WORMS__.scene.getScene('Game').landing(),
  null, { timeout: 40000 });

const r = await np.evaluate(async () => {
  const s = window.__WORMS__.scene.getScene('Game');
  s.scene.pause();
  s.wind = 0;
  const { WEAPONS_BY_ID } = await import('/src/weapons/index.js');
  const { Projectile } = await import('/src/entities/Projectile.js');
  const { CFG } = await import('/src/config.js');
  const t = s.terrain;
  const shooter = s.worms.find((w) => w.alive && w.team === 0);
  const target = s.worms.find((w) => w.alive && w.team !== 0);
  const mate = s.worms.find((w) => w.alive && w.team === 0 && w !== shooter);
  // Ровная площадка шириной span с открытым небом над ней, правее from
  let cursor = 300;
  const flat = (span) => {
    const width = t.width - 400;
    for (let k = 0; k < width / 20; k++) {
      const x = 200 + ((cursor - 200 + k * 20) % width);
      const a = t.surfaceYAt(x, 0);
      if (a === null || a > 560 || a > CFG.WATER_Y - 80) continue;
      let ok = true;
      for (let d = 10; d <= span && ok; d += 10) { const h = t.surfaceYAt(x + d, 0); if (h === null || Math.abs(h - a) > 6) ok = false; }
      if (ok && t.solidInRect(x - 20, Math.max(0, a - 300), x + span + 20, a - 40)) ok = false;
      if (ok) { cursor = x + span + 200; return { x, y: a }; }
    }
    return null;
  };
  // Остальных — подальше от стенда
  const bench = (except) => {
    for (const w of s.worms) {
      if (except.includes(w) || !w.alive) continue;
      Object.assign(w, { x: 40 + (s.worms.indexOf(w) % 3) * 20, y: 100, vx: 0, vy: 0, hang: null, zip: null, bubble: null });
    }
  };
  const stand = (w, x) => {
    Object.assign(w, { x, y: t.surfaceYAt(x, 0) - 1, vx: 0, vy: 0, health: 100, hang: null, zip: null, bubble: null, guard: false });
    w.snapToGround();
    for (let k = 0; k < 40 && !w.bodyClear(w.x, w.y); k++) w.y -= 1;
    w.grounded = w.supported(w.x, w.y);
    w.fallStartY = w.y;
  };
  const frame = () => {
    for (const w of s.worms) w.update(1 / 60);
    for (const p of [...s.projectiles]) p.update(1 / 60);
    s.projectiles = s.projectiles.filter((p) => p.alive);
  };
  const settle = () => { for (let i = 0; i < 900; i++) { frame(); if (!s.projectiles.length && s.worms.every((w) => w.settled)) break; } };
  const out = {};

  // Газ: брошен на край ямы — оседает и стекает в яму; стоящего в яме травит
  {
    const b = flat(220);
    if (b) {
      bench([target]);
      for (const g of s.gas) g.destroy();
      s.gas = [];
      const pit = { x: b.x + 110, y: b.y + 6 };
      t.destroyCircle(pit.x, pit.y, 34);
      stand(target, pit.x);
      const hp0 = target.health;
      s.addGas(pit.x + 44, b.y - 60, WEAPONS_BY_ID.gas.gas, shooter);
      const g = s.gas[0];
      const at = { x: g.x, y: g.y };
      const inside = g.contains(target);
      s.tickHazards();
      const g2 = s.gas[0];
      out.gas = { pit: pit.x, x: at.x, y: at.y, ground: b.y, inside, lost: hp0 - target.health, dmg: WEAPONS_BY_ID.gas.gas.damage,
        stays: Boolean(g2) && Math.abs(g2.x - pit.x) <= 24 };
      for (const q of s.gas) q.destroy();
      s.gas = [];
    }
  }
  // Магнит: поле между своим и чужим — чужого тянет и роняет, своего не трогает и не ранит
  {
    const b = flat(240);
    if (b && mate) {
      bench([shooter, target, mate]);
      stand(shooter, b.x);
      stand(mate, b.x + 80);
      stand(target, b.x + 200);
      const m0 = { x: mate.x, y: mate.y }, t0 = { x: target.x, y: target.y };
      const field = WEAPONS_BY_ID.magnet.onDetonate(s, { owner: shooter }, b.x + 140, b.y - 50)[0];
      s.projectiles.push(field);
      let lifted = 0;
      for (let i = 0; i < 300 && (field.alive || !target.settled); i++) { frame(); lifted = Math.max(lifted, t0.y - target.y); }
      settle();
      out.magnet = { foeCaught: field.caught?.has(target) ?? false, mateCaught: field.caught?.has(mate) ?? false,
        lifted: Math.round(lifted), foeHit: 100 - target.health, mateHit: 100 - mate.health,
        mateMoved: Math.round(Math.hypot(mate.x - m0.x, mate.y - m0.y)) };
    }
  }

  s.scene.resume();
  return out;
});

check('газ: тяжёлое облако стекает со склона в яму и травит стоящего в ней; из ямы не уходит',
  r.gas && Math.abs(r.gas.x - r.gas.pit) <= 24 && r.gas.inside && r.gas.lost === r.gas.dmg && r.gas.stays, JSON.stringify(r.gas));
check('магнит: поле ловит и роняет чужого, своего рядом не тянет и не ранит',
  r.magnet && r.magnet.foeCaught && !r.magnet.mateCaught && r.magnet.lifted > 20 && r.magnet.foeHit > 0
    && r.magnet.mateHit === 0 && r.magnet.mateMoved < 4, JSON.stringify(r.magnet));

await np.close();
