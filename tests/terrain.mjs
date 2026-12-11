/**
 * Проходимость башен — без браузера.
 *
 * Жалоба была «локации непроходимые — слишком маленькие щели»: сосулька
 * висела в двадцати пикселях над карнизом, обломок у стены, укрытие под
 * сталактитом. Генерация теперь сама держит просвет (shapes.js, PASS), а
 * этот набор не даёт ему вернуться: те же карты, что в игре (боями
 * «Подъёма» и испытаниями с их зёрнами, плюс по паре случайных башен
 * каждого вида и по паре «Островков» каждой раскладки), собираются тем же
 * кодом и проверяются
 * tools/passability.mjs — нет ли щели уже бойца и не стоит ли старт в
 * закрытом кармане. Полный разбор с сотнями зёрен, ходьбой, прыжками и
 * тросом — node tools/passability.mjs.
 *
 * Миссии «Истории» (campaign/story.js) — своим блоком: описание собирается,
 * бойцы расстановки встают на землю (не в землю, не в воду, не в небо),
 * щелей уже бойца нет. Стена «Через забор» делит карту нарочно, поэтому
 * «запертые старты» там не проверяются. Проходимость боем — tools/story.mjs --check.
 *
 *   node tests/terrain.mjs   (или node tests/run.mjs terrain)
 */
import { buildMap, analyze } from '../tools/passability.mjs';
import { towerMatch, islandsMatch, ascentMatch, challengeMatch, storyMatch } from '../src/core/match.js';
import { STORY } from '../src/campaign/story.js';
import { CFG } from '../src/config.js';
import { ASCENT } from '../src/campaign/ascent.js';
import { CHALLENGES } from '../src/campaign/challenges.js';
import { TOWER_VARIANTS, ISLAND_LAYOUTS } from '../src/core/shapes.js';
import { checker } from './browser.mjs';

const { check, failures } = checker();

const maps = [
  ...ASCENT.map((a) => [`«Подъём» ${a.id}`, ascentMatch(a.id), a.seed]),
  ...CHALLENGES.map((c) => [`испытание «${c.id}»`, challengeMatch(c.id), c.seed]),
  ...TOWER_VARIANTS.flatMap((v) => [31337, 777001].map((seed) => [`башня ${v.id} #${seed}`, { ...towerMatch('fighter'), variant: v.id }, seed])),
  // «Островки» (дуэли с правил 6): каждая раскладка, старты — на земле
  ...ISLAND_LAYOUTS.flatMap((l) => [31337, 777001].map((seed) => [`островки ${l.id} #${seed}`, { ...islandsMatch('fighter'), layout: l.id }, seed])),
];

const t0 = Date.now();
for (const [name, match, seed] of maps) {
  // Без графа ходьбы и троса (он долгий): щели и закрытые карманы на старте
  const res = analyze(buildMap(match, seed), { traps: false });
  const bad = [
    ...res.gaps.map((g) => `щель ${g.width}px у (${g.x}, ${g.y})`),
    ...res.sealed.map((s) => `старт (${Math.round(s.x)}, ${Math.round(s.y)}): ${s.why}`),
  ];
  check(`${name}: щелей уже бойца нет, старты не заперты`, !bad.length, bad.slice(0, 3).join('; '));
}
console.log(`  (${maps.length} карт за ${Math.round((Date.now() - t0) / 1000)} с)`);

for (const s of STORY) {
  const match = storyMatch(s.id);
  const sizes = match.teams.map((t) => t.worms);
  const okMatch = match.mode === 'story' && match.storyId === s.id && sizes.every((n) => n >= 1)
    && (!match.placement || match.placement.length === sizes.reduce((a, b) => a + b, 0))
    && match.teams.some((t) => t.control === 'human');
  check(`«История» ${s.id}: описание партии собирается`, okMatch, JSON.stringify(sizes));
  const map = buildMap(match, match.seed);
  const res = analyze(map, { traps: false });
  // Щели под водой (миссии с поднятой водой) — не проход, не считаем
  const bad = res.gaps.filter((g) => g.y < CFG.WATER_Y).map((g) => `щель ${g.width}px у (${g.x}, ${g.y})`);
  for (const w of map.spawns) {
    const body = map.phys.worm(w.x, w.y);
    if (!body.bodyClear(w.x, w.y)) bad.push(`боец ${w.team} в земле (${Math.round(w.x)}, ${Math.round(w.y)})`);
    else if (!body.supported(w.x, w.y)) bad.push(`боец ${w.team} висит в воздухе (${Math.round(w.x)}, ${Math.round(w.y)})`);
    if (w.y > CFG.WATER_Y - 4) bad.push(`боец ${w.team} в воде (${Math.round(w.x)}, ${Math.round(w.y)})`);
  }
  if (s.boss && !map.monsters.some((m) => m.boss)) bad.push('нет места боссу');
  check(`«История» ${s.id}: старты на земле, щелей уже бойца нет`, !bad.length, bad.slice(0, 3).join('; '));
}

console.log(failures.length ? `\nне прошло: ${failures.length}` : '\nбашни проходимы');
process.exit(failures.length ? 1 : 0);
