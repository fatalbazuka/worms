#!/usr/bin/env python3
"""Нарезка эффектов боя и значков (промт — assets/raw/PROMPTS_fx.md).

    python3 tools/build_fx.py

Два листа 4×4 на зелёном фоне #00FF00:
  assets/raw/fx_boom.png  — ряды 1–3: анимации взрыва, дыма и всплеска
                            (ленты assets/anim/{boom,puff,splash}.png),
                            ряд 4: вспышка у ствола, белое кольцо, звезда удара, пыль;
  assets/raw/fx_marks.png — стрелка «чей ход», прицел, надгробие и значки выкриков mk_*.

Кто рисует: src/ui/Fx.js, src/entities/WormView.js, src/ui/aimDraw.js; ключи и
размеры кадров — src/core/assets.js (ANIM_META печатает этот скрипт).

Подводный камень: кадры взрыва и дыма режутся рамкой с центром в центре
клетки — иначе огненный шар «прыгает» относительно точки взрыва.
"""
from PIL import Image

from build_compat8 import (ALPHA_CUT, ANIM, ITEMS, RAW, WARN, WEIGHT, bbox, cells, cut_sheet, key_green, save)


def strip(file, row, name, height, centered):
    sheet = key_green(Image.open(RAW / file))
    boxes = cells(sheet, 4, 4)
    frames = [sheet.crop(boxes[(row - 1) * 4 + i]) for i in range(4)]
    bbs = [bbox(f) for f in frames]
    w, h = frames[0].size
    u = [min(b[0] for b in bbs), min(b[1] for b in bbs), max(b[2] for b in bbs), max(b[3] for b in bbs)]
    if u[0] <= 1 or u[1] <= 1 or u[2] >= w - 1 or u[3] >= h - 1:
        WARN.append(f'{name}: рисунок касается края клетки {u}')
    if centered:
        r = max(w / 2 - u[0], u[2] - w / 2, h / 2 - u[1], u[3] - h / 2) + 2
        u = [round(w / 2 - r), round(h / 2 - r), round(w / 2 + r), round(h / 2 + r)]
    else:
        u = [u[0] - 2, u[1] - 2, u[2] + 2, u[3]]
    k = height / (u[3] - u[1])
    fw, fh = round((u[2] - u[0]) * k), height
    out = Image.new('RGBA', (fw * 4, fh), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        out.paste(f.crop(u).convert('RGBa').resize((fw, fh), Image.LANCZOS).convert('RGBA'), (i * fw, 0))
    save(out, ANIM / f'{name}.png')
    print(f'  {name}: [{fw}, {fh}]')


def main():
    assert ALPHA_CUT
    strip('fx_boom.png', 1, 'boom', 200, True)
    strip('fx_boom.png', 2, 'puff', 120, True)
    strip('fx_boom.png', 3, 'splash', 140, False)
    cut_sheet('fx_boom.png', 4, 4, {
        13: ('fx_muzzle', 104), 14: ('fx_ring', 176), 15: ('fx_star', 120), 16: ('fx_dust', 128),
    }, ITEMS)
    cut_sheet('fx_marks.png', 4, 4, {
        1: ('mk_arrow', 64), 2: ('mk_aim', 80), 3: ('mk_grave', 88), 4: ('mk_skull', 72),
        5: ('mk_shield', 72), 6: ('mk_crown', 80), 7: ('mk_bomb', 72), 8: ('mk_ko', 80),
        9: ('mk_fist', 88), 10: ('mk_heal', 72), 11: ('mk_broken', 72), 12: ('mk_flame', 72),
        13: ('mk_snow', 72), 14: ('mk_vortex', 104), 15: ('mk_crate', 80), 16: ('mk_target', 80),
    }, ITEMS)
    print(f'{len(WEIGHT)} файлов, {sum(WEIGHT.values())} байт')
    for w in WARN:
        print('ВНИМАНИЕ:', w)


if __name__ == '__main__':
    main()
