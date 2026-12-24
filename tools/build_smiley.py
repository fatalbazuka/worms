#!/usr/bin/env python3
"""Собрать спрайты бойца-смайлика из листа 4x4 на зелёном фоне.

    python3 tools/build_smiley.py            # основной смайлик и все скины
    python3 tools/build_smiley.py puppet ice # только скины, в имени которых это есть
    python3 tools/build_smiley.py лист.png выход.png

Скины — листы той же раскладки в assets/raw/skins/<имя>.png; на выходе
assets/skin_<имя>.png. Список скинов для игры — src/core/skins.js.
Больших листов у наград «Цеха» и «Зимы» нет: их готовые ленты 1600x100 (уже
без фона, смотрят влево) лежат в assets/raw/skins_strips/ — источник для них.

РОСТ. Тело каждого скина на экране должно быть с классического смайлика.
В клетку генератор вписывает бойца вместе с ручками, нитками, звёздочками и
облачками, и тело выходит мельче — его увеличивает SCALE. Новый скин: собери,
сравни с остальными и впиши множитель, чтобы круг тела был 60–64 точки.

На входе — картинка от генератора: 16 клеток, фон #00FF00, персонаж смотрит
вправо. На выходе — assets/smiley.png: горизонтальная лента из 16 кадров
CELL x CELL с прозрачным фоном, персонаж смотрит ВЛЕВО (так нарисованы все
спрайты движка, разворот делает он сам).

Кадры (по листу слева направо, сверху вниз):
  0-3   стоит: спокойно, моргнул, присел, вытянулся
  4-7   шаг-прыжок: присел, оттолкнулся, в воздухе, приземлился
  8     летит (рывок)      9  удивлён      10  больно      11  кружится голова
  12    целится            13 победа       14  плачет      15  призрак

Стоящие кадры выравниваются по общей линии ног, «в воздухе» сохраняют свою
высоту над ней, полёт и призрак ставятся по центру клетки: движок крутит и
двигает их вокруг центра.
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
from png_opt import save_png   # tools/png_opt.py: PNG покомпактнее, размеры те же

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'assets/raw/smiley/sheet.png'
OUT = ROOT / 'assets/smiley.png'
SKINS = ROOT / 'assets/raw/skins'

GRID = 4
CELL = 100          # кадр на выходе; на экране рисуется вдвое меньше
BASE = 92           # линия ног в кадре
CENTERED = {8, 15}  # полёт и призрак — по центру клетки
AIR = {5, 6, 13}    # в воздухе: высоту над линией ног сохраняем
STRIPS = ROOT / 'assets/raw/skins_strips'

# Во сколько раз увеличить бойца (см. шапку, РОСТ); нет в списке — как нарисован
SCALE = {
    'fair_flame': 1.28, 'fair_mirror': 1.2, 'fair_mole': 1.24, 'fair_puppet': 1.24,
    'foundry_bell': 1.21, 'foundry_eclipse': 1.17, 'foundry_furnace': 1.16,
    'foundry_ice_crown': 1.18, 'foundry_magnet': 1.2,
    'winter_frost': 1.3, 'winter_nut': 1.3, 'winter_snow': 1.33, 'winter_tree': 1.3,
    'sleepy': 1.16, 'king': 1.1, 'rainbow': 1.1, 'pirate': 1.1, 'ninja': 1.08, 'astro': 1.08, 'robot': 1.06,
}
# Нитки марионетки — не рост: лишнее срезается верхним краем кадра
STRINGS = {'fair_puppet'}


def key_out(im):
    """Убрать зелёный фон и зелёную кайму на сглаженных краях.

    Фон — чистый яркий зелёный; персонаж тоже бывает зеленоватым (токсик в
    пятнах), поэтому «всё зелёное прозрачно» не годится. Фоном считается
    только насыщенный зелёный, а смягчение каймы применяется лишь в двух
    пикселях от него — пятна внутри персонажа остаются как есть.
    """
    im = im.convert('RGBA')
    w, h = im.size
    data = list(im.getdata())
    bg = Image.new('L', (w, h))
    bg.putdata([255 if (g > 170 and r < 120 and b < 120 and g - max(r, b) > 90) else 0
                for (r, g, b, _) in data])
    keep_inner(bg, data)
    near = list(bg.filter(ImageFilter.MaxFilter(5)).getdata())
    out = []
    for (r, g, b, _), is_bg, edge in zip(data, bg.getdata(), near):
        if is_bg:
            out.append((r, max(r, b), b, 0))
            continue
        spill = g - max(r, b)
        if edge and spill > 24:
            a = max(0, min(255, int(255 * (1 - (spill - 24) / 150))))
            out.append((r, max(r, b), b, a))
        else:
            out.append((r, g, b, 255))
    im.putdata(out)
    return im


def keep_inner(bg, data):
    """
    Зелёное внутри тела — не фон: полоска «Радуги» вырезалась, и сквозь бойца
    было видно небо. Островок, не связанный с фоном снаружи, остаётся
    прозрачным, только если он того же чистого #00FF00 (просвет под рукой).
    """
    w, h = bg.size
    ImageDraw.floodfill(bg, (0, 0), 128)
    px = bg.load()
    for y in range(h):
        for x in range(w):
            if px[x, y] != 255:
                continue
            island, todo = [], [(x, y)]
            px[x, y] = 128
            while todo:
                cx, cy = todo.pop()
                island.append((cx, cy))
                for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                    if 0 <= nx < w and 0 <= ny < h and px[nx, ny] == 255:
                        px[nx, ny] = 128
                        todo.append((nx, ny))
            blue = sum(data[iy * w + ix][2] for ix, iy in island) / len(island)
            if blue > 40:
                for ix, iy in island:
                    px[ix, iy] = 0
    bg.putdata([255 if v else 0 for v in bg.getdata()])


def body_box(im):
    """Тело без ниток: строки, где закрашено хотя бы четверть самой широкой."""
    x0, y0, x1, y1 = bbox(im)
    a = im.split()[3].load()
    wide = [sum(1 for x in range(x0, x1) if a[x, y] > 40) for y in range(y0, y1)]
    top = next(i for i, n in enumerate(wide) if n >= max(wide) / 4)
    return x0, y0 + top, x1, y1


def bbox(im):
    return im.split()[3].point(lambda v: 255 if v > 40 else 0).getbbox()


def read_cells(src):
    """16 кадров источника без фона, лицом вправо: лист 4x4 или готовая лента."""
    im = Image.open(src)
    if im.width == im.height * GRID * GRID:
        h = im.height
        im = im.convert('RGBA')
        return [im.crop((i * h, 0, i * h + h, h)).transpose(Image.FLIP_LEFT_RIGHT) for i in range(GRID * GRID)]
    sheet = key_out(im)
    step = sheet.width / GRID
    return [sheet.crop((round(cx * step), round(cy * step), round((cx + 1) * step), round((cy + 1) * step)))
            for cy in range(GRID) for cx in range(GRID)]


def build(src, out_path):
    name = Path(src).stem
    size = round(CELL * SCALE.get(name, 1))
    cells = []
    for cell in read_cells(src):
        cell = cell.resize((size, size), Image.LANCZOS)
        cells.append((cell, bbox(cell)))

    out = Image.new('RGBA', (CELL * len(cells), CELL), (0, 0, 0, 0))
    for i, (cell, bb) in enumerate(cells):
        row = i // GRID
        # Линия ног ряда — по его стоящим кадрам
        ground = max(cells[j][1][3] for j in range(row * GRID, row * GRID + GRID)
                     if j not in AIR and j not in CENTERED)
        art = cell.crop(bb)
        above = art.height   # сколько рисунка над нижним краем: без ниток — вся высота
        if name in STRINGS:
            above = bb[3] - body_box(cell)[1]
        # Увеличенный кадр с облачками или полосками рывка бывает шире клетки:
        # ужимаем его одного, на несколько процентов, а не режем рисунок
        fit = min(1, CELL / art.width, (CELL if i in CENTERED else BASE) / above) if size > CELL else 1
        if fit < 1:
            art = art.resize((max(1, int(art.width * fit)), round(art.height * fit)), Image.LANCZOS)
            above = round(above * fit)
        x = (CELL - art.width) // 2
        if i in CENTERED:
            bottom = (CELL - above) // 2 + above
        elif i in AIR:
            bottom = max(BASE - (ground - bb[3]), above)
        else:
            bottom = max(BASE, above)
        frame = Image.new('RGBA', (CELL, CELL), (0, 0, 0, 0))
        if art.height > bottom:   # нитки выше кадра
            art = art.crop((0, art.height - bottom, art.width, art.height))
        frame.paste(art, (x, bottom - art.height), art)
        out.paste(frame.transpose(Image.FLIP_LEFT_RIGHT), (i * CELL, 0))
    # Палитра на 256 цветов без дизеринга: глазом не отличить, а файл в
    # пять раз легче — 25 скинов грузятся при запуске, на мобильном
    # интернете тяжёлые листы обрывались и бойцы становились заглушками
    out = out.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    save_png(out, out_path)
    print(f'{Path(out_path).name}: {len(cells)} кадров {CELL}x{CELL}')


def main():
    args = sys.argv[1:]
    if len(args) == 2 and args[0].endswith('.png'):
        build(Path(args[0]), Path(args[1]))
        return
    if not args:
        build(SRC, OUT)
    for src in sorted([*SKINS.glob('*.png'), *STRIPS.glob('*.png')]):
        if not args or any(a in src.stem for a in args):
            build(src, ROOT / f'assets/skin_{src.stem}.png')


if __name__ == '__main__':
    main()
