/**
 * Реестр оружия: WEAPONS (индекс в массиве — номер оружия в сети),
 * WEAPONS_BY_ID, подснаряды (BOMBLET, SPLITLET, AIR_MISSILE, поле магнита
 * MAGNET_FIELD, идол истукана STATUE) и редкости ящиков WEAPON_RARITY.
 *
 * Сами описания лежат группами в defs/*.js (classic 0–12, tower 13–17,
 * extra 18–24, compat5 25–32, compat8 33–40), подснаряды и общие взрывы — defs/subshots.js;
 * здесь группы раскладываются в WEAPONS подряд, в том же порядке.
 *
 * Только вид и звук (на бой не влияют): sound — звук выстрела (Sfx; '' —
 * без звука, свой звук у самого оружия), projectile.trailStyle — след
 * (ProjectileView), explosion.fx — вид взрыва (Fx.explosion).
 *
 * ТОЛЬКО ДОПИСЫВАТЬ В КОНЕЦ. Номер оружия — его индекс в WEAPONS, и он
 * зашит повсюду: в сетевых командах (cmd.weapon) и записях ходов, в строках
 * патронов снимка (ammo[team][index]) и их свёртке (net/protocol.mixAmmo:
 * первые LEGACY_WEAPONS = 18 строк считаются по-старому), в ящиках
 * (crate.weaponIndex), в истории дуэлей на сервере, в арсенале боя
 * (core/loadout перебирает WEAPONS по порядку). Вставить новое в середину
 * или переставить — сломать начатые партии и дуэли. Удалять тоже нельзя:
 * ненужное оружие получает startAmmo 0 и пропадает из ящиков иначе.
 *
 * Новое оружие — чек-лист:
 *   • объект в конец последней группы (defs/compat8.js) или новой группой
 *     в конец WEAPONS (класс из Weapon.js или новый наследник);
 *   • name — русская строка интерфейса: перевод в src/i18n/en.js;
 *   • hint — что делает, одной строкой (видна, когда берёшь в руки);
 *     tapHint — если тап в полёте что-то делает; обе — тоже в en.js;
 *   • картинки: iconKey/spriteKey/shotKey или emojiIcon (BootScene рисует
 *     icon_<id> из эмодзи), острая ракета — projectile.pointed/tilt;
 *   • startAmmo (null — бесконечно, 0 — только из ящиков и арсенала),
 *     crateAmmo, rarity — шансы ящика и состав арсенала;
 *   • бот: ai/levels.js (вид по instanceof — kindOf, списки уровней),
 *     ai/special.js (своя оценка, если дело не во взрыве) и ai/ballistics.js
 *     (simulateFlight должен знать новые повадки projectile);
 *   • core/loadout.js NOT_IN_LOADOUT, если в арсенал боя не годится;
 *   • tests/weapons/*.mjs — проверка по смыслу оружия.
 * Клавиши 1…0 (GameScene) выбирают только первые десять; остальное —
 * из арсенала и полосы HUD.
 *
 * spriteKey — спрайтшит снаряда, iconKey — иконка для панели.
 * rotational: true означает, что кадры спрайтшита это 32 предрассчитанных
 * поворота (кадр выбирается по направлению полёта), иначе кадры крутятся
 * как обычная анимация — снаряд кувыркается.
 *
 * Подснаряды — общие объекты (defs/subshots.js): tools/sim/agent.js узнаёт
 * по ним (по объекту explosion), чей это взрыв. Не пересоздавать на каждый выстрел.
 */
import { CLASSIC } from './defs/classic.js';
import { TOWER } from './defs/tower.js';
import { EXTRA } from './defs/extra.js';
import { COMPAT5 } from './defs/compat5.js';
import { COMPAT8 } from './defs/compat8.js';
import { WORKSHOP } from './defs/workshop.js';
import { BAZAAR } from './defs/bazaar.js';
import { BOMBLET, AIR_MISSILE, SPLITLET, MAGNET_FIELD, STATUE } from './defs/subshots.js';

// ---------------------------------------------------------------- реестр

export const WEAPONS = [
  ...CLASSIC, // 0–12
  ...TOWER, // 13–17: оружие башни
  ...EXTRA, // 18–24: после LEGACY_WEAPONS = 18
  ...COMPAT5, // 25–32: COMPAT 5, свои механики
  ...COMPAT8, // 33–40: COMPAT 8, свои механики (weapons/novel.js)
  ...WORKSHOP, // 41–50: локальный Полигон, не в сетевых пулах
  ...BAZAAR, // 51–54: только пробный ребаланс на Полигоне
  // Новое — только в конец последней группы (defs/compat8.js) или новой группой сюда, в конец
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
