/**
 * Снаряды боссов «Пати на босса» (entities/raidBosses.js). Отдельным файлом —
 * их по id находит и показ чужого хода (net/trackPlay.js weaponById), а ему
 * мозги боссов ни к чему. Не в арсенале игрока: в WEAPONS не входят.
 *
 * ДЕТЕРМИНИЗМ: считает их только тот, кто ведёт ход; числа — часть баланса
 * (core/raid.js), после правки — node tools/raid.mjs.
 */
import { Weapon } from './Weapon.js';

const shot = (id, name, color, shotKey, proj, boom) => new Weapon({
  id, name, color, shotKey,
  projectile: { radius: 8, windScale: 0.1, gravityScale: 1, ...proj },
  explosion: { radius: 32, damageRadius: 70, damage: 20, knockback: 280, shake: 0.007, ...boom },
});

export const RAID_SHOTS = {
  crab: shot('raid_ball', 'Ядро', 0x3a3a44, 'shot_cannonball', { radius: 9 }, { damage: 24, knockback: 320 }),
  shaman: shot('raid_skull', 'Череп', 0xd8d0b8, 'shot_skull', {}, { damage: 19 }),
  robot: shot('raid_rocket', 'Ракета', 0xb0b8c8, 'shot_homing', { pointed: true }, { damage: 21 }),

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
