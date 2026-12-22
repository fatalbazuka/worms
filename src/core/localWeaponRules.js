const LOCAL_MODES = new Set(['quick', 'range', 'campaign', 'ascent', 'challenge', 'story', 'siege', 'roulette']);

/** Правки симуляции только для локального боя: старые сетевые ходы не меняем. */
export function localWeaponRules(scene) {
  return !scene.net && !scene.replaying
    && LOCAL_MODES.has(scene.match?.mode);
}
