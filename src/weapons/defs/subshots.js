/**
 * Подснаряды и общие взрывы реестра оружия (src/weapons/index.js): бомблет кассеты
 * BOMBLET, осколок сплит-ракеты SPLITLET, ракета авиаудара AIR_MISSILE, пчела BEE,
 * разряд магнита MAGNET_ZAP и его поле MAGNET_FIELD, идол истукана STATUE, пустой
 * взрыв NO_BLAST.
 *
 * Зовут: defs/*.js (описания оружия ссылаются на них), index.js (реэкспорт
 * BOMBLET, AIR_MISSILE, SPLITLET, MAGNET_FIELD, STATUE).
 * Подводный камень: это общие объекты — по ним (по ссылке) _noteHit, трек зрителя
 * и tools/sim/agent.js узнают, чей снаряд или взрыв. Не копировать и не
 * пересоздавать: MAGNET_ZAP у магнита и его поля — один объект.
 */
import { Weapon } from '../Weapon.js';

/** Бомблет кассеты. */
export const BOMBLET = new Weapon({
  id: 'bomblet',
  name: 'Бомблет',
  icon: '·',
  color: 0xffc36b,
  spriteKey: 'proj_bomblet',
  projectile: { radius: 3, windScale: 0.6, trail: false },
  explosion: { radius: 22, damageRadius: 42, damage: 21, knockback: 190, shake: 0.003 },
});

/** Осколок сплит-ракеты: одна из трёх после тапа в полёте. */
export const SPLITLET = new Weapon({
  id: 'splitlet',
  name: 'Осколок ракеты',
  icon: '·',
  color: 0x9fd2ff,
  spriteKey: 'proj_mortar',
  projectile: { radius: 4, windScale: 0.6, trail: true, pointed: true },
  // Урон 26 → 30 по замеру баланса: сплит-ракета была вдвое хуже базуки
  explosion: { radius: 30, damageRadius: 58, damage: 36, knockback: 220, shake: 0.004 },
});

/** Ракета авиаудара: падает почти отвесно, ветер её едва сносит. */
export const AIR_MISSILE = new Weapon({
  id: 'airmissile',
  name: 'Ракета',
  icon: '·',
  color: 0x9fd2ff,
  spriteKey: 'proj_airmissile',
  rotational: true,
  // Картинка нарисована носом вниз-вправо
  projectile: { radius: 4, windScale: 0.2, gravityScale: 0.6, pointed: true, tilt: -Math.PI / 4 },
  // Отброс небольшой: иначе первая ракета выносила бойца из-под остальных
  // четырёх, и залп «эпика» бил слабее одной базуки
  explosion: { radius: 30, damageRadius: 58, damage: 30, knockback: 150, shake: 0.005 },
});

/** Пчела улья: летит к ближайшему сопернику и жалит — немного, но их рой. */
export const BEE = new Weapon({
  id: 'bee',
  name: 'Пчела',
  icon: '🐝',
  emojiIcon: '🐝',
  shotKey: 'emoji_bee',
  color: 0xffd23f,
  projectile: { radius: 3, windScale: 0.15, gravityScale: 0.35, homing: 4.2, homeDelay: 0.25, homeSpeed: 240, trail: false },
  explosion: { radius: 7, damageRadius: 28, damage: 12, knockback: 70, shake: 0.002 },
});

/**
 * Разряд магнита: взрыв без воронки, когда поле гаснет. Общий объект у
 * магнита и его поля — по нему _noteHit и tools/sim узнают, чей удар.
 * Своих не ранит (spareOwn): поле их и не тянет. Урон 28 → 34 по замеру
 * баланса (в среднем 8 урона за бросок).
 */
export const MAGNET_ZAP = { radius: 0, damageRadius: 85, damage: 34, knockback: 0, pull: true, spareOwn: true, shake: 0.007 };

/**
 * Поле магнита: ставит MagnetWeapon.onDetonate там, где магнит лёг (или
 * завис по тапу). Само не летит; полторы секунды (fuse) тянет бойцов и
 * мины (ProjectileMotion._fieldStep), потом разряд MAGNET_ZAP.
 *   radius — кого ловит, px; speed — тянет не быстрее, px/с; stiff — у самой
 *   точки медленнее (скорость = расстояние × stiff); grip — как быстро
 *   скорость бойца доводится до нужной, 1/с; lift — точка тяги выше
 *   магнита (магнит на полу отрывает бойцов от земли); mineSpeed — мины, px/с.
 */
export const MAGNET_FIELD = new Weapon({
  id: 'magnetfield',
  name: 'Магнит',
  icon: '🧲',
  emojiIcon: '🧲',
  shotKey: 'emoji_magnet',
  color: 0xff5a6e,
  projectile: {
    radius: 8, gravityScale: 0, windScale: 0, fuse: 1.6, trail: false,
    field: { radius: 280, speed: 560, stiff: 7, grip: 12, lift: 22, mineSpeed: 260 },
  },
  explosion: MAGNET_ZAP,
});

/**
 * Истукан (DropWeapon): каменный идол с неба. smash — сколько раз бьёт
 * взрывом и проваливается дальше, прежде чем рвануть последним ударом
 * (ProjectileMotion._smash). Общий объект: по нему трек зрителя (weaponById)
 * узнаёт снаряд.
 */
export const STATUE = new Weapon({
  id: 'statuedrop',
  name: 'Истукан',
  icon: '🗿',
  emojiIcon: '🗿',
  shotKey: 'emoji_moai',
  color: 0xa7a39a,
  projectile: { radius: 13, windScale: 0, gravityScale: 1.3, smash: 2, trail: true, trailStyle: 'dust' },
  explosion: { radius: 28, damageRadius: 54, damage: 30, knockback: 240, shake: 0.012, fx: 'stone' },
});

/** Пустой взрыв: у оружия без взрыва (рокировка, пузырь, вихрь…). */
export const NO_BLAST = { radius: 0, damageRadius: 0, damage: 0, knockback: 0, shake: 0 };
