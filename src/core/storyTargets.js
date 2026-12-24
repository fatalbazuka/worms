/**
 * Монстры как цели снарядов.
 *
 * storyTargets — список монстров для расчёта полёта и оценки бота: только
 * миссии «Истории» с одиночными боссами. storyHomingTarget — за кем
 * доворачивает самонаводка (ракета и пчёлы) команды игрока: любой монстр
 * «Истории» и «Осады», а в «Пати на босса» (scene.raid) — любого из пати.
 * Зовут ProjectileMotion._steer и баллистика бота. В обычной сети и дуэлях
 * монстров нет — там оба молчат.
 */
const MISSIONS = new Set(['cm-12', 'cm-13', 'cm-14', 'cm-15', 'cm-16', 'cm-17', 'cm-18', 'cm-19', 'cm-20', 'cm-21',
  'cm-22', 'cm-23', 'cm-25', 'cm-26']);
const EMPTY = [];

export function storyTargets(scene) {
  if (scene.raid) return scene.monsters ?? EMPTY;
  return scene.match?.mode === 'story' && MISSIONS.has(scene.match.storyId) && !scene.net
    ? scene.monsters ?? EMPTY : EMPTY;
}

/** Ближайший к (x, y) монстр не дальше range; под защитой тотемов — не цель. */
export function storyHomingTarget(scene, owner, x, y, range) {
  if (!scene.monsters?.length) return null;
  if (!scene.raid) {
    if (owner?.team !== 0 || scene.net) return null;
    if (scene.match?.mode !== 'story' && scene.match?.mode !== 'siege') return null;
  }
  let best = null, distance = range;
  for (const monster of scene.monsters) {
    if (!monster.alive || monster.totems?.some((t) => t.alive)) continue;
    // Сломанный тотем и босс за тотемами самонаводке не цель
    if (scene.raid && !scene._raidAimable(monster)) continue;
    const d = Math.hypot(monster.x - x, monster.centerY - y);
    if (d < distance) { best = monster; distance = d; }
  }
  return best;
}
