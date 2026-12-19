/**
 * Описания оружия 0–12 реестра WEAPONS (src/weapons/index.js), по порядку номеров.
 * Классика: базука, граната, кассета, крот, банан, святая граната, динамит,
 * сплит-ракета, дробовик, магнитная мина, бита, авиаудар, телепорт.
 *
 * Экспорт: CLASSIC — массив; index.js раскладывает группы в WEAPONS подряд.
 * Подводный камень: номер оружия — его место в WEAPONS, он уходит в сеть и в записи
 * дуэлей. Внутри группы ничего не вставлять и не переставлять; новое оружие — только
 * в конец последней группы (см. шапку index.js).
 */
import { CFG } from '../../config.js';
import {
  Weapon, ClusterWeapon, HolyWeapon, PlacedWeapon, InstantWeapon, MineWeapon, BatWeapon,
  AirstrikeWeapon, TeleportWeapon,
} from '../Weapon.js';
import { BOMBLET, SPLITLET, AIR_MISSILE } from './subshots.js';

export const CLASSIC = [
  // 0
  new Weapon({
    id: 'bazooka',
    rarity: 'common',
    name: 'Базука',
    icon: '➶',
    color: 0xffe066,
    spriteKey: 'proj_bazooka',
    iconKey: 'icon_bazooka',
    rotational: true,
    startAmmo: null,                       // базука всегда есть
    // Реактивная: на вершине дуги (выстрел вниз — сразу) включается
    // двигатель — рывок ×1.15 и почти полсекунды полёта по прямой без
    // тяжести. Навесом — дуга с «полкой» наверху, настильно — прямой
    // выстрел вдаль (ProjectileMotion._ignite)
    sound: 'launch',
    projectile: { radius: 5, windScale: 1, gravityScale: 1, pointed: true, cruise: 0.45, cruiseBoost: 1.15, trailStyle: 'smoke' },
    explosion: { radius: 40, damageRadius: 72, damage: 45, knockback: 300, shake: 0.006 },
    hint: 'на вершине дуги включается двигатель — дальше летит прямо',
  }),

  // 1
  new Weapon({
    id: 'grenade',
    rarity: 'common',
    name: 'Граната',
    icon: '◕',
    color: 0x8ee06a,
    spriteKey: 'proj_grenade',
    iconKey: 'icon_grenade',
    startAmmo: 3,
    // Секунды до взрыва видны цифрой над ней; тап по экрану — взрыв сразу,
    // где бы ни была: в воздухе над головой врага или докатившись
    sound: 'toss',
    projectile: {
      radius: 5, windScale: 0.35, bounciness: 0.45, friction: 0.72, fuse: 3, tapBoom: true, trailStyle: 'dots',
    },
    explosion: { radius: 46, damageRadius: 80, damage: 50, knockback: 340, shake: 0.007 },
    hint: 'отскакивает; взрыв через 3 с, при попадании в бойца или по тапу',
    tapHint: 'тапни по экрану — граната взорвётся',
  }),

  // 2
  new ClusterWeapon({
    id: 'cluster',
    rarity: 'common',
    name: 'Кассета',
    icon: '❋',
    color: 0xff8ad4,
    spriteKey: 'proj_cluster',
    iconKey: 'icon_cluster',
    startAmmo: 1,
    sound: 'toss',
    // Тап в полёте — раскрывается в воздухе (tapBoom: тот же сетевой тап, что у
    // гранаты): бомблеты сыплются сверху на того, кто спрятался за бугром
    projectile: { radius: 6, windScale: 0.8, tapBoom: true, trailStyle: 'dots' },
    explosion: { radius: 26, damageRadius: 50, damage: 26, knockback: 180, shake: 0.004 },
    clusterCount: 5,
    clusterSpeed: 250,
    bombletWeapon: BOMBLET,
    hint: 'взрыв и пять бомблетов; тапни — раскроется в воздухе',
    tapHint: 'тапни по экрану — кассета раскроется',
  }),

  // 3
  new Weapon({
    id: 'mole',
    rarity: 'rare',
    name: 'Крот',
    icon: '⇩',
    color: 0xc0c8d8,
    spriteKey: 'proj_mole',
    iconKey: 'icon_mole',
    startAmmo: 0,
    projectile: {
      radius: 6, windScale: 0.15, gravityScale: 1.15,
      digRadius: 9, digTime: 0.55, pointed: true, trailStyle: 'dust',
    },
    sound: 'launch',
    explosion: { radius: 52, damageRadius: 78, damage: 40, knockback: 260, shake: 0.008 },
    hint: 'вгрызается в землю и рвётся в толще',
  }),

  // 4. Банан прыгуч до неприличия: попасть им — вопрос чтения рельефа,
  // зато прилетает больно.
  new Weapon({
    id: 'banana',
    rarity: 'rare',
    name: 'Попрыгунчик',
    icon: '⌒',
    color: 0xf7e14a,
    spriteKey: 'proj_banana',
    iconKey: 'icon_banana',
    startAmmo: 0,
    crateAmmo: 1,
    // Резиновый: от стен и потолков отскакивает почти без потерь, рвётся,
    // коснувшись бойца, или на пятом отскоке
    projectile: {
      radius: 5, windScale: 0.3, bounciness: 0.95, friction: 0.97, maxBounces: 5, trailStyle: 'dots',
    },
    sound: 'boing',
    explosion: { radius: 46, damageRadius: 84, damage: 55, knockback: 420, shake: 0.009 },
    hint: 'скачет от стен, рвётся о бойца или после серии отскоков',
  }),

  // 5. Святая граната: три секунды ожидания и очень большая воронка.
  // Дорогая по патронам намеренно — это оружие «на один раз». Своих не
  // ранит и не толкает (spareOwn), а лечит на 20 (HolyWeapon): её можно
  // бросить в свалку, где стоят и свои
  new HolyWeapon({
    id: 'holy',
    rarity: 'legendary',
    name: 'Святая',
    icon: '✚',
    color: 0xffe9a8,
    spriteKey: 'proj_holy',
    iconKey: 'icon_holy',
    startAmmo: 0,
    crateAmmo: 1,
    projectile: {
      radius: 7, windScale: 0.3, bounciness: 0.45, friction: 0.7, fuse: 3, trailStyle: 'sparkle',
    },
    sound: 'choir',
    explosion: { radius: 88, damageRadius: 150, damage: 95, knockback: 620, shake: 0.02, spareOwn: true, fx: 'holy' },
    heal: 20,
    hint: 'взрыв по фитилю или при попадании в бойца; своих лечит на 20',
  }),

  // 6. Динамит кладётся под ноги: сила заряда не важна, важно успеть отойти.
  new PlacedWeapon({
    id: 'dynamite',
    rarity: 'rare',
    name: 'Динамит',
    icon: '❚',
    color: 0xff6b4a,
    spriteKey: 'proj_dynamite',
    iconKey: 'icon_dynamite',
    category: 'снаряжение',
    startAmmo: 0,
    retreat: CFG.RETREAT_TIME,
    sound: 'fuse',
    projectile: {
      radius: 6, windScale: 0, drag: 4, fuse: 4, trail: false,
    },
    explosion: { radius: 72, damageRadius: 120, damage: 85, knockback: 520, shake: 0.016 },
    hint: 'кладётся под ноги: 4 секунды, чтобы уйти',
  }),

  // 7. Сплит-ракета (id 'mortar' — от мортиры, что стояла на этом месте):
  // летит как базука, тап по экрану в полёте — делится на три веером по
  // курсу. Не тапнул — рвётся при ударе одна.
  new Weapon({
    id: 'mortar',
    name: 'Сплит-ракета',
    icon: '◭',
    color: 0x9fd2ff,
    spriteKey: 'proj_mortar',
    iconKey: 'icon_mortar',
    rarity: 'rare',
    startAmmo: 0,
    crateAmmo: 2,
    sound: 'launch',
    projectile: { radius: 5, windScale: 0.8, gravityScale: 1, split: SPLITLET, pointed: true, trailStyle: 'smoke' },
    explosion: { radius: 36, damageRadius: 64, damage: 46, knockback: 280, shake: 0.006 },
    hint: 'тапни в полёте — разделится на три',
    tapHint: 'тапни по экрану — ракета разделится на три',
  }),

  // 8. Дробовик: два выстрела за ход, попадание считается сразу. Ветер на
  // него не влияет. Дробь — три луча веером: вплотную в бойца ложатся все
  // три (8 × 3), за пару сотен пикселей — одна. Оружие ближней перестрелки
  new InstantWeapon({
    id: 'shotgun',
    rarity: 'common',
    name: 'Дробовик',
    icon: '⋙',
    color: 0xffcf7a,
    iconKey: 'icon_shotgun',
    category: 'стрелковое',
    startAmmo: 2,
    shots: 2,
    range: 700,
    pellets: 3,
    spread: 0.07,
    // Одна дробина; попавшие в одного бойца складываются (InstantWeapon.fire).
    // Урон 8 → 11 по замеру баланса: 3 × 2 дробины давали меньше одной базуки
    explosion: { radius: 7, damageRadius: 28, damage: 16, knockback: 110, shake: 0.003 },
    hint: 'дробь веером, два выстрела: вплотную бьёт втрое сильнее',
  }),

  // 9. Магнитная мина: бросается рогаткой, где легла — там мина; взвелась —
  // ползёт к врагу. Остаётся лежать между ходами.
  new MineWeapon({
    id: 'mine',
    rarity: 'rare',
    name: 'Магнитная мина',
    icon: '◉',
    color: 0xb04040,
    iconKey: 'icon_mine',
    category: 'снаряжение',
    startAmmo: 0,
    crateAmmo: 2,
    sound: 'toss',
    projectile: { radius: 6, windScale: 0.4, deploy: 'mine' },
    explosion: { radius: 46, damageRadius: 84, damage: 60, knockback: 380, shake: 0.008 },
    hint: 'на земле становится миной и ползёт к врагу; прямое попадание взрывает её',
  }),

  // 10. Бита: земля цела, зато сосед летит. Дешёвый способ утопить.
  new BatWeapon({
    id: 'bat',
    rarity: 'common',
    name: 'Бита',
    icon: '↷',
    color: 0xc98b5a,
    iconKey: 'icon_bat',
    category: 'ближний бой',
    startAmmo: 1,
    range: 60,
    sound: 'batHit',
    explosion: { radius: 0, damageRadius: 46, damage: 24, knockback: 700, shake: 0.004 },
    hint: 'сносит соседа далеко — в воду или с обрыва',
  }),

  // 11. Авиаудар: пять ракет почти отвесно на точку прицела. На широкой карте
  // сторона — куда смотрит ствол, дальность — сила заряда; на башне точка —
  // куда показывает прицел, этажи выше ракеты пролетают (AirstrikeWeapon).
  new AirstrikeWeapon({
    id: 'airstrike',
    rarity: 'epic',
    name: 'Авиаудар',
    icon: '✈',
    color: 0x9fd2ff,
    iconKey: 'icon_airstrike',
    category: 'авиация',
    startAmmo: 0,
    crateAmmo: 1,
    reach: 1500,
    missiles: 5,
    spacing: 28,
    missileWeapon: AIR_MISSILE,
    sound: 'whistle',
    hint: 'пять ракет с неба на точку прицела',
  }),

  // 12. Телепорт: туда, куда смотрит ствол, на расстояние по силе заряда.
  // Уйти из-под обстрела, забраться на скалу, встать за спину — и ход
  // на этом кончается.
  new TeleportWeapon({
    id: 'teleport',
    rarity: 'rare',
    name: 'Телепорт',
    icon: '◌',
    color: 0x9fd2ff,
    iconKey: 'icon_teleport',
    category: 'снаряжение',
    startAmmo: 0,
    crateAmmo: 2,
    reach: 900,
    sound: '',
    explosion: { radius: 0, damageRadius: 0, damage: 0, knockback: 0, shake: 0 },
    hint: 'перенос в точку прицела; на этом ход кончается',
  }),
];
