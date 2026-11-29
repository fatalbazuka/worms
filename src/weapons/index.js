/**
 * Реестр оружия: WEAPONS (индекс в массиве — номер оружия в сети),
 * WEAPONS_BY_ID, подснаряды (BOMBLET, SPLITLET, AIR_MISSILE) и редкости
 * ящиков WEAPON_RARITY.
 *
 * ТОЛЬКО ДОПИСЫВАТЬ В КОНЕЦ. Номер оружия — его индекс здесь, и он
 * зашит повсюду: в сетевых командах (cmd.weapon) и записях ходов, в строках
 * патронов снимка (ammo[team][index]) и их свёртке (net/protocol.mixAmmo:
 * первые LEGACY_WEAPONS = 18 строк считаются по-старому), в ящиках
 * (crate.weaponIndex), в истории дуэлей на сервере, в арсенале боя
 * (core/loadout перебирает WEAPONS по порядку). Вставить новое в середину
 * или переставить — сломать начатые партии и дуэли. Удалять тоже нельзя:
 * ненужное оружие получает startAmmo 0 и пропадает из ящиков иначе.
 *
 * Новое оружие — чек-лист:
 *   • объект в конец WEAPONS (класс из Weapon.js или новый наследник);
 *   • name — русская строка интерфейса: перевод в src/i18n/en.js;
 *   • картинки: iconKey/spriteKey/shotKey или emojiIcon (BootScene рисует
 *     icon_<id> из эмодзи), острая ракета — projectile.pointed/tilt;
 *   • startAmmo (null — бесконечно, 0 — только из ящиков и арсенала),
 *     crateAmmo, rarity — шансы ящика и состав арсенала;
 *   • бот: ai/Bot.js (вид по instanceof, kindOf) и ai/ballistics.js
 *     (simulateFlight должен знать новые повадки projectile);
 *   • core/loadout.js NOT_IN_LOADOUT, если в арсенал боя не годится;
 *   • tests/weapons.mjs — проверка по смыслу оружия.
 * Клавиши 1…0 (GameScene) выбирают только первые десять; остальное —
 * из арсенала и полосы HUD.
 *
 * spriteKey — спрайтшит снаряда, iconKey — иконка для панели.
 * rotational: true означает, что кадры спрайтшита это 32 предрассчитанных
 * поворота (кадр выбирается по направлению полёта), иначе кадры крутятся
 * как обычная анимация — снаряд кувыркается.
 *
 * Подснаряды — общие объекты: tools/sim/agent.js узнаёт по ним (по
 * объекту explosion), чей это взрыв. Не пересоздавать на каждый выстрел.
 */
import { CFG } from '../config.js';
import {
  Weapon, ClusterWeapon, PlacedWeapon, InstantWeapon, BatWeapon, MineWeapon,
  AirstrikeWeapon, TeleportWeapon, SpringWeapon, LaserWeapon, SheepWeapon, GasWeapon, GuardWeapon,
} from './Weapon.js';

// ------------------------------------------------------------- подснаряды

/** Бомблет кассеты. */
const BOMBLET = new Weapon({
  id: 'bomblet',
  name: 'Бомблет',
  icon: '·',
  color: 0xffc36b,
  spriteKey: 'proj_bomblet',
  projectile: { radius: 3, windScale: 0.6, trail: false },
  explosion: { radius: 22, damageRadius: 40, damage: 18, knockback: 190, shake: 0.003 },
});

/** Осколок сплит-ракеты: одна из трёх после тапа в полёте. */
const SPLITLET = new Weapon({
  id: 'splitlet',
  name: 'Осколок ракеты',
  icon: '·',
  color: 0x9fd2ff,
  spriteKey: 'proj_mortar',
  projectile: { radius: 4, windScale: 0.6, trail: true, pointed: true },
  explosion: { radius: 28, damageRadius: 52, damage: 26, knockback: 220, shake: 0.004 },
});

/** Ракета авиаудара: падает почти отвесно, ветер её едва сносит. */
const AIR_MISSILE = new Weapon({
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
const BEE = new Weapon({
  id: 'bee',
  name: 'Пчела',
  icon: '🐝',
  emojiIcon: '🐝',
  shotKey: 'emoji_bee',
  color: 0xffd23f,
  projectile: { radius: 3, windScale: 0.15, gravityScale: 0.35, homing: 4.2, homeDelay: 0.25, homeSpeed: 240, trail: false },
  explosion: { radius: 7, damageRadius: 26, damage: 9, knockback: 70, shake: 0.002 },
});

// ---------------------------------------------------------------- реестр

export const WEAPONS = [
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
    projectile: { radius: 5, windScale: 1, gravityScale: 1, pointed: true },
    explosion: { radius: 40, damageRadius: 72, damage: 45, knockback: 300, shake: 0.006 },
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
    projectile: {
      radius: 5, windScale: 0.35, bounciness: 0.45, friction: 0.72, fuse: 3,
    },
    explosion: { radius: 46, damageRadius: 80, damage: 50, knockback: 340, shake: 0.007 },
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
    projectile: { radius: 6, windScale: 0.8 },
    explosion: { radius: 26, damageRadius: 46, damage: 22, knockback: 180, shake: 0.004 },
    clusterCount: 5,
    clusterSpeed: 250,
    bombletWeapon: BOMBLET,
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
      digRadius: 9, digTime: 0.55, pointed: true,
    },
    explosion: { radius: 52, damageRadius: 78, damage: 40, knockback: 260, shake: 0.008 },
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
      radius: 5, windScale: 0.3, bounciness: 0.95, friction: 0.97, maxBounces: 5,
    },
    explosion: { radius: 46, damageRadius: 84, damage: 55, knockback: 420, shake: 0.009 },
  }),

  // 5. Святая граната: три секунды ожидания и очень большая воронка.
  // Дорогая по патронам намеренно — это оружие «на один раз».
  new Weapon({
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
      radius: 7, windScale: 0.3, bounciness: 0.45, friction: 0.7, fuse: 3,
    },
    explosion: { radius: 88, damageRadius: 150, damage: 95, knockback: 620, shake: 0.02 },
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
    projectile: {
      radius: 6, windScale: 0, drag: 4, fuse: 4, trail: false,
    },
    explosion: { radius: 72, damageRadius: 120, damage: 85, knockback: 520, shake: 0.016 },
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
    projectile: { radius: 5, windScale: 0.8, gravityScale: 1, split: SPLITLET, pointed: true },
    explosion: { radius: 36, damageRadius: 64, damage: 40, knockback: 280, shake: 0.006 },
  }),

  // 8. Дробовик: два выстрела за ход, попадание считается сразу. Ветер и
  // дальность на него не влияют — это оружие ближней перестрелки.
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
    explosion: { radius: 16, damageRadius: 34, damage: 26, knockback: 190, shake: 0.003 },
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
    projectile: { radius: 6, windScale: 0.4, deploy: 'mine' },
    explosion: { radius: 46, damageRadius: 84, damage: 50, knockback: 380, shake: 0.008 },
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
    explosion: { radius: 0, damageRadius: 46, damage: 24, knockback: 700, shake: 0.004 },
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
    crateAmmo: 1,
    reach: 900,
    explosion: { radius: 0, damageRadius: 0, damage: 0, knockback: 0, shake: 0 },
  }),

  // --- Оружие башни: всё про этажи ---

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
    projectile: { radius: 7, windScale: 0, gravityScale: 1.5, pierce: 64, trail: false },
    explosion: { radius: 36, damageRadius: 66, damage: 50, knockback: 280, shake: 0.009 },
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
    projectile: { radius: 6, windScale: 0.5, sticky: true, stickFuse: 3 },
    explosion: { radius: 42, damageRadius: 76, damage: 46, knockback: 320, shake: 0.007 },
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
    explosion: { radius: 0, damageRadius: 0, damage: 0, knockback: 0, shake: 0 },
  }),

  // 16. Бумеранг: летит по прицелу, тормозит и возвращается. Бьёт каждого на
  // пути туда и обратно — достаёт того, кто спрятался за углом. Стена его ловит.
  new Weapon({
    id: 'boomerang',
    name: 'Бумеранг',
    icon: '⟲',
    color: 0xd99a4e,
    category: 'стрелковое',
    rarity: 'epic',
    startAmmo: 0,
    crateAmmo: 2,
    projectile: { radius: 6, windScale: 0.15, gravityScale: 0, boomerang: 900, hitDamage: 28 },
    explosion: { radius: 0, damageRadius: 0, damage: 0, knockback: 0, shake: 0 },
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
    projectile: { radius: 5, windScale: 0.6, homing: 3.0, homeDelay: 0.6, pointed: true },
    explosion: { radius: 40, damageRadius: 72, damage: 45, knockback: 300, shake: 0.007 },
  }),

  // --- Новые стволы (после LEGACY_WEAPONS = 18) ---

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
    crateAmmo: 1,
    projectile: { radius: 6, windScale: 0.7 },
    explosion: { radius: 14, damageRadius: 30, damage: 8, knockback: 90, shake: 0.003 },
    clusterCount: 6,
    clusterSpeed: 230,
    bombletWeapon: BEE,
  }),

  // 19. Бур: падает и прошивает до трёх перекрытий насквозь, взрывается ниже.
  // Достать того, кто засел под потолком этажом ниже.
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
    projectile: { radius: 6, windScale: 0.1, gravityScale: 1.3, pierce: 44, pierceTimes: 3, trail: false },
    explosion: { radius: 40, damageRadius: 68, damage: 44, knockback: 260, shake: 0.008 },
  }),

  // 20. Магнит: не взрывает землю, а тянет бойцов к точке падения. Попал над
  // краем этажа — соперник сам съезжает вниз, в воду или под удар.
  new Weapon({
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
    projectile: { radius: 6, windScale: 0.6 },
    explosion: { radius: 0, damageRadius: 150, damage: 6, knockback: -520, pull: true, shake: 0.004 },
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
    projectile: { radius: 7, windScale: 0.4, walker: true, walkSpeed: 75, tapBoom: true, fuse: 7, trail: false },
    explosion: { radius: 46, damageRadius: 78, damage: 52, knockback: 340, shake: 0.009 },
  }),

  // 22. Лазер: луч с рикошетами, каждый отскок больнее (LaserWeapon)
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
    crateAmmo: 1,
    range: 1500,
    bounces: 3,
    bounceBonus: 10,
    explosion: { radius: 8, damageRadius: 22, damage: 28, knockback: 150, shake: 0.003 },
  }),

  // 23. Ядовитый газ: облако травит несколько ходов (GasWeapon)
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
    crateAmmo: 1,
    projectile: { radius: 6, windScale: 0.8 },
    explosion: { radius: 8, damageRadius: 24, damage: 4, knockback: 40, shake: 0.002 },
    gas: { radius: 72, turns: 3, damage: 10 },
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
    explosion: { radius: 0, damageRadius: 0, damage: 0, knockback: 0 },
  }),

  // Новое — только сюда, в конец (см. шапку)
];

export const WEAPONS_BY_ID = Object.fromEntries(WEAPONS.map((w) => [w.id, w]));
export { BOMBLET, AIR_MISSILE, SPLITLET };

/**
 * Редкость оружия: шанс в ящике (odds, %), цвет рамки ящика (color) и
 * надписи (text). name — русская строка интерфейса.
 */
export const WEAPON_RARITY = {
  common: { name: 'обычное', odds: 52, color: 0xd9c7a3, text: '#e8dcc5' },
  rare: { name: 'редкое', odds: 30, color: 0x6fb7ff, text: '#8cc8ff' },
  epic: { name: 'эпическое', odds: 14, color: 0xc58bff, text: '#d3a8ff' },
  legendary: { name: 'легендарное', odds: 4, color: 0xffc23a, text: '#ffd166' },
};
