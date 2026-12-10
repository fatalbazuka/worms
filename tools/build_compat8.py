#!/usr/bin/env python3
"""Нарезка графики COMPAT 8 (раскладка клеток — assets/raw/PROMPTS_compat8.md).

    python3 tools/build_compat8.py

Листы на зелёном фоне #00FF00 → прозрачные картинки:
  assets/raw/items/weapons3.png        — оружие 33–40: hand_<id>, shot_<id>, лёд на бойце;
  assets/raw/items/weapons4_hands.png  — оружие в перчатке, у которого ещё эмодзи
                                         (пчёлы, бур, магнит, овца), пчела, пузырь;
  assets/raw/items/weapons4_shots.png  — их же снаряды в полёте;
  assets/raw/affix_icons.png           — значки аффиксов боя affix_<id>, стрелки, медаль;
  assets/raw/fx_compat8.png            — эффекты нового оружия fx_*;
  assets/raw/status_icons.png          — значки состояний над бойцом st_*;
  assets/raw/anim_*.png                — анимации: каждый ряд — 4 кадра, лента
                                         assets/anim/<имя>.png (кадры подряд слева направо).

Куда что идёт и как грузится — src/core/assets.js (COMPAT8_*, ANIM_META).
Клетки, которые игра не показывает, не режутся (список — в отчёте ниже и в
assets.js). Аватарки (avatars1/2.png) пока не режутся вовсе.

Подводные камни:
  - Ключ зелёного — не порог, а «размешивание»: у полупрозрачного ореола
    (молния, кольцо метки) доля зелёного даёт прозрачность, цвет
    восстанавливается без зелени. До SPILL_KEEP «перевеса зелёного» пиксель
    считается своим цветом: иначе лаймовый газ и бирюзовое лечение съело бы.
  - Кадры анимации режутся ОДНОЙ общей рамкой (объединение рамок четырёх
    клеток): предмет не дёргается, опорная точка одна.
  - Уменьшение — в premultiplied-альфе (RGBa): по краю нет тёмной/зелёной каймы.
"""
from pathlib import Path

import numpy as np
from PIL import Image
from png_opt import save_png   # tools/png_opt.py: PNG покомпактнее, размеры те же

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / 'assets/raw'
ITEMS = ROOT / 'assets/items'
UI = ROOT / 'assets/ui'
ANIM = ROOT / 'assets/anim'

SPILL_KEEP = 34        # перевес зелёного, который ещё считается цветом предмета
SPILL_KEEP_LIME = 72   # для лаймового газа и лечения (свои тени зеленее)
ALPHA_CUT = 24         # что прозрачнее (из 255) — не в счёт рамки


def key_green(im, keep=SPILL_KEEP):
    """Зелёный фон → прозрачность, с восстановлением цвета полупрозрачных краёв."""
    a = np.asarray(im.convert('RGB')).astype(np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    spill = g - np.maximum(r, b)
    raw = np.clip(1 - spill / 255.0, 0, 1)            # точное «размешивание», если у предмета g≈max(r,b)
    # Плавный переход от «свой цвет» к «размешанный» на полосе keep…keep+30
    t = np.clip((spill - keep) / 30.0, 0, 1)
    alpha = 1 * (1 - t) + raw * t
    alpha = np.where(spill <= keep, 1.0, alpha)
    al = np.maximum(alpha, 1e-3)
    out = np.empty_like(a)
    out[..., 0] = r / al
    out[..., 1] = (g - (1 - alpha) * 255) / al
    out[..., 2] = b / al
    out = np.clip(out, 0, 255)
    # Остаток зелени на краях — не выше max(r, b) + keep
    out[..., 1] = np.minimum(out[..., 1], np.maximum(out[..., 0], out[..., 2]) + keep)
    alpha = np.where(alpha < 0.04, 0, alpha)
    rgba = np.dstack([out, alpha * 255]).round().astype(np.uint8)
    rgba[rgba[..., 3] == 0, :3] = 0
    return Image.fromarray(rgba, 'RGBA')


def cells(sheet, cols, rows):
    """Клетки листа слева направо, сверху вниз (координаты рамок)."""
    cw, ch = sheet.width / cols, sheet.height / rows
    return [(round(c * cw), round(r * ch), round((c + 1) * cw), round((r + 1) * ch))
            for r in range(rows) for c in range(cols)]


def bbox(img):
    return img.getchannel('A').point(lambda v: 255 if v > ALPHA_CUT else 0).getbbox()


def fit(img, size):
    """Вписать в квадрат size по большей стороне (в premultiplied-альфе)."""
    k = size / max(img.size)
    w, h = max(1, round(img.width * k)), max(1, round(img.height * k))
    return img.convert('RGBa').resize((w, h), Image.LANCZOS).convert('RGBA')


def touches(box, cell_w, cell_h, pad=2):
    return box[0] <= pad or box[1] <= pad or box[2] >= cell_w - pad or box[3] >= cell_h - pad


WARN = []
WEIGHT = {}


def save(img, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    WEIGHT[str(path.relative_to(ROOT))] = save_png(img, path, lossy=True)


def cut_one(sheet, box, name, size, out, flip=False, rotate=0, clip=None):
    # clip — доля клетки (x0, y0, x1, y1): отрезать то, что залезло от соседа
    if clip:
        w, h = box[2] - box[0], box[3] - box[1]
        box = (box[0] + round(clip[0] * w), box[1] + round(clip[1] * h),
               box[0] + round(clip[2] * w), box[1] + round(clip[3] * h))
    cell = sheet.crop(box)
    if rotate:
        cell = cell.rotate(rotate, resample=Image.BICUBIC, expand=True)
    bb = bbox(cell)
    if not bb:
        WARN.append(f'{name}: пустая клетка')
        return
    if touches(bb, cell.width, cell.height) and not rotate and not clip:
        WARN.append(f'{name}: рисунок касается края клетки {bb}')
    art = cell.crop(bb)
    if flip:
        art = art.transpose(Image.FLIP_LEFT_RIGHT)
    save(fit(art, size), out / f'{name}.png')


def cut_sheet(file, cols, rows, plan, out, keep=SPILL_KEEP):
    """plan: {номер клетки с 1: (имя, размер[, параметры])}."""
    sheet = key_green(Image.open(RAW / file), keep)
    boxes = cells(sheet, cols, rows)
    for n, spec in plan.items():
        name, size, *opt = spec
        cut_one(sheet, boxes[n - 1], name, size, out, **(opt[0] if opt else {}))


def cut_anim(file, rows, keep=SPILL_KEEP):
    """rows: {номер ряда с 1: (имя, размер по большей стороне кадра[, параметры])}."""
    src = Image.open(RAW / file)
    boxes = cells(src, 4, 4)
    for row, spec in rows.items():
        name, size, *opt = spec
        opt = opt[0] if opt else {}
        sheet = key_green(src, opt.get('keep', keep))
        frames = [sheet.crop(boxes[(row - 1) * 4 + i]) for i in range(4)]
        bbs = [bbox(f) for f in frames]
        if not all(bbs):
            WARN.append(f'{name}: пустой кадр')
            continue
        # Одна рамка на все кадры — объединение
        u = (min(b[0] for b in bbs), min(b[1] for b in bbs), max(b[2] for b in bbs), max(b[3] for b in bbs))
        pad = 2
        u = (max(0, u[0] - pad), max(0, u[1] - pad), min(frames[0].width, u[2] + pad), min(frames[0].height, u[3] + pad))
        frames = [f.crop(u) for f in frames]
        if opt.get('flip'):
            frames = [f.transpose(Image.FLIP_LEFT_RIGHT) for f in frames]
        if opt.get('height'):
            k = opt['height'] / frames[0].height
        else:
            k = size / max(frames[0].size)
        fw, fh = max(1, round(frames[0].width * k)), max(1, round(frames[0].height * k))
        strip = Image.new('RGBA', (fw * 4, fh), (0, 0, 0, 0))
        for i, f in enumerate(frames):
            strip.paste(f.convert('RGBa').resize((fw, fh), Image.LANCZOS).convert('RGBA'), (i * fw, 0))
        save(strip, ANIM / f'{name}.png')
        print(f'  {name}: кадр {fw}×{fh}')
        ANIM_SIZES[name] = (fw, fh)


ANIM_SIZES = {}


def main():
    # 1. Оружие 33–40. 9 — снаряд удара по метке: повёрнут носом вниз-вправо,
    #    как ракета авиаудара (у BEACON_SHELL tilt −π/4)
    cut_sheet('items/weapons3.png', 4, 4, {
        1: ('hand_beacon', 96), 2: ('hand_icicle', 96), 3: ('hand_dirtball', 96), 4: ('hand_vampire', 96),
        5: ('hand_voodoo', 96), 6: ('hand_chain', 96), 7: ('hand_snowroll', 96), 8: ('hand_ghost', 96),
        9: ('shot_beaconshell', 72, {'rotate': 45}), 10: ('shot_icicle', 72), 11: ('shot_dirtball', 72),
        12: ('shot_vampire', 72), 13: ('shot_beacon', 72), 14: ('fx_iceblock', 112), 15: ('shot_snowroll', 72),
        16: ('shot_ghost', 72),
    }, ITEMS)
    # 4–5. Старое оружие: где рисованного ещё не было. Овца — мордой влево,
    #    как эмодзи 🐑 (ProjectileView отражает её по ходу бега)
    cut_sheet('items/weapons4_hands.png', 4, 4, {
        9: ('hand_bees', 96), 10: ('hand_drill', 96), 11: ('hand_magnet', 96), 12: ('hand_sheep', 96),
        13: ('shot_bee', 56), 16: ('fx_bubble', 96),
    }, ITEMS)
    cut_sheet('items/weapons4_shots.png', 4, 4, {
        9: ('shot_bees', 72), 10: ('shot_drill', 72), 11: ('shot_magnet', 72), 12: ('shot_sheep', 72, {'flip': True}),
    }, ITEMS)
    # 2. Значки аффиксов (порядок ROTATION), стрелки островков, «сверху +25%», медаль мецената
    cut_sheet('affix_icons.png', 4, 4, {
        1: ('affix_isles', 112), 2: ('affix_height', 112), 3: ('affix_source', 112), 4: ('affix_gale', 112),
        5: ('affix_fragile', 112), 6: ('affix_mines', 112), 7: ('affix_meteors', 112), 8: ('affix_storm', 112),
        9: ('affix_gravity', 112), 11: ('fx_arrow_r', 72), 12: ('fx_arrow_l', 72), 13: ('fx_bonus_down', 56),
    }, ITEMS)
    cut_sheet('affix_icons.png', 4, 4, {15: ('patron', 64)}, UI)
    # 3. Эффекты нового оружия
    cut_sheet('fx_compat8.png', 4, 2, {
        # у ледяного взрыва справа — край молнии соседней клетки: отрезаем
        1: ('fx_iceburst', 128, {'clip': (0, 0, 0.84, 1)}), 2: ('fx_chain', 224), 3: ('fx_leech', 144),
        4: ('fx_voodoo', 200),
        5: ('fx_skybeam', 220), 6: ('fx_earth', 160), 7: ('fx_ghosttrail', 160), 8: ('fx_snowburst', 160),
    }, ITEMS)
    # 6. Значки состояний — на экране ~20 px
    cut_sheet('status_icons.png', 4, 2, {
        1: ('st_shield', 56), 2: ('st_frozen', 56), 3: ('st_marked', 56),
        5: ('st_poison', 56), 6: ('st_burn', 56),
    }, ITEMS)
    # 7–9. Анимации (лента из 4 кадров). Метеор отражён: нос вниз-влево, как
    #    комета ☄️ (у METEOR tilt −3π/4)
    print('анимации:')
    cut_anim('anim_firegas.png', {
        1: ('fire', 96), 2: ('gas', 128, {'keep': SPILL_KEEP_LIME}),
        3: ('heal', 112, {'keep': SPILL_KEEP_LIME}), 4: ('beacon', 96),
    })
    cut_anim('anim_affix1.png', {
        1: ('spring', 112), 2: ('meteor', 96, {'flip': True}), 3: ('cloud', 144), 4: ('bolt', 0, {'height': 256}),
    })
    cut_anim('anim_affix2.png', {
        1: ('gale', 112), 2: ('crumble', 112), 3: ('gravity', 128), 4: ('warn', 112),
    })
    total = sum(WEIGHT.values())
    print(f'{len(WEIGHT)} файлов, {total} байт')
    for w in WARN:
        print('ВНИМАНИЕ:', w)


if __name__ == '__main__':
    main()
