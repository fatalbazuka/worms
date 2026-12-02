#!/usr/bin/env node
/**
 * Сборка для развёртывания без Docker: складывает в dist/ ровно то, что
 * нужно браузеру, и пишет env.js из переменных окружения. Сборщика кода
 * нет и не нужно — dist/ можно отдавать любым статическим сервером:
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
 * Аккаунты и рейтинг — отдельный процесс: node server/index.mjs
 * (systemd-юнит в deploy/worms-api.service).
 */
import { cpSync, mkdirSync, rmSync, writeFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, process.env.OUT_DIR || 'dist');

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
const version = `window.WORMS_VERSION = ${str(verHash.digest('hex').slice(0, 8))};\n`;
// Отпечаток assets/ — сброс кэша картинок (как deploy/40-worms-env.sh)
const assetHash = createHash('md5');
const walkAssets = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walkAssets(p); else assetHash.update(readFileSync(p));
  }
};
walkAssets(join(out, 'assets'));
const assets = `window.WORMS_ASSETS = ${str(assetHash.digest('hex').slice(0, 8))};\n`;

writeFileSync(join(out, 'env.js'), [
  `// Сгенерировано npm run build (${new Date().toISOString()}).`,
  'window.WORMS_NET = Object.assign({', net, '}, window.WORMS_NET || {});',
  'window.WORMS_TG = Object.assign({', tg, '}, window.WORMS_TG || {});',
  '',
].filter((l) => l !== '').join('\n') + '\n' + ui + version + assets);

if (!existsSync(join(out, 'vendor', 'phaser.min.js'))) {
  console.error('нет vendor/phaser.min.js — игра не запустится без CDN');
  process.exit(1);
}
console.log(`готово: ${relative(root, out) || '.'}/`);
