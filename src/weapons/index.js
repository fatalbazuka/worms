/**
 * Реестр оружия: WEAPONS (индекс в массиве — номер оружия в сети),
 * WEAPONS_BY_ID, подснаряды (BOMBLET, SPLITLET, AIR_MISSILE, поле магнита
 * MAGNET_FIELD, идол истукана STATUE) и редкости ящиков WEAPON_RARITY.
 *
 * Только вид и звук (на бой не влияют): sound — звук выстрела (Sfx; '' —
 * без звука, свой звук у самого оружия), projectile.trailStyle — след
 * (ProjectileView), explosion.fx — вид взрыва (Fx.explosion).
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
 *   • hint — что делает, одной строкой (видна, когда берёшь в руки);
 *     tapHint — если тап в полёте что-то делает; обе — тоже в en.js;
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
  HolyWeapon, MagnetWeapon, FireWeapon, TwisterWeapon, BubbleWeapon, QuakeWeapon, DropWeapon,
  UppercutWeapon, PlungerWeapon, SwapWeapon,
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

/**
 * Разряд магнита: взрыв без воронки, когда поле гаснет. Общий объект у
 * магнита и его поля — по нему _noteHit и tools/sim узнают, чей удар.
 */
const MAGNET_ZAP = { radius: 0, damageRadius: 60, damage: 14, knockback: 0, pull: true, shake: 0.005 };

/**
 * Поле магнита: ставит MagnetWeapon.onDetonate там, где магнит лёг (или
 * завис по тапу). Само не летит; полторы секунды (fuse) тянет бойцов и
 * мины (ProjectileMotion._fieldStep), потом разряд MAGNET_ZAP.
 *   radius — кого ловит, px; speed — тянет не быстрее, px/с; stiff — у самой
 *   точки медленнее (скорость = расстояние × stiff); grip — как быстро
 *   скорость бойца доводится до нужной, 1/с; lift — точка тяги выше
 *   магнита (магнит на полу отрывает бойцов от земли); mineSpeed — мины, px/с.
 */
const MAGNET_FIELD = new Weapon({
  id: 'magnetfield',
  name: 'Магнит',
  icon: '🧲',
  emojiIcon: '🧲',
  shotKey: 'emoji_magnet',
  color: 0xff5a6e,
  projectile: {
    radius: 8, gravityScale: 0, windScale: 0, fuse: 1.6, trail: false,
    field: { radius: 220, speed: 480, stiff: 7, grip: 12, lift: 22, mineSpeed: 220 },
  },
  explosion: MAGNET_ZAP,
});

/**
 * Истукан (DropWeapon): каменный идол с неба. smash — сколько раз бьёт
 * взрывом и проваливается дальше, прежде чем рвануть последним ударом
 * (ProjectileMotion._smash). Общий объект: по нему трек зрителя (weaponById)
 * узнаёт снаряд.
 */
const STATUE = new Weapon({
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
const NO_BLAST = { radius: 0, damageRadius: 0, damage: 0, knockback: 0, shake: 0 };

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
    hint: 'отскакивает, взрыв через 3 с — или тапни, и рванёт сразу',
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
    projectile: { radius: 6, windScale: 0.8, trailStyle: 'dots' },
    explosion: { radius: 26, damageRadius: 46, damage: 22, knockback: 180, shake: 0.004 },
    clusterCount: 5,
    clusterSpeed: 250,
    bombletWeapon: BOMBLET,
    hint: 'взрыв и пять бомблетов веером',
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
    hint: 'скачет от стен, рвётся о бойца или на пятом отскоке',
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
    hint: 'огромный взрыв; своих не ранит, а лечит на 20',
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
    explosion: { radius: 36, damageRadius: 64, damage: 40, knockback: 280, shake: 0.006 },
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
    // Одна дробина; попавшие в одного бойца складываются (InstantWeapon.fire)
    explosion: { radius: 7, damageRadius: 26, damage: 8, knockback: 80, shake: 0.003 },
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
    explosion: { radius: 46, damageRadius: 84, damage: 50, knockback: 380, shake: 0.008 },
    hint: 'ложится миной и ползёт к врагу рядом',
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
    sound: 'swing',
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
    crateAmmo: 1,
    reach: 900,
    sound: '',
    explosion: { radius: 0, damageRadius: 0, damage: 0, knockback: 0, shake: 0 },
    hint: 'перенос в точку прицела; на этом ход кончается',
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
    explosion: { radius: 42, damageRadius: 76, damage: 46, knockback: 320, shake: 0.007, fx: 'goo' },
    hint: 'липнет к стене или потолку, взрыв через 3 с',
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
    sound: 'swing',
    projectile: { radius: 6, windScale: 0.15, gravityScale: 0, boomerang: 900, hitDamage: 28, trailStyle: 'ribbon' },
    explosion: { radius: 0, damageRadius: 0, damage: 0, knockback: 0, shake: 0 },
    hint: 'бьёт каждого по пути туда и обратно',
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
    sound: 'toss',
    projectile: { radius: 6, windScale: 0.7, trailStyle: 'dots' },
    explosion: { radius: 14, damageRadius: 30, damage: 8, knockback: 90, shake: 0.003, fx: 'honey' },
    clusterCount: 6,
    clusterSpeed: 230,
    bombletWeapon: BEE,
    hint: 'улей: шесть пчёл сами летят к врагам',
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
    sound: 'toss',
    projectile: { radius: 6, windScale: 0.1, gravityScale: 1.3, pierce: 44, pierceTimes: 3, trail: false },
    explosion: { radius: 40, damageRadius: 68, damage: 44, knockback: 260, shake: 0.008, fx: 'stone' },
    hint: 'прошивает до трёх перекрытий насквозь',
  }),

  // 20. Магнит: где лёг — или где застал тап, хоть в воздухе, — там
  // полторы секунды стоит поле: тянет к себе всех бойцов вокруг (и своих) и
  // мины, отрывая от земли, потом разряд — и пойманные падают. Над водой у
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
    sound: 'toss',
    projectile: { radius: 6, windScale: 0.6, tapBoom: true, armless: true },
    explosion: MAGNET_ZAP,
    fieldWeapon: MAGNET_FIELD,
    hint: 'поле тянет всех рядом и роняет; тапни — зависнет в воздухе',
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
    sound: 'toss',
    projectile: { radius: 7, windScale: 0.4, walker: true, walkSpeed: 75, tapBoom: true, fuse: 7, trail: false },
    explosion: { radius: 46, damageRadius: 78, damage: 52, knockback: 340, shake: 0.009 },
    hint: 'бежит сама; тапни — взорвётся',
    tapHint: 'тапни по экрану — овца взорвётся',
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
    sound: 'zap',
    bounces: 3,
    bounceBonus: 10,
    explosion: { radius: 8, damageRadius: 22, damage: 28, knockback: 150, shake: 0.003 },
    hint: 'луч с рикошетами: каждый отскок больнее',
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
    sound: 'toss',
    projectile: { radius: 6, windScale: 0.8, trailStyle: 'toxic' },
    explosion: { radius: 8, damageRadius: 24, damage: 4, knockback: 40, shake: 0.002, fx: 'toxic' },
    gas: { radius: 72, turns: 3, damage: 10 },
    hint: 'облако травит всех внутри три хода',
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
    hint: 'урон вдвое меньше до твоего хода',
  }),

  // --- COMPAT 5: оружие со своими механиками (net/compat.js) ---

  // 25. Перчик: взрыв поменьше, зато земля вокруг горит два хода (FireWeapon)
  new FireWeapon({
    id: 'pepper',
    rarity: 'rare',
    name: 'Перчик',
    icon: '🌶',
    emojiIcon: '🌶️',
    iconKey: 'emoji_pepper',
    shotKey: 'emoji_pepper',
    color: 0xff4a2a,
    startAmmo: 0,
    crateAmmo: 1,
    sound: 'toss',
    projectile: { radius: 6, windScale: 0.7, trailStyle: 'fire' },
    explosion: { radius: 20, damageRadius: 46, damage: 22, knockback: 200, shake: 0.004, fx: 'fire' },
    flames: { patches: 5, step: 26, r: 14, turns: 2, damage: 9 },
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
    shotKey: 'emoji_tornado',
    color: 0xbfd8e8,
    startAmmo: 0,
    crateAmmo: 1,
    sound: '',
    projectile: {
      radius: 16, gravityScale: 0, windScale: 0, trail: false, armless: true,
      twister: { life: 2.6, speed: 200, radius: 30, height: 96, damage: 15, hold: 1.1, fling: 440 },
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
    shotKey: 'emoji_bubbles',
    color: 0x9fe3ff,
    startAmmo: 0,
    crateAmmo: 1,
    sound: 'blub',
    projectile: {
      radius: 9, windScale: 0.9, gravityScale: 0.45, drag: 0.35, armless: true, trailStyle: 'bubbles',
      bubble: { time: 2.4, rise: 100, drift: 0.4, damage: 6 },
    },
    explosion: NO_BLAST,
    hint: 'запирает бойца в пузырь: всплывёт, лопнет — и вниз',
  }),

  // 28. Вантуз: присосался к бойцу — дёрнул к себе (PlungerWeapon)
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
    sound: '',
    range: 540,
    pull: 560,
    lift: 300,
    explosion: { radius: 0, damageRadius: 0, damage: 14, knockback: 0, shake: 0.003 },
    hint: 'присасывается к бойцу и дёргает его к тебе',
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
    crateAmmo: 1,
    sound: '',
    range: 900,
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
      quake: { pulses: 5, every: 0.34, push: 240, hop: 190, damage: 10 },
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
    sound: 'swing',
    explosion: { radius: 0, damageRadius: 40, damage: 20, knockback: 760, shake: 0.005 },
    hint: 'удар снизу: сосед в упор взлетает в небо',
  }),

  // Новое — только сюда, в конец (см. шапку)
];

export const WEAPONS_BY_ID = Object.fromEntries(WEAPONS.map((w) => [w.id, w]));
export { BOMBLET, AIR_MISSILE, SPLITLET, MAGNET_FIELD, STATUE };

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
