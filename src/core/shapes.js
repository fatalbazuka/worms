/**
 * Формы карты — поверх темы (биома), виды башни и выбор от зерна.
 *
 * Тема отвечает за то, как карта выглядит и какой у неё «почерк» рельефа,
 * форма — за общий замысел: один остров, цепочка островов, ущелье, две
 * скалы, пещеры, башня. Форма правит уже посчитанный профиль поверхности и
 * берёт случайность из своего генератора (shapeRng — subRng от зерна):
 * основной поток случайных чисел карты она не трогает, поэтому «остров» на
 * любом зерне остаётся ровно тем же островом, что и до появления форм, —
 * проверенные зерна кампании не разъезжаются.
 *
 * Форма и вид башни выбираются из зерна, поэтому в сети и в дуэли у обоих
 * игроков одни и те же. Порядок и веса SHAPES и TOWER_VARIANTS — часть
 * этого выбора: переставить — значит поменять карты всех зёрен.
 *
 * Поля формы:
 *   id, name — для меню и HUD (name — русская строка интерфейса, i18n)
 *   weight   — вес при случайном выборе (pickShape)
 *   profile(surface, ctx) — правит массив высот поверхности (y земли, px)
 *   carve(terrain, rng)   — режет маску после заливки (пещеры)
 *   build(terrain, rng)   — рисует маску целиком сама, без профиля (башня,
 *                           towerLayouts.js)
 *   world                 — свои размеры мира (config.js, applyWorld); zoom —
 *                           обычный масштаб камеры (scenes/game/camera.js)
 *   hidden                — не показывать в выборе карты быстрой игры
 *
 * Каждый вызов rng() внутри profile/carve/build — шаг потока формы; порядок
 * вызовов и есть карта. Сверка после правок: node tools/passability.mjs,
 * tests/terrain.mjs. Отсюда импортируют tools/passability.mjs и тесты
 * (SHAPES, TOWER_VARIANTS, pickShape, towerVariant, shapeVariant, shapeRng), Props (PASS).
 * «Островки» (islands, ISLAND_VARIANTS, ISLAND_LAYOUTS, islandLayout,
 * islandsIntro) — карта дуэлей с правил 6.
 */
import { CFG } from '../config.js';
import { subRng, pickWeighted } from './rng.js';
import { PASS } from './shapeGeometry.js';
import { buildTower } from './towerLayouts.js';
import { buildIslands } from './islandsLayout.js';

export { PASS };

/** Соль потока формы; +1 — выбор формы, +7 — выбор вида башни. Не менять. */
const SHAPE_SALT = 0x5eed5;

/** Плавная «шапочка» 0…1…0 вокруг center шириной half. */
function bump(x, center, half) {
  const t = Math.abs(x - center) / half;
  if (t >= 1) return 0;
  const k = 1 - t;
  return k * k * (3 - 2 * k);
}

/** Поднять/опустить точку профиля, не залезая выше потолка мира. */
function setHeight(surface, x, y) {
  surface[x] = Math.max(80, y);
}

export const SHAPES = [
  {
    id: 'island',
    name: 'Остров',
    weight: 4,
  },
  {
    // Цепочка островов: два-три пролива, через которые не перейти ногами.
    // Перебраться — телепортом, прыжком с обрыва или никак: бой идёт
    // через воду.
    id: 'archipelago',
    name: 'Архипелаг',
    weight: 2,
    profile(surface, { rng, width }) {
      const straits = 3;
      const margin = width * 0.22;
      const step = (width - margin * 2) / (straits - 1);
      for (let i = 0; i < straits; i++) {
        const cx = margin + step * i + (rng() - 0.5) * step * 0.2;
        const half = 50 + rng() * 25;              // открытая вода ~100–150 px
        const x0 = Math.max(0, Math.floor(cx - half * 1.8));
        const x1 = Math.min(width - 1, Math.ceil(cx + half * 1.8));
        for (let x = x0; x <= x1; x++) {
          const k = bump(x, cx, half * 1.8);       // 1 в середине пролива
          const water = CFG.WATER_Y + 40;
          setHeight(surface, x, surface[x] + (water - surface[x]) * Math.min(1, k * 1.6));
        }
      }
    },
  },
  {
    // Ущелье: середина проваливается, края встают стенами. Сверху видно
    // всех, внизу — укрытие.
    id: 'canyon',
    name: 'Ущелье',
    weight: 2,
    profile(surface, { rng, width }) {
      const cx = width * (0.42 + rng() * 0.16);
      const half = 300 + rng() * 120;
      const floor = CFG.WATER_Y - 60;
      const wallTop = 300 + rng() * 50;
      for (let x = 0; x < width; x++) {
        // Борта: широкие плечи, поднятые к wallTop у самого края ущелья
        const shoulder = Math.max(bump(x, cx - half, 420), bump(x, cx + half, 420));
        if (shoulder > 0) {
          const y = surface[x] + (wallTop - surface[x]) * shoulder;
          if (y < surface[x]) setHeight(surface, x, y);
        }
        // Дно: середина проваливается почти до воды, склоны крутые
        const k = Math.min(1, bump(x, cx, half) * 1.5);
        if (k > 0) setHeight(surface, x, surface[x] + (floor - surface[x]) * k);
      }
    },
  },
  {
    // Две скалы с плоскими вершинами: сидеть наверху удобно и опасно —
    // оттуда видно всё, и тебя тоже.
    id: 'mesas',
    name: 'Две скалы',
    weight: 2,
    profile(surface, { rng, width }) {
      for (const at of [0.33, 0.67]) {
        const cx = width * (at + (rng() - 0.5) * 0.06);
        const half = 120 + rng() * 60;
        const top = 250 + rng() * 60;
        for (let x = Math.max(0, Math.floor(cx - half * 1.6)); x < Math.min(width, cx + half * 1.6); x++) {
          // Плоская вершина и крутые бока: «шапочка», возведённая в степень
          const k = Math.min(1, bump(x, cx, half * 1.6) * 1.8);
          const y = surface[x] + (top - surface[x]) * k;
          if (y < surface[x]) setHeight(surface, x, y);
        }
      }
    },
  },
  {
    // Пещеры: под поверхностью целая сеть полостей — копать, прятаться,
    // бить снизу.
    id: 'caverns',
    name: 'Пещеры',
    weight: 1,
    // Сначала земли становится больше — иначе полостям негде поместиться
    profile(surface, { width }) {
      for (let x = 0; x < width; x++) {
        const lift = 190 * Math.min(1, bump(x, width / 2, width * 0.45) * 1.4);
        setHeight(surface, x, surface[x] - lift);
      }
    },
    carve(terrain, rng) {
      const ctx = terrain.maskCtx;
      ctx.globalCompositeOperation = 'destination-out';
      const count = 7 + Math.floor(rng() * 4);
      for (let i = 0; i < count; i++) {
        const x = terrain.width * (0.15 + rng() * 0.7);
        const top = terrain.surface[Math.floor(x)];
        // Полость — только в толще земли над водой, не под ней
        if (top > CFG.WATER_Y - 140) continue;
        const y = Math.min(CFG.WATER_Y - 50, top + 55 + rng() * (CFG.WATER_Y - top - 110));
        ctx.beginPath();
        ctx.ellipse(x, y, 50 + rng() * 80, 22 + rng() * 30, (rng() - 0.5) * 0.8, 0, Math.PI * 2);
        ctx.fill();
        // Ход к соседней полости. Не ниже роста бойца с запасом (PASS): ход
        // в 26–36 px был виден, а пролезть по нему боец не мог
        if (i > 0 && rng() < 0.6) {
          ctx.lineWidth = PASS + rng() * 10;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + (rng() - 0.5) * 300, y + (rng() - 0.5) * 60);
          ctx.stroke();
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    },
  },
  {
    // Башня: узкая и высокая арена из этажей. Целиком помещается в
    // вертикальный экран телефона; между этажами — крюком. Рисует маску
    // сама (build), профиль поверхности ей не нужен. В случайный выбор не
    // попадает (weight 0): её включает только свой режим, вместе с крюком.
    id: 'tower',
    name: 'Башня',
    weight: 0,
    hidden: true,
    // Ширина — ровно логическая ширина вертикального экрана (VIEW_BASE):
    // в портрете башня видна вся при масштабе 1, бойцы не мельчают
    world: { w: 720, h: 1560, ground: 1515, water: 1470, focus: 780, power: 1000, fallSafe: 190 },
    build: buildTower,
  },
  {
    // Островки: карта дуэлей по переписке с правил 6 (net/duel.js). Внизу
    // широкая земля, над ней четыре яруса парящих островков; старт на
    // земле, вода поднимается — бой уходит наверх (islandsLayout.js). Шире
    // и выше экрана: камера ведёт по обеим осям. В случайный выбор не
    // попадает (weight 0, в конце списка — выбор форм прежних зёрен цел).
    // power — дальность выстрела через всю карту (power²/g ≈ 1650 px)
    id: 'islands',
    name: 'Островки',
    weight: 0,
    hidden: true,
    world: { w: 2000, h: 1500, ground: 1290, water: 1440, focus: 750, power: 1150, fallSafe: 190, zoom: 1 },
    build: buildIslands,
  },
];

export const SHAPE_BY_ID = Object.fromEntries(SHAPES.map((s) => [s.id, s]));

/**
 * Виды башни: та же арена, другие тема и правило. Выбирается от зерна
 * партии — в сети у обоих один. rules поверх правил партии:
 *   groundFriction — трение о землю (по умолчанию CFG.GROUND_FRICTION);
 *   landKeep       — сколько скорости остаётся при приземлении (0.3);
 *   flood, windRange — как у партии (match.js);
 *   liquid         — 'lava': жидкость внизу — лава.
 * layout — форма башни (towerLayouts.js), walls — каменные стены по краям,
 * biome/biomes — земля места. name и intro — русские строки интерфейса.
 */
export const TOWER_VARIANTS = [
  // biomes — из чего выбирать землю, если своей нет: у подножия только зелень
  { id: 'classic', name: 'Башня', weight: 2, biome: null, biomes: ['jungle', 'forest'], rules: {}, intro: null },
  {
    // walls — каменные стены по краям вместо обрыва в воду
    id: 'ice', name: 'Ледяная башня', weight: 1, biome: 'snow', layout: 'shelves', walls: true,
    rules: { groundFriction: 0.9, landKeep: 0.85 },
    intro: 'Ледяная башня: скользко — от взрыва катишься далеко',
  },
  {
    id: 'lava', name: 'Лавовая башня', weight: 1, biome: 'hell', layout: 'caldera', walls: true,
    rules: { flood: { after: 5, step: 90 }, liquid: 'lava' },
    intro: 'Лавовая башня: лава пойдёт вверх уже с 6-го хода',
  },
  {
    id: 'wind', name: 'Ветреная башня', weight: 1, biome: 'desert',
    rules: { windRange: [170, 300] },
    intro: 'Ветреная башня: сильный ветер, бей с поправкой',
  },
  // Только для кампании (вес 0 — случайно не выпадает): тяжесть вдвое
  // слабее, трос тянет дальше, ветра нет, внизу — пустота вместо воды
  {
    id: 'space', name: 'Космическая башня', weight: 0, biome: 'urban', layout: 'asteroids',
    rules: { gravity: 0.55, hookRange: 1.35, wind: 0, liquid: 'void', flood: null },
    intro: 'Космос: всё летит дальше, трос тянет дальше, внизу — пустота',
  },
];

/**
 * Виды «Островков» — те же места, что у башни (фон, земля, укрытия,
 * атмосфера по id), но без формы башни (layout), стен и своего потопа:
 * вода у островков — правило партии (net/duel.js). Аффиксов нет (duelMatch).
 * Порядок и веса — часть карты по зерну: не переставлять.
 */
export const ISLAND_VARIANTS = [
  { id: 'classic', name: 'Островки', weight: 2, biome: null, biomes: ['jungle', 'forest'], rules: {}, intro: null },
  { id: 'ice', name: 'Ледяные островки', weight: 1, biome: 'snow', rules: { groundFriction: 0.9, landKeep: 0.85 }, intro: null },
  {
    id: 'lava', name: 'Лавовые островки', weight: 1, biome: 'hell', rules: { liquid: 'lava' },
    intro: null,
  },
  { id: 'wind', name: 'Ветреные островки', weight: 1, biome: 'desert', rules: { windRange: [170, 300] }, intro: null },
];

/**
 * Раскладки «Островков» (геометрия — islandsLayout.js LAYOUTS по id): какие
 * островки и как стоят. Выбор от зерна, у обоих игроков одна; name — в
 * плашке места (islandsIntro). Порядок и веса — часть карты: не переставлять.
 */
export const ISLAND_LAYOUTS = [
  { id: 'mixed', name: 'Смешанные', weight: 1 },
  { id: 'small', name: 'Мелкие', weight: 1 },
  { id: 'large', name: 'Крупные', weight: 1 },
  { id: 'stairs', name: 'Лестница', weight: 1 },
];

/** Раскладка островков: явная (?layout=small, match.layout) или от зерна (поток SHAPE_SALT + 13). */
export function islandLayout(seed, wanted = null) {
  const forced = ISLAND_LAYOUTS.find((l) => l.id === wanted);
  if (forced) return forced;
  return pickWeighted(subRng(seed, SHAPE_SALT + 13), ISLAND_LAYOUTS);
}

/**
 * Плашка места «Островков» в начале боя: вид и раскладка, когда пойдёт вода.
 * Шаблоны — в i18n/en.js («{0}: …»), куски через « · » переводятся сами.
 */
export function islandsIntro(variant, layout) {
  const place = `${variant?.name ?? 'Островки'} · ${layout.name}`;
  return variant?.rules?.liquid === 'lava'
    ? `${place}: лава пойдёт вверх с 10-го хода или сразу после первой потери — лезь наверх`
    : `${place}: вода пойдёт вверх с 10-го хода или сразу после первой потери — лезь наверх`;
}

/**
 * Вид островков для партии: от зерна (поток SHAPE_SALT + 11), у обоих игроков один.
 * wanted — явный вид (только описание партии «Истории», setup.js): поток тогда не нужен.
 */
export function islandVariant(seed, wanted = null) {
  const forced = ISLAND_VARIANTS.find((v) => v.id === wanted);
  if (forced) return forced;
  return pickWeighted(subRng(seed, SHAPE_SALT + 11), ISLAND_VARIANTS);
}

/** Вид места для формы: башни — towerVariant, островков — islandVariant, иначе null. */
export function shapeVariant(shape, seed, wanted = null) {
  if (shape.id === 'tower') return towerVariant(seed, wanted);
  if (shape.id === 'islands') return islandVariant(seed, wanted);
  return null;
}

/** Вид башни для партии: явный (?variant=ice) или от зерна (поток SHAPE_SALT + 7). */
export function towerVariant(seed, wanted = null) {
  const forced = TOWER_VARIANTS.find((v) => v.id === wanted);
  if (forced) return forced;
  return pickWeighted(subRng(seed, SHAPE_SALT + 7), TOWER_VARIANTS);
}

/** Генератор формы: свой поток от зерна, основной не трогает. */
export function shapeRng(seed) {
  return subRng(seed, SHAPE_SALT);
}

/**
 * Форма для партии: явная (миссия, выбор в меню) или случайная от зерна
 * (поток SHAPE_SALT + 1). 'random' и пустое значение — случайная по весам.
 */
export function pickShape(seed, wanted = null) {
  if (wanted && wanted !== 'random' && SHAPE_BY_ID[wanted]) return SHAPE_BY_ID[wanted];
  return pickWeighted(subRng(seed, SHAPE_SALT + 1), SHAPES);
}
