#!/usr/bin/env python3
"""
Записанный звук: из сырых дублей assets/raw/audio — готовые файлы assets/audio.

    python3 tools/build_audio.py            # эффекты и музыка
    python3 tools/build_audio.py --sfx      # только эффекты
    python3 tools/build_audio.py --music    # только музыка
    python3 tools/build_audio.py --dry      # только замеры и выбор, без файлов

Нужен ffmpeg (с libmp3lame). Сеть не нужна: дубли уже лежат в репозитории.

ЧТО ДЕЛАЕТ
  Эффекты (assets/raw/audio/sfx/<имя>_1.mp3 и _2.mp3, описания — manifest.json
  там же): из двух дублей выбирает один и пишет assets/audio/sfx/<имя>.mp3 —
  моно 44.1 кГц, 64 кбит/с, тишина в начале и в конце срезана, длина
  ограничена (CAP), громкость выровнена. Собираются ТОЛЬКО эффекты, которые
  игра использует: имена берутся из src/audio/samples.js (строки 'имя_файла'
  в кавычках, совпавшие с manifest.json). Остальные остаются сырыми.

  Музыка (только синтвейв-набор synth_*; «мультяшный» menu_*, battle_* … не
  трогаем): темы menu, battle, battle_b, tense — оба дубля как варианты
  (assets/audio/music/<тема>_1.mp3 и _2.mp3; игра берёт один на запуск),
  заставки victory и defeat — один дубль по замерам. Стерео 44.1 кГц,
  64 кбит/с, моно, тишина по краям срезана, громкость — к одной отметке (LUFS).

  Рядом пишется assets/audio/manifest.json: какой дубль взят, почему, замеры,
  длина и размер каждого файла. Игра этот файл не читает — он для людей.

КАК ВЫБИРАЕТСЯ ДУБЛЬ (слушать некому — только то, что можно измерить)
  штраф = 100, если дубль почти тишина (пик < −20 дБ или средний < −45 дБ)
        + 10,  если клиппинг (пик ≥ −0.1 дБ)
        + 10 × тишина до начала звука, с (быстрая атака: эффект должен
               звучать в момент события, а не через 0.2 с)
        + 2 × |длина звука − заказанная| / заказанная (здравая длина)
        + 5,   если звука меньше 35% заказанной длины (обрубок)
        + 0.05 × (−16 − средний уровень, дБ), если тише −16 (вялый дубль)
  Меньше — лучше; при равенстве (разница < 0.05) — первый дубль. Причина
  выбора попадает в manifest.json (поле why). У музыки — то же по смыслу:
  клиппинг (1 + true peak, если он ≥ 0 dBTP), тишина по краям (0.2 за
  секунду — её всё равно срезаем), громкость ниже −14 LUFS.

ВЫРАВНИВАНИЕ ГРОМКОСТИ
  Эффект: усиление = min(−1 дБ − пик, −14 дБ − средний уровень): короткие
  удары упираются в пик, длинные шипения — в средний уровень, и одно не
  перекрикивает другое. Баланс между эффектами в игре — поле gain в
  src/audio/samples.js. Музыка: к −16 LUFS, но не выше −1 dBTP.

ПОДВОДНЫЕ КАМНИ
  — mp3 выбран намеренно: его играет WebView Telegram на iOS; ogg/opus там нет;
  — у mp3 в начале есть задержка кодера (≈25–50 мс тишины в части браузеров):
    для эффектов она не слышна, а музыку игра зацикливает перекрёстным
    переходом (src/audio/recorded.js), а не стыком «в ноль»;
  — добавил эффект в samples.js — перезапусти скрипт: файла иначе не будет,
    и в игре останется синтезированный звук (это не ошибка, а запасной путь).
"""
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW_SFX = ROOT / 'assets/raw/audio/sfx'
RAW_MUSIC = ROOT / 'assets/raw/audio/music'
OUT = ROOT / 'assets/audio'
SAMPLES_JS = ROOT / 'src/audio/samples.js'

SFX_RATE = 44100
SFX_BITRATE = '64k'
MUSIC_BITRATE = '64k'
SFX_PEAK = -1.0        # потолок пика эффекта, дБ
SFX_MEAN = -14.0       # потолок среднего уровня эффекта, дБ
MUSIC_LUFS = -16.0
MUSIC_TP = -1.0

# Потолок длины эффекта, с: длинные «петли» и хвосты в игре звучат одним
# коротким событием (фитиль при броске, треск при ожоге), а не фоном.
CAP_DEFAULT = 2.2
CAP = {
    'dynamite_fuse': 1.2,
    'fire_crackle': 0.9,
    'boomerang_whirl': 1.2,
    'twister_wind': 1.8,
    'bees_swarm': 1.6,
    'gas_hiss': 1.3,
    'wind_gust': 1.6,
    'drill': 1.2,
}

# Темы музыки: оба дубля — варианты. Заставки: один дубль по замерам.
THEMES = ['menu', 'battle', 'battle_b', 'tense']
STINGS = ['victory', 'defeat']


def run(args):
    """ffmpeg/ffprobe: stderr текстом (замеры ffmpeg печатает туда)."""
    p = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors='replace')
    if p.returncode != 0:
        sys.exit(f'команда упала: {" ".join(map(str, args))}\n{p.stderr[-800:]}')
    return p.stderr + p.stdout


def ffmpeg(*args):
    return run(['ffmpeg', '-hide_banner', '-nostdin', '-y', *map(str, args)])


def duration(path):
    out = run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(path)])
    return float(out.strip().splitlines()[-1])


def measure(path, noise='-40dB'):
    """Пик, средний уровень, тишина в начале и в конце — по сведённому в моно звуку."""
    log = ffmpeg('-i', path, '-af',
                 f'aformat=channel_layouts=mono:sample_rates={SFX_RATE},'
                 f'silencedetect=noise={noise}:d=0.01,volumedetect', '-f', 'null', '-')
    # Длина — по числу разобранных отсчётов: в заголовке mp3 она с запасом кодера
    dur = int(re.findall(r'n_samples: (\d+)', log)[-1]) / SFX_RATE
    peak = float(re.search(r'max_volume: (-?[\d.]+) dB', log).group(1))
    mean = float(re.search(r'mean_volume: (-?[\d.]+) dB', log).group(1))
    starts = [float(x) for x in re.findall(r'silence_start: (-?[\d.]+)', log)]
    ends = [float(x) for x in re.findall(r'silence_end: (-?[\d.]+)', log)]
    lead = ends[0] if starts and starts[0] <= 0.005 and ends else 0.0
    trail = 0.0
    if starts and (len(ends) < len(starts) or ends[-1] >= dur - 0.02):
        trail = max(0.0, dur - max(starts[-1], 0.0))
    if lead >= dur - 0.01:            # сплошная тишина
        lead, trail = dur, 0.0
    return {'dur': dur, 'peak': peak, 'mean': mean, 'lead': max(lead, 0.0), 'trail': trail,
            'body': max(dur - lead - trail, 0.0)}


def trim(m, keep_tail):
    """Фильтр atrim по замеру: без тишины по краям (чуть запаса, чтобы не срезать атаку и хвост)."""
    start = max(m['lead'] - 0.004, 0.0)
    end = min(m['dur'] - m['trail'] + keep_tail, m['dur'])
    return f'atrim={start:.4f}:{end:.4f},asetpts=PTS-STARTPTS'


def penalty(m, want):
    """Штраф дубля и его слагаемые (для объяснения выбора)."""
    parts = {}
    if m['peak'] < -20 or m['mean'] < -45:
        parts['почти тишина'] = 100
    if m['peak'] >= -0.1:
        parts['клиппинг'] = 10
    parts['поздняя атака'] = 10 * m['lead']
    parts['длина'] = 2 * abs(m['body'] - want) / want
    if m['body'] < 0.35 * want:
        parts['обрубок'] = 5
    if m['mean'] < -16:
        parts['тихий'] = 0.05 * (-16 - m['mean'])
    return sum(parts.values()), parts


def choose(scored):
    """scored: [(штраф, слагаемые)] двух дублей → (индекс, причина)."""
    (a, pa), (b, pb) = scored
    if abs(a - b) < 0.05:
        return 0, 'дубли равны по замерам — берём первый'
    win, lose = (0, 1) if a < b else (1, 0)
    pw, pl = scored[win][1], scored[lose][1]
    # Главная причина — слагаемое, на котором проигравший потерял больше всего
    worst = max(pl, key=lambda k: pl[k] - pw.get(k, 0))
    return win, f'у дубля {lose + 1} хуже: {worst} ({pl[worst] - pw.get(worst, 0):+.2f})'


def used_sfx(names):
    """Имена сырых эффектов, упомянутые в src/audio/samples.js."""
    text = SAMPLES_JS.read_text(encoding='utf-8') if SAMPLES_JS.exists() else ''
    quoted = set(re.findall(r"'([a-z0-9_]+)'", text))
    return [n for n in names if n in quoted]


def build_sfx(dry):
    raw = json.loads((RAW_SFX / 'manifest.json').read_text(encoding='utf-8'))
    use = used_sfx(list(raw))
    skipped = [n for n in raw if n not in use]
    out_dir = OUT / 'sfx'
    if not dry:
        out_dir.mkdir(parents=True, exist_ok=True)
        for old in out_dir.glob('*.mp3'):
            old.unlink()
    report = {}
    total = 0
    with tempfile.TemporaryDirectory() as tmp:
        for name in use:
            want = float(raw[name]['duration'])
            takes = [RAW_SFX / f'{name}_{i}.mp3' for i in (1, 2)]
            ms = [measure(t) for t in takes]
            idx, why = choose([penalty(m, want) for m in ms])
            m = ms[idx]
            entry = {
                'take': idx + 1, 'why': why,
                'takes': [{k: round(v, 3) for k, v in x.items()} for x in ms],
            }
            if not dry:
                cap = CAP.get(name, CAP_DEFAULT)
                wav = Path(tmp) / f'{name}.wav'
                # Срезать тишину с обоих концов (по замеру), моно, ограничить
                # длину, короткий уход в конце — без щелчка на обрыве
                ffmpeg('-i', takes[idx], '-ac', '1', '-ar', SFX_RATE, '-af',
                       f'{trim(m, 0.03)},atrim=0:{cap}', wav)
                d = duration(wav)
                fade = min(0.25 if d >= cap - 0.01 else 0.03, d / 2)
                t = measure(wav)
                gain = min(SFX_PEAK - t['peak'], SFX_MEAN - t['mean'])
                dst = out_dir / f'{name}.mp3'
                ffmpeg('-i', wav, '-af', f'afade=t=out:st={d - fade:.4f}:d={fade:.4f},volume={gain:.2f}dB',
                       '-c:a', 'libmp3lame', '-b:a', SFX_BITRATE, '-ac', '1', '-ar', SFX_RATE,
                       '-map_metadata', '-1', '-id3v2_version', '0', dst)
                size = dst.stat().st_size
                total += size
                entry.update({'file': f'sfx/{name}.mp3', 'seconds': round(duration(dst), 3),
                              'bytes': size, 'gain_db': round(gain, 2)})
            report[name] = entry
            print(f'sfx {name:18s} дубль {idx + 1}  {why}')
    print(f'эффектов собрано: {len(use)}, не используются игрой: {len(skipped)}; всего {total} байт')
    return {'files': report, 'unused': skipped, 'bytes': total}


def loudness(path):
    """Интегральная громкость (LUFS) и true peak (dBTP) — фильтр loudnorm."""
    log = ffmpeg('-i', path, '-af', 'loudnorm=print_format=json', '-f', 'null', '-')
    data = json.loads(log[log.rindex('{'):log.rindex('}') + 1])
    return float(data['input_i']), float(data['input_tp'])


def build_music(dry):
    out_dir = OUT / 'music'
    if not dry:
        out_dir.mkdir(parents=True, exist_ok=True)
        for old in out_dir.glob('*.mp3'):
            old.unlink()
    report = {}
    total = 0

    def encode(src, dst, m):
        gain = min(MUSIC_LUFS - m['lufs'], MUSIC_TP - m['tp'])
        ffmpeg('-i', src, '-af', f'{trim(m, 0.05)},volume={gain:.2f}dB',
               '-c:a', 'libmp3lame', '-b:a', MUSIC_BITRATE, '-ac', '1', '-ar', '44100',
               '-map_metadata', '-1', '-id3v2_version', '0', dst)
        return gain

    for name in THEMES + STINGS:
        takes = [RAW_MUSIC / f'synth_{name}_{i}.mp3' for i in (1, 2)]
        stats = []
        for t in takes:
            m = measure(t, noise='-50dB')
            lufs, tp = loudness(t)
            m.update({'lufs': lufs, 'tp': tp})
            stats.append(m)
        scored = []
        for m in stats:
            parts = {}
            if m['lufs'] < -35:
                parts['почти тишина'] = 100
            if m['tp'] >= 0.0:
                parts['клиппинг'] = 1 + m['tp']
            parts['тишина по краям'] = 0.2 * (m['lead'] + m['trail'])   # её всё равно срезаем
            parts['тихий'] = 0.05 * max(0.0, -14 - m['lufs'])
            scored.append((sum(parts.values()), parts))
        idx, why = choose(scored)
        keep = [0, 1] if name in THEMES else [idx]
        entry = {'prefer': idx + 1, 'why': why, 'keep': [i + 1 for i in keep],
                 'takes': [{k: round(v, 3) for k, v in x.items()} for x in stats], 'files': []}
        if not dry:
            for i in keep:
                suffix = f'_{i + 1}' if name in THEMES else ''
                dst = out_dir / f'{name}{suffix}.mp3'
                gain = encode(takes[i], dst, stats[i])
                size = dst.stat().st_size
                total += size
                entry['files'].append({'file': f'music/{dst.name}', 'take': i + 1, 'bytes': size,
                                       'seconds': round(duration(dst), 3), 'gain_db': round(gain, 2)})
        report[name] = entry
        print(f'music {name:9s} лучше дубль {idx + 1}, оставлены {entry["keep"]}  {why}')
    print(f'музыка: всего {total} байт')
    return {'files': report, 'bytes': total}


def main():
    args = set(sys.argv[1:])
    dry = '--dry' in args
    only = args & {'--sfx', '--music'}
    manifest_path = OUT / 'manifest.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8')) if manifest_path.exists() else {}
    if not only or '--sfx' in only:
        manifest['sfx'] = build_sfx(dry)
    if not only or '--music' in only:
        manifest['music'] = build_music(dry)
    if dry:
        return
    manifest['note'] = 'Пишет tools/build_audio.py; игра этот файл не читает. take — взятый дубль, why — причина.'
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'итого: {manifest.get("sfx", {}).get("bytes", 0) + manifest.get("music", {}).get("bytes", 0)} байт → {OUT}')


if __name__ == '__main__':
    main()
