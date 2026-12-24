# Промт на эффекты боя и метки: замена картинок из Worms Armageddon

Две картинки, каждая отдельным изображением. Раскладка клеток — источник правды для нарезки.

| № | Файл | Что заменяет |
|---|---|---|
| 1 | assets/raw/fx_boom.png | `fx_flash`, `fx_smoke`; новое — всплеск, вспышка у ствола, пыль |
| 2 | assets/raw/fx_marks.png | `marker_0/1`, `crosshair_0/1`, `grave`; новое — значки событий |

Стрелка и прицел — белые: цвет команды (красный, синий, зелёный, жёлтый) накладывает игра.

```
I need 2 separate images for a cartoon mobile artillery game. Make them ONE BY ONE, each as its own image, in the exact order below. Never merge them into one picture. Never add text, letters, numbers, labels, watermarks, frames or grid lines.

SHARED STYLE: original bright cartoon game art, thick dark brown outline (#1a1410), soft cel shading, flat bold colors, simple chunky shapes that stay readable at 48 pixels, consistent with round yellow smiley-face fighters. Do not imitate or copy sprites from any existing game. Background is solid pure green (#00FF00) everywhere, no shadows and no glow on the background, no semi-transparent edges. Never use green on the objects. Square image, 4x4 grid of exactly equal square cells. Every object is centered in its cell with generous padding, nothing touches the cell borders.

=== IMAGE 1 (fx_boom): BATTLE EFFECTS ===
Rows 1-3 are animations: 4 frames from left to right, the same object growing and falling apart, all centered on the same point.
Row 1 — EXPLOSION, no outline: 1 small white-hot round core with short spiky rays; 2 big round fireball, white center, yellow and orange bubbly edge, filling most of the cell; 3 the fireball breaking into orange and dark red puffs with a hole in the middle; 4 a loose ring of fading grey-brown smoke puffs with a few embers.
Row 2 — SMOKE PUFF, light warm grey with a soft lilac shadow on the bottom: 5 small round puff; 6 big fluffy three-lobed puff; 7 the puff splitting into two parts; 8 three tiny leftover wisps.
Row 3 — WATER SPLASH seen from the side, icy blue and white: 9 low wide splash with small drops; 10 tall crown-shaped splash with a column in the middle; 11 the crown falling apart into big drops; 12 flat ripple with two last drops.
Row 4 — single effects: 13 muzzle flash pointing RIGHT, a yellow-orange star-shaped burst with a long middle tongue; 14 a clean PURE WHITE round shockwave ring, thick, empty inside, no outline, slightly uneven like a brush stroke; 15 comic impact star with 8 uneven points, white center, yellow edge, thick outline; 16 low wide dust cloud kicked up by a landing, sandy beige, spreading to both sides.

=== IMAGE 2 (fx_marks): MARKS AND BADGES ===
1 a chunky short arrow pointing straight DOWN, PURE WHITE with light grey cel shading and a thick dark outline
2 a round aiming crosshair: a ring with four short ticks pointing inwards and a small dot in the center, PURE WHITE with a thick dark outline, empty inside
3 a small funny gravestone with a sad smiley face carved into it, grey-blue stone, a tuft of dry yellow grass at the bottom
4 a cartoon skull with a cracked top and a silly grin
5 a blue shield cracked in half with small shards flying off
6 a small golden crown with three red gems
7 a round black bomb with an alarm clock face and a short burning fuse
8 a yellow smiley face with crossed-out eyes and stars circling above
9 a fist hitting, seen from the side, moving RIGHT, with short speed lines
10 a red heart with a white plus sign
11 a red heart broken in two pieces
12 a flame badge: a stylized orange fire with a white-hot center
13 a snowflake crystal, icy blue with a white center
14 a purple swirl vortex
15 a wooden supply crate with a question-mark-free lid slightly open and golden light coming out
16 a red and white bullseye target with a dart in the center
```

Подключение: `tools/build_tower_sheet.py` (добавить два листа в SHEETS), ключи в `src/core/assets.js`,
взрыв и дым — `src/ui/Fx.js`, стрелка — `src/entities/WormView.js`, прицел — `src/ui/aimDraw.js`.
