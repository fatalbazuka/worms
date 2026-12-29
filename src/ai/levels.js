import {
  InstantWeapon, BatWeapon, PlacedWeapon, MineWeapon, AirstrikeWeapon, TeleportWeapon,
  PlungerWeapon, SwapWeapon, TwisterWeapon, BubbleWeapon, QuakeWeapon, LaserWeapon, GuardWeapon,
} from '../weapons/Weapon.js';
import { ChainWeapon, VoodooWeapon, GhostWeapon, EarthWeapon } from '../weapons/novel.js';

/**
 * Уровни бота и его справочник стволов — данные без логики хода.
 *
 * Экспорты: BOT_LEVELS (реэкспортируется из Bot.js — оттуда его и берут
 * MenuScene, tools/sim, тесты), AMMO_COST, MOVE_WEAPONS, kindOf.
 *
 * Подводные камни:
 *   • id уровней хранятся и ходят по сети: в описаниях миссий, испытаний и
 *     «Подъёма» (teams[].level), в сохранённом выборе меню, в SIM_AI дуэлей
 *     (net/duel.js: weak/mid/strong → id). Не переименовывать.
 *   • name — ключ перевода (en.js: «Новичок», «Против бота: Новичок»).
 *   • BOT_LEVELS — изменяемый объект: tools/sim/agent.js дописывает в него
 *     sim_all. Не замораживать и не копировать при реэкспорте.
 *   • Бот стреляет только стволами из level.weapons, и только теми, чей
 *     исход умеет просчитать (kindOf ≠ null). Что он знает сверх классики:
 *       COMPAT 5 — перчик (полёт как у ракеты, огонь — в оценке), истукан
 *         (решатель авиаудара, первым касанием), апперкот (решатель биты);
 *       COMPAT 8 — вампир и снежный ком (полёт и качение; урон кома — по
 *         времени до взрыва), призрак (полёт сквозь землю, тап у цели),
 *         цепная молния (вся цепь и дуга из земли), кукла вуду (разница
 *         здоровья или укол), ледышка (цена пропущенного хода), маяк (на
 *         враге — почти в полную цену, на земле — в треть: уйдёт);
 *       гости арсенала — бур (пролом трёх перекрытий, тап), пчёлы (полёт
 *         каждой пчелы), овца (бег по рельефу, тап у цели), магнит (кого
 *         дотянет поле; над водой — топит), лазер (путь луча с прожигом и
 *         рикошетами), газ (куда стечёт облако).
 *     Подробности оценок — ai/special.js.
 *   • Не для бота (kindOf → null), потому что исход не сводится к урону,
 *     который можно посчитать заранее: ком земли (урона нет — насыпь, её
 *     польза в будущих ходах), «Окопаться» (не оружие: польза зависит от
 *     чужого выстрела, а два бота, которым не достать друг друга, стояли бы
 *     окопавшись без конца), батут (запускает самого бойца), вантуз,
 *     рокировка, вихрь, пузырь, трясучка (куда унесёт, где лопнет, кто
 *     съедет — решает рельеф после толчка).
 *   • Новичок остаётся с базукой и гранатой; «Боец» берёт то новое, где
 *     достаточно попасть (бур, пчёлы, цепная молния, призрак, ледышка, маяк);
 *     «Снайпер» — всё, что бот умеет.
 */

/**
 * Поля уровня:
 *   angleErr, powerErr — промах «руки» (радианы; доля силы), см. Bot.withError;
 *   coarse, refine     — сетка углов перебора и число уточнений вокруг лучшего;
 *   weapons            — id стволов, которые уровень знает;
 *   selfRisk           — во сколько ему обходится задеть своего (оценка);
 *   moves              — ходит ли ногами и тросом за лучшей позицией;
 *   sense              — вероятность за ход «вспомнить» каждый не-базучный ствол;
 *   pickNoise          — шум в оценке ствола: выбирает не всегда лучший;
 *   passive            — мишень: стоит и пропускает ход;
 *   pro, style         — свой ход (ai/pro.js) и свой характер вместо выданного.
 */
export const BOT_LEVELS = {
  // Мишень для испытаний: стоит и пропускает ход
  dummy: {
    id: 'dummy', name: 'Мишень', passive: true,
    angleErr: 0, powerErr: 0, coarse: 0, refine: 0, weapons: [], selfRisk: 0, moves: false,
  },
  // sense — с какой вероятностью за ход вспоминает про каждый не-базучный
  // ствол; pickNoise — шум в оценке ствола: выбирает не всегда лучший
  rookie: {
    id: 'rookie', name: 'Новичок',
    angleErr: 0.10, powerErr: 0.13, coarse: 7, refine: 0,
    weapons: ['bazooka', 'grenade'], selfRisk: 90, moves: false,
    sense: 0.3, pickNoise: 24,
  },
  fighter: {
    id: 'fighter', name: 'Боец',
    angleErr: 0.045, powerErr: 0.06, coarse: 11, refine: 1,
    weapons: ['bazooka', 'grenade', 'cluster', 'shotgun', 'bat', 'banana', 'sticky', 'mortar',
      'mine', 'dynamite', 'homing', 'boomerang', 'airstrike', 'weight', 'teleport',
      'pepper', 'statue', 'uppercut', 'vampire', 'snowroll',
      'drill', 'bees', 'chain', 'ghost', 'icicle', 'beacon',
      'work_seedpod', 'work_bounceseed', 'work_coldfoam', 'work_tuningfork', 'work_popcorn', 'work_prism'],
    selfRisk: 70, moves: true, sense: 0.75, pickNoise: 9,
  },
  sniper: {
    id: 'sniper', name: 'Снайпер',
    angleErr: 0.015, powerErr: 0.02, coarse: 15, refine: 2,
    weapons: ['bazooka', 'grenade', 'cluster', 'mole', 'shotgun', 'bat', 'banana', 'holy', 'sticky',
      'mortar', 'mine', 'dynamite', 'homing', 'boomerang', 'airstrike', 'weight', 'teleport',
      'pepper', 'statue', 'uppercut', 'vampire', 'snowroll',
      'drill', 'bees', 'chain', 'ghost', 'icicle', 'beacon',
      'voodoo', 'laser', 'magnet', 'sheep', 'gas',
      'work_seedpod', 'work_bounceseed', 'work_coldfoam', 'work_tuningfork', 'work_popcorn', 'work_prism',
      'work_airbell', 'work_fizzlift'],
    selfRisk: 55, moves: true, sense: 1, pickNoise: 0,
  },
};
// «Ас» — тот же расчёт, что у «Снайпера», но рука почти без промаха. Только
// для соперника в дуэли с высоким рейтингом (net/duel.js RELAY_AI, k = 4);
// в меню и кампаниях его нет.
BOT_LEVELS.ace = { ...BOT_LEVELS.sniper, id: 'ace', name: 'Ас', angleErr: 0.006, powerErr: 0.008 };
// «Профи» — играет всерьёз (ai/pro.js): ищет лучшее место и ствол, сталкивает в
// воду, не промахивается и прячется. Тоже только соперник в дуэли (k = 5)
BOT_LEVELS.pro = {
  ...BOT_LEVELS.sniper, id: 'pro', name: 'Профи', pro: true, angleErr: 0, powerErr: 0, coarse: 17, refine: 3,
  // Маяк и газ бьют потом — от них успевают уйти
  weapons: BOT_LEVELS.sniper.weapons.filter((w) => w !== 'beacon' && w !== 'gas'),
  style: { id: 'pro', love: [], prey: 4, cover: 1, dig: 100, whim: 0 },
};

/** Во что боту обходится патрон: бесконечная базука — даром, остальное по редкости. */
export const AMMO_COST = { common: 4, rare: 8, epic: 12, legendary: 18 };
/** Чем прикидывать выстрел с чужой точки (ходьба, трос, телепорт): дешёвое в расчёте. */
export const MOVE_WEAPONS = ['bazooka'];

/**
 * Как бот обращается с этим стволом; null — никак (почему — в шапке).
 * Порядок проверок важен: бита (и апперкот), лазер, цепная молния, вуду и
 * «Окопаться» — наследники InstantWeapon, поэтому проверяются раньше луча
 * дробовика. Батут (retreat > 0, не PlacedWeapon) боту не даётся.
 * Вид → решатель: solvers.solve; призрак летит общим перебором solveFlight,
 * но своим полётом (сквозь землю).
 * @returns {'bat'|'beam'|'chain'|'voodoo'|'laser'|'ghost'|'air'|'teleport'|'placed'|'mine'|'ballistic'|null}
 */
export function kindOf(w) {
  // Исход не просчитывается (куда унесёт, где лопнет, кто съедет; насыпь и
  // «Окопаться» — не урон) — не для бота
  if (w instanceof PlungerWeapon || w instanceof SwapWeapon || w instanceof TwisterWeapon
    || w instanceof BubbleWeapon || w instanceof QuakeWeapon
    || w instanceof EarthWeapon || w instanceof GuardWeapon) return null;
  if (w instanceof BatWeapon) return 'bat';
  if (w instanceof ChainWeapon) return 'chain';
  if (w instanceof VoodooWeapon) return 'voodoo';
  if (w instanceof LaserWeapon) return 'laser';
  if (w instanceof GhostWeapon) return 'ghost';
  if (w instanceof InstantWeapon) return 'beam';
  if (w instanceof AirstrikeWeapon) return 'air';
  if (w instanceof TeleportWeapon) return 'teleport';
  if (w instanceof PlacedWeapon) return 'placed';
  if (w instanceof MineWeapon) return w.projectile.deploy === 'mine' ? 'mine' : null;
  if (w.retreat > 0) return null;          // батут — не для бота
  return 'ballistic';
}
