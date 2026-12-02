/**
 * Классы оружия — одним импортом. Сами классы разложены по видам:
 *
 *   base.js     — Weapon: конфиг (ProjectileCfg, ExplosionCfg), контракт
 *                 fire()/onDetonate() со сценой и правило показа чужого хода;
 *   instant.js  — InstantWeapon (дробовик), LaserWeapon, BatWeapon, GuardWeapon,
 *                 UppercutWeapon, PlungerWeapon, SwapWeapon;
 *   placed.js   — PlacedWeapon (динамит), MineWeapon, SpringWeapon;
 *   targeted.js — TargetedWeapon, AirstrikeWeapon, TeleportWeapon, DropWeapon;
 *   special.js  — ClusterWeapon, SheepWeapon, GasWeapon, HolyWeapon, MagnetWeapon,
 *                 FireWeapon, TwisterWeapon, BubbleWeapon, QuakeWeapon.
 *
 * Отсюда импортируют реестр (index.js), бот (ai/Bot.js — делит оружие по
 * instanceof этих классов), монстры и аффиксы. Только реэкспорт: модули
 * видов берут Weapon из base.js, а не отсюда, — иначе цикл импорта дал бы
 * «class X extends Weapon» до объявления Weapon.
 */
export { Weapon } from './base.js';
export {
  InstantWeapon, LaserWeapon, BatWeapon, GuardWeapon, UppercutWeapon, PlungerWeapon, SwapWeapon,
} from './instant.js';
export { PlacedWeapon, MineWeapon, SpringWeapon } from './placed.js';
export { TargetedWeapon, AirstrikeWeapon, TeleportWeapon, DropWeapon } from './targeted.js';
export {
  ClusterWeapon, SheepWeapon, GasWeapon, HolyWeapon, MagnetWeapon, FireWeapon, TwisterWeapon, BubbleWeapon, QuakeWeapon,
} from './special.js';
