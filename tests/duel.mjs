/**
 * Дуэль по переписке в двух браузерах: сходятся ли партии.
 *
 *   node tests/duel.mjs     (свой сервер в процессе; или node tests/run.mjs duel)
 *
 * Главный риск дуэли — что у двух игроков получатся разные партии: каждый
 * собирает её у себя с зерна по истории ходов с сервера. Здесь двое (два
 * отдельных браузера, вход по подписи Telegram, как у игроков) по очереди
 * открывают дуэль по кнопке бота (?duel=ID), смотрят повтор хода соперника,
 * ходят сами — шагают и стреляют — и ход уходит на сервер. Один ход
 * пропущен по сроку. Проверяется:
 *   • свёртка итога каждого хода у того, кто его восстановил, та же, что у
 *     того, кто ходил (и сервер это подтверждает — seen_hash);
 *   • в конце оба браузера собирают всю дуэль заново — свёртки по ходам
 *     совпадают ход в ход;
 *   • партия не пустая: земля изрыта, здоровье убавилось;
 *   • ждущий видит ход соперника сам, без перезахода (опрос сервера);
 *   • правила 6: карта «Островки», старт на земле; первая гибель поднимает
 *     воду со следующего хода — у обоих одинаково (floodDeath);
 *   • срок хода: Аня выбрала «1 час» на «Кого вызвать» — вызов из топа друзей
 *     уходит с ним, а реванш с экрана итога — с тем же сроком.
 *   • правила 7: арсенал из восьми; ходы новым оружием (перчик — огонь в
 *     снимке, пузырь, вихрь) сходятся по свёртке и в повторе.
 *
 *   • правила 8: аффикс боя от зерна; AFFIX=id node tests/run.mjs duel —
 *     с этим аффиксом у обоих (острова, метеориты…), AFFIX=none — без.
 *
 * Сервер и поддельный Telegram — в этом же процессе, на одном порту
 * (DUEL_PORT, по умолчанию любой свободный).
 */
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { checker, launchOptions } from './browser.mjs';
import { openDb } from '../server/db.mjs';
import { createApp } from '../server/index.mjs';
import { signInitData } from '../server/lib/telegram.js';

const { check, failures } = checker();

const BOT = '515151:duel-test-token';
const tgCalls = [];
const db = openDb(':memory:');
let app = null;
// Поддельный Telegram — на том же порту, что и игра: /bot<токен>/<метод>
const server = createServer((req, res) => {
  if (!req.url.startsWith('/bot')) return app(req, res);
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    tgCalls.push({ method: req.url.split('/').pop(), params: body ? JSON.parse(body) : {} });
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, result: { message_id: 1 } }));
  });
  return undefined;
});
await new Promise((r) => server.listen(Number(process.env.DUEL_PORT) || 0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
app = createApp({
  db, botToken: BOT, staticDir: process.cwd(), publicUrl: 'https://example.test/worms',
  telegramApiBase: base, log: { warn() {}, log() {}, error: console.error },
});

const errors = [];
const diverged = [];
const browsers = [await chromium.launch(launchOptions()), await chromium.launch(launchOptions())];
const USERS = [{ id: 811, first_name: 'Аня' }, { id: 812, first_name: 'Боря' }];

/** Страница «в Telegram» у игрока i: подписанный initData, телефон в портрете. */
async function open(i, query = '') {
  const page = await browsers[i].newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  page.on('pageerror', (e) => errors.push(`[${i}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error' && !t.includes('Failed to load resource')) errors.push(`[${i}] ${t}`);
    if (t.startsWith('[duel]')) diverged.push(`[${i}] ${t}`);
  });
  await page.route('**/telegram-web-app.js', (r) => r.abort());
  const user = USERS[i];
  const initData = await signInitData({ query_id: 'q', user, auth_date: String(Math.floor(Date.now() / 1000)) }, BOT);
  await page.addInitScript(({ initData, user }) => {
    globalThis.Telegram = { WebApp: {
      version: '8.0', platform: 'ios', initData, initDataUnsafe: { user },
      safeAreaInset: {}, contentSafeAreaInset: {}, isVersionAtLeast: () => true,
      ready() {}, expand() {}, requestFullscreen() {}, lockOrientation() {}, unlockOrientation() {},
      disableVerticalSwipes() {}, setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {},
      onEvent() {}, offEvent() {}, checkHomeScreenStatus(cb) { cb('missed'); }, addToHomeScreen() {},
      HapticFeedback: { impactOccurred() {}, notificationOccurred() {}, selectionChanged() {} },
      CloudStorage: { getItem(k, cb) { cb(null, ''); }, setItem(k, v, cb) { cb?.(null, true); } },
    } };
  }, { initData, user });
  // AFFIX=id (или none) — зафиксировать аффикс боя (core/battleAffix.js) у обоих
  const affix = process.env.AFFIX ? `affix=${process.env.AFFIX}` : '';
  const q = affix ? (query ? `${query}&${affix}` : `?${affix}`) : query;
  await page.goto(`${base}/${q}`, { waitUntil: 'domcontentloaded' });
  return page;
}

const phase = (p) => p.evaluate(() => window.__WORMS__?.scene.getScene('Game')?.net?.phase ?? null);
// Таймауты с запасом: машина с тестами бывает загружена, и кадров тогда мало
const waitPhase = (p, want, timeout = 180000) => p.waitForFunction((w) => {
  const s = window.__WORMS__?.scene.getScene('Game');
  return s?.sys.isActive() && w.includes(s.net?.phase);
}, want, { timeout }).catch(async (e) => {
  // Не дождались — что на экране и в консоли, чтобы было с чего начать
  const at = await p.evaluate(() => {
    const g = window.__WORMS__?.scene;
    const s = g?.getScene('Game');
    return { menu: g?.isActive('Menu'), game: g?.isActive('Game'), phase: s?.net?.phase, turn: s?.turn?.state,
      n: s?.turn?.turnNumber, team: s?.turn?.currentTeam, dead: s?.net?.dead, now: s?.time?.now, rep: s?.replaying,
      proj: s?.projectiles?.length, rt: s?.turn?.resolveTimer, settled: s?.worms?.map((w) => w.settled),
      cmds: s?.net?.duel?.turns?.map((t) => t.cmds?.map((c) => c.k).join('')), fps: s?.game?.loop?.actualFps };
  }).catch(() => null);
  console.log('  не дождались фазы', want, JSON.stringify(at), errors.slice(-5).join(' | '));
  throw e;
});

/**
 * Свой ход: шаг к сопернику и прицельный выстрел — траектория подбирается
 * тем же просчётом полёта, что у бота (ai/ballistics.js): нужен настоящий
 * урон, иначе сверять было бы нечего. Ждём, пока ход уйдёт.
 */
/**
 * Ход ушёл на сервер. Последний ход партии ставит фазу 'over' раньше, чем
 * сервер его принял: закрой страницу сразу — ход доедет только со
 * следующим заходом, и уже открытая другая страница пересоберёт партию
 * посреди проверок. Поэтому после 'over' ещё ждём приёма (своего хода
 * могло и не быть — тогда недолго).
 */
async function waitSent(p) {
  await p.waitForFunction(() => { const n = window.__WORMS__.scene.getScene('Game').net; return n.uploaded || n.phase === 'over'; },
    null, { timeout: 240000 });
  await p.waitForFunction(() => window.__WORMS__.scene.getScene('Game').net.uploaded, null, { timeout: 15000 }).catch(() => {});
}

/**
 * Что видел ходивший: цифры урона (где и сколько) и места бойцов в миг
 * выстрела — их же обязан показать повтор у соперника (moverLog по ходу).
 */
const moverLog = new Map();
const spyMover = (p) => p.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  window.__mv = { dmg: [], shot: null };
  const f = s.fx.damageNumber.bind(s.fx);
  s.fx.damageNumber = (x, y, n) => { window.__mv.dmg.push([Math.round(x), Math.round(y), n]); return f(x, y, n); };
  s.onShot = () => { window.__mv.shot ??= s.worms.map((w) => [Math.round(w.x), Math.round(w.y)]); };
});

async function playTurn(p, k, { kill = false, weapon = null } = {}) {
  // Ход мог кончиться сам: на «Островках» вода, поднявшись в начале хода,
  // топит бойца на нижней земле — тогда ход уходит без нас
  await p.waitForFunction(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    return s.canPlayerAct() || s.net.uploaded || s.net.phase === 'over';
  }, null, { timeout: 120000 });
  if (!(await p.evaluate(() => window.__WORMS__.scene.getScene('Game').canPlayerAct()))) {
    await waitSent(p);
    return;
  }
  await spyMover(p);
  await p.evaluate((kill) => {
    const s = window.__WORMS__.scene.getScene('Game');
    s.hud.setHelp?.(false);
    const w = s.turn.activeWorm;
    if (kill) {
      // Сбить одного и не стрелять: партия должна дожить до следующего хода,
      // где вода пойдёт вверх (иначе выстрел мог добить и второго)
      s.worms.find((o) => o.alive && o.team !== w.team)?.kill('тест');
      if (s.turn.state === 'aim') s.turn.endTurn();
      return;
    }
    const e = s.worms.find((o) => o.alive && o.team !== w.team);
    s.moveInput[e && e.x < w.x ? 'left' : 'right'] = true;
  }, kill);
  if (kill) {
    await waitSent(p);
    await p.waitForTimeout(300);
    return;
  }
  await p.waitForTimeout(600);
  await p.evaluate(async ([k, weapon]) => {
    const { simulateShot, muzzle } = await import('/src/ai/ballistics.js');
    const s = window.__WORMS__.scene.getScene('Game');
    s.moveInput.left = false; s.moveInput.right = false;
    const w = s.turn.activeWorm;
    // Новое оружие (COMPAT 5): патрон даём сами — снимок хода перенесёт и его
    if (weapon) {
      const { WEAPONS } = await import('/src/weapons/index.js');
      const i = WEAPONS.findIndex((x) => x.id === weapon);
      s.turn.ammo[s.turn.currentTeam][i] = Math.max(1, s.turn.ammo[s.turn.currentTeam][i] ?? 0);
      s.turn.setWeaponIndex(i);
    }
    const foes = s.worms.filter((o) => o.alive && o.team !== w.team);
    // Тактика разводит команды по башне — за ход не дойти. Проверка здесь
    // про историю и сверку, а не про дальность: ставим стрелка поближе
    // (и у соперника это же место придёт снимком и записью хода)
    const near = s.terrain.standSpots()
      .map((q) => ({ q, d: Math.min(...foes.map((f) => Math.hypot(f.x - q.x, f.y - q.y))) }))
      .filter((o) => o.d > 180 && o.d < 380 && w.bodyClear(o.q.x, o.q.y))
      .sort((a, b) => a.d - b.d)[0];
    if (near) { w.x = near.q.x; w.y = near.q.y; w.vx = 0; w.vy = 0; w.snapToGround(); w.fallStartY = w.y; }
    let best = null;
    // Сетка мелкая: на грубой (5° и 50 px/с) все выстрелы партии могли
    // лечь в шаге от радиуса взрыва, и сверять было нечего
    for (let a = -176; a <= -4; a += 2) {
      for (let v = 250; v <= 975; v += 25) {
        const dx = Math.cos(a * Math.PI / 180), dy = Math.sin(a * Math.PI / 180);
        const m = muzzle(s, w, dx, dy);
        const r = simulateShot(s, m.x, m.y, dx * v, dy * v, s.turn.weapon, w);
        const d = Math.min(...foes.map((f) => Math.hypot(f.x - r.x, f.centerY - r.y)))
          + (r.kind === 'worm' ? -100 : 0) + (r.kind === 'water' || r.kind === 'out' ? 1000 : 0);
        if (!best || d < best.d) best = { d, vx: dx * v, vy: dy * v };
      }
    }
    // Нечего подобрать (оружие без полёта) — просто в сторону соперника
    if (!best) best = { vx: (k % 2 ? 1 : -1) * 400, vy: -340 };
    s.fireActiveWorm(best.vx, best.vy);
  }, [k, weapon]);
  await waitSent(p);
  moverLog.set(k, await p.evaluate(() => window.__mv));
  await p.waitForTimeout(300);
}

const checksOf = (p) => p.evaluate(() => window.__WORMS__.scene.getScene('Game').net.checks.map((c) => ({ ...c })));

// --- друзья: Боря пришёл по ссылке Ани ---
const pages = [await open(0), null];
await pages[0].waitForFunction(() => JSON.parse(localStorage.getItem('worms.player.v1') ?? 'null')?.account === true, null, { timeout: 30000 });
{
  const initData = await signInitData({ query_id: 'q', user: USERS[1], start_param: 'ref_811', auth_date: String(Math.floor(Date.now() / 1000)) }, BOT);
  await fetch(`${base}/api/telegram`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ initData }) });
}

// --- Аня вызывает Борю из топа друзей: позвала и ушла, первым ходит Боря ---
const A = pages[0];
await A.waitForFunction(() => window.__WORMS__?.scene.isActive('Menu'), null, { timeout: 30000 });
await A.evaluate(() => {
  const m = window.__WORMS__.scene.getScene('Menu');
  m.topFrom = 'tab';
  m.showTop('rating', 'friends');
});
// Срок хода — «1 час» на «Кого вызвать»: запоминается и уходит со всеми вызовами
await A.evaluate(() => window.__WORMS__.scene.getScene('Menu').showDuelPick('friends'));
await A.waitForFunction(() => Boolean(window.__WORMS__.scene.getScene('Menu').buttonHandlers?.['duel-time-3600000']), null, { timeout: 15000 });
await A.evaluate(() => window.__WORMS__.scene.getScene('Menu').buttonHandlers['duel-time-3600000']());
await A.evaluate(() => {
  const m = window.__WORMS__.scene.getScene('Menu');
  m.topFrom = 'tab';
  m.showTop('rating', 'friends');
});
// Друзья в списке — под публичным id (Telegram ID чужих наружу не уходит)
const boryaBtn = `duel-${db.prepare("select pub_id from player where id = 'tg812'").get()?.pub_id}`;
await A.waitForFunction((k) => Boolean(window.__WORMS__.scene.getScene('Menu').buttonHandlers?.[k]), boryaBtn, { timeout: 15000 });
await A.evaluate((k) => window.__WORMS__.scene.getScene('Menu').buttonHandlers[k](), boryaBtn);
await A.waitForFunction(() => window.__WORMS__.scene.getScene('Menu').section === window.__WORMS__.scene.getScene('Menu').showDuels
  && /ходит первым/.test(window.__WORMS__.scene.getScene('Menu').duelNoteText?.text ?? ''), null, { timeout: 15000 });
const duelId = db.prepare("select id from duel where p1 = 'tg812' and p2 = 'tg811' order by id desc").get()?.id;
check('«Вызвать» у друга: дуэль создана, Боря ходит первым, Аня никого не ждёт (список дуэлей)', Number.isInteger(duelId), String(duelId));
check('срок хода, выбранный на «Кого вызвать», запомнен и ушёл с вызовом из топа',
  db.prepare('select turn_ms from duel where id = ?').get(duelId)?.turn_ms === 3600_000
    && await A.evaluate(() => localStorage.getItem('worms.duelTime.v1')) === '3600000');
const called = tgCalls.filter((c) => c.method === 'sendMessage' && c.params.chat_id === 812 && /на дуэль/.test(c.params.text));
check('Боре бот пишет «Аня зовёт на дуэль — твой ход первый» с кнопкой в партию', called.length === 1
  && /Аня зовёт тебя на дуэль/.test(called[0].params.text)
  && called[0].params.reply_markup.inline_keyboard[0][0].web_app.url.endsWith(`?duel=${duelId}`), called[0]?.params.text);
await A.close();
pages[0] = null;

// --- Боря открыл по кнопке бота и сходил; Ане бот пишет «твой ход» ---
pages[1] = await open(1, `?duel=${duelId}`);
await waitPhase(pages[1], ['play']);
// Ход «пропадал»: 25 секунд съедала загрузка истории и повтор соперника
const clock = await pages[1].evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  return { left: s.turn.timeLeft, full: s.turnTime };
});
check('дуэль: свой ход начинается с полными часами, на ход минута', clock.full === 60 && clock.left > 55, JSON.stringify(clock));
const arsenal = await pages[1].evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  return { ids: s.loadout, ammo: s.loadoutIdx.map((i) => s.turn.ammo[0][i] === s.turn.ammo[1][i] && s.turn.ammo[0][i] > 0) };
});
check('дуэль: арсенал боя — двенадцать оружий сверх базовых, у обеих сторон поровну',
  arsenal.ids.length === 12 && arsenal.ammo.every(Boolean), JSON.stringify(arsenal));
// Правила 6: карта «Островки», старт на нижней земле по разные стороны,
// в первый ход троса нет, запас шагов 440
const map = await pages[1].evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  const W = s.terrain.width, floor = s.terrain.groundY - 150;
  return {
    shape: s.shape.id, hooks: s.hooksLeft, walk: s.walkPerTurn, death: s.rules.flood?.death,
    ground: s.worms.every((w) => w.y > floor),
    sides: s.worms.every((w) => (w.team === 0 ? w.x < W / 2 : w.x > W / 2)),
  };
});
check('дуэль правил 7: «Островки», все на земле по разные стороны, в первый ход один трос, шагов 440',
  map.shape === 'islands' && map.ground && map.sides && map.hooks === 1 && map.walk === 440 && map.death, JSON.stringify(map));
// Часы стоят, пока игрок не тронул экран, и идут после первого касания
await pages[1].waitForTimeout(1500);
const idle = await pages[1].evaluate(() => window.__WORMS__.scene.getScene('Game').turn.timeLeft);
await pages[1].evaluate(() => window.__WORMS__.scene.getScene('Game').input.emit('pointerdown', {}));
await pages[1].waitForTimeout(1500);
const ticking = await pages[1].evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  return { left: s.turn.timeLeft, started: s.net.started };
});
check('дуэль: часы хода стоят до первого касания и идут после', idle === 60 && ticking.started && ticking.left < 60,
  `${idle} → ${JSON.stringify(ticking)}`);
// «Твой ход!», не успевший показаться за ход (ждёт в очереди подсказок),
// не должен всплыть после «Ход отправлен»
await pages[1].evaluate(() => {
  const t = window.__WORMS__.scene.getScene('Game').tips;
  t.queue.push({ id: 'duel_play', text: '⚔️ Твой ход! На него сутки — можно выйти и вернуться. Часы пойдут, когда начнёшь' });
});
await playTurn(pages[1], 1);
const pinged = tgCalls.filter((c) => c.method === 'sendMessage' && c.params.chat_id === 811 && /ход/.test(c.params.text));
check('Ане бот пишет «твой ход против Боря» с кнопкой в дуэль', pinged.length === 1
  && /Твой ход против Боря/.test(pinged[0].params.text)
  && pinged[0].params.reply_markup.inline_keyboard[0][0].web_app.url.endsWith(`?duel=${duelId}`), pinged[0]?.params.text);
await pages[1].waitForTimeout(500);
check('ход ушёл — плашка «Ход отправлен», ходить больше нельзя',
  await pages[1].evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    return s.net.phase === 'sent' && !s.canPlayerAct() && Boolean(s.duelUi?.length);
  }));
check('ход отправлен — не показанная за ход подсказка «Твой ход!» снята',
  await pages[1].evaluate(() => {
    const t = window.__WORMS__.scene.getScene('Game').tips;
    return !t.queue.some((x) => x.id === 'duel_play') && t.cur?.id !== 'duel_play';
  }));
await pages[1].close();
pages[1] = null;

// --- по очереди: открыл по кнопке бота → повтор хода соперника → свой ход ---
let turns = 1;
let skipped = false;                 // дошли до хода, который Боря пропускает
const replayChecks = [];
const shownDamage = [];
for (let k = 2; k <= 7; k++) {
  const i = k % 2 === 0 ? 0 : 1;    // чётные — Аня, нечётные — Боря (он ходил первым)
  if (k === 5) {
    // Боря не успел: срок хода вышел — ход пропущен, очередь у Ани
    skipped = true;
    db.prepare('update duel set deadline = ? where id = ?').run(Date.now() - 1000, duelId);
    const t = await app.duels.tick();
    check('срок хода вышел — ход пропущен', t.skipped === 1, JSON.stringify(t));
    turns++;
    continue;
  }
  await pages[i]?.close();
  if (k === 2) {
    // Аня открыла игру не по кнопке бота: на главном у «ДУЭЛЬ» число, один тап — сразу в неё
    pages[i] = await open(i);
    await pages[i].waitForFunction(() => { const m = window.__WORMS__?.scene.getScene('Menu'); return Boolean((m?.buttonHandlers?.['duel-turn'] ?? m?.buttonHandlers?.['mode-duel']) && m.duelsTurn === 1 && m.duelsNext); }, null, { timeout: 40000 })
      .catch(() => {});
    const strip = await pages[i].evaluate(() => {
      const m = window.__WORMS__.scene.getScene('Menu');
      const go = m.buttonHandlers?.['duel-turn'] ?? m.buttonHandlers?.['mode-duel'];   // плашка — у новичка
      const has = Boolean(go && m.duelsTurn === 1);
      if (has) go();
      return has;
    });
    check('ждёт один твой ход — «ДУЭЛЬ» на главной ведёт прямо в эту дуэль', strip);
    if (!strip) { await pages[i].close(); pages[i] = await open(i, `?duel=${duelId}`); }
  } else {
    pages[i] = await open(i, `?duel=${duelId}`);
  }
  const p = pages[i];
  await waitPhase(p, ['replay', 'play']);
  // Во время повтора соперника ходить нельзя
  const during = await p.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    return { phase: s.net.phase, act: s.canPlayerAct() };
  });
  if (during.phase === 'replay') check(`ход ${k}: пока идёт повтор хода соперника — ходить нельзя`, !during.act);
  // Урон из повтора виден: те же цифры в тех же местах, что у ходившего,
  // и бойцы в миг выстрела — там же (повтор идёт записью ходившего)
  if (during.phase === 'replay' && k !== 3) {
    // Точка отсчёта — когда история уже собрана и начался показ последнего хода
    await p.waitForFunction(() => { const n = window.__WORMS__.scene.getScene('Game').net; return n.showing || n.phase !== 'replay'; }, null, { timeout: 60000 }).catch(() => {});
    await p.evaluate(() => {
      const s = window.__WORMS__.scene.getScene('Game');
      if (s.__dmgSpy || !s.net.showing) return;
      s.__dmgSpy = true; window.__shown = []; window.__shotAt = null;
      const f = s.fx.damageNumber.bind(s.fx);
      s.fx.damageNumber = (x, y, n) => { window.__shown.push([Math.round(x), Math.round(y), n]); return f(x, y, n); };
      s.onShot = () => { window.__shotAt ??= s.worms.map((w) => [Math.round(w.x), Math.round(w.y)]); };
    });
  }
  if (k === 3 && during.phase === 'replay') {
    // «Пропустить повтор»: кнопка на экране, после неё ход сразу мой, итог тот же (сверки ниже)
    const seen = await p.waitForFunction(() => window.__WORMS__.scene.getScene('Game').skipBtn?.visible === true, null, { timeout: 20000 })
      .then(() => true).catch(() => false);
    const t0 = Date.now();
    await p.evaluate(() => window.__WORMS__.scene.getScene('Game').net.skipShow());
    await waitPhase(p, ['play', 'over']);
    const hidden = await p.waitForFunction(() => window.__WORMS__.scene.getScene('Game').skipBtn?.visible === false, null, { timeout: 10000 })
      .then(() => true).catch(() => false);
    check('«Пропустить повтор»: кнопка видна во время показа, после неё — сразу свой ход', seen && hidden && Date.now() - t0 < 5000,
      `${seen} ${hidden} ${Date.now() - t0} мс`);
  }
  await waitPhase(p, ['play', 'over']);
  {
    const seen = await p.evaluate(() => {
      const s = window.__WORMS__.scene.getScene('Game');
      if (!s.__dmgSpy) return null;
      return { shown: window.__shown, shot: window.__shotAt };
    });
    const mv = moverLog.get(k - 1);
    if (seen && mv) shownDamage.push({ turn: k - 1, ...seen, mover: mv.dmg, moverShot: mv.shot });
  }
  replayChecks.push(...(await checksOf(p)).map((c) => ({ ...c, by: i, at: k })));
  if ((await phase(p)) === 'over') break;
  if (k === 2) {
    // Палец опустили на поле, а отпустили над «Пересмотреть ход» (так тянут
    // рычаг прицела вниз): раньше это сбрасывало свой ход в повтор соперника
    const btn = await p.evaluate(() => {
      const s = window.__WORMS__.scene.getScene('Game');
      s.net.__mark = 1;
      const b = s.rewatchBtn.getBounds();
      const r = window.__WORMS__.canvas.getBoundingClientRect();
      const kx = r.width / window.__WORMS__.scale.width;
      return { x: r.left + (b.centerX + s.rig.uiCam.x) * kx, y: r.top + (b.centerY + s.rig.uiCam.y) * kx, visible: s.rewatchBtn.visible };
    });
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 260 }] });
    for (let j = 1; j <= 10; j++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195 + (btn.x - 195) * j / 10, y: 260 + (btn.y - 260) * j / 10 }] });
      await p.waitForTimeout(30);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await p.waitForTimeout(1500);
    const kept = await p.evaluate(() => {
      const n = window.__WORMS__.scene.getScene('Game').net;
      return { same: n?.__mark === 1, phase: n?.phase, btn: window.__WORMS__.scene.getScene('Game').rewatchBtn.visible };
    });
    check('отпустил палец над «Пересмотреть ход» — свой ход не сбрасывается; начал ходить — кнопки нет',
      btn.visible && kept.same && kept.phase === 'play' && !kept.btn, `${JSON.stringify(btn)} ${JSON.stringify(kept)}`);
  }
  // Ход 6: первая гибель (Аня сбивает бойца Бори) — со следующего хода вода
  // пойдёт вверх у обоих и в повторе; сверка в конце (floodDeath).
  // Новое оружие: перчик (огонь переживает ход и едет в снимке), пузырь
  // (боец всплывает — в записи бит WF.BUBBLE), вихрь (носит бойцов)
  await playTurn(p, k, { kill: k === 6, weapon: { 3: 'pepper', 4: 'bubble', 7: 'twister' }[k] ?? null });
  turns++;
  if ((await phase(p)) === 'over') break;
  // Сходил — закрыл игру, как живой игрок; последний ждёт с открытой дуэлью
  if (k < 7) { await p.close(); pages[i] = null; }
}

if (shownDamage.some((d) => d.mover.length)) {
  // Повтор идёт записью ходившего (net/trackPlay.js), а не своей физикой:
  // цифры урона — те же и над теми же местами, бойцы в миг выстрела — там
  // же, где были у ходившего. Ровно, без допуска
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  check('урон из повтора хода соперника показан цифрой', shownDamage.every((d) => same(d.shown, d.mover)
    && (!d.moverShot || same(d.shot, d.moverShot))), JSON.stringify(shownDamage));
} else console.log('  (в этой партии повторов с уроном не случилось — показ цифр не проверен)');
const bad = replayChecks.filter((c) => c.mine !== c.theirs);
check('каждый ход, восстановленный другим браузером, сошёлся со свёрткой ходившего',
  replayChecks.length >= 6 && bad.length === 0, `${replayChecks.length} сверок, расхождений ${bad.length}: ${JSON.stringify(bad.slice(0, 3))}`);

// Ждущий видит ход соперника сам: Аня (страница открыта, ждёт) — Боря ходит
{
  const st = await app.duels.byId(duelId);
  if (st.status === 'active') {
    const moverIdx = st.turn % 2 === 1 ? 1 : 0;   // p1 — Боря, страница 1
    const watcher = pages[1 - moverIdx];
    const mover = pages[moverIdx];
    // Ходящий: открыл дуэль по кнопке бота
    await mover?.close();
    pages[moverIdx] = await open(moverIdx, `?duel=${duelId}`);
    await waitPhase(pages[moverIdx], ['play']);
    const before = await watcher.evaluate(() => window.__WORMS__.scene.getScene('Game').turn.turnNumber);
    await playTurn(pages[moverIdx], 9);
    turns++;
    await watcher.waitForFunction((b) => {
      const s = window.__WORMS__.scene.getScene('Game');
      // Ход мог и закончить партию (тогда — итог): видно и то, и другое
      return s?.sys.isActive() && ((s.net?.phase === 'play' && s.turn.turnNumber > b) || s.net?.phase === 'over');
    }, before, { timeout: 180000 }).catch(() => {});
    const w = await watcher.evaluate(() => {
      const s = window.__WORMS__.scene.getScene('Game');
      return { phase: s.net.phase, checks: s.net.checks.map((c) => c.mine === c.theirs) };
    });
    check('ждущий сам видит ход соперника — без перезахода, по опросу сервера',
      ['play', 'over'].includes(w.phase) && w.checks.length > 0 && w.checks.every(Boolean), JSON.stringify(w));
  }
}

// --- в конце оба собирают всю дуэль заново: свёртки ход в ход одинаковые ---
// Ход у открытой страницы мог уйти и сам: на «Островках» поднявшаяся вода
// топит бойца в начале хода — ждём, пока такой ход дойдёт до сервера
for (const p of pages) {
  await p?.waitForFunction(() => {
    const n = window.__WORMS__.scene.getScene('Game').net;
    return n.uploaded || n.phase === 'wait' || n.phase === 'over';
  }, null, { timeout: 8000 }).catch(() => {});
}
const finalChecks = [];
for (let i = 0; i < 2; i++) {
  await pages[i]?.close();
  pages[i] = await open(i, `?duel=${duelId}`);
  await waitPhase(pages[i], ['play', 'wait', 'over']);
  finalChecks.push(await checksOf(pages[i]));
}
const [fa, fb] = finalChecks;
const floods = await Promise.all(pages.map((p) => p.evaluate(async () => {
  const { CFG } = await import('/src/config.js');
  const s = window.__WORMS__.scene.getScene('Game');
  return { death: s.floodDeath, level: s.floodLevel, water: CFG.WATER_Y, turn: s.turn.turnNumber, over: s.net.phase === 'over' };
})));
// Гибель бывает и раньше 6-го хода — от настоящего выстрела: тогда вода
// пошла с того хода, важно лишь, что у обоих одинаково. Партия могла и
// кончиться той же гибелью (выбита команда) — нового хода, а с ним и
// подъёма тогда нет
const [fl0, fl1] = floods;
check('первая гибель (не позже 6-го хода): со следующего хода вода пошла вверх, у обоих собравших одинаково',
  fl0.death === fl1.death && fl0.level === fl1.level && fl0.water === fl1.water
    && (fl0.death != null ? fl0.death <= 7 && fl0.level > 0 : fl0.over && fl1.over), JSON.stringify(floods));
const serverTurns = db.prepare('select n, kind, hash, seen_hash from duel_turn where duel_id = ? order by n').all(duelId);
const moves = serverTurns.filter((t) => t.kind === 'move');
check('оба браузера, собрав дуэль с нуля, получили одни и те же свёртки по всем ходам',
  fa.length === moves.length && fb.length === moves.length
    && fa.every((c, j) => c.mine === fb[j].mine && c.mine === c.theirs),
  `${fa.length}/${fb.length}/${moves.length}: ${fa.map((c) => c.mine).join(',')} | ${fb.map((c) => c.mine).join(',')}`);
check('сервер подтверждает: у следующего игрока итог каждого хода сошёлся',
  moves.filter((t) => t.seen_hash).length >= moves.length - 1
    && moves.every((t) => !t.seen_hash || t.seen_hash === t.hash), JSON.stringify(serverTurns));
// Бой мог кончиться и раньше 5-го хода (меткий выстрел) — пропуска тогда не было
if (skipped) check('в истории есть пропуск по сроку', serverTurns.some((t) => t.kind === 'skip'));
{
  // Партия кончилась боем — соперник ходившего, собрав её, сам сообщил серверу,
  // что вышло у него (net/duel.js _confirmEnd → duels.confirm): итог сошёлся
  const fin = () => db.prepare('select status, reason, check_status from duel where id = ?').get(duelId);
  if (fin().status === 'finished' && ['kill', 'draw'].includes(fin().reason)) {
    for (let i = 0; i < 40 && !fin().check_status; i++) await pages[0].waitForTimeout(250);
    check('оконченную боем дуэль соперник ходившего подтвердил: итог сошёлся', fin().check_status === 'ok', JSON.stringify(fin()));
  } else console.log('  (партия не кончилась боем — подтверждение итога не проверено)');
}
{
  // Взрывы своего хода — в истории: кого и на сколько задел (для /duellog)
  const booms = db.prepare("select cmds from duel_turn where duel_id = ? and kind = 'move'").all(duelId)
    .flatMap((t) => JSON.parse(t.cmds).filter((c) => c.k === 'boom'));
  const dealt = booms.flatMap((b) => b.hits).reduce((a, [, dmg]) => a + dmg, 0);
  check('взрывы ходов записаны в историю: где, кого и на сколько задел',
    // Взрыв — не в каждом ходе: снаряд мог уйти за край или в воду, а
    // пузырь и вихрь (ходы 4 и 7) не взрываются вовсе
    booms.length >= Math.max(1, moves.length - 5) && booms.every((b) => Number.isFinite(b.x) && Array.isArray(b.hits)) && dealt > 0,
    `${booms.length} взрывов, урона ${dealt}`);
}
const real = await pages[0].evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  return { hp: s.worms.map((w) => w.health), craters: s.explosionHistory.length };
});
check('партия не пустая: воронки есть, здоровье убавилось', real.craters > 0 && real.hp.some((h) => h < 100), JSON.stringify(real));
// --- «Пересмотреть ход»: последний ход заново, партия та же ---
const rw = pages[0];
const before = await rw.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  return { can: s.net.canRewatch, last: s.net.checks.at(-1)?.mine ?? null };
});
await rw.evaluate(() => window.__WORMS__.scene.getScene('Game').rewatchDuel());
await rw.waitForFunction(() => window.__WORMS__.scene.getScene('Game')?.net?.phase === 'replay', null, { timeout: 30000 }).catch(() => {});
const sawReplay = await rw.evaluate(() => window.__WORMS__.scene.getScene('Game').net.forceShow === true);
await waitPhase(rw, ['play', 'wait', 'over']);
const after = await rw.evaluate(() => window.__WORMS__.scene.getScene('Game').net.checks.at(-1)?.mine ?? null);
const lastTurn = serverTurns.at(-1);
check('«Пересмотреть ход»: последний ход показан заново, итог тот же',
  before.can && sawReplay && (lastTurn.kind !== 'move' || after === lastTurn.hash),
  JSON.stringify({ ...before, sawReplay, after, server: lastTurn.hash }));
// --- реванш: Боря сдался, Аня с экрана итога зовёт снова — с тем же сроком ---
{
  if (app.duels.byId(duelId).status === 'active') await app.duels.resign({ id: 'tg812' }, duelId);
  await pages[0]?.close();
  pages[0] = await open(0, `?duel=${duelId}`);
  const ok = await pages[0].waitForFunction(() => Boolean(window.__WORMS__?.scene.getScene('Game')?.overHandlers?.rematch), null, { timeout: 120000 })
    .then(() => true, () => false);
  if (ok) await pages[0].evaluate(() => window.__WORMS__.scene.getScene('Game').overHandlers.rematch());
  const re = async () => db.prepare("select * from duel where id != ? and status = 'active' and (p1 = 'tg811' or p2 = 'tg811')").get(duelId);
  for (let i = 0; i < 40 && ok && !(await re()); i++) await pages[0].waitForTimeout(250);
  const r = await re();
  check('реванш с экрана итога: новая дуэль с тем же соперником и тем же сроком хода (1 час)',
    ok && r && r.turn_ms === 3600_000 && [r.p1, r.p2].includes('tg812'), JSON.stringify(r && { p1: r.p1, p2: r.p2, turn_ms: r.turn_ms }));
}
check('ни расхождений, ни ошибок в консоли', diverged.length === 0 && errors.length === 0, [...diverged, ...errors].slice(0, 5).join(' | '));
console.log(`  ходов в дуэли: ${turns}`);

for (const b of browsers) await b.close();
server.close();
db.close();
if (failures.length) {
  console.log(`\nПРОВАЛЕНО: ${failures.length} — ${failures.join('; ')}`);
  process.exit(1);
}
console.log('\nдуэль по переписке: партии сходятся');
