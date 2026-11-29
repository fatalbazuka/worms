# Рисованный интерфейс Smiles — промты для генератора

Идея стиля — **«игрушка из мира башни»**: интерфейс сделан из тех же
материалов, что и острова, на которых дерутся смайлики. Кнопки — толстые
лакированные дощечки и камешки с травяной кромкой, панели — пергамент в
деревянной рамке, значки — маленькие нарисованные предметы, а не эмодзи.
Мелкого текста почти нет: картинка говорит сама.

## Как генерировать

- **Общая приставка** — вставляй её в начало **каждого** промта, чтобы всё
  вышло в одном стиле:

  > Hand-painted 2D mobile game UI asset in a cheerful cartoon style that matches round yellow smiley characters and floating grassy earth islands. Thick dark-brown outline (#2b1a10), soft painted shading, warm light from the top-left, chunky toy-like shapes, slightly glossy. No text, no letters, no numbers, no watermark. Single object, centered, fully visible, transparent background.

- **Фон.** Если генератор не умеет прозрачный фон, проси сплошной ярко-зелёный
  (`solid #00FF00 background`) — я вырежу сам.
- **Размер.** Указан у каждого файла. Можно больше в те же пропорции.
- **Имя файла.** Сохраняй под именем из списка и присылай пачкой — я
  подключу.
- **Кнопки и панели растягиваются** (9-slice): середина должна быть
  **ровной, без узоров** — украшения только по краям и в углах. Это сказано
  в промтах, но проверь глазами.

## Пачка 1 — проверить стиль (5 файлов)

Сначала только эти пять: по ним видно, получился ли стиль. Если да — делаем
остальное.

| Файл | Размер | Промт (после приставки) |
|---|---|---|
| `ui_bg_menu.png` | 1080×1920, **без прозрачности** | Vertical painted background for a mobile game main menu: soft morning sky with gentle gradient from light blue at the top to warm peach at the bottom, a distant tall tower made of stacked floating grassy earth islands with tiny palm trees and waterfalls, a few wispy clouds. Calm, low-contrast middle area for interface on top. No characters. Not transparent, fills the whole frame. |
| `ui_btn_orange.png` | 1200×300 | Wide chunky horizontal button: a thick glossy orange-amber lacquered wooden plank with rounded corners, darker orange bottom edge giving a 3D pressable depth, tiny painted grass tufts and a small golden rivet in each corner. The middle area is smooth and flat with no details so it can be stretched horizontally. |
| `ui_panel.png` | 1024×640 | Rectangular card: smooth warm parchment inside a chunky rounded wooden frame with small iron corner brackets, slight drop shadow underneath. Inner parchment area completely plain and even, no texture details in the middle, so it can stretch. |
| `ui_tab_duels.png` | 256×256 | Icon: a rolled parchment scroll with a red wax seal and two tiny crossed cartoon swords over it. |
| `ui_league_gold.png` | 256×256 | League emblem: a heraldic golden shield with a big glossy star in the center, small laurel leaves on the sides, sparkle highlights. |

## Пачка 2 — кнопки, панели, полосы

| Файл | Размер | Промт (после приставки) |
|---|---|---|
| `ui_btn_blue.png` | 1200×300 | Same shape as the orange plank button but painted turquoise-blue lacquer, darker blue bottom edge for 3D depth, small golden rivets in the corners, flat stretchable middle. |
| `ui_btn_red.png` | 1200×300 | Same shape as the orange plank button but painted bright tomato-red lacquer, darker red bottom edge, small golden rivets, flat stretchable middle. |
| `ui_btn_green.png` | 1200×300 | Same shape as the orange plank button but painted fresh grass-green lacquer, darker green bottom edge, small golden rivets, flat stretchable middle. |
| `ui_btn_wood.png` | 1200×300 | Same shape as the orange plank button but natural light wood with visible soft grain only near the edges, darker brown bottom edge, flat stretchable middle. Used for neutral buttons. |
| `ui_chip.png` | 512×160 | Small rounded wooden sign plank, light wood, dark outline, short 3D bottom edge, flat stretchable middle. |
| `ui_tabbar.png` | 1080×220 | Long horizontal wooden shelf board for the bottom navigation bar: warm brown planks joined together, a few iron nails, grassy fringe along the top edge. Fills the whole width, flat in the middle. |
| `ui_tab_glow.png` | 256×256 | Soft round golden glow spot with a few sparkles, used behind the selected tab icon. Transparent edges. |
| `ui_season.png` | 1200×200 | Long ribbon banner: a red-and-gold cloth ribbon with a small checkered race flag on the left end, flat even middle for text, stretchable. |
| `ui_feed.png` | 900×120 | Small speech-bubble shaped dark-navy sign with rounded ends and a tiny tail at the bottom, flat middle for a single line of text. |
| `ui_progress.png` | 1000×80 | Empty progress bar tube: rounded dark wooden groove with a dark outline, flat inside. |
| `ui_progress_fill.png` | 1000×80 | Progress bar filling: glossy golden-orange liquid with a light highlight stripe on top, rounded ends, flat. |

## Пачка 3 — значки вкладок и разделов

| Файл | Размер | Промт (после приставки) |
|---|---|---|
| `ui_tab_battle.png` | 256×256 | Icon: a chunky cartoon bazooka crossed with a round black bomb with a lit fuse. |
| `ui_tab_rating.png` | 256×256 | Icon: a shiny golden trophy cup with two handles and a small star on it, standing on a little wooden base. |
| `ui_tab_skins.png` | 256×256 | Icon: a tiny wooden coat hanger holding a red cartoon superhero cape and a small party hat. |
| `ui_tab_profile.png` | 256×256 | Icon: a round golden medallion with a simple smiling yellow face in the center. |
| `ui_ic_tasks.png` | 192×192 | Icon: a small wooden clipboard with a paper list and a big green check mark. |
| `ui_ic_tours.png` | 192×192 | Icon: a small golden cup on a red ribbon with a tournament bracket drawn behind it. |
| `ui_ic_modes.png` | 192×192 | Icon: a small rolled treasure map with a red X and a tiny compass. |
| `ui_ic_friend.png` | 192×192 | Icon: two round yellow smiley faces side by side, one waving. |
| `ui_ic_quick.png` | 192×192 | Icon: a bright yellow lightning bolt over a small round target. |
| `ui_ic_duel.png` | 256×256 | Icon: two crossed cartoon bazookas over a round wooden shield. |
| `ui_ic_coin.png` | 128×128 | Icon: a single thick shiny gold coin with a smiley face embossed on it. |
| `ui_ic_box.png` | 160×160 | Icon: a small wooden treasure chest with golden trim and a light glow from the slightly open lid. |

## Пачка 4 — значки лиг (7 штук, 256×256)

Все в одной форме — геральдический щит, отличается материал и украшения.

| Файл | Промт (после приставки) |
|---|---|
| `ui_league_wood.png` | League emblem: a simple heraldic shield made of light carved wood with a small leaf in the center. |
| `ui_league_iron.png` | League emblem: a heraldic shield made of grey riveted iron with a small hammer in the center. |
| `ui_league_bronze.png` | League emblem: a heraldic shield of polished bronze with a small star in the center. |
| `ui_league_silver.png` | League emblem: a heraldic shield of shining silver with a star in the center and two small laurel leaves. |
| `ui_league_gold.png` | (из пачки 1) |
| `ui_league_ruby.png` | League emblem: a heraldic golden shield with a large faceted red ruby in the center, laurel leaves and sparkles. |
| `ui_league_legend.png` | League emblem: a heraldic shield of glowing purple crystal with golden wings on the sides and a small crown on top. |

## Что уже подключено (лист UI-кита)

Пачки 1–4 пришли одним листом на зелёном фоне. Он нарезан в `assets/ui/`
(прозрачность по зелёному, 256 цветов — лист весит около 400 КБ), детали
регистрируются в `src/core/assets.js` (`UI_ART`), «девятка» — в
`src/ui/theme.js` (`ART`, `drawNine`, `ensureArt`).

- Кнопки меню — дощечки: `normal` → дерево, `active` → оранжевая,
  `primary` → красная; можно звать цвет прямо: `orange`, `blue`, `green`,
  `red`, `wood`. `flat` — прежняя тёмная плашка (крупные панели в бою).
- Главная: фон-закат, щит лиги у имени, полоса лиги — желобок с золотом,
  уровень и магазин — таблички, сезон — красная лента с флажком, лента
  событий — пузырь, «Путь новичка» — пергамент, кнопки со значками вместо
  эмодзи, вкладки — полка с травой и нарисованными значками.
- Топ, дуэли, друзья — строки-дощечки, у очков щит лиги; праздник лиги —
  большим щитом.
- Без картинок (не загрузились) всё рисуется по-старому.

Фон меню пока — закат из `assets/bg/classic.jpg`; `ui_bg_menu.png` из пачки
1 не рисовали — можно добавить позже.

## Что сделаю, когда пришлёшь

- Фон меню — картинкой, вместо тёмной заливки.
- Все кнопки и панели — из нарисованных деталей (растягиваются по ширине),
  вместо одинаковых плашек с градиентом.
- Значки вкладок и разделов — нарисованные, без эмодзи.
- Лиги — щитами в шапке, в рейтинге и на празднике новой лиги.
- Текст — урежу: на кнопках одно-два слова без подписей мелким шрифтом.
