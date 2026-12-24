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
  crab: shot('raid_ball', 'Ядро', 0x3a3a44, 'shot_cannonball', { radius: 9 }, { knockback: 320 }),
  shaman: shot('raid_skull', 'Череп', 0xd8d0b8, 'shot_skull', {}, { damage: 19 }),
  robot: shot('raid_rocket', 'Ракета', 0xb0b8c8, 'shot_homing', { pointed: true }, { damage: 21 }),
  /** Удар с неба по метке: шире и больнее, зато виден целый круг. */
  strike: shot('raid_strike', 'Удар с неба', 0xff5a3a, 'shot_airmissile', { radius: 9, windScale: 0, pointed: true },
    { radius: 44, damageRadius: 92, damage: 38, knockback: 380, shake: 0.012 }),
};
