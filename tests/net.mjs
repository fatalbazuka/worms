/**
 * Сетевой тест: два браузера играют одну партию.
 *
 *   node tests/run.mjs net
 *   node tests/net.mjs http://127.0.0.1:5173   (против уже поднятого сервера)
 *
 * Почему два браузера, а не две вкладки: фоновая вкладка получает от одного
 * до двух кадров в секунду (замерено: 25 кадров против 245 за то же время),
 * и физика в ней ползёт. Играть так нельзя и проверять нечем.
 *
 * Транспорт подставляется снаружи через window.WORMS_TRANSPORT: сообщения
 * ходят через сам тест, с задержкой, как в сети. Supabase для проверки
 * протокола не нужен — сессия про транспорт ничего не знает.
 */
import { chromium } from 'playwright';
import { checker, launchOptions, waitGame, watchErrors, advancedMenu } from './browser.mjs';

const URL = process.argv[2] || 'http://127.0.0.1:5173';
const ROOM = 'TESTRM';
const LAG = 40;          // мс в одну сторону — чтобы порядок сообщений не был идеальным

const { check, failures } = checker();
const errors = [];

const launch = () => chromium.launch(
  launchOptions(),
);

const browsers = [await launch(), await launch()];
const pages = [];

for (let i = 0; i < 2; i++) {
  const page = await browsers[i].newPage({
    viewport: { width: 1280, height: 720 }, hasTouch: true,
  });
  await advancedMenu(page);
  watchErrors(page, errors, `[${i}] `);
  page.on('console', (m) => {
    if (m.text().startsWith('[net] состояние разошлось')) errors.push(`[${i}] ${m.text()}`);
  });

  // Страница отдаёт сообщение сюда, тест кладёт его второй странице.
  // Ящики — по каналам: кроме комнаты игровая сцена коротко открывает
  // канал лобби (стук хозяину стола), и он не должен перетирать партию.
  await page.exposeFunction('__netOut', (room, msg) => {
    const other = 1 - i;
    setTimeout(() => {
      pages[other]?.evaluate(([r, m]) => globalThis.__netIn?.(r, m), [room, msg]).catch(() => {});
    }, LAG);
  });
  await page.addInitScript(() => {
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
  });

  // AFFIX=id (или none) — зафиксировать аффикс боя (core/battleAffix.js) у обоих
  const affix = process.env.AFFIX ? `&affix=${process.env.AFFIX}` : '';
  await page.goto(`${URL}/?biome=forest&seed=777&map=classic&room=${ROOM}${affix}`, { waitUntil: 'domcontentloaded' });
  pages.push(page);
}
const [A, B] = pages;

const ready = (p) => waitGame(p);
await Promise.all(pages.map(ready));

// --- знакомство ---
await Promise.all(pages.map((p) => p.waitForFunction(
  () => window.__WORMS__.scene.getScene('Game').net?.connected === true,
  null, { timeout: 30000 },
)));
await Promise.all(pages.map(ready));
await Promise.all(pages.map((p) => p.waitForTimeout(1200)));

const info = (p) => p.evaluate(async () => {
  const mod = await import('/src/net/protocol.js');
  const s = window.__WORMS__.scene.getScene('Game');
  return {
    seed: s.seed,
    myTeam: s.net.myTeam,
    terrain: s.terrain.hash(),
    turn: s.turn.turnNumber,
    team: s.turn.currentTeam,
    worm: s.worms.indexOf(s.turn.activeWorm),
    hp: s.worms.map((w) => `${w.health}${w.alive ? '' : '†'}`).join(','),
    pos: s.worms.map((w) => `${Math.round(w.x)}:${Math.round(w.y)}`).join(','),
    ammo: JSON.stringify(s.turn.ammo),
    solid: s.terrain.solid.reduce((a, v) => a + v, 0),
    state: s.turn.state,
    hash: mod.stateHash(mod.captureState(s)),
    // Огонь перчика в свёртку не идёт (формат заморожен) — сверяем сами
    fire: JSON.stringify((s.fire ?? []).map((f) => [f.x, f.y, f.turns])),
    fps: Math.round(s.game.loop.actualFps),
  };
});

/**
 * Выстрел в сторону соперника. weapon — id ствола: патрон даём сами (снимок
 * хода перенесёт его сопернику вместе с итогом).
 */
const fire = (p, weapon = null) => p.evaluate(async (id) => {
  const s = window.__WORMS__.scene.getScene('Game');
  s.hud.setHelp(false);
  const w = s.turn.activeWorm;
  if (id) {
    const { WEAPONS } = await import('/src/weapons/index.js');
    const i = WEAPONS.findIndex((x) => x.id === id);
    s.turn.ammo[s.turn.currentTeam][i] = Math.max(1, s.turn.ammo[s.turn.currentTeam][i] ?? 0);
    s.turn.setWeaponIndex(i);
  }
  const e = s.worms.find((o) => o.alive && o.team !== w.team);
  const dir = e && e.x < w.x ? -1 : 1;
  s.fireActiveWorm(dir * 430, -360);
}, weapon);

/** Дождаться, пока обе стороны придут к следующему ходу. */
const bothNextTurn = (n) => Promise.all(pages.map((p) => p.waitForFunction(
  (from) => {
    const s = window.__WORMS__.scene.getScene('Game');
    return s.turn.turnNumber > from && ['aim', 'over'].includes(s.turn.state);
  }, n, { timeout: 45000 },
)));

let a = await info(A), b = await info(B);
// Порог низкий намеренно: важно не «быстро», а «не придушено». Два
// браузера на программном рендере дают 7-10 кадров; фоновая
// вкладка давала 1-2 кадра в секунду — вот что этот порог ловит.
// Один замер ловил и минутную просадку нагруженной машины (тесты соседей),
// поэтому меряем несколько раз за ~6 с: придушенная вкладка не наберёт
// 5 кадров ни в одном замере, а неподавленная наберёт, как только отпустит
const fpsOf = (p) => p.evaluate(() => Math.round(window.__WORMS__.scene.getScene('Game').game.loop.actualFps));
let fpsA = a.fps, fpsB = b.fps;
for (let i = 0; i < 12 && (fpsA < 5 || fpsB < 5); i++) {
  await A.waitForTimeout(500);
  fpsA = Math.max(fpsA, await fpsOf(A));
  fpsB = Math.max(fpsB, await fpsOf(B));
}
check('ни одна сторона не придушена по кадрам', fpsA >= 5 && fpsB >= 5,
  `${fpsA} / ${fpsB} fps (первый замер ${a.fps} / ${b.fps})`);
check('оба клиента спарились', a.myTeam !== null && b.myTeam !== null,
  `${a.myTeam} / ${b.myTeam}`);
check('команды разные', a.myTeam !== b.myTeam, `${a.myTeam} vs ${b.myTeam}`);
check('зерно общее', a.seed === b.seed, `${a.seed} / ${b.seed}`);
check('карта одинаковая', a.terrain === b.terrain, `${a.terrain} / ${b.terrain}`);
check('очередь совпадает', a.turn === b.turn && a.team === b.team && a.worm === b.worm,
  `ход ${a.turn}/${b.turn}, команда ${a.team}/${b.team}, боец ${a.worm}/${b.worm}`);

const rights = await Promise.all(pages.map((p) => p.evaluate(
  () => window.__WORMS__.scene.getScene('Game').canPlayerAct(),
)));
check('право хода ровно у одного', rights.filter(Boolean).length === 1,
  `A=${rights[0]} B=${rights[1]}`);

// --- три хода по очереди ---
// --- живой ход: ходьба и прицел соперника видны до выстрела ---
// Раньше по сети уходил только выстрел, и зритель видел соперника
// застывшим до самого результата. Теперь позиция, прицел и заряд идут
// потоком, пока соперник думает.
{
  a = await info(A); b = await info(B);
  const shooter = a.team === a.myTeam ? A : B;
  const watcher = shooter === A ? B : A;
  const before = await watcher.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    const w = s.turn.activeWorm;
    return { x: Math.round(w.x), aim: s.aimAngle, timeLeft: s.turn.timeLeft };
  });
  await shooter.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    s.hud.setHelp(false);
    s.moveInput.right = true;
    s.adjustAim(0.35);
    // Заряд копится, пока «Огонь» нажат; кнопку держим, выстрел не отпускаем.
    // Полный заряд стреляет сам (через CHARGE_TIME), а зрителю под нагрузкой
    // нужно больше: держим заряд на половине, пока проверка не кончится
    s.moveInput.fire = true;
    window.__holdCharge = setInterval(() => { if (s.charge > 0.5) s.charge = 0.5; }, 20);
    setTimeout(() => { s.moveInput.right = false; }, 700);
  });
  // Зритель видит ход с задержкой (куски по 100 мс, запас показа, кадры
  // нагруженной машины): ждём, пока он догонит стрелка, — не фиксированную паузу
  const watchNow = () => watcher.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    const w = s.turn.activeWorm;
    return {
      x: Math.round(w.x), aim: s.aimAngle, remoteAim: s.remoteAim, remoteCharge: s.remoteCharge,
      crosshair: Boolean(s.aim.crosshair?.visible), timeLeft: s.turn.timeLeft,
    };
  });
  const shooterPos = () => shooter.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    return { x: Math.round(s.turn.activeWorm.x), aim: s.aimAngle, walking: s.moveInput.right };
  });
  let live = await watchNow();
  let shooterNow = await shooterPos();
  for (let i = 0; i < 40; i++) {
    if (!shooterNow.walking && live.x !== before.x && Math.abs(live.x - shooterNow.x) < 40
      && live.remoteAim && live.crosshair && Math.abs(live.aim - shooterNow.aim) < 0.05 && live.remoteCharge > 0) break;
    await watcher.waitForTimeout(150);
    live = await watchNow();
    shooterNow = await shooterPos();
  }
  await shooter.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    clearInterval(window.__holdCharge);
    // Сначала гасим заряд, потом отпускаем кнопку: иначе отпускание — выстрел
    s.cancelCharge();
    s.moveInput.fire = false;
    s.moveInput.right = false;
  });
  check('зритель видит, как соперник идёт', live.x !== before.x && Math.abs(live.x - shooterNow.x) < 40,
    `было ${before.x}, у стрелка ${shooterNow.x}, у зрителя ${live.x}`);
  check('зритель видит прицел соперника', live.remoteAim && live.crosshair
    && Math.abs(live.aim - shooterNow.aim) < 0.05, `угол ${live.aim.toFixed(2)} / ${shooterNow.aim.toFixed(2)}`);
  check('и его заряд', live.remoteCharge > 0, `заряд ${live.remoteCharge}`);
  check('часы хода у зрителя идут по часам соперника', Number.isFinite(live.timeLeft) && live.timeLeft <= 30);
  await Promise.all(pages.map((p) => p.waitForTimeout(500)));
}

for (let round = 1; round <= 3; round++) {
  a = await info(A); b = await info(B);
  const shooter = a.team === a.myTeam ? A : B;
  const watcher = shooter === A ? B : A;
  const solidBefore = (await info(watcher)).solid;

  // Второй ход — перчиком: огонь живёт дольше хода и едет в снимке
  await fire(shooter, round === 2 ? 'pepper' : null);

  if (round === 1) {
    const replayed = await watcher.waitForFunction(
      () => window.__WORMS__.scene.getScene('Game').projectiles.length > 0,
      null, { timeout: 8000 },
    ).then(() => true).catch(() => false);
    check('чужой выстрел проигрывается снарядом, а не телепортом', replayed);
  }

  await bothNextTurn(a.turn);
  await Promise.all(pages.map((p) => p.waitForTimeout(700)));

  a = await info(A); b = await info(B);
  const w = await info(watcher);
  check(`ход ${round}: очередь одинакова`,
    a.turn === b.turn && a.team === b.team && a.worm === b.worm,
    `ход ${a.turn}/${b.turn}, боец ${a.worm}/${b.worm}`);
  check(`ход ${round}: земля одинакова`, a.terrain === b.terrain,
    `${a.terrain} / ${b.terrain}`);
  check(`ход ${round}: воронка появилась и у зрителя`, w.solid < solidBefore,
    `${solidBefore} → ${w.solid}`);
  check(`ход ${round}: здоровье и позиции совпадают`,
    a.hp === b.hp && a.pos === b.pos, `${a.hp} | ${b.hp}`);
  check(`ход ${round}: патроны совпадают`, a.ammo === b.ammo, `${a.ammo} / ${b.ammo}`);
  check(`ход ${round}: свёртка состояния совпадает`, a.hash === b.hash,
    `${a.hash} / ${b.hash}`);
  check(`ход ${round}: огонь перчика одинаков у обоих`, a.fire === b.fire && (round !== 2 || a.fire !== '[]'),
    `${a.fire} / ${b.fire}`);
  check(`ход ${round}: ходят по очереди`, a.team !== a.myTeam || b.team !== b.myTeam);
}

// --- ссылка-приглашение ---
// --- переподключение: B перезапускается посреди партии ---
// На телефоне это обычное дело: свернули Telegram, погас экран, Mini App
// перезапустился. Вернувшийся обязан прийти под тем же именем, взять ту же
// команду и получить всю партию снимком — включая воронки с начала.
a = await info(A); b = await info(B);
const teamBefore = b.myTeam;
await B.reload({ waitUntil: 'domcontentloaded' });
const backPaired = await B.waitForFunction(
  () => window.__WORMS__?.scene.isActive('Game')
    && window.__WORMS__.scene.getScene('Game').net?.connected === true
    && window.__WORMS__.scene.getScene('Game').net.synced === true,
  null, { timeout: 40000 },
).then(() => true).catch(() => false);
check('после перезагрузки B снова спарился и получил состояние', backPaired);
await Promise.all(pages.map((p) => p.waitForTimeout(900)));
a = await info(A); b = await info(B);
check('вернувшийся получил ту же команду', b.myTeam === teamBefore, `${teamBefore} → ${b.myTeam}`);
check('зерно то же', a.seed === b.seed, `${a.seed} / ${b.seed}`);
check('земля восстановлена из истории воронок', a.terrain === b.terrain, `${a.terrain} / ${b.terrain}`);
check('очередь, здоровье и позиции совпали',
  a.turn === b.turn && a.team === b.team && a.hp === b.hp && a.pos === b.pos,
  `ход ${a.turn}/${b.turn}, ${a.hp} / ${b.hp}`);
check('свёртка совпала', a.hash === b.hash, `${a.hash} / ${b.hash}`);
check('A не считает соперника ушедшим', !(await A.evaluate(
  () => window.__WORMS__.scene.getScene('Game').net.peerLost)));

// И партия продолжается: ещё один ход после возвращения
{
  const shooter = a.team === a.myTeam ? A : B;
  await fire(shooter);
  await bothNextTurn(a.turn);
  await Promise.all(pages.map((p) => p.waitForTimeout(700)));
  a = await info(A); b = await info(B);
  check('после возвращения партия продолжается синхронно',
    a.turn === b.turn && a.hash === b.hash, `ход ${a.turn}/${b.turn}, ${a.hash} / ${b.hash}; hp ${a.hp} | ${b.hp}; pos ${a.pos} | ${b.pos}; `
      + `патроны ${a.ammo === b.ammo ? 'те же' : `${a.ammo} | ${b.ammo}`}; земля ${a.terrain === b.terrain ? 'та же' : 'другая'}; огонь ${a.fire} | ${b.fire}`);
}

const link = await A.evaluate(() => window.__WORMS__.scene.getScene('Game').inviteLink());
check('ссылка-приглашение содержит комнату', link.includes(`room=${ROOM}`), link);

// --- до полного снимка ходить нельзя ---
// Поздний снимок соперника применяется безусловно и стирает сделанное
// (раньше так «откатывался» удар в начале боя). Пока synced ложь — хода нет.
{
  a = await info(A);
  const shooter = a.team === a.myTeam ? A : B;
  await shooter.waitForFunction(() => window.__WORMS__.scene.getScene('Game').canPlayerAct(),
    null, { timeout: 15000 }).catch(() => {});
  const gate = await shooter.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    const before = s.canPlayerAct();
    s.net.synced = false;
    const unsynced = s.canPlayerAct();
    s.net.synced = true;
    return { before, unsynced, after: s.canPlayerAct() };
  });
  check('без полного снимка соперника ход закрыт', gate.before && !gate.unsynced && gate.after,
    JSON.stringify(gate));
}

// --- третий за спаренным столом ---
// Двое вошли за один стол почти разом: хозяин спарился с первым, второго
// нельзя принять за «вернувшегося соперника» — ему «стол занят».
{
  const res = await A.evaluate(async () => {
    const { COMPAT } = await import('/src/net/compat.js');
    const net = window.__WORMS__.scene.getScene('Game').net;
    const sent = [];
    const send = net.transport.send.bind(net.transport);
    net.transport.send = (m) => { sent.push(m); send(m); };
    const was = { peer: net.peerId, opp: net.opponent?.name };
    globalThis.__netIn('TESTRM', {
      type: 'hello', id: 'zz-third', seed: 1, v: COMPAT, name: 'Третий', rating: 1500,
      pid: 'third-pid', paired: false, team: null, from: 'tx-third',
    });
    net.transport.send = send;
    return { was, peer: net.peerId, opp: net.opponent?.name, full: sent.some((m) => m.type === 'full' && m.to === 'zz-third'),
      hello: sent.some((m) => m.type === 'hello') };
  });
  check('третий не заменил соперника', res.peer === res.was.peer && res.opp === res.was.opp, JSON.stringify(res));
  check('третьему ответили «стол занят», не приветствием', res.full && !res.hello, JSON.stringify(res));
  // Получивший отказ уходит в «Онлайн» (B здесь играет роль третьего)
  await B.evaluate(() => {
    const net = window.__WORMS__.scene.getScene('Game').net;
    globalThis.__netIn('TESTRM', { type: 'full', to: net.id, from: 'tx-host' });
  });
  const back = await B.waitForFunction(() => window.__WORMS__.scene.isActive('Menu')
    && !window.__WORMS__.scene.isActive('Game'), null, { timeout: 10000 }).then(() => true).catch(() => false);
  check('получивший отказ вернулся в меню', back);
}

check('нет ошибок и расхождений', errors.length === 0, errors.slice(0, 5).join(' | '));

await Promise.all(browsers.map((br) => br.close()));
console.log(failures.length
  ? `\nПРОВАЛЕНО: ${failures.length} — ${failures.join(', ')}`
  : '\nсетевые проверки пройдены');
process.exit(failures.length ? 1 : 0);
