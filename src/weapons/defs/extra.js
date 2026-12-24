/**
 * Описания оружия 18–24 реестра WEAPONS (src/weapons/index.js), по порядку номеров.
 * Новые стволы после LEGACY_WEAPONS = 18: пчёлы, бур, магнит, овца, лазер, газ,
 * «защита» (действие хода).
 *
 * Экспорт: EXTRA — массив; index.js раскладывает группы в WEAPONS подряд.
 * Подводный камень: номер оружия — его место в WEAPONS, он уходит в сеть и в записи
 * дуэлей. Внутри группы ничего не вставлять и не переставлять; новое оружие — только
 * в конец последней группы (см. шапку index.js).
 */
import {
  ClusterWeapon, Weapon, MagnetWeapon, SheepWeapon, LaserWeapon, GasWeapon, GuardWeapon,
} from '../Weapon.js';
import { BEE, MAGNET_ZAP, MAGNET_FIELD } from './subshots.js';

export const EXTRA = [
  // 18. Пчёлы: улей разбивается — и шесть пчёл сами летят к соперникам рядом.
  // За укрытием не спрятаться, но каждая жалит слабо: хорошо добивать.
  new ClusterWeapon({
    id: 'bees',
    rarity: 'rare',
    name: 'Пчёлы',
    icon: '🐝',
    emojiIcon: '🍯',
    iconKey: 'emoji_honey',
    shotKey: 'emoji_honey',
    color: 0xffc23a,
    startAmmo: 0,
    crateAmmo: 2,
    sound: 'bees',
    projectile: { radius: 6, windScale: 0.7, trailStyle: 'dots' },
    explosion: { radius: 14, damageRadius: 30, damage: 8, knockback: 90, shake: 0.003, fx: 'honey' },
    clusterCount: 6,
    clusterSpeed: 230,
    bombletWeapon: BEE,
    hint: 'улей: шесть пчёл сами летят к врагам',
  }),

  // 19. Бур: падает и прошивает до трёх перекрытий насквозь, взрывается ниже.
  // Тап в полёте — рвётся сразу (tapBoom): сам выбираешь этаж. Этим он и не
  // гиря (та всегда рвётся этажом ниже первого пола).
  new Weapon({
    id: 'drill',
    rarity: 'epic',
    name: 'Бур',
    icon: '⛏',
    emojiIcon: '🔩',
    iconKey: 'emoji_nutbolt',
    shotKey: 'emoji_nutbolt',
    color: 0xb9c2d0,
    startAmmo: 0,
    crateAmmo: 1,
    sound: 'drill',
    projectile: { radius: 6, windScale: 0.1, gravityScale: 1.3, pierce: 44, pierceTimes: 3, tapBoom: true, trail: false },
    explosion: { radius: 40, damageRadius: 78, damage: 56, knockback: 260, shake: 0.008, fx: 'stone' },
    hint: 'прошивает до трёх перекрытий; тапни — рванёт на этом этаже',
    tapHint: 'тапни по экрану — бур взорвётся',
  }),

  // 20. Магнит: где лёг — или где застал тап, хоть в воздухе, — там
  // полторы секунды стоит поле: тянет к себе чужих бойцов вокруг (своих — нет)
  // и мины, отрывая от земли, потом разряд — и пойманные падают. Над водой у
  // берега — топит, под потолком — роняет с высоты (MagnetWeapon)
  new MagnetWeapon({
    id: 'magnet',
    rarity: 'rare',
    name: 'Магнит',
    icon: '🧲',
    emojiIcon: '🧲',
    iconKey: 'emoji_magnet',
    shotKey: 'emoji_magnet',
    color: 0xff5a6e,
    startAmmo: 0,
    crateAmmo: 1,
    sound: 'magnet',
    projectile: { radius: 6, windScale: 0.6, tapBoom: true, armless: true },
    explosion: MAGNET_ZAP,
    fieldWeapon: MAGNET_FIELD,
    hint: 'поле тянет чужих (своих — нет) и роняет; тапни — зависнет в воздухе',
    tapHint: 'тапни по экрану — магнит зависнет и потянет',
  }),

  // 21. Овца: бежит сама, рвётся от тапа, бойца или фитиля (SheepWeapon)
  new SheepWeapon({
    id: 'sheep',
    rarity: 'epic',
    name: 'Овца',
    icon: '🐑',
    emojiIcon: '🐑',
    iconKey: 'emoji_sheep',
    shotKey: 'emoji_sheep',
    color: 0xf4f1e8,
    startAmmo: 0,
    crateAmmo: 1,
    sound: 'sheep',
    projectile: { radius: 7, windScale: 0.4, walker: true, walkSpeed: 75, tapBoom: true, fuse: 7, trail: false },
    explosion: { radius: 46, damageRadius: 78, damage: 52, knockback: 340, shake: 0.009 },
    hint: 'бежит сама; тапни — взорвётся',
    tapHint: 'тапни по экрану — овца взорвётся',
  }),

  // 22. Лазер: тонкую стенку (до 40 px) прожигает насквозь — до двух за выстрел,
  // от толстой — рикошет, каждый отскок больнее (LaserWeapon). Прожиг — ответ
  // на замер: лучу почти никогда не хватало прямой видимости (6.5% попаданий)
  new LaserWeapon({
    id: 'laser',
    rarity: 'rare',
    name: 'Лазер',
    icon: '🔦',
    emojiIcon: '🔦',
    iconKey: 'emoji_flashlight',
    color: 0xff3b6b,
    category: 'стрелковое',
    startAmmo: 0,
    crateAmmo: 2,
    range: 1500,
    sound: 'zap',
    bounces: 3,
    bounceBonus: 10,
    burnThrough: 2,
    burnDepth: 40,
    explosion: { radius: 8, damageRadius: 26, damage: 40, knockback: 200, shake: 0.003 },
    hint: 'прожигает тонкую стенку, от толстой — рикошет: искры жгут, удар больнее',
  }),

  // 23. Ядовитый газ: тяжёлое облако оседает и стекает в низину (яму, долину,
  // к подножию), травит там три хода и стекает дальше (GasWeapon, entities/Gas.js).
  // Урон 10 → 14 по замеру: в свой ход газ почти не бил
  new GasWeapon({
    id: 'gas',
    rarity: 'rare',
    name: 'Ядовитый газ',
    icon: '☠️',
    emojiIcon: '🧪',
    iconKey: 'emoji_testtube',
    shotKey: 'emoji_testtube',
    color: 0x8fdc4a,
    startAmmo: 0,
    crateAmmo: 2,
    sound: 'gas',
    projectile: { radius: 6, windScale: 0.8, trailStyle: 'toxic' },
    explosion: { radius: 8, damageRadius: 30, damage: 10, knockback: 40, shake: 0.002, fx: 'toxic' },
    gas: { radius: 90, turns: 3, damage: 18 },
    hint: 'тяжёлый газ стекает в низину и травит там три хода',
  }),

  // 24. Не оружие, а действие хода: в партиях с тактикой есть всегда
  // (GameScene обнуляет его в остальных)
  new GuardWeapon({
    id: 'guard',
    rarity: 'common',
    name: 'Окопаться',
    icon: '🛡',
    emojiIcon: '🛡',
    iconKey: 'emoji_shield',
    color: 0x9fd2ff,
    category: 'снаряжение',
    startAmmo: null,
    sound: '',
    explosion: { radius: 0, damageRadius: 0, damage: 0, knockback: 0 },
    hint: 'вдвое уменьшает обычный урон до твоего хода',
  }),
];
