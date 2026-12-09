/**
 * Набор weapons, часть «compat5». tests/weapons.mjs грузит части по очереди в одном
 * процессе и одном браузере: стенды первой страницы идут по карте подряд (nextSpot),
 * так что порядок частей важен.
 * Оружие COMPAT 5 (перчик, вихрь, пузырь, вантуз, рокировка, трясучка, истукан,
 * апперкот) на своей странице, и запись хода: огонь и пузырь доходят до зрителя.
 */
import { advancedMenu, waitMenu } from '../browser.mjs';
import { URL, check, browser, errors } from './env.mjs';

// --- Оружие COMPAT 5: перчик, вихрь, пузырь, вантуз, рокировка, трясучка,
// истукан, апперкот. Своя страница и свой бой (вихрь и пузырь умеют топить —
// прежние стенды не должны остаться без бойцов); кадры — вручную, на паузе
// сцены. Плюс запись хода: огонь и пузырь доходят до зрителя
// (net/trackRec.js → trackPlay.js), огонь переживает снимок.
const np = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await advancedMenu(np);
np.on('pageerror', (e) => errors.push(`pageerror(новое оружие): ${e.message}`));
await np.goto(`${URL}/?biome=forest&seed=777`, { waitUntil: 'domcontentloaded' });
await waitMenu(np);
await np.evaluate(async () => {
  const { HOTSEAT } = await import('/src/core/match.js');
  window.__WORMS__.scene.getScene('Menu').start(HOTSEAT);
});
await np.waitForFunction(() => window.__WORMS__.scene.getScene('Game')?.canPlayerAct?.() && !window.__WORMS__.scene.getScene('Game').landing(),
  null, { timeout: 40000 });
// Запись хода: огонь (тело 'f') и пузырь (бит WF.BUBBLE) доходят до
// зрителя; огонь в снимке — после applyState на тех же местах
{
  const tr = await np.evaluate(async () => {
    const s = window.__WORMS__.scene.getScene('Game');
    const { WEAPONS_BY_ID } = await import('/src/weapons/index.js');
    const { TrackRecorder } = await import('/src/net/trackRec.js');
    const { TrackReader, WF } = await import('/src/net/track.js');
    const { captureState, applyState } = await import('/src/net/protocol.js');
    const { CFG } = await import('/src/config.js');
    // Живые из разных команд; мишень — на земле под открытым небом
    const shooter = s.worms.find((w) => w.alive);
    const target = s.worms.find((w) => w.alive && w.team !== shooter.team);
    const spot = s.terrain.standSpots().find((q) => q.y < CFG.WATER_Y - 80
      && !s.terrain.solidInRect(q.x - 20, Math.max(0, q.y - 200), q.x + 20, q.y - 40)) ?? { x: target.x, y: target.y };
    Object.assign(target, { x: spot.x, y: spot.y, vx: 0, vy: 0, hang: null, zip: null, bubble: null });
    target.grounded = target.supported(target.x, target.y);
    s.scene.pause();
    for (const f of s.fire) f.destroy();
    s.fire = [];
    const rec = new TrackRecorder(s, { turn: s.turn.turnNumber });
    WEAPONS_BY_ID.pepper.onDetonate(s, { owner: shooter }, target.x + 40, target.y - 4);
    target.trapBubble(WEAPONS_BY_ID.bubble.projectile.bubble, shooter);
    for (let i = 0; i < 4; i++) { for (const w of s.worms) w.update(1 / 60); rec._sample(i * 60 + 60, true); }
    const { track } = rec.finish();
    const frames = new TrackReader().push(track?.d);
    const ti = s.worms.indexOf(target);
    const fireBodies = new Set();
    for (const fr of frames) for (const v of fr.b.values()) if (v.info?.[0] === 'f') fireBodies.add(`${v.x}:${v.y}`);
    const bubbled = frames.some((fr) => fr.w[ti] && (fr.w[ti][3] & WF.BUBBLE));
    const real = s.fire.map((f) => `${f.x}:${f.y}`).sort().join();
    // Снимок: огонь уходит и возвращается тем же; пузырь — нет (живёт ход)
    const snap = JSON.parse(JSON.stringify(captureState(s)));
    for (const f of s.fire) f.destroy();
    s.fire = [];
    snap.over = true;
    applyState(s, snap);
    const back = s.fire.map((f) => `${f.x}:${f.y}:${f.turns}`).sort().join();
    const out = {
      recorded: [...fireBodies].sort().join() === real && real.length > 0, bubbled, inSnap: snap.fire.length,
      back: back === snap.fire.map((f) => `${f.x}:${f.y}:${f.turns}`).sort().join(), bubbleCleared: !target.bubble,
    };
    for (const f of s.fire) f.destroy();
    s.fire = [];
    s.scene.resume();
    return out;
  });
  check('запись хода: огонь перчика и пузырь доходят до зрителя; огонь едет в снимке, пузырь — нет',
    tr.recorded && tr.bubbled && tr.inSnap >= 3 && tr.back && tr.bubbleCleared, JSON.stringify(tr));
}
{
  const nw = await np.evaluate(async (from) => {
    const s = window.__WORMS__.scene.getScene('Game');
    s.scene.pause();
    s.wind = 0;
    const { WEAPONS_BY_ID } = await import('/src/weapons/index.js');
    const { CFG } = await import('/src/config.js');
    // Стрелок и мишень — живые из разных команд (мишень могли утопить на прошлом стенде)
    let shooter = s.turn.activeWorm, target = null;
    const flat = (start, gap) => {
      const t = s.terrain;
      const span = t.width - 400;
      for (let k = 0; k < span / 20; k++) {
        const x = 200 + ((start - 200 + k * 20) % span);
        const a = t.surfaceYAt(x, 0);
        if (a === null || a > 560) continue;
        let ok = true;
        for (let d = 10; d <= gap && ok; d += 10) { const h = t.surfaceYAt(x + d, 0); if (h === null || h < a - 4 || h > a + 24) ok = false; }
        // Над стендом — небо: пузырю и апперкоту есть куда подниматься
        if (ok && t.solidInRect(x - 20, Math.max(0, a - 420), x + gap + 20, a - 40)) ok = false;
        if (ok) return { x, y: a };
      }
      return null;
    };
    let cursor = from;
    const place = (gap) => {
      if (!shooter?.alive) shooter = s.worms.find((w) => w.alive && w.team === 0);
      target = s.worms.find((w) => w.alive && w.team !== shooter?.team);
      if (!shooter || !target) return false;
      window.__probe = { shooter, target };
      const b = flat(cursor, gap);
      cursor = (b?.x ?? cursor) + gap + 260;
      if (!b) return false;
      // Остальных — на свои места подальше от стенда, на землю
      let far = s.terrain.standSpots().filter((q) => Math.abs(q.x - b.x) > 700 && q.y < CFG.WATER_Y - 60);
      // Мест нет — за спину стрелку: лучи и снаряды стенда летят вправо
      if (!far.length) {
        far = [260, 330, 400].map((d) => ({ x: b.x - d, y: s.terrain.surfaceYAt(b.x - d, 0) }))
          .filter((q) => q.x > 40 && q.y !== null).map((q) => ({ x: q.x, y: q.y - 1 }));
      }
      s.worms.forEach((w, i) => {
        if (w === shooter || w === target || !w.alive || !far.length) return;
        const q = far[(i * 7) % far.length];
        Object.assign(w, { x: q.x, y: q.y, vx: 0, vy: 0, hang: null, zip: null });
        w.grounded = w.supported(w.x, w.y);
      });
      for (const [w, x] of [[shooter, b.x], [target, b.x + gap]]) {
        Object.assign(w, { x, y: s.terrain.surfaceYAt(x, 0) - 1, vx: 0, vy: 0, health: 100, hang: null, zip: null, bubble: null, guard: false });
        w.snapToGround();
        // На склоне корпус мог задеть землю — поднять до свободного места
        for (let k = 0; k < 40 && !w.bodyClear(w.x, w.y); k++) w.y -= 1;
        w.grounded = w.supported(w.x, w.y);
        w.fallStartY = w.y;
      }
      shooter.facing = 1;
      return true;
    };
    const frame = () => {
      for (const w of s.worms) w.update(1 / 60);
      for (const p of [...s.projectiles]) p.update(1 / 60);
      s.projectiles = s.projectiles.filter((p) => p.alive);
      s._burnStep();
    };
    const run = (n, f) => { for (let i = 0; i < n; i++) { frame(); f?.(); } };
    const settle = () => { for (let i = 0; i < 900; i++) { frame(); if (!s.projectiles.length && s.worms.every((w) => w.settled)) break; } };
    const fire = (id, vx, vy) => {
      const shots = WEAPONS_BY_ID[id].fire(s, shooter.x + 8, shooter.centerY, vx, vy, shooter);
      s.projectiles.push(...shots);
      return shots.length;
    };
    const aimAt = (speed) => {
      const dx = target.x - shooter.x, dy = target.centerY - shooter.centerY, L = Math.hypot(dx, dy) || 1;
      return [dx / L * speed, dy / L * speed];
    };
    // Навесом в мишень: угол из баллистики (тяжесть ствола, ветра нет), sel — низкая/высокая дуга
    const lob = (id, speed, sel = -1) => {
      const g = CFG.GRAVITY * (WEAPONS_BY_ID[id].projectile.gravityScale ?? 1);
      const dx = target.x - (shooter.x + 8), up = shooter.centerY - target.centerY;
      const v2 = speed * speed, disc = v2 * v2 - g * (g * dx * dx + 2 * up * v2);
      const a = Math.atan((v2 + sel * Math.sqrt(Math.max(0, disc))) / (g * dx));
      return [Math.cos(a) * speed, -Math.sin(a) * speed];
    };
    const out = {};
    // Перчик: взрыв и пять горящих пятен; ожог — раз за ход, подскок; два хода — и погас
    if (place(150)) {
      s.fire.forEach((f) => f.destroy()); s.fire = [];
      fire('pepper', ...aimAt(700));
      settle();
      const dmg = 100 - target.health;
      const f = s.fire[0];
      let still = 0, burn = 0, once = 0, hop = 0, atEnd = 0;
      if (f) {
        // Стоит в огне неподвижно — ход не жжёт (жжёт конец хода)
        target.health = 100; target.x = f.x; target.y = f.y; target.vx = 0; target.vy = 0; target.grounded = true; target.burnTurn = -1;
        target._fireAt = { x: f.x, y: f.y, turn: s.turn.turnNumber };   // стоял тут и раньше
        run(3);
        still = 100 - target.health;
        // Вошёл в огонь — ожог и подскок; второй раз за ход — нет
        target.x = f.x - 30; target.y = f.y; target.grounded = true;
        run(1);
        target.x = f.x; target.y = f.y;
        const y0 = target.y;
        run(1);
        burn = 100 - target.health;
        run(30, () => { hop = Math.max(hop, y0 - target.y); });
        target.x = f.x - 30; target.y = f.y; target.vx = 0; target.vy = 0; target.grounded = true;
        run(1);
        target.x = f.x; target.y = f.y;
        run(2);
        once = 100 - target.health;
        // Следующий ход: стоит в огне — ожог в его конце
        s.turn.turnNumber++;
        target.health = 100; target.x = f.x; target.y = f.y; target.vx = 0; target.vy = 0; target.grounded = true;
      }
      const n0 = s.fire.length;
      s.tickHazards();
      atEnd = 100 - target.health;
      const n1 = s.fire.length;
      s.tickHazards();
      out.pepper = { dmg, patches: n0, still, burn, once, hop: Math.round(hop), atEnd, afterTurn: n1, afterTwo: s.fire.length };
      s.fire.forEach((x) => x.destroy()); s.fire = [];
    }
    // Пузырь: попал — мишень в пузыре, всплывает, лопается и падает
    if (place(160)) {
      const y0 = target.y;
      fire('bubble', ...aimAt(650));
      let top = y0, trapped = false, waited = true;
      run(400, () => { top = Math.min(top, target.y); trapped ||= Boolean(target.bubble); if (target.bubble && target.settled) waited = false; });
      settle();
      out.bubble = { trapped, rose: Math.round(y0 - top), dmg: 100 - target.health, landed: target.grounded && !target.bubble, waited };
    }
    // Вантуз: брошен дугой, присосался — дёргает мишень к стрелку
    if (place(240)) {
      const d0 = Math.abs(target.x - shooter.x);
      fire('plunger', ...lob('plunger', 650));
      settle();
      out.plunger = { before: Math.round(d0), after: Math.round(Math.abs(target.x - shooter.x)), dmg: 100 - target.health };
    }
    // Рокировка: стрелок и мишень меняются местами
    if (place(220)) {
      const a = [Math.round(shooter.x), Math.round(shooter.y)], b = [Math.round(target.x), Math.round(target.y)];
      fire('swap', ...aimAt(500));
      out.swap = { ok: Math.round(shooter.x) === b[0] && Math.round(target.x) === a[0], a, b,
        now: [Math.round(shooter.x), Math.round(target.x)], dmg: 100 - target.health };
      settle();
    }
    // Трясучка: всех, кроме стрелка, подбрасывает и задевает
    if (place(200)) {
      const y0 = target.y;
      fire('quake', 400, -400);
      let hop = 0;
      run(160, () => { hop = Math.max(hop, y0 - target.y); });
      settle();
      out.quake = { hop: Math.round(hop), dmg: 100 - target.health, self: 100 - shooter.health };
    }
    // Истукан: с неба на мишень, несколько ударов по вертикали
    if (place(260)) {
      const W = WEAPONS_BY_ID.statue;
      const p = (target.x - shooter.x) / W.reach;
      const vx = Math.cos(-1.2) * p * CFG.AIM_MAX_POWER, vy = Math.sin(-1.2) * p * CFG.AIM_MAX_POWER;
      const log0 = s.explosionLog.length;
      fire('statue', vx, vy);
      settle();
      const booms = s.explosionLog.slice(log0);
      out.statue = { booms: booms.length, deeper: booms.length > 1 && booms.at(-1).y > booms[0].y, dmg: 100 - target.health };
    }
    // Апперкот: сосед в упор взлетает почти отвесно
    if (place(30)) {
      const y0 = target.y, x0 = target.x;
      const clear = target.bodyClear(target.x, target.y - 1);
      fire('uppercut', 300, -300);
      let top = y0;
      run(200, () => { top = Math.min(top, target.y); });
      settle();
      out.uppercut = { lifted: Math.round(y0 - top), sideways: Math.round(Math.abs(target.x - x0)), dmg: 100 - target.health, clear };
    }
    // Вихрь (последним: бросок может утопить мишень, а она нужна стендам выше): идёт к мишени по земле, подхватывает, поднимает и бросает вперёд
    if (place(170)) {
      const y0 = target.y, x0 = target.x;
      fire('twister', 620, -100);
      let top = y0, caught = false;
      run(500, () => { top = Math.min(top, target.y); caught ||= Boolean(s.projectiles[0]?.caught?.has(target)); });
      settle();
      out.twister = { caught, lifted: Math.round(y0 - top), moved: Math.round(target.x - x0), dmg: 100 - target.health, self: 100 - shooter.health };
    }
    s.scene.resume();
    return out;
  }, 600);
  check('перчик: взрыв и горящие пятна; вошёл в огонь — ожог с подскоком, раз за ход; стоит — ожог в конце хода; гаснет через два хода',
    nw.pepper && nw.pepper.dmg > 0 && nw.pepper.patches >= 3 && nw.pepper.still === 0 && nw.pepper.burn > 0
      && nw.pepper.once === nw.pepper.burn && nw.pepper.hop > 10 && nw.pepper.atEnd > 0
      && nw.pepper.afterTurn === nw.pepper.patches && nw.pepper.afterTwo === 0, JSON.stringify(nw.pepper));
  check('вихрь: идёт по земле, подхватывает мишень, поднимает и уносит вперёд; стрелок цел',
    nw.twister && nw.twister.caught && nw.twister.lifted > 40 && nw.twister.moved > 40 && nw.twister.dmg > 0 && nw.twister.self === 0,
    JSON.stringify(nw.twister));
  check('пузырь: запирает мишень, всплывает, лопается и роняет; ход ждёт, пока лопнет',
    nw.bubble && nw.bubble.trapped && nw.bubble.rose > 60 && nw.bubble.landed && nw.bubble.dmg > 0 && nw.bubble.waited, JSON.stringify(nw.bubble));
  check('вантуз: дёргает мишень к стрелку', nw.plunger && nw.plunger.after < nw.plunger.before - 80 && nw.plunger.dmg > 0,
    JSON.stringify(nw.plunger));
  check('рокировка: стрелок и мишень меняются местами, без урона', nw.swap?.ok && nw.swap.dmg === 0, JSON.stringify(nw.swap));
  check('трясучка: мишень подбрасывает и задевает, стрелок цел',
    nw.quake && nw.quake.hop > 10 && nw.quake.dmg > 0 && nw.quake.self === 0, JSON.stringify(nw.quake));
  check('истукан: падает на мишень и бьёт несколько раз, проваливаясь вниз',
    nw.statue && nw.statue.booms >= 2 && nw.statue.deeper && nw.statue.dmg > 0, JSON.stringify(nw.statue));
  check('апперкот: сосед взлетает почти отвесно',
    nw.uppercut && nw.uppercut.lifted > 100 && nw.uppercut.sideways < nw.uppercut.lifted && nw.uppercut.dmg > 0, JSON.stringify(nw.uppercut));
}

await np.close();
