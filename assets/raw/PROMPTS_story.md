# Промт на графику «Истории»: обложки глав, значки миссий, звёзды

Три картинки одним промтом. Раскладка клеток — источник правды для нарезки
(tools/build_items.py). Имена файлов — в скобках у каждой картинки. Обложки и значки режет tools/build_story.py,
нет: экран «Истории» (src/scenes/menu) рисует главы и миссии без картинок; когда
картинки появятся — имена завести в src/core/assets.js и показать там, где есть `has()`.

| № | Файл | Что |
|---|---|---|
| 1 | assets/raw/story_chapters.png | 3 обложки глав (полоса 3×1) |
| 2 | assets/raw/story_missions.png | 12 значков миссий (сетка 4×4, клетки 1–12) + замок, звёзды |
| 3 | assets/raw/story_bosses.png | боссы «Истории» в позах, их снаряды, тотем, дрон (сетка 4×4) — режет tools/build_tower_sheet.py, ключи — src/core/assets.js STORY_BOSS_ART (после нарезки поставить STORY_BOSS_ART_READY = true) |

Миссии по клеткам (id из src/campaign/story.js): 1 cm-1 «Через забор», 2 cm-2 «Гуськом»,
3 cm-3 «Третий лишний», 4 cm-4 «Капитан Краб», 5 cm-5 «Встречный ветер», 6 cm-6 «Край»,
7 cm-7 «Холодный приём», 8 cm-8 «Тотемы шамана», 9 cm-9 «Два фронта», 10 cm-10 «Кукла»,
11 cm-11 «Звездопад», 12 cm-12 «Железный Смайл»; 13 — замок, 14–16 — звёзды.

story_bosses.png по клеткам: 1 mon_crab, 2 mon_crab_attack, 3 mon_crab_shell, 4 mon_crab_down,
5 mon_shaman, 6 mon_shaman_attack, 7 mon_shaman_down, 8 mon_totem, 9 mon_robot,
10 mon_robot_attack, 11 mon_robot_rage, 12 mon_robot_down, 13 shot_cannonball, 14 shot_skull,
15 mon_totem_broken, 16 mon_drone.

```
I need 3 separate images for a cartoon mobile artillery game. Make them ONE BY ONE, each as its own image, in the exact order below. Never merge several into one picture. Never add text, letters, numbers, labels, watermarks, frames or grid lines.

SHARED STYLE for every image: bright cartoon game art in the spirit of classic worm artillery games, thick dark brown outline (#1a1410) on every object, soft cel shading, one small white highlight, flat bold colors, simple chunky readable shapes, consistent with round yellow smiley-face fighters. Unless stated otherwise the background is solid pure green (#00FF00) everywhere, no shadows on the background, no green color on the objects themselves (use teal, lime-yellow or olive instead when something must look green). Every object is centered in its cell with generous padding, nothing touches the cell borders. All cells in a grid are exactly equal squares.

=== IMAGE 1 (story_chapters): CHAPTER COVERS ===
Wide image 3:1, three equal square cells in one row. Each cell is a full little scene (NO green background here: each scene fills its cell edge to edge with its own sky), framed as a rounded square card.
1 BACKYARD: a sunny suburban backyard, a tall wooden fence in the middle, a garden bed, a washing line, two round yellow smiley fighters peeking from both sides of the fence holding a bazooka and a grenade
2 SEA OF ISLANDS: small grassy floating islands over a stormy teal sea, dark clouds, wind streaks, one island with an orange lava crack glowing
3 FORTRESS: a tall dark stone fortress tower on a rock at dusk, red banners, torches, small silhouettes of fighters on the battlements, a big crown-shaped shadow behind the tower

=== IMAGE 2 (story_missions): MISSION BADGES ===
Square image, 4x4 grid.
Cells 1–12: round badge icons, all the same size — a circular wooden medallion with a thick dark outline and a light rim, the symbol fills the middle.
1 a tall wooden fence with a small translucent white ghost flying over it
2 five tiny yellow chicks standing in a row, one blue lightning bolt jumping from head to head
3 three small round flags (red, blue, yellow) stuck into one shared garden bed
4 a red pirate crab with a tricorn hat and one claw shaped like a small cannon
5 a swirling grey-blue wind gust bending a palm tree, a small missile flying straight through it
6 a baseball bat knocking a small round fighter off a cliff edge into blue water
7 a round fighter frozen inside a pale-blue ice block, an icicle stuck next to it
8 a carved wooden totem pole with a glowing purple face, a small round wall of earth beside it
9 two crossed arrows pointing at a small fighter from the left and from the right
10 a stitched burlap voodoo doll with button eyes and two pins, a red heart split in half
11 three flaming meteors falling diagonally onto a small dirt mound shelter
12 a giant round metal smiley robot head with riveted plates and glowing red eyes over a floating island
13 a closed brass padlock
14 a bright golden five-pointed star with a white highlight
15 the same star in dull grey (not earned)
16 three golden stars in a small arc

=== IMAGE 3 (story_bosses): CAMPAIGN BOSSES ===
Square image, 4x4 grid, solid green background. Bosses face LEFT, full body, standing on the bottom of the cell (no ground drawn). Same boss has the SAME size, colors and outline in all its cells.
Row 1 — CAPTAIN CRAB, a big red pirate crab with a black tricorn hat, an eye patch, one normal claw and one claw that is a short brass ship's cannon:
1 standing, cannon claw raised
2 firing: cannon claw recoiling with a puff of smoke at the muzzle
3 hidden inside his shell: only the hard red shell with the hat on top and two eyes peeking out, legs tucked in
4 defeated: lying on his back, legs up, hat fallen off, dizzy stars
Row 2 — THE SHAMAN, a round yellow smiley character wearing a big carved wooden voodoo mask with feathers, a grass skirt and a bone staff with a skull on top:
5 standing, staff in hand
6 casting: staff raised, purple sparks around the skull
7 defeated: sitting, mask cracked and askew, dizzy stars
8 a carved wooden totem pole (three stacked faces, the top one glowing purple), about half the shaman's height
Row 3 — THE IRON SMILEY, a giant round steel smiley robot head on short mechanical legs, riveted plates, a grille mouth, glowing eyes, small rocket pods on the sides:
9 standing, eyes glowing cyan
10 firing: a rocket pod open with a flash
11 enraged: eyes glowing red, steam venting, plates glowing orange at the seams
12 defeated: slumped and smoking, one eye dark, a few loose bolts
Row 4 — projectiles and minions:
13 a black iron cannonball with a short lit fuse
14 a small flying bone-white skull with a purple flame trail, pointing RIGHT
15 the same totem pole broken in half, top part lying on the ground, no glow
16 a small round flying drone with a single red eye and four tiny propellers
```
