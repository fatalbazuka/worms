/**
 * «Лобби»: три браузера в одной комнате по коду, четвёртое место — бот.
 *
 *   node tests/run.mjs party
 *   node tests/party.mjs http://127.0.0.1:5173   (против уже поднятого сервера)
 *
 * Что ловит: рассинхрон втроём (очередь, земля, здоровье, свёртка
 * состояния после хода каждого человека и хода бота), право хода ровно у
 * одного, и подмену ушедшего: третий закрывает браузер — его команду
 * дальше ведёт бот старшего (создателя), партия у оставшихся идёт дальше.
 *
 * Транспорт — подставной (window.WORMS_TRANSPORT), как в tests/net.mjs:
 * сообщение одной страницы тест раздаёт всем остальным с задержкой.
 * PartySession.GONE_AFTER укорачиваем до 6 с, иначе ждать ушедшего 40 с.
 */
import { chromium } from 'playwright';
import { checker, launchOptions, waitGame, waitMenu, watchErrors, advancedMenu } from './browser.mjs';

const URL = process.argv[2] || 'http://127.0.0.1:5173';
const LAG = 40;
const N = 3;

const { check, failures } = checker();
const errors = [];

const browsers = [];
const pages = [];
const alive = [true, true, true];

for (let i = 0; i < N; i++) {
  const browser = await chromium.launch(launchOptions());
  browsers.push(browser);
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, hasTouch: true });
  await advancedMenu(page);
  watchErrors(page, errors, `[${i}] `);
  page.on('console', (m) => {
    if (m.text().startsWith('[net] состояние разошлось')) errors.push(`[${i}] ${m.text()}`);
    if (m.text().startsWith('[party]')) console.log(`[${i}] ${m.text()}`);
  });
  await page.exposeFunction('__netOut', (room, msg) => {
    for (let j = 0; j < N; j++) {
      if (j === i || !alive[j]) continue;
      setTimeout(() => {
        if (!alive[j]) return;
        pages[j]?.evaluate(([r, m]) => globalThis.__netIn?.(r, m), [room, msg]).catch(() => {});
      }, LAG);
    }
  });
  await page.addInitScript((n) => {
    globalThis.__inboxes = new Map();
    globalThis.__netIn = (room, msg) => globalThis.__inboxes.get(room)?.(msg);
    globalThis.WORMS_TRANSPORT = () => ({
      id: `p${Math.random().toString(36).slice(2, 8)}`,
      async connect(room, onMessage) {
        this.room = room;
        globalThis.__inboxes.set(room, onMessage);
      },
      send(msg) { globalThis.__netOut(this.room, { ...msg, from: this.id }); },
      close() { globalThis.__inboxes.delete(this.room); },
    });
    localStorage.setItem('worms.player.v1', JSON.stringify({
      id: `test${Math.random().toString(36).slice(2, 7)}`,
      name: `Игрок ${n + 1}`, rating: 1000, wins: 0, losses: 0,
    }));
  }, i);
  await page.goto(`${URL}/?biome=forest`, { waitUntil: 'domcontentloaded' });
  pages.push(page);
}
const [A, B, C] = pages;
await Promise.all(pages.map((p) => waitMenu(p)));

const menu = (p, fn, arg) => p.evaluate(fn, arg);

// --- комната ожидания ---
await menu(A, () => window.__WORMS__.scene.getScene('Menu').createParty());
await A.waitForFunction(() => window.__WORMS__.scene.getScene('Menu').party?.room, null, { timeout: 15000 });
const room = await menu(A, () => window.__WORMS__.scene.getScene('Menu').party.room);
check('код лобби — ZP и пять знаков', /^ZP[A-Z0-9]{5}$/.test(room), room);
await menu(B, (r) => window.__WORMS__.scene.getScene('Menu').joinParty(r), room);
await B.waitForTimeout(400);
await menu(C, (r) => window.__WORMS__.scene.getScene('Menu').joinParty(r), room);
const rosterOk = await Promise.all(pages.map((p) => p.waitForFunction(
  () => window.__WORMS__.scene.getScene('Menu').party?.roster.length === 3,
  null, { timeout: 15000 },
).then(() => true).catch(() => false)));
check('все трое видят состав из трёх', rosterOk.every(Boolean), rosterOk.join(','));
const names = await menu(B, () => window.__WORMS__.scene.getScene('Menu').party.people().map((p) => p.name));
check('имена дошли до гостя', names.join('|') === 'Игрок 1|Игрок 2|Игрок 3', names.join('|'));
const startBtn = await menu(C, () => Boolean(window.__WORMS__.scene.getScene('Menu').buttonHandlers?.['party-start']));
check('«Начать» есть только у создателя', !startBtn);

await menu(A, () => window.__WORMS__.scene.getScene('Menu').party.setSeats(4));
await A.waitForTimeout(300);
const began = await menu(A, () => window.__WORMS__.scene.getScene('Menu').startParty());
check('создатель начал бой', began);

await Promise.all(pages.map((p) => waitGame(p, 60000)));
await Promise.all(pages.map((p) => p.waitForFunction(
  () => window.__WORMS__.scene.getScene('Game').net?.connected === true, null, { timeout: 30000 },
)));
await Promise.all(pages.map((p) => p.waitForTimeout(1200)));

const info = (p) => p.evaluate(async () => {
  const mod = await import('/src/net/protocol.js');
  const s = window.__WORMS__.scene.getScene('Game');
  return {
    id: s.net.id,
    seed: s.seed,
    teams: s.match.teams.length,
    myTeam: s.net.myTeam,
    ctl: s.net.ctl.join(','),
    terrain: s.terrain.hash(),
    turn: s.turn.turnNumber,
    team: s.turn.currentTeam,
    worm: s.worms.indexOf(s.turn.activeWorm),
    hp: s.worms.map((w) => `${w.health}${w.alive ? '' : '†'}`).join(','),
    pos: s.worms.map((w) => `${Math.round(w.x)}:${Math.round(w.y)}`).join(','),
    state: s.turn.state,
    hash: mod.stateHash(mod.captureState(s)),
    right: s.canPlayerAct(),
  };
});

const live = () => pages.filter((_, i) => alive[i]);
await Promise.all(pages.map((p) => p.evaluate(async () => { window.__P = await import('/src/net/protocol.js'); })));
const infos = () => Promise.all(live().map(info));

let all = await infos();
check('у всех одно зерно', new Set(all.map((x) => x.seed)).size === 1, all.map((x) => x.seed).join('/'));
check('команд четыре (три человека и бот)', all.every((x) => x.teams === 4), all.map((x) => x.teams).join('/'));
check('места разные: 0, 1, 2', all.map((x) => x.myTeam).sort().join(',') === '0,1,2', all.map((x) => x.myTeam).join(','));
check('ход бота ведёт создатель', all.every((x) => x.ctl.split(',')[3] === all[0].id), all[0].ctl);
check('карта одинаковая', new Set(all.map((x) => x.terrain)).size === 1);
check('право хода ровно у одного', all.filter((x) => x.right).length === 1, all.map((x) => x.right).join(','));

const fire = (p) => p.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  s.hud.setHelp(false);
  const w = s.turn.activeWorm;
  const e = s.worms.find((o) => o.alive && o.team !== w.team);
  const dir = e && e.x < w.x ? -1 : 1;
  s.fireActiveWorm(dir * 430, -360);
});

/**
 * Дождаться следующего хода у всех. Состояние снимаем в первом же кадре
 * нового хода (window.__at): дальше бот следующего хода уже пойдёт, и у
 * зрителей его шаги отстают на сетевую задержку — позиции «разойдутся»
 * без всякого рассинхрона.
 */
const allNextTurn = (n) => Promise.all(live().map((p) => p.waitForFunction(
  (from) => {
    const s = window.__WORMS__.scene.getScene('Game');
    if (!(s.turn.turnNumber > from && ['aim', 'over'].includes(s.turn.state))) return false;
    const P = window.__P;
    window.__at = {
      hash: P.stateHash(P.captureState(s)),
      hp: s.worms.map((w) => `${w.health}${w.alive ? '' : '†'}`).join(','),
      pos: s.worms.map((w) => `${Math.round(w.x)}:${Math.round(w.y)}`).join(','),
    };
    return true;
  }, n, { timeout: 70000, polling: 'raf' },
))).catch(async (e) => {
  // Что у кого, когда ход не сменился, — без этого причину не найти
  for (const p of live()) {
    console.log(await p.evaluate(() => {
      const s = window.__WORMS__.scene.getScene('Game');
      return JSON.stringify({
        turn: s.turn.turnNumber, team: s.turn.currentTeam, state: s.turn.state, left: s.turn.timeLeft,
        ctl: s.net.ctl, my: s.net.myTeam, bot: s.isBotTurn(), wait: s.awaitingPeer(), act: s.canAct(),
      });
    }));
  }
  throw e;
});

/** Один ход: человек стреляет, за бота ждём; потом сверка у всех. */
async function playTurn(label) {
  all = await infos();
  const cur = all[0];
  if (cur.state === 'over') return false;
  const shooter = live().find((_, k) => all[k].myTeam === cur.team);
  if (shooter) await fire(shooter);
  await allNextTurn(cur.turn);
  const at = await Promise.all(live().map((p) => p.evaluate(() => window.__at)));
  await Promise.all(live().map((p) => p.waitForTimeout(300)));
  all = (await infos()).map((x, k) => ({ ...x, ...at[k] }));
  const same = (k) => new Set(all.map((x) => x[k])).size === 1;
  check(`${label} (команда ${cur.team}${shooter ? '' : ', бот'}): очередь одинакова`, same('turn') && same('team') && same('worm'),
    all.map((x) => `${x.turn}/${x.team}/${x.worm}`).join(' · '));
  check(`${label}: земля одинакова`, same('terrain'));
  check(`${label}: здоровье и позиции совпадают`, same('hp') && same('pos'), all.map((x) => x.hp).join(' | '));
  check(`${label}: свёртка состояния совпадает`, same('hash'), all.map((x) => x.hash).join(' / '));
  return true;
}

// Круг: трое людей и бот — каждый по ходу
for (let k = 1; k <= 4; k++) if (!(await playTurn(`ход ${k}`))) break;

// --- третий пропал: его команду ведёт бот создателя ---
all = await infos();
const cTeam = all[2].myTeam;
const cId = all[2].id;
await Promise.all([A, B].map((p) => p.evaluate(() => {
  window.__WORMS__.scene.getScene('Game').net.constructor.GONE_AFTER = 6;
})));
alive[2] = false;
await browsers[2].close();
const taken = await A.waitForFunction(
  ([id, team]) => {
    const n = window.__WORMS__.scene.getScene('Game').net;
    return n.gone.has(id) && n.ctl[team] === n.id;
  }, [cId, cTeam], { timeout: 30000 },
).then(() => true).catch(() => false);
check('ушедшего заменил бот создателя', taken);
const bSees = await B.waitForFunction(
  ([team, a]) => window.__WORMS__.scene.getScene('Game').net.ctl[team] === a,
  [cTeam, all[0].id], { timeout: 15000 },
).then(() => true).catch(() => false);
check('и второй знает, кто теперь ведёт', bSees);

// Играем, пока ход ушедшего не пройдёт (его играет бот у A)
let passed = false;
for (let k = 1; k <= 4 && !passed; k++) {
  all = await infos();
  if (all[0].state === 'over') { passed = true; break; }
  const wasC = all[0].team === cTeam;
  if (!(await playTurn(`без третьего, ход ${k}`))) break;
  if (wasC) passed = true;
}
check('ход ушедшего отыгран ботом, партия идёт дальше', passed);

check('нет ошибок и расхождений', errors.length === 0, errors.slice(0, 5).join(' | '));

await Promise.all(browsers.slice(0, 2).map((br) => br.close()));
console.log(failures.length
  ? `\nПРОВАЛЕНО: ${failures.length} — ${failures.join(', ')}`
  : '\nпроверки лобби пройдены');
process.exit(failures.length ? 1 : 0);
