# Промт на графику пятой главы «Ночная ярмарка» (cm-18 – cm-21)

Семь картинок, каждая отдельным изображением. Раскладка клеток — источник
правды для нарезки. Файлы класть так:

| № | Файл | Что |
|---|---|---|
| 1 | assets/raw/fair_bosses.png | 4 босса × 4 позы (сетка 4×4) |
| 2 | assets/raw/fair_extras.png | свита, снаряды, метки, значки миссий (сетка 4×4) |
| 3 | assets/raw/fair_chapter.png | обложка главы (квадрат) |
| 4–7 | assets/raw/skins/fair_mole.png, fair_mirror.png, fair_puppet.png, fair_flame.png | скины-награды (лист бойца 4×4, как у прочих скинов) |

Боссы главы (id миссий — src/campaign/story.js):
cm-18 «Бей крота» — Землеед (`fair_mole`), cm-19 «Комната смеха» — Зеркальщик (`fair_mirror`),
cm-20 «Ниточки» — Кукловод (`fair_puppet`), cm-21 «Огненный побег» — Беглец (`fair_flame`).

Награды за первую победу: cm-18 «Кротыш», cm-19 «Блик», cm-20 «Ниточка», cm-21 «Огонёк».

```
I need 7 separate images for a cartoon mobile artillery game. Make them ONE BY ONE, each as its own image, in the exact order below. Never merge several into one picture. Never add text, letters, numbers, labels, watermarks, frames or grid lines.

SHARED STYLE for every image: bright cartoon game art in the spirit of classic worm artillery games, thick dark brown outline (#1a1410) on every object, soft cel shading, one small white highlight, flat bold colors, simple chunky readable shapes, consistent with round yellow smiley-face fighters. Theme of the whole set: a spooky-fun NIGHT FUNFAIR — striped circus tents, string lights, carnival colors (deep purple, crimson, warm gold, teal). Unless stated otherwise the background is solid pure green (#00FF00) everywhere, no shadows on the background, no green color on the objects themselves (use teal, lime-yellow or olive instead). Every object is centered in its cell with generous padding, nothing touches the cell borders. All cells in a grid are exactly equal squares.

=== IMAGE 1 (fair_bosses): FOUR FUNFAIR BOSSES ===
Square image, 4x4 grid, solid green background. Bosses face LEFT, full body, standing on the bottom of the cell (no ground drawn). The same boss has the SAME size, colors and outline in all four of its cells. One boss per row, poses in order: 1 standing, 2 attacking, 3 special state, 4 defeated (lying or slumped, dizzy stars).
Row 1 — THE GROUND-EATER: a giant chubby purple-brown mole worm with a round smiley face, tiny dark sunglasses, huge buck teeth, two big digging claws, a dented carnival "whack-a-mole" mallet stuck in its fur.
  1 standing half out of a dirt hole; 2 bursting up out of the ground mouth wide open, dirt chunks flying; 3 only a mound of dirt with the tip of its nose and the sunglasses peeking out; 4 defeated: flopped over the hole edge, tongue out, dizzy stars.
Row 2 — THE MIRROR MASTER: a tall slim knight made of polished silver and pale-blue glass, a round smiley face of mirror glass, a fairground "hall of mirrors" golden frame worn like a shield on one arm, a thin glass rapier.
  5 standing, shield in front; 6 attacking: shield flashing a bright white reflected beam forward; 7 two mirror shields floating on both sides of him, a cold glow; 8 defeated: cracked mirror face, shards on the floor, dizzy stars.
Row 3 — THE PUPPETEER: a floating ringmaster in a crimson tailcoat and a tall top hat, a long curly moustache, a wooden puppet-control cross bar in each hand with glowing gold strings hanging down, no legs — the coat tails float like smoke.
  9 floating, cross bars raised; 10 attacking: yanking the strings hard, sparks running down them; 11 furious: strings glowing red, eyes glowing, top hat smoking; 12 defeated: tangled in his own strings, hat fallen over his eyes.
Row 4 — THE FIRE RUNNER: a lanky fire-breathing circus acrobat, a round orange smiley face with a flaming mohawk, a gold-and-red striped leotard, a burning torch, tiny bat-like wings of flame on the back.
  13 crouching ready to leap, grinning; 14 attacking: blowing a big fireball from his mouth; 15 leaping upward, wings spread, trail of sparks below; 16 defeated: sitting smoked and sooty, flame on the head reduced to a tiny wisp.

=== IMAGE 2 (fair_extras): MINIONS, SHOTS, MARKS, BADGES ===
Square image, 4x4 grid. Cells 1–12 on solid green background; cells 13–16 are round badges (see below).
1 a wooden carnival puppet ANCHOR: a small marionette doll on a short post, button eyes, a glowing gold string rising from its head
2 the same anchor broken: post snapped, doll lying in two halves, string cut, no glow
3 a glowing gold string loop shaped like a small lasso around nothing (to put over a captured fighter's head)
4 a small round dirt mound with cracks and a tiny trembling top (where the mole will come out)
5 a big round red-white target mark on the ground with a small mole paw print in the middle
6 a sharp spinning mirror shard projectile, pale blue glass with a white glint, pointing RIGHT
7 a round fireball with a short flame tail, pointing RIGHT
8 a small floating island chunk of cracked dark rock with a glowing orange crack across it (a crumbling platform)
9 a golden "hall of mirrors" shield alone, facing LEFT
10 a tiny clockwork carnival drummer toy with a wind-up key (minion), facing LEFT
11 a pile of popcorn and broken ticket stubs (decoration)
12 a striped circus tent peg with a short rope (decoration)
13–16 round badge icons, all the same size — a circular wooden medallion with a thick dark outline and a light rim, the symbol fills the middle:
13 a mole face with sunglasses popping out of a hole, a mallet above
14 a golden mirror frame with a cracked reflection of a smiley
15 a wooden puppet-control cross bar with three strings
16 a flaming acrobat leaping up between floating rocks over glowing lava

=== IMAGE 3 (fair_chapter_cover): CHAPTER COVER ===
One square image, a full little scene filling the image edge to edge with its own night sky, framed as a rounded square card (NO green background here): a night funfair on a hill, a big striped circus tent, a Ferris wheel with string lights, a hall-of-mirrors booth, a dark tower of floating rocks rising into the sky behind the tent with a fiery figure at the top and a glow of lava at the bottom, giant puppet strings hanging from the clouds.

=== IMAGES 4–7: REWARD SKIN SPRITE SHEETS ===
Each skin sheet: square image, 4x4 grid of equal square cells, solid pure green background (#00FF00) everywhere, no shadows on the background. The same round smiley-face character in 16 poses, side view facing RIGHT, same size and same ground line in every cell, generous padding, nothing touches cell borders, no green on the character.
Poses in order, left to right, top to bottom:
1 idle, 2 idle blinking, 3 idle crouch, 4 idle stretching up, 5 jump crouch, 6 jump push-off, 7 in the air, 8 landing, 9 flying forward fast, 10 surprised, 11 hurt with a bump on the head, 12 dizzy with stars circling, 13 aiming with a determined look, 14 victory cheer with arms up, 15 crying with tears, 16 its translucent ghost floating.

Image 4 (fair_mole): soft brown-purple furry smiley with tiny black sunglasses, two big buck teeth and a yellow miner's helmet with a small lamp.
Image 5 (fair_mirror): pale-blue glass smiley with a polished silver rim around the face and a white glint across it, a tiny golden mirror frame worn like a medal.
Image 6 (fair_puppet): wooden marionette smiley with painted rosy cheeks, button eyes, visible joint pegs and two thin gold strings rising from its head and going out of the cell top.
Image 7 (fair_flame): orange smiley with a small flaming mohawk, a gold-and-red striped acrobat headband and a few sparks around it.
```
