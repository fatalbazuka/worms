"""
Нарезка графики экрана «Кампании» в assets/story/:
  assets/raw/story_chapters.png — полоса 3×1: обложки глав (свой фон, без зелёного)
      → ch_<id>.jpg, 240×240;
  assets/raw/story_missions.png — 4×4 на зелёном: 12 круглых значков боёв
      → badge_<N>.png (N = 1…12, по порядку STORY), замок, звезда, серая звезда
      → lock.png, star.png, star_off.png (клетка 16 — три звезды — не нужна).

    python3 tools/build_story.py

Значки — круги: фон снимается не цветом (в значках есть своя зелень), а
круглой маской по границам рисунка. Ключи — src/core/assets.js (story_*),
рисует src/scenes/menu/story.js. Промт — assets/raw/PROMPTS_story.md.
"""
from pathlib import Path
from PIL import Image, ImageDraw
from png_opt import save_png
from build_items import key_out

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / 'assets' / 'raw'
OUT = ROOT / 'assets' / 'story'
OUT.mkdir(parents=True, exist_ok=True)

CHAPTERS = ['yard', 'sea', 'fort']   # id глав — src/campaign/story.js


def bbox_of(cell):
    alpha = cell.getchannel('A').point(lambda a: 255 if a > 24 else 0)
    return alpha.getbbox()


src = RAW / 'story_chapters.png'
if src.exists():
    sheet = Image.open(src).convert('RGB')
    cw = sheet.width / 3
    for i, cid in enumerate(CHAPTERS):
        # 4 px с краёв — между сценами тонкая тёмная черта
        cell = sheet.crop((round(i * cw) + 4, 4, round((i + 1) * cw) - 4, sheet.height - 4))
        side = min(cell.size)
        cell = cell.crop(((cell.width - side) // 2, 0, (cell.width - side) // 2 + side, side))
        cell.resize((240, 240), Image.LANCZOS).save(OUT / f'ch_{cid}.jpg', quality=82, optimize=True)
        print('ok', f'ch_{cid}')

src = RAW / 'story_missions.png'
if src.exists():
    raw = Image.open(src).convert('RGB')
    keyed = key_out(raw)
    cw, ch = raw.width / 4, raw.height / 4
    for i in range(15):
        c, r = i % 4, i // 4
        rect = (round(c * cw), round(r * ch), round((c + 1) * cw), round((r + 1) * ch))
        kc = keyed.crop(rect)
        box = bbox_of(kc)
        if i < 12:
            # Круглая маска по границам значка: зелень внутри остаётся
            cell = raw.crop(rect).convert('RGBA')
            big = Image.new('L', (kc.width * 4, kc.height * 4), 0)
            ImageDraw.Draw(big).ellipse([v * 4 for v in (box[0] + 1, box[1] + 1, box[2] - 2, box[3] - 2)], fill=255)
            cell.putalpha(big.resize(kc.size, Image.LANCZOS))
            img, name, size = cell.crop(box), f'badge_{i + 1}', 128
        else:
            img, name, size = kc.crop(box), ['lock', 'star', 'star_off'][i - 12], 72
        k = size / img.height
        img = img.resize((max(1, round(img.width * k)), size), Image.LANCZOS)
        save_png(img, OUT / f'{name}.png', lossy=True)
        print('ok', name, img.size)


# «Ночная ярмарка» (промт — assets/raw/PROMPTS_fair.md): обложка — отдельной
# картинкой, значки боёв cm-18…cm-21 — клетки 13–16 листа fair_extras.png
src = RAW / 'fair_chapter.png'
if src.exists():
    cell = Image.open(src).convert('RGB')
    side = min(cell.size)
    cell = cell.crop(((cell.width - side) // 2, (cell.height - side) // 2,
                      (cell.width - side) // 2 + side, (cell.height - side) // 2 + side))
    cell.resize((240, 240), Image.LANCZOS).save(OUT / 'ch_fair.jpg', quality=82, optimize=True)
    print('ok', 'ch_fair')

src = RAW / 'fair_extras.png'
if src.exists():
    raw = Image.open(src).convert('RGB')
    keyed = key_out(raw)
    cw, ch = raw.width / 4, raw.height / 4
    for i in range(12, 16):
        c, r = i % 4, i // 4
        rect = (round(c * cw), round(r * ch), round((c + 1) * cw), round((r + 1) * ch))
        kc = keyed.crop(rect)
        box = bbox_of(kc)
        cell = raw.crop(rect).convert('RGBA')
        big = Image.new('L', (kc.width * 4, kc.height * 4), 0)
        ImageDraw.Draw(big).ellipse([v * 4 for v in (box[0] + 1, box[1] + 1, box[2] - 2, box[3] - 2)], fill=255)
        cell.putalpha(big.resize(kc.size, Image.LANCZOS))
        img = cell.crop(box)
        img = img.resize((max(1, round(img.width * 128 / img.height)), 128), Image.LANCZOS)
        name = f'badge_{(18, 19, 21, 20)[i - 12]}'   # клетки: крот, зеркало, кукловод (cm-21), беглец (cm-20)
        save_png(img, OUT / f'{name}.png', lossy=True)
        print('ok', name, img.size)
