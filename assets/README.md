# Картинки игры

Содержимое этой папки, кроме `raw/`, **генерируется** — руками ничего не правим.
Листы лежат в `raw/` (рядом промты `PROMPTS_*.md`), режет их скрипт:

| Что в игре | Скрипт |
|---|---|
| `items/hand_*`, `items/shot_*` — оружие в руке и снаряды | `tools/build_items.py`, `build_new_weapons.py`, `build_compat8.py` |
| `anim/{boom,puff,splash}.png`, `items/fx_{muzzle,ring,star,dust}.png`, `items/mk_*.png` — эффекты боя, стрелка хода, прицел, надгробие, значки | `tools/build_fx.py` |
| `anim/*` (огонь, газ, молния…), `items/st_*`, `items/affix_*` | `tools/build_compat8.py` |
| `items/mon_*` — монстры и боссы | `tools/build_tower_sheet.py` |
| `smiley.png`, `skin_*.png` — бойцы | `tools/build_smiley.py` |
| `bg/*.jpg`, `terrain/<тема>/{soil,grass}.png` — фоны мест, земля и трава | `tools/build_location_art.py` |

Ключи картинок и размеры кадров — `src/core/assets.js`.

## Земля

* `soil.png` тайлится целиком (256×256).
* `grass.png` — полоса высотой 44 px, повторяется по ширине.

## Если файла нет

Любого файла может не быть — движок молча подставит цветной плейсхолдер
(запасные цвета лежат в `fallback` каждой темы в `src/core/biomes.js`),
и игра останется играбельной.
