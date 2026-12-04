#!/usr/bin/env python3
"""Сохранение PNG покомпактнее — общее для скриптов сборки картинок.

Размеры, сетка листов и прозрачность не меняются никогда: на них завязаны
координаты в src/core/assets.js и sprite-meta.js. Меняется только то, как
пиксели уложены в файл.

  save_png(img, path)              — без потерь: если в картинке не больше
      256 разных цветов (с альфой), она пишется палитрой — пиксель в пиксель
      та же; иначе обычный PNG с optimize=True.
  save_png(img, path, lossy=True)  — ещё и палитра на 256 цветов с
      рассеиванием для картинок, где цветов больше. Берётся, только если
      средняя ошибка видимых пикселей не больше MAX_MEAN_ERR (из 255) и файл
      хотя бы на треть легче; иначе — как без потерь. Для крупных рисованных
      спрайтов и текстур (боссы, эффекты, земля, медали): на глаз разницы
      нет, а весят они впятеро меньше. Скины и UI-кит — только без потерь.

Из командной строки — пережать уже собранные файлы на месте (то же, что
сделал бы скрипт сборки при следующем запуске); файл переписывается,
только если стал легче:

    python3 tools/png_opt.py [--lossy] assets/items/mon_*.png ...

Кто зовёт: tools/build_*.py, draw_tower_items.py (при сохранении).
Подводный камень: скрипты запускаются как python3 tools/xxx.py, поэтому
импорт — просто `from png_opt import save_png` (папка tools в sys.path[0]).
"""
import io
import os
import sys

import numpy as np
from PIL import Image

MAX_MEAN_ERR = 4.0     # средняя ошибка канала видимых пикселей, из 255
MIN_GAIN = 0.67        # палитра с потерями — только если файл ≤ 2/3 прежнего


def _png_bytes(img, **kw):
    buf = io.BytesIO()
    img.save(buf, 'PNG', optimize=True, **kw)
    return buf.getvalue()


def _exact_palette(rgba):
    """Палитра без потерь (≤ 256 цветов с альфой) или None."""
    a = np.asarray(rgba)
    flat = np.ascontiguousarray(a).reshape(-1, 4).view(np.uint32).ravel()
    cols, inv = np.unique(flat, return_inverse=True)
    if len(cols) > 256:
        return None
    pal = cols.view(np.uint8).reshape(-1, 4)
    p = Image.fromarray(inv.reshape(a.shape[:2]).astype(np.uint8), 'P')
    p.putpalette(pal[:, :3].ravel().tolist())
    alpha = bytes(pal[:, 3].tolist())
    data = _png_bytes(p, transparency=alpha) if min(alpha) < 255 else _png_bytes(p)
    back = np.asarray(Image.open(io.BytesIO(data)).convert('RGBA'))
    return data if (back == a).all() else None


def _lossy_palette(rgba, base_len):
    """Палитра на 256 цветов с рассеиванием, если она не портит картинку."""
    q = rgba.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
    data = _png_bytes(q)
    if len(data) > base_len * MIN_GAIN:
        return None
    a = np.asarray(rgba).astype(np.int16)
    b = np.asarray(Image.open(io.BytesIO(data)).convert('RGBA')).astype(np.int16)
    if a.shape != b.shape:
        return None
    vis = a[..., 3] > 0
    if not vis.any() or np.abs(b - a)[vis].mean() > MAX_MEAN_ERR:
        return None
    return data


def png_bytes(img, lossy=False):
    """Байты PNG той же картинки (см. шапку)."""
    has_alpha = img.mode in ('RGBA', 'LA', 'PA') or (img.mode == 'P' and 'transparency' in img.info)
    rgba = img.convert('RGBA')
    plain = _png_bytes(img if img.mode in ('RGBA', 'RGB', 'L', 'LA', 'P') else rgba)
    best = _exact_palette(rgba) if has_alpha or img.mode != 'P' else None
    if best is None or len(best) >= len(plain):
        best = plain
    if lossy:
        q = _lossy_palette(rgba, len(best))
        if q is not None:
            best = q
    return best


def save_png(img, path, lossy=False):
    """Записать img в path покомпактнее; вернуть число байт."""
    data = png_bytes(img, lossy)
    with open(path, 'wb') as f:
        f.write(data)
    return len(data)


def main(argv):
    lossy = '--lossy' in argv
    paths = [p for p in argv if p != '--lossy']
    was = now = 0
    for p in paths:
        before = os.path.getsize(p)
        img = Image.open(p)
        img.load()
        data = png_bytes(img, lossy)
        was += before
        if len(data) < before:
            with open(p, 'wb') as f:
                f.write(data)
            now += len(data)
        else:
            now += before
    print(f'{len(paths)} файлов: {was} → {now} байт ({was - now} меньше)')


if __name__ == '__main__':
    main(sys.argv[1:])
