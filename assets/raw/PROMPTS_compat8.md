# Промт на графику COMPAT 8: новое оружие, аффиксы, анимации, старое оружие, состояния, аватарки

Одиннадцать картинок одним промтом. Раскладка клеток — источник правды для нарезки
(tools/build_items.py, tools/build_tower_sheet.py). Имена файлов — в скобках у каждой картинки.

| № | Файл | Что |
|---|---|---|
| 1 | assets/raw/items/weapons3.png | 8 новых оружий: в перчатке и в полёте |
| 2 | assets/raw/affix_icons.png | значки 9 аффиксов + предметы |
| 3 | assets/raw/fx_compat8.png | эффекты нового оружия |
| 4 | assets/raw/items/weapons4_hands.png | 12 старых оружий в перчатке (сейчас эмодзи) |
| 5 | assets/raw/items/weapons4_shots.png | они же в полёте |
| 6 | assets/raw/status_icons.png | значки состояний над бойцом |
| 7 | assets/raw/anim_firegas.png | анимации: огонь, газ, лечение, маяк |
| 8 | assets/raw/anim_affix1.png | анимации аффиксов: источник, метеор, туча, молния |
| 9 | assets/raw/anim_affix2.png | анимации аффиксов: ветер, осыпь, гравитация, метка удара |
| 10 | assets/raw/avatars1.png | 16 аватарок |
| 11 | assets/raw/avatars2.png | ещё 16 аватарок |

```
I need 11 separate images for a cartoon mobile artillery game. Make them ONE BY ONE, each as its own image, in the exact order below. Never merge several into one picture. Never add text, letters, numbers, labels, watermarks, frames or grid lines.

SHARED STYLE for every image: bright cartoon game art in the spirit of classic worm artillery games, thick dark brown outline (#1a1410) on every object, soft cel shading, one small white highlight, flat bold colors, simple chunky readable shapes, consistent with round yellow smiley-face fighters. Unless stated otherwise the background is solid pure green (#00FF00) everywhere, no shadows on the background, no green color on the objects themselves (use teal, lime-yellow or olive instead when something must look green). Every object is centered in its cell with generous padding, nothing touches the cell borders. All cells in a grid are exactly equal squares.

ANIMATION RULE (images 7, 8, 9): each ROW is one animation of 4 frames, read left to right, that loops smoothly (frame 4 leads back into frame 1). In all 4 frames of a row the object has the SAME size, the SAME position in the cell, the SAME colors and outline; only the moving parts described change from frame to frame. Draw it like a classic game sprite sheet: the same thing redrawn four times with small changes, not four different objects.

=== IMAGE 1 (weapons3): NEW WEAPONS ===
Square image, 4x4 grid.
Cells 1–8: a white cartoon glove (round white hand, dark outline, seen from the side, pointing RIGHT) HOLDING the item.
Cells 9–16: the item alone, no glove.
1 glove holding a small red-and-white striped radio beacon with a short antenna and a glowing red lamp
2 glove holding a sharp pale-blue icicle with frost sparkles
3 glove holding a round clump of brown earth with a grass tuft on top
4 glove holding a dark red round bomb with two white vampire fangs and small black bat wings
5 glove holding a stitched burlap voodoo doll with button eyes and two pins
6 glove holding a copper tesla coil rod with a blue electric spark on its tip
7 glove holding a packed white snowball with ice crystals
8 glove holding a glass jar with a small cute white ghost inside
9 a red-and-white striped missile pointing straight DOWN with a small flame on its tail
10 a pale-blue icicle flying point-first to the right with a short frost trail
11 a round clump of brown earth with a grass tuft, crumbs flying off behind it
12 a dark red fanged bomb with bat wings spread, flying to the right
13 a small red-and-white radio beacon planted upright in the ground, lamp glowing
14 a translucent pale-blue block of ice big enough to encase a round character, hollow in the middle, frosty edges
15 a big white snowball with snow chunks trailing behind it
16 a small translucent white ghost flying to the right with a wispy tail and a mischievous face

=== IMAGE 2 (affix_icons): BATTLE MODIFIER BADGES ===
Square image, 4x4 grid.
Cells 1–10: round badge icons, all the same size — a circular wooden medallion with a thick dark outline and a light rim, the symbol fills the middle.
1 a tiny floating grassy island with a palm tree and a curved arrow under it
2 a mountain peak with a flag on top and a bold arrow pointing down from it
3 a small stone spring with clear water and a healing leaf
4 a swirling grey-blue wind gust with two arrows pointing in opposite directions
5 a cracked boulder splitting into pieces
6 a round dark spiked sea mine with a red light
7 a flaming meteor falling diagonally with an orange trail
8 a dark storm cloud with a bright yellow lightning bolt
9 a purple spiral with small pebbles floating upward
10 two crossed bazookas (ordinary battle)
Cells 11–16: single objects, no badge:
11 a chunky rounded golden arrow pointing RIGHT
12 a chunky rounded golden arrow pointing LEFT
13 a bold orange arrow pointing DOWN with a small spark next to it
14 a red heart with a white plus sign
15 a golden round medal with a red ribbon and a heart in the middle
16 a small pile of three grey pebbles

=== IMAGE 3 (fx_compat8): EFFECTS ===
Wide image, 4 columns x 2 rows of equal square cells. One bright effect per cell.
1 an icy burst: a ring of pale-blue ice shards and snowflakes flying outward
2 a jagged bright blue-white lightning bolt running horizontally from the left edge of the cell to the right edge
3 a cluster of small glowing red orbs with tiny hearts drifting to the right
4 a wavy purple magic ribbon running horizontally with a tiny skull in the middle
5 a tall narrow red-orange beam of light coming straight down with a round flash at the bottom
6 a puff of brown earth clods and dust bursting upward
7 a pale translucent ghostly smoke trail running horizontally
8 a burst of white snow chunks flying outward

=== IMAGE 4 (weapons4_hands): OLDER WEAPONS IN A GLOVE ===
Square image, 4x4 grid. Cells 1–12: the same white cartoon glove pointing RIGHT, HOLDING the item. Cells 13–16: single objects, no glove.
1 glove holding a big red chili pepper with a small flame on its tip
2 glove holding a glass bottle with a small grey spinning tornado inside
3 glove holding a soap-bubble wand with a big shiny bubble on it
4 glove holding a red rubber plunger with a wooden handle
5 glove holding two curved arrows forming a circle, one blue and one orange (swap places)
6 glove holding a heavy stone sledgehammer with cracks radiating from its head
7 glove holding a small grey stone idol head with a long face
8 glove gripping a spring with a red boxing glove on its end, punching upward
9 glove holding a honey jar with golden honey dripping down the side
10 glove holding a big steel hex nut on a bolt
11 glove holding a red-and-silver horseshoe magnet with small spark lines
12 glove holding a fluffy white sheep with a lit fuse on its tail
13 a striped cartoon bee flying to the right, angry face
14 a big grey tornado funnel standing on its tip
15 a big stone idol head standing upright, heavy and blocky
16 a single large shiny soap bubble

=== IMAGE 5 (weapons4_shots): OLDER WEAPONS IN FLIGHT ===
Square image, 4x4 grid. Each item alone, flying to the RIGHT, no glove.
1 a red chili pepper flying with a flame trail
2 a small tornado funnel tilted forward, moving right
3 a cluster of three soap bubbles of different sizes
4 a red rubber plunger flying cup-first to the right
5 a glowing swirl of one blue and one orange spark chasing each other
6 a ground crack with stone chunks jumping up from it
7 a small stone idol head falling, slightly tilted
8 a red boxing glove on a stretched spring, punching upward
9 a honey jar tumbling with honey drops flying off
10 a steel hex nut spinning with motion lines
11 a horseshoe magnet flying open-end first with blue spark arcs between its tips
12 a fluffy white sheep leaping to the right, lit fuse on its tail
13 a sticky golden honey puddle seen from the side, low and wide
14 a small orange-red cloud of pepper fire
15 three striped bees flying together to the right
16 a round shockwave ring of dust seen from the side

=== IMAGE 6 (status_icons): STATUS ICONS ===
Wide image, 4 columns x 2 rows of equal square cells. Small bold icons that stay readable at 24 pixels: very simple shapes, thick outline, no fine detail.
1 a blue shield with a white star
2 a pale-blue snowflake inside an ice cube (frozen, skips a turn)
3 a red crosshair target ring (marked by a beacon)
4 a purple pin stuck through a small heart (voodoo link)
5 a lime-yellow drop with a tiny skull (poisoned)
6 an orange flame (burning)
7 a red heart with a white plus (healing)
8 an orange arrow pointing up with a small mountain under it (high-ground damage bonus)

=== IMAGE 7 (anim_firegas): ANIMATIONS, 4 ROWS x 4 FRAMES ===
Square image, 4x4 grid. Follow the ANIMATION RULE.
Row 1 — ground fire: a small campfire-sized flame standing on its base at the bottom center of the cell. Frames: flame leaning left; tall and straight; leaning right; short and wide. Orange outside, yellow core.
Row 2 — poison gas: a round puffy lime-yellow gas cloud with small bubbles. Frames: the puffs bulge in different places and two small bubbles rise a little higher each frame.
Row 3 — healing: a ring of soft teal plus signs and sparkles rising. Frames: the sparkles are low; mid; high; fading at the top.
Row 4 — beacon signal: a small red-and-white radio beacon planted upright. Frames: lamp off with no arcs; lamp on with one signal arc above; two arcs; three arcs.

=== IMAGE 8 (anim_affix1): BATTLE MODIFIER ANIMATIONS, 4 ROWS x 4 FRAMES ===
Square image, 4x4 grid. Follow the ANIMATION RULE.
Row 1 — healing spring: a small mossy stone basin with clear blue water, standing on its base at the bottom center. Frames: a small water jet in the middle is low; medium; high; medium — the water surface ripples differently and two teal sparkles above it change places.
Row 2 — meteor: a dark rock with a glowing orange crust flying diagonally DOWN and to the RIGHT, flame tail pointing up-left. Frames: the rock rotates a quarter turn each frame and the flame tail flickers between long-thin and short-wide.
Row 3 — thundercloud: a small dark grey storm cloud. Frames: calm cloud; darker with two tiny sparks under it; bright yellow glow inside with more sparks; white flash lighting the whole cloud from within.
Row 4 — lightning strike: a vertical yellow-white lightning bolt running from the very top of the cell to the very bottom. Frames: a thin faint bolt; a thick bright bolt; a thick bolt with two side branches and a round flash at the bottom; a thin fading bolt with a few sparks at the bottom.

=== IMAGE 9 (anim_affix2): BATTLE MODIFIER ANIMATIONS, 4 ROWS x 4 FRAMES ===
Square image, 4x4 grid. Follow the ANIMATION RULE.
Row 1 — gale: three curved white-blue wind streaks with a few small leaves, blowing to the RIGHT. Frames: the streaks and leaves shift further right each frame, as one gust passing through the cell.
Row 2 — crumbling ground: a burst of brown earth chunks and dust. Frames: a small crack with a little dust; chunks jumping up; chunks at their highest and spread wide with a big dust puff; chunks falling and dust thinning. (This one does not loop.)
Row 3 — low gravity: a purple glowing swirl with five small grey pebbles floating around it. Frames: the swirl rotates a quarter turn each frame and the pebbles bob up and down in turn.
Row 4 — strike warning marker: a round red-and-yellow target marker lying flat on the ground, seen at a slight angle, with a warning triangle in the middle. Frames: normal; the outer ring glows brighter; a thin red ring expands just outside it; the expanding ring is wider and fading.

=== IMAGE 10 (avatars1): PLAYER AVATARS ===
Square image, 4x4 grid, NO green background: every cell is a complete square picture filled edge to edge with its own simple colored background, like a profile picture in a messenger. Cartoon style as above, but each avatar should feel chosen by a different person: varied subjects, varied background colors, varied moods. No real people, no logos, no text.
1 an orange cat squinting  2 a husky dog with its tongue out  3 a red sports car, front view  4 a sunset over the sea with a palm
5 a cartoon boy in a cap grinning  6 a cartoon girl with pink hair and headphones  7 a grumpy frog  8 a football on grass
9 a wolf howling at the moon  10 a slice of pizza with a face  11 a cartoon man with a beard and sunglasses  12 a snowy mountain peak
13 a skull in a pirate hat  14 a panda eating bamboo  15 an electric guitar on a purple background  16 a smiling astronaut helmet

=== IMAGE 11 (avatars2): PLAYER AVATARS ===
Same format and rules as image 10, sixteen different avatars:
1 a black cat with yellow eyes  2 a corgi in a bow tie  3 a motorcycle, side view  4 a city skyline at night
5 a cartoon girl with glasses and a bun  6 a cartoon boy in a hoodie with the hood up  7 a parrot  8 a basketball going through a hoop
9 a fox curled up asleep  10 a cup of coffee with steam  11 a cartoon grandpa with a moustache and a flat cap  12 a forest lake with pine trees
13 a robot head with one antenna  14 a tiger roaring  15 a game controller on a blue background  16 a sunflower with a smile
```

## Чего ждать от генератора
- Анимационные листы (7–9) часто приходят с «плавающим» размером кадров — при нарезке
  выравниваю по общей рамке; если предмет меняет форму или цвет между кадрами — перегенерировать.
- Аватарки без зелёного фона — режутся прямо по сетке.
