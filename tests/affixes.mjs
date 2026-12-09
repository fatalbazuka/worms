/**
 * Аффиксы боя (core/battleAffix.js, entities/BattleAffix.js, entities/affixes/*):
 * выбор от зерна и где их нет, а потом стенд на каждый аффикс — бой на
 * «Островках» с аффиксом, зафиксированным адресом (?affix=id), и проверка,
 * что эффект реально срабатывает и влияет: остров сдвинулся и боец уехал с
 * ним, источник вылечил, высота дала +25%, мины лежат, метеориты и молния
 * легли в метки, тяжесть ослабла, воронка шире, ветер сильный и меняет сторону.
 * Фазу конца хода стенд зовёт напрямую (BattleAffix.endTurn) — так же, как её
 * зовёт TurnManager у ходившего; сетевую сходимость проверяют duel и net.
 *
 *   node tests/run.mjs affixes
 *   node tests/affixes.mjs http://127.0.0.1:5173
 *   AFFIX_SHOTS=папка node tests/affixes.mjs …   — по кадру на аффикс (390×844)
 */
import { chromium } from 'playwright';
import { checker, launchOptions, waitMenu, waitGame, watchErrors, advancedMenu } from './browser.mjs';
import { pickBattleAffix, battleAffixOf, ROTATION, BATTLE_AFFIXES } from '../src/core/battleAffix.js';

const URL = process.argv[2] || 'http://127.0.0.1:5173';
const SHOTS = process.env.AFFIX_SHOTS || null;
const { check, failures } = checker();

// ------------------------------------------------------------ выбор (node)

{
  const n = 4000;
  const count = {};
  for (let s = 1; s <= n; s++) {
    const id = pickBattleAffix(s * 7919, { hasIsles: true }) ?? 'none';
    count[id] = (count[id] ?? 0) + 1;
  }
  const none = count.none / n;
  check('примерно каждый пятый бой — без аффикса', !ROTATION.length || none > 0.16 && none < 0.24, `${Math.round(none * 100)}%`);
  check('каждый аффикс ротации выпадает', ROTATION.every((id) => count[id] > n * 0.05),
    ROTATION.map((id) => `${id} ${count[id] ?? 0}`).join(', '));
  check('без островков «Плывущие острова» не выпадают',
    Array.from({ length: 500 }, (_, i) => pickBattleAffix(i * 31 + 1, { hasIsles: false })).every((id) => id !== 'isles'));
  check('выбор от зерна — одно и то же', pickBattleAffix(123456, { hasIsles: true }) === pickBattleAffix(123456, { hasIsles: true }));
  check('rules.affix false/нет — без аффикса', battleAffixOf({ affix: false }, 5) === null && battleAffixOf({}, 5) === null);
  const [a1, a2] = [ROTATION.at(-1), ROTATION.find((id) => !BATTLE_AFFIXES[id].isles)];
  check('rules.affix id и ?affix=… фиксируют', (!a1 || battleAffixOf({ affix: a1 }, 5, { hasIsles: true }) === a1)
    && (!a2 || battleAffixOf({ affix: true }, 5, { forced: a2 }) === a2) && battleAffixOf({ affix: true }, 5, { forced: 'none' }) === null);
  check('у каждого аффикса ротации есть имя и строка', ROTATION.every((id) => BATTLE_AFFIXES[id]?.name && BATTLE_AFFIXES[id]?.tip));
}

// ------------------------------------------------------------ где включён

const M = await import('../src/core/match.js');
const D = await import('../src/net/duel.js').catch(() => null);
check('бой с ботом и сетевые бои — с аффиксом от зерна', M.towerMatch('fighter').rules.affix === true
  && M.onlineMatch().rules.affix === true && M.fallbackMatch().rules.affix === true && M.partyMatch().rules.affix === true);
check('новичок, «Полигон», обучение, «Задачи», «Подъём», испытания, «Башня дня» — без аффикса',
  !M.rookieMatch().rules.affix && !M.rangeMatch().rules.affix && !M.tutorialMatch().rules.affix
  && !M.ascentMatch('up-1').rules.affix && !M.challengeMatch('first').rules.affix && !M.dailyMatch('2026-12-09').rules.affix);
if (D) {
  check('дуэль: правила 8 — с аффиксом, начатые раньше — без',
    D.duelMatch({ id: 1, seed: 5, rules: 8 }).rules.affix === true && D.duelMatch({ id: 1, seed: 5, rules: 7 }).rules.affix === false);
}

// ------------------------------------------------------------ стенды (браузер)

const browser = await chromium.launch(launchOptions());
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await advancedMenu(page);
const errors = [];
watchErrors(page, errors);

/** Бой «Островков» вдвоём на одном телефоне с аффиксом id, зерно seed. */
async function battle(id, seed = 4242) {
  await page.goto(`${URL}/?seed=${seed}&affix=${id}`, { waitUntil: 'domcontentloaded' });
  await waitMenu(page);
  await page.evaluate(async () => {
    const m = await import('/src/core/match.js');
    window.__WORMS__.scene.getScene('Menu').start(m.islandsMatch(null));
  });
  await waitGame(page);
  return page.evaluate(() => {
    const s = window.__WORMS__.scene.getScene('Game');
    return { id: s.battleAffix?.id ?? null, badge: s.battleAffix?.badge.length ?? 0 };
  });
}

/** Подождать, пока фаза аффикса доиграет: сдвиги, снаряды с неба, взрывы. */
const quiet = () => page.waitForFunction(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  return !s.battleAffix.busy && s.projectiles.length === 0;
}, null, { timeout: 15000 }).catch(() => {});

async function shot(id) {
  if (!SHOTS) return;
  await page.evaluate(() => window.__WORMS__.scene.getScene('Game').battleAffix.showCard(4000));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/${id}.png` });
}

const STANDS = {
  async isles() {
    const r = await page.evaluate(async () => {
      const s = window.__WORMS__.scene.getScene('Game');
      const ba = s.battleAffix, t = s.terrain;
      const m = ba.data.movers[0];
      const z = t.isleRect(m.i);
      const w = s.worms[0];
      const cx = Math.round(z.x + z.w / 2);
      w.x = cx; w.y = t.surfaceYAt(cx, z.y) - 1; w.vx = 0; w.vy = 0; w.fallStartY = w.y;
      await new Promise((ok) => setTimeout(ok, 500));
      const x0 = w.x, ox0 = t.isles[m.i].ox, solid0 = t.solid.reduce((a, v) => a + v, 0);
      s.explosionLog = [];
      ba.endTurn(5);
      for (let k = 0; k < 100 && ba.busy; k++) await new Promise((ok) => setTimeout(ok, 100));
      const out = {
        movers: ba.data.movers.length, dx: Math.round(w.x - x0), dox: t.isles[m.i].ox - ox0,
        solidSame: solid0 === t.solid.reduce((a, v) => a + v, 0), onIsle: Math.abs(w.y - (t.surfaceYAt(Math.round(w.x), z.y) - 1)) <= 3,
        log: s.explosionLog.filter((e) => e.isle != null).length, hp: w.health,
      };
      // Откат показа: точка отката, сдвиг, откат — островок на прежнем месте
      const before = t.isles[m.i].ox;
      t.checkpoint();
      t.moveIsle(m.i, before + 56);
      t.rollback();
      out.rollback = t.isles[m.i].ox === before && t.solid.reduce((a, v) => a + v, 0) === solid0;
      // Повтор журнала — та же земля: свёртка до и после «пересборки»
      const { turnHashOf } = await import('/src/net/hash.js');
      const { captureState, applyState } = await import('/src/net/protocol.js');
      const st = captureState(s);
      const h0 = turnHashOf(st, t);
      t.checkpoint(); t.moveIsle(m.i, before - 56); // «показ» разошёлся
      st.explosions = [{ isle: m.i, ox: before }];
      applyState(s, st);
      out.replay = turnHashOf(captureState(s), t) === h0 && t.isles[m.i].ox === before;
      out.cap = JSON.stringify(ba.capture()).length;
      return out;
    });
    check('острова: ездят несколько', r.movers >= 2, `${r.movers}`);
    check('острова: островок сдвинулся на шаг', Math.abs(r.dox) === 56, `${r.dox}`);
    check('острова: боец уехал вместе с ним и стоит на нём', r.dx === r.dox && r.onIsle, `боец ${r.dx}, островок ${r.dox}`);
    check('острова: земли не прибыло и не убыло', r.solidSame);
    check('острова: сдвиги в журнале хода', r.log >= 1, `${r.log}`);
    check('острова: точка отката возвращает островок', r.rollback);
    check('острова: снимок собирает ту же землю', r.replay);
  },

  async height() {
    const r = await page.evaluate(() => {
      const s = window.__WORMS__.scene.getScene('Game');
      const [a, , b] = s.worms;
      const cfg = { radius: 0, damageRadius: 60, damage: 40, knockback: 0 };
      const hit = (dy) => {
        s.battleAffix.shot = null;
        a.y = b.y - dy; a.x = b.x - 300;
        b.health = 100;
        s._blastWorms(b.x, b.centerY, cfg, a);
        return 100 - b.health;
      };
      return { flat: hit(0), up: hit(200) };
    });
    check('высота: сверху урон +25%', r.up === Math.round(r.flat * 1.25), `${r.flat} → ${r.up}`);
  },

  async source() {
    const r = await page.evaluate(() => {
      const s = window.__WORMS__.scene.getScene('Game');
      const ba = s.battleAffix;
      const p = ba.data.src[0];
      const w = s.turn.activeWorm;
      w.x = p.x; w.y = p.y - 1; w.health = 50;
      ba.endTurn(4);
      const near = w.health;
      w.x = p.x + 300; w.health = 50;
      ba.endTurn(5);
      return { n: ba.data.src.length, near, far: w.health, danger: ba.danger(p.x, p.y) };
    });
    check('источник: на карте есть', r.n >= 1, `${r.n}`);
    check('источник: закончил ход рядом — +12', r.near === 62, `${r.near}`);
    check('источник: далеко — не лечит', r.far === 50, `${r.far}`);
    check('источник: бот его хочет', r.danger < 0);
  },

  async gale() {
    const r = await page.evaluate(() => {
      const s = window.__WORMS__.scene.getScene('Game');
      const out = [];
      const keep = s.turn.turnNumber;
      for (let n = 2; n <= 9; n++) {
        s.turn.turnNumber = n;
        s.beginTurnRandom(n);
        s.rollWind();
        out.push(Math.round(s.wind));
      }
      s.turn.turnNumber = keep;
      return out;
    });
    const strong = r.every((v) => Math.abs(v) >= 210);
    // Ходы одной команды — через один: у неё ветер каждый раз другой
    const flips = [0, 1].every((k) => r.filter((_, i) => i % 2 === k).every((v, i, a) => i === 0 || Math.sign(v) !== Math.sign(a[i - 1])));
    check('шторм: ветер сильный', strong, r.join(' '));
    check('шторм: у каждого через ход — в другую сторону', flips, r.join(' '));
  },

  async fragile() {
    const r = await page.evaluate(() => {
      const s = window.__WORMS__.scene.getScene('Game');
      s.explosionLog = [];
      const x = 1000, y = s.terrain.surfaceYAt(1000, 1200) ?? 1300;
      s.explode(x, y, { radius: 30, damageRadius: 40, damage: 0, knockback: 0 }, null);
      return s.explosionLog.at(-1)?.r;
    });
    check('хрупкая земля: воронка в полтора раза шире', r === 45, `${r}`);
  },

  async mines() {
    const r = await page.evaluate(() => {
      const s = window.__WORMS__.scene.getScene('Game');
      const near = s.mines.some((m) => s.worms.some((w) => Math.hypot(w.x - m.x, w.y - m.y) < 140));
      return { n: s.mines.length, armed: s.mines.every((m) => m.armed), near };
    });
    check('минное поле: мины лежат с начала', r.n >= 4, `${r.n}`);
    check('минное поле: взведены и не под бойцами', r.armed && !r.near);
  },

  async meteors() {
    const r = await page.evaluate(async () => {
      const s = window.__WORMS__.scene.getScene('Game');
      const ba = s.battleAffix;
      ba.endTurn(3);
      const plans = ba.plans.map((p) => ({ x: p.x, y: p.y }));
      const marks = ba.planViews.length;
      const danger = plans.length ? ba.danger(plans[0].x, plans[0].y - 1) : 0;
      ba.endTurn(4);
      const waiting = ba.plans.length;
      s.explosionLog = [];
      ba.endTurn(5);
      await new Promise((ok) => setTimeout(ok, 300));
      return { plans, marks, danger, waiting };
    });
    await quiet();
    const after = await page.evaluate(() => {
      const s = window.__WORMS__.scene.getScene('Game');
      return { left: s.battleAffix.plans.length, booms: s.explosionLog.map((e) => ({ x: e.x, y: e.y })) };
    });
    const landed = r.plans.every((p) => after.booms.some((b) => Math.hypot(b.x - p.x, b.y - p.y) < 40));
    check('метеориты: метки за круг до удара', r.plans.length === 2 && r.marks >= 2 && r.waiting === 2, JSON.stringify(r.plans));
    check('метеориты: бот обходит метку', r.danger > 0);
    check('метеориты: упали в метки', after.left === 0 && landed, JSON.stringify(after.booms));
  },

  async storm() {
    const r = await page.evaluate(async () => {
      const s = window.__WORMS__.scene.getScene('Game');
      const ba = s.battleAffix;
      const top = s.worms.filter((w) => w.alive).reduce((a, b) => (b.y < a.y ? b : a));
      ba.endTurn(4);
      const p = ba.plans[0];
      top.health = 100;
      ba.endTurn(5);
      ba.endTurn(6);
      await new Promise((ok) => setTimeout(ok, 400));
      return { p, x: Math.round(top.x), hp: top.health };
    });
    check('гроза: метка у самого высокого', r.p && Math.abs(r.p.x - r.x) <= 2, JSON.stringify(r.p));
    check('гроза: молния ударила того, кто остался', r.hp < 100, `${r.hp}`);
  },

  async gravity() {
    const r = await page.evaluate(async () => {
      const { CFG } = await import('/src/config.js');
      const s = window.__WORMS__.scene.getScene('Game');
      const base = s._baseGravity();
      s.beginTurnRandom(7);
      const low = CFG.GRAVITY / base;
      s.beginTurnRandom(8);
      return { low, back: CFG.GRAVITY / base };
    });
    check('скачок гравитации: на 7-м ходу тяжесть вдвое слабее', Math.abs(r.low - 0.5) < 1e-9, `${r.low}`);
    check('скачок гравитации: потом возвращается', Math.abs(r.back - 1) < 1e-9, `${r.back}`);
  },
};

for (const id of ROTATION) {
  const b = await battle(id);
  check(`${id}: аффикс в бою и значок в HUD`, b.id === id && b.badge > 0, JSON.stringify(b));
  if (b.id !== id) continue;
  await shot(id);
  await STANDS[id]?.();
}

// Бой с новичком — без аффикса, даже с ?affix в адресе: правила партии решают
await page.goto(`${URL}/?seed=4242&affix=storm`, { waitUntil: 'domcontentloaded' });
await waitMenu(page);
await page.evaluate(async () => {
  const m = await import('/src/core/match.js');
  window.__WORMS__.scene.getScene('Menu').start(m.rookieMatch());
});
await waitGame(page);
check('бой с новичком — без аффикса', await page.evaluate(() => window.__WORMS__.scene.getScene('Game').battleAffix === null));

check('нет ошибок в консоли', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failures.length ? `\nПРОВАЛЕНО: ${failures.length} — ${failures.join(', ')}` : '\nаффиксы боя: всё работает');
process.exit(failures.length ? 1 : 0);
