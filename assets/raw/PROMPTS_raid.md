# Промт на разборных боссов «Пати на босса»

Двенадцать картинок, каждая отдельно. Тело и части — на разных листах: части живут
сами (своё здоровье, свои позы), сцена собирает босса из них. Раскладка клеток —
источник правды для нарезки. Файлы — в assets/raw/:

| № | Файл | Что |
|---|---|---|
| 1 | raid_kraken_body.png | Кракен: голова, 4 позы (2×2) |
| 2 | raid_kraken_parts.png | щупальца, обрубки, чернила, пена (4×4) |
| 3 | raid_doll_tops.png | Матрёна: верхние половины, малая целиком, снаряды (4×4) |
| 4 | raid_doll_bottoms.png | Матрёна: нижние половины (2×2) |
| 5 | raid_clock_body.png | Злые Ходики: корпус без стрелки и гирь, 4 позы (2×2) |
| 6 | raid_clock_parts.png | стрелка, гири, кукушка, клетка, снаряды (4×4) |
| 7 | raid_genie_head.png | Джинн: голова в чалме, 4 позы (2×2) |
| 8 | raid_genie_body.png | Джинн: туловище-дымок, 4 позы (2×2) |
| 9 | raid_genie_parts.png | кулаки, лампа, молния, вихрь, кольцо, ковёр (4×4) |
| 10 | raid_dragon_head.png | Дракон: голова, 4 позы (2×2) |
| 11 | raid_dragon_body.png | Дракон: туловище, 4 позы (2×2) |
| 12 | raid_dragon_parts.png | крылья, хвост, лапы, огонь, рубин (4×4) |

Нарезка — `python3 tools/build_raid.py`: имена картинок по клеткам — в SHEETS.
Листы 7–12 нарисованы без промта отсюда.

```
I need 6 separate images for a cartoon mobile artillery game. Make them ONE BY ONE, each as its own image, in the exact order below. Never merge several into one picture. Never add text, letters, numbers, labels, watermarks, frames or grid lines.

SHARED STYLE: original bright cartoon game art, thick dark brown outline (#1a1410) on every object, soft cel shading, one small white highlight, flat bold colors, simple chunky shapes that stay readable when small, consistent with round yellow smiley-face fighters. Do not imitate or copy sprites from any existing game. Funny and mischievous, not scary, no blood. The background is solid pure green (#00FF00) everywhere: no ground, no ground line, no water, no shadows, no glow, no semi-transparent edges. Never use green on the objects. Every image is a square with a grid of exactly equal square cells. Every object is centered in its cell with generous padding, nothing touches the cell borders.

VERY IMPORTANT: these bosses are ASSEMBLED FROM SEPARATE PARTS inside the game. Draw every part alone in its own cell. Never draw a part attached to the body, and never draw the body on a parts sheet. Repeated objects keep exactly the same size, colors, outline and position in every cell.

=== IMAGE 1 (raid_kraken_body): KRAKEN, HEAD ONLY ===
2x2 grid. A huge domed deep-violet octopus head with a big round yellow smiley face in the front, thick angry eyebrows, lilac spots, a small dented captain's cap on top, two barnacles on the side. It looks to the LEFT. The bottom of the head is cut flat, because it will stand in water. ABSOLUTELY NO tentacles, NO arms, NO legs.
1 calm evil smirk
2 attacking: cheeks puffed up, lips pushed out like a funnel to the LEFT (do not draw the ink)
3 weak moment: mouth wide open, big square teeth, pink tongue with a large glowing orange pearl on it, frightened eyes
4 defeated: dizzy spiral eyes, tongue hanging out, cap falling off, three small stars above

=== IMAGE 2 (raid_kraken_parts): TENTACLES AND INK ===
4x4 grid. All tentacles are deep violet with peach suckers and grow straight up from the bottom center of the cell; the base is cut flat and has the same width in every cell.
1 idle: tall relaxed S-curve
2 wind-up: bent back to the RIGHT, tip curled into a fist
3 slam: bent over in an arch to the LEFT, tip hitting down
4 hurt: jerked into a zigzag, tip shaking
5 grabbing: upright, the upper part makes one big round loop, the inside of the loop is empty (plain green)
6 only the FRONT piece of that loop: two short thick horizontal coils stacked on each other, no base (it is drawn over a caught fighter)
7 wounded: drooping, two scratches and a crossed adhesive bandage
8 stump: short cut-off base with a clean pale round cut, like a sliced sausage
9 the same stump with a tiny new curly tentacle sprouting from it
10 half-grown thin tentacle
11 a cut-off tentacle tip lying on its side
12 tentacle holding a heavy rusty ship anchor, ready to swing to the LEFT
13 ink ball projectile, dark indigo, with a dripping tail, flying to the RIGHT
14 flat wide ink puddle seen from the side
15 ink blot stuck to a face: a round dark indigo splat with drips running down
16 low wide ring of white and light blue sea foam (it hides the place where a part enters the water)

=== IMAGE 3 (raid_doll_tops): NESTING DOLL, UPPER HALVES ===
4x4 grid. A wicked wooden nesting doll boss with a round yellow smiley face painted in the face opening of a headscarf, rosy cheeks, long lashes, angry eyebrows, glossy lacquered wood. Rows 1 and 2 show ONLY THE UPPER HALF of the doll (head and shoulders), cut perfectly flat at the waist with a light bare-wood rim. No lower half. The cut has the same width in all cells of a row. She looks to the LEFT.
Row 1 — BIG doll, crimson with golden flowers: 1 calm sly smile; 2 attacking, mouth wide open, shouting; 3 cracked: long cracks, one chip missing, worried face; 4 defeated: dizzy eyes, scarf slipped
Row 2 — MIDDLE doll, royal blue with silver flowers and a mean smirk: 5 calm; 6 attacking; 7 cracked; 8 defeated
Row 3 — SMALL doll, golden with red hearts, drawn WHOLE (not cut), with tiny legs and tiny fists: 9 standing, hands on hips; 10 jumping forward to the LEFT with a wooden spoon raised; 11 scared, hiding behind the spoon; 12 defeated, sitting, dizzy stars
Row 4 — separate things: 13 painted wooden egg with a burning fuse, flying to the RIGHT; 14 wooden spoon projectile with short motion lines, pointing to the RIGHT; 15 a small pile of broken crimson lacquered shell pieces; 16 a small pile of broken blue lacquered shell pieces

=== IMAGE 4 (raid_doll_bottoms): NESTING DOLL, LOWER HALVES ===
2x2 grid. ONLY THE LOWER HALVES of the two dolls from the previous image: a rounded wooden belly with a flat base, seen slightly from above, so the open top shows a dark empty hollow inside with a light bare-wood rim. No head, no upper half, no face. The rim is as wide as the cut of the matching upper half.
1 BIG crimson with golden flowers, whole
2 the same one with long cracks and a missing chip
3 MIDDLE royal blue with silver flowers, whole
4 the same one with long cracks and a missing chip

=== IMAGE 5 (raid_clock_body): ANGRY CUCKOO CLOCK, BODY ONLY ===
2x2 grid. A big carved wooden cuckoo clock shaped like a little mountain house with a steep roof, two small doors under the roof and two short sturdy wooden legs. The clock dial is a big round yellow smiley face with 12 small dark tick marks around the edge (no numbers) and a small brass pin instead of a nose. It looks to the front. ABSOLUTELY NO clock hands, NO weights, NO chains, NO bird.
1 calm: doors closed, sly smile
2 ringing: doors closed, mouth wide open, angry eyebrows, the roof jumping up a little
3 weak moment: both little doors flung wide open, dark empty opening, frightened face
4 defeated: roof tilted, a spring and two cogs sticking out, dizzy spiral eyes, three small stars above

=== IMAGE 6 (raid_clock_parts): CLOCK PARTS AND CUCKOO ===
4x4 grid.
1 one large ornate black clock hand pointing straight UP, with a round ring with a hole at its lower end
2 the same clock hand bent and cracked
3 a heavy iron clock weight shaped like a pine cone, hanging from a small hook
4 the same weight cracked, with a dent
5 one single oval iron chain link, standing vertically, empty inside
6 the cuckoo: a plump grumpy bird, blue-grey with an orange beak and a tiny crooked bow tie, facing LEFT
7 the same cuckoo shouting, beak wide open, wings spread
8 the same cuckoo knocked out, lying on its back, dizzy stars
9 a metal accordion spring stretched horizontally, no bird
10 a round egg bomb with an alarm bell on top and a burning fuse
11 a spinning brass cogwheel projectile with short motion lines, flying to the RIGHT
12 an empty round-topped birdcage with thick brass bars and a closed door; the gaps between the bars show plain green background
13 the same birdcage broken: bars bent apart, the door hanging on one hinge
14 a burst of blue-grey feathers
15 a small pile of broken cogs and springs
16 a big golden wind-up key
```

## Дополнение: щит и кнопки Железного Смайла

| № | Файл | Что |
|---|---|---|
| 13 | raid_gadgets.png | кнопка, нажатая кнопка, два осколка щита (2×2, зелёный фон) |
| 14 | raid_glow.png | щит целый, треснувший, вспышка разрыва (2×2, ЧЁРНЫЙ фон) |

Пока листов нет, эти детали рисует код (`src/ui/bossFx.js`). Листы положить в assets/raw/ и
запустить `python3 tools/build_raid.py`: ключи пропишутся сами, игра возьмёт картинки.
Чёрный фон у щита — чтобы свечение осталось полупрозрачным: на зелёном оно не вырезается.

```
I need 2 separate images for a cartoon mobile artillery game. Make them ONE BY ONE, each as its own image, in the exact order below. Never merge them into one picture. Never add text, letters, numbers, labels, watermarks, frames or grid lines.

SHARED STYLE: original bright cartoon game art, simple chunky shapes that stay readable when small, consistent with a big round grey steel robot smiley with teal glowing eyes, rivets and yellow-black details. Do not imitate or copy sprites from any existing game. Every image is a square with a 2x2 grid of exactly equal square cells. Every object is centered in its cell with generous padding, nothing touches the cell borders.

=== IMAGE 1 (raid_gadgets): FLOOR BUTTON AND SHIELD SHARDS ===
Background: solid pure green (#00FF00) everywhere, no ground, no shadows, no glow, no semi-transparent edges. Never use pure green on the objects. Thick dark brown outline (#1a1410), soft cel shading, one small white highlight.
1 a big floor push button seen straight from the side: a wide low riveted steel base plate with a yellow-black hazard stripe along its edge, and a large glossy RED dome button sticking up in the middle. The bottom is perfectly flat, the whole thing is about 2.5 times wider than tall
2 exactly the same floor button, same size, same position, same base plate, but PRESSED: the dome is pushed down almost flush with the plate and is now glowing bright CYAN-BLUE (not green, not mint), with two small spark lines on the sides
3 one large jagged shard of thick light-blue energy glass, white edge highlight
4 one smaller shard of the same light-blue glass, a different sharp shape

=== IMAGE 2 (raid_glow): ENERGY SHIELD ===
Background: solid pure BLACK (#000000) everywhere, no green, no outline, no robot, no character inside. These are glowing light effects. All three spheres have exactly the same size and are centered exactly in their cells, each fills about 85 percent of the cell.
1 a round energy shield bubble: a bright cyan-white glowing rim, a faint hexagon honeycomb pattern that is visible only near the edge, one curved white highlight in the upper left. The middle of the bubble must stay almost completely black and empty, because a character will stand behind it
2 exactly the same bubble, but damaged: several bright white branching cracks running from the rim towards the middle, a few hexagons missing, the rim flickering; the middle is still almost black
3 the moment the bubble bursts: a thin bright broken cyan-white ring of the same size, with sparks and small light splinters flying outwards; the middle is completely black
4 leave this cell completely black and empty
```
