/**
 * Лёгкий первый вход: что сборка делает с файлами сайта сверх склейки кода.
 *
 *   node tools/build_web.mjs ОТКУДА КУДА
 *
 * 1) menu-pack.json — картинки главного экрана, menu-more.json — остальных разделов
 *    меню (core/assets.js forMenu, forMenuRest: ~100 файлов), {ключ: data-адрес}.
 *    Игра берёт их оттуда (core/menuPack.js); нет пачки или не доехала — качает по одной, как раньше.
 * 2) index.html без пояснений: страница должна доехать первой и целиком.
 *
 * Кто зовёт: Dockerfile (стадия bundle) и tools/build.mjs. Отпечаток пачки
 * пишут в env.js (WORMS_MENU) они же: deploy/40-worms-env.sh и build.mjs.
 * Без npm-зависимостей: в образе сборки есть только node.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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
  const json = JSON.stringify(pack);
  writeFileSync(join(to, 'menu-pack.json'), json);
  writeFileSync(join(to, 'menu-more.json'), JSON.stringify(more));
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
