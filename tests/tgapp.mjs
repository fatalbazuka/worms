/**
 * Мини-приложение целиком, как его увидят игроки в Telegram.
 *
 *   node tests/tgapp.mjs     (свой сервер в процессе; или node tests/run.mjs tgapp)
 *
 * Свой сервер с базой в памяти и токеном бота, свой поддельный Telegram
 * для бота, два браузера с поддельным Telegram.WebApp, у которого initData
 * подписан тем же токеном, — то есть вход идёт настоящей проверкой подписи.
 *
 * Путь: вход сам → кабинет → турнир (админ создаёт командой бота) → оба
 * записываются → старт → «Играть матч» уводит обоих в одну комнату →
 * бой → итог засчитан в сетке → чемпион в кабинете. Плюс экран-заглушка
 * для обычного браузера.
 */
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { checker, launchOptions } from './browser.mjs';
import { openDb } from '../server/db.mjs';
import { createApp } from '../server/index.mjs';
import { signInitData } from '../server/lib/telegram.js';
import { hashPassword } from '../server/lib/accounts.js';

const { check, failures } = checker();

// --- поддельный Telegram для бота ---
const tgCalls = [];
const fakeTg = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const method = req.url.split('/').pop();
    tgCalls.push({ method, params: body ? JSON.parse(body) : {} });
    const result = {
      getMe: { username: 'worms_test_bot' },
      savePreparedInlineMessage: { id: 'prep-1', expiration_date: 0 },
    }[method] ?? true;
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, result }));
  });
});
await new Promise((r) => fakeTg.listen(0, '127.0.0.1', r));

const BOT = '424242:app-test-token';
const ADMIN = 100;
const db = openDb(':memory:');
const app = createApp({
  db, botToken: BOT, adminIds: [ADMIN], staticDir: process.cwd(), publicUrl: 'https://example.test/worms',
  telegramApiBase: `http://127.0.0.1:${fakeTg.address().port}`, log: { warn() {}, log() {}, error: console.error },
});
const server = createServer(app);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const URL = `http://127.0.0.1:${server.address().port}`;

const browsers = [await chromium.launch(launchOptions()), await chromium.launch(launchOptions())];
const errors = [];
const pages = [];

/** Страница «внутри Telegram»: подписанный initData, мост сети между двумя страницами. */
async function tgPage(i, user, { gateOnly = false } = {}) {
  const page = await browsers[i].newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  page.on('pageerror', (e) => errors.push(`[${i}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error' && !t.includes('Failed to load resource')) errors.push(`[${i}] ${t}`);
  });
  await page.route('**/telegram-web-app.js', (r) => r.abort());
  if (gateOnly) {
    await page.addInitScript(() => { globalThis.WORMS_TELEGRAM_ONLY = true; });
  } else {
    const initData = await signInitData({ query_id: 'q', user, auth_date: String(Math.floor(Date.now() / 1000)) }, BOT);
    await page.exposeFunction('__netOut', (room, msg) => {
      setTimeout(() => pages[1 - i]?.evaluate(([r, m]) => globalThis.__netIn?.(r, m), [room, msg]).catch(() => {}), 30);
    });
    await page.addInitScript(({ initData, user }) => {
      const haptics = [];
      globalThis.Telegram = { WebApp: {
        version: '8.0', platform: 'ios', initData,
        initDataUnsafe: { user },
        safeAreaInset: {}, contentSafeAreaInset: {},
        isVersionAtLeast: () => true,
        ready() {}, expand() {}, requestFullscreen() {}, lockOrientation() {}, unlockOrientation() {},
        disableVerticalSwipes() {}, setHeaderColor() {}, setBackgroundColor() {}, setBottomBarColor() {},
        onEvent() {}, offEvent() {},
        checkHomeScreenStatus(cb) { cb('missed'); }, addToHomeScreen() {},
        requestWriteAccess(cb) { cb(true); },
        shareMessage(id) { globalThis.__shared = [...(globalThis.__shared ?? []), id]; },
        HapticFeedback: {
          impactOccurred: (k) => haptics.push(`impact:${k}`),
          notificationOccurred: (k) => haptics.push(`note:${k}`),
          selectionChanged: () => haptics.push('select'),
        },
        CloudStorage: { getItem(k, cb) { cb(null, ''); }, setItem(k, v, cb) { cb?.(null, true); } },
        __haptics: haptics,
      } };
      globalThis.__inboxes = new Map();
      globalThis.__netIn = (room, msg) => globalThis.__inboxes.get(room)?.(msg);
      globalThis.WORMS_TRANSPORT = () => ({
        id: `p${Math.random().toString(36).slice(2, 8)}`,
        async connect(room, onMessage) { this.room = room; globalThis.__inboxes.set(room, onMessage); },
        send(msg) { globalThis.__netOut(this.room, { ...msg, from: this.id }); },
        close() { globalThis.__inboxes.delete(this.room); },
      });
    }, { initData, user });
  }
  await page.goto(`${URL}/`, { waitUntil: 'domcontentloaded' });
  return page;
}

const menuReady = (p) => p.waitForFunction(() => window.__WORMS__?.scene.isActive('Menu')
  && window.__WORMS__.scene.getScene('Menu').buttons.top, null, { timeout: 30000 });

// --- обычный браузер при TELEGRAM_ONLY: заглушка со ссылкой на бота ---
{
  const gate = await tgPage(0, null, { gateOnly: true });
  await gate.waitForSelector('#gate a.gate-tg', { timeout: 15000 }).catch(() => {});
  const g = await gate.evaluate(() => ({
    shown: getComputedStyle(document.getElementById('gate')).display !== 'none',
    href: document.querySelector('#gate a.gate-tg')?.href ?? null,
    game: Boolean(window.__WORMS__),
  }));
  check('вне Telegram — заглушка со ссылкой на бота, игра не грузится',
    g.shown && /^https:\/\/t\.me\/\w+$/.test(g.href ?? '') && !g.game, JSON.stringify(g));
  await gate.close();
}

// --- вход и кабинет ---
const A = await tgPage(0, { id: ADMIN, first_name: 'Админ', photo_url: 'https://example.test/a.jpg' });
const B = await tgPage(1, { id: 200, first_name: 'Боря' });
pages.push(A, B);
await Promise.all([menuReady(A), menuReady(B)]);
await A.waitForFunction(() => JSON.parse(localStorage.getItem('worms.player.v1'))?.account === true, null, { timeout: 10000 });
await B.waitForFunction(() => JSON.parse(localStorage.getItem('worms.player.v1'))?.account === true, null, { timeout: 10000 });
const me = await A.evaluate(() => JSON.parse(localStorage.getItem('worms.player.v1')));
check('вход сам по подписи Telegram: имя, аватар, админ', me.id === `tg${ADMIN}` && me.name === 'Админ'
  && me.photo === 'https://example.test/a.jpg' && me.admin === true, `${me.id} ${me.name}`);
const rootKeys = await A.evaluate(() => Object.keys(window.__WORMS__.scene.getScene('Menu').buttons));
check('в меню вкладки «Друзья» и кабинет, переключателя управления нет',
  rootKeys.includes('top') && rootKeys.includes('account') && !rootKeys.includes('ui-mode'), rootKeys.join(','));

await A.evaluate(() => window.__WORMS__.scene.getScene('Menu').openAccount());
await A.waitForSelector('.acc-box .acc-name');
const cab = await A.evaluate(() => ({
  name: document.querySelector('.acc-name')?.textContent,
  stats: [...document.querySelectorAll('.acc-stat span')].map((x) => x.textContent),
  history: document.querySelector('.ov-empty')?.textContent ?? '',
  buttons: [...document.querySelectorAll('.acc-btn')].map((b) => b.textContent),
}));
check('кабинет: имя, статистика, история, турниры, без оплаты звёздами', cab.name === 'Админ' && cab.stats.includes('рейтинг')
  && cab.stats.includes('турниров выиграно') && !cab.buttons.some((b) => /Поддержать|⭐/.test(b))
  && cab.buttons.some((b) => /Турниры/.test(b)), JSON.stringify(cab.buttons));
await A.keyboard.press('Escape');

// --- турнир ---
const t = app.tournaments.create({ name: 'Кубок вечера', size: 4 });
for (const p of [A, B]) {
  await p.evaluate(() => window.__WORMS__.scene.getScene('Menu').openTournaments());
  await p.waitForSelector('text=Кубок вечера', { timeout: 10000 });
  await p.click('text=Кубок вечера');
  await p.click('text=Записаться');
  await p.waitForSelector('text=Выйти из турнира', { timeout: 10000 });
}
check('оба записались через мини-приложение', app.tournaments.get(t.id, null).count === 2);
// Админ начинает кнопкой в игре: набралось двое из четырёх
await A.click('text=Начать сейчас');
for (const p of [A, B]) await p.waitForSelector('text=⚔️ Играть матч', { timeout: 15000 });
check('после старта у обоих карточка своего матча', true);
await Promise.all([A, B].map((p) => p.click('text=⚔️ Играть матч')));
const inGame = await Promise.all([A, B].map((p) => p.waitForFunction(() => {
  const s = window.__WORMS__?.scene.getScene('Game');
  return window.__WORMS__.scene.isActive('Game') && s?.net?.connected && s.turn?.activeWorm && !s.landing() ? s.room : null;
}, null, { timeout: 40000 }).then((h) => h.jsonValue()).catch(() => null)));
check('«Играть матч» сводит обоих в одну турнирную комнату', inGame[0] && inGame[0] === inGame[1] && /^T/.test(inGame[0]),
  inGame.join(' / '));

// Бой: A выбивает команду соперника — как в tests/net.mjs
await A.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  const foe = s.net.myTeam === 0 ? 1 : 0;
  const target = s.worms.find((w) => w.team === foe);
  // Взрыв рядом с соперником — короткая отдача в руку, как от попадания
  s.explode(target.x, target.centerY, { radius: 10, damageRadius: 40, damage: 10, knockback: 0, shake: 0 });
});
// Добиваем повторно, пока бой не кончится (как knockoutFoe в tests/lobby.mjs):
// полный снимок соперника после спаривания (sync) может прийти позже удара
// и вернуть здоровье — гонка теста, не игры (см. отчёт аудита: ход до sync)
await A.waitForFunction(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  if (s.turn.state === 'over') return true;
  const foe = s.net.myTeam === 0 ? 1 : 0;
  s.worms.filter((w) => w.team === foe).forEach((w) => w.damage(999));
  return false;
}, null, { timeout: 40000, polling: 700 }).catch(() => {});
await Promise.all([A, B].map((p) => p.waitForFunction(
  () => window.__WORMS__.scene.getScene('Game').turn.state === 'over', null, { timeout: 40000 }).catch(() => {})));
// Итог доходит до сервера отчётами обоих — ждём его, а не фиксированную паузу
for (let i = 0; i < 40 && app.tournaments.get(t.id, null).status !== 'finished'; i++) await A.waitForTimeout(250);
await A.waitForTimeout(500);
const tt = app.tournaments.get(t.id, null);
check('итог матча засчитан, турнир окончен, чемпион — победитель', tt.status === 'finished'
  && app.players.resolve(tt.winner?.id)?.id === `tg${ADMIN}`, `${tt.status}, чемпион ${tt.winner?.name}`);
const over = await A.evaluate(() => window.__WORMS__.scene.getScene('Game').children.list
  .filter((o) => o.type === 'Text').map((o) => o.text).join(' | '));
check('экран итога говорит о турнире, а не о рейтинге', /турнирный матч/.test(over) && !/рейтинг \d/.test(over));
const haptics = await A.evaluate(() => Telegram.WebApp.__haptics);
check('вибрация: нажатия, ход, попадание, победа', haptics.includes('impact:light') && haptics.includes('note:success')
  && haptics.some((h) => h === 'impact:rigid' || h === 'impact:heavy'), [...new Set(haptics)].join(','));

// Обратно в меню — сразу к сетке турнира
await A.evaluate(() => window.__WORMS__.scene.getScene('Game').toMenu());
await A.waitForSelector('text=все турниры', { timeout: 10000 }).catch(() => {});
const back = await A.evaluate(() => document.querySelector('.acc-box h2')?.textContent);
check('после матча меню открывает сетку того же турнира', back === 'Кубок вечера', back);
await A.keyboard.press('Escape');
await A.evaluate(() => window.__WORMS__.scene.getScene('Menu').openAccount());
await A.waitForFunction(() => document.querySelectorAll('.ov-row').length > 0, null, { timeout: 8000 }).catch(() => {});
const champ = await A.evaluate(() => document.querySelector('.acc-box')?.innerText ?? '');
check('в кабинете чемпиона титул и матч турнира', /Чемпион «Кубок вечера»/.test(champ) && /Кубок вечера, раунд 1/.test(champ));

const startMsgs = tgCalls.filter((c) => c.method === 'sendMessage' && /соперник/.test(c.params.text));
check('бот написал обоим о матче', startMsgs.length === 2);
// --- магазин за монеты: звёзд в скинах нет, скин покупается монетами ---
await A.keyboard.press('Escape');
const shop = await A.evaluate(async () => {
  const daily = await import('/src/platform/daily.js');
  const skins = await import('/src/platform/skins.js');
  const { skinPrice } = await import('/src/core/skins.js');
  const m = window.__WORMS__.scene.getScene('Menu');
  daily.grantCoins(5000);
  m.showSkins();
  const starBtn = Boolean(m.buttons['shop-box1'] || m.buttons['shop-box5']);
  const boxBtn = m.buttons['shop-box']?.enabled === true;
  const id = ['pirate', 'robot', 'ninja'].find((x) => !skins.skinState().owned.includes(x));
  const before = daily.dailyState().coins;
  m._buySkin({ id, name: id });
  const st = skins.skinState();
  return { starBtn, boxBtn, id, owned: st.owned.includes(id), worn: st.equipped === id,
    paid: before - daily.dailyState().coins, price: skinPrice(id) };
});
check('магазин за монеты: без звёзд, скин покупается монетами по цене редкости и сразу надет',
  !shop.starBtn && shop.boxBtn && shop.owned && shop.worn && shop.paid === shop.price, JSON.stringify(shop));

// --- вызов друга с главного экрана: дуэль-вызов, карточка с кнопкой в неё ---
await A.evaluate(() => {
  globalThis.WORMS_TG = { bot: 'worms_test_bot', app: 'game' };
  window.__WORMS__.scene.getScene('Menu').showRoot();
});
await A.waitForTimeout(300);
await A.evaluate(() => window.__WORMS__.scene.getScene('Menu').challengeFriend());
const shared = await A.waitForFunction(() => globalThis.__shared?.length && globalThis.__shared, null, { timeout: 8000 })
  .then((h) => h.jsonValue()).catch(() => null);
const prep = tgCalls.filter((c) => c.method === 'savePreparedInlineMessage').at(-1)?.params;
const invite = db.prepare("select * from duel where status = 'open' order by id desc").get();
check('«вызвать друга»: дуэль-вызов (первым ходит принявший), карточка с кнопкой ушла в окно «поделиться»',
  Boolean(shared?.length) && invite && invite.deadline === null
    && (prep?.result?.reply_markup?.inline_keyboard?.[0]?.[0]?.url ?? '').endsWith(`startapp=duel_${invite.code}`),
  JSON.stringify({ shared, url: prep?.result?.reply_markup?.inline_keyboard?.[0]?.[0]?.url, invite: invite?.code }));
// Тот же вызов вторым нажатием — та же дуэль, а не новая
await A.evaluate(() => window.__WORMS__.scene.getScene('Menu').challengeFriend());
await A.waitForTimeout(1500);
check('«вызвать друга» ещё раз — тот же незанятый вызов',
  db.prepare("select count(*) as n from duel where status = 'open'").get().n === 1);

// --- вызов без общего чата: знакомые (друзья друзей) и из рейтинга ---
{
  // Мага и Тигр оба пришли по ссылке Админа: друг другу не друзья, но знакомые
  const t0 = Date.now();
  db.prepare(`insert into player (id, name, tg_id, rating, created_at, seen_at, referred_by) values
    ('tg501', 'Мага', 501, 1000, ?, ?, 'tg100'), ('tg502', 'Тигр', 502, 1000, ?, ?, 'tg100')`).run(t0, t0, t0, t0);
  const T = await tgPage(1, { id: 502, first_name: 'Тигр' });
  await menuReady(T);
  await T.waitForFunction(() => JSON.parse(localStorage.getItem('worms.player.v1'))?.account === true, null, { timeout: 10000 });
  await T.evaluate(() => { const m = window.__WORMS__.scene.getScene('Menu'); m.topFrom = 'tab'; m.showTop('rating', 'friends'); });
  // Знакомые в списке — под публичным id (Telegram ID чужих наружу не уходит)
  const maga = `known-${app.players.publicId('tg501')}`;
  const knownBtn = await T.waitForFunction((k) => Boolean(window.__WORMS__.scene.getScene('Menu').buttonHandlers?.[k]),
    maga, { timeout: 15000 }).then(() => true).catch(() => false);
  await T.screenshot({ path: process.env.SHOTS ? `${process.env.SHOTS}/tgapp-known.png` : "/dev/null" }).catch(() => {});
  if (knownBtn) await T.evaluate((k) => window.__WORMS__.scene.getScene('Menu').buttonHandlers[k](), maga);
  await T.waitForTimeout(1500);
  const d1 = db.prepare("select * from duel where p1 = 'tg501' and p2 = 'tg502'").get();
  const toMaga = tgCalls.filter((c) => c.method === 'sendMessage' && c.params.chat_id === 501).map((c) => c.params.text).join(' | ');
  check('знакомые: Тигр видит Магу (оба от Админа) и вызывает его без чата — бот пишет Маге, первым ходит Мага',
    knownBtn && Boolean(d1) && /Тигр зовёт тебя на дуэль/.test(toMaga), `${knownBtn} ${JSON.stringify(d1)} ${toMaga}`);

  // Из рейтинга: тап по игроку — окно «Позвать на партию?»; второй раз — та же партия
  for (let k = 0; k < 2; k++) {
    await T.evaluate(() => window.__WORMS__.scene.getScene('Menu')._askChallenge({ id: 'tg100', name: 'Админ' }));
    await T.click('.acc-btn.primary');
    await T.waitForTimeout(1500);
  }
  const note = await T.evaluate(() => window.__WORMS__.scene.getScene('Menu').duelNoteText?.text ?? '');
  check('вызов из рейтинга: окно «Вызвать?», с тем же игроком — не вторая дуэль, а «уже идёт»',
    /уже идёт/.test(note) && db.prepare("select count(*) as n from duel where (p1 = 'tg100' and p2 = 'tg502') or (p1 = 'tg502' and p2 = 'tg100')").get().n === 1, note);
  await T.close();
}

// --- башня дня: итог попытки уходит в таблицу, экран показывает место ---
const dailyBoard = await A.evaluate(async () => {
  const srv = await import('/src/net/server.js');
  const b0 = await srv.fetchDailyTower();
  await srv.submitDailyTower({ day: b0.day, won: true, turns: 5, hp: 140 });
  const m = window.__WORMS__.scene.getScene('Menu');
  await m.showDailyTower();
  return { day: b0.day, go: Boolean(m.buttons['daily-go']), mine: (await srv.fetchDailyTower()).me };
});
check('башня дня в Telegram: попытка в таблице, место на экране',
  dailyBoard.go && dailyBoard.mine?.place === 1 && dailyBoard.mine.turns === 5, JSON.stringify(dailyBoard));

// --- вход с сайта: тот же аккаунт и прогресс, что в Telegram ---
{
  // Прогресс из Telegram уходит на сервер с задержкой — даём ему доехать
  await A.waitForTimeout(2000);
  const tgOwned = await A.evaluate(() => (JSON.parse(localStorage.getItem('worms.skins.v1') ?? '{}').owned ?? []).sort().join());
  db.prepare('update player set name_key = ?, pass_hash = ? where id = ?').run('admin.site', hashPassword('pw-12345'), `tg${ADMIN}`);
  const W = await browsers[1].newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  W.on('pageerror', (e) => errors.push(`[сайт] pageerror: ${e.message}`));
  await W.addInitScript(() => { globalThis.WORMS_TELEGRAM_ONLY = true; });
  await W.goto(URL, { waitUntil: 'domcontentloaded' });
  const gate = await W.waitForSelector('#gate .sa-form:not([hidden])', { state: 'visible', timeout: 15000 }).then(() => true).catch(() => false);
  await W.fill('#gate .sa-form:not([hidden]) input[name=login]', 'admin.site');
  await W.fill('#gate .sa-form:not([hidden]) input[name=password]', 'wrong');
  await W.click('#gate .sa-form:not([hidden]) button');
  const wrongMsg = await W.waitForFunction(() => document.querySelector('#gate .sa-error')?.textContent, null, { timeout: 8000 })
    .then((h) => h.jsonValue()).catch(() => '');
  await W.fill('#gate .sa-form:not([hidden]) input[name=password]', 'pw-12345');
  await W.click('#gate .sa-form:not([hidden]) button');
  await W.waitForFunction(() => window.__WORMS__?.scene.isActive('Menu'), null, { timeout: 40000 });
  const web = await W.evaluate(async () => {
    const { player } = await import('/src/platform/player.js');
    return { id: player().id, owned: (JSON.parse(localStorage.getItem('worms.skins.v1') ?? '{}').owned ?? []).sort().join(),
      gate: getComputedStyle(document.getElementById('gate')).display };
  });
  check('сайт: форма входа, неверный пароль — ошибка, верный — тот же аккаунт и прогресс из Telegram',
    gate && /неверный/.test(wrongMsg) && web.id === `tg${ADMIN}` && web.gate === 'none' && web.owned === tgOwned && tgOwned.includes(shop.id),
    JSON.stringify({ wrongMsg, ...web, tgOwned }));
  await W.close();
}

// --- иконка на iPhone: своё хранилище, из Safari приезжают только куки ---
{
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
  const open = async (path, cookies = [], icon = false) => {
    const ctx = await browsers[1].newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: iphone });
    await ctx.addCookies(cookies);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(`[иконка] pageerror: ${e.message}`));
    await p.addInitScript((on) => {
      globalThis.WORMS_TELEGRAM_ONLY = true;
      if (on) Object.defineProperty(navigator, 'standalone', { get: () => true });
    }, icon);
    await p.goto(`${URL}${path}`, { waitUntil: 'domcontentloaded' });
    return p;
  };
  const { code } = app.auth.appLink(app.players.byId(`tg${ADMIN}`));
  const safari = await open(`/?app=${code}`);
  await safari.waitForSelector('#app-page', { timeout: 20000 });
  const start = await safari.evaluate(async () => (await (await fetch(document.querySelector('link[rel=manifest]').href)).json()).start_url);
  const cookies = await safari.context().cookies();
  await safari.context().close();
  const I = await open('/', cookies, true);
  await I.waitForFunction(() => window.__WORMS__?.scene.isActive('Menu'), null, { timeout: 40000 }).catch(() => {});
  const id = await I.evaluate(async () => (await import('/src/platform/player.js')).player().id);
  check('иконка на iPhone: открывает простой адрес и входит в свой аккаунт по куке из Safari',
    start === './' && id === `tg${ADMIN}` && (await I.context().cookies()).length === 0, JSON.stringify({ start, id, n: cookies.length }));
  await I.context().close();
}

// --- аккаунт только для сайта (без Telegram): вход, меню, бой ---
{
  app.players.createWeb('exs', 'Экс', hashPassword('exs123'));
  const X = await browsers[1].newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  X.on('pageerror', (e) => errors.push(`[сайт без tg] pageerror: ${e.message}`));
  await X.addInitScript(() => { globalThis.WORMS_TELEGRAM_ONLY = true; });
  await X.goto(URL, { waitUntil: 'domcontentloaded' });
  await X.waitForSelector('#gate .sa-form:not([hidden])', { state: 'visible', timeout: 15000 });
  await X.fill('#gate .sa-form:not([hidden]) input[name=login]', 'exs');
  await X.fill('#gate .sa-form:not([hidden]) input[name=password]', 'exs123');
  await X.click('#gate .sa-form:not([hidden]) button');
  await X.waitForFunction(() => window.__WORMS__?.scene.isActive('Menu'), null, { timeout: 40000 });
  const who = await X.evaluate(async () => {
    const { player } = await import('/src/platform/player.js');
    const m = window.__WORMS__.scene.getScene('Menu');
    m.start({ mode: 'quick', teams: [{ worms: 2, control: 'human' }, { worms: 2, control: 'bot', bot: 'rookie' }], rules: {} });
    return { id: player().id, name: player().name };
  });
  // Бой пошёл: сцена боя открыта и ход у кого-то из бойцов (первым может ходить и бот)
  const fought = await X.waitForFunction(() => {
    const g = window.__WORMS__.scene;
    return g.isActive('Game') && Boolean(g.getScene('Game').turn?.activeWorm);
  }, null, { timeout: 60000 })
    .then(() => true).catch(() => false);
  check('аккаунт без Telegram: вход логином на сайте, меню и бой работают',
    /^u[0-9a-f]+$/.test(who.id) && who.name === 'Экс' && fought, JSON.stringify(who));
  await X.close();
}

check('нет ошибок в консоли', errors.length === 0, errors.slice(0, 4).join(' | '));

await Promise.all(browsers.map((b) => b.close()));
server.close();
fakeTg.close();
if (failures.length) {
  console.log(`\nПРОВАЛЕНО: ${failures.length} — ${failures.join('; ')}`);
  process.exit(1);
}
console.log('\nпроверки мини-приложения пройдены');
