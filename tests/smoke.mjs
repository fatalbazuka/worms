/**
 * Смоук-тест: поднимает игру в headless-браузере и прогоняет основной цикл.
 *
 *   node tests/run.mjs smoke              (сам поднимет сервер на свободном порту)
 *   node tests/smoke.mjs http://127.0.0.1:5173   (против npm run dev)
 *
 * Нужен playwright (devDependency): npm i && npx playwright install chromium.
 * Если браузер лежит вне стандартного места — путь в CHROMIUM_PATH.
 * Тест намеренно не мокает ничего — гоняется настоящая игра целиком:
 * меню и раскладка под пропорции окна (портрет, поворот), прицел, ходьба,
 * камера и пинч, выстрел и патроны, ящики, одно зерно — одна партия,
 * снимок состояния, победа и рестарт.
 * SEED=random — случайная карта, VIEWPORT=932x430 — другие пропорции окна.
 */
import { chromium } from 'playwright';
import { checker, launchOptions, waitGame, waitMenu, watchErrors, advancedMenu } from './browser.mjs';

const URL = process.argv[2] || 'http://127.0.0.1:5173';
const BIOME = 'forest';
// Карта закреплена зерном: граната скачет, и на случайном острове она
// иногда укатывалась в воду — проверка воронки мигала от запуска к запуску.
// Пофаззить карту всё ещё можно: SEED=random npm test (или своё число).
const SEED = process.env.SEED || '777';

const { check, failures } = checker();
const errors = [];

// Путь можно навязать снаружи: в некоторых окружениях предустановленный
// Chromium не совпадает с ревизией, которую ждёт playwright.
const browser = await chromium.launch(
  launchOptions(),
);
// Пропорции окна можно навязать: раскладка под них подстраивается, и
// проверять её надо не только на 16:9. Пример: VIEWPORT=932x430 npm test
const [vpW, vpH] = (process.env.VIEWPORT || '1280x720').split('x').map(Number);
const page = await browser.newPage({ viewport: { width: vpW, height: vpH }, hasTouch: true });
await advancedMenu(page);

watchErrors(page, errors);

const seedParam = SEED === 'random' ? '' : `&seed=${SEED}`;
await page.goto(`${URL}/?biome=${BIOME}${seedParam}`, { waitUntil: 'domcontentloaded' });

const ready = () => waitGame(page);
const state = () => page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  return {
    turn: s.turn.turnNumber,
    phase: s.turn.state,
    alive: s.worms.filter((w) => w.alive).length,
    angle: Math.round((s.aimAngle * 180) / Math.PI),
    solid: s.terrain.solid.reduce((a, v) => a + v, 0),
    charge: s.charge,
    charging: s.charging,
    manual: s.rig.manual,
    zoom: +s.rig.zoom.toFixed(3),
    viewLeft: Math.round(s.rig.viewLeft),
  };
});
const waitAim = () => page.waitForFunction(
  () => ['aim', 'over'].includes(window.__WORMS__.scene.getScene('Game').turn.state),
  null, { timeout: 40000 },
);

// Игра теперь начинается с меню, и тест проходит его так же, как игрок:
// «Быстрая игра» → «Вдвоём на одном устройстве».
const menuReady = () => waitMenu(page);
const menuTap = async (key) => {
  const b = await page.evaluate((k) => {
    const m = window.__WORMS__.scene.getScene('Menu');
    return m.buttons[k] ?? null;
  }, key);
  if (!b) throw new Error(`нет кнопки меню: ${key}`);
  const g = await page.evaluate(() => {
    const game = window.__WORMS__;
    const r = game.canvas.getBoundingClientRect();
    return { w: game.scale.width, h: game.scale.height, left: r.left, top: r.top,
      cw: r.width, ch: r.height };
  });
  await page.mouse.click(
    Math.round(g.left + (b.x * g.cw) / g.w),
    Math.round(g.top + (b.y * g.ch) / g.h),
  );
  await page.waitForTimeout(300);
};

await menuReady();
check('меню открылось первым', true);
// «Свои правила» убраны из списка режимов — экран открываем напрямую
await page.evaluate(() => window.__WORMS__.scene.getScene('Menu').showQuick());
await page.waitForTimeout(300);
await menuTap('hotseat');

await ready();
await page.waitForTimeout(1500);

// Раскладка зависит от пропорций окна, поэтому координаты кнопок берём
// у самой игры, а не зашиваем в тест.
const BTN = await page.evaluate(() => window.__WORMS__.scene.getScene('Game').hud.buttons);
const view = await page.evaluate(() => {
  const g = window.__WORMS__;
  const r = g.canvas.getBoundingClientRect();
  return { w: g.scale.width, h: g.scale.height, left: r.left, top: r.top, cw: r.width, ch: r.height };
});
// Логические координаты игры не равны CSS-пикселям окна: канвас
// масштабируется под экран. Мышь и касания ходят в CSS-пикселях.
const px = (x, y) => [
  Math.round(view.left + (x * view.cw) / view.w),
  Math.round(view.top + (y * view.ch) / view.h),
];
// Канвас на весь экран без полос при любых пропорциях: вытянутый экран
// даёт ширину больше 1280, а ноутбук 16:10 и планшет 4:3 — высоту больше 720
check('логический экран подогнан под пропорции окна, без полос',
  view.w >= 1280 && view.h >= 720 && Math.abs(view.cw - vpW) < 2 && Math.abs(view.ch - vpH) < 2,
  `${view.w}x${view.h} на ${Math.round(view.cw)}x${Math.round(view.ch)} из ${vpW}x${vpH}`);

// Меню и лобби работают в портрете: там своя логическая высота при ширине
// 720, и просьбы повернуть телефон в меню нет — она появляется только в
// бою. Проверяем на пропорциях iPhone: 1179x2556.
const portrait = await browser.newPage({ viewport: { width: 393, height: 852 } });
await advancedMenu(portrait);
await portrait.goto(`${URL}/?biome=${BIOME}${seedParam}`, { waitUntil: 'domcontentloaded' });
await portrait.waitForFunction(() => window.__WORMS__?.scene.isActive('Menu')
  && Object.keys(window.__WORMS__.scene.getScene('Menu').buttons).length > 0, null, { timeout: 40000 });
const portraitMenu = await portrait.evaluate(() => {
  const g = window.__WORMS__;
  const m = g.scene.getScene('Menu');
  const r = g.canvas.getBoundingClientRect();
  return {
    w: g.scale.width, h: g.scale.height,
    ratio: Math.abs(r.width / r.height - g.scale.width / g.scale.height),
    rotate: getComputedStyle(document.getElementById('rotate')).display,
    // Экран занят целиком: «Играть» — в нижней половине, вкладки — у края
    playY: m.buttons.play.y, tabY: m.buttons.account.y,
  };
});
// 852/393 ≈ 2.168 → 720 * 2.168 ≈ 1561
check('в портрете логический размер портретный, без полей',
  portraitMenu.w === 720 && portraitMenu.h > 1500 && portraitMenu.ratio < 0.02,
  `${portraitMenu.w}x${portraitMenu.h}, расхождение ${portraitMenu.ratio.toFixed(3)}`);
check('в портрете меню работает, «поверни телефон» не показывается',
  portraitMenu.rotate === 'none', portraitMenu.rotate);
check('в портрете меню занимает весь экран: «Играть» внизу, вкладки у края',
  portraitMenu.playY > portraitMenu.h * 0.6 && portraitMenu.tabY > portraitMenu.h * 0.9
    && portraitMenu.tabY < portraitMenu.h,
  `«Играть» на ${portraitMenu.playY}, вкладки на ${portraitMenu.tabY} из ${portraitMenu.h}`);

// Бой в портрете просит повернуть, а после поворота размер ландшафтный
await portrait.evaluate(() => window.__WORMS__.scene.getScene('Menu').start({
  mode: 'quick', teams: [{ worms: 2, control: 'human' }, { worms: 2, control: 'human' }], rules: {},
}));
await portrait.waitForFunction(() => window.__WORMS__?.scene.isActive('Game'), null, { timeout: 40000 });
const rotateInBattle = await portrait.evaluate(
  () => getComputedStyle(document.getElementById('rotate')).display);
check('бой в портрете просит повернуть телефон', rotateInBattle === 'flex', rotateInBattle);
await portrait.setViewportSize({ width: 852, height: 393 });
await portrait.waitForTimeout(900);
const rotated = await portrait.evaluate(() => ({
  w: window.__WORMS__.scale.width, h: window.__WORMS__.scale.height,
  rotate: getComputedStyle(document.getElementById('rotate')).display,
}));
check('после поворота бой в ландшафте 1561x720 и подсказка убрана',
  rotated.w > 1500 && rotated.h === 720 && rotated.rotate === 'none',
  `${rotated.w}x${rotated.h}, подсказка ${rotated.rotate}`);
await portrait.close();

// Экран меняется уже после запуска: на телефоне уезжает панель браузера,
// телефон поворачивают. Размер обязан пересчитаться, иначе Scale.FIT
// вписывает старые пропорции в новые и оставляет поля по краям.
await page.setViewportSize({ width: 1180, height: 480 });
await page.waitForTimeout(900);
const afterResize = await page.evaluate(() => {
  const g = window.__WORMS__;
  const r = g.canvas.getBoundingClientRect();
  return {
    logicalW: g.scale.width,
    // отношение сторон канваса на экране обязано совпасть с логическим
    canvasRatio: +(r.width / r.height).toFixed(3),
    logicalRatio: +(g.scale.width / g.scale.height).toFixed(3),
    hudFire: window.__WORMS__.scene.getScene('Game').hud.buttons.fire.x,
  };
});
check('при смене размера экрана поля не появляются',
  Math.abs(afterResize.canvasRatio - afterResize.logicalRatio) < 0.02,
  `канвас ${afterResize.canvasRatio} против логики ${afterResize.logicalRatio}`);
check('интерфейс переехал под новую ширину',
  afterResize.hudFire > afterResize.logicalW - 200,
  `«Огонь» на x=${Math.round(afterResize.hudFire)} при ширине ${afterResize.logicalW}`);
await page.setViewportSize({ width: vpW, height: vpH });
await page.waitForTimeout(900);
await page.evaluate(() => window.__WORMS__.scene.getScene('Game').hud.setHelp(false));

// Кнопки не должны наезжать друг на друга: раскладка считается от размера
// экрана, и на нестандартных пропорциях это легко проглядеть.
const overlaps = await page.evaluate(() => {
  const r = window.__WORMS__.scene.getScene('Game').hud.uiRects;
  const bad = [];
  // Круглые кнопки сравниваем по кругам: по прямоугольникам «Огонь» и
  // «Прыжок» задевали бы друг друга углами, которых у них нет.
  const hit = (a, b) => {
    if (a.round && b.round) {
      const d = Math.hypot((a.x + a.w / 2) - (b.x + b.w / 2), (a.y + a.h / 2) - (b.y + b.h / 2));
      return d < a.w / 2 + b.w / 2;
    }
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  };
  for (let i = 0; i < r.length; i++) {
    for (let j = i + 1; j < r.length; j++) {
      if (hit(r[i], r[j])) {
        bad.push(`${Math.round(r[i].x)},${Math.round(r[i].y)} × ${Math.round(r[j].x)},${Math.round(r[j].y)}`);
      }
    }
  }
  return bad;
});
check('кнопки интерфейса не пересекаются', overlaps.length === 0, overlaps.slice(0, 3).join(' | '));

// Подсказка показывается на старте и перекрывает поле
await page.evaluate(() => window.__WORMS__.scene.getScene('Game').hud.setHelp(false));

const start = await state();
check('игра стартовала', start.alive === 4 && start.phase === 'aim');
check('прицел на 45°', start.angle === 45, `${start.angle}°`);

// --- каждое оружие стреляет через кнопку и рвёт землю ---
// Выстрел один и тот же для всех: короткий навес метров на пять. Снаряд
// ложится рядом со стрелком — там земля есть заведомо, потому что стрелок
// на ней стоит, — но дальше радиуса поражения, так что никто не гибнет.
// Пологие дальние выстрелы то и дело уходили в воду, и проверка мигала.
const SHOT = { angle: 0.95, power: 0.32 };
const WEAPONS = [
  { name: 'базука', id: 'bazooka', ...SHOT },
  { name: 'граната', id: 'grenade', ...SHOT },
  { name: 'кассета', id: 'cluster', ...SHOT },
  { name: 'крот', id: 'mole', ...SHOT },
];
for (let i = 0; i < WEAPONS.length; i++) {
  await waitAim();
  const before = await page.evaluate(([wi, angle, power]) => {
    const s = window.__WORMS__.scene.getScene('Game');
    // Крота в начале партии нет (startAmmo 0): без патрона setWeaponIndex
    // молча оставлял прежний ствол, и «крот» на деле проверял гранату
    if (s.turn.ammoOf(wi) <= 0) s.turn.ammo[s.turn.currentTeam][wi] = 1;
    s.turn.setWeaponIndex(wi);
    // Отпускаем ровно на нужной силе — в том же кадре, где шкала её
    // набрала. Отпускание по часам теста под нагрузкой опаздывало на
    // десяток кадров: сила 0.32 превращалась в 0.9, граната улетала
    // с острова и рвалась в воздухе — воронки ноль, проверка мигала
    const release = () => {
      if (s.charging && s.charge >= power) { s.events.off('update', release); s.releaseCharge(); }
    };
    s.events.on('update', release);
    // Целимся в сторону ближайшего противника: так снаряд летит вдоль
    // острова, а не с него.
    const w = s.turn.activeWorm;
    const e = s.worms.find((o) => o.alive && o.team !== w.team);
    if (e) w.facing = e.x >= w.x ? 1 : -1;
    s.aimAngle = angle;
    return { turn: s.turn.turnNumber, solid: s.terrain.solid.reduce((a, v) => a + v, 0), weapon: s.turn.weapon.id };
  }, [i, WEAPONS[i].angle, WEAPONS[i].power]);

  // Заряд набирается настоящим нажатием «Огня»; выстрел уходит из кадра,
  // где шкала дошла до силы (release выше), отпускание пальца — следом
  await page.mouse.move(...px(BTN.fire.x, BTN.fire.y));
  await page.mouse.down();
  await page.waitForFunction(
    (p) => window.__WORMS__.scene.getScene('Game').charge >= p,
    WEAPONS[i].power, { timeout: 10000 },
  );
  await page.mouse.up();

  await page.waitForFunction(
    (t) => {
      const s = window.__WORMS__.scene.getScene('Game');
      return s.turn.turnNumber > t || s.turn.state === 'over';
    }, before.turn, { timeout: 40000 },
  );
  const after = await page.evaluate(
    () => window.__WORMS__.scene.getScene('Game').terrain.solid.reduce((a, v) => a + v, 0),
  );
  check(`${WEAPONS[i].name}: воронка в земле`, before.weapon === WEAPONS[i].id && before.solid - after > 200,
    `${before.weapon}, ${before.solid - after} px`);
}

// Четыре взрыва подряд иногда выбивают команду целиком, и партия
// заканчивается. Дальше проверяется интерфейс, а не бой, поэтому начинаем
// с чистого листа: иначе первый же тап уходил бы в «начать заново», и
// следующие проверки ехали бы по чужому состоянию.
await page.evaluate(() => window.__WORMS__.scene.getScene('Game').scene.restart());
await ready();
await page.waitForTimeout(1200);
await page.evaluate(() => window.__WORMS__.scene.getScene('Game').hud.setHelp(false));

// --- ходьба не застревает на склонах ---
// Раньше боец упирался сам в себя: земля под передним краем корпуса выше,
// чем под задним, и проверка «прямоугольник свободен» считала её стеной.
// Гоняем бойца по всему острову и смотрим, где он встал намертво.
//
// Падать ему не даём намеренно: сорвавшись, он может утонуть, а гибель
// тянет за собой воронку, конец хода и, если не повезёт, конец партии —
// проверка ходьбы развалила бы всё, что идёт следом.
const walkTest = await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  const w = s.turn.activeWorm;
  const t = s.terrain;
  const keep = { x: w.x, y: w.y, grounded: w.grounded, facing: w.facing };
  const dt = 1 / 60;
  const stuck = [];
  let starts = 0;
  let steps = 0;

  for (let sx = 200; sx < t.width - 200; sx += 100) {
    if (!t.isSpawnable(sx)) continue;
    const top = t.surfaceYAt(sx, 0);
    if (top === null) continue;
    starts++;
    w.x = sx; w.y = top - 1; w.vx = 0; w.vy = 0; w.grounded = true;
    w.snapToGround();
    if (!w.grounded) continue;

    let blocked = 0;
    for (let i = 0; i < 160; i++) {
      const before = w.x;
      w.walk(1, dt);
      steps++;
      if (!w.grounded) { w.grounded = true; break; }   // обрыв — не падаем, просто дальше
      if (Math.abs(w.x - before) < 0.01) {
        if (++blocked > 4) { stuck.push(Math.round(w.x)); break; }
      } else blocked = 0;
    }
  }

  w.x = keep.x; w.y = keep.y; w.grounded = keep.grounded; w.facing = keep.facing;
  w.vx = 0; w.vy = 0;
  return { starts, steps, stuck };
});
check('ходьба не застревает на склонах',
  walkTest.starts >= 5 && walkTest.stuck.length === 0,
  `стартов ${walkTest.starts}, шагов ${walkTest.steps}, тупиков ${walkTest.stuck.length}`
  + (walkTest.stuck.length ? `: x=${walkTest.stuck.slice(0, 5).join(', ')}` : ''));

// --- короткое касание не тратит ход ---
await waitAim();
const beforeTap = await state();
await page.mouse.click(...px(BTN.fire.x, BTN.fire.y), { delay: 20 });
await page.waitForTimeout(500);
const afterTap = await state();
check('короткий тап не тратит ход',
  afterTap.turn === beforeTap.turn && afterTap.phase === 'aim');

// --- кнопки угла ---
await page.mouse.move(...px(BTN.aimUp.x, BTN.aimUp.y));
await page.mouse.down();
await page.waitForTimeout(400);
await page.mouse.up();
const aimed = await state();
check('кнопка ▲ поднимает прицел', aimed.angle > beforeTap.angle,
  `${beforeTap.angle}° → ${aimed.angle}°`);

// --- протяжка камеры и возврат кнопкой ---
await page.mouse.move(...px(view.w / 2, 300));
await page.mouse.down();
await page.mouse.move(...px(view.w / 2 - 340, 300), { steps: 10 });
await page.mouse.up();
const panned = await state();
check('камера тянется пальцем', panned.manual && panned.viewLeft !== aimed.viewLeft,
  `${aimed.viewLeft} → ${panned.viewLeft}`);
await page.mouse.click(...px(BTN.focus.x, BTN.focus.y));   // кнопка «к бойцу»
await page.waitForTimeout(300);
const focused = await state();
check('кнопка «к бойцу» возвращает камеру', !focused.manual);

// --- зум ---
const zoomState = await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  const before = s.rig.zoom;
  s.rig.toggleOverview();
  return { before, after: s.rig.zoom, fit: s.rig.fitZoom };
});
check('обзор отдаляет камеру', zoomState.after < zoomState.before,
  `${zoomState.before} → ${zoomState.after.toFixed(2)}`);

// Самое хрупкое место всей затеи с зумом: экранные и мировые координаты
// должны сходиться, иначе прицел начнёт врать тихо и не сразу.
const roundTrip = await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  const r = s.rig;
  const out = [];
  for (const z of [0.5, 1, 1.6]) {
    r.setZoom(z);
    const w = s.turn.activeWorm;
    const p = s.input.activePointer;
    p.x = r.screenX(w.x);
    p.y = 300;
    out.push({ z, err: Math.abs(r.worldPoint(p).x - w.x) });
  }
  r.setZoom(1);
  r.focus(s.turn.activeWorm);
  return out;
});
for (const t of roundTrip) {
  check(`координаты сходятся при зуме ${t.z}`, t.err < 1.5, `ошибка ${t.err.toFixed(2)} px`);
}

// При зуме 1 мир по высоте ровно равен виду: любое смещение срезало бы
// небо сверху и показывало пустую воду снизу.
const topAt1 = await page.evaluate(() => {
  const r = window.__WORMS__.scene.getScene('Game').rig;
  r.setZoom(1);
  return Math.round(r.viewTop);
});
check('при зуме 1 вид не смещён по вертикали', topAt1 === 0, `viewTop ${topAt1}`);

// --- пинч двумя пальцами ---
// Playwright умеет только одиночные касания, поэтому два пальца шлём
// напрямую через CDP.
const cdp = await page.context().newCDPSession(page);
const touch = async (type, pts) => {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: pts.map((p, i) => {
      const [x, y] = px(p[0], p[1]);
      return { x, y, id: p[2] ?? i };
    }),
  });
  await page.waitForTimeout(70);
};
const zoomNow = () => page.evaluate(() => window.__WORMS__.scene.getScene('Game').rig.zoom);

await page.evaluate(() => window.__WORMS__.scene.getScene('Game').rig.setZoom(1));
await touch('touchStart', [[view.w / 2 - 240, 300], [view.w / 2 + 240, 300]]);
const cx = Math.round(view.w / 2);
for (const d of [400, 300, 200, 130]) await touch('touchMove', [[cx - d / 2, 300], [cx + d / 2, 300]]);
// Пальцы снимаем поимённо: в touchEnd перечисляются те, что убираются, и
// пустой список оставлял их «прижатыми» — следующие касания разъезжались.
await touch('touchEnd', [[cx - 65, 300], [cx + 65, 300]]);
const pinchedIn = await zoomNow();
check('пинч двумя пальцами отдаляет', pinchedIn < 0.95, `зум ${pinchedIn.toFixed(2)}`);

await touch('touchStart', [[view.w / 2 - 70, 300], [view.w / 2 + 70, 300]]);
for (const d of [140, 300, 460, 640]) await touch('touchMove', [[cx - d / 2, 300], [cx + d / 2, 300]]);
await touch('touchEnd', [[cx - 320, 300], [cx + 320, 300]]);
const pinchedOut = await zoomNow();
check('пинч двумя пальцами приближает', pinchedOut > pinchedIn,
  `${pinchedIn.toFixed(2)} → ${pinchedOut.toFixed(2)}`);

// --- потерянное отпускание пальца (platform/touchGuard.js) ---
// Окно поверх игры или звонок съедали touchend, указатель «залипал», и
// дальше каждое касание одним пальцем было щипком: кадр зумился сам.
const inputOn = (on) => page.evaluate((v) => { window.__WORMS__.input.enabled = v; }, on);
await page.evaluate(() => window.__WORMS__.scene.getScene('Game').rig.setZoom(1));
await touch('touchStart', [[cx + 60, 300]]);
await inputOn(false);
await touch('touchEnd', []);
await inputOn(true);
await touch('touchStart', [[cx - 60, 300]]);
for (const d of [90, 130, 180]) await touch('touchMove', [[cx - d, 300]]);
const stuck = await page.evaluate(() => window.__WORMS__.input.pointers.slice(1).filter((p) => p.isDown).length);
await page.evaluate(() => window.__WORMS__.scene.getScene('Game').aim.cancel());   // не выстрелить
await touch('touchEnd', []);
const zoomLost = await zoomNow();
check('потерянный палец не залипает и не зумит', stuck === 1 && zoomLost === 1, `пальцев ${stuck}, зум ${zoomLost.toFixed(2)}`);

// --- угол правится прямо во время набора силы, как в оригинале ---
// Один палец держит «ОГОНЬ», второй жмёт ▲. Раньше на отпускании второго
// пальца срабатывало общее «отпустить всё», и выстрел уходил сам.
//
// Про CDP: в touchEnd перечисляются пальцы, которые СНИМАЮТСЯ, а не те,
// что остаются. На этом первая версия проверки и попалась — она снимала
// «ОГОНЬ» вместо ▲ и обвиняла игру в собственной ошибке.
// Окно короткое намеренно: шкала заряжается за 1.1 с и на максимуме
// стреляет сама. Первая версия проверки не укладывалась и ловила этот
// штатный выстрел, принимая его за сорванный курок.
await waitAim();
await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  s.rig.setZoom(1);
  s.aimAngle = 0.5;      // от прошлых шагов угол мог упереться в предел
});
const beforeCharge = await state();
const FINGER_FIRE = [BTN.fire.x, BTN.fire.y, 0];
const FINGER_AIM = [BTN.aimUp.x, BTN.aimUp.y, 1];

await touch('touchStart', [FINGER_FIRE]);
await page.waitForTimeout(60);
const charging1 = await state();

await touch('touchStart', [FINGER_FIRE, FINGER_AIM]);
await page.waitForTimeout(90);
await touch('touchEnd', [FINGER_AIM]);       // снимаем только второй палец
await page.waitForTimeout(60);
const aimedWhileCharging = await state();

check('угол меняется, пока держишь «ОГОНЬ»',
  aimedWhileCharging.angle > charging1.angle,
  `${charging1.angle}° → ${aimedWhileCharging.angle}°`);
check('второй палец не спускает курок',
  aimedWhileCharging.phase === 'aim'
    && aimedWhileCharging.turn === beforeCharge.turn
    && aimedWhileCharging.charging === true
    && aimedWhileCharging.charge > charging1.charge,
  `заряд ${charging1.charge.toFixed(2)} → ${aimedWhileCharging.charge.toFixed(2)}, `
  + `держим: ${aimedWhileCharging.charging}`);

await touch('touchEnd', [FINGER_FIRE]);
await page.waitForTimeout(220);
const afterRelease = await state();
check('выстрел уходит, когда отпущен «ОГОНЬ»',
  afterRelease.phase !== 'aim' || afterRelease.turn > beforeCharge.turn,
  `фаза ${afterRelease.phase}`);
await waitAim();

await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  s.rig.setZoom(1);
  s.rig.focus(s.turn.activeWorm);
});

// --- указатели на бойцов за краем экрана ---
const markers = await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  const r = s.rig;
  r.setViewLeft(0);
  s.offscreen.update();
  const off = s.worms.filter((w) => w.alive && r.screenX(w.x) > s.scale.width - 70).length;
  const shown = s.offscreen.labels.filter((l) => l.visible).length;
  r.focus(s.turn.activeWorm);
  return { off, shown };
});
check('указатели показывают бойцов вне экрана', markers.shown === markers.off,
  `за краем ${markers.off}, показано ${markers.shown}`);

// --- свайп по бойцу всё ещё стреляет ---
await waitAim();
const wormPos = await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  const w = s.turn.activeWorm; const r = s.rig;
  return { x: r.screenX(w.x), y: (w.centerY - r.viewTop) * r.zoom };
});
await page.mouse.move(...px(wormPos.x, wormPos.y));
await page.mouse.down();
await page.mouse.move(...px(wormPos.x + 70, wormPos.y - 90), { steps: 8 });
await page.waitForTimeout(120);
await page.mouse.up();
await page.waitForTimeout(400);
check('свайп по бойцу стреляет', (await state()).phase === 'flying');

// --- патроны ---
await waitAim();
const ammo = await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  const inf = s.turn.ammoOf(0);
  const before = s.turn.ammoOf(1);
  s.turn.setWeaponIndex(1);
  s.turn.spendAmmo();
  const after = s.turn.ammoOf(1);
  // выбрать пустое оружие нельзя
  s.turn.ammo[s.turn.currentTeam][2] = 0;
  s.turn.setWeaponIndex(2);
  return { inf, before, after, picked: s.turn.weaponIndex };
});
check('у базуки патроны бесконечны', ammo.inf === null || ammo.inf > 1e9);
check('выстрел тратит патрон', ammo.after === ammo.before - 1,
  `${ammo.before} → ${ammo.after}`);
check('пустое оружие не выбирается', ammo.picked !== 2);

// --- ящик: падает, приземляется, подбирается ---
const crate = await page.evaluate(() => new Promise((res) => {
  const s = window.__WORMS__.scene.getScene('Game');
  s.crates.forEach((c) => c.destroy());
  s.crates.length = 0;
  for (let i = 0; i < 80 && s.crates.length === 0; i++) s.maybeDropCrate();
  if (!s.crates.length) { res({ spawned: false }); return; }

  const c = s.crates[0];
  c.kind = 'health';
  const startY = c.y;
  // Досаживаем ящик на землю: в headless кадры редкие, ждать долго
  const ground = s.terrain.surfaceYAt(c.x, 0);
  c.y = ground - 1;
  c._land();

  const w = s.turn.activeWorm;
  w.health = 40;
  w.x = c.x;
  w.y = ground - 1;
  setTimeout(() => {
    res({
      spawned: true, startY: Math.round(startY), landed: c.landed,
      collected: !c.alive, health: w.health, crates: s.crates.length,
    });
  }, 600);
}));
check('ящик появляется и спускается сверху', crate.spawned && crate.startY < 60,
  `старт y=${crate.startY}`);
check('ящик приземляется', crate.landed === true);
check('боец подбирает аптечку', crate.collected && crate.health > 40,
  `здоровье ${crate.health}`);

// --- воспроизводимость по зерну (основа сетевой игры) ---
const repro = await page.evaluate(async () => {
  const s = window.__WORMS__.scene.getScene('Game');
  const snap = () => {
    const g = window.__WORMS__.scene.getScene('Game');
    return {
      seed: g.seed,
      biome: g.terrain.biome.id,
      terrain: g.terrain.hash(),
      spawns: g.worms.map((w) => `${Math.round(w.x)}`).join(','),
      // случайность хода не должна зависеть от порядка вызовов
      turn7: [0, 1, 2].map(() => {
        g.beginTurnRandom(7);
        return Math.round(g.turnRng() * 1e6);
      }).join('|'),
    };
  };
  s.registry.set('seed', 424242);
  s.scene.restart();
  await new Promise((r) => setTimeout(r, 2500));
  const a = snap();
  window.__WORMS__.scene.getScene('Game').scene.restart();
  await new Promise((r) => setTimeout(r, 2500));
  const b = snap();
  return { a, b };
});
check('одно зерно — одна карта', repro.a.terrain === repro.b.terrain,
  `${repro.a.terrain} / ${repro.b.terrain}`);
check('одно зерно — одна расстановка', repro.a.spawns === repro.b.spawns);
check('одно зерно — один биом', repro.a.biome === repro.b.biome);
check('случайность хода не зависит от порядка вызовов',
  repro.a.turn7.split('|').every((v, _, arr) => v === arr[0]), repro.a.turn7);

// --- протокол: приказ и снимок ---
await page.waitForFunction(() => window.__WORMS__.scene.getScene('Game').turn?.activeWorm && !window.__WORMS__.scene.getScene('Game').landing(),
  null, { timeout: 40000 });
await page.waitForTimeout(800);
const proto = await page.evaluate(async () => {
  const mod = await import('/src/net/protocol.js');
  const s = window.__WORMS__.scene.getScene('Game');
  s.hud.setHelp(false);

  // приказ формируется при выстреле
  let cmd = null;
  s.onShot = (c) => { cmd = c; };
  const w = s.turn.activeWorm;
  const e = s.worms.find((o) => o.alive && o.team !== w.team);
  if (e) w.facing = e.x >= w.x ? 1 : -1;
  s.aimAngle = 0.44;
  s.fireActiveWorm(400, -400);

  const before = mod.captureState(s);
  const h1 = mod.stateHash(before);

  // портим состояние и восстанавливаем из снимка
  s.worms.forEach((x) => { x.health = 7; x.x += 40; });
  s.turn.ammo[0][1] = 99;
  mod.applyState(s, before);
  const after = mod.captureState(s);

  return {
    cmd, h1, h2: mod.stateHash(after),
    hp: s.worms.map((x) => x.health).join(','),
    beforeHp: before.worms.map((x) => x.hp).join(','),
    cfg: mod.matchConfig(s),
  };
});
check('приказ формируется при выстреле',
  proto.cmd && proto.cmd.type === 'shot' && Number.isFinite(proto.cmd.vx),
  proto.cmd ? `оружие ${proto.cmd.weapon}, боец ${proto.cmd.worm}` : 'нет');
check('снимок восстанавливает состояние', proto.h1 === proto.h2,
  `${proto.h1} / ${proto.h2}`);
check('здоровье вернулось из снимка', proto.hp === proto.beforeHp,
  `${proto.hp} vs ${proto.beforeHp}`);
check('параметры партии содержат зерно и биом',
  Number.isFinite(proto.cfg.seed) && !!proto.cfg.biome);

// --- показ чужого хода: настоящая физика, но гибель и земля — по снимку ---
// Гибель необратима (снимок мёртвого не воскрешает), поэтому в показе боец
// не гибнет сам — ни от урона, ни утонув; а воронки показа, легшие чуть не
// там, снимок откатывает (Terrain.checkpoint/rollback) и режет свои
await waitAim();
const show = await page.evaluate(async () => {
  const mod = await import('/src/net/protocol.js');
  const { CFG } = await import('/src/config.js');
  const s = window.__WORMS__.scene.getScene('Game');
  const shooter = s.turn.activeWorm;
  const foes = s.worms.filter((w) => w.alive && w.team !== shooter.team);
  const [e, f] = [foes[0], s.worms.find((w) => w.alive && w !== shooter && w !== foes[0])];
  const pre = mod.captureState(s);
  const solid0 = s.terrain.solid.slice();
  const log0 = s.explosionLog.length;
  e.health = 5;
  pre.worms[s.worms.indexOf(e)].hp = 5;
  // Показ: как applyCommand
  s.replayId += 1;
  s.replaying = true;
  s.terrain.checkpoint();
  const ix = Math.round(e.x), iy = Math.round(e.centerY);
  s.explode(ix, iy, { radius: 30, damageRadius: 60, damage: 50, knockback: 300, shake: 0.004 }, shooter);
  const hit = { alive: e.alive, hp: e.health, doomed: e.doomed, down: e.down, settled: e.settled };
  const logged = s.explosionLog.length - log0;
  const carved = solid0.reduce((a, v, i) => a + (v && !s.terrain.solid[i] ? 1 : 0), 0);
  // Несмертельный взрыв рядом с другим бойцом: урон и отброс — сразу
  const hp1 = f.health;
  s.explode(Math.round(f.x) + 30, Math.round(f.y) - 4, { radius: 20, damageRadius: 70, damage: 30, knockback: 400, shake: 0.004 }, shooter);
  const knocked = { hurt: f.health < hp1, alive: f.alive, down: Boolean(f.down), fly: Math.hypot(f.vx, f.vy) };
  f.y = CFG.DROWN_Y + 4;
  f.update(0.016);
  const sank = { alive: f.alive, down: f.down, doomed: f.doomed, settled: f.settled };
  // Снимок ходившего: мишень погибла, утонувший у него жив, воронка — на 3 px правее
  const st = JSON.parse(JSON.stringify(pre));
  const ei = s.worms.indexOf(e);
  st.worms[ei].alive = false;
  st.worms[ei].hp = 0;
  st.explosions = [{ x: ix + 3, y: iy, r: 30 }];
  mod.applyState(s, st);
  // Чего ждём от земли: до показа минус воронка снимка минус воронка гибели (22)
  const want = solid0.slice();
  const W = s.terrain.width;
  const cut = (cx, cy, r) => {
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(s.terrain.height - 1, Math.ceil(cy + r)); y++) {
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(W - 1, Math.ceil(cx + r)); x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) want[y * W + x] = 0;
      }
    }
  };
  cut(ix + 3, iy, 30);
  cut(Math.round(e.x), Math.round(e.centerY), 22);
  const diff = want.reduce((a, v, i) => a + (v !== s.terrain.solid[i] ? 1 : 0), 0);
  return {
    hit, carved, sank, log: logged, diff,
    dead: !e.alive, ko: s.kos.find((k) => k.worm === e)?.kind ?? null,
    knocked, back: { alive: f.alive, down: f.down, y: f.y, hp: f.health, wantY: pre.worms[s.worms.indexOf(f)].y, wantHp: pre.worms[s.worms.indexOf(f)].hp, alpha: f.view.alpha },
    replaying: s.replaying, open: s.terrain.hasCheckpoint,
  };
});
check('показ чужого хода: взрыв режет землю сразу, урон и отброс — тоже', show.carved > 100 && show.knocked.hurt && show.knocked.alive
  && show.knocked.fly > 50, `воронка ${show.carved} px, ${JSON.stringify(show.knocked)}`);
check('показ чужого хода: смертельный урон не убивает — боец «выбыл в показе» и ждёт снимка', show.hit.alive && show.hit.down
  && show.hit.doomed === 'взрыв' && show.hit.settled, JSON.stringify(show.hit));
check('показ чужого хода: утонувший не гибнет, а ждёт снимка под водой', show.sank.alive && show.sank.down
  && show.sank.doomed === 'утонул' && show.sank.settled, JSON.stringify(show.sank));
check('показ чужого хода: в журнал хода воронки зрителя не пишутся', show.log === 0, `${show.log}`);
check('снимок после показа: гибель по снимку, с причиной из показа', show.dead && show.ko === 'shot', `${show.dead} ${show.ko}`);
check('снимок после показа: утонувший в показе, но живой у ходившего — вернулся', show.back.alive && !show.back.down
  && show.back.y === show.back.wantY && show.back.hp === show.back.wantHp && show.back.alpha === 1, JSON.stringify(show.back));
check('снимок после показа: земля — ровно как у ходившего, воронки показа откатены', show.diff === 0 && !show.open && !show.replaying,
  `${show.diff} px не так`);

// --- победа и рестарт ---
await waitAim();
await page.evaluate(() => {
  const s = window.__WORMS__.scene.getScene('Game');
  s.worms.filter((w) => w.team === 1).forEach((w) => w.damage(999));
});
await page.waitForFunction(
  () => window.__WORMS__.scene.getScene('Game').turn.state === 'over',
  null, { timeout: 40000 },
);
check('победа засчитана', true);

await page.waitForTimeout(1200);
const again = await page.evaluate(() => window.__WORMS__.scene.getScene('Game').overButtons.again);
await page.mouse.click(...px(again.x, again.y));
await ready();
await page.waitForTimeout(1200);
const restarted = await state();
check('рестарт создаёт новую партию',
  restarted.turn === 1 && restarted.alive === 4 && restarted.angle === 45);

check('нет ошибок в консоли', errors.length === 0, errors.slice(0, 5).join(' | '));

await browser.close();

console.log(failures.length
  ? `\nПРОВАЛЕНО: ${failures.length} — ${failures.join(', ')}`
  : '\nвсе проверки пройдены');
process.exit(failures.length ? 1 : 0);
