# Промт на графику шестой главы «Кража праздника» (cm-22 – cm-26) и чудищ «Осады»

Семь картинок, каждая отдельным изображением. Раскладка клеток — источник
правды для нарезки. Файлы класть так:

| № | Файл | Что |
|---|---|---|
| 1 | assets/raw/winter_bosses.png | 4 босса × 4 позы (сетка 4×4) |
| 2 | assets/raw/winter_extras.png | подарки, костёр, снаряды, чудища «Осады», значки миссий (сетка 4×4) |
| 3 | assets/raw/winter_chapter.png | обложка главы (квадрат) |
| 4–7 | assets/raw/skins/winter_snow.png, winter_nut.png, winter_tree.png, winter_frost.png | скины-награды (лист бойца 4×4) |

Боссы (src/campaign/story.js): cm-22 Снежный Ком (`winter_snowman`), cm-23 Щелкунчик
(`winter_cracker`), cm-25 Злая Ёлка (`winter_tree`), cm-26 Дед Отморозок (`winter_frost`).
cm-24 «Почтальон» — без босса. Скины за первую победу: «Снежок», «Орешек», «Ёлочка», «Морозец».

```
I need 7 separate images for a cartoon mobile artillery game. Make them ONE BY ONE, each as its own image, in the exact order below. Never merge several into one picture. Never add text, letters, numbers, labels, watermarks, frames or grid lines.

SHARED STYLE for every image: bright cartoon game art in the spirit of classic worm artillery games, thick dark brown outline (#1a1410) on every object, soft cel shading, one small white highlight, flat bold colors, simple chunky readable shapes, consistent with round yellow smiley-face fighters. Theme of the whole set: a STOLEN WINTER HOLIDAY — snow, ice, candy stripes, crimson, icy blue, warm gold. Unless stated otherwise the background is solid pure green (#00FF00) everywhere, no shadows on the background. Do not use pure bright green on the objects themselves: fir needles must be dark blue-green or teal. Every object is centered in its cell with generous padding, nothing touches the cell borders. All cells in a grid are exactly equal squares.

=== IMAGE 1 (winter_bosses): FOUR HOLIDAY THIEVES ===
Square image, 4x4 grid, solid green background. Bosses face LEFT, full body, standing on the bottom of the cell (no ground drawn). The same boss has the SAME size, colors and outline in all four of its cells. One boss per row, poses in order: 1 standing, 2 attacking, 3 special state, 4 defeated (dizzy stars).
Row 1 — THE SNOWBALL: a grumpy three-ball snowman with a round smiley face on the top ball, a crooked carrot nose, coal eyebrows, a dented tin bucket for a hat, a torn red scarf, twig arms.
  1 standing, fists on hips; 2 attacking: throwing a big snowball forward; 3 growing: puffed up, cheeks full, rolling fresh snow onto himself with both arms; 4 defeated: half melted puddle with the bucket, the carrot and the smiley face, dizzy stars.
Row 2 — THE NUTCRACKER: a tall wooden toy soldier with a huge square jaw, a round smiley face painted on the wood, a crimson uniform with gold buttons, a tall black hat, white moustache, a big round shield shaped like a half walnut shell held in FRONT of him (on the left side).
  5 standing at attention behind the shield; 6 attacking: jaw wide open, spitting a walnut forward; 7 marching: one leg high, shield raised, eyes angry; 8 defeated: jaw fallen off, sitting, a spring sticking out of the hat, dizzy stars.
Row 3 — THE ANGRY TREE: a dark teal fir tree with an evil round smiley face, a golden star on top worn like a crown, garland lights, colorful baubles, two branch arms, standing on a cut trunk with roots like feet.
  9 standing, arms crossed; 10 attacking: throwing a red bauble; 11 placing gifts: bending down with a wrapped gift box in each hand, sly grin; 12 defeated: bald tree with fallen needles around, crooked star, one bauble left, dizzy stars.
Row 4 — GRANDPA FROSTBITE: a big villain version of a winter grandfather, a round pale-blue smiley face, a long beard made of icicles, a dark blue fur-trimmed coat, a tall icy staff with a glowing crystal, a stolen sack of presents on his back.
  13 standing, leaning on the staff; 14 attacking: throwing a lump of ice from his hand; 15 casting a blizzard: staff raised high, crystal glowing white, beard and coat blown by the wind, mouth wide open blowing frost; 16 defeated: sitting in melting snow, beard dripping, staff broken, the sack spilled open, dizzy stars.

=== IMAGE 2 (winter_extras): PROPS, SHOTS, SIEGE MONSTERS, BADGES ===
Square image, 4x4 grid. Cells 1–11 on solid green background; cells 12–16 are round badges (see below).
1 a RED gift box with a gold ribbon and a burning fuse sticking out of the bow, angry little eyes
2 a DARK TEAL gift box with a gold ribbon and a small white heart-shaped tag, sleepy little eyes
3 a small campfire: crossed logs in a ring of stones with a warm orange flame
4 a whole walnut projectile with short motion lines, pointing RIGHT
5 a shiny red Christmas bauble projectile with a gold cap
6 a sharp lump of pale blue ice projectile with a frosty trail, pointing RIGHT
7 SIEGE MONSTER "spitter": a small purple slime blob with big puffed cheeks and pursed lips ready to spit, facing LEFT
8 SIEGE MONSTER "healer": a small pink slime blob with a nurse cap with a white cross and a kind smile, holding a bandage roll, facing LEFT
9 SIEGE MONSTER "fatso": a very wide orange slime blob with two smaller slime faces visible inside its belly, facing LEFT
10 a postman's leather bag full of letters with wax seals
11 a pile of snow with a candy cane stuck in it (decoration)
12–16 round badge icons, all the same size — a circular wooden medallion with a thick dark outline and a light rim, the symbol fills the middle:
12 a snowman face with a bucket hat, a big snowball rolling behind it
13 a nutcracker face with an open jaw cracking a walnut
14 a letter with a red wax seal and little wings
15 a fir tree with an evil face over a red gift box
16 an icicle-bearded face with a glowing ice staff, a small campfire below

=== IMAGE 3 (winter_chapter_cover): CHAPTER COVER ===
One square image, a full little scene filling the image edge to edge with its own sky, framed as a rounded square card (NO green background here): a snowy night over a small village with dark windows, a huge icy-bearded villain in a blue coat walking away over the hills with a sack of presents and a glowing Christmas tree under his arm, an angry snowman and a wooden nutcracker marching behind him, a few small campfires glowing warm in the snow in the foreground, northern lights in the sky.

=== IMAGES 4–7: REWARD SKIN SPRITE SHEETS ===
Each skin sheet: square image, 4x4 grid of equal square cells, solid pure green background (#00FF00) everywhere, no shadows on the background. The same round smiley-face character in 16 poses, side view facing RIGHT, same size and same ground line in every cell, generous padding, nothing touches cell borders, no bright green on the character.
Poses in order, left to right, top to bottom:
1 idle, 2 idle blinking, 3 idle crouch, 4 idle stretching up, 5 jump crouch, 6 jump push-off, 7 in the air, 8 landing, 9 flying forward fast, 10 surprised, 11 hurt with a bump on the head, 12 dizzy with stars circling, 13 aiming with a determined look, 14 victory cheer with arms up, 15 crying with tears, 16 its translucent ghost floating.

Image 4 (winter_snow): a round snowball smiley with a carrot nose, coal eyebrows, a small tin bucket hat and a red scarf.
Image 5 (winter_nut): a wooden toy smiley with a painted square jaw, a white moustache and a tall black soldier hat with a gold band.
Image 6 (winter_tree): a dark teal fuzzy fir-needle smiley wrapped in garland lights, a golden star on top.
Image 7 (winter_frost): a pale icy-blue smiley with a short icicle beard and a dark blue fur-trimmed hat with a glowing snowflake.
```

Картинки пришли 23.12.2026 уже нарезанными и подключены (WINTER_BOSSES в src/core/assets.js);
не взят только `fx_winter_candy`. Если перерисовывать листами — нарезка: `python3 tools/build_tower_sheet.py winter_bosses.png winter_extras.png`,
`python3 tools/build_story.py`, `python3 tools/build_smiley.py assets/raw/skins/<имя>.png assets/skin_<имя>.png`;
имена мозгу уже известны: `mon_winter_<id>`, `_attack`, `_down`, `mon_winter_frost_storm`,
`mon_winter_gift`, `mon_winter_gift_green`, `fx_winter_fire`. Останется дописать их в
src/core/assets.js, портреты в src/scenes/menu/story.js и скины в src/core/skins.js.
