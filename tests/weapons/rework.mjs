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
  const out = {};
  const shooter = s.worms.find((w) => w.alive && w.team === 0);
  const target = s.worms.find((w) => w.alive && w.team !== 0);
  const mate = s.worms.find((w) => w.alive && w.team === 0 && w !== shooter);
  // Ровная площадка шириной span с открытым небом: на карте их мало (холмы и
  // воронки прошлых стендов), поэтому стенд — своя плита в небе (Terrain.stamp:
  // маска и solid), 70 px толщиной, над ней пусто на 220 px
  let cursor = 260;
  const flat = (span) => {
    for (let k = 0; k < 40; k++) {
      const x = cursor;
      cursor += span + 220;
      const top = 230;
      if (cursor > t.width - 200) {
        // Карта кончилась — стенды прошлых проверок стереть и начать сначала
        cursor = 260;
        for (let y = 0; y < top + 200; y++) t.solid.fill(0, y * t.width, (y + 1) * t.width);
        t.maskCtx.clearRect(0, 0, t.width, top + 200);
        continue;
      }
      if (t.solidInRect(x - 60, top - 220, x + span + 60, top + 70)) continue;
      t.stamp([{ kind: 'rect', x: x - 40, y: top, w: span + 80, h: 70 }]);
      return { x, y: top };
    }
    (out.noSpot ??= []).push(span);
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

  // Вантуз: между стрелком и мишенью стена — прямо не достать, дугой через неё — дёргает к себе
  {
    const b = flat(260);
    if (b) {
      bench([shooter, target]);
      stand(shooter, b.x);
      stand(target, b.x + 240);
      t.stamp([{ kind: 'rect', x: b.x + 110, y: b.y - 70, w: 26, h: 72 }]);
      const W = WEAPONS_BY_ID.plunger;
      const sx = shooter.x + 8, sy = shooter.centerY;
      const g = CFG.GRAVITY * W.projectile.gravityScale;
      const lob = (speed, sel) => {
        const dx = target.x - sx, up = sy - target.centerY;
        const v2 = speed * speed, disc = v2 * v2 - g * (g * dx * dx + 2 * up * v2);
        const a = Math.atan((v2 + sel * Math.sqrt(Math.max(0, disc))) / (g * dx));
        return [Math.cos(a) * speed, -Math.sin(a) * speed];
      };
      // Прямо в мишень — в стену: ничего
      const d0 = Math.abs(target.x - shooter.x);
      s.projectiles.push(...W.fire(s, sx, sy, 900, (target.centerY - sy) / (target.x - sx) * 900, shooter));
      settle();
      const flat0 = { moved: Math.round(Math.abs(target.x - shooter.x) - d0), dmg: 100 - target.health };
      // Высокой дугой через стену — присосался и дёрнул
      stand(target, b.x + 240);
      s.projectiles.push(...W.fire(s, sx, sy, ...lob(700, 1), shooter));
      settle();
      out.plunger = { blocked: flat0, flew: Math.abs(target.x - shooter.x) < d0 - 80, before: d0,
        after: Math.round(Math.abs(target.x - shooter.x)), dmg: 100 - target.health };
    }
  }

  // Лазер: тонкую перегородку прожигает и бьёт мишень за ней, оставляя щель; от толстой — рикошет
  {
    const b = flat(260);
    if (b) {
      bench([shooter, target]);
      stand(shooter, b.x);
      stand(target, b.x + 240);
      const L = WEAPONS_BY_ID.laser;
      const sy = shooter.centerY;
      t.stamp([{ kind: 'rect', x: b.x + 120, y: b.y - 80, w: 12, h: 82 }]);
      const log0 = s.explosionLog.length;
      L.fire(s, shooter.x + 8, sy, 1000, 0, shooter);
      const thin = { dmg: 100 - target.health, hole: !t.solidAt(b.x + 126, Math.round(sy)), cuts: s.explosionLog.length - log0 };
      // Толстая стена (60 px) — насквозь не берёт: рикошет, мишени ничего
      stand(target, b.x + 240);
      t.stamp([{ kind: 'rect', x: b.x + 150, y: b.y - 80, w: 60, h: 82 }]);
      const path = L.trace(s, shooter.x + 8, sy, 1, 0, shooter);   // сквозь уже прожжённую щель
      out.laser = { thin, thick: { cuts: path.cuts.length, bounces: path.bounces, hitFoe: path.hit === target } };
    }
  }

  // Крот: стену проходит насквозь и рвётся под землёй рядом с врагом
  {
    const b = flat(260);
    if (b) {
      bench([shooter, target]);
      stand(shooter, b.x);
      stand(target, b.x + 240);
      t.stamp([{ kind: 'rect', x: b.x + 110, y: b.y - 90, w: 40, h: 92 }]);
      const m = WEAPONS_BY_ID.mole.fire(s, shooter.x + 8, shooter.centerY, 700, -120, shooter)[0];
      s.projectiles.push(m);
      for (let i = 0; i < 200 && m.alive; i++) frame();
      // Мало выйти из земли: взрыв — заметно за стеной, а не о корку на выходе
      out.wall = Boolean(m.dug) && m.x > b.x + 170;
      settle();
    }
    const c = flat(200);
    if (b && c) {
      stand(target, c.x + 150);
      // Полого: крутой ушёл бы под врагом глубже, чем чует (DIG_SENSE)
      const d = new Projectile(s, target.x - 80, target.y - 20, 620, 230, WEAPONS_BY_ID.mole, shooter);
      s.projectiles.push(d);
      let under = false, at = null;
      for (let i = 0; i < 120 && d.alive; i++) { frame(); under ||= Boolean(d.digging); at = Math.round(Math.hypot(d.x - target.x, d.y - target.centerY)); }
      out.mole = { through: out.wall, under, at, dmg: 100 - target.health };
      settle();
    }
  }
  // Бита: враг в шаге за размахом — рывок и удар; далеко — боец на месте
  {
    const b = flat(200);
    if (b) {
      bench([shooter, target]);
      stand(shooter, b.x);
      stand(target, b.x + 90);
      WEAPONS_BY_ID.bat.fire(s, shooter.x, shooter.centerY, 700, -300, shooter);
      const near = { step: Math.round(shooter.x - b.x), dmg: 100 - target.health };
      stand(shooter, b.x);
      stand(target, b.x + 180);
      WEAPONS_BY_ID.bat.fire(s, shooter.x, shooter.centerY, 700, -300, shooter);
      out.bat = { near, far: { step: Math.round(shooter.x - b.x), dmg: 100 - target.health } };
      settle();
    }
  }
  // Гиря в сплошную землю: пустоты под полом нет — рвётся на поверхности и достаёт стоящего рядом
  {
    const b = flat(260);
    if (b) {
      bench([shooter, target]);
      stand(shooter, b.x + 250);
      t.stamp([{ kind: 'rect', x: b.x - 40, y: b.y + 70, w: 340, h: 60 }]);   // плита толще пролома
      stand(target, b.x + 100);
      const g = new Projectile(s, b.x + 60, b.y - 200, 0, 0, WEAPONS_BY_ID.weight, null);
      s.projectiles.push(g);
      for (let i = 0; i < 300 && g.alive; i++) frame();
      out.weight = { pierced: g.pierced ?? 0, dy: Math.round(g.y - b.y), dmg: 100 - target.health };
      settle();
    }
  }
  // Кассета: тап в полёте — раскрывается в воздухе, пять бомблетов высоко над землёй
  {
    const b = flat(200);
    if (b) {
      bench([shooter]);
      stand(shooter, b.x);
      const n0 = s.projectiles.length;
      const c = WEAPONS_BY_ID.cluster.fire(s, shooter.x + 8, shooter.centerY - 10, 300, -500, shooter)[0];
      s.projectiles.push(c);
      for (let i = 0; i < 30 && c.alive; i++) frame();
      const hy = c.y, ground = t.surfaceYAt(Math.round(c.x), 0);
      const tapped = c.alive && c.split();
      const kids = s.projectiles.slice(n0).filter((p) => p.alive && p.weapon.id === 'bomblet');
      out.cluster = { tapped, kids: kids.length, high: Math.round(ground - hy), airborne: kids.every((k) => k.y < ground - 60) };
      settle();
    }
  }
  // Бур: сверху сквозь пол; тап после первого пролома — рвётся сразу, ниже не идёт
  {
    const b = flat(120);
    if (b) {
      bench([]);
      t.destroyCircle(b.x + 60, b.y + 44, 14);   // полость под полом: есть куда проламывать
      const dr = new Projectile(s, b.x + 60, b.y - 200, 0, 0, WEAPONS_BY_ID.drill, null);
      s.projectiles.push(dr);
      for (let i = 0; i < 300 && dr.alive && !(dr.pierced >= 1 && dr.y > b.y + 16); i++) frame();
      const at = { pierced: dr.pierced ?? 0, y: Math.round(dr.y) };
      const log0 = s.explosionLog.length;
      const tapped = dr.alive && dr.split();
      const boom = s.explosionLog.slice(log0).find((e) => e.r >= 30);
      out.drill = { ...at, tapped, gone: !dr.alive, boomY: boom ? Math.round(boom.y) : null };
      settle();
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
check('вантуз: прямо в стену — ничего; дугой через стену — присосался и дёрнул мишень к стрелку',
  r.plunger && r.plunger.blocked.dmg === 0 && Math.abs(r.plunger.blocked.moved) < 4 && r.plunger.flew && r.plunger.dmg > 0,
  JSON.stringify(r.plunger));
check('лазер: тонкую перегородку прожигает — щель в ней, мишень за ней задета; от толстой стены — рикошет, мишени нет',
  r.laser && r.laser.thin.dmg > 0 && r.laser.thin.hole && r.laser.thin.cuts > 0
    && r.laser.thick.cuts === 0 && r.laser.thick.bounces >= 1 && !r.laser.thick.hitFoe, JSON.stringify(r.laser));
check('кассета: тап в полёте — раскрылась в воздухе, пять бомблетов высоко над землёй',
  r.cluster && r.cluster.tapped && r.cluster.kids === 5 && r.cluster.airborne, JSON.stringify(r.cluster));
check('крот: проходит стену насквозь; под землёй рвётся рядом с врагом',
  r.mole && r.mole.through && r.mole.under && r.mole.at <= 44 && r.mole.dmg >= 10, JSON.stringify(r.mole));
check('бита: до врага в шаге за размахом — рывок и удар; далёкого не достаёт и стоит',
  r.bat && r.bat.near.step > 10 && r.bat.near.step <= 45 && r.bat.near.dmg > 0 && r.bat.far.step === 0 && r.bat.far.dmg === 0, JSON.stringify(r.bat));
check('гиря: в сплошной земле не хоронит взрыв, рвётся на поверхности',
  r.weight && r.weight.pierced === 0 && Math.abs(r.weight.dy) < 14 && r.weight.dmg > 0, JSON.stringify(r.weight));
check('бур: тап после первого пролома — рвётся тут же, а не на третьем перекрытии',
  r.drill && r.drill.pierced === 1 && r.drill.tapped && r.drill.gone && r.drill.boomY === r.drill.y, JSON.stringify(r.drill));

if (r.noSpot) check('переработка: стенды нашли ровные площадки', false, `нет площадки шириной ${r.noSpot.join(', ')}`);
await np.close();
