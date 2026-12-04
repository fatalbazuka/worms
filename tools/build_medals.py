#!/usr/bin/env python3
"""Нарезать медали сезона из листа 3x2 на зелёном фоне.

    python3 tools/build_medals.py

Вход — assets/raw/medals/sheet.png (промт — docs/medal-prompts.md): по
порядку top1, top3, diamond / gold, silver, bronze. Выход —
assets/ui/medal_<id>.png, квадрат SIZE x SIZE с прозрачным фоном, медаль по
центру по ширине и прижата к низу так, чтобы диск был в одном месте у всех:
игра пишет номер сезона «S1» поверх центра диска (src/ui/AccountDialog.js,
DISC_Y — доля высоты, где центр диска).
"""
from pathlib import Path
from PIL import Image
from png_opt import save_png   # tools/png_opt.py: PNG покомпактнее, размеры те же
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))
from build_smiley import key_out, bbox  # noqa: E402  тот же вырез зелёного фона

SRC = ROOT / 'assets/raw/medals/sheet.png'
IDS = ['top1', 'top3', 'diamond', 'gold', 'silver', 'bronze']
SIZE = 160


def main():
    sheet = key_out(Image.open(SRC))
    cw, ch = sheet.width / 3, sheet.height / 2
    for i, mid in enumerate(IDS):
        cx, cy = i % 3, i // 3
        cell = sheet.crop((round(cx * cw), round(cy * ch), round((cx + 1) * cw), round((cy + 1) * ch)))
        art = cell.crop(bbox(cell))
        k = (SIZE - 8) / max(art.width, art.height)
        art = art.resize((round(art.width * k), round(art.height * k)), Image.LANCZOS)
        out = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
        out.paste(art, ((SIZE - art.width) // 2, SIZE - 4 - art.height), art)
        save_png(out, ROOT / f'assets/ui/medal_{mid}.png', lossy=True)
        print(f'medal_{mid}.png {art.width}x{art.height}')


if __name__ == '__main__':
    main()
