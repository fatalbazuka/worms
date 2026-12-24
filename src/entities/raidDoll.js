/**
 * Матрёна — разборный босс «Пати на босса» (raidKit.js, собирает raidBosses.js).
 *
 * Приём — две половинки. raid_doll (босс) — низ, raid_doll_top (часть) — верх,
 * здоровье у каждой своё. Разбитая не исчезает, а стоит треснутой: разбили и
 * вторую в тот же круг — кукла раскрывается, внутри следующая; не успели — к
 * новому кругу срастётся (DOLLS.heal). Взрыв ранит ту половину, в которую
 * попал, соседнюю — слегка и насмерть не может: одним снарядом обе не взять.
 *
 * Ступень — mem.stage: 0 — красная, 1 — синяя, 2 — маленькая золотая целиком:
 * верха больше нет, босс — она сама, и каждый круг перепрыгивает на другой
 * остров (mem.hop — летит). Победа — когда разбита она.
 *
 * Экспорт DOLL {kinds, brains}; числа — core/raid.js DOLLS, снаряды — RAID_SHOTS.doll и spoon.
 * Подводные камни:
 *   • hp босса — только его половина (или малютка), всё вместе — bar;
 *   • тело малютки меньше: def меняет sync — по mem.stage, у всех одинаково;
 *   • верх сам не ходит: каждый кадр встаёт на срез низа (frame).
 */
import { DOLLS, SPECIAL_NAMES, RAID_BOSSES, raidBossHp } from '../core/raid.js';
import { subRng } from '../core/rng.js';
import { RAID_SHOTS } from '../weapons/raidShots.js';
import { bossBrain, partImage, partLabel, throwAt } from './raidKit.js';

/** Срез: насколько он выше ног — верх перекрывает тёмное нутро низа. */
const SEAM = 51;
const BIG = {
  boss: true, hp: 300, w: 108, h: SEAM, image: 'mon_raid_doll_bot', size: 83, name: 'Матрёна', color: 0xd9402a, brain: 'raid_doll',
};
const SMALL = { ...BIG, w: 42, h: 64, image: 'mon_raid_doll3', down: 'mon_raid_doll3_down', size: 88 };
/** Картинки по ступеням: верх, низ, осколки. */
const ART = [['mon_raid_doll_top', 'mon_raid_doll_bot', 'fx_raid_shell'], ['mon_raid_doll2_top', 'mon_raid_doll2_bot', 'fx_raid_shell2']];

const topOf = (s) => s.monsters.find((m) => m.alive && m.kind === 'raid_doll_top') ?? null;
/** Здоровье всей куклы: две ступени по две половины и малютка. */
const total = (s) => Math.round(raidBossHp('doll', s.match.teams.length) * (1 + DOLLS.crowd * Math.max(0, s.match.teams.length - 2)));
const halfHp = (s) => Math.round(total(s) * DOLLS.half);
const smallHp = (s) => total(s) - 4 * halfHp(s);

/** Бросок: у большой куклы — от головы верха, позой верха; малютка между делом кидает ложку. */
function toss(m, t, weapon = m.mem.stage < 2 ? RAID_SHOTS.doll : RAID_SHOTS.spoon) {
  const who = topOf(m.scene) ?? m;
  throwAt(who, t, weapon, `${m.mem.stage < 2 ? ART[m.mem.stage][0] : 'mon_raid_doll3'}_attack`);
  m.facing = who.facing;
}

/** Множитель удара по половине m: взрыв на чужой стороне среза её почти не достаёт. */
function share(m, src) {
  const s = m.scene, boss = s._raidBoss(), top = topOf(s);
  if (!top) return 1;
  if (m.mem.broke) return 0;
  const cut = boss.crackAt, same = cut && cut.x === src.x && cut.y === src.y;
  // Вторая половина уже разбита — эта открыта вся, но не тому же снаряду
  if ((m === top ? boss : top).mem.broke) return same ? DOLLS.splash : 1;
  return (src.y < top.y) === (m === top) ? 1 : DOLLS.splash;
}

/** Удар по половине или малютке: до нуля половину доводит только прямой — она трескается и ждёт вторую. */
function hurt(m, amount, src) {
  const s = m.scene, k = src?.owner ? share(m, src) : 0;
  if (!k) return 0;
  const dmg = s._raidHit(m, amount, src, k), boss = s._raidBoss(), top = topOf(s);
  if (!top || dmg < m.hp) return dmg;
  if (k < 1) return m.hp - 1;
  s.fx.damageNumber(m.x, m.centerY - 10, m.hp);
  s.fx.explosion(m.x, m.centerY, 34);
  m.hp = 0;
  m.mem.broke = 1;
  boss.crackAt = { x: src.x, y: src.y };
  if (boss.mem.broke && top.mem.broke) unfold(boss, top);
  else s.raidSay(brokenText(boss), '#ffb15a', 1700);
  s._raidSync();
  return 0;
}

const brokenText = (boss) => (boss.mem.broke ? 'Низ разбит — добейте верх за этот круг!' : 'Верх разбит — добейте низ за этот круг!');

/** Обе половины разбиты за круг: внутри — следующая. */
function unfold(m, top) {
  const s = m.scene;
  s.fx.explosion(m.x, m.y - SEAM, 60);
  m.mem.stage += 1;
  m.mem.broke = top.mem.broke = 0;
  if (m.mem.stage < 2) {
    m.hp = top.hp = m.maxHp;
    s.raidSay('Матрёна раскрылась — внутри ещё одна!', '#8ef0a0', 1800);
  } else {
    top.vanish();
    m.hp = m.maxHp = smallHp(s);
    s.raidSay('Последняя, самая маленькая! Она убегает', '#8ef0a0', 1800);
  }
}

/** Малютка прыгает на другой остров: место — от зерна, подальше от себя и бойцов. */
function hop(m) {
  const s = m.scene, t = s.terrain;
  const off = (o, r) => (p) => Math.hypot(o.x - p.x, o.y - p.y) > r;
  const spots = s._siegeSpots().filter((p) => off(m, DOLLS.hop)(p) && !t.solidInRect(p.x - 24, p.y - 72, p.x + 24, p.y - 6)
    && s.worms.every((w) => !w.alive || off(w, 130)(p)));
  if (!spots.length) return;
  const p = spots[Math.floor(subRng(s.seed >>> 0, 0xd011 + s.turn.turnNumber)() * spots.length)];
  // Сперва бросает, потом прыгает: t — с задержкой
  m.flight = { x: m.x, y: m.y, tx: p.x, ty: p.y, t: -0.5 };
  m.mem.hop = 1;
  m.busy = true;
}

/** Поза босса: низ своей ступени, целый или треснутый, — или малютка. */
function look(m) {
  const { stage, broke, hop: air } = m.mem;
  if (stage === 2) return `mon_raid_doll3${air ? '_attack' : m.hp < m.maxHp * DOLLS.scared ? '_scared' : ''}`;
  return ART[stage][1] + (broke ? '_crack' : '');
}

/** Верх — по памяти босса и своей. Подпись всей куклы — у него: над ногами она легла бы на лицо. */
function drawTop(m) {
  const top = topOf(m.scene), { stage, broke, cyc } = m.mem;
  if (!top || stage === 2) return;
  top.showPose(ART[stage][0] + (top.mem.broke ? '_crack' : ''), null);
  if (broke || top.mem.broke) partLabel(top, brokenText(m), '#ffb15a');
  else partLabel(top, `Дальше: ${SPECIAL_NAMES[RAID_BOSSES.doll.special[cyc]]}`);
}

/** Раскрылась: верх кувырком прочь, осколки в стороны. */
function burst(m, [head, , shell]) {
  const s = m.scene, y = m.y - SEAM;
  const lid = partImage(s, `${head}_down`, m.x, y, { depth: 2 });
  const bits = partImage(s, shell, m.x, y, { depth: 2, scale: 0.8 });
  const side = m.facing > 0 ? -1 : 1;
  if (lid) {
    s.tweens.add({ targets: lid, x: m.x + side * 170, angle: side * 220, duration: 1100 });
    s.tweens.add({ targets: lid, y: y - 130, duration: 420, ease: 'Quad.easeOut', yoyo: true, hold: 60 });
    s.tweens.add({ targets: lid, alpha: 0, delay: 800, duration: 300, onComplete: () => lid.destroy() });
  }
  if (bits) s.tweens.add({ targets: bits, scale: bits.scale * 2.1, y: y - 20, alpha: 0, duration: 900, ease: 'Quad.easeOut', onComplete: () => bits.destroy() });
}

/**
 * Очередь цели для бота: добить вторую; слабую — ломать, если друзья, кому ещё
 * ходить в этом круге, успеют и другую; иначе ту, что здоровее, — чтобы обе
 * дошли до края вместе, а не срастались.
 */
function rank(m) {
  const s = m.scene, boss = s._raidBoss(), top = topOf(s);
  if (!top) return 1;
  if (m.mem.broke) return -1;
  const other = m === top ? boss : top;
  if (other.mem.broke) return 0;
  const left = s.worms.filter((w) => s._raidUp(w) && w.team > s.turn.currentTeam).length;
  const ripe = Math.min(m.hp, other.hp) < DOLLS.weak && (s._raidAlone() || Math.max(m.hp, other.hp) < DOLLS.weak * left);
  return (ripe ? m.hp <= other.hp : m.hp >= other.hp) ? 1 : 2;
}

const aimable = (m) => !m.mem.broke;

const base = bossBrain('doll', [['cyc', 2], ['aim', 5], ['rage', 2], ['stage', 3], ['broke', 2], ['hop', 2]], {
  mem: { stage: 0, broke: 0, hop: 0 },
  setup(m) {
    const s = m.scene;
    m.hp = m.maxHp = halfHp(s);
    s.addMonster('raid_doll_top', m.x, m.y - SEAM, m.hp);
  },
  bar(m) {
    const s = m.scene, { stage } = m.mem;
    const inside = stage < 2 ? (1 - stage) * 2 * halfHp(s) + smallHp(s) : 0;
    return { hp: m.hp + (topOf(s)?.hp ?? 0) + inside, max: total(s) };
  },
  look,
  color: () => 0xffffff,                // расписная: ярость её не перекрашивает
  label: (m) => (m.mem.stage < 2 ? ['', '#ffe27a'] : null),
  aimable,
  rank,
  shoot: (m, t) => toss(m, t),
  /** Круг прошёл: разбита одна — срослась; малютка — прыгает. Одиночке ждать некого: трещина остаётся. */
  roundEnd(m) {
    const s = m.scene, top = topOf(s);
    if (!top) { hop(m); return; }
    if (m.mem.broke === top.mem.broke || s._raidAlone()) return;
    const half = m.mem.broke ? m : top;
    half.mem.broke = 0;
    half.hp = Math.round(half.maxHp * DOLLS.heal);
    s.fx.healGlow?.(half.x, half.centerY);
    s.raidSay('Срослась! Верх и низ разбейте за один круг', '#ff9a9a', 1800);
  },
  specials: {
    /** Веером вокруг цели, втроём и больше — вокруг двоих: кто стоит кучкой, достанется всем. */
    eggs(m, { seats, free }) {
      for (const w of free.slice(0, seats > 2 ? 2 : 1)) {
        for (const dx of [-80, 0, 80]) toss(m, { x: w.x + dx, centerY: w.centerY }, RAID_SHOTS.doll);
      }
      return true;
    },
  },
  /** Прыжок малютки — у того, кто ведёт ход; зритель видит его записью. */
  move(m, dt) {
    if (!m.mem.hop) return false;
    const f = m.flight;
    if (f && (f.t += dt) < DOLLS.air) {
      const k = Math.max(0, f.t) / DOLLS.air;
      if (k) m.facing = f.tx > f.x ? 1 : -1;
      m.x = f.x + (f.tx - f.x) * k;
      m.y = f.y + (f.ty - f.y) * k - Math.sin(Math.PI * k) * 170;
      return true;
    }
    if (f) { m.x = f.tx; m.y = f.ty; }
    m.flight = null; m.vy = 0;
    m.mem.hop = 0;
    m.busy = false;
    m.scene.fx.dust?.(m.x, m.y);
    m.scene._raidSync();
    return false;
  },
});

export const DOLL = {
  kinds: {
    raid_doll: BIG,
    // Верх: стоит на срезе низа, удары по нему идут в связку
    raid_doll_top: {
      part: true, still: true, fixed: true, hp: 60, w: 88, h: 92, image: 'mon_raid_doll_top', size: 96, name: 'Матрёна', color: 0xd9402a,
      brain: 'raid_doll_top',
    },
  },
  brains: {
    raid_doll: {
      ...base,
      hurt,
      sync(m) {
        const { stage } = m.mem;
        if (stage > (m.shown ?? stage)) burst(m, ART[m.shown]);
        m.shown = stage;
        m.def = stage < 2 ? BIG : SMALL;
        base.sync(m);
        drawTop(m);
      },
    },
    raid_doll_top: {
      pack: [['broke', 2]],
      init(m) { m.mem = { broke: 0 }; },
      act: () => false,
      aimable,
      rank,
      hurt,
      frame(m) {
        const b = m.scene._raidBoss();
        if (b) { m.x = b.x; m.y = b.y - SEAM; m.facing = b.facing; }
      },
      sync(m) { const b = m.scene._raidBoss(); if (b) drawTop(b); },
    },
  },
};
