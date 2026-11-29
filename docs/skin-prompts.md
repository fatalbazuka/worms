# Промты: эксклюзивные скины за главы «Подъёма»

Каждый промт готов целиком — копировать в генератор как есть. На выходе — лист 4×4 из 16 кадров, как у Ледышки (`assets/skin_ice.png`): та же раскладка поз, персонаж смотрит вправо, фон однотонный.

Готовые листы класть в `assets/raw/skins/` под именами из каждого пункта — дальше их нарежет `tools/build_smiley.py`. Скин выдаётся один раз за прохождение своей главы, в коробках и магазине его нет.

## 1. «Росток» — травяной, за главу 1

Файл: `sprout.png`. Фон пурпурный, а не зелёный: скрипт нарезки вырезает зелёный фон и вырезал бы вместе с ним зелёного персонажа.

```
Game sprite sheet, 4x4 grid of 16 equal square cells, solid flat background pure magenta #FF00FF (no gradient, no shadow, no grid lines, no text, no logos). The same single character in every cell, same size and proportions, facing RIGHT, full body, centered with padding. Character base: a round cartoon smiley ball creature with a big expressive face and two small boot feet, no arms, thick dark-brown outline, soft cel shading, glossy highlight, cute polished mobile-game style. Poses in order, left to right, top to bottom: 1 idle calm smile, 2 blink (eyes closed), 3 slight squat, 4 stretched tall, 5 crouch before jump, 6 push-off, 7 mid-air with feet tucked, 8 landing squash, 9 flying sideways in a dash (body tilted, determined face), 10 surprised open mouth, 11 hurt (eyes squeezed into X, teeth gritted), 12 dizzy spiral eyes, 13 aiming (one eye closed, focused), 14 victory jump with huge grin, 15 crying with tears, 16 ghost version (translucent pale spirit with X eyes and wispy tail, same costume silhouette). Costume and colors identical in all 16 frames. Character: "Sprout" — body covered in soft fresh moss and short grass in warm yellow-green and olive tones, a two-leaf sprout growing from the top of the head, a small white daisy tucked by one side, a tiny ladybug sitting on the head, feet are little brown acorn-cap boots. Avoid pure bright neon green; use natural yellowish and olive greens.
```

## 2. «Модник» — зимний, за главу 2

Файл: `frostdandy.png`. Модная тёплая спортивная одежда в духе Боско, но без названия бренда и логотипов.

```
Game sprite sheet, 4x4 grid of 16 equal square cells, solid flat background pure green #00FF00 (no gradient, no shadow, no grid lines, no text, no logos). The same single character in every cell, same size and proportions, facing RIGHT, full body, centered with padding. Character base: a round cartoon smiley ball creature with a big expressive face and two small boot feet, no arms, thick dark-brown outline, soft cel shading, glossy highlight, cute polished mobile-game style. Poses in order, left to right, top to bottom: 1 idle calm smile, 2 blink (eyes closed), 3 slight squat, 4 stretched tall, 5 crouch before jump, 6 push-off, 7 mid-air with feet tucked, 8 landing squash, 9 flying sideways in a dash (body tilted, determined face), 10 surprised open mouth, 11 hurt (eyes squeezed into X, teeth gritted), 12 dizzy spiral eyes, 13 aiming (one eye closed, focused), 14 victory jump with huge grin, 15 crying with tears, 16 ghost version (translucent pale spirit with X eyes and wispy tail, same costume silhouette). Costume and colors identical in all 16 frames. Character: "Frost Dandy" — very warmly and very stylishly dressed in fashionable Russian winter sportswear style: puffy glossy red quilted down jacket wrapping the round body with a white-and-gold folk ornament band, big fluffy fur ushanka hat with ear flaps tied up and a pompom, chunky knitted striped scarf with tassels, rosy frosty cheeks, felt valenki boots on the feet, a little snowflake pin. No logos, no letters.
```

## 3. «Огнеголовый» — огненный, за главу 3

Файл: `hothead.png`

```
Game sprite sheet, 4x4 grid of 16 equal square cells, solid flat background pure green #00FF00 (no gradient, no shadow, no grid lines, no text, no logos). The same single character in every cell, same size and proportions, facing RIGHT, full body, centered with padding. Character base: a round cartoon smiley ball creature with a big expressive face and two small boot feet, no arms, thick dark-brown outline, soft cel shading, glossy highlight, cute polished mobile-game style. Poses in order, left to right, top to bottom: 1 idle calm smile, 2 blink (eyes closed), 3 slight squat, 4 stretched tall, 5 crouch before jump, 6 push-off, 7 mid-air with feet tucked, 8 landing squash, 9 flying sideways in a dash (body tilted, determined face), 10 surprised open mouth, 11 hurt (eyes squeezed into X, teeth gritted), 12 dizzy spiral eyes, 13 aiming (one eye closed, focused), 14 victory jump with huge grin, 15 crying with tears, 16 ghost version (translucent pale spirit with X eyes and wispy tail, same costume silhouette). Costume and colors identical in all 16 frames. Character: "Hothead" — warm orange-red body like glowing hot coal with darker cracks and an ember glow, the top of the head is ON FIRE: tall stylized cartoon flames (yellow core, orange, red tips) rising from the head like hair, flames lean with motion in jump/fly poses and shrink in the hurt and cry poses, sparks around, eyes bright yellow, feet are charred black boots. Ghost frame: a smoky grey spirit with a tiny flame on top.
```

## 4. «Ракетчик» — космический, за главу 4

Файл: `rocketeer.png`. Шапка в виде ракеты.

```
Game sprite sheet, 4x4 grid of 16 equal square cells, solid flat background pure green #00FF00 (no gradient, no shadow, no grid lines, no text, no logos). The same single character in every cell, same size and proportions, facing RIGHT, full body, centered with padding. Character base: a round cartoon smiley ball creature with a big expressive face and two small boot feet, no arms, thick dark-brown outline, soft cel shading, glossy highlight, cute polished mobile-game style. Poses in order, left to right, top to bottom: 1 idle calm smile, 2 blink (eyes closed), 3 slight squat, 4 stretched tall, 5 crouch before jump, 6 push-off, 7 mid-air with feet tucked, 8 landing squash, 9 flying sideways in a dash (body tilted, determined face), 10 surprised open mouth, 11 hurt (eyes squeezed into X, teeth gritted), 12 dizzy spiral eyes, 13 aiming (one eye closed, focused), 14 victory jump with huge grin, 15 crying with tears, 16 ghost version (translucent pale spirit with X eyes and wispy tail, same costume silhouette). Costume and colors identical in all 16 frames. Character: "Rocketeer" — deep violet-blue body with a galaxy pattern of tiny stars and a soft nebula glow, wearing a hat shaped like a small cartoon rocket (white with red fins, a round porthole window, a little flame puffing from its bottom in jump and fly poses), a tiny orbiting moon or ring around the hat, feet are silver moon boots. Clearly different from a classic astronaut with a helmet: no helmet, no visor.
```
