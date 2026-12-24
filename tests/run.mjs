/**
 * Поднимает настоящий сервер игры (server/index.mjs: API аккаунтов и
 * статика) с временной базой, гоняет наборы тестов, гасит сервер.
 * Отдельный файл, чтобы `npm test` работал одной командой.
 *
 *   node tests/run.mjs                 # все наборы (npm test)
 *   node tests/run.mjs quick           # быстрые (npm run test:quick)
 *   node tests/run.mjs quick net       # быстрые и ещё перечисленные
 *
 * Каждый набор — отдельный процесс `node tests/<набор>.mjs <адрес сервера>`;
 * код выхода — ненулевой, если упал хоть один. Наборы api, duel и tgapp
 * адрес не берут: поднимают свой сервер с поддельным Telegram в процессе.
 * Сервер получает SIM_BOTS=0 (без ботов-игроков в базе), порт — любой
 * свободный (PORT — свой).
 *
 * Тихий режим: когда вывод не в терминал (модель, CI, перенаправление в файл)
 * или передан -q, строки «  ok …» не печатаются — видны провалы, итоги наборов
 * и время. -v — печатать всё и в этом случае.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = process.cwd();
const tmp = mkdtempSync(join(tmpdir(), 'worms-test-'));

// Порт просим у системы (0 = любой свободный). С фиксированным номером
// второй прогон падал на «адрес занят», стоило предыдущему зависнуть или
// пережить своё убийство.
const server = spawn(process.execPath,
  ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    env: {
      ...process.env,
      PORT: process.env.PORT || '0',
      HOST: '127.0.0.1',
      STATIC_DIR: ROOT,
      DB_PATH: join(tmp, 'worms.db'),
      SIM_BOTS: process.env.SIM_BOTS ?? '0',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });

const port = await new Promise((resolve, reject) => {
  let out = '';
  server.stdout.on('data', (c) => {
    out += c;
    const m = /порт (\d+)/.exec(out);
    if (m) resolve(Number(m[1]));
  });
  server.on('exit', (code) => reject(new Error(`сервер не запустился (код ${code})`)));
});
server.stdout.resume();
console.log(`игра и API на http://127.0.0.1:${port}\n`);

// Наборы: все (npm test, перед PR), быстрый (npm run test:quick — после
// каждой правки) или перечисленные: node tests/run.mjs single net
const ALL = ['match', 'terrain', 'server', 'api', 'weapons', 'smoke', 'affixes', 'desktop', 'single', 'net', 'party', 'raidnet', 'tower', 'lobby',
  'supabase', 'telegram', 'tgapp', 'duel'];
// Быстрые: без браузера или с коротким браузерным прогоном, всё вместе — пара минут
const QUICK = ['match', 'terrain', 'server', 'api', 'weapons', 'smoke'];
const flags = process.argv.slice(2);
const quiet = flags.includes('-q') || (!process.stdout.isTTY && !flags.includes('-v'));
const args = flags.filter((a) => a !== '-q' && a !== '-v');
// quick можно дополнить: node tests/run.mjs quick net
const suites = args.length === 0 ? ALL
  : ALL.filter((s) => args.includes(s) || (args.includes('quick') && QUICK.includes(s)));
const unknown = args.filter((a) => a !== 'quick' && !ALL.includes(a));
if (unknown.length) console.log(`нет таких наборов: ${unknown.join(', ')} (есть: ${ALL.join(', ')}, quick)`);
// match и серверные идут первыми: они без браузера, считают секунды и ловят
// расхождения раньше, чем на них уйдёт полчаса браузерных прогонов.

let code = 0;
const took = [];
for (const suite of suites) {
  console.log(`\n=== ${suite} ===`);
  const t0 = Date.now();
  const c = await new Promise((resolve) => {
    const child = spawn(process.execPath,
      ['--disable-warning=ExperimentalWarning', `tests/${suite}.mjs`, `http://127.0.0.1:${port}`],
      { stdio: quiet ? ['inherit', 'pipe', 'inherit'] : 'inherit' });
    if (quiet) {
      let tail = '';
      child.stdout.on('data', (c) => {
        const lines = (tail + c).split('\n');
        tail = lines.pop();
        for (const l of lines) if (!/^\s*ok\s/.test(l)) process.stdout.write(l + '\n');
      });
      child.stdout.on('end', () => { if (tail && !/^\s*ok\s/.test(tail)) process.stdout.write(tail + '\n'); });
    }
    child.on('close', (n) => resolve(n ?? 1));
  });
  took.push(`${suite} ${Math.round((Date.now() - t0) / 1000)} с${c ? ' ✗' : ''}`);
  if (c) code = c;
}
console.log(`\nвремя по наборам: ${took.join(' · ')}`);
server.kill();
rmSync(tmp, { recursive: true, force: true });
process.exit(code);
