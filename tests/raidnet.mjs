/**
 * «Пати на босса» вдвоём по сети: два браузера в одной комнате, бьются боты за
 * обоих (каждый — на своём телефоне), всё остальное настоящее.
 *
 *   node tests/run.mjs raidnet
 *   node tests/raidnet.mjs http://127.0.0.1:5173 kraken,doll 10   (боссы и ходов на каждого)
 *
 * Что ловит: рассинхрон босса. Ход считает только ведущий, второй смотрит запись и
 * принимает снимок (game/raid.js captureRaid/applyRaid) — после каждого хода у
 * обоих должны совпасть бойцы, сбитые, чудища с памятью и их позы.
 */
import { chromium } from 'playwright';
import { checker, launchOptions, waitGame, waitMenu, watchErrors, advancedMenu } from './browser.mjs';

const URL = process.argv[2] || 'http://127.0.0.1:5173';
const BOSSES = (process.argv[3] || 'robot').split(',');
const TURNS = Number(process.argv[4] || 6);
const LAG = 40;

const { check, failures } = checker();
const errors = [];

async function battle(boss) {
  const pages = [];
  const browser = await chromium.launch(launchOptions());
  for (let i = 0; i < 2; i++) {
    const ctx = await browser.newContext({ viewport: { width: 640, height: 360 }, hasTouch: true });
    const page = await ctx.newPage();
    await advancedMenu(page);
    watchErrors(page, errors, `[${boss} ${i}] `);
    page.on('console', (m) => { if (m.text().startsWith('[net] состояние разошлось')) errors.push(`[${boss} ${i}] ${m.text()}`); });
    await page.exposeFunction('__netOut', (room, msg) => {
      setTimeout(() => pages[1 - i]?.evaluate(([r, m]) => globalThis.__netIn?.(r, m), [room, msg]).catch(() => {}), LAG);
    });
    await page.addInitScript((n) => {
      globalThis.__inboxes = new Map();
      globalThis.__netIn = (room, msg) => globalThis.__inboxes.get(room)?.(msg);
      globalThis.WORMS_TRANSPORT = () => ({
        id: `p${Math.random().toString(36).slice(2, 8)}`,
        async connect(room, onMessage) { this.room = room; globalThis.__inboxes.set(room, onMessage); },
        send(msg) { globalThis.__netOut(this.room, { ...msg, from: this.id }); },
        close() { globalThis.__inboxes.delete(this.room); },
      });
      localStorage.setItem('worms.player.v1', JSON.stringify({ id: `raid${n}`, name: `Игрок ${n + 1}`, rating: 1000, wins: 0, losses: 0 }));
    }, i);
    await page.goto(`${URL}/?biome=forest`, { waitUntil: 'domcontentloaded' });
    pages.push(page);
  }
  const [A, B] = pages;
  await Promise.all(pages.map((p) => waitMenu(p)));
  await A.evaluate((b) => window.__WORMS__.scene.getScene('Menu').createParty(b), boss);
  await A.waitForFunction(() => window.__WORMS__.scene.getScene('Menu').party?.room, null, { timeout: 15000 });
  const room = await A.evaluate(() => window.__WORMS__.scene.getScene('Menu').party.room);
  await B.evaluate((r) => window.__WORMS__.scene.getScene('Menu').joinParty(r), room);
  const met = await Promise.all(pages.map((p) => p.waitForFunction(
    () => window.__WORMS__.scene.getScene('Menu').party?.roster.length === 2, null, { timeout: 15000 },
  ).then(() => true, () => false)));
  check(`${boss}: оба в комнате`, met.every(Boolean));
  await A.evaluate(() => window.__WORMS__.scene.getScene('Menu').startParty());
  await Promise.all(pages.map((p) => waitGame(p, 60000)));
  await Promise.all(pages.map((p) => p.waitForFunction(() => window.__WORMS__.scene.getScene('Game').net?.connected === true, null, { timeout: 30000 })));

  // За человека играет бот его места; вид — в первом кадре нового хода (как в party.mjs)
  await Promise.all(pages.map((p) => p.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    const { net } = s;
    s.hud.setHelp(false);
    s.botFor = (team) => (net.connected && net.drives(team) ? s.bots[team] : null);
    // Босс слабый у обоих одинаково: за несколько ходов дойдёт до ярости, смены тела и гибели
    for (const m of s.monsters) m.hp = Math.ceil(m.hp * 0.3);
    window.__look = () => {
      const r = s.captureRaid();
      return {
        бойцы: s.worms.map((w) => `${w.alive ? w.health : 'x'}${w.ko ? `K${w.ko}` : ''}`).join(' '),
        бой: JSON.stringify({ ...r, mon: 0 }),
        чудища: r.mon.map((m) => `${m.k}#${m.id} ${m.hp}/${m.max} ${JSON.stringify(m.mem)}`).sort().join(' | '),
        места: Object.fromEntries([...r.mon.map((m) => [m.id, [m.x, m.y]]), ...s.worms.filter((w) => w.alive).map((w, i) => [`боец ${i}`, [w.x, w.y]])]),
        земля: String(s.terrain.hash()),
      };
    };
    // Поза — по памяти: сходится, когда доиграли замахи
    window.__poses = () => s.monsters.filter((m) => m.alive).map((m) => `${m.rid} ${m.imageKey} ${(m.extras ?? []).map((e) => (e?.visible ? e.texture?.key ?? '*' : '-')).join(',')} ${m.label?.text ?? ''}`).sort().join(' | ');
  })));

  for (let k = 1; k <= TURNS; k++) {
    const from = await A.evaluate(() => window.__WORMS__.scene.getScene('Game').turn.turnNumber);
    const at = await Promise.all(pages.map((p) => p.waitForFunction((n) => {
      const s = window.__WORMS__.scene.getScene('Game');
      return (s.turn.turnNumber > n && s.turn.state === 'aim') || s.turn.state === 'over' ? window.__look() : null;
    }, from, { timeout: 90000, polling: 'raf' }).then((h) => h.jsonValue())));
    const poses = await Promise.all(pages.map((p) => p.evaluate(() => new Promise((ok) => { setTimeout(() => ok(window.__poses()), 700); }))));
    // Места в снимке целые, дальше чудище и боец оседают на землю сами: пиксель-другой — не расхождение
    const [one, two] = at.map((v) => v.места);
    const near = Object.keys(one).every((id) => two[id] && one[id].every((v, i) => Math.abs(v - two[id][i]) <= 2.5));
    for (const v of at) v.места = near ? 'рядом' : JSON.stringify(v.места);
    const bad = Object.keys(at[0]).filter((q) => at[0][q] !== at[1][q]);
    check(`${boss} ход ${k}: бой у обоих один`, !bad.length, bad.map((q) => `${q}: ${at[0][q]} ≠ ${at[1][q]}`).join('\n'));
    check(`${boss} ход ${k}: и выглядит одинаково`, poses[0] === poses[1], poses[0] === poses[1] ? '' : `${poses[0]}\n≠ ${poses[1]}`);
    if (await A.evaluate(() => window.__WORMS__.scene.getScene('Game').turn.state === 'over')) break;
  }
  await browser.close();
}

for (const boss of BOSSES) await battle(boss);
check('ошибок страниц нет', !errors.length, [...new Set(errors)].slice(0, 6).join('\n'));
console.log(failures.length ? `\nПРОВАЛЕНО: ${failures.length} — ${failures.join(', ')}` : '\nвсё ок');
process.exit(failures.length ? 1 : 0);
