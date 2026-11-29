/**
 * Общее у прогонов tools/sim/*.mjs (run, ascent-curve, bench-bot, perf):
 * разбор --ключей, сервер игры с временной базой, страница с агентом
 * симуляции и страховка по времени.
 *
 * Запускать из корня репозитория: сервер берёт server/index.mjs и раздаёт
 * игру из текущей папки (STATIC_DIR), а страница грузит /tools/sim/agent.js.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const argv = process.argv.slice(2);

/** Значение ключа `--name значение` из командной строки, иначе def. */
export const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : def;
};

/**
 * Поднять server/index.mjs на 127.0.0.1:port с базой во временной папке
 * (worms-<tag>-…) и дождаться строки «порт N» в его выводе.
 *
 * Сервер не должен пережить прогон — иначе порт занят до перезагрузки:
 * он гасится на выходе процесса, а Ctrl+C / SIGTERM заодно убирают папку
 * с базой и выходят с кодом 130. stop() — погасить и убрать штатно.
 */
export async function startServer(port, tag) {
  const tmp = mkdtempSync(join(tmpdir(), `worms-${tag}-`));
  const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.mjs'], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', STATIC_DIR: process.cwd(), DB_PATH: join(tmp, 'x.db') },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    let out = '';
    server.stdout.on('data', (c) => { out += c; if (/порт \d+/.test(out)) resolve(); });
    server.on('exit', (code) => reject(new Error(`сервер не запустился (код ${code})`)));
  });
  server.stdout.resume();
  const stop = () => { server.kill(); rmSync(tmp, { recursive: true, force: true }); };
  process.on('exit', () => server.kill());
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stop(); process.exit(130); });
  return { base: `http://127.0.0.1:${port}`, stop };
}

/**
 * Обещание p, но не дольше ms: иначе отказ с Error('timeout').
 * Таймер снимается, как только p решилось, — висящий таймер держал бы
 * процесс живым после конца прогона ещё до ms (по умолчанию четыре минуты).
 */
export function withTimeout(p, ms) {
  let timer;
  const limit = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), ms); });
  return Promise.race([p, limit]).finally(() => clearTimeout(timer));
}

/**
 * Свежий контекст 390×844 (телефон) с игрой в меню и загруженным агентом
 * (window.__sim). Обучение и всплывашки первого запуска сняты.
 *
 * errors — куда копить исключения и ошибки консоли страницы (обрезаны до
 * 400 символов), render — каждый какой кадр боя рисовать (0 — никакой).
 */
export async function openSimPage(browser, base, { errors = null, render = 0 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  if (errors) {
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`.slice(0, 400)));
    page.on('console', (m) => {
      const t = m.text();
      if (m.type() === 'error' && !t.includes('Failed to load resource')) errors.push(`console: ${t}`.slice(0, 400));
    });
  }
  await page.addInitScript(() => {
    // Первый запуск: без обучения и всплывашек меню
    localStorage.setItem('worms.play.v1', JSON.stringify({ level: 'fighter' }));
  });
  await page.goto(`${base}/?lang=ru`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__WORMS__?.scene.isActive('Menu')
    && Object.keys(window.__WORMS__.scene.getScene('Menu').buttons ?? {}).length > 0, null, { timeout: 180000 });
  await page.evaluate(async (r) => {
    window.__WORMS__.scene.getScene('Menu').streakShown = true;
    window.__simRenderEvery = r;
    await import('/tools/sim/agent.js');
  }, render);
  return { ctx, page };
}
