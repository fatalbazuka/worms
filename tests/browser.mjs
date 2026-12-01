/**
 * Общие хелперы наборов тестов (и tools/sim/*, которым нужен тот же Chromium).
 *
 * Экспорты:
 *   checker()        — check(name, ok, detail) и массив failures; есть в каждом наборе;
 *   launchOptions()  — опции chromium.launch(): путь к браузеру и флаги против
 *                      «фонового» режима;
 *   chromiumPath()   — где лежит Chromium (или null — пусть решает playwright);
 *   watchErrors()    — копить исключения страницы и ошибки консоли;
 *   waitMenu(), waitGame() — дождаться готового меню / боя;
 *   advancedMenu()   — главная с карточками («Расширенный интерфейс»).
 *
 * Сам файл playwright не импортирует: его берут и наборы без браузера
 * (match, server, terrain, api) — ради checker().
 *
 * Функции для page.waitForFunction уходят в страницу текстом, поэтому
 * внутри них — только window.*, без переменных отсюда.
 */

import { existsSync } from 'node:fs';

/**
 * Проверки набора: check() печатает «ok»/«FAIL» с подробностью и копит
 * имена проваленных в failures — по длине failures набор выбирает код выхода.
 */
export function checker() {
  const failures = [];
  const check = (name, ok, detail = '') => {
    console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? ` — ${detail}` : ''}`);
    if (!ok) failures.push(name);
  };
  return { check, failures };
}

/*
 * Где взять Chromium.
 *
 * Playwright ищет браузер по ревизии, зашитой в свою версию, и если в
 * образе лежит другая — падает с «Executable doesn't exist», хотя рабочий
 * Chromium стоит рядом. Поэтому путь ищем сами: сначала явный
 * CHROMIUM_PATH, потом типовые места предустановленных браузеров, и только
 * если ничего не нашли — отдаём пустые опции и пусть playwright решает сам.
 */
const CANDIDATES = [
  '/opt/pw-browsers/chromium',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
];

export function chromiumPath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  return CANDIDATES.find((p) => existsSync(p)) ?? null;
}

/**
 * Флаги против «фонового» режима.
 *
 * Обычный Chromium (не headless-shell) считает невидимое окно фоновым и
 * душит в нём таймеры и requestAnimationFrame: игра начинает крутиться на
 * нескольких кадрах в секунду, и тесты, которые ждут события в игре, тянутся
 * не минуты, а десятки минут. Проверки при этом проходят — просто очень
 * долго, и понять, тест завис или считает, невозможно.
 */
const NO_THROTTLE = [
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-features=CalculateNativeWinOcclusion',
  '--mute-audio',
];

/** Опции для chromium.launch(): путь, флаги и всё, что передали сверху. */
export function launchOptions(extra = {}) {
  const path = chromiumPath();
  return {
    ...(path ? { executablePath: path } : {}),
    ...extra,
    args: [...NO_THROTTLE, ...(extra.args ?? [])],
  };
}

/**
 * Копить в errors исключения страницы («pageerror: …») и ошибки консоли
 * («console: …»), с меткой tag впереди — у двух браузеров это «[0] », «[1] ».
 *
 * Сбои загрузки внешних ресурсов не считаем: недостающие спрайты игра
 * штатно заменяет плейсхолдерами, а CDN может быть недоступен (у Phaser
 * есть локальный фолбэк). Настоящие поломки — исключения и прочие ошибки
 * консоли. Свои фильтры (предупреждения, «[net] состояние разошлось») набор
 * вешает рядом отдельным page.on('console').
 */
export function watchErrors(page, errors, tag = '') {
  page.on('pageerror', (e) => errors.push(`${tag}pageerror: ${e.message}`));
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error' && !t.includes('Failed to load resource')) errors.push(`${tag}console: ${t}`);
  });
}

/** Меню поднялось и кнопки уже нарисованы. */
export const waitMenu = (page, timeout = 40000) => page.waitForFunction(
  () => window.__WORMS__?.scene.isActive('Menu')
    && Object.keys(window.__WORMS__.scene.getScene('Menu').buttons).length > 0,
  null, { timeout },
);

/** Бой идёт: ход начался, есть активный боец, десант бойцов закончился. */
export const waitGame = (page, timeout = 40000) => page.waitForFunction(
  () => window.__WORMS__?.scene.isActive('Game')
    && window.__WORMS__.scene.getScene('Game').turn?.activeWorm && !window.__WORMS__.scene.getScene('Game').landing(),
  null, { timeout },
);

/**
 * Главная с карточками режимов («Расширенный интерфейс», worms.menu.v1):
 * наборы жмут её кнопки по ключам (duel, play, company, tasks, modes…).
 * По умолчанию у игрока простая главная — её проверяет single. Ставится
 * только если ключа ещё нет: набор может выключить настройку и
 * перезагрузить страницу. target — Page или BrowserContext; звать до goto.
 */
export const advancedMenu = (target) => target.addInitScript(() => {
  try {
    if (!localStorage.getItem('worms.menu.v1')) localStorage.setItem('worms.menu.v1', JSON.stringify({ advanced: true }));
  } catch { /* about:blank — нет хранилища */ }
});
