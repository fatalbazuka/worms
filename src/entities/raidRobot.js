/**
 * Железный Смайл — босс «Пати на босса» (raidKit.js). Стоит под щитом; щит
 * снимают две кнопки (raid_button) по разные стороны карты: на обеих в одном
 * круге должны побывать РАЗНЫЕ игроки. Ненажатая к концу круга переезжает.
 *
 * Экспорт: ROBOT {kinds, brains} — собирает raidBosses.js. Память: off — сколько
 * концов круга щит ещё выключен (0 — включён), у кнопки by — кто нажал, команда + 1.
 * Арсенал: каждый ход — новый ствол из ROBOT_GUNS (weapons/raidShots.js); какой
 * следующий — в памяти (gun), в руке и в подписи: видно, от чего прятаться. В
 * конце круга по очереди дроны, метки и залп — каждому игроку из своего ствола.
 * Щит и кнопка — ui/bossFx.js gadget: зелёная — нажата. Нажимает step — он идёт
 * только у того, кто ведёт ход. Остался один живой — нажатые кнопки не отжимаются.
 */
import { subRng } from '../core/rng.js';
import { RAID_BOSSES, SPECIAL_NAMES } from '../core/raid.js';
import { ROBOT_GUNS } from '../weapons/raidShots.js';
import { CFG, DEPTH } from '../config.js';
import { walkAndJump } from '../ai/raid.js';
import { has, fitScale } from '../core/assets.js';
import { bossBrain, partImage, partLabel, throwAt } from './raidKit.js';
import { gadget } from '../ui/bossFx.js';

/** Сколько концов круга босс без щита (вдвоём — дольше: выстрелов в круге меньше) и сколько урона проходит сквозь него. */
const OFF = 2;
const THROUGH = 0.15;
/** Дальше стольких шагов от бойца кнопку не ставим, px. */
const WALK = 340;

const buttons = (s) => s.monsters.filter((b) => b.alive && b.kind === 'raid_button');

/** По кнопке в левую и правую часть карты: лучше — куда кто-то дойдёт ногами, иначе — ровное место поближе. */
function placeButtons(m) {
  const s = m.scene, w = s.terrain.width;
  const rng = subRng(s.seed >>> 0, 0xb077 + s.raid.round);
  const mates = s.worms.filter((o) => o.alive);
  const all = s._raidSpots();
  const flat = (p) => [-40, -20, 20, 40].every((d) => all.some((q) => q.x === p.x + d && Math.abs(q.y - p.y) <= 22));
  const onFoot = (o) => walkAndJump(o, WALK).filter((p) => Math.abs(p.x - o.x) > 90 && p.y < CFG.WATER_Y - 20);
  const climb = (p) => Math.min(...mates.map((o) => Math.hypot(o.x - p.x, o.y - p.y) + 2 * Math.max(0, o.y - p.y)));
  const spots = [...mates.flatMap(onFoot).map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), v: rng() * 300 })),
    ...all.filter(flat).map((p) => ({ ...p, v: 300 + climb(p) + rng() * 200 }))];
  for (const here of [(p) => p.x < w * 0.42, (p) => p.x > w * 0.58]) {
    const side = spots.filter(here);
    // Нажатая осталась на месте — или земли с этой стороны уже нет
    if (!side.length || buttons(s).some(here)) continue;
    const p = side.reduce((a, b) => (b.v < a.v ? b : a));
    s.addMonster('raid_button', p.x, p.y);
  }
}

/** Щит лопнул: осколки разлетаются от босса. Только вид — Math.random можно. */
function shatter(m) {
  const s = m.scene;
  if (s.fastForward) return;
  if (has(s, 'fx_raid_shield_burst')) {
    const b = partImage(s, 'fx_raid_shield_burst', m.x, m.centerY, { depth: 2 });
    s.tweens.add({ targets: b, scale: b.scaleX * 1.35, alpha: 0, ease: 'Quad.out', duration: 420, onComplete: () => b.destroy() });
  }
  for (let i = 0; i < 14; i++) {
    const a = i / 14 * Math.PI * 2, far = 150 + Math.random() * 90;
    const o = gadget(s, i % 2 && has(s, 'fx_raid_shard2') ? 'fx_raid_shard2' : 'fx_raid_shard', m.x + Math.cos(a) * 90, m.centerY + Math.sin(a) * 90, { depth: 2 }).setAngle(Math.random() * 360);
    s.tweens.add({ targets: o, x: m.x + Math.cos(a) * far, y: m.centerY + Math.sin(a) * far + 70, angle: o.angle + 260, alpha: 0,
      ease: 'Quad.out', duration: 750, onComplete: () => o.destroy() });
  }
}

function pressed(m) {
  const s = m.scene;
  const boss = s._raidBoss();
  s.fx.sound('select');
  s._raidSync();
  if (!boss || buttons(s).some((b) => !b.mem.by)) return;
  for (const b of buttons(s)) b.vanish();
  boss.mem.off = OFF + (s.match.teams.length < 3 ? 1 : 0);
  s.fx.explosion(boss.x, boss.centerY, 40);
  s.raidSay('Щит снят вдвоём — бейте все!', '#8ef0a0', 1700);
  s._raidSync();
}

/** Какую кнопку жать бойцу: ту, что далека от друга, раз вторая достанется ему. */
function myButton(s, worm) {
  const all = buttons(s);
  const mine = all.find((b) => b.mem.by === worm.team + 1);
  if (mine && !s._raidAlone()) return mine;
  const mates = s.worms.filter((o) => o !== worm && s._raidUp(o));
  const far = (o, b) => Math.hypot(o.x - b.x, o.y - b.y);
  const price = (b) => far(worm, b) - (mates.length ? Math.min(...mates.map((o) => far(o, b))) : 0);
  return all.filter((b) => !b.mem.by).sort((a, b) => price(a) - price(b))[0] ?? null;
}

/** Ствол на показ номер n: колода от зерна, перемешанная заново, когда кончилась. */
function gunAt(s, n) {
  const size = ROBOT_GUNS.length, rng = subRng(s.seed >>> 0, 0x6a11 + Math.floor(n / size));
  const deck = ROBOT_GUNS.map((_, i) => i);
  for (let i = size - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  return deck[n % size];
}

/** Следующий ствол — не тот, что только что стрелял (стык двух колод). */
function nextGun(m) {
  const s = m.scene, n = s.turn.turnNumber;
  const g = gunAt(s, n);
  m.mem.gun = g === m.mem.gun ? gunAt(s, n + 1) : g;
}

/** Выстрел из ствола по цели; не долетает навесом — валит сверху. */
function fire(m, t, gun) {
  const { shot, sky = 0, fan = 1, step = 0 } = gun;
  const s = m.scene, half = (Math.max(sky, fan) - 1) / 2;
  const at = (i) => Math.max(20, Math.min(s.terrain.width - 20, Math.round(t.x + (i - half) * step)));
  if (sky) {
    m.facing = t.x >= m.x ? 1 : -1;
    m._pose('mon_robot_attack', 650);
    for (let i = 0; i < sky; i++) s._raidStrike({ x: at(i), y: Math.round(t.y) }, shot);
    return;
  }
  for (let i = 0; i < fan; i++) throwAt(m, { x: at(i), centerY: t.centerY }, shot, 'mon_robot_attack');
}

export const ROBOT = {
  kinds: {
    raid_robot: {
      boss: true, hp: 390, w: 110, h: 140, image: 'mon_robot', size: 160, name: 'Железный Смайл', brain: 'raid_robot',
      down: 'mon_robot_down', fallback: 'mon_boss', tint: 0xb8c4d8,
    },
    raid_button: { still: true, hp: 1, w: 46, h: 12, image: 'raid_button', name: 'Кнопка', brain: 'raid_button', color: 0xff5a4a },
  },

  brains: {
    raid_robot: bossBrain('robot', [['cyc', 4], ['aim', 5], ['rage', 2], ['off', OFF + 2], ['gun', ROBOT_GUNS.length]], {
      pose: 'mon_robot_attack',
      mem: { off: 0, gun: 0 },
      setup(m) { m.mem.gun = gunAt(m.scene, 0); placeButtons(m); },
      shoot(m, t) {
        const gun = ROBOT_GUNS[m.mem.gun];
        fire(m, t, gun);
        m.scene.fx.callout(m.x, m.top - 60, gun.shot.name, '#ffd166', 28);
        nextGun(m);
      },
      specials: {
        /** Залп: каждому (не больше трёх) — из своего ствола. */
        salvo(m, { free }) {
          m.scene.raidSay('Залп из всех стволов!', '#ff9a6a', 1500);
          free.slice(0, 3).forEach((w, i) => fire(m, w, ROBOT_GUNS[(m.mem.gun + i * 3) % ROBOT_GUNS.length]));
          nextGun(m);
          return true;
        },
      },
      roundEnd(m) {
        const s = m.scene;
        if (m.mem.off) m.mem.off -= 1;
        if (m.mem.off) return;
        // Никто не успел — кнопка переезжает поближе к кому-нибудь; нажатую держит тот, кто на ней стоит
        for (const b of buttons(s)) if (!b.mem.by) b.vanish();
        placeButtons(m);
        if (!s._raidAlone()) for (const b of buttons(s)) b.mem.by = 0;
      },
      guard(m) {
        if (m.mem.off) return 1;
        m.shieldHit = m.scene.time.now;
        m.scene._raidOnce(m, 'щит! жмите кнопки');
        return THROUGH;
      },
      aimable: (m) => m.mem.off > 0,
      rank: (m) => (m.mem.off ? 2 : 4),
      look: (m) => (m.mem.rage ? 'mon_robot_rage' : null),
      label(m) {
        const next = `В руках: ${ROBOT_GUNS[m.mem.gun].shot.name} · в конце круга: ${SPECIAL_NAMES[RAID_BOSSES.robot.special[m.mem.cyc]]}`;
        return m.mem.off ? [`Без щита — бейте все!\n${next}`, '#8ef0a0']
          : [`Щит · кнопки: ${buttons(m.scene).filter((b) => b.mem.by).length}/2\n${next}`, '#9fd8ff'];
      },
      cost(m, worm, x, y) {
        const b = m.mem.off ? null : myButton(m.scene, worm);
        const d = b ? Math.hypot(b.x - x, b.y - y) : 0;
        return d < 16 ? 0 : 40 + d * 0.4;
      },
      frame(m) {
        const now = m.scene.time.now, off = m.mem.off > 0;
        const key = buttons(m.scene).some((b) => b.mem.by) ? 'fx_raid_shield_crack' : 'fx_raid_shield';
        const o = gadget(m.scene, key, m.x, m.centerY, { depth: 2, obj: m.extras?.[0] });
        // Ствол в руке: тот, из которого он выстрелит следующим
        const { hand } = ROBOT_GUNS[m.mem.gun], side = m.facing > 0 ? 1 : -1;
        const arm = m.extras?.[1] ?? m.scene.rig.world(m.scene.add.image(0, 0, hand).setDepth(DEPTH.WORM + 1));
        if (has(m.scene, hand)) {
          if (arm.texture.key !== hand || !m.armK) { arm.setTexture(hand); m.armK = fitScale(m.scene, hand, 88); }
          arm.setScale(m.armK).setFlipX(side < 0).setPosition(m.x + side * 66, m.centerY + 14 + Math.sin(now / 380) * 2);
        }
        arm.setVisible(has(m.scene, hand));
        m.extras = [o, arm];
        // Попали по щиту — вздрогнул и вспыхнул
        const hit = Math.max(0, 1 - (now - (m.shieldHit ?? -1e9)) / 260);
        o.setVisible(!off)
          .setScale(o.scaleX * (1 + Math.sin(now / 300) * 0.015 + hit * 0.07)).setAlpha(0.86 + Math.sin(now / 420) * 0.08 + hit * 0.14);
        if (off && m.shieldOff === false) shatter(m);
        m.shieldOff = off;
      },
    }),

    raid_button: {
      pack: [['by', 5]],
      init(m) { m.mem = { by: 0 }; },
      act: () => false,
      step(m) {
        if (m.mem.by) return;
        const s = m.scene;
        const w = s.worms.find((o) => s._raidUp(o) && !s._raidCage(o) && Math.abs(o.x - m.x) < 26 && Math.abs(o.y - m.y) < 26);
        if (!w) return;
        if (!s._raidAlone() && buttons(s).some((b) => b.mem.by === w.team + 1)) { s._raidOnce(m, 'вторую — другой игрок'); return; }
        m.mem.by = w.team + 1;
        pressed(m);
      },
      hurt: () => 0,
      aimable: () => false,
      rank: () => -1,
      sync: (m) => partLabel(m, m.mem.by ? 'держи!' : 'встань сюда', m.mem.by ? '#8ef0a0' : '#ffe27a'),
      frame(m) {
        m.view.setVisible(false);
        const key = m.mem.by ? 'mon_raid_button_down' : 'mon_raid_button';
        m.extras = [gadget(m.scene, key, m.x, m.y + 4, { depth: -1, obj: m.extras?.[0] })];
      },
    },
  },
};
