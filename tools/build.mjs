#!/usr/bin/env node
/**
 * Сборка для развёртывания без Docker: складывает в dist/ ровно то, что
 * нужно браузеру, и пишет env.js из переменных окружения. dist/ можно
 * отдавать любым статическим сервером:
 *
 *   TELEGRAM_BOT=имя_бота npm run build
 *   rsync -a --delete dist/ user@server:/var/www/worms/
 *
 * Переменные те же, что у контейнера: SUPABASE_URL, SUPABASE_ANON_KEY,
 * SUPABASE_LEGACY_KEY, TELEGRAM_BOT, TELEGRAM_APP, WORMS_UI, WORMS_API;
 * OUT_DIR — куда собрать (dist). В отличие от контейнера
 * (deploy/40-worms-env.sh) TELEGRAM_ONLY здесь не пишется: собранная так
 * игра открывается и в обычном браузере. Формат env.js держать в лад с
 * тем скриптом — игра читает window.WORMS_NET/WORMS_TG/WORMS_UI/WORMS_API
 * (и WORMS_TELEGRAM_ONLY, который пишет только контейнер).
 *
 * Склейка кода. Как стадия bundle в Dockerfile: src/main.js склеивается
 * esbuild'ом (npx, той же версии) в dist/game.js, и env.js получает
 * window.WORMS_BUNDLE = true — index.html грузит один файл вместо ~180.
 * esbuild не в зависимостях игры: нет сети к npm или склейка упала —
 * сборка идёт дальше без game.js, игра грузит src/main.js как раньше.
 * BUNDLE=0 — не склеивать вовсе. src/ в dist остаётся всегда: это
 * запасной путь, если game.js не доехал до браузера.
 * Аккаунты и рейтинг — отдельный процесс: node server/index.mjs
 * (systemd-юнит в deploy/worms-api.service).
 */
import { cpSync, mkdirSync, rmSync, writeFileSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildWeb } from './build_web.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// resolve, а не join: абсолютный OUT_DIR (/tmp/…) иначе уезжал внутрь репозитория
const out = resolve(root, process.env.OUT_DIR || 'dist');

const FILES = ['index.html', 'manifest.webmanifest'];
// admin — страница админки (PUBLIC_URL/admin/), как в образе web (Dockerfile)
const DIRS = ['src', 'vendor', 'assets', 'admin'];
// Исходные рипы спрайтов (17 МБ) нужны только сборщику ассетов
const SKIP = [join('assets', 'raw'), join('assets', 'README.md')];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

for (const f of FILES) cpSync(join(root, f), join(out, f));
for (const d of DIRS) {
  cpSync(join(root, d), join(out, d), {
    recursive: true,
    filter: (src) => {
      const rel = relative(root, src);
      return !SKIP.some((s) => rel === s || rel.startsWith(s + sep));
    },
  });
}

const env = process.env;

// Склейка (см. шапку). Сбой — не ошибка сборки: остаётся src/main.js
const ESBUILD = 'esbuild@0.24.0';   // та же версия, что в Dockerfile
let bundled = false;
if (env.BUNDLE !== '0') {
  const r = spawnSync('npx', ['--yes', ESBUILD, join(root, 'src', 'main.js'), '--bundle', '--format=esm',
    '--minify', '--sourcemap', `--outfile=${join(out, 'game.js')}`, '--log-level=warning'],
  { stdio: 'inherit', timeout: 180000 });
  const file = join(out, 'game.js');
  bundled = r.status === 0 && existsSync(file) && statSync(file).size > 0;
  if (!bundled) {
    rmSync(file, { force: true });
    rmSync(`${file}.map`, { force: true });
    console.warn('склейка не вышла — игра будет грузить src/main.js');
  }
}
// Пачка картинок первого экрана, страница без пояснений, куски файлов запуска (tools/build_web.mjs) — после склейки
await buildWeb(root, out);
const menuHash = createHash('md5').update(readFileSync(join(out, 'menu-pack.json'))).update(readFileSync(join(out, 'menu-more.json'))).digest('hex').slice(0, 8);
const parts = join(out, 'parts', 'list.json');
const str = (v) => JSON.stringify(String(v));
const pick = (pairs) => pairs
  .filter(([, v]) => v)
  .map(([k, v]) => `  ${k}: ${str(v)},`)
  .join('\n');

const net = pick([['url', env.SUPABASE_URL], ['anonKey', env.SUPABASE_ANON_KEY],
  ['legacyKey', env.SUPABASE_LEGACY_KEY]]);
const tg = pick([['bot', env.TELEGRAM_BOT], ['app', env.TELEGRAM_APP]]);
const ui = (['desktop', 'touch'].includes(env.WORMS_UI)
  ? `window.WORMS_UI = window.WORMS_UI || ${str(env.WORMS_UI)};\n` : '')
  + (env.WORMS_API ? `window.WORMS_API = window.WORMS_API || ${str(env.WORMS_API)};\n` : '');

// Версия сборки — отпечаток кода игры (как deploy/40-worms-env.sh): видна в
// отчётах об ошибках и жалобах (src/platform/report.js)
const verHash = createHash('md5');
const walkVer = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walkVer(p); else verHash.update(readFileSync(p));
  }
};
walkVer(join(out, 'src'));
verHash.update(readFileSync(join(out, 'index.html')));
// В одинарных кавычках, как у контейнера: platform/update.js ищет версию
// в свежем env.js регулярным выражением с ' (шестнадцатеричное — экранировать нечего)
const version = `window.WORMS_VERSION = '${verHash.digest('hex').slice(0, 8)}';\n`;
// Отпечаток assets/ — сброс кэша картинок (как deploy/40-worms-env.sh)
const assetHash = createHash('md5');
const dirHash = { root: createHash('md5') };   // и по папкам: правка одной не сбрасывает кэш остальных
const walkAssets = (dir, own) => {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walkAssets(p, own ?? (dirHash[e.name] = createHash('md5')));
    else for (const h of [assetHash, own ?? dirHash.root]) h.update(readFileSync(p));
  }
};
walkAssets(join(out, 'assets'), null);
const short = (h) => h.digest('hex').slice(0, 8);
/** {файл: отпечаток} для файлов прямо в папке. */
function eachHash(dir) {
  return Object.fromEntries(readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name).sort()
    .map((f) => [f, createHash('md5').update(readFileSync(join(dir, f))).digest('hex').slice(0, 6)]));
}
const assets = `window.WORMS_ASSETS = ${str(short(assetHash))};\n`
  + `window.WORMS_ASSET_DIRS = ${JSON.stringify(Object.fromEntries(Object.entries(dirHash).map(([k, h]) => [k, short(h)])))};\n`
  // У скинов (root) и в items/ — у каждой картинки свой: новая не сбрасывает кэш остальных
  + `window.WORMS_ASSET_FILES = ${JSON.stringify({ root: eachHash(join(out, 'assets')), items: eachHash(join(out, 'assets', 'items')) })};\n`;

const envJs = [
  `// Сгенерировано npm run build (${new Date().toISOString()}).`,
  'window.WORMS_NET = Object.assign({', net, '}, window.WORMS_NET || {});',
  'window.WORMS_TG = Object.assign({', tg, '}, window.WORMS_TG || {});',
  '',
].filter((l) => l !== '').join('\n') + '\n' + ui + version + assets + `window.WORMS_MENU = '${menuHash}';\n`
  + (bundled ? `window.WORMS_BUNDLE = true;\nwindow.WORMS_GAME = '${createHash('md5').update(readFileSync(join(out, 'game.js'))).digest('hex').slice(0, 8)}';\n` : '')
  + (existsSync(parts) ? `window.WORMS_PARTS = ${readFileSync(parts, 'utf8')};\n` : '');
// Отпечаток и время всей сборки: по ним телефон с прежней страницей в кэше узнаёт о новой (platform/update.js)
const build = createHash('md5').update(envJs.replace(/^\/\/.*$/gm, '')).update(readFileSync(join(out, 'index.html'))).digest('hex').slice(0, 8);
writeFileSync(join(out, 'env.js'), `${envJs}window.WORMS_BUILD = '${build}';\nwindow.WORMS_BUILT = ${Math.round(Date.now() / 1000)};\n`);

// Настройки — ещё и в самой странице, как у контейнера (deploy/40-worms-env.sh): минус запрос на запуске
{
  const page = join(out, 'index.html');
  const env = readFileSync(join(out, 'env.js'), 'utf8');
  writeFileSync(page, readFileSync(page, 'utf8').replace('<script src="./env.js"></script>', () => `<script>\n${env}</script>`));
}

if (!existsSync(join(out, 'vendor', 'phaser.min.js'))) {
  console.error('нет vendor/phaser.min.js — игра не запустится без CDN');
  process.exit(1);
}
console.log(`готово: ${relative(root, out) || '.'}/${bundled ? ' (код склеен в game.js)' : ''}`);
