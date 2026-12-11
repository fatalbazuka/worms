/**
 * Агент «Истории» внутри страницы игры (грузит tools/story.mjs после
 * tools/sim/agent.js — время виртуальное, бой шагается его window.__sim).
 *
 * window.__story:
 *   seat()        — после __sim.start: за игрока садится обычный бот «Снайпер»
 *                   (ai/Bot.js). Оружие миссий — призрак, цепную молнию, куклу
 *                   вуду, ледышку, бур — он теперь умеет сам (ai/special.js,
 *                   ai/levels.js); монстров и тотемы в «Истории» бот на
 *                   стороне игрока видит через scene.storyMonsterFoes;
 *   opening()     — что на старте: бойцы (команда, место, здоровье, в земле
 *                   ли, ниже воды ли), монстры, аффикс, вода — для --check.
 *
 * Обычный браузерный модуль: пути от корня сайта.
 */
const g = window.__WORMS__;
const [{ Bot }, { CFG }] = await Promise.all([
  import('/src/ai/Bot.js'),
  import('/src/config.js'),
]);

function game() {
  const s = g.scene.getScene('Game');
  return s && g.scene.isActive('Game') && s.turn ? s : null;
}

window.__story = {
  seat() {
    const s = game();
    if (!s) return false;
    s.bots[0] = new Bot(s, 'sniper');
    return true;
  },

  opening() {
    const s = game();
    if (!s) return null;
    return {
      water: CFG.WATER_Y,
      worms: s.worms.map((w) => ({
        team: w.team, x: Math.round(w.x), y: Math.round(w.y), hp: w.health,
        inGround: !w.bodyClear(w.x, w.y), wet: w.y > CFG.WATER_Y - 4, grounded: w.grounded,
      })),
      monsters: s.monsters.map((m) => ({ kind: m.kind, x: Math.round(m.x), y: Math.round(m.y), boss: Boolean(m.def.boss) })),
      affix: s.battleAffix?.id ?? null, layout: s.isleLayout?.id ?? null, variant: s.variant?.id ?? null,
    };
  },
};
