/**
 * Одиночная игра: меню, боты, кампания.
 *
 *   node tests/single.mjs http://127.0.0.1:5187
 *
 * Проверяется не «бот что-то сделал», а то, ради чего он написан: что его
 * решение действительно попадает по цели, что игрок в это время не может
 * помешать и что миссии кампании собираются в играбельные карты.
 */
import { chromium } from 'playwright';
import { launchOptions, advancedMenu } from './browser.mjs';

const BASE = process.argv[2] || 'http://127.0.0.1:5173';

const failures = [];
const errors = [];

function check(name, ok, detail = '') {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
}

const browser = await chromium.launch(
  launchOptions(),
);
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, hasTouch: true });
await advancedMenu(page);
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  const t = m.text();
  if (m.type() === 'error' && !t.includes('Failed to load resource')) errors.push(`console: ${t}`);
});

await page.goto(BASE, { waitUntil: 'domcontentloaded' });

const menuReady = () => page.waitForFunction(
  () => window.__WORMS__?.scene.isActive('Menu')
    && Object.keys(window.__WORMS__.scene.getScene('Menu').buttons).length > 0,
  null, { timeout: 40000 },
);
const gameReady = () => page.waitForFunction(
  () => window.__WORMS__?.scene.isActive('Game')
    && window.__WORMS__.scene.getScene('Game').turn?.activeWorm && !window.__WORMS__.scene.getScene('Game').landing(),
  null, { timeout: 40000 },
);

/**
 * Тапать по центру, пока не откроется меню.
 *
 * Экран итога отдаёт управление не сразу: обработчик «тап — в меню»
 * ставится с задержкой, а задержка считается кадрами игры. Под нагрузкой
 * кадров мало, и единственный тап по часам успевает уйти в пустоту —
 * тест потом сорок секунд ждёт меню, которое никто не открывал. Поэтому
 * стучимся, пока не откроют.
 */
async function tapToMenu(tries = 12) {
  for (let i = 0; i < tries; i++) {
    if (await page.evaluate(() => window.__WORMS__?.scene.isActive('Menu'))) return true;
    const g = await view();
    // На экране итога — кнопка «В меню»; пока её нет, ждём
    const b = await page.evaluate(() => window.__WORMS__.scene.getScene('Game')?.overButtons?.menu ?? null);
    if (b) await page.mouse.click(Math.round(g.left + (b.x * g.cw) / g.w), Math.round(g.top + (b.y * g.ch) / g.h));
    await page.waitForTimeout(500);
  }
  return page.evaluate(() => window.__WORMS__?.scene.isActive('Menu'));
}

const view = async () => page.evaluate(() => {
  const g = window.__WORMS__;
  const r = g.canvas.getBoundingClientRect();
  return { w: g.scale.width, h: g.scale.height, left: r.left, top: r.top,
    cw: r.width, ch: r.height };
});

/** Клик по кнопке меню — координаты берём у самой сцены. */
/** Раздел меню, у которого больше нет кнопки в списке (Классика, Свои правила). */
async function openSection(name) {
  await page.evaluate((n) => window.__WORMS__.scene.getScene('Menu')[n](), name);
  await page.waitForTimeout(300);
}

async function menuTap(key) {
  const b = await page.evaluate((k) => window.__WORMS__.scene.getScene('Menu').buttons[k] ?? null, key);
  if (!b) throw new Error(`нет кнопки меню: ${key}`);
  const g = await view();
  await page.mouse.click(
    Math.round(g.left + (b.x * g.cw) / g.w),
    Math.round(g.top + (b.y * g.ch) / g.h),
  );
  await page.waitForTimeout(350);
}

const info = () => page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  return {
    mode: s.match.mode,
    mission: s.match.missionId ?? null,
    biome: s.terrain.biome.id,
    seed: s.seed,
    teams: s.match.teams.map((t) => `${t.control}:${t.worms}`).join(' vs '),
    sizes: [0, 1].map((t) => s.worms.filter((w) => w.team === t).length),
    bots: (s.bots ?? []).map((b) => (b ? b.level.id : null)),
    turn: s.turn.turnNumber,
    team: s.turn.currentTeam,
    state: s.turn.state,
    wind: Math.round(s.wind),
    canPlayerAct: s.canPlayerAct(),
    isBotTurn: s.isBotTurn(),
    alive: s.worms.filter((w) => w.alive).length,
    aboveWater: s.worms.every((w) => w.y < 630),
    // Разброс по горизонтали: слишком тесно — бой начинается в упор,
    // слишком далеко — стороны не достают друг друга даже полной силой.
    spread: Math.round(Math.max(...s.worms.map((w) => w.x))
      - Math.min(...s.worms.map((w) => w.x))),
    turnTime: s.turnTime,
    ammo: JSON.stringify(s.turn.ammo),
    shape: s.shape?.id,
  };
});

// --- меню ---
await menuReady();
// Бонус серии всплывает после первого боя и перехватил бы тапы по меню —
// его проверяет свой тест ниже
// Новичку до первого выстрела на главном только «Играть» — здесь игрок
// уже не новичок: выбран соперник, значит, видны и режимы
await page.evaluate(() => {
  localStorage.setItem('worms.play.v1', JSON.stringify({ level: 'fighter' }));
  const m = window.__WORMS__.scene.getScene('Menu');
  m.streakShown = true;
  m.showRoot();
});
// --- простая главная (по умолчанию у игрока; остальные наборы включают
// «Расширенный интерфейс» — browser.mjs advancedMenu) ---
const rootKeys = () => page.evaluate(() => Object.keys(window.__WORMS__.scene.getScene('Menu').buttons));
await page.evaluate(() => {
  localStorage.removeItem('worms.menu.v1');
  window.__WORMS__.scene.getScene('Menu').showRoot();
});
let simpleKeys = await rootKeys();
check('простая главная: три кнопки ДУЭЛЬ · С БОТОМ · С ДРУЗЬЯМИ, плитки ежедневного и «Все режимы», без карточек и без «ИГРАТЬ»',
  ['mode-duel', 'mode-bot', 'mode-lobby', 'battle', 'skins', 'top', 'account',
    'simple-story', 'simple-tasks', 'simple-puzzles', 'simple-daily', 'all-modes'].every((k) => simpleKeys.includes(k))
    && !['play', 'company', 'ascent-card', 'tasks', 'duel', 'modes', 'level', 'sound', 'music'].some((k) => simpleKeys.includes(k)),
  simpleKeys.join(', '));
// Кнопки сами бой не запускают: «С БОТОМ» — выбор силы бота, назад — на главную
await menuTap('mode-bot');
const botPick = await page.evaluate(() => {
  const m = window.__WORMS__.scene.getScene('Menu');
  const out = { keys: Object.keys(m.buttons), game: window.__WORMS__.scene.getScene('Game')?.sys.isActive() };
  m.buttonHandlers.back?.();
  return { ...out, home: Boolean(m.buttons['mode-bot']) };
});
check('«С БОТОМ» открывает выбор силы бота, бой сам не стартует; «назад» — на главную',
  ['tower-rookie', 'tower-fighter', 'tower-sniper'].every((k) => botPick.keys.includes(k)) && !botPick.game && botPick.home,
  JSON.stringify(botPick));
// «Расширенный интерфейс» — переключатель в профиле: главная под окном
// перерисовывается сразу, с карточками
await menuTap('account');
await page.waitForSelector('[data-set=advanced]', { timeout: 5000 });
const advLabel = await page.evaluate(() => document.querySelector('[data-set=advanced]').textContent);
await page.click('[data-set=advanced]');
await page.waitForTimeout(300);
const advAfter = await page.evaluate(() => ({
  label: document.querySelector('[data-set=advanced]')?.textContent,
  saved: JSON.parse(localStorage.getItem('worms.menu.v1') ?? '{}'),
}));
await page.click('.acc-close');
await page.waitForSelector('.acc-shade', { state: 'detached', timeout: 5000 });
await page.waitForTimeout(200);
simpleKeys = await rootKeys();
check('в профиле «Расширенный интерфейс» включает карточки',
  /выкл/.test(advLabel) && /вкл$/.test(advAfter.label ?? '') && advAfter.saved.advanced === true
    && ['duel', 'company', 'ascent-card', 'tasks'].every((k) => simpleKeys.includes(k)) && !simpleKeys.includes('mode-bot'),
  `${advLabel} → ${advAfter.label}; ${simpleKeys.join(', ')}`);

const rootButtons = await page.evaluate(
  () => Object.keys(window.__WORMS__.scene.getScene('Menu').buttons));
// Главная — карточки режимов: «Позвать друга» теперь на экране дуэлей,
// вкладки «Дуэли» нет (дуэли — карточкой и плашкой «Твой ход»)
check('на главном карточки: Дуэль, Бой с ботом, Лобби, Подъём, задания, Башня дня, турниры, ещё режимы; вкладки Играть·Скины·Рейтинг·Профиль',
  ['duel', 'play', 'company', 'ascent-card', 'tasks', 'daily-card', 'tournaments', 'modes', 'battle', 'top', 'skins', 'account'].every((k) => rootButtons.includes(k))
    && !rootButtons.includes('duels') && !rootButtons.includes('friend')
    && !rootButtons.includes('social') && !rootButtons.includes('tower') && !rootButtons.includes('aim-mode'),
  rootButtons.join(', '));
await menuTap('modes');
const modeButtons = await page.evaluate(
  () => Object.keys(window.__WORMS__.scene.getScene('Menu').buttons));
check('в режимах: бой с ботом, бой по сети, Кампания, Подъём, Башня дня, Испытания',
  ['tower', 'online', 'story', 'ascent', 'daily', 'challenges'].every((k) => modeButtons.includes(k))
    && !modeButtons.includes('social') && !modeButtons.includes('campaign') && !modeButtons.includes('quick'),
  modeButtons.join(', '));

// --- «Кампания»: карточка на главном → главы; запертый бой не открыть,
// открытый — «В бой» запускает бой кампании (start перехвачен: сам бой —
// забота ветки боя) ---
await openSection('showRoot');
await menuTap('story-card');
const storyMap = await page.evaluate(() => {
  const m = window.__WORMS__.scene.getScene('Menu');
  return { on: m.section === m.showStory, first: m.buttons['story-cm-1']?.enabled, second: m.buttons['story-cm-2']?.enabled };
});
check('карточка «Кампания» открывает главы: первый бой открыт, второй заперт',
  storyMap.on && storyMap.first === true && storyMap.second === false, JSON.stringify(storyMap));
await menuTap('story-cm-2');
const lockedCard = await page.evaluate(() => Boolean(window.__WORMS__.scene.getScene('Menu').buttons['story-go']));
await page.evaluate(() => {
  const m = window.__WORMS__.scene.getScene('Menu');
  m.start = (match) => { m.storyPicked = match; };
});
await menuTap('story-cm-1');
await menuTap('story-go');
const storyPick = await page.evaluate(() => {
  const m = window.__WORMS__.scene.getScene('Menu');
  const got = m.storyPicked;
  delete m.start;
  delete m.storyPicked;
  return got ? { mode: got.mode, id: got.storyId } : null;
});
check('запертый бой кампании не открывается, открытый — «В бой» даёт бой mode story',
  !lockedCard && storyPick?.mode === 'story' && storyPick?.id === 'cm-1', `${lockedCard} · ${JSON.stringify(storyPick)}`);

// --- кампания: миссия «Пристрелка» (из списка убрана, экран остался) ---
await openSection('showCampaign');
const missionButtons = await page.evaluate(
  () => window.__WORMS__.scene.getScene('Menu').buttons);
check('первая миссия открыта, остальные заперты',
  missionButtons.range?.enabled === true && missionButtons.siege?.enabled === false,
  Object.entries(missionButtons).map(([k, v]) => `${k}:${v.enabled ? 'открыта' : 'заперта'}`).join(' '));

await menuTap('range');
await menuTap('start');
await gameReady();
await page.waitForTimeout(1200);

let st = await info();
check('миссия запустилась с нужной картой',
  st.mode === 'campaign' && st.mission === 'range' && st.biome === 'forest',
  `${st.mode}/${st.mission}/${st.biome}`);
check('состав сторон из миссии: 2 против 1',
  st.sizes[0] === 2 && st.sizes[1] === 1, st.sizes.join(' vs '));
check('соперник — бот-новичок', st.bots[0] === null && st.bots[1] === 'rookie',
  JSON.stringify(st.bots));
check('в «Пристрелке» ветра нет', st.wind === 0, `${st.wind}`);
check('первым ходит человек', st.team === 0 && st.canPlayerAct === true,
  `команда ${st.team}`);

// --- решение бота действительно попадает ---
const aim = await page.evaluate(async () => {
  const { simulateShot, muzzle } = await import('/src/ai/ballistics.js');
  const s = window.__WORMS__.scene.getScene('Game');
  const bot = s.bots[1];
  const shooter = s.worms.find((w) => w.team === 1 && w.alive);
  const target = s.worms.find((w) => w.team === 0 && w.alive);

  const plan = bot.solve(shooter, target, 0);   // 0 = базука
  if (!plan) return null;

  const dx = Math.cos(plan.angle) * plan.facing;
  const dy = -Math.sin(plan.angle);
  const m = muzzle(s, shooter, dx, dy);
  const speed = plan.power * 1200;
  const res = simulateShot(s, m.x, m.y, dx * speed, dy * speed,
    s.turn.weapon, shooter);
  return {
    dist: Math.round(Math.hypot(res.x - target.x, res.y - target.centerY)),
    kind: res.kind,
    range: Math.round(Math.abs(target.x - shooter.x)),
    angle: Math.round((plan.angle * 180) / Math.PI),
    power: +plan.power.toFixed(2),
  };
});
check('бот считает траекторию и находит попадание',
  aim && aim.dist < 45, aim ? `промах ${aim.dist} px на дистанции ${aim.range} px, `
    + `угол ${aim.angle}°, сила ${aim.power}` : 'решения нет');

// --- ход бота ---
await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  s.hud.setHelp(false);
  s.turn.endTurn();          // отдаём ход, чтобы посмотреть на бота
});
await page.waitForFunction(
  () => window.__WORMS__.scene.getScene('Game').isBotTurn(),
  null, { timeout: 20000 },
);
st = await info();
check('пока ходит бот, игрок не может вмешаться', st.canPlayerAct === false);

const botShot = await page.waitForFunction(
  () => window.__WORMS__.scene.getScene('Game').projectiles.length > 0,
  null, { timeout: 20000 },
).then(() => true).catch(() => false);
check('бот сам стреляет', botShot);

const botDamage = await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  return { solid: s.terrain.solid.reduce((a, v) => a + v, 0),
    hp: s.worms.map((w) => w.health).join(',') };
});
await page.waitForFunction(
  (n) => window.__WORMS__.scene.getScene('Game').turn.turnNumber > n,
  (await info()).turn, { timeout: 40000 },
);
await page.waitForTimeout(700);
const after = await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  return { solid: s.terrain.solid.reduce((a, v) => a + v, 0),
    hp: s.worms.map((w) => w.health).join(',') };
});
check('выстрел бота меняет мир', after.solid < botDamage.solid,
  `${botDamage.solid} → ${after.solid}, здоровье ${botDamage.hp} → ${after.hp}`);
check('ход вернулся игроку', (await info()).team === 0);

// --- победа в миссии засчитывается ---
// Добиваем, как будто выстрелил, вися на тросе: трюк «Человек-паук» должен
// открыться в конце хода и принести свою награду ровно один раз
const coinsNow = () => page.evaluate(() => JSON.parse(localStorage.getItem('worms.daily.v1') ?? '{}').coins ?? 0);
const trick = await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  const coins = () => JSON.parse(localStorage.getItem('worms.daily.v1') ?? '{}').coins ?? 0;
  const me = s.turn.activeWorm;
  const c0 = coins();
  me.hang = 'ceil';
  s._trickShot(me);
  me.hang = null;
  s.worms.filter((w) => w.team === 1).forEach((w) => w.damage(999));
  s._finishTrick();
  return { delta: coins() - c0, got: s.achGot.map((a) => a.id) };
});
await page.waitForFunction(
  () => window.__WORMS__.scene.getScene('Game').turn.state === 'over',
  null, { timeout: 40000 },
);
const progress = await page.evaluate(() => localStorage.getItem('worms.campaign.v1'));
check('пройденная миссия записана', (progress ?? '').includes('range'), progress ?? 'пусто');
// Достижения: трюк в бою открыт с наградой, победа — «Первая победа»;
// повтор того же трюка ничего не открывает и монет не даёт
const c1 = await coinsNow();
const again = await page.evaluate(async () => {
  const { bumpAch } = await import('/src/platform/achievements.js');
  return bumpAch({ rope_kill: 1 }).map((a) => a.id);
});
const ach = await page.evaluate(() => ({
  saved: Object.keys(JSON.parse(localStorage.getItem('worms.ach.v1') ?? '{}').got ?? {}),
  over: window.__WORMS__.scene.getScene('Game').achGot.map((a) => a.id),
}));
check('добил, вися на тросе, — «Человек-паук» и +200 монет один раз; победа открыла «Первую победу»',
  trick.got.join() === 'rope_kill' && trick.delta === 200 && again.length === 0 && await coinsNow() === c1
    && ach.saved.includes('rope_kill') && ach.over.includes('wins_1'),
  JSON.stringify({ trick, again, ach }));

await page.waitForTimeout(1200);
await tapToMenu();
await menuReady();
check('после миссии возвращаемся в меню', true);

// --- все миссии собираются в играбельные карты ---
await openSection('showCampaign');
const unlocked = await page.evaluate(
  () => window.__WORMS__.scene.getScene('Menu').buttons.storm?.enabled);
check('следующая миссия открылась после победы', unlocked === true);

// Зерно каждой миссии закреплено, и плохое зерно делает её непроходимой:
// бойцы в воде или на расстоянии, которое не перекрыть выстрелом.
// Дешевле проверить все миссии здесь, чем узнать об этом от игрока,
// застрявшего на пятой.
const CAMPAIGN = await page.evaluate(async () => {
  const { MISSIONS } = await import('/src/campaign/missions.js');
  return MISSIONS.map((m) => ({ id: m.id, sizes: m.teams.map((t) => t.worms) }));
});
check('в кампании двенадцать миссий', CAMPAIGN.length === 12, `${CAMPAIGN.length}`);

for (const { id, sizes: expected } of CAMPAIGN) {
  await page.evaluate(async (missionId) => {
    const { campaignMatch } = await import('/src/core/match.js');
    const menu = window.__WORMS__.scene.getScene('Menu');
    menu.start(campaignMatch(missionId));
  }, id);
  await gameReady();
  await page.waitForTimeout(1400);
  const m = await info();
  check(`миссия «${id}»: карта играбельна`,
    m.sizes[0] === expected[0] && m.sizes[1] === expected[1] && m.aboveWater && m.alive
      === expected[0] + expected[1],
    `${m.sizes.join(' vs ')}, все на суше: ${m.aboveWater}`);
  check(`миссия «${id}»: стороны в пределах выстрела`,
    m.spread > 250 && m.spread < 1800, `${m.spread} px между крайними`);
  if (id === 'storm') {
    check('в «Шторме» ветер сильный', Math.abs(m.wind) >= 190, `${m.wind}`);
  }
  if (id === 'islands') {
    const tp = await page.evaluate(async () => {
      const { WEAPONS } = await import('/src/weapons/index.js');
      const s = window.__WORMS__.scene.getScene('Game');
      return s.turn.ammoOf(WEAPONS.findIndex((w) => w.id === 'teleport'), 0);
    });
    check('в «Переправе» архипелаг и два телепорта', m.shape === 'archipelago' && tp === 2,
      `${m.shape}, телепортов ${tp}`);
  }
  if (id === 'siege') {
    check('в «В меньшинстве» свои патроны и время хода',
      m.turnTime === 40 && m.ammo.includes('4'), `${m.turnTime} c, ${m.ammo}`);
  }
  await page.evaluate(() => window.__WORMS__.scene.getScene('Game').toMenu());
  await menuReady();
  await openSection('showCampaign');
}

// --- быстрая игра против бота ---
await openSection('showQuick');
await menuTap('sniper');
await gameReady();
await page.waitForTimeout(1000);
st = await info();
check('быстрая игра против бота собирается',
  st.mode === 'quick' && st.bots[1] === 'sniper' && st.sizes.join() === '2,2',
  `${st.mode}, боты ${JSON.stringify(st.bots)}`);

// --- быстрый бой онлайн: соперника нет — бой с ботом на башне ---
await page.evaluate(() => window.__WORMS__.scene.getScene('Game').toMenu());
await menuReady();
await menuTap('modes');
await menuTap('online');
await menuTap('quickmatch');
const searching = await page.evaluate(() => {
  const m = window.__WORMS__.scene.getScene('Menu');
  return { bot: Boolean(m.buttons['bot-now']), text: m.fallbackText?.text ?? '' };
});
check('в поиске видно, когда начнётся бой с ботом', searching.bot && /ботом/.test(searching.text), searching.text);
await menuTap('bot-now');
await gameReady();
await page.waitForTimeout(800);
const fb = await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  return { fallback: Boolean(s.match.fallback), shape: s.shape.id, bot: s.match.teams[1].control, net: Boolean(s.net) };
});
check('«Сразу с ботом» — «Островки» против бота, без сети и рейтинга',
  fb.fallback && fb.shape === 'islands' && fb.bot === 'bot' && !fb.net, JSON.stringify(fb));

// --- рогатка не стреляет, когда хотели двинуть камеру ---
// События подаются прямо в обработчик: через CDP касание идёт сотни
// миллисекунд, настоящий быстрый мазок так не изобразить
await page.evaluate(() => window.__WORMS__.scene.getScene('Game').hud.setHelp(false));
// Касание начинается с кнопки «к бойцу» (focusCamera): иначе боец мог
// оказаться под стиком или кнопками (кадр начала хода держит бойца и
// соперника, прошлый мазок двигал камеру) — касание съедал интерфейс, и
// проверка зависела от того, куда успела доплыть камера
const gesture = (steps) => page.evaluate((steps) => {
  const s = window.__WORMS__.scene.getScene('Game');
  if (steps[0]?.[0] === 'down') s.focusCamera();
  const a = s.aim, w = s.turn.activeWorm;
  const sx = (w.x - s.rig.viewLeft) * s.rig.zoom, sy = (w.centerY - s.rig.viewTop) * s.rig.zoom;
  const p = (dx, dy, down) => ({ x: sx + dx, y: sy + dy, isDown: down, id: 1, downTime: 1 });
  for (const [kind, dx, dy] of steps) {
    if (kind === 'down') a.onDown(p(dx, dy, true));
    if (kind === 'move') a.onMove(p(dx, dy, true));
    if (kind === 'up') a.onUp(p(dx, dy, false));
  }
}, steps);
// Отход после выстрела (тактика) — тоже «выстрел был»: aimR, а не aim
const turnState = () => page.evaluate(() => { const t = window.__WORMS__.scene.getScene('Game').turn; return t.state + (t.retreating ? 'R' : ''); });
await page.waitForFunction(() => window.__WORMS__.scene.getScene('Game').canPlayerAct(), null, { timeout: 20000 });
await gesture([['down', 0, 0], ['move', 10, 60], ['move', 20, 140], ['up', 20, 140]]);
await page.waitForTimeout(200);
check('быстрый мазок с бойца — протяжка камеры, а не выстрел', await turnState() === 'aim');
await gesture([['down', 0, 0]]);
await page.waitForTimeout(350);
await gesture([['move', -60, 20], ['move', -120, 40], ['move', -10, 2], ['up', -10, 2]]);
await page.waitForTimeout(200);
check('натянул и вернул к бойцу — выстрела нет', await turnState() === 'aim');
const probe = () => page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  const a = s.aim, w = s.turn.activeWorm;
  const sx = (w.x - s.rig.viewLeft) * s.rig.zoom, sy = (w.centerY - s.rig.viewTop) * s.rig.zoom;
  return JSON.stringify({ sx: Math.round(sx), sy: Math.round(sy), over: s.hud.isOverUI({ x: sx, y: sy }),
    act: s.canPlayerAct(), st: s.turn.state, team: s.turn.currentTeam, tl: Math.round(s.turn.timeLeft), mode: a.mode,
    armed: a.armed, fps: Math.round(s.game.loop.actualFps) });
});
const pr1 = await probe();
await gesture([['down', 0, 0]]);
const pr2 = await probe();
await page.waitForTimeout(350);
await gesture([['move', -60, 20], ['move', -140, 50], ['up', -140, 50]]);
await page.waitForTimeout(200);
const calm = await turnState();
check('спокойное натяжение — выстрел', calm !== 'aim', `${calm} · до ${pr1} · после касания ${pr2} · ${await probe()}`);

// --- рычаг рогатки: в бойца попадать не надо, быстрый оттяг тоже стреляет ---
const padGesture = (steps) => page.evaluate(async (steps) => {
  const { CFG } = await import('/src/config.js');
  const s = window.__WORMS__.scene.getScene('Game');
  const a = s.aim, pad = s.hud.slingPad;
  const sx = pad.x + CFG.FRAME.left, sy = pad.y + CFG.FRAME.top;
  const p = (dx, dy, down) => ({ x: sx + dx, y: sy + dy, isDown: down, id: 1, downTime: 2 });
  for (const [kind, dx, dy] of steps) {
    if (kind === 'down') a.onDown(p(dx, dy, true));
    if (kind === 'move') a.onMove(p(dx, dy, true));
    if (kind === 'up') a.onUp(p(dx, dy, false));
  }
}, steps);
const shotTurn = await page.evaluate(() => window.__WORMS__.scene.getScene('Game').turn.turnNumber);
await page.waitForFunction((n) => {
  const s = window.__WORMS__.scene.getScene('Game');
  return s.turn.turnNumber > n && s.canPlayerAct() && s.turn.currentTeam === 0;
}, shotTurn, { timeout: 90000 });
await padGesture([['down', 0, 0], ['move', 30, 40], ['move', 5, 4], ['up', 5, 4]]);
await page.waitForTimeout(200);
const padCancel = await turnState();
await padGesture([['down', 0, 0], ['move', 50, 30], ['move', 100, 60], ['up', 100, 60]]);
await page.waitForTimeout(200);
check('рычаг: оттянул и вернул в центр — отмена, быстрый оттяг — выстрел',
  padCancel === 'aim' && await turnState() !== 'aim', padCancel);

// --- лента оружия сверху и отмена выстрела на «✕» ---
const shotTurn2 = await page.evaluate(() => window.__WORMS__.scene.getScene('Game').turn.turnNumber);
await page.waitForFunction((n) => {
  const s = window.__WORMS__.scene.getScene('Game');
  return s.turn.turnNumber > n && s.canPlayerAct() && s.turn.currentTeam === 0;
}, shotTurn2, { timeout: 90000 });
const strip = await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  s.hud.update();
  const before = s.turn.weaponIndex;
  const chip = s.hud.strip.chips.find((c) => c.index != null && c.index !== before);
  chip?.zone.emit('pointerdown');
  return { shown: s.hud.strip.shown, chips: s.hud.strip.chips.filter((c) => c.index != null).length,
    switched: chip ? s.turn.weaponIndex === chip.index : false, noPlate: !s.hud.slot };
});
check('лента оружия: видна в свой ход, тап по кружку — оружие в руках, нижней плашки нет',
  strip.shown && strip.chips >= 3 && strip.switched && strip.noPlate, JSON.stringify(strip));
const toCancel = await page.evaluate(() => {
  const h = window.__WORMS__.scene.getScene('Game').hud;
  return [h.padCancel.x - h.slingPad.x, h.padCancel.y - h.slingPad.y];
});
await padGesture([['down', 0, 0], ['move', 40, 50], ['move', toCancel[0] / 2, toCancel[1] / 2], ['move', toCancel[0], toCancel[1]], ['up', toCancel[0], toCancel[1]]]);
await page.waitForTimeout(200);
const xState = await turnState();
check('рычаг: дотянул до «✕» и отпустил — выстрела нет', xState === 'aim', `${xState} · ${await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  return JSON.stringify({ weapon: s.turn.weapon?.id, turn: s.turn.turnNumber, team: s.turn.currentTeam, tl: Math.round(s.turn.timeLeft),
    projectiles: s.projectiles.length });
})} · до «✕» ${toCancel.join(',')}`);

// --- испытания: все собираются, звёзды и монеты за победу ---
const challengeIds = await page.evaluate(async () => (await import('/src/campaign/challenges.js')).CHALLENGES.map((c) => c.id));
const broken = [];
for (const id of challengeIds) {
  await page.evaluate(async (id) => {
    const { challengeMatch } = await import('/src/core/match.js');
    window.__WORMS__.scene.getScene('Game').registry.set('match', challengeMatch(id));
    window.__WORMS__.scene.getScene('Game').registry.set('seed', challengeMatch(id).seed);
    window.__WORMS__.scene.getScene('Game').scene.restart();
  }, id);
  await gameReady();
  const ok = await page.evaluate(async () => {
    const { CFG } = await import('/src/config.js');
    const s = window.__WORMS__.scene.getScene('Game');
    return s.shape.id === 'tower' && s.turn.currentTeam === 0
      && s.worms.every((w) => w.grounded && w.y < CFG.DROWN_Y - 60);
  });
  if (!ok) broken.push(id);
}
check('все испытания собираются: башня, бойцы на этажах, первый ход за игроком', broken.length === 0, broken.join(','));

await page.evaluate(async () => {
  localStorage.removeItem('worms.challenges.v1');
  const { challengeMatch } = await import('/src/core/match.js');
  const g = window.__WORMS__.scene.getScene('Game');
  g.registry.set('match', challengeMatch('first'));
  g.registry.set('seed', challengeMatch('first').seed);
  g.scene.restart();
});
await gameReady();
const coins0 = await page.evaluate(() => JSON.parse(localStorage.getItem('worms.daily.v1') ?? '{}').coins ?? 0);
await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  s.hud.setHelp(false);
  const foe = s.worms.find((w) => w.team === 1);
  s.explode(foe.x, foe.centerY, { radius: 30, damageRadius: 60, damage: 150, knockback: 50 });
});
await page.waitForFunction(() => window.__WORMS__.scene.getScene('Game').overButtons?.menu, null, { timeout: 30000 });
const ch = await page.evaluate(() => ({
  stars: JSON.parse(localStorage.getItem('worms.challenges.v1') ?? '{}').first,
  coins: JSON.parse(localStorage.getItem('worms.daily.v1') ?? '{}').coins ?? 0,
}));
check('испытание за один ход без потерь — три звезды и монеты за них',
  ch.stars === 3 && ch.coins - coins0 >= 120, `звёзд ${ch.stars}, монет +${ch.coins - coins0}`);
const nextBtn = await page.evaluate(() => Boolean(window.__WORMS__.scene.getScene('Game').overButtons?.next));
check('после пройденного испытания на итоге есть «Дальше»', nextBtn);
// Опыт: за бой, победу и новые звёзды — сохранён, второй уровень взят, подарок выдан
const lv = await page.evaluate(() => ({
  saved: JSON.parse(localStorage.getItem('worms.level.v1') ?? '{}'),
  gain: window.__WORMS__.scene.getScene('Game').xpGain,
}));
check('бой приносит опыт, уровень и подарок за него сохранены',
  lv.gain?.xp >= 70 && lv.saved.xp >= lv.gain.xp && lv.saved.rewarded >= 2 && lv.gain.after.level >= 2,
  JSON.stringify(lv));

// Голоса: фразы подгрузились после первого касания, итог боя сказан вслух
const vo = await page.evaluate(async () => {
  const { voice } = await import('./src/audio/Voice.js');
  const { sfx } = await import('./src/audio/Sfx.js');
  await voice.load();
  return { n: voice.buffers.size, last: voice.last ?? null, ctx: sfx.state, muted: sfx.muted };
});
check('голоса смайликов загружены, победа сказана голосом',
  vo.n === 10 && (vo.last === 'win' || vo.ctx !== 'running' || vo.muted), JSON.stringify(vo));

// --- кампания «Подъём»: все бои собираются, Великан ходит и падает ---
const upIds = await page.evaluate(async () => (await import('/src/campaign/ascent.js')).ASCENT.map((m) => m.id));
const upBroken = [];
const edges = {};
for (const id of upIds) {
  await page.evaluate(async (id) => {
    const { ascentMatch } = await import('/src/core/match.js');
    const g = window.__WORMS__.scene.getScene('Game');
    g.registry.set('match', ascentMatch(id));
    g.registry.set('seed', ascentMatch(id).seed);
    g.scene.restart();
  }, id);
  await gameReady();
  const ok = await page.evaluate(async (id) => {
    const { ASCENT_BY_ID } = await import('/src/campaign/ascent.js');
    const { CFG } = await import('/src/config.js');
    const m = ASCENT_BY_ID[id];
    const s = window.__WORMS__.scene.getScene('Game');
    const want = Object.values(m.monsters ?? {}).reduce((a, n) => a + n, 0) + (m.boss ? 1 : 0);
    // Край башни: стена камнем (видна и держит) или обрыв — по месту
    const t = s.terrain, mid = Math.round(t.height * 0.4);
    window.__edge = { variant: s.variant.id, wall: t.solidAt(4, mid) && t.solidAt(t.width - 5, mid) };
    return s.shape.id === 'tower' && s.turn.currentTeam === 0 && s.monsters.length === want
      && s.worms.every((w) => w.grounded && w.y < CFG.DROWN_Y - 60)
      && s.monsters.every((x) => x.y < CFG.DROWN_Y - 60);
  }, id);
  if (!ok) upBroken.push(id);
  const e = await page.evaluate(() => window.__edge);
  edges[e.variant] = edges[e.variant] ?? e.wall;
}
check(`«Подъём»: все ${upIds.length} боёв собираются, монстры на этажах`, upIds.length === 20 && upBroken.length === 0, upBroken.join(','));
check('края башни: на Леднике и в Жерле стены, у подножия и в космосе — обрыв',
  edges.ice && edges.lava && edges.classic === false && edges.space === false, JSON.stringify(edges));

// Оружие у каждой команды своё: соперник сменил — у тебя на твоём ходу прежнее
const weap = await page.evaluate(async () => {
  const { WEAPONS } = await import('/src/weapons/index.js');
  const s = window.__WORMS__.scene.getScene('Game');
  const t = s.turn;
  const gi = WEAPONS.findIndex((w) => w.id === 'grenade');
  t.ammo[0][gi] = 5; t.ammo[1][gi] = 5;
  t.currentTeam = 0; t.setWeaponIndex(gi);
  t.currentTeam = 1; t.setWeaponIndex(0);
  t._activate(1, true);                       // обычная очередь: снова команда 0
  const local = t.currentTeam === 0 ? t.weaponIndex === gi : null;
  t.currentTeam = 1; t.setWeaponIndex(0);
  const w0 = s.worms.findIndex((w) => w.alive && w.team === 0);
  t.forceTurn({ turn: t.turnNumber + 1, team: 0, worm: w0, weapon: 0 });  // очередь по сети
  const net = t.weaponIndex === gi;
  return { local, net };
});
check('оружие у каждой команды своё: ход соперника не меняет твоё (и по сети)', weap.local === true && weap.net === true, JSON.stringify(weap));

// Невидимых стен нет: за краем — падение; висящего шаг отцепляет; стик ведёт бойца
const moves = await page.evaluate(async () => {
  const { CFG } = await import('/src/config.js');
  const s = window.__WORMS__.scene.getScene('Game');
  const w = s.worms.find((x) => x.alive);
  const keep = { x: w.x, y: w.y, hang: w.hang, grounded: w.grounded, vx: w.vx, vy: w.vy };
  w.x = -40; w.y = 200; w.grounded = false; w.vx = -50; w.vy = 0; w.hang = null;
  for (let i = 0; i < 10; i++) w.update(1 / 60);
  const out = w.x < -20 && w.y > 200;
  w.x = keep.x; w.y = keep.y; w.grounded = false; w.vx = 0; w.vy = 0; w.hang = 'ceil';
  w.walk(1, 1 / 60);
  const dropped = w.hang === null && !w.grounded && w.facing === 1;
  Object.assign(w, keep);
  // Стик: палец вправо — идёт вправо, рывок вверх — прыжок
  const h = s.hud, st = h.stick;
  st.id = 9; st.ax = st.cx; st.ay = st.cy;
  const fl = CFG.FRAME.left, ft = CFG.FRAME.top;
  h._stickMove({ id: 9, x: st.cx + 60 + fl, y: st.cy + ft });
  const walk = s.moveInput.right && !s.moveInput.left && s.moveInput.walkScale > 0.5;
  h._stickMove({ id: 9, x: st.cx + 60 + fl, y: st.cy - st.R + ft });
  const jump = s.moveInput.jumpQueued === true;
  h._stickUp({ id: 9 });
  const stop = !s.moveInput.right && s.moveInput.walkScale === 1;
  s.moveInput.jumpQueued = false;
  return { out, dropped, walk, jump, stop };
});
check('за краем без стены — падение; висящего шаг отцепляет; стик: вбок — идёт, вверх — прыжок, отпустил — стоит',
  Object.values(moves).every(Boolean), JSON.stringify(moves));

// События мест: порыв метели толкает бойцов, извержение роняет лавовые бомбы
const envEvent = async (id) => {
  await page.evaluate(async (id) => {
    const { ascentMatch } = await import('/src/core/match.js');
    const g = window.__WORMS__.scene.getScene('Game');
    g.registry.set('match', ascentMatch(id));
    g.registry.set('seed', ascentMatch(id).seed);
    g.scene.restart();
  }, id);
  await gameReady();
  return page.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    s.hud.setHelp(false);
    const before = s.worms.map((w) => w.x);
    let turn = 0;
    for (let t = 2; t <= 40 && !turn; t++) if (s.affixes.run(t)) turn = t;
    return { turn, before };
  });
};
const gust = await envEvent('up-6');
await page.waitForTimeout(1500);
const moved = await page.evaluate((before) => window.__WORMS__.scene.getScene('Game').worms
  .filter((w, i) => Math.abs(w.x - before[i]) > 6).length, gust.before);
check('Ледник: порыв метели сдвигает бойцов по ветру', gust.turn > 0 && moved >= 2, `ход ${gust.turn}, сдвинуто ${moved}`);
const erupt = await envEvent('up-11');
const bombs = await page.waitForFunction(() => window.__WORMS__.scene.getScene('Game').projectiles
  .filter((p) => p.weapon.id === 'fireball').length, null, { timeout: 5000 }).then((h) => h.jsonValue()).catch(() => 0);
check('Жерло: извержение — с неба падают лавовые бомбы', erupt.turn > 0 && bombs >= 1, `ход ${erupt.turn}, бомб ${bombs}`);
// Жерло под ногами: трещина под бойцом, через круг ходов — извержение
const vent = await envEvent('up-12');
const ventFire = await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  const t = s.affixes.timers.find((x) => x.kind === 'vent');
  if (!t) return null;
  const hp = s.worms.reduce((a, w) => a + w.health, 0);
  s.affixes.run(100); s.affixes.run(101);   // две фазы — круг ходов
  return { left: s.affixes.timers.filter((x) => x.kind === 'vent').length, hpBefore: hp };
});
await page.waitForTimeout(700);
const ventHp = await page.evaluate(() => window.__WORMS__.scene.getScene('Game').worms.reduce((a, w) => a + w.health, 0));
check('жерло под ногами: трещина под бойцом, через круг ходов извергается и ранит',
  vent.turn > 0 && ventFire && ventHp < ventFire.hpBefore, JSON.stringify({ turn: vent.turn, ...ventFire, ventHp }));
// Сосульки: растут под потолком над бойцами и через круг падают
const ice = await envEvent('up-7');
const fell = await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  const n = s.affixes.timers.filter((x) => x.kind === 'icicle').length;
  s.affixes.run(100); s.affixes.run(101);
  return { n, falling: s.projectiles.filter((p) => p.weapon.id === 'icicle').length };
});
// Гроза: туча над вершиной, через круг молния выбивает кусок вершины
const storm = await envEvent('up-2');
const struck = await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  const peak = s.affixes._peak();
  s.affixes.run(100); s.affixes.run(101);
  return { x: peak.x, before: peak.y, after: s.terrain.surfaceYAt(peak.x, 0) };
});
check('гроза: молния бьёт в самую высокую точку и выбивает кусок',
  storm.turn > 0 && struck.after > struck.before + 10, JSON.stringify({ turn: storm.turn, ...struck }));
// Скачок гравитации: на ход тяжесть слабее, потом возвращается (up-18: у up-17 его сняли по кривой сложности)
const grav = await page.evaluate(async () => {
  const { ascentMatch } = await import('/src/core/match.js');
  const g = window.__WORMS__.scene.getScene('Game');
  g.registry.set('match', ascentMatch('up-18'));
  g.registry.set('seed', ascentMatch('up-18').seed);
  g.scene.restart();
});
await gameReady();
const gv = await page.evaluate(async () => {
  const { CFG } = await import('/src/config.js');
  const s = window.__WORMS__.scene.getScene('Game');
  const base = CFG.GRAVITY;
  let low = null;
  for (let t = 4; t <= 40 && low === null; t += 3) { s.affixes.run(t); if (CFG.GRAVITY < base) low = CFG.GRAVITY; }
  s.affixes.run(200);
  return { base, low, back: CFG.GRAVITY };
});
check('скачок гравитации: на ход тяжесть вдвое слабее, потом возвращается',
  gv.low && Math.abs(gv.low - gv.base / 2) < 1 && gv.back === gv.base, JSON.stringify(gv));
check('сосульки: растут над бойцами и через круг падают', ice.turn > 0 && fell.n > 0 && fell.falling === fell.n, JSON.stringify({ turn: ice.turn, ...fell }));

// Башня дня: одна и та же башня от даты, бойцы и монстры на этажах
await page.evaluate(async () => {
  const { dailyMatch } = await import('/src/core/match.js');
  const g = window.__WORMS__.scene.getScene('Game');
  g.registry.set('match', dailyMatch('2026-11-18'));
  g.registry.set('seed', dailyMatch('2026-11-18').seed);
  g.scene.restart();
});
await gameReady();
const daily = await page.evaluate(async () => {
  const { dailySeed } = await import('/src/core/match.js');
  const s = window.__WORMS__.scene.getScene('Game');
  return { mode: s.match.mode, seed: s.seed === dailySeed('2026-11-18'), shape: s.shape.id, monsters: s.monsters.length, bots: s.match.teams[1].level };
});
check('башня дня собирается: зерно от даты, башня, 3 монстра, «Бойцы»',
  daily.mode === 'daily' && daily.seed && daily.shape === 'tower' && daily.monsters === 3 && daily.bots === 'fighter',
  JSON.stringify(daily));

// «Задачи дня»: из меню — вводная и бой; позиция задачи на своих местах,
// решение из набора решает, попытка и монеты — в сохранении, «Дальше»
await page.evaluate(() => {
  localStorage.removeItem('worms.puzzles.v1');
  window.__WORMS__.scene.getScene('Game').toMenu();
});
await menuReady();
await page.evaluate(() => window.__WORMS__.scene.getScene('Menu').showPuzzles());
const pzCards = await page.evaluate(() => ['pz-0', 'pz-1', 'pz-2'].filter((k) => window.__WORMS__.scene.getScene('Menu').buttons[k]));
await menuTap('pz-0');
await menuTap('start');
await gameReady();
const pzStart = await page.evaluate(async () => {
  const { puzzlesOfDay } = await import('/src/core/puzzles.js');
  const s = window.__WORMS__.scene.getScene('Game');
  const p = puzzlesOfDay(s.match.puzzle.day)[0];
  const placed = s.worms.every((w, i) => Math.abs(w.x - p.worms[i][1]) < 2 && w.health === p.worms[i][3]);
  return { mode: s.match.mode, id: s.match.puzzle.id === p.id, placed, wind: s.wind === p.wind, sling: s.sling, walk: s.walkPerTurn, sol: p.sol };
});
await page.waitForFunction(() => window.__WORMS__.scene.getScene('Game').canPlayerAct(), null, { timeout: 40000 });
const pzCoins0 = await page.evaluate(() => JSON.parse(localStorage.getItem('worms.daily.v1') ?? '{}').coins ?? 0);
await page.evaluate(async (sol) => {
  const { WEAPONS } = await import('/src/weapons/index.js');
  const s = window.__WORMS__.scene.getScene('Game');
  s.turn.setWeaponIndex(WEAPONS.findIndex((w) => w.id === sol.w));
  s.fireActiveWorm(sol.vx, sol.vy);
}, pzStart.sol);
await page.waitForFunction(() => window.__WORMS__.scene.getScene('Game').gameOverUi, null, { timeout: 60000 });
await page.waitForTimeout(700);
const pzEnd = await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  const st = JSON.parse(localStorage.getItem('worms.puzzles.v1') ?? '{}');
  const day = Object.values(st.days ?? {})[0] ?? [];
  return { r: s._pzResult, rec: day[0], coins: JSON.parse(localStorage.getItem('worms.daily.v1') ?? '{}').coins ?? 0, next: Boolean(s.overButtons?.next) };
});
check('задачи дня: три карточки, задача — на своих местах, без шагов и троса, рогатка',
  pzCards.length === 3 && pzStart.mode === 'puzzle' && pzStart.id && pzStart.placed && pzStart.wind && pzStart.sling && pzStart.walk === 0,
  JSON.stringify({ pzCards, ...pzStart, sol: undefined }));
check('задачи дня: решение из набора решает, попытка и монеты записаны, есть «Дальше»',
  pzEnd.r?.ok && pzEnd.r.counted && pzEnd.rec?.t === 1 && pzEnd.rec.s === 1 && pzEnd.coins > pzCoins0 && pzEnd.next,
  JSON.stringify(pzEnd));

await page.evaluate(async () => {
  localStorage.removeItem('worms.ascent.v1');
  const { ascentMatch } = await import('/src/core/match.js');
  const g = window.__WORMS__.scene.getScene('Game');
  g.registry.set('match', ascentMatch('up-5'));
  g.registry.set('seed', ascentMatch('up-5').seed);
  g.scene.restart();
});
await gameReady();
await page.waitForFunction(() => window.__WORMS__.scene.getScene('Game').canPlayerAct(), null, { timeout: 40000 });
const t0 = await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  s.hud.setHelp(false);
  s.turn.endTurn();
  return s.turn.turnNumber;
});
let rock = false;
for (let i = 0; i < 80; i++) {
  await page.waitForTimeout(200);
  const st = await page.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    return { n: s.turn.turnNumber, rock: s.projectiles.some((p) => p.weapon.id === 'rock') };
  });
  rock ||= st.rock;
  if (st.n > t0) break;
}
check('ход монстров: после хода игрока Великан кидает камень', rock);
await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  s.monsters.find((m) => m.def.boss).damage(9999);
  s.turn.endTurn();
});
const bossWin = await page.waitForFunction(() => window.__WORMS__.scene.getScene('Game').overButtons?.menu, null, { timeout: 20000 })
  .then(() => page.evaluate(() => ({
    done: JSON.parse(localStorage.getItem('worms.ascent.v1') ?? '[]'),
    next: Boolean(window.__WORMS__.scene.getScene('Game').overButtons?.next),
  }))).catch(() => null);
check('Великан повален — победа, бой пройден, есть «Дальше»',
  bossWin?.done?.includes('up-5') && bossWin.next, JSON.stringify(bossWin));

// --- «История»: победа в миссии записана, следующая открыта, «Дальше» ведёт в неё ---
await page.evaluate(async () => {
  localStorage.removeItem('worms.story.v1');
  localStorage.removeItem('worms.storystars.v1');
  const { storyMatch } = await import('/src/core/match.js');
  const g = window.__WORMS__.scene.getScene('Game');
  g.registry.set('match', storyMatch('cm-1'));
  g.registry.set('seed', storyMatch('cm-1').seed);
  g.scene.restart();
});
await gameReady();
await page.waitForFunction(() => window.__WORMS__.scene.getScene('Game').canPlayerAct(), null, { timeout: 40000 });
const storyStart = await page.evaluate(async () => {
  const s = window.__WORMS__.scene.getScene('Game');
  const { storyOpen } = await import('/src/campaign/story.js');
  const { storyDone } = await import('/src/platform/storyProgress.js');
  s.hud.setHelp(false);
  return {
    mode: s.match.mode, worms: s.worms.length, line: Boolean(s._storyLine), open2: storyOpen(storyDone(), 'cm-2'),
    wall: s.terrain.solidAt(1015, 600),
  };
});
await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  for (const w of s.worms) if (w.team !== 0) w.kill('взрыв');
  s.turn.endTurn();
});
const storyWin = await page.waitForFunction(() => window.__WORMS__.scene.getScene('Game').overButtons?.menu, null, { timeout: 20000 })
  .then(() => page.evaluate(async () => {
    const s = window.__WORMS__.scene.getScene('Game');
    const { storyOpen } = await import('/src/campaign/story.js');
    const { storyDone, storyStars } = await import('/src/platform/storyProgress.js');
    const next = s._nextAction(true);
    return { done: [...storyDone()], stars: storyStars()['cm-1'], open2: storyOpen(storyDone(), 'cm-2'), next: next?.match?.storyId, btn: Boolean(s.overButtons?.next) };
  })).catch(() => null);
check('«История»: миссия собрана (стена, расстановка, строка миссии), вторая закрыта',
  storyStart.mode === 'story' && storyStart.worms === 4 && storyStart.line && storyStart.wall && !storyStart.open2, JSON.stringify(storyStart));
check('«История»: победа записана со звёздами, вторая миссия открыта, «Дальше» ведёт в неё',
  storyWin?.done?.includes('cm-1') && storyWin.stars === 3 && storyWin.open2 && storyWin.next === 'cm-2' && storyWin.btn, JSON.stringify(storyWin));

// --- выбор прицела в меню: прежние кнопки вместо рогатки ---
await page.goto(`${BASE}${BASE.includes('?') ? '&' : '?'}aim=buttons`, { waitUntil: 'domcontentloaded' });
await menuReady();
// Сцена после перезагрузки новая: бонус серии снова не глушён и через 350 мс
// после главного перехватил бы тап по «Играть» (как в начале, см. выше)
await page.evaluate(() => { window.__WORMS__.scene.getScene('Menu').streakShown = true; });
// Выбор прицела — экран «Прицел» (из профиля): три схемы, отмечена текущая
await openSection('showAim');
const pillLabel = await page.evaluate(() => Boolean(window.__WORMS__.scene.getScene('Menu').buttons['aim-buttons']));
await openSection('showRoot');
await menuTap('play');
await gameReady();
await page.waitForFunction(() => window.__WORMS__.scene.getScene('Game').canPlayerAct(), null, { timeout: 40000 });
const btnHud = await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  s.hud.setHelp(false);
  return { slingAim: s.slingAim, fire: Boolean(s.hud.buttons.fire), up: Boolean(s.hud.buttons.aimUp), turn: s.turn.turnNumber };
});
await page.evaluate(() => { window.__WORMS__.scene.getScene('Game').moveInput.fire = true; });
await page.waitForTimeout(600);
await page.evaluate(() => { window.__WORMS__.scene.getScene('Game').moveInput.fire = false; });
const fired = await page.waitForFunction(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  return s.turn.state !== 'aim' || s.projectiles.length > 0;
}, null, { timeout: 5000 }).then(() => true).catch(() => false);
check('прицел «кнопки»: на башне ▲▼ и «Огонь», удержание и отпускание — выстрел',
  pillLabel && !btnHud.slingAim && btnHud.fire && btnHud.up && fired, JSON.stringify({ pillLabel, ...btnHud, fired }));

// --- новичок: первая «Играть» — обучение, после него «В бой!» с «Новичком» ---
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await advancedMenu(ctx);
  const p2 = await ctx.newPage();
  p2.on('pageerror', (e) => errors.push(`pageerror(новичок): ${e.message}`));
  await p2.addInitScript(() => {
    // Бонус серии закрывает меню окном — для теста он уже забран
    const d = new Date();
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (!localStorage.getItem('worms.daily.v1')) localStorage.setItem('worms.daily.v1', JSON.stringify({ streak: 1, streakDay: k }));
  });
  await p2.goto(BASE, { waitUntil: 'domcontentloaded' });
  await p2.waitForFunction(() => window.__WORMS__?.scene.getScene('Menu')?.buttons?.play, null, { timeout: 40000 });
  const tapIn = async (scene, key, from = 'buttons') => {
    const r = await p2.evaluate(([sc, k, f]) => {
      const g = window.__WORMS__; const c = g.canvas.getBoundingClientRect();
      const b = g.scene.getScene(sc)[f][k];
      return { x: c.left + (b.x * c.width) / g.scale.width, y: c.top + (b.y * c.height) / g.scale.height };
    }, [scene, key, from]);
    await p2.mouse.click(r.x, r.y);
  };
  await tapIn('Menu', 'play');
  await p2.waitForFunction(() => window.__WORMS__.scene.getScene('Game')?.turn?.activeWorm, null, { timeout: 40000 });
  const tut = await p2.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    return { mode: s.match.mode, id: s.match.challengeId, tutorial: Boolean(s.match.tutorial) };
  });
  check('новичок: первая «Играть» — обучение «Первый выстрел»',
    tut.mode === 'challenge' && tut.id === 'first' && tut.tutorial, JSON.stringify(tut));
  await p2.waitForFunction(() => window.__WORMS__.scene.getScene('Game').canPlayerAct(), null, { timeout: 40000 });
  // Три коротких урока: 1) выстрел базукой с жестом и карточка «Дальше»,
  // 2) ходьба к флажку и прыжок (рычаг заперт), 3) смена оружия и «добей»
  const nextLesson = async (n) => {
    await p2.waitForFunction(() => window.__WORMS__.scene.getScene('Game').coach?.card, null, { timeout: 60000 });
    const at = await p2.evaluate(() => {
      const g = window.__WORMS__; const c = g.canvas.getBoundingClientRect();
      const b = g.scene.getScene('Game').coach.card;
      return { x: c.left + (b.x * c.width) / g.scale.width, y: c.top + (b.y * c.height) / g.scale.height };
    });
    await p2.waitForTimeout(300);
    await p2.touchscreen.tap(at.x, at.y);
    await p2.waitForFunction((k) => {
      const s = window.__WORMS__.scene.getScene('Game');
      return s.match?.lesson === k && s.coach?.lesson === k && s.canPlayerAct();
    }, n, { timeout: 40000 });
  };
  const l1 = await p2.evaluate(async () => {
    const s = window.__WORMS__.scene.getScene('Game');
    const c = s.coach;
    if (!c) return { coach: false };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const seen = [c.current.id];
    const lockedFirst = c.lockShot;
    await wait(400);
    const weapon = s.turn.weapon.id;
    const gesture = Boolean(c.aimSolution);
    const me = s.turn.activeWorm;
    const foe = s.worms.find((w) => w.team !== me.team);
    s.fireActiveWorm(Math.sign(foe.x - me.x) * 160, -260);
    seen.push(c.current?.id);
    return { coach: true, lesson: c.lesson, seen, weapon, gesture, lockedFirst, lockedBoom: c.lockShot };
  });
  check('урок 1: выстрел базукой с жестом, потом смотрим взрыв (рычаг заперт)',
    l1.coach && l1.lesson === 1 && l1.seen.join() === 'shoot,boom' && l1.weapon === 'bazooka' && l1.gesture
      && l1.lockedFirst === false && l1.lockedBoom === true, JSON.stringify(l1));
  await nextLesson(2);
  const l2 = await p2.evaluate(async () => {
    const s = window.__WORMS__.scene.getScene('Game');
    const c = s.coach;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await wait(600);
    const seen = [c.current?.id];
    const locked = c.lockShot;
    const dir = Math.sign(c.flag?.x - s.turn.activeWorm.x) || 1;
    for (let i = 0; i < 80 && c.current?.id === 'walk'; i++) { s.moveInput[dir > 0 ? 'right' : 'left'] = true; await wait(50); }
    s.moveInput.left = s.moveInput.right = false;
    seen.push(c.current?.id);
    await wait(500);
    for (let i = 0; i < 40 && c.current?.id === 'jump'; i++) { s.moveInput.jumpQueued = true; await wait(50); }
    return { seen, locked, done: !c.current, time: s.turn.timeLeft, saved: JSON.parse(localStorage.getItem('worms.onboard.v1') ?? '{}').lesson };
  });
  check('урок 2: ходьба к флажку → прыжок, рычаг заперт, ход не сгорает, урок 3 запомнен',
    l2.seen.join() === 'walk,jump' && l2.locked === true && l2.done && l2.time > 5 && l2.saved === 3, JSON.stringify(l2));
  await nextLesson(3);
  const l3 = await p2.evaluate(async () => {
    const s = window.__WORMS__.scene.getScene('Game');
    const c = s.coach;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await wait(600);
    const seen = [c.current?.id];
    const locked = c.lockShot;
    s.turn.setWeaponIndex(s.turn.weaponIndex === 1 ? 2 : 1);
    await wait(300);
    seen.push(c.current?.id);
    return { seen, locked, lockedAfter: c.lockShot, weapon: s.turn.weapon.id };
  });
  check('урок 3: сменить оружие → добей, рычаг открыт на добивании, оружие не возвращается к базуке',
    l3.seen.join() === 'pick,finish' && l3.locked === true && l3.lockedAfter === false && l3.weapon !== 'bazooka', JSON.stringify(l3));
  await p2.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    s.hud.setHelp(false);
    const foe = s.worms.find((w) => w.team === 1);
    s.explode(foe.x, foe.centerY, { radius: 30, damageRadius: 60, damage: 150, knockback: 50 });
  });
  await p2.waitForFunction(() => window.__WORMS__.scene.getScene('Game').overButtons?.next, null, { timeout: 30000 });
  await p2.waitForTimeout(300);
  await tapIn('Game', 'next', 'overButtons');
  await p2.waitForFunction(() => window.__WORMS__.scene.getScene('Game')?.match?.mode === 'quick'
    && window.__WORMS__.scene.getScene('Game').turn?.activeWorm, null, { timeout: 40000 });
  const after = await p2.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    return { level: s.match.teams[1].level, shape: s.shape.id };
  });
  check('после обучения «В бой!» — башня против «Новичка»',
    after.level === 'rookie' && after.shape === 'tower', JSON.stringify(after));
  await ctx.close();
}

check('нет ошибок в консоли', errors.length === 0, errors.slice(0, 5).join(' | '));

await browser.close();
console.log(failures.length
  ? `\nПРОВАЛЕНО: ${failures.length} — ${failures.join(', ')}`
  : '\nпроверки одиночной игры пройдены');
process.exit(failures.length ? 1 : 0);
