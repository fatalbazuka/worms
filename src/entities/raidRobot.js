/**
 * Железный Смайл — босс «Пати на босса» (raidKit.js). Стоит под щитом; щит
 * снимают две кнопки (raid_button) по разные стороны карты: на обеих в одном
 * круге должны побывать РАЗНЫЕ игроки. Ненажатая к концу круга переезжает.
 *
 * Экспорт: ROBOT {kinds, brains} — собирает raidBosses.js. Память: off — сколько
 * концов круга щит ещё выключен (0 — включён), у кнопки by — кто нажал, команда + 1.
 * Кнопка — фигурами, без картинок: зелёная — нажата. Нажимает step — он идёт
 * только у того, кто ведёт ход. Остался один живой — нажатые кнопки не отжимаются.
 */
import { subRng } from '../core/rng.js';
import { CFG, DEPTH } from '../config.js';
import { walkAndJump } from '../ai/raid.js';
import { bossBrain, partLabel } from './raidKit.js';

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
  const all = s._siegeSpots();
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

export const ROBOT = {
  kinds: {
    raid_robot: {
      boss: true, hp: 390, w: 110, h: 140, image: 'mon_robot', size: 160, name: 'Железный Смайл', brain: 'raid_robot',
      down: 'mon_robot_down', fallback: 'mon_boss', tint: 0xb8c4d8,
    },
    raid_button: { still: true, hp: 1, w: 46, h: 12, image: 'raid_button', name: 'Кнопка', brain: 'raid_button', color: 0xff5a4a },
  },

  brains: {
    raid_robot: bossBrain('robot', [['cyc', 4], ['aim', 5], ['rage', 2], ['off', OFF + 2]], {
      pose: 'mon_robot_attack',
      mem: { off: 0 },
      setup: placeButtons,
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
        m.scene._raidOnce(m, 'щит! жмите кнопки');
        return THROUGH;
      },
      aimable: (m) => m.mem.off > 0,
      rank: (m) => (m.mem.off ? 2 : 4),
      look: (m) => (m.mem.rage ? 'mon_robot_rage' : null),
      label: (m) => (m.mem.off ? ['Без щита — бейте все!', '#8ef0a0']
        : [`Щит · кнопки: ${buttons(m.scene).filter((b) => b.mem.by).length}/2`, '#9fd8ff']),
      cost(m, worm, x, y) {
        const b = m.mem.off ? null : myButton(m.scene, worm);
        const d = b ? Math.hypot(b.x - x, b.y - y) : 0;
        return d < 16 ? 0 : 40 + d * 0.4;
      },
      frame(m) {
        m.extras ??= [m.scene.rig.world(m.scene.add.circle(m.x, m.centerY, 96, 0x7ad8ff, 0.12)
          .setStrokeStyle(4, 0x9fe4ff, 0.8).setDepth(DEPTH.WORM + 2))];
        const k = 1 + Math.sin(m.scene.time.now / 300) * 0.02;
        m.extras[0].setPosition(m.x, m.centerY).setScale(k).setVisible(!m.mem.off);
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
        m.extras ??= [m.scene.rig.world(m.scene.add.rectangle(0, 0, 54, 7, 0x2a3244).setStrokeStyle(2, 0x101420).setDepth(DEPTH.WORM - 1))];
        m.extras[0].setPosition(m.x, m.y - 3);
        m.view.setFillStyle(m.mem.by ? 0x4ad06a : 0xff5a4a).setPosition(m.x, m.y - (m.mem.by ? 6 : 10));
      },
    },
  },
};
