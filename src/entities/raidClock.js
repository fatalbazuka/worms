/**
 * Злые Ходики — разборный босс «Пати на босса» (raidKit.js, собирает raidBosses.js).
 *
 * Приём — стрелка выбирает жертву. mem.hand — команда бойца + 1, на него
 * показывает стрелка; в конце круга часы бьют полночь: урон CLOCKS.hit поровну
 * на всех, кто стоит рядом с ним (лежащие не в счёт). Попал по часам —
 * стрелка уходит к следующему на ногах, но не больше раза за ход: дробовик и
 * осколки её не прокручивают. Пробили — тоже идёт дальше сама. Первый круг
 * часы только заводятся (hand 0): есть время собраться.
 *
 * Порядок в конце круга: полночь (mem.bong — крыша подпрыгнула), через
 * CLOCKS.after секунд кукушка роняет будильник и улетает домой, потом — новая
 * кукушка или клетка. Всё это время m.busy держит ход; ведёт step.
 *
 * Кукушка (raid_cuckoo) висит над бойцом mem.prey и после каждого хода летит за
 * ним. Пока её не сбили, дверцы открыты (mem.open): часам больнее ×CLOCKS.open.
 * Сбитая (mem.fell) падает и лежит до конца хода.
 *
 * Экспорт CLOCK {kinds, brains}; числа — core/raid.js CLOCKS, снаряды — RAID_SHOTS.clock и bell.
 * Подводные камни: угол стрелки, взмах гирь и крыльев — только вид, у каждого свои;
 * стрелку вешаем за кольцо, а не за точку из RAID_ART (там низ картинки).
 */
import { CLOCKS, SPECIAL_NAMES, RAID_BOSSES } from '../core/raid.js';
import { subRng } from '../core/rng.js';
import { RAID_SHOTS } from '../weapons/raidShots.js';
import { Projectile } from './Projectile.js';
import { bossBrain, partImage, partLabel } from './raidKit.js';

/** Часы рисуем чуть мельче листа. Отступы вверх от ног, px: циферблат, дверцы, карниз. */
const K = 0.9;
const DIAL = 63 * K, DOOR = 108 * K, EAVE = { x: 62 * K, y: 92 * K };
const SPEED = 420;      // кукушка, px/с

/** На кого показывает стрелка. */
const victim = (m) => m.scene.worms.find((w) => w.alive && w.team === m.mem.hand - 1) ?? null;
const birdOf = (s) => s.monsters.find((b) => b.alive && b.kind === 'raid_cuckoo' && !b.mem.fell) ?? null;

/** Сколько бойцов в пати сверх двоих. */
const crowd = (s) => Math.max(0, s.match.teams.length - 2);

/** Стрелка — на следующего на ногах по кругу; больше некому — остаётся. */
function turnHand(m) {
  const s = m.scene, n = s.match.teams.length;
  for (let i = 0; i < n; i++) {
    const team = (m.mem.hand + i) % n;
    if (!s._raidUp(s.worms.find((w) => w.team === team))) continue;
    m.mem.hand = team + 1;
    s._raidSync();
    return;
  }
}

/** Кому и по сколько достанется, если полночь — сейчас. */
function midnight(m) {
  const s = m.scene, up = s.worms.filter((w) => s._raidUp(w)), w = victim(m);
  const who = up.includes(w) ? up.filter((x) => Math.hypot(x.x - w.x, x.y - w.y) <= CLOCKS.near) : [];
  const hit = (CLOCKS.hit + CLOCKS.more * crowd(s)) * (up.length > 1 ? 1 : CLOCKS.alone);
  return { who, each: Math.ceil(hit / Math.max(1, who.length)), mates: up.length > 1 };
}

function strike(m) {
  const s = m.scene, { who, each } = midnight(m);
  m.mem.bong = 1;
  m.busy = true;
  m.after = CLOCKS.after;
  s.fx.sound('clang');
  s.rig.shake(260, 0.01);
  s.fx.callout(m.x, m.top - 84, 'БОМ!', '#ffd166', 40);
  if (!m.mem.hand) s.raidSay('Часы завелись — стрелка выбирает жертву', '#ffe27a', 1100);
  if (who.length) {
    s.raidSay(who.length > 1 ? `Полночь! Удар разделили на ${who.length}` : 'Полночь! Весь удар — одному', who.length > 1 ? '#8ef0a0' : '#ff9a9a', 1100);
  }
  for (const w of who) {
    s.fx.flare(w.x, w.y, 'strike', 1);
    s._raidEnv(w, each, 'полночь');
  }
}

// ------------------------------------------------------------ кукушка

function flyTo(b, x, y) {
  b.facing = x > b.x ? 1 : -1;
  b.flight = { x: b.x, y: b.y, tx: x, ty: y, t: 0, dur: Math.max(0.3, Math.hypot(x - b.x, y - b.y) / SPEED) };
  b.busy = true;
}

/** Над добычей, под ближним потолком; добычу сбили — над другим. */
function follow(b) {
  const s = b.scene, up = s.worms.filter((w) => s._raidUp(w));
  const w = up.find((o) => o.team === b.mem.prey - 1) ?? up[0];
  if (!w) return;
  b.mem.prey = w.team + 1;
  let h = 70;
  while (h < CLOCKS.hover && !s.terrain.solidInRect(w.x - 24, w.y - h - 56, w.x + 24, w.y - h)) h += 10;
  if (Math.hypot(w.x - b.x, w.y - h - b.y) > 8) flyTo(b, w.x, w.y - h);
}

/** Уронила будильник — и домой, в дверцы. */
function drop(b, m) {
  const s = b.scene;
  s.projectiles.push(new Projectile(s, b.x, b.y + 22, 0, 60, RAID_SHOTS.bell, null));
  s.fx.sound('whistle');
  b.mem.home = 1;
  flyTo(b, m.x, m.y - DOOR);
}

const CUCKOO = {
  pack: [['prey', 5], ['home', 2], ['fell', 2]],
  init(b) { b.mem = { prey: 0, home: 0, fell: 0 }; },
  /** После каждого хода — следом за добычей; сбитая к концу хода исчезает. */
  act(b) {
    if (b.mem.fell) b.vanish(); else follow(b);
    return b.busy;
  },
  step(b, dt) {
    if (b.mem.fell) return false;       // сбита: падает как все
    const f = b.flight;
    if (!f) return true;
    f.t += dt;
    const k = Math.min(1, f.t / f.dur);
    b.x = f.x + (f.tx - f.x) * k;
    b.y = f.y + (f.ty - f.y) * k - Math.sin(Math.PI * k) * 30;
    if (k < 1) return true;
    b.flight = null;
    b.busy = false;
    if (!b.mem.home) return true;
    b.vanish();
    shut(b.scene);
    return true;
  },
  hurt(b, amount, src) {
    if (!src?.owner || b.mem.fell) return 0;
    const s = b.scene, dmg = s._raidHit(b, amount, src, 1);
    if (dmg < b.hp) return dmg;
    s.fx.damageNumber(b.x, b.centerY - 10, b.hp);
    s.raidSay('Кукушка сбита — время вспять!', '#8ef0a0', 1500);
    for (const w of s.worms) {
      if (!s._raidUp(w)) continue;
      w.heal(CLOCKS.heal);
      s.fx.pickup(w.x, w.y - 46, `+${CLOCKS.heal} здоровья`, '#8ef0a0');
    }
    b.hp = 0;
    b.mem.fell = 1;
    b.flight = null;
    b.busy = false;
    shut(s);
    return 0;
  },
  aimable: (b) => !b.mem.fell,
  rank: (b) => (b.mem.fell ? -1 : 1),
  sync(b) {
    partLabel(b, b.mem.fell || b.mem.home ? '' : 'Сбейте!', '#ffb15a');
    this.frame(b);
    if (!b.mem.fell || b.plucked) return;
    b.plucked = true;
    b.showPose('mon_raid_cuckoo_down', null);
    const f = partImage(b.scene, 'fx_raid_feathers', b.x, b.centerY, { depth: 2, scale: 0.6 });
    if (f) b.scene.tweens.add({ targets: f, scale: f.scale * 1.7, y: f.y - 24, alpha: 0, duration: 900, onComplete: () => f.destroy() });
  },
  /** Машет крыльями — по своим часам: _pose не трогает постоянную позу. */
  frame(b) {
    const { fell, home } = b.mem, now = b.scene.time.now;
    if (!fell && !(now < b.flapAt)) { b.flapAt = now + 520; b._pose('mon_raid_cuckoo_attack', 260); }
    b.extras ??= [partImage(b.scene, 'shot_raid_bell', b.x, b.y, { depth: 0.1, scale: 0.55 })].filter(Boolean);
    for (const egg of b.extras) egg.setVisible(!fell && !home).setPosition(b.x, b.y + 12);
  },
};

/** Кукушки больше нет — дверцы закрылись. */
function shut(s) {
  const m = s._raidBoss();
  if (m) m.mem.open = 0;
  s._raidSync();
}

// ------------------------------------------------------------ часы

/** Стрелка и гири на цепях: по памяти и времени, ничего не решая. */
function draw(m) {
  const s = m.scene, part = (key, o) => partImage(s, key, m.x, m.y, { scale: K, ...o });
  if (!m.extras) {
    m.hand = part('mon_raid_hand', { depth: 0.1, scale: 0.72 })?.setOrigin(0.555, 0.877);
    m.chains = [-1, 1].map((side) => [
      ...[0, 1, 2].map((i) => [part('fx_raid_chain', { depth: -0.2, scale: 0.7 }), 7 + i * 12]),
      [part('mon_raid_weight', { depth: -0.1, scale: 0.62 })?.setOrigin(0.5, 0.04), 38],
    ].filter(([o]) => o).map(([o, len]) => ({ o, len, side })));
    m.extras = [m.hand, ...m.chains.flat().map((c) => c.o)].filter(Boolean);
  }
  const t = s.time.now / 1000;
  for (const { o, len, side } of m.chains.flat()) {
    const a = Math.sin(t * 2.4 + side) * (m.mem.bong ? 0.3 : 0.09);
    o.setPosition(m.x + side * EAVE.x - Math.sin(a) * len, m.y - EAVE.y + Math.cos(a) * len).setRotation(a);
  }
  if (!m.hand) return;
  const w = victim(m);      // первый круг — ни на кого: стоит на двенадцати
  const want = w ? Math.atan2(w.centerY - (m.y - DIAL), w.x - m.x) + Math.PI / 2 : 0;
  const now = m.handAt ?? want, turn = Math.atan2(Math.sin(want - now), Math.cos(want - now));
  m.handAt = now + turn * 0.12;
  m.hand.setPosition(m.x, m.y - DIAL).setRotation(m.handAt);
}

const base = bossBrain('clock', [['cyc', 3], ['aim', 5], ['rage', 2], ['hand', 5], ['bong', 2], ['open', 2]], {
  pose: 'mon_raid_clock_attack',
  mem: { hand: 0, bong: 0, open: 0 },
  setup(m) {
    m.hp = m.maxHp = Math.round(m.maxHp * (1 + CLOCKS.crowd * crowd(m.scene)));
  },
  /** Попали по часам — стрелка пошла дальше: раз за ход. */
  guard(m) {
    const s = m.scene, n = s.turn.turnNumber;
    if (m.mem.hand && m.turned !== n) {
      const was = m.mem.hand;
      m.turned = n;
      turnHand(m);
      if (m.mem.hand !== was) s.fx.callout(m.x, m.top - 84, 'Стрелка сдвинулась!', '#ffe27a', 26);
      s.fx.sound('spring');
    }
    return m.mem.open ? CLOCKS.open : 1;
  },
  /** Конец круга по частям (см. шапку) и присмотр за стрелкой: показывает только на стоящего. */
  step(m, dt) {
    const s = m.scene;
    if (!m.mem.bong) {
      if (m.mem.hand && !s._raidUp(victim(m))) turnHand(m);
      return false;
    }
    m.after = (m.after ?? 0) - dt;
    const b = birdOf(s);
    if (m.after > 0 || b?.busy) return false;
    if (b) { drop(b, m); return false; }
    m.mem.bong = 0;
    m.busy = false;
    // Кто первый — от зерна, дальше по кругу
    if (!m.mem.hand) m.mem.hand = 1 + Math.floor(subRng(s.seed >>> 0, 0xc10c + s.turn.turnNumber)() * s.match.teams.length);
    turnHand(m);
    base.special(m);
    s._raidSync();
    return false;
  },
  specials: {
    rest: () => true,
    cuckoo(m, { target }) {
      const s = m.scene, b = s.addMonster('raid_cuckoo', m.x, m.y - DOOR);
      b.mem.prey = target.team + 1;
      m.mem.open = 1;
      follow(b);
      s.fx.sound('boing');
      s.raidSay('Кукушка несёт будильник — сбейте её!', '#ffb15a', 1700);
      return true;
    },
  },
  onDie(m) { for (const b of m.scene.monsters) if (b.alive && b.kind === 'raid_cuckoo') b.vanish(); },
  look: (m) => (m.mem.bong ? 'mon_raid_clock_attack' : m.mem.open ? 'mon_raid_clock_open' : null),
  label(m) {
    const { hand, open, cyc } = m.mem;
    return [`${hand ? `Жертва: ${m.scene._raidName(hand - 1)}` : 'Часы заводятся'}\n${
      open ? `Открыты: урон ×${CLOCKS.open}` : `Дальше: ${SPECIAL_NAMES[RAID_BOSSES.clock.special[cyc]]}`}`, open ? '#8ef0a0' : '#ffe27a'];
  },
  frame: draw,
  /** Над жертвой: сколько ей достанется, если всё останется как есть. */
  sign(m) {
    if (m.mem.bong) return null;
    const { who, each, mates } = midnight(m);
    if (!who.length) return null;
    const alone = who.length < 2;
    return {
      team: m.mem.hand - 1, r: CLOCKS.near, color: alone ? '#ff9a7a' : '#8ef0a0',
      text: alone ? `ПОЛНОЧЬ: удар ${each}${mates ? ' · друзья, встаньте рядом' : ''}` : `ПОЛНОЧЬ: удар на ${who.length} — по ${each}`,
    };
  },
  /** Стрелка на том, кому одному не выжить, — сперва перевести её, потом кукушка. */
  rank(m) {
    const { who, each } = midnight(m);
    return who.some((w) => w.health <= each) ? 0.5 : 2;
  },
  /**
   * К тому, на кого показывает стрелка; ему самому и остальным — держаться
   * вместе: она пойдёт по кругу. И всем — к часам: издали их не достать.
   */
  cost(m, me, x, y) {
    const s = m.scene;
    let sum = 0, n = 0;
    for (const w of s.worms) {
      if (w === me || !s._raidUp(w)) continue;
      const k = w.team === m.mem.hand - 1 ? 2 : 1;
      sum += k * Math.max(0, Math.hypot(w.x - x, w.y - y) - CLOCKS.near + 20);
      n += k;
    }
    return (n ? (sum / n) * 0.6 : 0) + Math.max(0, Math.hypot(m.x - x, m.y - y) - 450) * 0.2;
  },
});

export const CLOCK = {
  kinds: {
    raid_clock: {
      boss: true, hp: 300, w: 104, h: 146, image: 'mon_raid_clock', down: 'mon_raid_clock_down', scale: K,
      size: 208,        // рост поваленного: Monster._fallView берёт 0.82
      name: 'Злые Ходики', color: 0xb0602a, brain: 'raid_clock',
    },
    raid_cuckoo: { still: true, hp: CLOCKS.bird, w: 46, h: 42, image: 'mon_raid_cuckoo', scale: 0.85, size: 46, name: 'Кукушка', color: 0x6a7aa8, brain: 'raid_cuckoo' },
  },
  brains: {
    raid_clock: { ...base, special: strike },
    raid_cuckoo: CUCKOO,
  },
};
