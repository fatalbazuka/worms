/**
 * Описания оружия 25–32 реестра WEAPONS (src/weapons/index.js), по порядку номеров.
 * COMPAT 5, оружие со своими механиками (net/compat.js): перчик, вихрь, пузырь,
 * вантуз, рокировка, трясучка, истукан, апперкот.
 *
 * Экспорт: COMPAT5 — массив; index.js раскладывает группы в WEAPONS подряд.
 * Подводный камень: номер оружия — его место в WEAPONS, он уходит в сеть и в записи
 * дуэлей. Внутри группы ничего не вставлять и не переставлять; новое оружие — только
 * в конец последней группы (см. шапку index.js).
 */
import {
  FireWeapon, TwisterWeapon, BubbleWeapon, PlungerWeapon, SwapWeapon, QuakeWeapon, DropWeapon,
  UppercutWeapon,
} from '../Weapon.js';
import { STATUE, NO_BLAST } from './subshots.js';

export const COMPAT5 = [
  // 25. Перчик: взрыв поменьше, зато земля вокруг горит два хода (FireWeapon)
  new FireWeapon({
    id: 'pepper',
    rarity: 'rare',
    name: 'Перчик',
    icon: '🌶',
    emojiIcon: '🌶️',
    iconKey: 'emoji_pepper',
    color: 0xff4a2a,
    startAmmo: 0,
    crateAmmo: 1,
    sound: 'toss',
    projectile: { radius: 6, windScale: 0.7, trailStyle: 'fire' },
    explosion: { radius: 20, damageRadius: 50, damage: 28, knockback: 200, shake: 0.004, fx: 'fire' },
    flames: { patches: 5, step: 26, r: 14, turns: 2, damage: 12 },
    hint: 'огненный взрыв: земля вокруг горит и жжёт два хода',
  }),

  // 26. Вихрь: идёт по земле, подхватывает всех на пути и бросает (TwisterWeapon)
  new TwisterWeapon({
    id: 'twister',
    rarity: 'epic',
    name: 'Вихрь',
    icon: '🌪',
    emojiIcon: '🌪️',
    iconKey: 'emoji_tornado',
    color: 0xbfd8e8,
    startAmmo: 0,
    crateAmmo: 1,
    sound: '',
    projectile: {
      radius: 16, gravityScale: 0, windScale: 0, trail: false, armless: true,
      // Ослаблен по замеру (docs/reports/night-2026-12-05-balance.md): 86% попаданий
      // без прицела. Урон 22 → 15, путь 520 → 400 px — дальних не достаёт сам
      twister: { life: 2.0, speed: 200, radius: 30, height: 96, damage: 15, hold: 1.1, fling: 500 },
    },
    explosion: NO_BLAST,
    hint: 'идёт по земле, подхватывает всех на пути и швыряет',
  }),

  // 27. Пузырь: запирает бойца, тот всплывает и падает (BubbleWeapon, Worm.trapBubble)
  new BubbleWeapon({
    id: 'bubble',
    rarity: 'rare',
    name: 'Пузырь',
    icon: '🫧',
    emojiIcon: '🫧',
    iconKey: 'emoji_bubbles',
    color: 0x9fe3ff,
    startAmmo: 0,
    crateAmmo: 1,
    sound: 'blub',
    projectile: {
      radius: 13, windScale: 0.9, gravityScale: 0.45, drag: 0.35, armless: true, trailStyle: 'bubbles',
      bubble: { time: 2.4, rise: 110, drift: 0.4, damage: 20 },
    },
    explosion: NO_BLAST,
    hint: 'запирает бойца в пузырь: всплывёт, лопнет — и вниз',
  }),

  // 28. Вантуз: летит дугой через бугор, присосался к бойцу — дёрнул к себе
  // (PlungerWeapon). Был лучом прямой наводки — с типичной позиции почти не
  // попадал (замер: 3.7% попаданий)
  new PlungerWeapon({
    id: 'plunger',
    rarity: 'rare',
    name: 'Вантуз',
    icon: '🪠',
    emojiIcon: '🪠',
    iconKey: 'emoji_plunger',
    color: 0xd0834a,
    category: 'стрелковое',
    startAmmo: 0,
    crateAmmo: 2,
    sound: 'toss',
    pull: 640,
    lift: 420,
    projectile: { radius: 6, gravityScale: 0.6, windScale: 0, armless: true, trailStyle: 'ribbon' },
    explosion: { radius: 0, damageRadius: 0, damage: 32, knockback: 0, shake: 0.003 },
    hint: 'летит дугой через укрытие; присосался — дёргает бойца к тебе',
  }),

  // 29. Рокировка: стрелок и боец в прицеле меняются местами (SwapWeapon)
  new SwapWeapon({
    id: 'swap',
    rarity: 'epic',
    name: 'Рокировка',
    icon: '🔄',
    emojiIcon: '🔄',
    iconKey: 'emoji_swap',
    color: 0xc58bff,
    category: 'снаряжение',
    startAmmo: 0,
    crateAmmo: 2,
    sound: '',
    range: 1200,
    explosion: NO_BLAST,
    hint: 'меняет тебя местами с бойцом в прицеле',
  }),

  // 30. Трясучка: трясёт всю карту, бойцы съезжают по склонам (QuakeWeapon)
  new QuakeWeapon({
    id: 'quake',
    rarity: 'epic',
    name: 'Трясучка',
    icon: '🫨',
    emojiIcon: '🫨',
    iconKey: 'emoji_shaking',
    shotKey: 'emoji_shaking',
    color: 0xd9a066,
    category: 'снаряжение',
    startAmmo: 0,
    crateAmmo: 1,
    sound: '',
    projectile: {
      radius: 14, gravityScale: 0, windScale: 0, trail: false, armless: true, fuse: 1.9,
      // Урон 14 → 9 (замер: 48 по чужим без прицела): сила — в сбросе со склонов
      quake: { pulses: 5, every: 0.34, push: 300, hop: 240, damage: 9 },
    },
    explosion: NO_BLAST,
    hint: 'трясёт всю карту: все, кроме тебя, подскакивают и съезжают',
  }),

  // 31. Истукан: идол с неба, бьёт в каждом слое (DropWeapon, STATUE)
  new DropWeapon({
    id: 'statue',
    rarity: 'epic',
    name: 'Истукан',
    icon: '🗿',
    emojiIcon: '🗿',
    iconKey: 'emoji_moai',
    color: 0xa7a39a,
    category: 'авиация',
    startAmmo: 0,
    crateAmmo: 1,
    reach: 1500,
    missiles: 1,
    spacing: 0,
    missileWeapon: STATUE,
    sound: '',
    explosion: NO_BLAST,
    hint: 'каменный идол с неба: проваливается и бьёт трижды',
  }),

  // 32. Апперкот: удар снизу — сосед взлетает в небо (UppercutWeapon)
  new UppercutWeapon({
    id: 'uppercut',
    rarity: 'rare',
    name: 'Апперкот',
    icon: '🥊',
    emojiIcon: '🥊',
    iconKey: 'emoji_glove',
    color: 0xff6a3d,
    category: 'ближний бой',
    startAmmo: 0,
    crateAmmo: 2,
    range: 48,
    cause: 'апперкот',
    sound: 'uppercut',
    // Урон 20 → 24 по замеру баланса: при силе 0.8 бил слабее биты, хотя реже
    explosion: { radius: 0, damageRadius: 40, damage: 24, knockback: 760, shake: 0.005 },
    hint: 'удар снизу: сосед в упор взлетает в небо',
  }),
];
