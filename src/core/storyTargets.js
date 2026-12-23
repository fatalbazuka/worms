/**
 * Цели снарядов для финала «Истории» и следующих одиночных боссов.
 * Экспорты: storyTargets, storyHomingTarget; используют ProjectileMotion и
 * баллистика бота. Обычные противники и сетевые партии идут прежним путём.
 */
const MISSIONS = new Set(['cm-12', 'cm-13', 'cm-14', 'cm-15', 'cm-16', 'cm-17', 'cm-18', 'cm-19', 'cm-20', 'cm-21',
  'cm-22', 'cm-23', 'cm-25', 'cm-26']);
const EMPTY = [];

export function storyTargets(scene) {
  return scene.match?.mode === 'story' && MISSIONS.has(scene.match.storyId) && !scene.net
    ? scene.monsters ?? EMPTY : EMPTY;
}

export function storyHomingTarget(scene, weapon, owner, x, y, range) {
  if (weapon.id !== 'homing' || owner?.team !== 0) return null;
  let best = null, distance = range;
  for (const monster of storyTargets(scene)) {
    if (!monster.alive) continue;
    const d = Math.hypot(monster.x - x, monster.centerY - y);
    if (d < distance) { best = monster; distance = d; }
  }
  return best;
}
