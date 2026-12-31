#!/usr/bin/env python3
"""Разборные боссы «Пати на босса»: листы на зелёном → assets/items/ и src/core/raidArt.js.

    python3 tools/build_raid.py [--sheet файл.png]     # сводная картинка для глаз

Раскладка клеток — assets/raw/PROMPTS_raid.md. Позы одной части обязаны лечь
друг на друга, поэтому режем семьями: у семьи общий холст и общая точка
крепления (origin) — низ щупальца, сустав крыла, шея. Точку ищет mode:
  base  — середина нижнего среза, у каждой клетки своя;
  first — та же точка клетки для всех, взята по срезу первой позы;
  (x, y) — та же точка для всех, в долях клетки;
  mid   — середина картинки (кулаки, снаряды).
k — сколько игровых px в одном px листа; строкой 'w192' — подобрать, чтобы первая
поза семьи была шириной 192 игровых px. Лист raid_glow — свечение на ЧЁРНОМ фоне:
прозрачность берётся из яркости. Листа нет — пропускаем, в игре останется деталь,
нарисованная кодом (src/ui/bossFx.js). Картинки крупнее экранных в PX раз.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from png_opt import save_png

ROOT = Path(__file__).resolve().parent.parent
RAW, OUT = ROOT / 'assets/raw', ROOT / 'assets/items'
PX = 1.5

# Лист, клеток в ряду, семьи: (mode, k, {имя: номер клетки с единицы})
SHEETS = [
    ('raid_kraken_body.png', 2, [
        ('first', .49, {'mon_raid_kraken': 1, 'mon_raid_kraken_attack': 2, 'mon_raid_kraken_weak': 3}),
        ('mid', .44, {'mon_raid_kraken_down': 4}),
    ]),
    ('raid_kraken_parts.png', 4, [
        ('base', .6, {'mon_raid_tent': 1, 'mon_raid_tent_wind': 2, 'mon_raid_tent_slam': 3, 'mon_raid_tent_hurt': 4, 'mon_raid_tent_grab': 5,
                      'mon_raid_tent_sore': 7, 'mon_raid_tent_stump': 8, 'mon_raid_tent_sprout': 9, 'mon_raid_tent_half': 10, 'mon_raid_tent_anchor': 12}),
        ('mid', .42, {'mon_raid_tent_coil': 6}), ('mid', .5, {'fx_raid_tip': 11}), ('mid', .3, {'shot_raid_ink': 13}),
        ('mid', .5, {'fx_raid_puddle': 14}), ('mid', .3, {'fx_raid_blot': 15}), ('mid', 1.1, {'fx_raid_foam': 16}),
    ]),
    ('raid_doll_tops.png', 4, [
        ('first', .52, {'mon_raid_doll_top': 1, 'mon_raid_doll_top_attack': 2, 'mon_raid_doll_top_crack': 3, 'mon_raid_doll_top_down': 4}),
        ('first', .52, {'mon_raid_doll2_top': 5, 'mon_raid_doll2_top_attack': 6, 'mon_raid_doll2_top_crack': 7, 'mon_raid_doll2_top_down': 8}),
        ('base', .34, {'mon_raid_doll3': 9, 'mon_raid_doll3_attack': 10, 'mon_raid_doll3_scared': 11, 'mon_raid_doll3_down': 12}),
        ('mid', .28, {'shot_raid_egg': 13}), ('mid', .28, {'shot_raid_spoon': 14}),
        ('mid', .5, {'fx_raid_shell': 15}), ('mid', .5, {'fx_raid_shell2': 16}),
    ]),
    ('raid_doll_bottoms.png', 2, [
        ('first', .52, {'mon_raid_doll_bot': 1, 'mon_raid_doll_bot_crack': 2}),
        ('first', .52, {'mon_raid_doll2_bot': 3, 'mon_raid_doll2_bot_crack': 4}),
    ]),
    ('raid_clock_body.png', 2, [
        ('first', .44, {'mon_raid_clock': 1, 'mon_raid_clock_attack': 2, 'mon_raid_clock_open': 3, 'mon_raid_clock_down': 4}),
    ]),
    ('raid_clock_parts.png', 4, [
        ('base', .32, {'mon_raid_hand': 1, 'mon_raid_hand_broken': 2}), ('base', .32, {'mon_raid_weight': 3, 'mon_raid_weight_crack': 4}),
        ('mid', .1, {'fx_raid_chain': 5}), ('base', .3, {'mon_raid_cuckoo': 6, 'mon_raid_cuckoo_attack': 7, 'mon_raid_cuckoo_down': 8}),
        ('mid', .3, {'fx_raid_spring': 9}), ('mid', .28, {'shot_raid_bell': 10}), ('mid', .24, {'shot_raid_cog': 11}),
        ('base', .42, {'mon_raid_cage': 12, 'mon_raid_cage_broken': 13}),
        ('mid', .4, {'fx_raid_feathers': 14}), ('mid', .4, {'fx_raid_cogs': 15}), ('mid', .3, {'fx_raid_key': 16}),
    ]),
    ('raid_genie_head.png', 2, [
        ('first', .28, {'mon_raid_genie_head': 1, 'mon_raid_genie_head_attack': 2, 'mon_raid_genie_head_weak': 3, 'mon_raid_genie_head_down': 4}),
    ]),
    ('raid_genie_body.png', 2, [
        ('first', .32, {'mon_raid_genie': 1, 'mon_raid_genie_attack': 2, 'mon_raid_genie_weak': 3, 'mon_raid_genie_down': 4}),
    ]),
    ('raid_genie_parts.png', 4, [
        ('mid', .34, {'mon_raid_fist': 1, 'mon_raid_fist_punch': 2, 'mon_raid_fist_slam': 3, 'mon_raid_fist_sore': 4, 'mon_raid_fist_open': 5,
                      'mon_raid_fist_grab': 6, 'mon_raid_fist_point': 7, 'mon_raid_fist_cast': 8}),
        ('base', .42, {'mon_raid_lamp': 9, 'mon_raid_lamp_smoke': 10, 'mon_raid_lamp_open': 11, 'mon_raid_lamp_broken': 12}),
        ('mid', .28, {'shot_raid_bolt': 13}), ('base', .5, {'fx_raid_tornado': 14}), ('mid', .36, {'fx_raid_ring': 15}), ('mid', .4, {'fx_raid_carpet': 16}),
    ]),
    ('raid_dragon_head.png', 2, [
        ('first', .3, {'mon_raid_dragon_head': 1, 'mon_raid_dragon_head_attack': 2, 'mon_raid_dragon_head_weak': 3, 'mon_raid_dragon_head_down': 4}),
    ]),
    ('raid_dragon_body.png', 2, [
        ('first', .42, {'mon_raid_dragon': 1, 'mon_raid_dragon_charge': 2, 'mon_raid_dragon_weak': 3, 'mon_raid_dragon_down': 4}),
    ]),
    ('raid_dragon_parts.png', 4, [
        ((.17, .83), .62, {'mon_raid_wing': 1, 'mon_raid_wing_up': 2, 'mon_raid_wing_fold': 3, 'mon_raid_wing_torn': 4}),
        ((.11, .62), .52, {'mon_raid_tail': 5, 'mon_raid_tail_up': 6, 'mon_raid_tail_swing': 7, 'mon_raid_tail_sore': 8}),
        ((.8, .42), .36, {'mon_raid_paw': 9, 'mon_raid_paw_claw': 10}), ('base', .38, {'mon_raid_leg': 11, 'mon_raid_leg_up': 12}),
        ('mid', .4, {'shot_raid_flame': 13}), ('mid', .28, {'shot_raid_fireball': 14}), ('mid', .24, {'mon_raid_gem': 15}), ('mid', .4, {'fx_raid_gem': 16}),
    ]),
    ('raid_gadgets.png', 2, [
        ('base', 'w64', {'mon_raid_button': 1, 'mon_raid_button_down': 2}),
        ('mid', 'w26', {'fx_raid_shard': 3}), ('mid', 'w20', {'fx_raid_shard2': 4}),
    ]),
    ('raid_glow.png', 2, [
        ((.5, .5), 'w200', {'fx_raid_shield': 1, 'fx_raid_shield_crack': 2, 'fx_raid_shield_burst': 3}),
    ]),
]


def key_out(im):
    """Зелёный фон → прозрачный, без зелёной каймы (как build_items.key_out, но массивом)."""
    a = np.asarray(im.convert('RGB')).astype(np.int16)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    spill = g - np.maximum(r, b)
    alpha = np.where(spill <= 24, 255, np.clip(255 * (1 - (spill - 24) / 150), 0, 255))
    out = np.dstack([r, np.where(spill > 24, np.maximum(r, b), g), b, alpha]).astype(np.uint8)
    out[alpha < 8] = 0
    return Image.fromarray(out, 'RGBA')


def key_black(im):
    """Чёрный фон → прозрачный: свечение остаётся полупрозрачным и своего цвета."""
    a = np.asarray(im.convert('RGB')).astype(np.float32)
    top = a.max(axis=2, keepdims=True)
    alpha = np.clip((top - 10) / 245 * 255, 0, 255)
    rgb = np.where(top > 0, a / np.maximum(top, 1) * 255, 0)
    out = np.dstack([rgb, alpha]).astype(np.uint8)
    out[alpha[..., 0] < 4] = 0
    return Image.fromarray(out, 'RGBA')


def base_of(cell, box):
    """Середина нижнего среза: по шести нижним строкам."""
    a = np.asarray(cell)[box[3] - 6:box[3], :, 3].max(axis=0)
    xs = np.nonzero(a > 128)[0]
    return ((xs.min() + xs.max() + 1) / 2, box[3])


def main():
    art, made = {}, []
    for file, n, families in SHEETS:
        if not (RAW / file).exists():
            print('нет листа', file)
            continue
        sheet = (key_black if file == 'raid_glow.png' else key_out)(Image.open(RAW / file))
        c = sheet.width // n
        for mode, k, names in families:
            cells = {}
            for name, i in names.items():
                i -= 1
                cell = sheet.crop((i % n * c, i // n * c, (i % n + 1) * c, (i // n + 1) * c))
                box = cell.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox()
                cells[name] = (cell, box)
            if isinstance(k, str):
                box = next(iter(cells.values()))[1]
                k = float(k[1:]) / (box[2] - box[0])
            first = base_of(*next(iter(cells.values()))) if mode == 'first' else None
            at = {name: first or (base_of(cell, box) if mode == 'base'
                                  else ((box[0] + box[2]) / 2, (box[1] + box[3]) / 2) if mode == 'mid'
                                  else (mode[0] * c, mode[1] * c)) for name, (cell, box) in cells.items()}
            # Общий холст семьи — сколько нужно каждой позе вокруг точки крепления
            L = max(at[x][0] - cells[x][1][0] for x in cells); R = max(cells[x][1][2] - at[x][0] for x in cells)
            T = max(at[x][1] - cells[x][1][1] for x in cells); B = max(cells[x][1][3] - at[x][1] for x in cells)
            w, h = int(L + R + 4), int(T + B + 4)
            size = (max(1, round(w * k * PX)), max(1, round(h * k * PX)))
            for name, (cell, box) in cells.items():
                canvas = Image.new('RGBA', (w, h))
                part = cell.crop(box)
                canvas.paste(part, (round(L + 2 - at[name][0] + box[0]), round(T + 2 - at[name][1] + box[1])))
                out = canvas.resize(size, Image.LANCZOS)
                save_png(out, OUT / f'{name}.png', lossy=True)
                art[name] = [round((L + 2) / w, 3), round((T + 2) / h, 3)]
                made.append((name, out))
    body = '\n'.join(f"  {name}: [{x}, {y}]," for name, (x, y) in art.items())
    (ROOT / 'src/core/raidArt.js').write_text(f"""/**
 * Картинки разборных боссов «Пати на босса»: ключ → точка крепления [x, y] в
 * долях картинки (низ щупальца, сустав крыла, срез корпуса). Собирает
 * tools/build_raid.py — руками не править. Позы одной части — на одном холсте
 * с одной точкой, меняются без скачка. Ставит их entities/raidKit.js partImage.
 */
export const RAID_ART = {{
{body}
}};
/** Картинка крупнее, чем в игре, во столько раз. */
export const RAID_PX = {PX};
""", encoding='utf8')
    if '--sheet' in sys.argv:
        big = Image.new('RGB', (1500, 1500), (120, 150, 190))
        x = y = row = 0
        for name, im in made:
            if x + im.width > 1500: x, y, row = 0, y + row + 4, 0
            big.paste(im, (x, y), im); x += im.width + 6; row = max(row, im.height)
        big.save(sys.argv[sys.argv.index('--sheet') + 1])
    print(len(made), 'картинок,', sum((OUT / f'{n}.png').stat().st_size for n, _ in made) // 1024, 'КБ')


if __name__ == '__main__':
    main()
