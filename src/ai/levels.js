import {
  InstantWeapon, BatWeapon, PlacedWeapon, MineWeapon, AirstrikeWeapon, TeleportWeapon,
  PlungerWeapon, SwapWeapon, TwisterWeapon, BubbleWeapon, QuakeWeapon,
} from '../weapons/Weapon.js';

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
 *   • Бот стреляет только стволами из level.weapons: гости арсенала боя
 *     (пчёлы, бур, магнит, овца, лазер, газ, вихрь, пузырь, вантуз,
 *     рокировка, трясучка) ботам не достаются. Из оружия COMPAT 5 бот
 *     знает перчик (полёт как у ракеты, огонь — в оценке), истукана
 *     (решатель авиаудара, первым касанием) и апперкот (решатель биты).
 *     Из COMPAT 8 — вампир и снежный ком: обычный полёт снаряда; урон кома
 *     в оценке берётся по полному взрыву (бот слегка переоценивает навес).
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
 *   passive            — мишень: стоит и пропускает ход.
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
      'pepper', 'statue', 'uppercut', 'vampire', 'snowroll'],
    selfRisk: 70, moves: true, sense: 0.75, pickNoise: 9,
  },
  sniper: {
    id: 'sniper', name: 'Снайпер',
    angleErr: 0.015, powerErr: 0.02, coarse: 15, refine: 2,
    weapons: ['bazooka', 'grenade', 'cluster', 'mole', 'shotgun', 'bat', 'banana', 'holy', 'sticky',
      'mortar', 'mine', 'dynamite', 'homing', 'boomerang', 'airstrike', 'weight', 'teleport',
      'pepper', 'statue', 'uppercut', 'vampire', 'snowroll'],
    selfRisk: 55, moves: true, sense: 1, pickNoise: 0,
  },
};

/** Во что боту обходится патрон: бесконечная базука — даром, остальное по редкости. */
export const AMMO_COST = { common: 4, rare: 8, epic: 12, legendary: 18 };
/** Чем прикидывать выстрел с чужой точки (ходьба, трос, телепорт): дешёвое в расчёте. */
export const MOVE_WEAPONS = ['bazooka'];

/**
 * Как бот обращается с этим стволом; null — никак.
 * Порядок проверок важен: BatWeapon (и апперкот), LaserWeapon и GuardWeapon — наследники
 * InstantWeapon, поэтому бита проверяется раньше луча, а лазер и «Окопаться»
 * вышли бы лучом дробовика (лазер — без отражений). Их нет ни в одном
 * level.weapons, так что на деле это не важно. Батут (retreat > 0, не
 * PlacedWeapon) боту не даётся.
 * @returns {'bat'|'beam'|'air'|'teleport'|'placed'|'mine'|'ballistic'|null}
 */
export function kindOf(w) {
  // Исход не просчитывается (куда унесёт, где лопнет, кто съедет) — не для бота
  if (w instanceof PlungerWeapon || w instanceof SwapWeapon || w instanceof TwisterWeapon
    || w instanceof BubbleWeapon || w instanceof QuakeWeapon) return null;
  if (w instanceof BatWeapon) return 'bat';
  if (w instanceof InstantWeapon) return 'beam';
  if (w instanceof AirstrikeWeapon) return 'air';
  if (w instanceof TeleportWeapon) return 'teleport';
  if (w instanceof PlacedWeapon) return 'placed';
  if (w instanceof MineWeapon) return w.projectile.deploy === 'mine' ? 'mine' : null;
  if (w.retreat > 0) return null;          // батут — не для бота
  return 'ballistic';
}
