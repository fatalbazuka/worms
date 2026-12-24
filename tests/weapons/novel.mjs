/**
 * Набор weapons, часть «novel». tests/weapons.mjs грузит части по очереди в одном
 * процессе и одном браузере; у этой части свои страницы (классика и башня), стенды
 * первой страницы она не двигает.
 * Оружие COMPAT 8 (weapons/novel.js): у каждого проверяется сама механика — метка
 * маяка бьёт в конце следующего хода и ходит за врагом, лёд снимает ход, ком насыпает
 * землю, вампир лечит, вуду делит здоровье или колет, молния прыгает и бьёт дугой из
 * земли, снежный ком катится и растёт, призрак идёт сквозь землю,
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

// --- Бот-снайпер с одними новыми стволами в запасе: решает без ошибок и
// берёт один из них — любой, кроме кома земли (насыпь бот не просчитывает)
{
  const r = await np.evaluate(async () => {
    const { s } = window.__nv;
    const { WEAPONS } = await import('/src/weapons/index.js');
    const { Bot } = await import('/src/ai/Bot.js');
    const ids = ['beacon', 'icicle', 'dirtball', 'vampire', 'voodoo', 'chain', 'snowroll', 'ghost'];
    const orig = s.turn.ammoOf;
    s.turn.ammoOf = (i) => (ids.includes(WEAPONS[i]?.id) ? 1 : 0);
    try {
      const bot = new Bot(s, 'sniper');
      const d = bot.decide(s.turn.activeWorm);
      return { ok: true, w: d && 'weapon' in d ? WEAPONS[d.weapon]?.id : null };
    } catch (e) {
      return { ok: false, err: String(e?.stack ?? e) };
    } finally {
      s.turn.ammoOf = orig;
    }
  });
  check('бот с новыми стволами решает без ошибок (любой новый, кроме кома земли)',
    r.ok && (r.w === null || ['beacon', 'icicle', 'vampire', 'voodoo', 'chain', 'snowroll', 'ghost'].includes(r.w)), JSON.stringify(r));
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
    // Прямо в мишень: поправка на падение за время полёта
    const fly = (target.x - shooter.x - 8) / 900;
    nv.fire('beacon', 900, (target.centerY - shooter.centerY) / fly - CFG.GRAVITY * fly / 2);
    nv.settle();
    const m = s.marks[0];
    // Метка — под ногами у врага, в которого попали, и ходит с ним
    const surf = m ? s.terrain.surfaceYAt(Math.round(m.x), 0) : null;
    out.placed = { marks: s.marks.length, dy: m && surf !== null ? Math.round(m.y - surf) : null, turns: m?.turns, dmg: 100 - target.health, on: m?.on === target };
    // Конец хода стрелка: метка постарела, удара нет
    s.tickHazards();
    out.afterOwn = { marks: s.marks.length, turns: s.marks[0]?.turns, shells: s.projectiles.length };
    // Снимок: метка уходит сопернику и возвращается той же
    const snap = await nv.roundTrip();
    out.snap = { inSnap: snap.novel?.marks?.length ?? 0, back: s.marks.length, same: s.marks[0]?.x === m?.x && s.marks[0]?.turns === 1, on: s.marks[0]?.on === target };
    // Мишень убежала на 60 px — метка за ней; конец хода соперника: удар с неба
    const x0 = target.x;
    nv.put(target, target.x + 60);
    const log0 = s.explosionLog.length;
    s.tickHazards();
    out.shells = s.projectiles.length;
    nv.settle();
    const boom = s.explosionLog.slice(log0)[0];
    out.strike = { dmg: 100 - target.health, marks: s.marks.length, boomDx: boom ? Math.round(boom.x - x0 - 60) : null };
    // Маяк лёг на землю далеко от врага, а мишень ушла на 300 px — цела, воронка в метке
    if (nv.place(220)) {
      nv.W.beacon.onDetonate(s, { owner: shooter, hitWorm: null }, target.x - 70, target.y);
      const m2 = s.marks[0];
      out.ground = m2?.on === null;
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
  check('маяк: метка на враге, урона сразу нет; в конце своего хода — без удара',
    r.placed?.marks === 1 && r.placed.on && Math.abs(r.placed.dy) < 12 && r.placed.dmg === 0 && r.afterOwn?.marks === 1
      && r.afterOwn.turns === 1 && r.afterOwn.shells === 0, JSON.stringify(r));
  check('маяк: метка едет в снимке хода и возвращается той же', r.snap?.inSnap === 1 && r.snap.back === 1 && r.snap.same && r.snap.on, JSON.stringify(r.snap));
  check('маяк: враг убежал — метка за ним; в конце хода соперника — удар с неба, больно',
    r.shells === 1 && r.strike?.dmg >= 25 && r.strike.marks === 0 && Math.abs(r.strike.boomDx) < 20, JSON.stringify(r.strike));
  check('маяк: лёг на землю, враг ушёл с метки — цел, удар всё равно в метку', r.ground && r.dodge && r.dodge.dmg === 0 && Math.abs(r.dodge.boomDx) < 20, JSON.stringify(r.dodge));
  check('маяк: в воде метки нет; метка у края карты бьёт без ошибок', r.water === 0 && r.edge?.marks === 0 && r.edge.flying === 0, JSON.stringify([r.water, r.edge]));
}

// --- Ледышка: задетый замёрз (и свой тоже), лёд в снимке; в воде не морозит
{
  const r = await np.evaluate(async () => {
    const nv = window.__nv;
    const { s, CFG } = nv;
    const out = {};
    if (!nv.place(150)) return { stand: false, why: nv.why };
    const { shooter, target } = nv;
    nv.fire('icicle', ...nv.aimAt(700));
    nv.settle();
    out.hit = { iced: Boolean(target.iced), dmg: 100 - target.health, shooterIced: Boolean(shooter.iced) };
    const snap = await nv.roundTrip();
    out.snap = { inSnap: snap.novel?.iced?.includes(s.worms.indexOf(target)) ?? false, back: Boolean(target.iced) };
    // Под ноги себе — замёрз и сам
    nv.W.icicle.onDetonate(s, { owner: shooter }, shooter.x, shooter.centerY);
    out.self = Boolean(shooter.iced);
    // В воде — нет
    target.iced = false;
    nv.W.icicle.onDetonate(s, { owner: shooter }, target.x, CFG.WATER_Y + 30);
    out.water = Boolean(target.iced);
    // Запись хода: зритель видит лёд (бит WF.FROZEN)
    const { TrackRecorder } = await import('/src/net/trackRec.js');
    const { TrackReader, WF } = await import('/src/net/track.js');
    target.iced = true;
    const rec = new TrackRecorder(s, { turn: s.turn.turnNumber });
    rec._sample(60, true);
    const { track } = rec.finish();
    const ti = s.worms.indexOf(target);
    out.track = new TrackReader().push(track?.d).some((fr) => fr.w[ti] && (fr.w[ti][3] & WF.FROZEN));
    for (const w of s.worms) w.iced = false;
    return out;
  });
  check('ледышка: мишень замёрзла, урон маленький, стрелок цел',
    r.hit?.iced && r.hit.dmg > 0 && r.hit.dmg <= 15 && !r.hit.shooterIced, JSON.stringify(r));
  check('ледышка: лёд едет в снимке и в записи хода; себе под ноги — замёрз сам; в воде — нет',
    r.snap?.inSnap && r.snap.back && r.self && !r.water && r.track, JSON.stringify(r));
}

// --- Ком земли: насыпь вместо воронки; в бойца — подбросил наверх; тап — в воздухе; в снимке
{
  const r = await np.evaluate(async () => {
    const nv = window.__nv;
    const { s, W } = nv;
    const out = {};
    if (!nv.place(200)) return { stand: false, why: nv.why };
    const { shooter, target } = nv;
    // Бросок: где лёг — насыпь (в журнале хода — запись f: 1)
    const s0 = nv.solid(), log0 = s.explosionLog.length;
    nv.fire('dirtball', ...nv.aimAt(700));
    nv.settle();
    const e = s.explosionLog.slice(log0).find((x) => x.f);
    // Прямо в мишень: насыпь в ней, мишень поднята наверх и стоит свободно
    const y0 = target.y;
    W.dirtball.onDetonate(s, { owner: shooter }, target.x, target.centerY);
    nv.settle();
    out.hit = { added: nv.solid() - s0, entry: Boolean(e), r: e?.r, lifted: Math.round(y0 - target.y), clear: target.bodyClear(target.x, target.y), dmg: 100 - target.health };
    // Прямое попадание: ещё и больно, и с насыпи сбивает
    nv.put(target, target.x);
    const x1 = target.x;
    W.dirtball.onDetonate(s, { owner: shooter, hitWorm: target, vx: 300 }, target.x, target.centerY);
    nv.settle();
    out.smack = { dmg: 100 - target.health, moved: Math.round(target.x - x1) };
    // Тап в полёте: насыпь там, где ком висел
    nv.put(target, target.x);
    const [p] = nv.fire('dirtball', 300, -500);
    nv.run(20);
    const at = { x: Math.round(p.x), y: Math.round(p.y) };
    const air = !s.terrain.solidAt(at.x, at.y);
    p.split();
    out.tap = { air, solidNow: s.terrain.solidAt(at.x, at.y), alive: p.alive };
    // Снимок: соперник получает насыпь записью {f: 1} и строит её сам
    const { applyState, captureState } = await import('/src/net/protocol.js');
    const snap = JSON.parse(JSON.stringify(captureState(s)));
    snap.over = true;
    snap.explosions = [{ x: at.x, y: at.y, r: W.dirtball.build, f: 1 }];
    s.terrain.destroyCircle(at.x, at.y, W.dirtball.build + 4);
    const gone = !s.terrain.solidAt(at.x, at.y);
    applyState(s, snap);
    out.snap = { gone, back: s.terrain.solidAt(at.x, at.y) && s.terrain.solidAt(at.x + W.dirtball.build - 3, at.y) };
    // Запись хода: насыпь — событием terrain.fillCircle
    const { TrackRecorder } = await import('/src/net/trackRec.js');
    const { TrackReader } = await import('/src/net/track.js');
    const rec = new TrackRecorder(s, { turn: s.turn.turnNumber });
    W.dirtball.onDetonate(s, { owner: shooter }, shooter.x + 60, shooter.y - 120);
    rec._sample(60, true);
    const { track } = rec.finish();
    out.track = new TrackReader().push(track?.d).some((fr) => (fr.ev ?? []).some((ev) => ev[0] === 'terrain' && ev[1] === 'fillCircle'));
    // Край карты и под водой — без ошибок
    W.dirtball.onDetonate(s, { owner: shooter }, -20, 300);
    W.dirtball.onDetonate(s, { owner: shooter }, s.terrain.width + 20, 900);
    out.edge = true;
    return out;
  });
  check('ком земли: насыпь вместо воронки (запись f:1), мишень поднята на неё и стоит свободно, урона нет',
    r.hit && r.hit.added > 1500 && r.hit.entry && r.hit.lifted > 10 && r.hit.clear && r.hit.dmg === 0, JSON.stringify(r.hit));
  check('ком земли: прямое попадание бьёт врага и сбивает его', r.smack?.dmg >= 18 && r.smack.moved > 20, JSON.stringify(r.smack));
  check('ком земли: тап в полёте — земля в воздухе', r.tap?.air && r.tap.solidNow && !r.tap.alive, JSON.stringify(r.tap));
  check('ком земли: насыпь из снимка и из записи хода; край карты — без ошибок',
    r.snap?.gone && r.snap.back && r.track && r.edge, JSON.stringify(r));
}

// Воронка маяка съедает площадки — вампиру свежая карта
await fresh(777);

// --- Вампир: лечит на половину урона по врагам; по своим — не лечит
{
  const r = await np.evaluate(async () => {
    const nv = window.__nv;
    const { s, W } = nv;
    const out = {};
    if (!nv.place(160)) return { stand: false, why: nv.why };
    const { shooter, target } = nv;
    shooter.health = 40;
    nv.fire('vampire', ...nv.aimAt(700));
    nv.settle();
    out.hit = { dmg: 100 - target.health, healed: shooter.health - 40 };
    nv.put(target, shooter.x + 160);
    shooter.health = 40;
    W.vampire.onDetonate(s, { owner: shooter }, target.x - 36, target.centerY);
    out.near = { dmg: 100 - target.health, healed: shooter.health - 40 };
    // Взрыв у своего — никого чужого не задел, лечения нет
    const mate = s.worms.find((w) => w.alive && w.team === shooter.team && w !== shooter);
    if (mate) {
      const h0 = shooter.health, m0 = mate.health;
      W.vampire.onDetonate(s, { owner: shooter }, mate.x, mate.centerY);
      out.own = { mateDmg: m0 - mate.health, healed: shooter.health - h0 };
    }
    // Лечение не выше 100
    nv.put(target, shooter.x + 160);
    shooter.health = 98;
    W.vampire.onDetonate(s, { owner: shooter }, target.x, target.centerY);
    out.cap = shooter.health;
    return out;
  });
  check('вампир: прямое попадание лечит на весь урон, взрыв рядом — на половину',
    r.hit && r.hit.dmg >= 15 && r.hit.healed === Math.min(60, r.hit.dmg)
      && r.near?.dmg > 5 && Math.abs(r.near.healed - Math.round(r.near.dmg / 2)) <= 1, JSON.stringify(r));
  check('вампир: по своим не лечит; лечение не выше 100', r.own && r.own.mateDmg > 0 && r.own.healed === 0 && r.cap === 100, JSON.stringify(r));
}

await fresh(4242);

// --- Кукла вуду: здоровье поровну; мимо — ничего; свой — тоже делится
{
  const r = await np.evaluate(async () => {
    const nv = window.__nv;
    const { s } = nv;
    const out = {};
    if (!nv.place(220)) return { stand: false, why: nv.why };
    const { shooter, target } = nv;
    shooter.health = 21; target.health = 100;
    nv.fire('voodoo', ...nv.aimAt(600));
    out.hit = [shooter.health, target.health];
    // Враг слабее стрелка — укол, стрелок при своих; окопался — всё равно больно
    shooter.health = 80; target.health = 60; target.guard = true;
    nv.fire('voodoo', ...nv.aimAt(600));
    out.pin = [shooter.health, target.health];
    target.guard = false;
    // Мимо (в небо) — ничего не меняется
    shooter.health = 30; target.health = 90;
    nv.fire('voodoo', 0, -600);
    out.miss = [shooter.health, target.health];
    // Прицел видит цель (aimDraw: weapon.trace)
    const [ax, ay] = nv.aimAt(1, target);
    out.trace = nv.W.voodoo.trace(s, shooter.x + 8, shooter.centerY, ax, ay, shooter).hit === target;
    // Свой: делится здоровьем
    const mate = s.worms.find((w) => w.alive && w.team === shooter.team && w !== shooter);
    if (mate) {
      nv.put(mate, shooter.x + 120);
      shooter.health = 90; mate.health = 10;
      nv.fire('voodoo', ...nv.aimAt(600, mate));
      out.mate = [shooter.health, mate.health];
    }
    return out;
  });
  check('кукла вуду: 21 и 100 → 61 и 60 (поровну, лишнее — стрелку)', r.hit?.[0] === 61 && r.hit[1] === 60, JSON.stringify(r));
  check('кукла вуду: враг слабее — укол на 25, щит не спасает', r.pin?.[0] === 80 && r.pin[1] === 35, JSON.stringify(r.pin));
  check('кукла вуду: мимо — без перемен; со своим тоже делит; прицел видит цель',
    r.miss?.[0] === 30 && r.miss[1] === 90 && (!r.mate || (r.mate[0] === 50 && r.mate[1] === 50)) && r.trace, JSON.stringify(r));
}

// --- Цепная молния: прыгает на ближайших (и на своих), слабее с каждым прыжком
{
  const r = await np.evaluate(async () => {
    const nv = window.__nv;
    const { s, W } = nv;
    const out = {};
    if (!nv.place(200)) return { stand: false, why: nv.why };
    const { shooter, target } = nv;
    const foe2 = s.worms.find((w) => w.alive && w.team === target.team && w !== target);
    const mate = s.worms.find((w) => w.alive && w.team === shooter.team && w !== shooter);
    nv.put(target, shooter.x + 200);
    if (foe2) nv.put(foe2, shooter.x + 300);
    if (mate) nv.put(mate, shooter.x + 390);
    out.pos = [target, foe2, mate].map((w) => w && [Math.round(w.x - shooter.x), Math.round(w.centerY - shooter.centerY)]);
    const hp = (w) => (w ? w.health : null);
    nv.fire('chain', ...nv.aimAt(600));
    out.hits = [100 - hp(target), foe2 ? 100 - hp(foe2) : null, mate ? 100 - hp(mate) : null, 100 - hp(shooter)];
    nv.settle();
    // Дальше jump px — не достаёт
    if (foe2) {
      nv.put(target, shooter.x + 200); nv.put(foe2, shooter.x + 200 + W.chain.jump + 60);
      if (mate) nv.put(mate, shooter.x - 300);
      nv.fire('chain', ...nv.aimAt(600));
      out.far = [100 - target.health, 100 - foe2.health];
    }
    nv.settle();
    // В землю под ногами врага — короткая дуга, прицел её показывает; дальше arc — ничего
    nv.put(target, shooter.x + 200);
    if (foe2) nv.put(foe2, shooter.x + 270);
    const [gx, gy] = nv.aimAt(600, { x: target.x - 60, centerY: target.y + 6 });
    out.seen = W.chain.trace(s, shooter.x + 8, shooter.centerY, gx / 600, gy / 600, shooter).hit === target;
    nv.fire('chain', gx, gy);
    out.arc = [100 - target.health, foe2 ? 100 - foe2.health : 0];
    nv.settle();
    return out;
  });
  const h = r.hits ?? [];
  check('цепная молния: мишень, следом второй враг и свой — каждый слабее; стрелка не бьёт',
    h[0] >= 15 && (h[1] === null || (h[1] > 0 && h[1] < h[0])) && (h[2] === null || (h[2] > 0 && h[2] < h[1])) && h[3] === 0, JSON.stringify(r));
  check('цепная молния: мимо, в землю рядом, — дуга на 20, и дальше она не прыгает',
    r.seen && r.arc?.[0] === 20 && r.arc[1] === 0, JSON.stringify([r.seen, r.arc]));
  check('цепная молния: дальше прыжка не достаёт', !r.far || (r.far[0] > 0 && r.far[1] === 0), JSON.stringify(r.far));
}

// --- Снежный ком: растёт в полёте и на земле; издалека навесом больнее, чем в упор
{
  const r = await np.evaluate(async () => {
    const nv = window.__nv;
    const { W, CFG } = nv;
    const out = {};
    const w = W.snowroll;
    out.scale = [w.blastAt(0).damage, w.blastAt(w.grow / 2).damage, w.blastAt(w.grow * 2).damage];
    if (nv.place(90)) {
      nv.fire('snowroll', ...nv.aimAt(900));
      nv.settle();
      out.close = 100 - nv.target.health;
    }
    if (nv.place(260)) {
      const { shooter, target } = nv;
      // Навес 70°: долго летит
      const g = CFG.GRAVITY * (w.projectile.gravityScale ?? 1);
      const dx = target.x - shooter.x - 8, a = 70 * Math.PI / 180;
      const v = Math.sqrt(g * dx / Math.sin(2 * a));
      const [p] = nv.fire('snowroll', Math.cos(a) * v, -Math.sin(a) * v);
      nv.run(1);
      let grew = 0;
      const sc0 = p.view?.scaleX ?? 0;
      nv.run(400, () => { if (p.alive && p.view) grew = Math.max(grew, p.view.scaleX / (sc0 || 1)); });
      nv.settle();
      out.lob = { dmg: 100 - target.health, age: Math.round(p.age * 10) / 10, grew: Math.round(grew * 100) / 100 };
    }
    // Упал, не долетев, — докатился и рванул о бойца
    if (nv.place(260)) {
      const { shooter, target } = nv;
      const [p] = nv.fire('snowroll', 260, 60);
      let rolled = false;
      nv.run(200, () => { rolled ||= p.walking; });
      out.roll = { rolled, gone: !p.alive, dmg: 100 - target.health, mine: 100 - shooter.health };
    }
    return out;
  });
  check('снежный ком: взрыв растёт с временем полёта (20 → 58)',
    r.scale?.[0] === 20 && r.scale[1] > r.scale[0] && r.scale[2] === 58, JSON.stringify(r.scale));
  check('снежный ком: упал — катится до врага и рвётся о него', r.roll?.rolled && r.roll.gone && r.roll.dmg >= 20 && r.roll.mine === 0, JSON.stringify(r.roll));
  check('снежный ком: в упор — щелчок, навесом издалека — больно; ком в полёте раздувается',
    r.close >= 0 && r.close <= 22 && r.lob?.dmg >= 20 && r.lob.dmg > r.close && r.lob.grew > 1.5, JSON.stringify(r));
}

await fresh(777);

// --- Призрак: сквозь землю, рвётся о бойца, по тапу, по фитилю; за краем — пропал
{
  const r = await np.evaluate(async () => {
    const nv = window.__nv;
    const { s, W } = nv;
    const out = {};
    if (!nv.place(260)) return { stand: false, why: nv.why };
    const { shooter, target } = nv;
    // Сквозь холм: старт в толще земли, летит вбок — жив и уже далеко
    const x0 = shooter.x - 120, y0 = Math.round(shooter.y + 40);
    const [p] = W.ghost.fire(s, x0, y0, -360, 0, shooter);
    s.projectiles.push(p);
    const inGround = s.terrain.solidAt(x0, y0);
    let deep = 0;
    nv.run(30, () => { if (p.alive && s.terrain.solidAt(p.x, p.y)) deep++; });
    out.through = { inGround, alive: p.alive, moved: Math.round(x0 - p.x), deep };
    p.destroy();
    s.projectiles = s.projectiles.filter((q) => q.alive);
    // В бойца — рвётся сам (вплотную и быстро: тяжесть не уведёт под него)
    nv.put(target, shooter.x + 140);
    nv.fire('ghost', ...nv.aimAt(900));
    nv.settle();
    out.worm = 100 - target.health;
    // Тап — взрыв на месте, в толще: воронка там, где был
    const [q] = W.ghost.fire(s, shooter.x - 80, Math.round(shooter.y + 50), 0, 0, shooter);
    s.projectiles.push(q);
    nv.run(2);
    const log0 = s.explosionLog.length;
    q.split();
    out.tap = { alive: q.alive, boom: s.explosionLog.length > log0 };
    // Фитиль 4 с
    const [f] = W.ghost.fire(s, shooter.x, shooter.y - 300, 0, -60, shooter);
    s.projectiles.push(f);
    nv.run(60 * 4 + 10);
    out.fuse = !f.alive;
    // За край мира — пропал без взрыва
    const [e] = W.ghost.fire(s, s.terrain.width - 20, 200, 900, 0, shooter);
    s.projectiles.push(e);
    const l1 = s.explosionLog.length;
    nv.run(30);
    out.edge = { alive: e.alive, boom: s.explosionLog.length > l1 };
    nv.settle();
    return out;
  });
  check('призрак: летит сквозь толщу земли, не рвётся о неё',
    r.through?.inGround && r.through.alive && r.through.moved > 100 && r.through.deep > 10, JSON.stringify(r.through));
  check('призрак: рвётся о бойца, по тапу и по фитилю; за краем мира — пропал без взрыва',
    r.worm > 10 && r.tap && !r.tap.alive && r.tap.boom && r.fuse && r.edge && !r.edge.alive && !r.edge.boom, JSON.stringify(r));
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

// --- Настоящая очередь ходов (сцена идёт): маяк бьёт в конце хода соперника,
// замёрзший пропускает ход — и когда ход принят снаружи (forceTurn, как по сети)
await fresh(31337);
{
  const r1 = await np.evaluate(async () => {
    const s = window.__WORMS__.scene.getScene('Game');
    const { WEAPONS } = await import('/src/weapons/index.js');
    s.scene.resume();
    const w = s.turn.activeWorm;
    const i = WEAPONS.findIndex((x) => x.id === 'beacon');
    s.turn.ammo[w.team][i] = 1;
    s.turn.setWeaponIndex(i);
    window.__flow = { team: w.team, turn: s.turn.turnNumber };
    s.fireActiveWorm(w.facing * 260, -380);
    return { team: w.team, weapon: s.turn.weapon.id };
  });
  // Ход стрелка кончился: метка есть, ход у соперника
  await np.waitForFunction(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    return s.turn.state === 'aim' && s.turn.currentTeam !== window.__flow.team && s.canAct();
  }, null, { timeout: 30000 });
  const r2 = await np.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    const m = s.marks[0];
    const foe = s.turn.activeWorm;
    // Соперник встаёт прямо на метку и кончает ход
    if (m) {
      foe.x = m.x; foe.y = m.y; foe.vx = 0; foe.vy = 0;
      for (let k = 0; k < 60 && !foe.bodyClear(foe.x, foe.y); k++) foe.y -= 1;
      foe.grounded = foe.supported(foe.x, foe.y); foe.fallStartY = foe.y;
    }
    window.__flow.foe = s.worms.indexOf(foe);
    window.__flow.hp = foe.health;
    window.__flow.turn2 = s.turn.turnNumber;
    const out = { marks: s.marks.length, turns: m?.turns, foeTeam: foe.team };
    s.turn.endTurn();
    return out;
  });
  await np.waitForFunction(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    return s.turn.turnNumber > window.__flow.turn2 && s.turn.state === 'aim';
  }, null, { timeout: 30000 });
  const r3 = await np.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    const foe = s.worms[window.__flow.foe];
    return { marks: s.marks.length, dmg: window.__flow.hp - (foe.alive ? foe.health : 0) };
  });
  check('маяк в настоящей очереди: метка живёт ход соперника и бьёт в его конце по стоящему на ней',
    r1.weapon === 'beacon' && r2.marks === 1 && r2.turns === 1 && r3.marks === 0 && r3.dmg >= 25, JSON.stringify([r1, r2, r3]));

  // Лёд: ход принят снаружи (forceTurn — так очередь передаётся по сети), боец
  // замёрз — его ход начинается, действовать нельзя, и ход уходит дальше сам
  const r4 = await np.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    const cur = s.turn.activeWorm;
    const frozen = s.worms.find((w) => w.alive && w.team !== cur.team);
    frozen.iced = true;
    window.__flow.ice = { worm: s.worms.indexOf(frozen), turn: s.turn.turnNumber + 1 };
    s.turn.forceTurn({ worm: s.worms.indexOf(frozen), team: frozen.team, turn: s.turn.turnNumber + 1 });
    return { team: frozen.team };
  });
  await np.waitForTimeout(300);
  const r5 = await np.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    return { canAct: s.canAct(), iced: Boolean(s.worms[window.__flow.ice.worm].iced), active: s.worms.indexOf(s.turn.activeWorm) };
  });
  await np.waitForFunction(() => window.__WORMS__.scene.getScene('Game').turn.turnNumber > window.__flow.ice.turn, null, { timeout: 30000 });
  const r6 = await np.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    return { team: s.turn.currentTeam, iced: Boolean(s.worms[window.__flow.ice.worm].iced) };
  });
  check('ледышка в настоящей очереди: замёрзший не может действовать, ход уходит сам, лёд снят',
    r5.active === (await np.evaluate(() => window.__flow.ice.worm)) && !r5.canAct && !r5.iced && r6.team !== r4.team && !r6.iced,
    JSON.stringify([r4, r5, r6]));
}

// --- Башня: удар маяка проходит этаж над меткой, призрак — сквозь перекрытие,
// ком земли закрывает проём
{
  const tp = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await advancedMenu(tp);
  tp.on('pageerror', (e) => errors.push(`pageerror(башня, COMPAT 8): ${e.message}`));
  await tp.addInitScript(() => localStorage.setItem('worms.play.v1', JSON.stringify({ level: 'rookie' })));
  await tp.goto(`${URL}/?seed=4242`, { waitUntil: 'domcontentloaded' });
  await tp.waitForFunction(() => window.__WORMS__?.scene.isActive('Menu'), null, { timeout: 40000 });
  await tp.evaluate(async () => {
    const { towerMatch } = await import('/src/core/match.js');
    const m = towerMatch('dummy');
    window.__WORMS__.scene.getScene('Menu').start({ ...m, rules: { ...m.rules, climb: false } });
  });
  await tp.waitForFunction(() => window.__WORMS__.scene.getScene('Game')?.canPlayerAct?.(), null, { timeout: 40000 });
  const r = await tp.evaluate(async () => {
    const s = window.__WORMS__.scene.getScene('Game');
    s.scene.pause();
    s.hud.setHelp(false);
    const { WEAPONS_BY_ID: W } = await import('/src/weapons/index.js');
    const t = s.terrain;
    const out = {};
    const step = (n) => {
      for (let i = 0; i < n; i++) {
        for (const w of s.worms) w.update(1 / 60);
        for (const p of [...s.projectiles]) p.update(1 / 60);
        s.projectiles = s.projectiles.filter((p) => p.alive);
      }
    };
    // Мишень, над которой есть перекрытие: ищем бойца с землёй над головой
    const roofed = (w) => t.solidInRect(w.x - 4, Math.max(0, w.y - 260), w.x + 4, w.y - 50);
    const target = s.worms.find((w) => w.alive && roofed(w)) ?? s.worms.find((w) => w.alive);
    out.roofed = roofed(target);
    const owner = s.worms.find((w) => w.alive && w.team !== target.team) ?? null;
    // Маяк: метка у мишени, удар сверху сквозь этаж
    const hp0 = target.health;
    s.addMark(Math.round(target.x), Math.round(target.y), owner, 'beacon', 1);
    s.tickHazards();
    step(400);
    out.beacon = { dmg: hp0 - target.health, marks: s.marks.length };
    // Призрак: сверху вниз сквозь перекрытие над мишенью — жив и ниже перекрытия
    const roofY = (() => { for (let y = Math.round(target.y) - 60; y > 0; y--) if (t.solidAt(target.x, y)) return y; return null; })();
    if (roofY !== null) {
      const [g] = W.ghost.fire(s, target.x + 30, roofY - 60, 0, 200, owner);
      s.projectiles.push(g);
      let crossed = false;
      for (let i = 0; i < 120 && g.alive; i++) { step(1); if (g.y > roofY + 20) crossed = true; }
      out.ghost = { crossed, roofY, alive: g.alive || crossed };
      g.destroy();
      s.projectiles = s.projectiles.filter((p) => p.alive);
    }
    // Ком земли в воздухе над мишенью: под ним теперь твердь
    const cx = Math.round(target.x), cy = Math.round(target.y - 90);
    const was = t.solidAt(cx, cy);
    W.dirtball.onDetonate(s, { owner }, cx, cy);
    out.earth = { was, now: t.solidAt(cx, cy), tall: t.height > t.width };
    s.scene.resume();
    return out;
  });
  check('башня: удар маяка проходит этаж над меткой и бьёт стоящего на ней', r.beacon && r.beacon.dmg >= 20 && r.beacon.marks === 0, JSON.stringify(r));
  check('башня: призрак проходит перекрытие; ком земли ставит землю в воздухе',
    (!r.ghost || r.ghost.crossed) && r.earth && !r.earth.was && r.earth.now && r.earth.tall, JSON.stringify(r));
  await tp.close();
}

await np.close();
