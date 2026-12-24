/**
 * Дракон — разборный босс «Пати на босса» (raidKit.js): туловище raid_dragon,
 * голова raid_dragon_head и два крыла raid_dragon_wing. Числа — core/raid.js
 * DRAKE, огненный шар — weapons/raidShots.js.
 *
 * Два приёма по очереди, между ними — хотя бы один обычный круг:
 *   breath — набрал воздуха и весь круг молчит. Двое разных попали в голову —
 *            пламя рвётся внутри: большой урон, рубин треснул (open). Не успели
 *            — сжигает половину карты, в которую смотрит: цел тот, кто за
 *            укрытием или на другой стороне. Кого достанет — видно весь круг;
 *   fly    — взлетел, снизу его почти не ранить. Порвали оба крыла за один круг
 *            — падает, рубин треснул. Порвали одно — к концу круга заживёт.
 *            Через DRAKE.air кругов садится сам.
 * Остался один живой — хватит одного попадания и одного крыла.
 *
 * Экспорт: DRAGON {kinds, brains} — собирает raidBosses.js; зовут их Monster и
 * scenes/game/raid.js по договору из шапки raidKit.js.
 *
 * Память: у туловища breath — вдохнул, gag — кто уже попал в пасть (по биту на
 * команду), open — сколько кругов рубин открыт (считая этот), air — сколько ещё
 * в воздухе; у крыла far — дальнее, torn — порвано. Куда дохнёт — это facing.
 *
 * Подводные камни: здоровье одно, у туловища; голова своё не тратит, а передаёт
 * удар ему, и от одного взрыва в счёт идёт больший из двух. Крылья на земле
 * сложены: их размер — ноль, снаряд летит сквозь. Части ставит на место frame —
 * по туловищу, у всех одинаково; в нём же виды тела (def): в воздухе — fixed, а
 * на земле его роняет обычная физика (упал, осела земля). idle, burnAt, blast и
 * busy живут внутри хода у ведущего, seen* — только вид: в снимок не едут.
 */
import { CFG, DEPTH } from '../config.js';
import { animSprite, has } from '../core/assets.js';
import { RAID_ART, RAID_PX } from '../core/raidArt.js';
import { DRAKE, RAID_BOSSES, SPECIAL_NAMES, bossMul } from '../core/raid.js';
import { RAID_SHOTS } from '../weapons/raidShots.js';
import { aimShot, bossBrain, partImage, partLabel, throwAt } from './raidKit.js';

const BODY = {
  boss: true, hp: 330, w: 140, h: 142, image: 'mon_raid_dragon', size: 220, name: 'Дракон', brain: 'raid_dragon',
  down: 'mon_raid_dragon_down', fallback: 'mon_boss', tint: 0xff6a4a,
};
const AIRBORNE = { ...BODY, fixed: true };
const HEAD = {
  part: true, still: true, fixed: true, hp: 100, w: 100, h: 96, image: 'mon_raid_dragon_head', size: 122, name: 'Дракон',
  brain: 'raid_dragon_head', color: 0xd9302a,
};
const WING = {
  part: true, still: true, fixed: true, hp: 40, w: 92, h: 100, image: 'mon_raid_wing', size: 120, name: 'Крыло',
  brain: 'raid_dragon_wing', color: 0xff8a2a,
};
const FOLDED = { ...WING, w: 0, h: 0 };

/**
 * Где что, если он смотрит влево, от ног туловища: ноги части [x, y] и сустав
 * [x, y, поворот]. Крылья в воздухе — в разные стороны, чтобы не рвать оба разом.
 */
const NECK = [-16, -136], MOUTH = [-50, -166];
const HEAD_AT = [2, -138];
const WINGS = [
  { at: [90, -90], open: [30, -104, 0], fold: [30, -100, 0.14], scale: 1, tint: null, depth: 0.4 },
  { at: [-92, -92], open: [-34, -112, 0], fold: [34, -116, -0.3], scale: 0.9, tint: 0xa894a8, depth: -0.6 },
];

const headOf = (s) => s.monsters.find((m) => m.alive && m.kind === 'raid_dragon_head') ?? null;
const wingsOf = (s) => s.monsters.filter((m) => m.alive && m.kind === 'raid_dragon_wing');
const wingAt = (m) => WINGS[m.mem.far];
/** Точка [x, y] из таблиц выше — на карте, с учётом взгляда. */
const spot = (m, [x, y]) => ({ x: m.x - m.facing * x, y: m.y + y });
/** Сколько разных игроков нужно на приём. */
const need = (s) => (s._raidAlone() ? 1 : 2);
const gagged = (m) => [0, 1, 2, 3].filter((t) => (m.mem.gag >> t) & 1).length;
const inGag = (m, w) => Boolean((m.mem.gag >> w.team) & 1);

/** Достанет ли пламя точку: с той стороны, куда смотрит, и не за землёй. */
function burns(m, x, y) {
  if ((x - m.x) * m.facing <= 0) return false;
  const p = spot(m, MOUTH);
  return !m.scene.terrain.raycast(p.x, p.y, x, y).hit;
}

/** Где сидеть: на земле ближе к середине, не у игроков; над ним — место для головы, крыльев и взлёта. */
function perch(m) {
  const s = m.scene, t = s.terrain, c = t.width / 2;
  const at = (p) => Math.abs(p.x - c) + Math.abs(p.y - CFG.WATER_Y * DRAKE.sit);
  const list = s._siegeSpots().filter((q) => [-56, 56].every((d) => t.solidInRow(q.x + d - 4, q.x + d + 4, q.y + 16))
    && s.worms.every((w) => Math.hypot(w.x - q.x, w.y - q.y) > 170));
  const p = list.length ? list.reduce((a, b) => (at(b) < at(a) ? b : a)) : m;
  m.x = p.x; m.y = p.y;
  s._shapeEarth([
    { rect: [p.x - 86, p.y - 150, 172, 150], cut: true },
    { oval: [p.x - 160, p.y - 420, 320, 380], cut: true },
  ]);
}

/** Упёрся в остров (провалился, взлетает) — прожигает себе место: воронка — в журнале хода. */
function room(m, lift = 0) {
  const s = m.scene;
  for (let up = 100; up <= 200 + lift; up += 100) {
    if (s.terrain.solidInRect(m.x - 56, m.y - up - 60, m.x + 56, m.y - up + 60)) {
      s.explode(m.x, m.y - up, { radius: 80, damageRadius: 1, damage: 0, knockback: 0, shake: 0.01, fx: 'fire' }, null);
    }
  }
}

/** Пасть заткнули: пламя рвётся внутри. */
function choke(m, src) {
  const s = m.scene, h = headOf(s);
  m.mem.breath = 0; m.mem.gag = 0;
  s.fx.explosion(h.x, h.centerY, 60, 'fire');
  m.damage(Math.round(m.maxHp * DRAKE.choke), src);
  m.blast = null;
  if (!m.alive) return;
  m.mem.open = DRAKE.open;
  s.raidSay('Подавился пламенем! Рубин треснул — бейте', '#8ef0a0', 1900);
}

/** Не заткнули: горит вся половина, кроме укрытых; на земле остаётся огонь. */
function burn(m) {
  const s = m.scene;
  m.mem.breath = 0; m.mem.gag = 0;
  m.burnAt = s.turn.turnNumber;
  s.raidSay('Не успели — пламя!', '#ff7a5a', 1500);
  s.fx.sound('meteor');
  s.rig.shake(500, 0.012);
  const hit = Math.round(DRAKE.burn * bossMul(s.raid.round, m.mem.rage));
  for (const w of s.worms) {
    if (!s._raidUp(w) || !burns(m, w.x, w.centerY)) continue;
    s.fx.flare(w.x, w.y - 6, 'burn', 1);
    s._raidEnv(w, hit, 'пламя');
  }
  let last = m.x, n = 0;
  for (const p of s._siegeSpots()) {
    if (n === 6 || Math.abs(p.x - last) < 150 || !burns(m, p.x, p.y - 8) || s.worms.some((w) => w.alive && Math.hypot(w.x - p.x, w.y - p.y) < 60)) continue;
    s.addFire(p.x, p.y, { r: 16, turns: s.match.teams.length, damage: DRAKE.ember });
    last = p.x; n++;
  }
}

/** Рваное крыло заживает; надорванное — нет: в следующий круг его проще добить. */
function mend(w) {
  const s = w.scene;
  w.mem.torn = 0; w.hp = w.maxHp;
  if (s._raidBoss().mem.air > 1) s.raidSay('Крыло зажило — рвите оба за один круг', '#ff9a9a', 1700);
}

function takeOff(m) {
  const s = m.scene;
  for (const w of wingsOf(s)) w.hp = w.maxHp;
  room(m, DRAKE.lift);
  m.mem.air = DRAKE.air;
  m.vy = -Math.sqrt(2 * CFG.GRAVITY * DRAKE.lift);
  m.busy = true;
  s.fx.sound('gust');
  s.fx.dust(m.x, m.y, 14);
}

/** Вниз — обычной физикой; ход ждёт, пока сядет (drawBody). */
function comeDown(m) {
  m.mem.air = 0;
  m.busy = true;
}

const nextSpecial = (m) => `Дальше: ${SPECIAL_NAMES[RAID_BOSSES.dragon.special[m.mem.cyc]]}`;

const body = bossBrain('dragon', [['cyc', 2], ['aim', 5], ['rage', 2], ['breath', 2], ['gag', 16], ['open', 3], ['air', 3]], {
  mem: { breath: 0, gag: 0, open: 0, air: 0 },
  setup(m) {
    const s = m.scene, extra = s.match.teams.length - 2;
    perch(m);
    m.hp = m.maxHp = Math.round(m.hp * DRAKE.crowd[extra]);
    s.addMonster('raid_dragon_head', m.x, m.y);
    for (const far of [0, 1]) s.addMonster('raid_dragon_wing', m.x, m.y, DRAKE.wing + DRAKE.more * extra).mem.far = far;
  },
  roundEnd(m) {
    const s = m.scene, { mem } = m;
    room(m);
    if (mem.open) mem.open -= 1;
    // Приём только что кончился — круг передышки
    m.idle = !mem.breath && !mem.air && !mem.open;
    if (!mem.open) for (const w of wingsOf(s)) if (w.mem.torn) mend(w);
    if (mem.breath) { burn(m); return; }
    if (!mem.air) return;
    mem.air -= 1;
    if (!mem.air) { comeDown(m); s.raidSay('Дракон устал и сел', '#9fd8ff', 1300); }
  },
  specials: {
    /** Дохнёт туда, где больше народу. */
    breath(m, { free, target }) {
      if (!m.idle) return false;
      const s = m.scene, side = free.reduce((n, w) => n + Math.sign(w.x - m.x), 0) || target.x - m.x;
      m.facing = side > 0 ? 1 : -1;
      m.mem.breath = 1; m.mem.gag = 0;
      s.fx.sound('gust');
      s.raidSay(side > 0 ? 'Дракон вдохнул — сожжёт всё справа! Бейте в пасть' : 'Дракон вдохнул — сожжёт всё слева! Бейте в пасть', '#ffb15a', 2100);
      return true;
    },
    fly(m) {
      if (!m.idle) return false;
      takeOff(m);
      m.scene.raidSay('Дракон взлетел! Порвите оба крыла за круг', '#9fd8ff', 1900);
      return true;
    },
  },
  /** Пока держит вдох — молчит. До обидчика не доплюнуть — в того, до кого выйдет. */
  shoot(m, foe) {
    const s = m.scene, h = headOf(s);
    if (m.mem.breath || m.burnAt === s.turn.turnNumber) return;
    const t = [foe, ...s.worms.filter((w) => s._raidUp(w))].find((w) => aimShot(h, w)?.miss < 50) ?? foe;
    throwAt(h, t, RAID_SHOTS.dragon, 'mon_raid_dragon_head_attack');
    m.facing = h.facing;
  },
  aimable: (m) => !m.mem.air && !m.mem.breath,
  /** Боту: в воздухе — крылья, при вдохе — сперва пасть. */
  rank: (m, worm) => (m.mem.air || (m.mem.breath && !inGag(m, worm)) ? -1 : 2),
  cost: (m, worm, x, y) => (m.mem.breath && burns(m, x, y - 16) ? 150 + Math.abs(x - m.x) * 0.5 : 0),
  onDie(m) { for (const o of [headOf(m.scene), ...wingsOf(m.scene)]) o?.vanish(); },
  look: (m) => (m.mem.breath ? 'mon_raid_dragon_charge' : m.mem.open ? 'mon_raid_dragon_weak' : null),
  color: () => 0xffffff,
  label: () => ['', '#ffe27a'],          // подпись — над головой
  frame: drawBody,
  fall: drawFallen,
});

/** Удар по туловищу: одним взрывом с головой — считается больший. */
function hurt(m, amount, src) {
  if (!src?.owner) return 0;
  const { mem, scene: s } = m;
  m.blast = { x: src.x, y: src.y, amount };
  if (mem.air) s._raidOnce(m, 'в воздухе — рвите крылья');
  return s._raidHit(m, amount, src, mem.air ? DRAKE.high : mem.open ? DRAKE.soft : 1);
}

const head = {
  pack: [],
  init(m) { m.mem = {}; },
  act: () => false,
  aimable: (m) => !m.scene._raidBoss()?.mem.air,
  rank(m, worm) {
    const b = m.scene._raidBoss();
    return !b || b.mem.air ? -1 : b.mem.breath && !inGag(b, worm) ? 0 : 2;
  },
  hurt(m, amount, src) {
    const s = m.scene, b = s._raidBoss();
    if (!src?.owner || !b) return 0;
    const seen = b.blast?.x === src.x && b.blast.y === src.y ? b.blast.amount : 0;
    b.damage(amount - seen, src);
    b.blast = null;
    if (!b.alive || !b.mem.breath || inGag(b, src.owner)) return 0;
    b.mem.gag |= 1 << src.owner.team;
    if (gagged(b) >= need(s)) choke(b, src);
    else s.fx.callout(m.x, m.top - 84, 'В пасть! Теперь — друг', '#ffd166', 28);
    s._raidSync();
    return 0;
  },
  tint: () => null,
  sync() {},
  frame: drawHead,
};

const wing = {
  pack: [['far', 2], ['torn', 2]],
  init(m) { m.mem = { far: 0, torn: 0 }; },
  act: () => false,
  aimable: (m) => m.def === WING && !m.mem.torn,
  /** Рвать одно под конец круга без толку — заживёт: пока второе цело, бот бьёт то, что целее. */
  rank(m) {
    const s = m.scene, o = wingsOf(s).find((w) => w !== m);
    if (m.def !== WING || m.mem.torn) return -1;
    if (o.mem.torn || s._raidAlone() || m.hp >= o.hp) return 1;
    return o.hp > DRAKE.weak || !s.worms.some((w) => s._raidUp(w) && w.team > s.turn.currentTeam) ? -1 : 1;
  },
  hurt(m, amount, src) {
    const s = m.scene, b = s._raidBoss();
    if (!src?.owner || !b?.mem.air || m.mem.torn) return 0;
    const dmg = s._raidHit(m, amount, src);
    if (dmg < m.hp) return dmg;
    s.fx.damageNumber(m.x, m.centerY - 10, m.hp);
    s.fx.sound('splat');
    m.hp = 0;
    m.mem.torn = 1;
    if (wingsOf(s).filter((w) => w.mem.torn).length < need(s)) {
      s.fx.callout(m.x, m.top - 20, 'Порвано! Теперь — второе', '#ffd166', 28);
      return 0;
    }
    comeDown(b);
    b.mem.open = DRAKE.open;
    s.raidSay('Крылья порваны — рухнул! Рубин треснул — бейте', '#8ef0a0', 1900);
    s._raidSync();
    return 0;
  },
  tint: (m) => wingAt(m).tint,
  sync() {},
  frame: drawWing,
};

// ---------------------------------------------------------------- вид

/** Высота парения: качается весь, вместе с частями. */
const bob = (b) => (b.def === AIRBORNE ? Math.sin(b.scene.time.now / 420) * 5 : 0);

/**
 * Повесить картинку суставом (RAID_ART) в точку p, повернув на r. at — ноги
 * чудища: туда его картинку ставит Monster._sync, разницу берёт начало отсчёта.
 */
function hang(v, right, p, r = 0, at = p) {
  const pin = RAID_ART[v?.texture?.key];
  if (!pin) return;
  const x = Math.round(at.x), y = Math.round(at.y), dx = p.x - x, dy = p.y - y, c = Math.cos(r), n = Math.sin(r);
  v.setFlipX(right).setRotation(r).setPosition(x, y).setOrigin(
    (right ? 1 - pin[0] : pin[0]) - (dx * c + dy * n) / v.displayWidth, pin[1] - (dy * c - dx * n) / v.displayHeight);
}

/** Сустав из таблиц — на карте, с парением. */
function joint(b, [x, y]) { const p = spot(b, [x, y]); p.y += bob(b); return p; }
const hideBar = (m) => { m.bar?.setVisible(false); m.barBg?.setVisible(false); };

/** Украшения: [картинка, она же в воздухе, сустав, размер, слой, краска]; когти выпускает и на вдохе. */
const EXTRAS = [
  ['mon_raid_tail', 'mon_raid_tail_up', [52, -34], 1, -0.5, null],
  ['mon_raid_paw', 'mon_raid_paw_claw', [-26, -84], 0.8, -0.4, 0xa894a8],
  ['mon_raid_leg', 'mon_raid_leg_up', [24, 2], 0.8, -0.3, 0xa894a8],
  ['mon_raid_leg', 'mon_raid_leg_up', [-14, 4], 1, 0.2, null],
  ['mon_raid_paw', 'mon_raid_paw_claw', [0, -72], 1, 0.5, null],
];

function drawBody(m) {
  const s = m.scene, { mem } = m, now = s.time.now, right = m.facing > 0;
  if (!m.extras) {
    m.limbs = EXTRAS.map(([key, , , scale, depth, tint]) => {
      const o = partImage(s, key, m.x, m.y, { depth, scale });
      if (tint) o?.setTint(tint);
      return o;
    });
    m.zone = s.rig.world(s.add.rectangle(0, 0, 10, CFG.WATER_Y, 0xff5a1f).setOrigin(0).setDepth(DEPTH.TERRAIN + 1));
    m.warns = s.worms.map(() => animSprite(s, 'anim_warn', 0, 0, { size: 72 })).filter(Boolean)
      .map((o) => s.rig.world(o.setOrigin(0.5, 0.85).setDepth(DEPTH.FX)));
    m.extras = [...m.limbs, m.zone, ...m.warns].filter(Boolean);
    hideBar(m);
  }
  // Взлетел до верха — повис; сел или уже на земле — ход свободен
  m.def = mem.air && m.vy >= 0 ? AIRBORNE : BODY;
  if (m.busy && (mem.air ? m.vy >= 0 : s.terrain.solidInRow(m.x - 6, m.x + 6, m.y + 1))) {
    m.busy = false;
    m.vy = 0;
    if (!mem.air) { s.fx.sound('quake'); s.fx.dust(m.x, m.y, 16); s.rig.shake(300, 0.01); }
  }
  const puff = mem.breath ? 0.03 * Math.sin(now / 110) + 0.03 : 0.008 * Math.sin(now / 500);
  m.view.setScale((1 + puff) / RAID_PX, (1 - puff / 2) / RAID_PX);
  hang(m.view, right, joint(m, [0, -6]), 0, m);
  m.limbs.forEach((o, i) => {
    if (!o) return;
    const [low, high, at] = EXTRAS[i], key = mem.air || (mem.breath && low === 'mon_raid_paw') ? high : low;
    if (o.texture.key !== key && has(s, key)) o.setTexture(key);
    hang(o, right, joint(m, at), (right ? -1 : 1) * Math.sin(now / 620 + i) * (i ? 0.05 : 0.1));
  });
  // Что сгорит: половина карты и каждый, кого видно из пасти
  m.zone.setVisible(Boolean(mem.breath)).setX(right ? m.x : 0).setSize(right ? s.terrain.width - m.x : m.x, CFG.WATER_Y)
    .setAlpha(0.27 + 0.08 * Math.sin(now / 260));
  m.warns.forEach((o, i) => {
    const w = s.worms[i], on = Boolean(mem.breath) && s._raidUp(w) && burns(m, w.x, w.centerY);
    o.setVisible(on).setPosition(w.x, w.y + 6);
  });
  if (m.seenBreath && !mem.breath) { if (mem.open) shards(m); else flames(m); }
  if (m.seenAir && !mem.air && mem.open) shards(m);
  m.seenBreath = mem.breath;
  m.seenAir = mem.air;
}

/** Часть — на своём месте при туловище: и ноги (по ним попадают), и картинка. */
function follow(m, b, at, pin, pose, r, facing = b.facing) {
  const p = spot(b, at), right = facing > 0;
  m.x = p.x; m.y = p.y;
  m.facing = facing;
  if (m.imageKey !== pose) m.showPose(pose, m.brain.tint(m));
  hang(m.view, right, joint(b, pin), right ? -r : r, m);
}

function drawHead(m) {
  const s = m.scene, b = s._raidBoss(), now = s.time.now;
  if (!b) return;
  const { breath, open, air, rage } = b.mem;
  if (!m.dressed) { m.dressed = true; m.view.setDepth(DEPTH.WORM + 0.3); hideBar(m); }
  follow(m, b, HEAD_AT, NECK, breath ? 'mon_raid_dragon_head_attack' : open ? 'mon_raid_dragon_head_weak' : 'mon_raid_dragon_head',
    breath ? Math.sin(now / 90) * 0.03 : Math.sin(now / 700) * 0.04);
  if (breath) partLabel(m, `Вдохнул! Заткните пасть: ${gagged(b)}/${need(s)}`, '#ffb15a');
  else if (air) partLabel(m, `В воздухе! Порвите крылья: ${wingsOf(s).filter((w) => w.mem.torn).length}/${need(s)}`, '#9fd8ff');
  else if (open) partLabel(m, 'Рубин треснул — бейте!', '#8ef0a0');
  else partLabel(m, nextSpecial(b), rage ? '#ff9a6a' : '#ffe27a');
  m.label?.setOrigin(0.5, 1 + 20 / m.label.height);      // выше рогов
}

function drawWing(m) {
  const s = m.scene, b = s._raidBoss(), now = s.time.now;
  if (!b) return;
  const { torn } = m.mem, w = wingAt(m), air = b.mem.air > 0;
  if (!m.dressed) { m.dressed = true; m.view.setDepth(DEPTH.WORM + w.depth); }
  m.def = air ? WING : FOLDED;
  // Дальнее в воздухе раскрыто вперёд, а сложено — назад, за туловище
  const beat = Math.sin(now / 130 + m.mem.far * 0.4), pin = air ? w.open : w.fold;
  const pose = torn ? 'mon_raid_wing_torn' : !air ? 'mon_raid_wing_fold' : beat > 0 ? 'mon_raid_wing_up' : 'mon_raid_wing';
  follow(m, b, w.at, pin, pose, pin[2] + (torn ? 0.25 : air ? -beat * 0.16 : Math.sin(now / 700) * 0.03), air && m.mem.far ? -b.facing : b.facing);
  m.view.setScale(w.scale / RAID_PX);
  m.bar?.setVisible(air && !torn);
  m.barBg?.setVisible(air && !torn);
}

/** Пламя из пасти веером на всю половину. */
function flames(m) {
  const s = m.scene, p = joint(m, MOUTH), right = m.facing > 0;
  const far = right ? s.terrain.width - m.x : m.x;
  for (let i = 0; i < 26; i++) {
    const o = partImage(s, 'shot_raid_flame', p.x, p.y, { depth: DEPTH.FX - DEPTH.WORM, scale: 0.6 });
    if (!o) return;
    const a = -0.18 + ((i * 5) % 13) / 13 * 1.0;       // от «чуть вверх» до «круто вниз»
    o.setFlipX(right).setRotation(right ? a : -a).setAlpha(0);
    s.tweens.add({ targets: o, alpha: { from: 1, to: 0 }, x: p.x + m.facing * Math.cos(a) * far, y: p.y + Math.sin(a) * far, scale: 3 / RAID_PX,
      delay: i * 28, duration: 750, ease: 'Quad.easeOut', onComplete: () => o.destroy() });
  }
}

/** Рубин треснул: осколки в стороны. */
function shards(m) {
  const s = m.scene, p = joint(m, [-42, -92]);
  const o = partImage(s, 'fx_raid_gem', p.x, p.y, { depth: 2, scale: 0.4 });
  if (o) s.tweens.add({ targets: o, scale: 1.6 / RAID_PX, angle: 40, alpha: 0, duration: 900, ease: 'Quad.easeOut', onComplete: () => o.destroy() });
}

/** Повержен — и в воздухе тоже: туловище на землю (Monster._fallView), голова скатывается рядом. */
function drawFallen(m) {
  const s = m.scene, from = spot(m, NECK), dir = m.facing;
  for (let i = 0; i < 400 && !s.terrain.solidInRow(m.x - 6, m.x + 6, m.y + 1) && m.y < CFG.WATER_Y; i++) m.y += 1;
  const o = partImage(s, 'mon_raid_dragon_head_down', from.x, from.y, { depth: 1 });
  if (!o) return;
  hang(o, dir > 0, from);
  s.tweens.add({ targets: o, x: m.x + dir * 104, angle: dir * 14, duration: 650 });
  s.tweens.add({ targets: o, y: m.y - 4, duration: 650, ease: 'Bounce.easeOut' });
  s.tweens.add({ targets: o, alpha: 0, delay: 2600, duration: 900, onComplete: () => o.destroy() });
}

export const DRAGON = {
  kinds: { raid_dragon: BODY, raid_dragon_head: HEAD, raid_dragon_wing: WING },
  brains: { raid_dragon: { ...body, hurt }, raid_dragon_head: head, raid_dragon_wing: wing },
};
