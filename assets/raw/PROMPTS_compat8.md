# Промт: графика для оружия 33–40, аффиксов боя и эффектов (COMPAT 8)

Вставить целиком в генератор. Он рисует 3 картинки по очереди; присылать в
том же порядке (или с именами из скобок) — нарежу сам:

- `assets/raw/items/weapons3.png` — оружие 33–40: ряды 1–2 в перчатке, 3–4 в полёте;
- `assets/raw/affix_icons.png` — значки девяти аффиксов и предметы на карте;
- `assets/raw/fx_compat8.png` — эффекты нового оружия.

Сейчас вместо них стоят эмодзи (assets/emoji): `iconKey`/`shotKey` в
src/weapons/defs/compat8.js, `icon` в src/core/battleAffix.js, виды flare в src/ui/Fx.js.

```
I need 3 separate images for a cartoon mobile artillery game. Make them ONE BY ONE, each as its own image, in the exact order below. Never merge several into one picture, never add text, letters, numbers, labels, watermarks or grid lines.

SHARED STYLE for every image: bright cartoon game art in the spirit of classic worm artillery games, thick dark brown outline (#1a1410) on every object, soft cel shading, one small white highlight, flat bold colors, simple chunky readable shapes, consistent with round yellow smiley-face fighters. Solid pure green background (#00FF00) everywhere, no shadows on the background, no green color on the objects themselves. Every object is centered in its cell with generous padding, nothing touches the cell borders.

=== IMAGE 1 (weapons3): WEAPON SHEET ===
Square image, 4x4 grid of equal square cells.
Rows 1–2 (cells 1–8): each cell shows a white cartoon glove (a round white hand with a dark outline, seen from the side, pointing RIGHT) HOLDING the item.
Rows 3–4 (cells 9–16): the item alone, flying to the RIGHT, no glove.
Cells in order, left to right, top to bottom:
1 glove holding a small red-and-white striped radio beacon with a short antenna and a glowing red lamp on top
2 glove holding a sharp pale-blue icicle with frost sparkles
3 glove holding a round clump of brown earth with a green grass tuft on top
4 glove holding a dark red round bomb with two white vampire fangs and a small black bat wing on each side
5 glove holding a stitched burlap voodoo doll with button eyes and two pins stuck in it
6 glove holding a copper tesla coil rod with a blue electric spark on its tip
7 glove holding a packed white snowball with a few ice crystals
8 glove holding a glass jar with a small cute white ghost inside
9 a red-and-white striped missile pointing straight DOWN, with a small flame on its tail
10 a pale-blue icicle flying point-first to the right with a short frost trail
11 a round clump of brown earth with a grass tuft, a few crumbs flying off behind it
12 a dark red fanged bomb with bat wings spread, flying to the right
13 a small red-and-white radio beacon planted in the ground, standing upright, lamp glowing, three thin signal arcs above it
14 a translucent pale-blue block of ice, big enough to encase a round character, hollow in the middle, with frosty edges
15 a big white snowball with snow chunks trailing behind it
16 a small translucent white ghost flying to the right with a wispy tail and a mischievous face

=== IMAGE 2 (affix_icons): BATTLE MODIFIER ICONS AND MAP OBJECTS ===
Square image, 4x4 grid of equal square cells.
Cells 1–10: round badge icons, all the same size — a circular wooden medallion with a thick dark outline and a light rim, the symbol fills the middle of the badge.
1 a tiny floating grassy island with a palm tree and a curved arrow under it (drifting islands)
2 a mountain peak with a fighter-sized flag on top and a bold arrow pointing down from it (high ground)
3 a small stone spring with clear water and a green healing leaf (healing spring)
4 a swirling grey-blue wind gust with two arrows pointing in opposite directions (gale)
5 a cracked boulder splitting into pieces (brittle ground)
6 a round dark sea mine with spikes and a red blinking light (minefield)
7 a flaming meteor falling diagonally with an orange trail (meteors)
8 a dark storm cloud with a bright yellow lightning bolt (thunderstorm)
9 a purple spiral with small pebbles floating upward (low gravity)
10 two crossed bazookas on a plain background (ordinary battle, no modifier)
Cells 11–16: objects that stand on the game map, no badge, just the object:
11 a small mossy stone spring basin with sparkling water and soft green healing sparkles rising from it
12 a chunky rounded arrow pointing RIGHT, golden yellow, slightly glossy
13 a round red-and-yellow warning target marker lying flat on the ground, seen at a slight angle, with a triangle warning sign in the middle
14 a small dark thundercloud with tiny sparks under it
15 a bold orange arrow pointing DOWN with a small plus sign shape made of sparks next to it (damage bonus from above)
16 a golden round medal with a red ribbon and a heart in the middle (patron badge)

=== IMAGE 3 (fx_compat8): EFFECTS ===
Wide image, 4 columns x 2 rows of equal square cells. Each cell is one bright effect, no outlines thicker than on the other sheets, shapes still chunky and readable.
1 an icy burst: a ring of pale-blue ice shards and snowflakes flying outward
2 a jagged bright blue-white lightning bolt running horizontally from the left edge of the cell to the right edge
3 a cluster of small glowing red orbs with tiny hearts, drifting to the right (life drain)
4 a wavy purple magic ribbon running horizontally from left to right with a tiny skull in the middle (voodoo link)
5 a tall narrow red-orange beam of light coming straight down with a round flash at the bottom (sky strike)
6 a puff of brown earth clods and dust bursting upward
7 a pale translucent wisp trail, like ghostly smoke, running horizontally
8 a burst of white snow chunks flying outward
```
