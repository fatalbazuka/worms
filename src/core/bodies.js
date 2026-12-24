/**
 * Все, в кого можно попасть напрямую: бойцы и монстры кампании.
 *
 * Экспорт: bodies(scene), gapTo(b, x, y), sameSide(scene, a, b) — свои ли команды.
 * Зовут оружие без взрыва (лучи, бита, молния —
 * weapons/instant.js, novel.js, bazaar.js), бумеранг (entities/ProjectileMotion.js)
 * и луч бота (ai/solvers.js). Взрывы обходят монстров сами (combat._blastObjects).
 *
 * ДЕТЕРМИНИЗМ: монстров в сети и дуэлях нет — там это ровно scene.worms в
 * прежнем порядке. Монстр отвечает на те же вызовы, что боец (containsPoint,
 * applyImpulse, damage, health, team = null), отличить его — isMonster.
 */
export function bodies(scene) {
  return scene.monsters?.length ? [...scene.worms, ...scene.monsters] : scene.worms;
}

/**
 * Одна ли сторона у команд a и b: своя или союзная (rules.allies «Истории»).
 * Для всего, что само ищет врага: самонаводка, крот, мина, рывок биты. Без
 * союзов — ровно сравнение команд.
 */
export function sameSide(scene, a, b) {
  return a === b || Boolean(scene.allied?.(a, b));
}

/** Далеко ли от точки до тела: у бойца — до центра, у монстра (он крупный) — до края. */
export function gapTo(b, x, y) {
  if (!b.isMonster) return Math.hypot(b.x - x, b.centerY - y);
  return Math.hypot(Math.max(0, Math.abs(b.x - x) - b.def.w / 2), Math.max(0, Math.abs(b.centerY - y) - b.def.h / 2));
}
