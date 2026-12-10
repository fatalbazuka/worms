/**
 * ЗАГЛУШКА — заменит ветка feat/story-game.
 *
 * Кампания «Кампания»: двенадцать боёв, три главы по четыре, четвёртый в
 * каждой — босс. Здесь только данные-заглушки по контракту, чтобы меню
 * (src/scenes/menu/story.js) было с чем рисоваться; настоящие миссии,
 * правила звёзд и награды — в ветке feat/story-game.
 *
 * ЭКСПОРТЫ (контракт): STORY_CHAPTERS [{id, title, blurb}], STORY
 * [{id: 'cm-N', chapter, title, brief, twist, boss, weapons, foes,
 * stars: {turns}}], STORY_BY_ID, storyOpen, storyStarsFor,
 * storyChapterCleared. Зовут: menu/story.js, menu/root.js, core/match.js.
 */

export const STORY_CHAPTERS = [
  { id: 'meadow', title: 'Луг', blurb: 'Заглушка: первая глава' },
  { id: 'swamp', title: 'Болото', blurb: 'Заглушка: вторая глава' },
  { id: 'peak', title: 'Пик', blurb: 'Заглушка: третья глава' },
];

const W = [
  ['bazooka', 'grenade'], ['banana', 'mortar'], ['shotgun', 'dynamite'], ['holy', 'airstrike'],
  ['bees', 'drill'], ['sheep', 'magnet'], ['laser', 'pepper'], ['homing', 'sticky'],
  ['twister', 'bubble'], ['beacon', 'icicle'], ['vampire', 'chain'], ['ghost', 'snowroll', 'voodoo'],
];

export const STORY = W.map((weapons, i) => {
  const n = i + 1;
  const boss = n % 4 === 0;
  return {
    id: `cm-${n}`,
    chapter: STORY_CHAPTERS[Math.floor(i / 4)].id,
    title: boss ? `Заглушка: босс ${n / 4}` : `Заглушка: бой ${n}`,
    brief: 'Заглушка: описание боя.',
    twist: 'Заглушка: особенность боя',
    boss: boss ? true : null,
    weapons,
    foes: boss ? 'босс и два бойца' : 'два бойца',
    stars: { turns: boss ? 10 : 8 },
  };
});

export const STORY_BY_ID = Object.fromEntries(STORY.map((m) => [m.id, m]));

/** Открыт ли бой: первый — всегда, дальше — после победы в предыдущем. */
export function storyOpen(doneSet, id) {
  const i = STORY.findIndex((m) => m.id === id);
  if (i < 0) return false;
  return i === 0 || doneSet.has(STORY[i - 1].id);
}

/** Звёзды за бой: победа — 1, уложился в ходы — 2, без потерь — 3. */
export function storyStarsFor(mission, result) {
  if (!result?.won) return 0;
  if (result.turns > mission.stars.turns) return 1;
  return result.hpLost ? 2 : 3;
}

/** Пройдена ли глава целиком. */
export function storyChapterCleared(doneSet, chapterId) {
  return STORY.filter((m) => m.chapter === chapterId).every((m) => doneSet.has(m.id));
}
