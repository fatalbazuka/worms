/**
 * Монстры как цели снарядов.
 *
 * storyTargets — список монстров для расчёта полёта и оценки бота: только
 * миссии «Истории» с одиночными боссами. storyHomingTarget — за кем
 * доворачивает самонаводка (ракета и пчёлы) команды игрока: любой монстр
 * «Истории» и «Осады». Зовут ProjectileMotion._steer и баллистика бота.
 * В сети и дуэлях монстров нет — там оба молчат.
 */
const MISSIONS = new Set(['cm-12', 'cm-13', 'cm-14', 'cm-15', 'cm-16', 'cm-17', 'cm-18', 'cm-19', 'cm-20', 'cm-21',
  'cm-22', 'cm-23', 'cm-25', 'cm-26']);
const EMPTY = [];

export function storyTargets(scene) {
  return scene.match?.mode === 'story' && MISSIONS.has(scene.match.storyId) && !scene.net
    ? scene.monsters ?? EMPTY : EMPTY;
}

/** Ближайший к (x, y) монстр не дальше range; под защитой тотемов — не цель. */
export function storyHomingTarget(scene, owner, x, y, range) {
  if (owner?.team !== 0 || scene.net || !scene.monsters?.length) return null;
  if (scene.match?.mode !== 'story' && scene.match?.mode !== 'siege') return null;
  let best = null, distance = range;
  for (const monster of scene.monsters) {
    if (!monster.alive || monster.totems?.some((t) => t.alive)) continue;
    const d = Math.hypot(monster.x - x, monster.centerY - y);
    if (d < distance) { best = monster; distance = d; }
  }
  return best;
}
