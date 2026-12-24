/**
 * Боссы «Пати на босса» (match.mode 'raid', core/raid.js): решения чудищ
 * raid_crab, raid_shaman, raid_robot, их тотемов и клетки. Здесь же собраны
 * все (RAID_KINDS, RAID_BRAINS) — и разборные: raidKraken.js, raidDoll.js,
 * raidClock.js. Общий мозг и чем чудища отличаются — raidKit.js; тело, физика
 * и урон — Monster; ход боя, нокаут и спасение — scenes/game/raid.js.
 *
 * Порядок ходов: после хода КАЖДОГО игрока босс кидает снаряд в того, на кого
 * злится (кто бил последним), а в конце круга — одно особое действие из
 * RAID_BOSSES[id].special по очереди. Что будет дальше — подписано над ним.
 * Каждое действие рассчитано на двоих:
 *   cage   — клетка на игрока: сидит, пока друзья не сломают;
 *   marks  — метки под ногами: удар с неба в конце следующего круга;
 *   trap   — клетка и метка на одном: не сломают вовремя — накроет;
 *   shell  — панцирь: первый удар его надкалывает, второй — от другого
 *            игрока в тот же круг — вскрывает;
 *   totems — босс неуязвим, пока целы все тотемы-близнецы: сломать надо за
 *            один круг, иначе уцелевший поднимет остальных;
 *   curse  — проклятие: к концу круга рядом должен стоять друг;
 *   drones — ползут к ближайшему и взрываются.
 *
 * Память босса — m.mem: только целые числа. Она едет в снимке хода как есть и
 * одним числом в записи (PACK, core/raid.js packMem): зритель по ней рисует
 * подпись и позу (sync), сам ничего не решая.
 *
 * ДЕТЕРМИНИЗМ: act зовёт только ведущий ход, случайности нет, кроме мест
 * тотемов — subRng(зерно, ход). Русские строки — ключи src/i18n/en.js.
 */
import { fitScale, has } from '../core/assets.js';
import { SHELL, CAGE } from '../core/raid.js';
import { bossBrain } from './raidKit.js';
import { KRAKEN } from './raidKraken.js';
import { DOLL } from './raidDoll.js';
import { CLOCK } from './raidClock.js';

/** Виды чудищ пати — для Monster.KINDS. Здоровье босса — от числа игроков (core/raid.js raidBossHp). */
export const RAID_KINDS = {
  raid_crab: {
    boss: true, hp: 360, w: 110, h: 110, image: 'mon_crab', size: 130, name: 'Капитан Краб', brain: 'raid_crab',
    down: 'mon_crab_down', fallback: 'mon_boss', tint: 0xff7a5a,
  },
  raid_shaman: {
    boss: true, hp: 320, w: 90, h: 130, image: 'mon_shaman', size: 150, name: 'Шаман', brain: 'raid_shaman',
    down: 'mon_shaman_down', fallback: 'mon_boss', tint: 0x7ad06a,
  },
  raid_robot: {
    boss: true, hp: 390, w: 110, h: 140, image: 'mon_robot', size: 160, name: 'Железный Смайл', brain: 'raid_robot',
    down: 'mon_robot_down', fallback: 'mon_boss', tint: 0xb8c4d8,
  },
  // still — взрывом не подбросить
  raid_totem: { still: true, hp: 40, w: 30, h: 70, image: 'mon_totem', size: 80, name: 'Тотем', color: 0x9a6a3a, brain: 'raid_totem' },
  raid_cage: { still: true, holds: true, bite: CAGE.bite, cause: 'клетка', hp: 55, w: 50, h: 58, image: 'mon_raid_cage', size: 84, name: 'Клетка', brain: 'raid_cage' },
  ...KRAKEN.kinds, ...DOLL.kinds, ...CLOCK.kinds,
};

/** Что упаковать в запись хода: [поле, сколько значений] (core/raid.js packMem). */
const PACK = {
  raid_crab: [['cyc', 4], ['aim', 5], ['rage', 2], ['shell', 2], ['crack', 5]],
  raid_shaman: [['cyc', 4], ['aim', 5], ['rage', 2], ['open', 4]],
  raid_robot: [['cyc', 4], ['aim', 5], ['rage', 2]],
  raid_totem: [['broken', 2]],
  raid_cage: [['held', 5]],
};

export const RAID_BRAINS = {
  ...KRAKEN.brains, ...DOLL.brains, ...CLOCK.brains,

  raid_crab: bossBrain('crab', PACK.raid_crab, {
    pose: 'mon_crab_attack',
    mem: { shell: 0, crack: 0 },
    /** Панцирь: чужой второй удар за круг его вскрывает. */
    guard(m, src) {
      const { mem, scene: s } = m;
      if (!mem.shell) return 1;
      const team = src.owner.team + 1;
      if (mem.crack && (mem.crack !== team || s._raidAlone())) {
        mem.shell = 0; mem.crack = 0;
        s.raidSay('Панцирь вскрыт вдвоём!', '#8ef0a0', 1500);
        s.fx.explosion(m.x, m.centerY, 40);
        s._raidSync();
        return SHELL.open;
      }
      if (!mem.crack) s.fx.callout(m.x, m.top - 30, 'Треснул! Теперь — друг', '#9fd8ff', 26);
      mem.crack = team;
      s._raidSync();
      return SHELL.mul;
    },
    /** Круг прошёл — панцирь открывается сам. */
    roundEnd(m) { m.mem.shell = 0; m.mem.crack = 0; },
    look: (m) => (m.mem.shell ? 'mon_crab_shell' : null),
    color: (m) => (m.mem.shell ? 0x7aa0c8 : null),
    label: (m) => (m.mem.shell
      ? [m.mem.crack ? 'Панцирь треснул — бей, друг!' : 'Панцирь: бейте вдвоём', '#9fd8ff'] : null),
  }),

  raid_shaman: bossBrain('shaman', PACK.raid_shaman, {
    pose: 'mon_shaman_attack',
    mem: { open: 0 },
    guard(m) {
      if (!m.scene._raidTotems().length) return 1;
      m.scene._raidOnce(m, 'неуязвим — ломайте тотемы');
      return 0;
    },
    roundEnd(m) { m.mem.open = Math.max(0, m.mem.open - 1); },
    /** Тотемы стоят или только что пали — новых не ставим. */
    canTotems: (m) => !m.mem.open && !m.scene._raidTotems().length,
    aimable: (m) => !m.scene._raidTotems().length,
    rank: (m) => (m.scene._raidTotems().length ? -1 : 2),
    color: (m) => (m.scene._raidTotems().length ? 0xb48cff : null),
    label(m) {
      const all = m.scene._raidTotems();
      const left = all.filter((t) => !t.mem.broken).length;
      if (all.length) return [`Неуязвим · сломать за круг: ${left}`, '#c69cff'];
      return m.mem.open ? ['Открыт — бейте все!', '#8ef0a0'] : null;
    },
  }),

  raid_robot: bossBrain('robot', PACK.raid_robot, {
    pose: 'mon_robot_attack',
    look: (m) => (m.mem.rage ? 'mon_robot_rage' : null),
  }),

  /** Тотем-близнец: сломанный стоит до конца круга — вдруг добьют и второй. */
  raid_totem: {
    pack: PACK.raid_totem,
    init(m) { m.mem = { broken: 0 }; },
    act: () => false,
    aimable: (m) => !m.mem.broken,
    rank: (m) => (m.mem.broken ? -1 : 1),
    hurt(m, amount, src) {
      if (m.mem.broken || !src?.owner) return 0;
      const dmg = m.scene._raidHit(m, amount, src, 1);
      if (dmg < m.hp) return dmg;
      m.scene.fx.damageNumber(m.x, m.centerY - 10, m.hp);
      m.hp = 0;
      m.mem.broken = 1;
      m.scene._raidTotemBroke(m);
      return 0;
    },
    tint: (m) => (m.mem.broken ? 0x6a6a78 : 0xe8c8ff),
    sync(m) {
      if (!m.view?.active) return;
      this.shade(m);
      m.scene._raidLabel(m, m.mem.broken ? 'сломан · добейте близнеца' : '', '#c69cff');
    },
    shade(m) { m.view.setTint?.(this.tint(m)); m.view.setAlpha(m.mem.broken ? 0.55 : 1); },
  },

  /** Клетка: held — команда пленника + 1. Ломают друзья, трясёт сам пленник. */
  raid_cage: {
    pack: PACK.raid_cage,
    init(m) { m.mem = { held: 0 }; },
    act: () => false,
    aimable: (m, team) => m.mem.held !== team + 1,
    rank: (m, worm) => (m.mem.held === worm.team + 1 ? -1 : 0),
    hurt(m, amount, src) {
      if (!src?.owner) return 0;
      return src.owner.team + 1 === m.mem.held ? Math.min(amount, CAGE.shake) : m.scene._raidHit(m, amount, src, 1);
    },
    tint: () => null,
    sync() {},
    onDie(m) { m.scene._raidUncaged(m); },
  },
};

/** Рисованная клетка — такого размера по большей стороне, px. */
const CAGE_ART = 84;

/** Вид клетки: рисованная mon_raid_cage, пока её нет — прутья линиями. Ноги — в (x, y), как у всех чудищ. */
export function cageView(scene, x, y) {
  if (has(scene, 'mon_raid_cage')) {
    return scene.add.image(x, y, 'mon_raid_cage').setOrigin(0.5, 1).setScale(fitScale(scene, 'mon_raid_cage', CAGE_ART));
  }
  const g = scene.add.graphics();
  const w = 50, h = 58;
  g.fillStyle(0x10131a, 0.25).fillRoundedRect(-w / 2, -h, w, h, 8);
  g.lineStyle(4, 0x8a94a8, 1);
  for (let i = -2; i <= 2; i++) g.lineBetween(i * 11, -h + 5, i * 11, -3);
  g.fillStyle(0x5a6478, 1).fillRoundedRect(-w / 2 - 3, -7, w + 6, 8, 3).fillRoundedRect(-w / 2 - 3, -h - 2, w + 6, 9, 4);
  g.lineStyle(4, 0x8a94a8, 1).strokeCircle(0, -h - 8, 6);
  return g.setPosition(x, y);
}
