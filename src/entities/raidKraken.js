/**
 * Кракен — разборный босс «Пати на босса» (raidKit.js): голова raid_kraken и
 * щупальца raid_tent. Числа — core/raid.js TENT, плевок — weapons/raidShots.js.
 *
 * Как играется: голова сидит в заливе посреди карты (digBay роет его при
 * рождении босса) под водой, урон ей — ноль, пока стоит хоть одно щупальце.
 * Срубили все — всплывает на TENT.open кругов, потом щупальца отрастают уже у
 * новых мест, рядом с игроками, и голова ныряет.
 *   grab — щупальце хватает игрока и душит каждый круг. Сам он только ослабляет
 *          хватку, отпускает щупальце, когда друзья сняли часть здоровья (let);
 *   slam — щупальце замахивается: метка видна весь круг, в конце его — удар,
 *          который сбрасывает с места. Срубленное не бьёт.
 *
 * Экспорт: KRAKEN {kinds, brains} — собирает raidBosses.js; зовут их Monster и
 * scenes/game/raid.js по договору из шапки raidKit.js.
 *
 * Память: у головы open — сколько кругов ещё на виду; у щупальца held — пленник
 * + 1, grow — как отросло (WHOLE…HALF), wind — замахнулось (куда — facing),
 * let — при каком здоровье отпустит.
 *
 * Подводные камни: щупальце — не fixed, под ним земля: пропала — упало в воду и
 * погибло (onDie), это то же, что срубили. Обрубок — живое чудище с hp 0.
 * Жребий — только в shuffled, места — ближайшие к игрокам. Поля seen* и rise —
 * только вид, в снимок не едут; hitAt (ударило — в этот же конец круга не хватает)
 * живёт до конца хода, снимок его не застаёт. Голова рисуется позади воды и
 * торчит из неё сама.
 */
import { CFG, DEPTH } from '../config.js';
import { animSprite } from '../core/assets.js';
import { RAID_ART, RAID_PX } from '../core/raidArt.js';
import { TENT } from '../core/raid.js';
import { subRng } from '../core/rng.js';
import { bossBrain, partImage, partLabel } from './raidKit.js';

const TENTACLE = {
  part: true, still: true, holds: true, grips: true, bite: TENT.bite, cause: 'щупальце', plea: 'Тебя душит щупальце! Тапай — ослабь его',
  hp: TENT.hp, w: 44, h: 108, image: 'mon_raid_tent', size: 127, name: 'Щупальце', brain: 'raid_tent', color: 0x8a2a9a,
};
/** Обрубок и росток: урона им нет, поэтому и снаряд летит сквозь, а не рвётся о пустоту. */
const LOW = { ...TENTACLE, w: 0, h: 0 };

const [WHOLE, STUMP, SPROUT, HALF] = [0, 1, 2, 3];
const GROW_POSE = [null, 'mon_raid_tent_stump', 'mon_raid_tent_sprout', 'mon_raid_tent_half'];
/** Полуширина залива; ноги головы ниже воды, когда всплыла, и насколько глубже под водой. */
const BAY = 128, SIT = 20, DIVE = 50;
/** Где в петле ноги пленника, над ногами щупальца; быстрее PULL px за кадр не тащит. */
const LOOP = 60, PULL = 16;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const tents = (s) => s.monsters.filter((m) => m.alive && m.kind === 'raid_tent');
/** Целое или наполовину отросшее: его и рубят, оно и держит голову под водой. */
const stands = (t) => t.mem.grow === WHOLE || t.mem.grow === HALF;
const standing = (s) => tents(s).filter(stands);
/** Свободное целое щупальце, ближнее к бойцу w; только что ударившее — отдыхает. */
const freeTent = (s, w) => tents(s).filter((t) => !t.mem.grow && !t.mem.held && !t.mem.wind && t.hitAt !== s.turn.turnNumber)
  .sort((a, b) => dist(a, w) - dist(b, w))[0];

/** Боту: насколько далековато, чтобы попасть. */
const far = (m, x, y) => Math.max(0, Math.hypot(m.x - x, m.y - y) - 420);

/** Кому достанется — по жребию хода: последний в круге иначе ловил бы всё один. */
function shuffled(s, list) {
  const rng = subRng(s.seed >>> 0, 0x74e7 + s.turn.turnNumber);
  return list.map((w) => ({ w, k: rng() })).sort((a, b) => a.k - b.k).map((o) => o.w);
}

/** Залив для головы: ближе к середине карты, но не под ногами у игроков. @returns {number} его x */
function digBay(s) {
  const t = s.terrain, c = Math.round(t.width / 2), water = CFG.WATER_Y;
  let x = 0;
  for (let gap = BAY + 40; !x; gap -= 10) {
    for (let d = 0; d < c - 250 && !x; d += 10) {
      x = [c - d, c + d].find((v) => s.worms.every((w) => Math.abs(w.x - v) >= gap)) ?? 0;
    }
  }
  // До верха суши, но не до островов над ней; берега — покатые
  const land = (i) => { let y = water; while (t.solidAt(i, y - 1)) y--; return y; };
  const low = Math.max(land(x - BAY), land(x + BAY)), mid = water - 60;
  let top = low;
  for (let i = x - BAY; i <= x + BAY; i += 4) top = Math.min(top, land(i));
  s._shapeEarth([
    { rect: [x - BAY, top - 2, BAY * 2, mid - top + 2], cut: true },
    { oval: [x - BAY - 28, low - 130, BAY * 2 + 56, 260], cut: true },
    { oval: [x - BAY, mid - 160, BAY * 2, 320], cut: true },
  ]);
  return x;
}

/** Место для щупальца в шаге от p: просторно и врозь с остальными, но рядом с обрубком — можно. */
function spotBy(s, p, me = null) {
  const rest = tents(s).filter((t) => t !== me);
  let best = null, cost = Infinity;
  for (const q of s._siegeSpots()) {
    const c = Math.abs(dist(q, p) - TENT.reach);
    if (c >= cost || rest.some((t) => dist(t, q) < (t.mem.grow === STUMP ? 50 : 110))
      || s.terrain.solidInRect(q.x - 26, q.y - 108, q.x + 26, q.y - 6)) continue;
    best = q; cost = c;
  }
  return best;
}

/** Новое щупальце: чем больше пати, тем крепче. */
const grow = (s, p) => s.addMonster('raid_tent', p.x, p.y, TENT.hp + TENT.more * (s.match.teams.length - 2));

/** Далеко от бойца — нырнуть и вылезти рядом, а тесно — хоть ближе. @returns {boolean} достаёт ли теперь */
function comeTo(t, w) {
  const near = (p) => dist(p, w) <= TENT.reach + 50 && Math.abs(p.y - w.y) < 60;
  if (!near(t)) {
    const p = spotBy(t.scene, w, t);
    if (p && dist(p, w) < dist(t, w)) { t.x = p.x; t.y = p.y; t.vy = 0; t.scene.fx.dust(p.x, p.y, 8); }
  }
  t.facing = w.x >= t.x ? 1 : -1;
  return near(t);
}

/** Голова на своём месте по высоте: всплыла или под водой. */
function float(m) {
  m.y = CFG.WATER_Y + SIT + (m.mem.open ? 0 : DIVE);
  m.scene.fx.splash(m.x, CFG.WATER_Y, 2.2);
}

/** Щупалец не осталось — голова всплывает. */
function surface(s) {
  const m = s._raidBoss();
  if (m && !m.mem.open && !standing(s).length) {
    m.mem.open = TENT.open;
    float(m);
    s.raidSay('Щупалец нет — голова всплыла! Бейте все', '#8ef0a0', 1800);
  }
  s._raidSync();
}

/** Ростки: по щупальцу на живого и одно сверху, у каждого — рядом; лишних обрубков нет. */
function sprout(s) {
  const alive = s.worms.filter((w) => w.alive), up = alive.filter((w) => s._raidUp(w));
  const old = tents(s), want = Math.min(TENT.max, alive.length + 1);
  for (const t of old.slice(want)) t.vanish();
  for (let i = 0; i < want; i++) {
    const p = spotBy(s, (up.length ? up : alive)[i % (up.length || alive.length)], old[i]);
    const t = old[i] ?? (p && grow(s, p));
    if (!t) continue;
    if (p) { t.x = p.x; t.y = p.y; t.vy = 0; }
    t.mem.grow = SPROUT;
    t.hp = 0;
  }
}

/** Удар по площадке рядом: больно и отбрасывает прочь от щупальца. */
function slamDown(t) {
  const s = t.scene, x = Math.round(t.x + t.facing * TENT.reach), y = Math.round(t.y);
  t.mem.wind = 0;
  t.hitAt = s.turn.turnNumber;
  s.explode(x, y, TENT.slam, null);
  s.fx.sound('quake');
  for (const w of s.worms) {
    if (s._raidUp(w) && !s._raidCage(w) && Math.hypot(w.x - x, w.centerY - y) <= TENT.slam.damageRadius) w.applyImpulse(t.facing * TENT.push, -240);
  }
}

/** Точка крепления картинки: при взгляде вправо она зеркальна; up — поднять над ногами, px. */
function pin(m, up = 0) {
  const at = RAID_ART[m.view.texture?.key];
  if (at) m.view.setOrigin(m.facing > 0 ? 1 - at[0] : at[0], at[1] + up / m.view.displayHeight);
}

/** Подпись и полоску — выше обычного на up, px. */
function lift(m, up) {
  m.label?.setOrigin(0.5, 1 + up / m.label.height);
  m.bar?.setOrigin(0, 0.5 + up / 4);
  m.barBg?.setOrigin(0.5, 0.5 + up / 6);
}

const head = bossBrain('kraken', [['cyc', 4], ['aim', 5], ['rage', 2], ['open', 4]], {
  pose: 'mon_raid_kraken_attack',
  mem: { open: 0 },
  setup(m) {
    const s = m.scene;
    m.x = digBay(s);
    m.y = CFG.WATER_Y + SIT + DIVE;
    m.hp = m.maxHp = Math.round(m.hp * (1 + TENT.head * (s.match.teams.length - 2)));
    for (let i = 0; i < Math.min(TENT.max, s.worms.length + 1); i++) {
      const p = spotBy(s, s.worms[i % s.worms.length]);
      if (p) grow(s, p);
    }
  },
  roundEnd(m) {
    const s = m.scene, { mem } = m;
    for (const t of tents(s)) if (t.mem.wind) slamDown(t);
    if (!mem.open) {
      for (const t of tents(s)) if (t.mem.grow === HALF) { t.mem.grow = WHOLE; t.hp = Math.min(t.maxHp, t.hp + Math.ceil(t.maxHp / 2)); }
      return;
    }
    mem.open -= 1;
    if (mem.open === 1) sprout(s);
    if (mem.open) return;
    for (const t of tents(s)) { t.mem.grow = HALF; t.hp = Math.ceil(t.maxHp / 2); }
    float(m);
    s.raidSay('Щупальца отросли — Кракен нырнул', '#9fd8ff', 1600);
    surface(s);
  },
  specials: {
    grab(m, { helped, free }) {
      const s = m.scene;
      if (!helped || tents(s).some((o) => o.mem.held)) return false;
      // Кого только что отбросило ударом или не достать — того не ловит
      let t = null;
      const w = shuffled(s, free.filter((o) => o.settled)).find((o) => { t = freeTent(s, o); return t && comeTo(t, o); });
      if (!w) return false;
      s._raidGrab(t, w);
      t.mem.let = Math.max(0, t.hp - TENT.base - TENT.grip * s.worms.filter((o) => o !== w && o.alive).length);
      s.fx.sound('splat');
      s.raidSay(`${s._raidName(w.team)} в щупальце — бейте по нему!`, '#ffb15a', 1700);
      return true;
    },
    slam(m, { seats, free }) {
      const s = m.scene;
      let n = 0;
      for (const w of shuffled(s, free).slice(0, seats - 1)) {
        const t = freeTent(s, w);
        if (t && comeTo(t, w)) { t.mem.wind = 1; n++; }
      }
      if (n) s.raidSay('Щупальце замахнулось — уходите или рубите!', '#ff9a6a', 1700);
      return n > 0;
    },
  },
  guard(m) {
    if (m.mem.open) return TENT.soft;
    m.scene._raidOnce(m, 'под водой — рубите щупальца');
    return 0;
  },
  aimable: (m) => m.mem.open > 0,
  rank: (m) => (m.mem.open ? 2 : -1),
  cost: (m, worm, x, y) => (m.mem.open ? far(m, x, y) : 0),
  onDie(m) { for (const t of tents(m.scene)) t.vanish(); },
  look: (m) => (m.mem.open ? 'mon_raid_kraken_weak' : null),
  label: (m) => (m.mem.open ? [`Всплыл — бейте! Кругов: ${m.mem.open}`, '#8ef0a0']
    : [`Под водой · щупалец: ${standing(m.scene).length}`, '#9fd8ff']),
  /** Плавно всплывает и ныряет, для плевка приподнимается; пена — кольцом вокруг. */
  frame(m) {
    const s = m.scene, now = s.time.now;
    if (!m.extras) {
      m.view.setDepth(DEPTH.WATER - 1);
      m.extras = [0, 0.5].map((k) => {
        const o = partImage(s, 'fx_raid_foam', m.x, CFG.WATER_Y, { depth: DEPTH.WATER - DEPTH.WORM + (k ? 1 : -2), scale: 1.2 });
        return o?.setCrop(0, o.height * k, o.width, o.height / 2);
      }).filter(Boolean);
    }
    const spit = !m.mem.open && m.view.texture?.key === 'mon_raid_kraken_attack' ? 34 : 0;
    const want = m.y - spit + Math.sin(now / 800) * 3;
    m.seenY = (m.seenY ?? want) + (want - (m.seenY ?? want)) * 0.1;
    pin(m, m.y - m.seenY);
    for (const o of m.extras) o.setPosition(m.x, CFG.WATER_Y + Math.sin(now / 800 + 1) * 2);
    // Фуражка выше тела: подпись — над ней, а здоровье и так на верхней полосе
    lift(m, 22);
    m.bar?.setVisible(false);
    m.barBg?.setVisible(false);
  },
});

const tent = {
  pack: [['held', 5], ['grow', 4], ['wind', 2], ['let', 128]],
  init(m) { m.mem = { held: 0, grow: WHOLE, wind: 0, let: 0 }; },
  act: () => false,
  aimable: (m, team) => stands(m) && m.mem.held !== team + 1,
  /** Сперва то, что держит друга, потом — ближнее. */
  rank: (m, worm) => (!stands(m) || m.mem.held === worm.team + 1 ? -1 : m.mem.held ? 0 : 1),
  /** Под замахом стоять хуже всего, а друга из щупальца издалека не отбить. */
  cost(m, worm, x, y) {
    if (m.mem.held && m.mem.held !== worm.team + 1) return far(m, x, y);
    return m.mem.wind && Math.hypot(m.x + m.facing * TENT.reach - x, m.y - y) < TENT.slam.damageRadius + 14 ? 500 : 0;
  },
  hurt(m, amount, src) {
    const { mem, scene: s } = m;
    if (!src?.owner || !stands(m)) return 0;
    // Пленник сам не вырвется — только ослабит хватку; остался один — вырвется
    const dmg = mem.held !== src.owner.team + 1 ? s._raidHit(m, amount, src, 1)
      : s._raidAlone() ? amount : Math.min(1, m.hp - mem.let - 1);
    if (mem.held && m.hp - dmg <= mem.let) s._raidLetGo(m);
    if (dmg < m.hp) return dmg;
    s.fx.damageNumber(m.x, m.centerY - 10, m.hp);
    s.fx.sound('splat');
    m.hp = 0;
    mem.grow = STUMP;
    mem.wind = 0;
    surface(s);
    return 0;
  },
  /** Щупальце могло осесть в воронку: пленника — туда, где есть место. */
  release(m) {
    const w = m.scene._raidPrisoner(m);
    for (let i = 0; i < 150 && !w.bodyClear(w.x, w.y); i++) w.y -= 1;
    m.mem.let = 0;
  },
  /** Тащит к петле, а не переносит рывком. */
  holdAt(m) {
    const w = m.scene._raidPrisoner(m), dx = m.x - w.x, dy = m.y - LOOP - w.y;
    const k = Math.min(1, PULL / Math.max(1, Math.hypot(dx, dy)));
    return { x: w.x + dx * k, y: w.y + dy * k };
  },
  /** Упало в воду вместе с землёй: пленника — на берег. */
  onDie(m) {
    const s = m.scene, w = s._raidPrisoner(m), p = w && s._raidShore(w);
    if (p) { s._raidUncaged(m); w.x = p.x; w.y = w.fallStartY = p.y; }
    m.mem.held = 0;
    surface(s);
  },
  tint: () => null,
  sync(m) {
    const { held, grow, wind } = m.mem;
    m.showPose(held ? 'mon_raid_tent_grab' : wind ? 'mon_raid_tent_wind'
      : GROW_POSE[grow] ?? (m.hp < m.maxHp / 2 ? 'mon_raid_tent_sore' : null), null);
    if (m.seenWind && !wind && !grow) m._pose('mon_raid_tent_slam', 700);
    if (grow === STUMP && m.seenGrow === WHOLE) dropTip(m);
    m.seenWind = wind;
    m.seenGrow = grow;
    if (held) partLabel(m, 'Душит! Бейте — отпустит', '#ffb15a');
    else if (wind) partLabel(m, 'Ударит в конце круга', '#ff9a6a');
    else partLabel(m, grow === HALF ? 'отрастает' : '', '#c69cff');
  },
  frame(m) {
    const s = m.scene, now = s.time.now, { held, wind } = m.mem, up = stands(m);
    if (!m.extras) {
      m.coil = partImage(s, 'mon_raid_tent_coil', 0, 0, { depth: 1, scale: 0.7 });
      m.warn = animSprite(s, 'anim_warn', 0, 0, { size: 72 });
      if (m.warn) s.rig.world(m.warn.setOrigin(0.5, 0.85).setDepth(DEPTH.FX));
      m.extras = [m.coil, m.warn].filter(Boolean);
    }
    m.def = up ? TENTACLE : LOW;
    // На новом месте растёт из земли, раненое — дёргается
    if (m.seenX !== m.x) { m.seenX = m.x; m.rise = 0; }
    m.rise = Math.min(1, m.rise + 0.05);
    if (m.hp < m.seenHp && up && !held && !wind) m._pose('mon_raid_tent_hurt', 350);
    m.seenHp = m.hp;
    m.view.setScale(1 / RAID_PX, (0.2 + 0.8 * Math.sin((m.rise * Math.PI) / 2)) / RAID_PX);
    m.view.setRotation(!up || held ? 0 : wind ? Math.sin(now / 70) * 0.02 : Math.sin(now / 700 + m.x) * 0.035);
    pin(m);
    lift(m, held ? 24 : 0);        // над головой пленника — его здоровье
    m.bar?.setVisible(up);
    m.barBg?.setVisible(up);
    m.coil?.setVisible(Boolean(held)).setPosition(m.x, m.y - LOOP - 9).setScale((0.7 + Math.sin(now / 180) * 0.03) / RAID_PX);
    m.warn?.setVisible(Boolean(wind)).setPosition(m.x + m.facing * TENT.reach, m.y + 6);
  },
};

/** Срубленный кончик отлетает и тает. */
function dropTip(m) {
  const o = partImage(m.scene, 'fx_raid_tip', m.x, m.y - 80, { depth: 1 });
  if (!o) return;
  m.scene.tweens.add({ targets: o, x: m.x + m.facing * 70, angle: m.facing * 220, duration: 700 });
  m.scene.tweens.add({ targets: o, y: m.y - 8, duration: 700, ease: 'Back.easeIn' });
  m.scene.tweens.add({ targets: o, alpha: 0, delay: 700, duration: 500, onComplete: () => o.destroy() });
}

export const KRAKEN = {
  kinds: {
    // size — для поваленной позы (Monster._fallView)
    raid_kraken: {
      boss: true, fixed: true, hp: 240, w: 170, h: 185, scale: 1.15, image: 'mon_raid_kraken', size: 260, name: 'Кракен', brain: 'raid_kraken',
      down: 'mon_raid_kraken_down', fallback: 'mon_boss', tint: 0xb060c8,
    },
    raid_tent: TENTACLE,
  },
  brains: { raid_kraken: head, raid_tent: tent },
};
