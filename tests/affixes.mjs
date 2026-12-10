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
    await STANDS.islesNovel();
  },

  /**
   * Острова и оружие COMPAT 8 (game/novel.js): насыпь «Кома земли» на
   * островке едет с ним целиком, насыпь на пути — островок разворачивается,
   * метка «Маяка» едет с островком и удар падает в неё; воронки до и после
   * сдвига. Каждый «ход» — под точкой отката, потом applyState по журналу
   * (как у зрителя): земля и свёртка те же, что у ходившего.
   */
  async islesNovel() {
    const r = await page.evaluate(async () => {
      const s = window.__WORMS__.scene.getScene('Game');
      const ba = s.battleAffix, t = s.terrain;
      const { turnHashOf } = await import('/src/net/hash.js');
      const { captureState, applyState } = await import('/src/net/protocol.js');
      const sum = () => t.solid.reduce((a, v) => a + v, 0);
      const wait = async () => { for (let k = 0; k < 100 && ba.busy; k++) await new Promise((ok) => setTimeout(ok, 100)); };
      const effDir = (m) => (Math.abs(t.isles[m.i].ox + 56 * m.dir) > 168 ? -m.dir : m.dir);
      // Один «ход»: act() под точкой отката, фаза конца хода, потом показ
      // зрителя — applyState по журналу хода от земли до хода
      const turn = async (n, act) => {
        t.checkpoint();
        s.explosionLog = [];
        const res = await act();
        ba.endTurn(n);
        await wait();
        const st = captureState(s);
        const h0 = turnHashOf(st, t), solid0 = t.solid.slice(), oxs = t.isles.map((z) => z.ox);
        const log = s.explosionLog.slice();
        st.explosions = log;
        applyState(s, st);
        let sd = 0, sx = -1, sy = -1;
        t.solid.forEach((v, k) => { if (v !== solid0[k]) { sd++; sx = k % t.width; sy = (k - sx) / t.width; } });
        const hs = turnHashOf(captureState(s), t) === h0, os = t.isles.every((z, k) => z.ox === oxs[k]);
        const same = hs && !sd && os;
        return { ...res, same, log, why: same ? '' : `hash ${hs} solid ${sd} @${sx},${sy} ox ${os} log ${JSON.stringify(log)}` };
      };
      const out = {};
      // Ход не кончается сам, пока идут проверки (иначе новый ход сотрёт журнал)
      s.turn.timeLeft = 9999;
      const m = ba.data.movers[0];

      // 1. Насыпь на островке + воронка на нём до сдвига
      {
        const z = t.isleRect(m.i);
        const cx = Math.round(z.x + z.w / 2), sy = t.surfaceYAt(cx, z.y);
        const d = effDir(m), ox0 = t.isles[m.i].ox, n0 = sum();
        const ex = d > 0 ? z.x + 6 : z.x + z.w - 7, ey = Math.round(z.y + z.h / 2);
        const res = await turn(11, async () => {
          s.explode(Math.round(z.x + 12), Math.round(t.surfaceYAt(Math.round(z.x + 12), z.y)), { radius: 14, damageRadius: 0, damage: 0, knockback: 0 });
          s.buildEarth(cx, sy, 30);
          // И сбоку, с хвоста по ходу: насыпь торчит за рамку островка
          s.buildEarth(ex, ey, 30);
          return { n1: sum(), side0: t.solidAt(ex - 21 * d, ey) };
        });
        const dox = t.isles[m.i].ox - ox0;
        out.fill = {
          d, dox, same: res.same, why: res.why, kept: res.n1 === sum(),
          // Верх насыпи (выше запаса R) уехал вместе с островком, на старом месте — пусто
          leftover: dox ? t.solidAt(cx, sy - 26) || t.solidAt(ex - 21 * d, ey) : null,
          moved: t.solidAt(cx + dox, sy - 26) && t.solidAt(ex - 21 * d + dox, ey) && res.side0,
          order: res.log.map((e) => (e.f ? 'f' : e.isle != null ? 'i' : 'c')).join(''),
          grew: n0 < res.n1,
        };
      }
      // 4. Воронка по островку после сдвига и ещё один сдвиг
      {
        const z = t.isleRect(m.i);
        const x = Math.round(z.x + z.w / 2) - 20;
        const ox0 = t.isles[m.i].ox;
        const res = await turn(12, async () => {
          s.explode(x, Math.round(t.surfaceYAt(x, z.y)), { radius: 18, damageRadius: 0, damage: 0, knockback: 0 });
          return {};
        });
        out.crater = { same: res.same, why: res.why, dox: t.isles[m.i].ox - ox0 };
      }
      // 2. Насыпь на пути другого островка: дальше той стороны не едет
      {
        const m2 = ba.data.movers[1] ?? m;
        const d = effDir(m2), z = t.isleRect(m2.i), ox0 = t.isles[m2.i].ox;
        const fx = d > 0 ? z.x + z.w + 50 : z.x - 50, fy = Math.round(z.y + z.h / 2);
        const res = await turn(13, async () => { s.buildEarth(fx, fy, 30); return {}; });
        const dox = t.isles[m2.i].ox - ox0;
        out.block = { d, dox, same: res.same, blocked: t.isleBlocked(m2.i, 56 * d) || dox === -56 * d };
      }
      // 3. Метка «Маяка» на островке: едет с ним, снимок её помнит, удар — в неё
      {
        const z = t.isleRect(m.i);
        const cx = Math.round(z.x + z.w / 2) + 10, sy = t.surfaceYAt(cx, z.y);
        const ox0 = t.isles[m.i].ox;
        const res = await turn(14, async () => { s.addMark(cx, sy, s.worms[1], 'beacon', 3); return {}; });
        const dox = t.isles[m.i].ox - ox0;
        const after = s.marks[0];
        out.mark = { dox, same: res.same, x: after?.x, want: cx + dox, onGround: after && t.solidAt(after.x, after.y + 3) };
        // Ещё сдвиг после снимка (метка из applyNovel — снова «знает» островок)
        const ox1 = t.isles[m.i].ox;
        await turn(15, async () => ({}));
        const m3 = s.marks[0];
        out.mark.dox2 = t.isles[m.i].ox - ox1; out.mark.x2 = m3?.x; out.mark.want2 = (out.mark.x ?? 0) + t.isles[m.i].ox - ox1;
        // Удар: снаряд падает над нарисованной меткой
        m3.turns = 1;
        s._tickMarks();
        const p = s.projectiles.at(-1);
        out.mark.strike = p ? Math.round(p.x) : null;
        out.mark.drawn = m3.x;
        for (const q of s.projectiles) q.destroy();
        s.projectiles.length = 0;
      }
      return out;
    });
    const f = r.fill;
    check('острова+насыпь: журнал хода — воронка, насыпь, сдвиги', /^cff(i)+$/.test(f.order), f.order);
    check('острова+насыпь: островок поехал', Math.abs(f.dox) === 56, `${f.dox}`);
    check('острова+насыпь: насыпь уехала с островком целиком', f.leftover === false && f.moved === true && f.kept,
      JSON.stringify(f));
    check('острова+насыпь: зритель собирает ту же землю', f.same, f.why);
    check('острова: воронка после сдвига — повтор тот же', r.crater.same, JSON.stringify(r.crater));
    check('острова+насыпь на пути: туда не едет', r.block.blocked && r.block.dox !== 56 * r.block.d, JSON.stringify(r.block));
    check('острова+насыпь на пути: повтор тот же', r.block.same);
    const mk = r.mark;
    check('острова+маяк: метка едет с островком', mk.x === mk.want && mk.onGround, JSON.stringify(mk));
    check('острова+маяк: после снимка метка едет дальше', mk.dox2 !== 0 && mk.x2 === mk.want2, JSON.stringify(mk));
    check('острова+маяк: удар падает в нарисованную метку', mk.strike === mk.drawn, JSON.stringify(mk));
    check('острова+маяк: повтор тот же', mk.same);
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
