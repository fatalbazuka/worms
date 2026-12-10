# Промт на боссов кампании

Одна картинка 4×4 на зелёном: три босса кампании и их предметы. Раскладка клеток — источник
правды для нарезки (tools/build_tower_sheet.py). Файл положить как `assets/raw/story_bosses.png`.

| Ряд | Клетка 1 | Клетка 2 | Клетка 3 | Клетка 4 |
|---|---|---|---|---|
| 1. Капитан Краб | стоит | стреляет | в панцире | повержен |
| 2. Шаман | стоит | колдует | повержен | тотем |
| 3. Железный Смайл | стоит | стреляет | в ярости | повержен |
| 4. Предметы | ядро | череп-снаряд | сломанный тотем | дрон |

Механики (для понимания, что рисуем):
- **Капитан Краб** — через ход прячется в панцирь и почти не получает урона; бить надо в открытый ход.
- **Шаман** — неуязвим, пока стоят тотемы; тотемы спрятаны за укрытиями, их надо выбить нужным оружием.
- **Железный Смайл** — три фазы по здоровью: ракеты → ярость с ударом по отмеченному месту → дроны-камикадзе.

```
I need ONE image for a cartoon mobile artillery game: a sprite sheet of three boss characters. No text, letters, numbers, labels, watermarks, frames or grid lines anywhere.

STYLE: bright cartoon game art in the spirit of classic worm artillery games, thick dark brown outline (#1a1410) on every object, soft cel shading, one small white highlight, flat bold colors, simple chunky readable shapes, consistent with round yellow smiley-face fighters. The background is solid pure green (#00FF00) everywhere, no shadows on the background, no green color on the characters or objects themselves (use teal, lime-yellow or olive instead when something must look green). Every character is centered in its cell with generous padding, nothing touches the cell borders.

LAYOUT: square image, 4x4 grid of exactly equal square cells. Each of rows 1–3 is ONE character in four states: the SAME character, the SAME size, colors and proportions in every cell of the row, facing LEFT, full body, standing on nothing (no ground). Only the pose changes.

ROW 1 — CAPTAIN CRAB: a big round red-orange pirate crab boss with a smiley-like face on its shell-body, a black pirate hat with a small skull mark, an eye patch, one huge claw that is a cannon barrel and one normal claw, short crab legs.
Cell 1: standing idle, grumpy confident grin, cannon-claw lowered.
Cell 2: attacking — cannon-claw raised and aimed left, mouth open in a shout, small puff of smoke at the barrel.
Cell 3: hiding in its shell — legs, claws and face pulled inside, only the closed armored shell dome with the pirate hat on top and two eyes peeking out of a dark slit; clearly looks armored and closed.
Cell 4: defeated — flipped on its back, legs up, dizzy spiral eyes, hat fallen beside it.

ROW 2 — SHAMAN: a round purple smiley-face boss wearing a tall wooden tribal mask pushed up on the forehead, a necklace of bones and feathers, holding a crooked wooden staff with a glowing magenta skull on top.
Cell 1: standing idle, sly smile, staff upright.
Cell 2: casting — staff raised high, the skull on the staff glowing brightly with magenta sparks, eyes glowing, mouth open chanting.
Cell 3: defeated — lying on its side, mask cracked in two, staff broken, dizzy spiral eyes.
Cell 4: NOT the shaman — a standing carved wooden totem pole: three stacked grumpy faces, painted magenta and teal stripes, small feathers on the sides, glowing magenta eyes on the top face.

ROW 3 — IRON SMILEY: a giant round robot smiley boss made of riveted steel plates, glass visor eyes glowing yellow, a wide metal grille smile, two short mechanical arms, a rocket launcher on its shoulder, small antenna on top, short piston legs.
Cell 1: standing idle, calm yellow glowing eyes.
Cell 2: attacking — shoulder rocket launcher aimed left with a flash at the muzzle, arms braced.
Cell 3: enraged — the same robot but eyes glowing bright RED, angry slanted visor, red-hot glowing cracks between the plates, steam jets from the sides, grille mouth turned into an angry frown.
Cell 4: defeated — collapsed and tilted, visor dark and cracked, one arm fallen off, sparks and a thin wisp of smoke, antenna bent.

ROW 4 — OBJECTS, each alone and centered, smaller than the characters (about half of the cell):
Cell 1: a black iron cannonball with a short burning fuse spark and a white highlight.
Cell 2: a glowing magenta magic skull projectile with a short flame trail pointing right (flying LEFT).
Cell 3: the totem pole from row 2 BROKEN — snapped in half, top part lying beside the stump, eyes dark, splinters.
Cell 4: a small round steel flying drone with one red glowing eye, a tiny propeller on top and a blinking red light, looking like a mini version of the iron smiley, facing LEFT.
```

## Если что-то вышло не так

- Персонаж в ряду «уплыл» (другой размер или цвет между клетками): «Redraw row N so that all four cells show exactly the same character at the same size; only the pose differs.»
- Появился текст или сетка: «Remove all text and grid lines, keep everything else unchanged.»
- Зелёный на персонаже: «Replace any green on the characters with teal or olive; the background stays pure #00FF00.»
