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
  BeaconWeapon, IceWeapon, EarthWeapon, VampireWeapon, VoodooWeapon, ChainWeapon, SnowballWeapon,
  GhostWeapon,
} from '../novel.js';
import { NO_BLAST } from './subshots.js';

/**
 * Взрыв удара по метке — общий объект у маяка и его снаряда: по нему
 * combat._noteHit и tools/sim узнают, чей это удар (Маяк), хотя бьёт он в
 * чужой ход.
 */
const BEACON_BLAST = { radius: 56, damageRadius: 104, damage: 50, knockback: 380, shake: 0.011, fx: 'fire' };

/** Снаряд по метке маяка: падает отвесно, ветра не знает (BeaconWeapon.strike). */
export const BEACON_SHELL = new Weapon({
  id: 'beaconshell',
  name: 'Удар по метке',
  icon: '·',
  color: 0xff6a4a,
  viewSize: 30,
  projectile: { radius: 5, windScale: 0, gravityScale: 0.6, pointed: true, tilt: -Math.PI / 4 },
});
BEACON_SHELL.explosion = BEACON_BLAST;

export const COMPAT8 = [
  // 33. Маяк: метка на земле или на враге, через ход по ней удар с неба (BeaconWeapon)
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
    projectile: { radius: 6, windScale: 0.6, armless: true, trailStyle: 'dots' },
    hint: 'цепляется к врагу: в конце его хода по метке ударят с неба',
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
    sound: 'icicle',
    freeze: 54,
    projectile: { radius: 6, windScale: 0.5, trailStyle: 'sparkle' },
    explosion: { radius: 8, damageRadius: 54, damage: 22, knockback: 60, shake: 0.003 },
    hint: 'замораживает: задетый пропустит свой следующий ход',
  }),

  // 35. Ком земли: не воронка, а насыпь; тап в полёте — насыпь в воздухе (EarthWeapon)
  new EarthWeapon({
    id: 'dirtball',
    rarity: 'rare',
    name: 'Ком земли',
    icon: '🧱',
    emojiIcon: '🧱',
    iconKey: 'emoji_bricks',
    shotKey: 'emoji_rock',
    color: 0xa0784a,
    category: 'снаряжение',
    startAmmo: 0,
    crateAmmo: 3,
    sound: 'dirtToss',
    build: 34,
    hit: 18,
    projectile: { radius: 8, windScale: 0.4, tapBoom: true, armless: true, trailStyle: 'dust' },
    explosion: NO_BLAST,
    hint: 'насыпает круг земли, врага сбивает; тапни в полёте — застынет в воздухе',
    tapHint: 'тапни по экрану — ком застынет здесь',
  }),

  // 36. Вампир: взрыв лечит стрелка на половину урона, прямое попадание — на весь (VampireWeapon)
  new VampireWeapon({
    id: 'vampire',
    rarity: 'rare',
    name: 'Вампир',
    icon: '🧛',
    emojiIcon: '🧛',
    iconKey: 'emoji_vampire',
    shotKey: 'emoji_vampire',
    color: 0xc0103a,
    startAmmo: 0,
    crateAmmo: 2,
    drain: 0.5,
    projectile: { radius: 6, windScale: 0.8, trailStyle: 'goo' },
    explosion: { radius: 36, damageRadius: 72, damage: 42, knockback: 240, shake: 0.006, fx: 'goo' },
    hint: 'лечит на половину урона, прямое попадание — на весь',
  }),

  // 37. Кукла вуду: у стрелка и цели здоровье поровну, слабому — укол (VoodooWeapon)
  new VoodooWeapon({
    id: 'voodoo',
    rarity: 'epic',
    name: 'Кукла вуду',
    icon: '🪆',
    emojiIcon: '🪆',
    iconKey: 'emoji_doll',
    color: 0xb05ae0,
    category: 'стрелковое',
    startAmmo: 0,
    crateAmmo: 2,
    sound: '',
    range: 1000,
    pin: 25,
    explosion: NO_BLAST,
    hint: 'луч: делит здоровье поровну; если враг слабее тебя — укол',
  }),

  // 38. Цепная молния: прыгает с бойца на бойца, и на своих; из земли — дуга (ChainWeapon)
  new ChainWeapon({
    id: 'chain',
    rarity: 'rare',
    name: 'Цепная молния',
    icon: '⛓',
    emojiIcon: '⛓️',
    iconKey: 'emoji_chains',
    color: 0x9fe8ff,
    category: 'стрелковое',
    startAmmo: 0,
    crateAmmo: 2,
    sound: '',
    range: 760,
    jumps: 3,
    jump: 220,
    decay: 0.8,
    arc: 110,
    arcDamage: 20,
    explosion: { radius: 0, damageRadius: 0, damage: 34, knockback: 160, shake: 0.003 },
    hint: 'прыгает с бойца на бойца — и на своих; мимо — ударит дугой из земли',
  }),

  // 39. Снежный ком: летит, катится и растёт — растёт и взрыв (SnowballWeapon)
  new SnowballWeapon({
    id: 'snowroll',
    rarity: 'rare',
    name: 'Снежный ком',
    icon: '☃',
    emojiIcon: '☃️',
    iconKey: 'emoji_snowman',
    shotKey: 'shot_snowball',
    color: 0xeaf6ff,
    startAmmo: 0,
    crateAmmo: 2,
    sound: 'snowRoll',
    grow: 2,
    projectile: { radius: 7, windScale: 0.7, walker: true, walkSpeed: 190, rollFuse: 1.6, tapBoom: true, trailStyle: 'sparkle' },
    min: { radius: 12, damageRadius: 44, damage: 20, knockback: 180 },
    explosion: { radius: 42, damageRadius: 88, damage: 58, knockback: 360, shake: 0.008, fx: 'stone' },
    hint: 'катится и растёт: чем дольше, тем сильнее взрыв',
    tapHint: 'тапни по экрану — ком взорвётся',
  }),

  // 40. Призрак: летит сквозь землю, рвётся о бойца или по тапу (GhostWeapon)
  new GhostWeapon({
    id: 'ghost',
    rarity: 'epic',
    name: 'Призрак',
    icon: '👻',
    emojiIcon: '👻',
    iconKey: 'emoji_ghost',
    shotKey: 'emoji_ghost',
    color: 0xe8e8ff,
    startAmmo: 0,
    crateAmmo: 1,
    projectile: { radius: 7, windScale: 0, gravityScale: 0.5, fuse: 4, tapBoom: true, trailStyle: 'ribbon' },
    explosion: { radius: 34, damageRadius: 72, damage: 46, knockback: 260, shake: 0.007 },
    hint: 'летит сквозь землю; тапни — взорвётся, бойца рвёт сам',
    tapHint: 'тапни по экрану — призрак взорвётся',
    sound: 'ghost',
  }),
];
