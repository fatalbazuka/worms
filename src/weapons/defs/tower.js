/**
 * Описания оружия 13–17 реестра WEAPONS (src/weapons/index.js), по порядку номеров.
 * Оружие башни, всё про этажи: гиря, липкая бомба, батут, бумеранг, самонаводка.
 *
 * Экспорт: TOWER — массив; index.js раскладывает группы в WEAPONS подряд.
 * Подводный камень: номер оружия — его место в WEAPONS, он уходит в сеть и в записи
 * дуэлей. Внутри группы ничего не вставлять и не переставлять; новое оружие — только
 * в конец последней группы (см. шапку index.js).
 */
import { CFG } from '../../config.js';
import { Weapon, SpringWeapon } from '../Weapon.js';

export const TOWER = [
  // 13. Гиря: тяжёлая, ветер её не сносит. Первый пол, на который упадёт,
  // проламывает насквозь и рвётся этажом ниже — на того, кто под ним прятался.
  new Weapon({
    id: 'weight',
    rarity: 'epic',
    name: 'Гиря',
    icon: '⚖',
    color: 0x9aa0ac,
    spriteKey: 'shot_weight',
    startAmmo: 0,
    crateAmmo: 1,
    sound: 'toss',
    projectile: { radius: 7, windScale: 0, gravityScale: 1.5, pierce: 64, trail: false },
    explosion: { radius: 36, damageRadius: 66, damage: 50, knockback: 280, shake: 0.009, fx: 'stone' },
    hint: 'проламывает пол и рвётся этажом ниже',
  }),

  // 14. Липкая бомба: прилипает к первой поверхности — стене, потолку,
  // полу — и рвётся через три секунды. Можно заминировать уступ над чужой головой.
  new Weapon({
    id: 'sticky',
    rarity: 'rare',
    name: 'Липучка',
    icon: '◍',
    color: 0x7ed650,
    spriteKey: 'shot_sticky',
    startAmmo: 0,
    crateAmmo: 2,
    sound: 'toss',
    projectile: { radius: 6, windScale: 0.5, sticky: true, stickFuse: 3, trailStyle: 'goo' },
    // Урон 46 → 50 по замеру баланса: фитиль даёт цели время, взрыв должен быть весомее базуки
    explosion: { radius: 42, damageRadius: 76, damage: 50, knockback: 320, shake: 0.007, fx: 'goo' },
    hint: 'липнет к стене или потолку на 3 с; попадание в бойца взрывает сразу',
  }),

  // 15. Батут: пружина на полу. Свой — лифт на этаж выше, чужой — ловушка.
  new SpringWeapon({
    id: 'spring',
    rarity: 'rare',
    name: 'Батут',
    icon: '⇞',
    color: 0xec4848,
    category: 'снаряжение',
    startAmmo: 0,
    crateAmmo: 1,
    retreat: CFG.RETREAT_TIME,
    sound: 'twang',
    explosion: { radius: 0, damageRadius: 0, damage: 0, knockback: 0, shake: 0 },
    hint: 'запускает тебя по прицелу, пружина остаётся',
  }),

  // 16. Бумеранг: летит по прицелу, тормозит и возвращается. Бьёт каждого на
  // пути туда и обратно — обратно вдвое сильнее (backMul): целься за спину
  // врагу, чтобы он попался на возврате. Вернулся в руки — патрон назад
  // (combat.boomerangCaught); стена его ловит — пропал.
  new Weapon({
    id: 'boomerang',
    name: 'Бумеранг',
    icon: '⟲',
    color: 0xd99a4e,
    category: 'стрелковое',
    rarity: 'epic',
    startAmmo: 0,
    crateAmmo: 2,
    sound: 'boomerang',
    projectile: {
      radius: 6, windScale: 0.15, gravityScale: 0, boomerang: 900, hitDamage: 22, backMul: 2, hitRadius: 28, trailStyle: 'ribbon',
    },
    explosion: { radius: 0, damageRadius: 0, damage: 0, knockback: 0, shake: 0 },
    hint: 'на обратном пути бьёт вдвое; поймал — патрон цел',
  }),

  // 17. Самонаводка: первые полсекунды летит по прицелу, потом сама
  // доворачивает к ближайшему врагу. Сильная, но стены и потолки её всё равно ловят.
  new Weapon({
    id: 'homing',
    name: 'Самонаводка',
    icon: '➹',
    color: 0xff7a5a,
    rarity: 'epic',
    startAmmo: 0,
    crateAmmo: 1,
    sound: 'launch',
    projectile: { radius: 5, windScale: 0.6, homing: 3.0, homeDelay: 0.6, pointed: true, trailStyle: 'smoke' },
    explosion: { radius: 40, damageRadius: 72, damage: 45, knockback: 300, shake: 0.007 },
    hint: 'через полсекунды сама летит к ближайшему врагу',
  }),
];
