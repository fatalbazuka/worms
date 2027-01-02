/**
 * Лёгкий первый вход: что сборка делает с файлами сайта сверх склейки кода.
 *
 *   node tools/build_web.mjs ОТКУДА КУДА
 *
 * 1) menu-pack.json — картинки главного экрана, menu-more.json — остальных разделов
 *    меню (core/assets.js forMenu, forMenuRest: ~100 файлов), {ключ: data-адрес}.
 *    В первой — ещё и шрифт (ключи font:имя.woff2).
 *    Игра берёт их оттуда (core/menuPack.js); нет пачки или не доехала — качает по одной, как раньше.
 * 2) index.html без пояснений: страница должна доехать первой и целиком.
 * 3) parts/ — файлы запуска (Phaser, game.js, SDK Telegram, menu-pack.json) кусками
 *    по ~40 КБ в сжатом виде: связь зависла на полпути — доехавшие куски остаются в
 *    кэше, остальные страница просит заново по другому соединению (index.html pull).
 *    Имя куска — отпечаток целого файла и номер; рядом .br — на 17 % легче gzip
 *    (deploy/nginx.conf). parts/list.json {имя: [отпечаток, кусков, байт]} env.js
 *    отдаёт как WORMS_PARTS. Нет game.js — нет и кусков.
 *
 * Кто зовёт: Dockerfile (стадия bundle) и tools/build.mjs. Отпечаток пачки
 * пишут в env.js (WORMS_MENU) они же: deploy/40-worms-env.sh и build.mjs.
 * Без npm-зависимостей: в образе сборки есть только node.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

/** Пояснения из страницы вон: HTML, CSS и целые строки-комментарии скриптов. Код не трогаем. */
export function slimHtml(html) {
  return html
    .replace(/<!--(?!\[if)[\s\S]*?-->\n?/g, '')
    .replace(/(<style[^>]*>)([\s\S]*?)(<\/style>)/g, (_, a, css, b) => a + css.replace(/\/\*[\s\S]*?\*\//g, '') + b)
    .replace(/(<script>)([\s\S]*?)(<\/script>)/g, (_, a, js, b) => a + js.replace(/^[ \t]*\/\/.*\n/gm, '') + b)
    .replace(/^[ \t]+/gm, '')
    .replace(/\n{2,}/g, '\n');
}

const PART = 40 * 1024;   // кусок в сжатом виде

/** Нарезать файлы запуска в КУДА/parts (см. шапку). */
function buildParts(from, to) {
  const dir = join(to, 'parts');
  rmSync(dir, { recursive: true, force: true });
  const files = { sdk: join(from, 'vendor', 'telegram-web-app.js'), phaser: join(from, 'vendor', 'phaser.min.js'),
    game: join(to, 'game.js'), menu: join(to, 'menu-pack.json') };
  if (Object.values(files).some((f) => !existsSync(f))) return;
  mkdirSync(dir, { recursive: true });
  const list = {};
  for (const [name, file] of Object.entries(files)) {
    const body = readFileSync(file);
    const hash = createHash('md5').update(body).digest('hex').slice(0, 10);
    const n = Math.ceil(gzipSync(body).length / PART), size = Math.ceil(body.length / n);
    for (let i = 0; i < n; i++) {
      const piece = body.subarray(i * size, (i + 1) * size);
      writeFileSync(join(dir, `${hash}.${i}.txt`), piece);
      writeFileSync(join(dir, `${hash}.${i}.br`), brotliCompressSync(piece, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: piece.length } }));
    }
    list[name] = [hash, n, body.length];
  }
  writeFileSync(join(dir, 'list.json'), JSON.stringify(list));
}

export async function buildWeb(from, to) {
  const A = await import(pathToFileURL(join(from, 'src', 'core', 'assets.js')).href);
  const files = {
    ...A.IMAGES,
    ...Object.fromEntries(A.EMOJI.map((n) => [`emoji_${n}`, `assets/emoji/${n}.svg`])),
    ...Object.fromEntries(Object.entries(A.SHEETS).map(([k, s]) => [k, `assets/${s.file ?? k}.png`])),
  };
  const pack = {}, more = {};
  for (const [key, file] of Object.entries(files)) {
    if (!A.forMenu(key) || !existsSync(join(from, file))) continue;
    const mime = MIME[extname(file)];
    if (mime) (A.forMenuRest(key) ? more : pack)[key] = `data:${mime};base64,${readFileSync(join(from, file)).toString('base64')}`;
  }
  // Шрифт меню — там же: первый текст без него не рисуем (main.js loadUiFont)
  for (const f of readdirSync(join(from, 'assets', 'font')).filter((n) => n.endsWith('.woff2'))) {
    pack[`font:${f}`] = `data:font/woff2;base64,${readFileSync(join(from, 'assets', 'font', f)).toString('base64')}`;
  }
  const json = JSON.stringify(pack);
  writeFileSync(join(to, 'menu-pack.json'), json);
  writeFileSync(join(to, 'menu-more.json'), JSON.stringify(more));
  buildParts(from, to);
  const html = readFileSync(join(from, 'index.html'), 'utf8');
  const slim = slimHtml(html);
  writeFileSync(join(to, 'index.html'), slim);
  console.log(`первый экран: ${Object.keys(pack).length} картинок, ${Math.round(json.length / 1024)} КБ; страница ${Math.round(html.length / 1024)} → ${Math.round(slim.length / 1024)} КБ`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [from, to] = process.argv.slice(2).map((p) => resolve(p));
  if (!from || !to) { console.error('node tools/build_web.mjs ОТКУДА КУДА'); process.exit(1); }
  await buildWeb(from, to);
}
