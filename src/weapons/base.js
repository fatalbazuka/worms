/**
 * Базовый класс оружия и описание его конфига.
 *
 * Оружие — это описание снаряда (projectile) + описание взрыва (explosion)
 * + поведение: fire() — что вылетает при выстреле, onDetonate() — что
 * бывает при подрыве. Наследники разложены по видам (instant.js,
 * placed.js, targeted.js, special.js), все вместе реэкспортирует
 * Weapon.js; реестр — index.js.
 *
 * Контракт со сценой (GameScene.fireActiveWorm, Projectile.detonate):
 *   fire(scene, x, y, vx, vy, owner) → массив снарядов, которые сцена
 *     положит в полёт. Пустой массив — в воздухе ничего (луч, предмет,
 *     телепорт), и TurnManager сразу переходит к разбору хода.
 *     (x, y) — точка вылета у ствола, (vx, vy) — вектор выстрела, px/с
 *     (длина = сила, не больше CFG.AIM_MAX_POWER), owner — стрелок (Worm).
 *   onDetonate(scene, projectile, x, y) → null или массив новых снарядов
 *     (бомблеты). Зовётся из Projectile.detonate, вокруг вызова в
 *     scene.blastMul — множитель тактики (×0.3 невзведённая, ×1.4 прямое).
 *
 * Показ чужого хода: при scene.replaying fire() зовут ещё раз, и выстрел
 * идёт настоящей физикой — воронки, урон, отброс (combat._replayExplode).
 * Авторитетен снимок в конце хода (net/protocol.applyState): земля
 * откатывается к точке до показа, здоровье и места берутся из снимка.
 * Правила для оружия при replaying: не убивать (смертельный урон сам
 * уходит в Worm._downInShow), бойцов с флагом down не трогать, в журналы
 * хода и счётчики своего игрока не писать.
 *
 * Сцена, которой пользуется оружие: explode, drawBeam, addMine, addSpring,
 * addGas, worms, terrain, turnRng, replaying, fx.*, rig.shake.
 */
import { rangeBlast } from '../core/rangeBalance.js';
import { Projectile } from '../entities/Projectile.js';

/**
 * Полёт снаряда (weapon.projectile). Единицы: px, секунды, px/с, рад.
 * Кроме Projectile их читает ai/ballistics.js (бот).
 * @typedef {object} ProjectileCfg
 * @property {number} radius       видимый радиус, px; по нему же «лежит ли» и «прилип ли»
 * @property {number} gravityScale множитель к CFG.GRAVITY
 * @property {number} windScale    множитель к ветру (scene.wind — ускорение, px/с²)
 * @property {number} drag         сопротивление воздуха, 1/с (экспонента за подшаг)
 * @property {number} bounciness   0 — рвётся от удара, >0 — отскакивает (доля скорости по нормали)
 * @property {number} friction     касательное трение при отскоке (доля, что остаётся)
 * @property {number} fuse         фитиль, с от вылета (0 — только от удара)
 * @property {number} digRadius    >0 — крот: бурит ходом такого радиуса, px
 * @property {number} digTime      сколько секунд роет самое большее (чует врага — рвётся раньше)
 * @property {number} pierce       >0 — гиря/бур: проламывает перекрытие на столько px вглубь
 * @property {number} [pierceTimes=1] сколько перекрытий подряд (бур)
 * @property {boolean} sticky      липучка: прилипает к первой поверхности
 * @property {number} stickFuse    фитиль липучки от прилипания, с
 * @property {number} maxBounces   >0 — попрыгунчик рвётся на этом отскоке
 * @property {Weapon|null} split   оружие осколков: тап в полёте делит на 3 (сплит-ракета)
 * @property {number} homing       >0 — доворот к врагу, рад/с, после homeDelay
 * @property {number} homeDelay    с от вылета до захвата цели
 * @property {number} [homeSpeed=380] самонаводка не медленнее, px/с
 * @property {number} boomerang    >0 — возвратное ускорение бумеранга, px/с²
 * @property {number} hitDamage    урон бумеранга каждому, кого задел (scene.boomerangHit)
 * @property {number} [backMul=1]  бумеранг: во сколько раз больнее на обратном пути
 * @property {number} [hitRadius=22] бумеранг: кого задевает, px от центра бойца
 * @property {'mine'|null} deploy  'mine' — легла и стала миной (магнитная мина)
 * @property {boolean} [walker]    овца: приземлилась — бежит сама
 * @property {number} [walkSpeed=70] скорость бега овцы, px/с
 * @property {number} [rollFuse=0] снежный ком: фитиль с первого касания пола, с
 * @property {boolean} [tapBoom]   тап в полёте (как сплит) подрывает на месте: граната,
 *                                 овца; магнит на тот же тап зависает (его onDetonate)
 * @property {number} [cruise=0]   базука: на вершине дуги (vy перестал быть < 0)
 *                                 двигатель — столько секунд летит без тяжести
 * @property {number} [cruiseBoost=1] во сколько раз скорость при зажигании
 * @property {object} [field]      поле магнита (MAGNET_FIELD): {radius, speed, stiff,
 *                                 grip, lift, mineSpeed} — стоит на месте и тянет
 *                                 (ProjectileMotion._fieldStep); время — fuse
 * @property {boolean} [armless]   тактика: не «взводится» (магнит — не взрыв)
 * @property {object} [twister]    вихрь: {life, speed, radius, height, damage, hold, fling} —
 *                                 идёт по земле и носит пойманных (ProjectileMotion._twisterStep)
 * @property {object} [bubble]     пузырь: {time, rise, drift, damage} — попал в бойца —
 *                                 тот в пузыре (Worm.trapBubble), мимо — лопнул
 * @property {object} [quake]      трясучка: {pulses, every, push, hop, damage} — толчки по
 *                                 всей карте, пока горит фитиль (ProjectileMotion._quakeStep)
 * @property {number} [smash=0]    истукан: столько раз бьёт взрывом и падает дальше,
 *                                 потом подрыв (ProjectileMotion._smash)
 * @property {string} [trailStyle] вид следа: smoke, dots, sparkle, fire, bubbles, goo,
 *                                 toxic, dust, ribbon (ProjectileView; только вид)
 * @property {boolean} trail       рисовать след
 * @property {boolean} [pointed]   своя картинка смотрит носом по курсу (иначе кувыркается)
 * @property {number} [tilt=0]     поправка поворота картинки, рад (как нарисован файл)
 */

/**
 * Взрыв (weapon.explosion; литералы того же вида — у бочек, монстров,
 * аффиксов, искр лазера). Читает GameScene.explode.
 * @typedef {object} ExplosionCfg
 * @property {number} radius       воронка в земле, px (0 — земля цела)
 * @property {number} damageRadius радиус поражения, px (обычно больше воронки)
 * @property {number} damage       урон в эпицентре, hp; к краю линейно спадает
 * @property {number} knockback    импульс отброса в эпицентре, px/с (магнит — отрицательный)
 * @property {number} [shake]      сила тряски камеры
 * @property {boolean} [pull]      без воронки (разряд магнита): тянет к точке; ящики и батуты целы
 * @property {boolean} [spareOwn]  святая: команду стрелка не ранит и не толкает
 * @property {boolean} [freeze]    снежок йети: задетый пропускает свой ход
 * @property {string} [fx]         вид взрыва (ui/Fx.explosion): fire, holy, stone, goo,
 *                                 toxic, honey; только картинка
 */

export class Weapon {
  constructor(cfg) {
    this.id = cfg.id;
    this.name = cfg.name;
    this.icon = cfg.icon ?? '•';
    this.color = cfg.color ?? 0xffffff;
    // Размер картинки снаряда на экране, px (нет — от радиуса снаряда)
    this.viewSize = cfg.viewSize ?? null;
    this.iconKey = cfg.iconKey ?? null;
    // Эмодзи-значок: пока нет нарисованной иконки, BootScene рисует её из
    // эмодзи (icon_<id>), а снаряд — shot_<id>
    this.emojiIcon = cfg.emojiIcon ?? null;
    // Картинка снаряда, если не shot_<id> (новое оружие летит эмодзи)
    this.shotKey = cfg.shotKey ?? null;
    // null = бесконечно (базука), число = стартовый запас на команду
    this.startAmmo = cfg.startAmmo ?? null;
    this.crateAmmo = cfg.crateAmmo ?? 2;   // сколько даёт ящик
    // Раздел в инвентаре: с четырьмя стволами хватало одного ряда,
    // с дюжиной нужны полки. Строка — ключ разделов ui/Inventory и ui/ShotTrace
    this.category = cfg.category ?? 'взрывное';
    // Редкость: обычное есть с начала боя, остальное падает с неба в ящиках
    // (common / rare / epic / legendary — шансы в WEAPON_RARITY, index.js)
    this.rarity = cfg.rarity ?? 'common';
    // Сколько выстрелов даёт один ход. У дробовика два, ход после первого
    // не заканчивается.
    this.shots = cfg.shots ?? 1;
    // Мгновенное оружие: попадание считается лучом сразу, снаряда нет
    this.instant = cfg.instant ?? false;
    // Сколько секунд даётся на отход после применения. Нужно тому, что
    // кладётся под ноги: иначе ход кончается там же, где лежит заряд
    // (обычно CFG.RETREAT_TIME).
    this.retreat = cfg.retreat ?? 0;
    // Без отхода после выстрела (тактика): «Окопаться» кончает ход сразу
    this.noRetreat = cfg.noRetreat ?? false;
    // Что оружие делает — одной строкой: игрок видит её, когда берёт ствол
    // в руки (Hud.weaponTip). tapHint — строка подсказки, пока снаряд в
    // полёте и тап по экрану что-то делает (Hud._hintLine). Обе — ключи
    // перевода (src/i18n/en.js)
    this.hint = cfg.hint ?? '';
    this.tapHint = cfg.tapHint ?? '';
    // Звук выстрела (audio/Sfx.js; combat.fireActiveWorm): у ракеты — рёв
    // запуска, у гранаты — бросок, у биты — взмах. '' — молчит (у оружия
    // свой звук в fire), не задан — обычный 'shot'. Только звук
    this.sound = cfg.sound ?? 'shot';
    this.landSound = cfg.landSound ?? 'thunk';   // удар о землю без взрыва: липучка, гиря, мина, истукан

    /** @type {ProjectileCfg} */
    this.projectile = Object.assign({
      radius: 4,          // визуальный радиус
      gravityScale: 1,    // множитель к CFG.GRAVITY
      windScale: 1,       // множитель к ветру
      drag: 0,            // экспоненциальное сопротивление воздуха, 1/с
      bounciness: 0,      // 0 = взрывается от удара, >0 = отскакивает
      friction: 0.75,     // касательное трение при отскоке
      fuse: 0,            // сек до самоподрыва (0 = только от удара)
      digRadius: 0,       // >0 — бурит землю вместо взрыва при касании
      digTime: 0,         // сколько секунд бурит
      pierce: 0,          // >0 — первый пол пробивает на столько px вглубь (гиря)
      sticky: false,      // прилипает к первой же поверхности (липкая бомба)
      stickFuse: 0,       // сек от прилипания до взрыва
      maxBounces: 0,      // >0 — рвётся на этом отскоке (попрыгунчик)
      split: null,        // оружие осколков: тап в полёте делит на 3 (сплит-ракета)
      homing: 0,          // >0 — через homeDelay с доворачивает к врагу, рад/с
      homeDelay: 0.6,
      boomerang: 0,       // >0 — возвратное ускорение бумеранга, px/с²
      hitDamage: 0,       // урон бумеранга по каждому, кого задел
      deploy: null,       // 'mine' — на земле становится миной (магнитная мина)
      cruise: 0,          // >0 — базука: с вершины дуги летит прямо столько секунд
      cruiseBoost: 1,     // рывок скорости при зажигании двигателя
      trail: true,
    }, cfg.projectile);

    /** @type {ExplosionCfg} */
    this.explosion = Object.assign({
      radius: 40,         // радиус воронки в земле
      damageRadius: 70,   // радиус поражения (обычно больше воронки)
      damage: 45,         // урон в эпицентре, дальше линейно спадает
      knockback: 300,     // импульс отбрасывания в эпицентре
      shake: 0.006,
    }, cfg.explosion);
  }

  /** Снаряды, вылетающие при выстреле. Обычно один (см. контракт в шапке). */
  fire(scene, x, y, vx, vy, owner) {
    return [new Projectile(scene, x, y, vx, vy, this, owner)];
  }

  /**
   * Реакция на касание земли / истечение фитиля.
   * По умолчанию — взрыв. Может вернуть массив новых снарядов.
   */
  onDetonate(scene, projectile, x, y) {
    scene.explode(x, y, rangeBlast(scene, this.explosion, this), projectile.owner);
    return null;
  }
}
