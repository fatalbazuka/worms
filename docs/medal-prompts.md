# Промт: медали сезона

Один лист — шесть медалей. Игра нарежет его сама (как листы скинов) в
`assets/ui/medal_<id>.png` и напишет номер сезона «S1», «S2»… поверх центра
медали, поэтому центр должен быть пустым.

Порядок на листе (сетка 3×2, слева направо, сверху вниз):
`top1` Чемпион · `top3` Призёр · `diamond` Бриллиант · `gold` Золото ·
`silver` Серебро · `bronze` Бронза.

## Промт (английский — генераторы понимают его лучше)

```
A sprite sheet of 6 cartoon game medals arranged in a 3x2 grid on a solid flat pure green background (#00FF00), evenly spaced, each medal centered in its cell with generous padding, nothing touching the cell edges.
Style: bright casual mobile game UI (like Brawl Stars / Clash Royale), chunky shapes, thick dark brown outlines, soft cel shading, glossy highlights, front view, no perspective tilt, no text, no letters, no numbers anywhere.
Every medal has the same layout: a round medal disc hanging from a short folded ribbon at the top; the CENTER of the disc is a large flat smooth empty circular plate (about 55% of the disc diameter), plain and lighter colored, with no engraving and no symbols — it must stay empty for text to be added later.
Row 1, left: CHAMPION — the most luxurious medal: gold disc with a small golden crown on top of the ribbon, red ribbon, sparkling rubies around the rim, little light rays and twinkles around it.
Row 1, middle: PODIUM / TOP-3 — gold-and-orange disc with a laurel wreath around the rim, purple ribbon, a few twinkles.
Row 1, right: DIAMOND — icy cyan-blue faceted crystal disc with a diamond gem at the top of the rim, light blue ribbon, crystal sparkles.
Row 2, left: GOLD — classic shiny gold disc with a simple beaded rim, yellow ribbon.
Row 2, middle: SILVER — polished silver disc with a simple beaded rim, grey-blue ribbon.
Row 2, right: BRONZE — warm bronze-copper disc with a simple beaded rim, brown-orange ribbon.
No background objects, no shadows on the background, no green tones inside the medals.
```

Если генератор сделал фон не совсем однородным или медали залезли друг на
друга — пришли лист как есть: подрежу и вычищу фон сам.
