/**
 * Снаряды боссов «Пати на босса» (entities/raidBosses.js). Отдельным файлом —
 * их по id находит и показ чужого хода (net/trackPlay.js weaponById), а ему
 * мозги боссов ни к чему. Не в арсенале игрока: в WEAPONS не входят.
 *
 * ДЕТЕРМИНИЗМ: считает их только тот, кто ведёт ход; числа — часть баланса
 * (core/raid.js), после правки — node tools/raid.mjs.
 */
import { Weapon, ClusterWeapon, FireWeapon } from './Weapon.js';

const shot = (id, name, color, shotKey, proj, boom, { kind: Kind = Weapon, ...more } = {}) => new Kind({
  id, name, color, shotKey, ...more,
  projectile: { radius: 8, windScale: 0.1, gravityScale: 1, ...proj },
  explosion: { radius: 32, damageRadius: 70, damage: 20, knockback: 280, shake: 0.007, ...boom },
});

/**
 * Арсенал Железного Смайла (raidRobot.js): те же стволы, что у игрока, со
 * своими числами — бьёт он каждый ход. hand — картинка в его руке; sky —
 * падает на цель сверху: столько штук через step px; fan — сколько ракет
 * веером, step — разброс точек. Порядок — номер ствола в памяти босса
 * (поле gun, едет в снимке): только дописывать в конец.
 */
export const ROBOT_GUNS = [
  { hand: 'hand_homing', shot: shot('raid_rocket', 'Ракета', 0xb0b8c8, 'shot_homing', { pointed: true, trailStyle: 'smoke' }, { damage: 19 }) },
  { hand: 'hand_grenade', shot: shot('raid_arm_grenade', 'Граната', 0x8ee06a, 'shot_grenade',
    { radius: 6, bounciness: 0.4, friction: 0.6, fuse: 2.6, trailStyle: 'dots' }, { radius: 38, damageRadius: 84, damage: 24, knockback: 300 }, { viewSize: 35 }) },
  { hand: 'hand_cluster', shot: shot('raid_arm_cluster', 'Кассета', 0xff8ad4, 'shot_cluster', { trailStyle: 'dots' }, { radius: 24, damageRadius: 50, damage: 11 }, {
    kind: ClusterWeapon, viewSize: 40, clusterCount: 4, clusterSpeed: 240,
    bombletWeapon: shot('raid_arm_bomblet', 'Бомблет', 0xffc36b, 'shot_bomblet', { radius: 3, windScale: 0.3, trail: false }, { radius: 18, damageRadius: 42, damage: 7, knockback: 150, shake: 0.003 }, { viewSize: 14 }),
  }) },
  { hand: 'hand_banana', shot: shot('raid_arm_banana', 'Попрыгунчик', 0xf7e14a, 'shot_banana',
    { radius: 6, bounciness: 0.85, friction: 0.9, maxBounces: 4, trailStyle: 'dots' }, { radius: 38, damageRadius: 82, damage: 25, knockback: 360 }, { viewSize: 35 }) },
  { hand: 'hand_pepper', shot: shot('raid_arm_pepper', 'Перчик', 0xff4a2a, 'shot_pepper', { trailStyle: 'fire' }, { radius: 20, damageRadius: 56, damage: 13, knockback: 190, fx: 'fire' }, {
    kind: FireWeapon, viewSize: 36, flames: { patches: 5, step: 26, r: 14, turns: 2, damage: 6 },
  }) },
  { hand: 'hand_sticky', shot: shot('raid_arm_sticky', 'Липучка', 0x7ed650, 'shot_sticky', { sticky: true, stickFuse: 1.2, trailStyle: 'goo' }, { radius: 36, damageRadius: 84, damage: 21, fx: 'goo' }, { viewSize: 32, landSound: 'splat' }) },
  { hand: 'hand_mortar', fan: 3, step: 70, shot: shot('raid_arm_split', 'Сплит-ракета', 0x9fd2ff, 'shot_mortar', { radius: 6, pointed: true, trailStyle: 'smoke' }, { radius: 24, damageRadius: 56, damage: 11, knockback: 190, shake: 0.004 }, { viewSize: 32 }) },
  { hand: 'hand_airstrike', sky: 3, step: 62, shot: shot('raid_arm_air', 'Авиаудар', 0x9fd2ff, 'shot_airmissile', { radius: 6, windScale: 0, pointed: true, tilt: -Math.PI / 4 }, { radius: 24, damageRadius: 56, damage: 12, knockback: 140, shake: 0.005 }, { viewSize: 32 }) },
  { hand: 'hand_weight', sky: 1, step: 0, shot: shot('raid_arm_weight', 'Гиря', 0x9aa0ac, 'shot_weight', { radius: 9, windScale: 0, trail: false }, { radius: 34, damageRadius: 72, damage: 24, knockback: 280, shake: 0.012, fx: 'stone' }, { viewSize: 52 }) },
  { hand: 'hand_holy', shot: shot('raid_arm_holy', 'Святая', 0xffe9a8, 'shot_holy',
    { radius: 7, bounciness: 0.35, friction: 0.55, fuse: 3, trailStyle: 'sparkle' }, { radius: 56, damageRadius: 118, damage: 29, knockback: 420, shake: 0.016, fx: 'holy' }, { viewSize: 46 }) },
];

export const RAID_SHOTS = {
  crab: shot('raid_ball', 'Ядро', 0x3a3a44, 'shot_cannonball', { radius: 9 }, { damage: 24, knockback: 320 }),
  shaman: shot('raid_skull', 'Череп', 0xd8d0b8, 'shot_skull', {}, { damage: 19 }),
  robot: ROBOT_GUNS[0].shot,
  ...Object.fromEntries(ROBOT_GUNS.slice(1).map((g) => [g.shot.id, g.shot])),

  kraken: shot('raid_ink', 'Чернильный плевок', 0x3a2a7a, 'shot_raid_ink', { pointed: true }, { damage: 23, damageRadius: 74 }),

  doll: shot('raid_egg', 'Яйцо-бомба', 0xd9402a, 'shot_raid_egg', { pointed: true }),
  /** Ложка малютки: бьёт слабее, зато швыряет далеко. */
  spoon: shot('raid_spoon', 'Ложка', 0xc98a4a, 'shot_raid_spoon', { radius: 7, pointed: true }, { radius: 24, damage: 16, knockback: 380 }),

  clock: shot('raid_cog', 'Шестерня', 0xe0a030, 'shot_raid_cog', { pointed: true }, { damage: 12 }),
  /** Будильник кукушки: падает прямо вниз. */
  bell: shot('raid_bell', 'Будильник', 0xe8d8b0, 'shot_raid_bell', { radius: 9, windScale: 0 }, { radius: 38, damageRadius: 84, damage: 30, knockback: 340, shake: 0.01 }),

  genie: shot('raid_bolt', 'Шаровая молния', 0x4ac8ff, 'shot_raid_bolt', { pointed: true }),

  dragon: shot('raid_fireball', 'Огненный шар', 0xff7a2a, 'shot_raid_fireball', { pointed: true }, { damage: 37, damageRadius: 80, fx: 'fire' }),

  fist: shot('raid_fist', 'Кулак Джинна', 0xffc83a, 'mon_raid_fist_slam', { radius: 16, windScale: 0 },
    { radius: 40, damageRadius: 84, damage: 44, knockback: 360, shake: 0.014 }),

  /** Удар с неба по метке: шире и больнее, зато виден целый круг. */
  strike: shot('raid_strike', 'Удар с неба', 0xff5a3a, 'shot_airmissile', { radius: 9, windScale: 0, pointed: true },
    { radius: 44, damageRadius: 92, damage: 38, knockback: 380, shake: 0.012 }),
};
