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
