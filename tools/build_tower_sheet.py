"""
Нарезка листов в assets/items/ (прозрачный фон, равные клетки):
  assets/raw/tower_items_sheet.png — 4×3: оружие башни, камень, слизень,
      кактус, тролль-Великан в трёх позах;
  assets/raw/bosses_sheet.png — 4×2: йети и лавовый голем в трёх позах и
      их снаряды (снежок, огненный шар);
  assets/raw/affixes_sheet.png — 4×2: эффекты аффиксов (жерло в трёх
      стадиях, сосульки и их осколки, молния и её удар, гравитационная воронка);
  assets/raw/story_bosses.png — 4×4: боссы «Истории» (краб, шаман, робот),
      их снаряды, сломанный тотем и дрон. Нет листа — пропускается.

    python3 tools/build_tower_sheet.py              # все листы
    python3 tools/build_tower_sheet.py fair_bosses.png fair_extras.png   # только эти

Каждая клетка обрезается по непрозрачному и уменьшается до своей высоты.
Порядок клеток — как в промте (assets/raw/PROMPTS_tower_items.md).
"""
import sys
from pathlib import Path
from PIL import Image
from png_opt import save_png   # tools/png_opt.py: PNG покомпактнее, размеры те же
from build_items import key_out  # зелёный фон → прозрачный (для листов на зелёном)

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'assets' / 'items'

# Листы: файл, столбцов, строк и по клеткам слева направо, сверху вниз —
# (имя, высота в px после уменьшения)
SHEETS = [
    ('tower_items_sheet.png', 4, 3, [
        ('shot_weight', 84), ('hand_weight', 100), ('shot_sticky', 92), ('hand_sticky', 100),
        ('shot_spring', 84), ('hand_spring', 100), ('shot_rock', 84), ('mon_slime', 84),
        ('mon_cactus', 120), ('mon_boss', 240), ('mon_boss_throw', 240), ('mon_boss_down', 200),
    ]),
    ('bosses_sheet.png', 4, 2, [
        ('mon_yeti', 240), ('mon_yeti_throw', 240), ('mon_yeti_down', 200), ('shot_snowball', 84),
        ('mon_golem', 240), ('mon_golem_throw', 240), ('mon_golem_down', 200), ('shot_fireball', 70),
    ]),
    ('affixes_sheet.png', 4, 2, [
        ('fx_vent1', 70), ('fx_vent2', 110), ('fx_geyser', 300), ('fx_icicles', 120),
        ('fx_shatter', 100), ('fx_bolt', 320), ('fx_impact', 110), ('fx_vortex', 220),
    ]),
    # Боссы «Истории» (src/entities/storyBosses.js; промт — assets/raw/PROMPTS_story.md)
    ('story_bosses.png', 4, 4, [
        ('mon_crab', 200), ('mon_crab_attack', 200), ('mon_crab_shell', 160), ('mon_crab_down', 160),
        ('mon_shaman', 240), ('mon_shaman_attack', 240), ('mon_shaman_down', 200), ('mon_totem', 120),
        ('mon_robot', 260), ('mon_robot_attack', 260), ('mon_robot_rage', 260), ('mon_robot_down', 220),
        ('shot_cannonball', 70), ('shot_skull', 76), ('mon_totem_broken', 80), ('mon_drone', 84),
    ], 'strays'),
    # «Ночная ярмарка» (src/entities/fairBosses.js; промт — assets/raw/PROMPTS_fair.md).
    # Ряд 3 нарисован Кукловодом — это облик босса fair_spray, ряд 4 — Беглец
    ('fair_bosses.png', 4, 4, [
        ('mon_fair_mole', 200), ('mon_fair_mole_attack', 220), ('mon_fair_mole_hide', 90), ('mon_fair_mole_down', 170),
        ('mon_fair_mirror', 250), ('mon_fair_mirror_attack', 250), ('mon_fair_mirror_shields', 250), ('mon_fair_mirror_down', 200),
        ('mon_fair_spray', 250), ('mon_fair_spray_attack', 250), ('mon_fair_spray_rage', 260), ('mon_fair_spray_down', 190),
        ('mon_fair_flyer', 240), ('mon_fair_flyer_attack', 240), ('mon_fair_flyer_fly', 260), ('mon_fair_flyer_down', 190),
    ], 'strays'),
    # Клетки 13–16 (значки боёв) режет tools/build_story.py; None — не нужна игре
    ('fair_extras.png', 4, 4, [
        None, None, None, ('fx_fair_mound', 70),
        ('fx_fair_target', 70), ('shot_mirror_shard', 44), ('shot_flyer_bolt', 50), None,
    ]),
]


def drop_strays(cell, alpha):
    """Убрать залезшие из соседней клетки обрезки: узкие столбцы непрозрачного,
    отделённые пустой полосой от самого рисунка (дым пушки краба заходит в
    соседнюю клетку). Возвращает маску без них."""
    w = cell.width
    cols = [alpha.crop((x, 0, x + 1, cell.height)).getbbox() is not None for x in range(w)]
    runs, start = [], None
    for x, on in enumerate(cols + [False]):
        if on and start is None:
            start = x
        elif not on and start is not None:
            runs.append((start, x))
            start = None
    for a, b in runs:
        edge = a == 0 or b == w
        if (b - a) < w * (0.12 if edge else 0.06) and len(runs) > 1:
            alpha.paste(0, (a, 0, b, cell.height))
    return alpha

# Можно назвать листы: python3 tools/build_tower_sheet.py fair_bosses.png
ONLY = set(sys.argv[1:])
for file, cols, rows, cells, *opts in SHEETS:
    if ONLY and file not in ONLY:
        continue
    src = ROOT / 'assets' / 'raw' / file
    if not src.exists():
        print('нет листа, пропускаю', file)
        continue
    # Лист на зелёном (без прозрачности) — сперва снять фон
    sheet = Image.open(src)
    sheet = key_out(sheet) if sheet.mode != 'RGBA' or sheet.getpixel((0, 0))[3] == 255 else sheet.convert('RGBA')
    W, H = sheet.size
    cw, ch = W / cols, H / rows
    for i, spec in enumerate(cells):
        if spec is None:
            continue
        name, height = spec
        c, r = i % cols, i // cols
        cell = sheet.crop((round(c * cw), round(r * ch), round((c + 1) * cw), round((r + 1) * ch)))
        # Почти прозрачную кайму не считаем: её даёт сглаживание генератора
        alpha = cell.getchannel('A').point(lambda a: 255 if a > 24 else 0)
        if 'strays' in opts:
            alpha = drop_strays(cell, alpha)
            cell.putalpha(Image.composite(cell.getchannel('A'), alpha, alpha))
        box = alpha.getbbox()
        if not box:
            print('пусто', name)
            continue
        pad = 3
        box = (max(0, box[0] - pad), max(0, box[1] - pad),
               min(cell.width, box[2] + pad), min(cell.height, box[3] + pad))
        img = cell.crop(box)
        k = height / img.height
        img = img.resize((max(1, round(img.width * k)), height), Image.LANCZOS)
        save_png(img, OUT / f'{name}.png', lossy=True)
        print('ok', name, img.size)
