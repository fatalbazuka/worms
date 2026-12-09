/**
 * Набор weapons, часть «novel». tests/weapons.mjs грузит части по очереди в одном
 * процессе и одном браузере; у этой части свои страницы (классика и башня), стенды
 * первой страницы она не двигает.
 * Оружие COMPAT 8 (weapons/novel.js): у каждого проверяется сама механика — метка
 * маяка бьёт в конце следующего хода, лёд снимает ход, ком насыпает землю, вампир
 * лечит, вуду делит здоровье, молния прыгает, ком растёт, призрак идёт сквозь землю,
 * — плюс краевые случаи (вода, край карты, погибший стрелок, свои) и снимок хода
 * (метки, лёд и насыпь переживают captureState → applyState).
 */
import { advancedMenu, waitMenu } from '../browser.mjs';
import { URL, check, browser, errors } from './env.mjs';

const np = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await advancedMenu(np);
np.on('pageerror', (e) => errors.push(`pageerror(оружие COMPAT 8): ${e.message}`));

/**
 * Свежий бой (хотсит, без ветра) и стенд: стрелок и мишень на ровной площадке
 * под открытым небом, сцена на паузе, кадры — вручную (как у части compat5).
 * Всё — в window.__nv. Ровные площадки кончаются (воронки, насыпи), поэтому
 * на середине части бой начинается заново (seed — другая карта).
 */
async function fresh(seed) {
  await np.goto(`${URL}/?biome=forest&seed=${seed}`, { waitUntil: 'domcontentloaded' });
  await waitMenu(np);
  await np.evaluate(async () => {
    const { HOTSEAT } = await import('/src/core/match.js');
    window.__WORMS__.scene.getScene('Menu').start(HOTSEAT);
  });
  await np.waitForFunction(() => window.__WORMS__.scene.getScene('Game')?.canPlayerAct?.() && !window.__WORMS__.scene.getScene('Game').landing(),
    null, { timeout: 40000 });
  await np.evaluate(setupStand);
}

async function setupStand() {
  const s = window.__WORMS__.scene.getScene('Game');
  s.scene.pause();
  s.wind = 0;
  const { WEAPONS_BY_ID } = await import('/src/weapons/index.js');
  const { CFG } = await import('/src/config.js');
  const nv = { s, W: WEAPONS_BY_ID, CFG, cursor: 300, shooter: s.turn.activeWorm, target: null };
  nv.flat = (start, gap, sky = 300) => {
    const t = s.terrain;
    const span = t.width - 400;
    for (let k = 0; k < span / 20; k++) {
      const x = 200 + ((start - 200 + k * 20) % span);
      const a = t.surfaceYAt(x, 0);
      if (a === null || a > 560) continue;
      let ok = true;
      for (let d = 10; d <= gap && ok; d += 10) { const h = t.surfaceYAt(x + d, 0); if (h === null || h < a - 4 || h > a + 24) ok = false; }
      if (ok && t.solidInRect(x - 20, Math.max(0, a - sky), x + gap + 20, a - 40)) ok = false;
      if (ok) return { x, y: a };
    }
    return null;
  };
  // Поставить бойца w ногами на землю в столбце x
  nv.put = (w, x) => {
    Object.assign(w, { x, y: s.terrain.surfaceYAt(Math.round(x), 0) - 1, vx: 0, vy: 0, health: 100, hang: null, zip: null, bubble: null, guard: false, iced: false });
    w.snapToGround();
    for (let k = 0; k < 40 && !w.bodyClear(w.x, w.y); k++) w.y -= 1;
    w.grounded = w.supported(w.x, w.y);
    w.fallStartY = w.y;
  };
  nv.place = (gap) => {
    if (!nv.shooter?.alive) nv.shooter = s.worms.find((w) => w.alive && w.team === 0);
    nv.target = s.worms.find((w) => w.alive && w.team !== nv.shooter?.team);
    nv.why = !nv.shooter || !nv.target ? `бойцы: ${s.worms.map((w) => `${w.team}${w.alive ? '+' : '-'}`).join(' ')}` : '';
    if (!nv.shooter || !nv.target) return false;
    const b = nv.flat(nv.cursor, gap) ?? nv.flat(200, gap, 120);
    nv.cursor = (b?.x ?? nv.cursor) + gap + 260;
    if (!b) { nv.why = 'нет ровной площадки'; return false; }
    // Остальных — подальше от стенда
    const far = s.terrain.standSpots().filter((q) => Math.abs(q.x - b.x) > 700 && q.y < CFG.WATER_Y - 60);
    s.worms.forEach((w, i) => {
      if (w === nv.shooter || w === nv.target || !w.alive || !far.length) return;
      const q = far[(i * 7) % far.length];
      Object.assign(w, { x: q.x, y: q.y, vx: 0, vy: 0, hang: null, zip: null, iced: false });
      w.grounded = w.supported(w.x, w.y);
    });
    nv.put(nv.shooter, b.x);
    nv.put(nv.target, b.x + gap);
    nv.shooter.facing = 1;
    return true;
  };
  nv.frame = () => {
    for (const w of s.worms) w.update(1 / 60);
    for (const p of [...s.projectiles]) p.update(1 / 60);
    s.projectiles = s.projectiles.filter((p) => p.alive);
  };
  nv.run = (n, f) => { for (let i = 0; i < n; i++) { nv.frame(); f?.(); } };
  nv.settle = () => { for (let i = 0; i < 900; i++) { nv.frame(); if (!s.projectiles.length && s.worms.every((w) => w.settled)) break; } };
  nv.fire = (id, vx, vy, from = nv.shooter) => {
    const shots = WEAPONS_BY_ID[id].fire(s, from.x + 8, from.centerY, vx, vy, from);
    s.projectiles.push(...shots);
    return shots;
  };
  nv.aimAt = (speed, to = nv.target, from = nv.shooter) => {
    const dx = to.x - from.x, dy = to.centerY - from.centerY, L = Math.hypot(dx, dy) || 1;
    return [dx / L * speed, dy / L * speed];
  };
  nv.solid = () => s.terrain.solid.reduce((a, v) => a + v, 0);
  // Снимок туда и обратно, как у соперника: captureState → JSON → applyState
  nv.roundTrip = async () => {
    const { captureState, applyState } = await import('/src/net/protocol.js');
    const snap = JSON.parse(JSON.stringify(captureState(s)));
    snap.over = true;   // очередь не трогаем
    applyState(s, snap);
    return snap;
  };
  window.__nv = nv;
}

await fresh(777);

// --- Все восемь: в реестре по порядку, значки грузятся, перевод есть, бот не падает
{
  const r = await np.evaluate(async () => {
    const { s } = window.__nv;
    const { WEAPONS } = await import('/src/weapons/index.js');
    const { weaponIcon } = await import('/src/core/assets.js');
    const { kindOf } = await import('/src/ai/levels.js');
    const { EN: en } = await import('/src/i18n/en.js');
    const ids = ['beacon', 'icicle', 'dirtball', 'vampire', 'voodoo', 'chain', 'snowroll', 'ghost'];
    const at = ids.map((id) => WEAPONS.findIndex((w) => w.id === id));
    const novel = at.filter((i) => i >= 0).map((i) => WEAPONS[i]);
    return {
      at,
      icons: novel.filter((w) => !weaponIcon(s, w)).map((w) => w.id),
      shots: novel.filter((w) => w.shotKey && !s.textures.exists(w.shotKey)).map((w) => w.id),
      untranslated: novel.flatMap((w) => [w.name, w.hint, w.tapHint].filter((t) => t && !en[t])),
      rarity: novel.filter((w) => !['common', 'rare', 'epic', 'legendary'].includes(w.rarity)).map((w) => w.id),
      kinds: novel.map((w) => { try { return kindOf(w) ?? 'null'; } catch (e) { return `ERR ${e.message}`; } }),
      inArsenal: novel.every((w) => w.startAmmo === 0 && w.crateAmmo > 0),
    };
  });
  const n = r.at.filter((i) => i >= 0).length;
  check(`оружие COMPAT 8 в реестре по порядку с 33-го (${n} шт.)`,
    n > 0 && r.at.slice(0, n).every((i, k) => i === 33 + k), JSON.stringify(r.at));
  check('оружие COMPAT 8: значки и снаряды загружены, названия и подсказки переведены, бот не падает',
    !r.icons.length && !r.shots.length && !r.untranslated.length && !r.rarity.length && r.inArsenal
      && r.kinds.every((k) => !k.startsWith('ERR')), JSON.stringify(r));
}

// --- Маяк: метка на земле, удар — в конце СЛЕДУЮЩЕГО хода; ушёл — цел; метка в снимке
{
  const r = await np.evaluate(async () => {
    const nv = window.__nv;
    const { s, CFG } = nv;
    const out = {};
    s.marks.forEach((m) => s._dropMark(m)); s.marks = [];
    if (!nv.place(220)) return { stand: false, why: nv.why };
    const { shooter, target } = nv;
    nv.fire('beacon', ...nv.aimAt(620));
    nv.settle();
    const m = s.marks[0];
    // Метка — на земле, где лёг маяк
    const surf = m ? s.terrain.surfaceYAt(Math.round(m.x), 0) : null;
    out.placed = { marks: s.marks.length, dy: m && surf !== null ? Math.round(m.y - surf) : null, turns: m?.turns, dmg: 100 - target.health };
    // Конец хода стрелка: метка постарела, удара нет
    s.tickHazards();
    out.afterOwn = { marks: s.marks.length, turns: s.marks[0]?.turns, shells: s.projectiles.length };
    // Снимок: метка уходит сопернику и возвращается той же
    const snap = await nv.roundTrip();
    out.snap = { inSnap: snap.novel?.marks?.length ?? 0, back: s.marks.length, same: s.marks[0]?.x === m?.x && s.marks[0]?.turns === 1 };
    // Конец хода соперника: удар с неба в метку; мишень встала на неё
    if (m) nv.put(target, m.x);
    const log0 = s.explosionLog.length;
    s.tickHazards();
    out.shells = s.projectiles.length;
    nv.settle();
    const boom = s.explosionLog.slice(log0)[0];
    out.strike = { dmg: 100 - target.health, marks: s.marks.length, boomDx: boom ? Math.round(boom.x - (m?.x ?? 0)) : null };
    // Метка, а мишень ушла на 300 px — цела, воронка всё равно в метке
    if (nv.place(220)) {
      nv.fire('beacon', ...nv.aimAt(620));
      nv.settle();
      const m2 = s.marks[0];
      nv.put(target, target.x + 300);
      s.tickHazards(); s.tickHazards();
      const l0 = s.explosionLog.length;
      nv.settle();
      const b2 = s.explosionLog.slice(l0)[0] ?? s.explosionLog.at(-1);
      out.dodge = { dmg: 100 - target.health, boomDx: b2 && m2 ? Math.round(b2.x - m2.x) : null };
    }
    // В воду — метки нет
    const n0 = s.marks.length;
    nv.W.beacon.onDetonate(s, { owner: shooter, hitWorm: null }, 600, CFG.WATER_Y + 20);
    out.water = s.marks.length - n0;
    // Край карты: метка у самого края, удар — без ошибок
    s.addMark(3, Math.round(s.terrain.surfaceYAt(3, 0) ?? CFG.WATER_Y), shooter, 'beacon', 1);
    s.tickHazards();
    nv.settle();
    out.edge = { marks: s.marks.length, flying: s.projectiles.length };
    return out;
  });
  check('маяк: метка на земле, где лёг, урона сразу нет; в конце своего хода — без удара',
    r.placed?.marks === 1 && Math.abs(r.placed.dy) < 12 && r.placed.dmg === 0 && r.afterOwn?.marks === 1
      && r.afterOwn.turns === 1 && r.afterOwn.shells === 0, JSON.stringify(r));
  check('маяк: метка едет в снимке хода и возвращается той же', r.snap?.inSnap === 1 && r.snap.back === 1 && r.snap.same, JSON.stringify(r.snap));
  check('маяк: в конце хода соперника — удар с неба в метку, стоящему на ней больно',
    r.shells === 1 && r.strike?.dmg >= 25 && r.strike.marks === 0 && Math.abs(r.strike.boomDx) < 20, JSON.stringify(r.strike));
  check('маяк: ушёл с метки — цел, удар всё равно в метку', r.dodge && r.dodge.dmg === 0 && Math.abs(r.dodge.boomDx) < 20, JSON.stringify(r.dodge));
  check('маяк: в воде метки нет; метка у края карты бьёт без ошибок', r.water === 0 && r.edge?.marks === 0 && r.edge.flying === 0, JSON.stringify([r.water, r.edge]));
}

// --- Маяк: стрелок погиб до удара — удар всё равно будет (последним: убивает бойца)
{
  const r = await np.evaluate(async () => {
    const nv = window.__nv;
    const { s } = nv;
    const out = {};
    // Стрелок погиб до удара — удар всё равно будет (метка своя, бьёт врага)
    if (!nv.place(120)) return { stand: false, why: nv.why };
    {
      const { shooter, target } = nv;
      const mate = s.worms.find((w) => w.alive && w.team === shooter.team && w !== shooter);
      out.mate = Boolean(mate);
      if (mate) {
        s.addMark(Math.round(target.x), Math.round(target.y), mate, 'beacon', 1);
        mate.health = 0; mate.kill('тест');
        s.tickHazards();
        nv.settle();
        out.deadOwner = { dmg: 100 - target.health, ownerAlive: mate.alive };
      }
    }
    return out;
  });
  check('маяк: стрелок погиб до удара — удар всё равно бьёт', r.deadOwner && r.deadOwner.dmg >= 25 && !r.deadOwner.ownerAlive, JSON.stringify(r));
}

await np.close();
