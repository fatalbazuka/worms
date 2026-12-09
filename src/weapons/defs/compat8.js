/**
 * Описания оружия 33–40 реестра WEAPONS (src/weapons/index.js), по порядку номеров.
 * COMPAT 8, у каждого своя механика (классы — weapons/novel.js): маяк, ледышка,
 * ком земли, вампир, кукла вуду, цепная молния, снежный ком, призрак.
 *
 * Экспорт: COMPAT8 — массив; index.js раскладывает группы в WEAPONS подряд;
 * BEACON_SHELL — снаряд удара по метке маяка (подснаряд, в WEAPONS его нет).
 * Подводный камень: номер оружия — его место в WEAPONS, он уходит в сеть и в записи
 * дуэлей. Внутри группы ничего не вставлять и не переставлять; новое оружие — только
 * в конец последней группы (см. шапку index.js).
 * Значки временные (Twemoji, assets/emoji): рисованные hand_<id>/shot_<id> заменят их
 * сами (core/assets.js weaponIcon, ProjectileView).
 */
import { Weapon } from '../base.js';
import {
  BeaconWeapon, IceWeapon,
} from '../novel.js';

/**
 * Взрыв удара по метке — общий объект у маяка и его снаряда: по нему
 * combat._noteHit и tools/sim узнают, чей это удар (Маяк), хотя бьёт он в
 * чужой ход.
 */
const BEACON_BLAST = { radius: 44, damageRadius: 80, damage: 45, knockback: 330, shake: 0.011, fx: 'fire' };

/** Снаряд по метке маяка: падает отвесно, ветра не знает (BeaconWeapon.strike). */
export const BEACON_SHELL = new Weapon({
  id: 'beaconshell',
  name: 'Удар по метке',
  icon: '·',
  color: 0xff6a4a,
  spriteKey: 'proj_airmissile',
  rotational: true,
  projectile: { radius: 5, windScale: 0, gravityScale: 0.6, pointed: true, tilt: -Math.PI / 4 },
});
BEACON_SHELL.explosion = BEACON_BLAST;

export const COMPAT8 = [
  // 33. Маяк: метка на земле, через ход по ней удар с неба (BeaconWeapon)
  new BeaconWeapon({
    id: 'beacon',
    rarity: 'epic',
    name: 'Маяк',
    icon: '📡',
    emojiIcon: '📡',
    iconKey: 'emoji_antenna',
    shotKey: 'emoji_siren',
    color: 0xff4a3a,
    category: 'авиация',
    startAmmo: 0,
    crateAmmo: 1,
    sound: 'toss',
    delay: 2,
    shellWeapon: BEACON_SHELL,
    projectile: { radius: 6, windScale: 0.6, trailStyle: 'dots' },
    hint: 'ставит метку: в конце хода соперника по ней ударят с неба',
  }),

  // 34. Ледышка: задетый замерзает и пропускает свой ход (IceWeapon)
  new IceWeapon({
    id: 'icicle',
    rarity: 'epic',
    name: 'Ледышка',
    icon: '🧊',
    emojiIcon: '🧊',
    iconKey: 'emoji_icecube',
    shotKey: 'emoji_icecube',
    color: 0x9fd8ff,
    startAmmo: 0,
    crateAmmo: 1,
    sound: 'toss',
    freeze: 40,
    projectile: { radius: 6, windScale: 0.5, trailStyle: 'sparkle' },
    explosion: { radius: 8, damageRadius: 40, damage: 12, knockback: 60, shake: 0.003 },
    hint: 'замораживает: задетый пропустит свой следующий ход',
  }),

];
