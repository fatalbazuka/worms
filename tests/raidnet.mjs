/**
 * «Пати на босса» по переписке втроём: три браузера, свой сервер и поддельный
 * Telegram в этом же процессе (как tests/duel.mjs). За людей бьют боты, всё
 * остальное настоящее: меню, приглашения, очередь, запись и снимок хода.
 *
 *   node tests/run.mjs raidnet
 *   node tests/raidnet.mjs kraken,doll 9        (боссы и ходов на бой; последним босс падает)
 *
 * Что ловит:
 *   • собравший отмечает друзей, жмёт «В бой» и сразу ходит; остальным бот
 *     прислал кнопку в этот же бой, по ней они видят ход и ходят по очереди;
 *   • рассинхрон босса: ход считает только тот, чья очередь, остальные смотрят
 *     запись и берут снимок (game/raid.js captureRaid/applyRaid) — после каждого
 *     хода бойцы, сбитые, чудища с памятью и земля у всех одни;
 *   • победа видна всем, награда у каждого — один раз;
 *   • «Ещё раз» — новый бой тем же составом; вышел один — у всех «не засчитан».
 */
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { checker, launchOptions, watchErrors, waitMenu, advancedMenu } from './browser.mjs';
import { openDb } from '../server/db.mjs';
import { createApp } from '../server/index.mjs';
import { signInitData } from '../server/lib/telegram.js';

const args = process.argv.slice(2).filter((a) => !a.startsWith('http'));
const BOSSES = (args[0] || 'robot').split(',');
const TURNS = Number(args[1] || 4);

const { check, failures } = checker();
const errors = [];
const BOT = '616161:raid-test-token';
const sent = [];
const db = openDb(':memory:');
let app = null;
const server = createServer((req, res) => {
  if (!req.url.startsWith('/bot')) return app(req, res);
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url.endsWith('/sendMessage')) sent.push(JSON.parse(body));
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, result: { message_id: 1 } }));
  });
  return undefined;
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
app = createApp({ db, botToken: BOT, staticDir: process.cwd(), publicUrl: 'https://example.test/worms', telegramApiBase: base,
  // Отчёт о долгом запуске на загруженной машине — не ошибка боя
  log: { warn: (...a) => { if (!/^\[boot\]/.test(a[0])) errors.push(`сервер: ${a.join(' ')}`); }, log() {}, error: console.error } });

const USERS = [{ id: 821, first_name: 'Аня' }, { id: 822, first_name: 'Боря' }, { id: 823, first_name: 'Вика' }];
const sign = (user, extra = {}) => signInitData({ query_id: 'q', user, auth_date: String(Math.floor(Date.now() / 1000)), ...extra }, BOT);
// Боря и Вика — друзья Ани: пришли по её ссылке
for (const [i, user] of USERS.entries()) {
  await fetch(`${base}/api/telegram`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ initData: await sign(user, i ? { start_param: 'ref_821' } : {}) }) });
}
const browser = await chromium.launch(launchOptions());

async function open(i, query = '') {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 }, hasTouch: true });
  const page = await ctx.newPage();
  await advancedMenu(page);
  watchErrors(page, errors, `[${USERS[i].first_name}] `);
  page.on('console', (m) => { if (m.text().startsWith('[duel]')) errors.push(`[${USERS[i].first_name}] ${m.text()}`); });
  await page.route('**/telegram-web-app.js', (r) => r.abort());
  await page.addInitScript(({ initData, user }) => {
    const nop = () => {};
    globalThis.Telegram = { WebApp: { version: '8.0', platform: 'ios', initData, initDataUnsafe: { user },
      safeAreaInset: {}, contentSafeAreaInset: {}, isVersionAtLeast: () => true, ready: nop, expand: nop, requestFullscreen: nop,
      lockOrientation: nop, unlockOrientation: nop, disableVerticalSwipes: nop, setHeaderColor: nop, setBackgroundColor: nop,
      setBottomBarColor: nop, onEvent: nop, offEvent: nop, checkHomeScreenStatus(cb) { cb('missed'); }, addToHomeScreen: nop,
      HapticFeedback: { impactOccurred: nop, notificationOccurred: nop, selectionChanged: nop },
      CloudStorage: { getItem(k, cb) { cb(null, ''); }, setItem(k, v, cb) { cb?.(null, true); } } } };
  }, { initData: await sign(USERS[i]), user: USERS[i] });
  await page.goto(`${base}/${query}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__WORMS__?.scene, null, { timeout: 60000 });
  await page.evaluate(spy);
  return page;
}

/**
 * В странице: за своё место ходит бот (пока __play), вид боя после каждого хода
 * складывается в __looks[номер] — у ходившего из живой сцены, у остальных после снимка.
 */
async function spy() {
  const { RaidSession } = await import('/src/net/raids.js');
  const { Bot } = await import('/src/ai/Bot.js');
  const P = RaidSession.prototype;
  const wrap = (name, after) => {
    const was = P[name];
    P[name] = function patched(...a) { const r = was.apply(this, a); after.call(this, r, ...a); return r; };
  };
  window.__looks = {};
  window.__play = false;
  const look = (s) => {
    const r = s.captureRaid();
    return {
      бойцы: s.worms.map((w) => `${w.alive ? w.health : 'x'}${w.ko ? `K${w.ko}` : ''}`).join(' '),
      бой: JSON.stringify({ ...r, mon: 0 }),
      чудища: r.mon.map((m) => `${m.k}#${m.id} ${m.hp}/${m.max} ${JSON.stringify(m.mem)}`).sort().join(' | '),
      места: Object.fromEntries([...r.mon.map((m) => [m.id, [m.x, m.y]]), ...s.worms.filter((w) => w.alive).map((w) => [`боец ${w.team}`, [w.x, w.y]])]),
      земля: String(s.terrain.hash()),
    };
  };
  wrap('attach', function attach(r, s) {
    const bot = new Bot(s, 'fighter');
    s.hud.setHelp(false);
    // Ждущая страница спит: три боя разом на одной машине рисуются по кадру в секунду
    s.onDuelUpdate = (d) => { s.game.loop.wake(); return Object.getPrototypeOf(s).onDuelUpdate.call(s, d); };
    s.botFor = (team) => (window.__play && this.phase === 'play' && team === this.myTeam ? bot : null);
  });
  // Опрос чаще; повтор третий смотрит шесть секунд, а тот, чей ход следующий, — одну
  Object.defineProperty(P, 'pollMs', { get: () => 700 });
  wrap('_show', function show() { setTimeout(() => this.skipShow(), this.duel.myTurn ? 900 : 6000); });
  wrap('_poll', function nap() { const { game } = this.scene; setTimeout(() => { if (!this.dead) game.loop.sleep(); }, 2500); });
  wrap('_startOwnTurn', function own() { this.begin(); });
  wrap('_check', function seen(r, t) { window.__looks[t.n] = look(this.scene); });
  wrap('_turnPayload', function done(p) { window.__looks[p.turn] = look(this.scene); });
  window.__poses = () => {
    const s = window.__WORMS__.scene.getScene('Game');
    return s.monsters.filter((m) => m.alive).map((m) => `${m.rid} ${m.imageKey} ${(m.extras ?? []).map((e) => (e?.visible ? e.texture?.key ?? '*' : '-')).join(',')} ${m.label?.text ?? ''}`).sort().join(' | ');
  };
}

const state = (p) => p.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game'), n = s?.net;
  return { game: Boolean(s?.sys.isActive()), id: n?.duel?.id, phase: n?.phase, turn: n?.duel?.turn, seat: n?.duel?.seat, t: Math.round(s?.turn?.timeLeft), shot: s?.projectiles?.length, fps: Math.round(s?.game?.loop?.actualFps), status: n?.duel?.status, now: s?.turn?.state };
}).catch(() => null);
let all = [];
const until = async (p, what, fn, arg = null, timeout = Number(process.env.RAID_WAIT) || 120000) => {
  try { return await (await p.waitForFunction(fn, arg, { timeout, polling: 100 })).jsonValue(); } catch (e) {
    console.log(`  не дождались: ${what}`, all.indexOf(p), JSON.stringify(await Promise.all(all.map(state))), errors.slice(-4).join(' | '));
    throw e;
  }
};
const tap = async (p, key) => {
  await until(p, `кнопка ${key}`, (k) => Boolean(window.__WORMS__.scene.getScene('Menu').buttonHandlers?.[k]), key);
  await p.evaluate((k) => window.__WORMS__.scene.getScene('Menu').buttonHandlers[k](), key);
};
const coins = (p) => p.evaluate(async () => (await import('/src/platform/daily.js')).dailyState().coins);
const urlOf = (m) => m?.reply_markup?.inline_keyboard?.[0]?.[0]?.web_app?.url ?? '';
const mailTo = (i) => sent.filter((m) => m.chat_id === USERS[i].id);

/** Чья сейчас очередь — номер страницы: места раздаёт порядок отметок, а не USERS. */
const whoseTurn = (id) => {
  const { player_id: p } = db.prepare('select s.player_id from raid r join raid_seat s on s.raid_id = r.id and s.seat = r.seat where r.id = ?').get(id);
  return USERS.findIndex((u) => p === `tg${u.id}`);
};

async function battle(boss, A) {
  // --- Аня зовёт друзей из меню и сразу ходит ---
  const before = [1, 2].map((i) => mailTo(i).length);
  await A.evaluate((b) => { const m = window.__WORMS__.scene.getScene('Menu'); m.raidPick = b; m.showRaid(); }, boss);
  await tap(A, 'raid-friends');
  const ids = await until(A, 'список друзей', () => {
    const k = Object.keys(window.__WORMS__.scene.getScene('Menu').buttonHandlers).filter((x) => /^raid-call-(?!link)/.test(x));
    return k.length >= 2 ? k : null;
  });
  for (const k of ids) await tap(A, k);
  await tap(A, 'raid-go');
  await until(A, 'свой ход', () => window.__WORMS__.scene.getScene('Game').net?.phase === 'play');
  const { id } = await state(A);
  const asked = [1, 2].map((i) => mailTo(i)[before[i - 1]]);
  check(`${boss}: собрал — и сразу ходишь; друзьям бот прислал кнопку в бой`,
    asked.every((m) => /Аня зовёт тебя на босса/.test(m?.text ?? '') && urlOf(m).endsWith(`/?raid=${id}`)), asked.map((m) => m?.text).join(' | '));
  const pages = [A, await open(1, `?raid=${id}`), await open(2, `?raid=${id}`)];
  all = pages;
  await Promise.all(pages.slice(1).map((p) => until(p, 'ждём Аню', () => window.__WORMS__.scene.getScene('Game').net?.phase === 'wait')));
  const money = await Promise.all(pages.map(coins));
  // Босс слабый: дальше его несёт снимок хода
  await A.evaluate(() => { for (const m of window.__WORMS__.scene.getScene('Game').monsters) m.hp = Math.ceil(m.hp * 0.3); });

  let over = false;
  for (let k = 1; k <= TURNS && !over; k++) {
    const who = whoseTurn(id);
    await until(pages[who], `ход ${k}`, (n) => { const { net } = window.__WORMS__.scene.getScene('Game'); return net?.phase === 'play' && net.duel.turn === n; }, k);
    // Последним ходом босс падает: итог должен увидеть каждый
    await pages[who].evaluate((last) => {
      const s = window.__WORMS__.scene.getScene('Game');
      if (last) for (const m of s.monsters) if (m.def.boss) m.hp = 1;
      window.__play = !last;
      if (last) { for (const m of [...s.monsters]) if (m.def.boss && m.alive) m.die(); s.turn.endTurn(); }
    }, k === TURNS);
    await Promise.all(pages.map((p) => until(p, `вид хода ${k}`, (n) => Boolean(window.__looks[n]), k)));
    const looks = await Promise.all(pages.map((p) => p.evaluate((n) => window.__looks[n], k)));
    const mine = looks[who];
    looks.forEach((v, i) => {
      if (i === who) return;
      const near = Object.keys(mine.места).every((q) => v.места[q] && mine.места[q].every((x, j) => Math.abs(x - v.места[q][j]) <= 2.5));
      const bad = ['бойцы', 'бой', 'чудища', 'земля'].filter((q) => v[q] !== mine[q]);
      check(`${boss} ход ${k}: ${USERS[i].first_name} видит то же, что ${USERS[who].first_name}`, near && !bad.length,
        [near ? '' : JSON.stringify([mine.места, v.места]), ...bad.map((q) => `${q}: ${mine[q]} ≠ ${v[q]}`)].filter(Boolean).join('\n'));
    });
    await pages[who].evaluate(() => { window.__play = false; });
    over = db.prepare('select status from raid where id = ?').get(id).status !== 'active';
    if (over) break;
    // Поза — по памяти: сходится, когда доиграли замахи. У того, чей ход, он уже начался
    const next = whoseTurn(id);
    const idle = pages.filter((p, i) => i !== next);
    await Promise.all(idle.map((p) => until(p, 'ждут', () => ['wait', 'sent'].includes(window.__WORMS__.scene.getScene('Game').net?.phase))));
    await A.waitForTimeout(700);
    const poses = await Promise.all(idle.map((p) => p.evaluate(() => window.__poses())));
    check(`${boss} ход ${k}: и выглядит одинаково`, new Set(poses).size === 1, new Set(poses).size === 1 ? '' : poses.join('\n≠ '));
  }

  // --- итог у всех один, награда — один раз ---
  await Promise.all(pages.map((p) => until(p, 'итог', () => window.__WORMS__.scene.getScene('Game').overHandlers?.again && window.__WORMS__.scene.getScene('Game').gameOverUi)));
  const row = db.prepare('select status from raid where id = ?').get(id);
  const paid = (await Promise.all(pages.map(coins))).map((c, i) => c - money[i]);
  check(`${boss}: итог один, монеты у каждого`, row.status === 'won' && paid.every((c) => c > 0), JSON.stringify([row, paid]));
  const [had] = await Promise.all([coins(pages[1])]);
  await pages[1].evaluate(() => window.__WORMS__.scene.getScene('Game').rewatchDuel());
  await until(pages[1], 'итог после повтора', () => { const s = window.__WORMS__.scene.getScene('Game'); return s.net?.phase === 'over' && s.gameOverUi; });
  check(`${boss}: пересмотрел — второй раз не платят`, (await coins(pages[1])) === had);
  return pages;
}

const A = await open(0);
await waitMenu(A);
await until(A, 'вход', () => JSON.parse(localStorage.getItem('worms.player.v1') ?? 'null')?.account === true);
let pages = null;
for (const boss of BOSSES) {
  if (pages) {
    await Promise.all(pages.slice(1).map((p) => p.context().close()));
    await A.evaluate(() => { window.__looks = {}; window.__play = false; window.__WORMS__.scene.getScene('Game').toMenu(); });
    await waitMenu(A);
  }
  pages = await battle(boss, A);
}

// --- «Ещё раз» — тем же составом; Боря выходит, и бой не засчитан никому ---
await A.evaluate(() => { window.__play = false; window.__WORMS__.scene.getScene('Game').overHandlers.again(); });
await until(A, 'новый бой', () => { const n = window.__WORMS__.scene.getScene('Game').net; return n?.phase === 'play' && n.duel.turn === 1; });
const again = db.prepare('select * from raid order by id desc').get();
check('«Ещё раз» — новый бой тем же составом, друзей снова зовёт бот', again.status === 'active'
  && db.prepare('select count(*) as n from raid_seat where raid_id = ? and player_id is not null').get(again.id).n === 3
  && [1, 2].every((i) => urlOf(mailTo(i).at(-1)).endsWith(`/?raid=${again.id}`)));
await pages[2].goto(`${base}/?raid=${again.id}`, { waitUntil: 'domcontentloaded' });
await until(pages[2], 'Вика ждёт', () => window.__WORMS__?.scene.getScene('Game')?.net?.phase === 'wait');
await pages[1].evaluate(async (id) => { await (await import('/src/net/server.js')).quitRaid(id); }, again.id);
const text = await until(pages[2], 'плашка «не засчитан»', () => {
  const s = window.__WORMS__.scene.getScene('Game');
  const t = s.duelUi?.map((o) => o.text).filter(Boolean) ?? [];
  return t.some((x) => /не засчитан/.test(x)) ? t.join(' · ') : null;
});
check('вышел один — у остальных «Бой не засчитан», без итога и наград', /Боря/.test(text) && !(await pages[2].evaluate(() => window.__WORMS__.scene.getScene('Game').gameOverUi)), text);

check('ошибок нет', !errors.length, [...new Set(errors)].slice(0, 6).join('\n'));
console.log(failures.length ? `\nПРОВАЛЕНО: ${failures.length} — ${failures.join(', ')}` : '\nвсё ок');
await browser.close();
server.close();
process.exit(failures.length ? 1 : 0);
