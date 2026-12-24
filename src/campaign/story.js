/**
 * Кампания «История»: первые двенадцать миссий в трёх главах, четвёртая
 * в главе — босс. В четвёртой главе пять отдельных боёв с боссами, в пятой
 * («Ночная ярмарка», entities/fairBosses.js) — четыре, в шестой («Кража
 * праздник», entities/winterBosses.js) — четыре и охрана Почтальона. У миссий ОДНА особенность (twist): стена, которую
 * берёт только призрак; враги гуськом под цепную молнию; три стороны все
 * против всех; Капитан Краб с панцирем (и союзники); шторм; море под
 * ногами; заморозка; Шаман с тотемами; два фронта; кукла вуду; звездопад;
 * Железный Смайл с тремя фазами на плывущих островах. Боссы глав — свои
 * (entities/storyBosses.js), не из «Подъёма».
 *
 * Миссия — данные, как бой «Подъёма»: зерно (одна карта у всех), форма и
 * раскладка, стороны, правила; у постановочных — готовая расстановка
 * (placement, как у «Задачи дня»), правка земли (earth: стены и ямы поверх
 * карты от зерна, game/story.js _shapeEarth) и выданное оружие (only/ammo).
 * Сцену строит core/match.js storyMatch, итог и союзы — scenes/game/story.js,
 * прогресс — platform/storyProgress.js, экран — меню («История»).
 *
 * ПОЛЯ МИССИИ (контракт с меню):
 *   id 'cm-N', chapter, title, brief (вводная с намёком), twist (одна строка:
 *   что особенного — плашкой в начале боя), boss (id босса | true | null),
 *   weapons — id оружия, о котором миссия, foes — с кем бой (строка);
 *   stars: { turns } — ★★ за победу не дольше turns своих ходов (у
 *   «продержаться» turns нет: ★★ — потерять не больше одного бойца);
 * движок: seed, shape ('islands' | 'tower'), layout, variant, teams, rules
 *   (allies — союзы команд, affix — аффикс боя, waterY, only, ammo…),
 *   placement, earth, monsters, boss, bossHp, bossAt (где встанет босс —
 *   ближайшее к точке место), totems (точки тотемов Шамана), affixes
 *   (аффиксы башни), objective
 *   ({kind:'eliminate'} | {kind:'survive', turns}; protect — номер команды,
 *   которую нельзя потерять).
 *
 * ЭКСПОРТЫ: STORY_CHAPTERS, STORY, STORY_BY_ID, storyOpen, storyStarsFor,
 * storyChapterCleared, storyObjectiveText. Зовут: core/match.js, меню,
 * scenes/game/story.js, platform/storyProgress.js, tools/story.mjs,
 * tests/terrain.mjs и match.mjs.
 *
 * ИНВАРИАНТЫ.
 *   • id 'cm-N' хранятся (worms.story.v1, worms.storystars.v1) — не
 *     переименовывать; порядок массива — порядок открытия.
 *   • Зёрна, расстановки и правила проверены tools/story.mjs --check
 *     (миссия собирается, никто не в земле и не в воде, бот за игрока
 *     побеждает); менять — с новым прогоном.
 *   • title, brief, twist, foes и названия глав — ключи перевода (en.js).
 *   • Модуль без импортов: его читают node-тесты и tools.
 */

// Правила «Островков» без сети: трос, шаги, тактика, ступеньки; без воды
// и без аффикса (его задаёт миссия). Свои, не towerMatch: тот — протокол дуэлей
const isles = {
  turnTime: 35, hook: 2, walk: 440, tactics: true, crateChance: 0.2, bounce: 0.5, roll: 0.7,
  flood: null, climb: true, affix: false,
};
// Постановка: ящиков нет — решает выданное оружие
const stage = { ...isles, crateChance: 0 };

const human = (n) => ({ worms: n, control: 'human' });
const bot = (n, level) => ({ worms: n, control: 'bot', level });
/** Боец расстановки: команда, место, здоровье. */
const at = (team, x, y, hp = 100) => ({ team, x, y, hp });

export const STORY_CHAPTERS = [
  { id: 'yard', title: 'Задний двор', blurb: 'Соседи начали первыми. Покажи им, что у тебя тоже есть арсенал.' },
  { id: 'sea', title: 'Море островов', blurb: 'Шторм, вода со всех сторон и лава. Тут думают, чем стрелять.' },
  { id: 'fort', title: 'Крепость', blurb: 'Враги объединились. Крепость они не отдадут без боя.' },
  { id: 'foundry', title: 'Ржавый цех', blurb: 'Пять хозяев цеха. Сначала прочитай их сигналы, потом стреляй.' },
  { id: 'fair', title: 'Ночная ярмарка', blurb: 'Четыре хозяина ярмарки, у каждого свой фокус. Разгадай его.' },
  { id: 'winter', title: 'Кража праздника', blurb: 'Дед Отморозок унёс ёлку, подарки и сам Новый год. Верни.' },
];

export const STORY = [
  // --- Задний двор ---
  {
    id: 'cm-1', chapter: 'yard', title: 'Через забор', boss: null,
    twist: 'Между вами стена до неба. Нужен снаряд, которому земля не помеха.',
    brief: 'Соседи отгородились забором и думают, что в домике. Призраки заборов не замечают.',
    foes: 'двое «Новичков» за стеной', weapons: ['ghost', 'drill'], stars: { turns: 5 },
    seed: 4242, shape: 'islands', layout: 'large', variant: 'classic',
    teams: [human(2), bot(2, 'rookie')],
    placement: [at(0, 360, 1240), at(0, 560, 1240), at(1, 1430, 1240, 60), at(1, 1690, 1240, 60)],
    earth: [{ rect: [985, 0, 60, 1400] }],
    rules: { ...stage, only: ['ghost', 'drill', 'bazooka'], ammo: { ghost: 4, drill: 2 } },
  },
  {
    id: 'cm-2', chapter: 'yard', title: 'Гуськом', boss: null,
    twist: 'Пятеро стоят гуськом. Одним разрядом — по всей очереди.',
    brief: 'Соседские цыплята выстроились в очередь за взбучкой. Молния любит очереди.',
    foes: 'пятеро цыплят «Новичка»', weapons: ['chain'], stars: { turns: 5 },
    seed: 5150, shape: 'islands', layout: 'small', variant: 'classic',
    teams: [human(2), bot(5, 'rookie')],
    placement: [
      at(0, 600, 1240), at(0, 380, 1240),
      at(1, 1080, 1240, 18), at(1, 1190, 1240, 18), at(1, 1300, 1240, 18), at(1, 1410, 1240, 18), at(1, 1510, 1240, 18),
    ],
    rules: { ...stage, hook: 0, sling: true, only: ['chain', 'bazooka', 'grenade'], ammo: { chain: 3, grenade: 2 } },
  },
  {
    id: 'cm-3', chapter: 'yard', title: 'Третий лишний', boss: null,
    twist: 'Три стороны, все против всех. Пусть соседи поработают на тебя.',
    brief: 'Красные и синие не поделили грядку. Не мешай им ссориться — добей того, кто останется.',
    foes: 'две команды ботов, которые бьют и друг друга', weapons: [], stars: { turns: 6 },
    seed: 7311, shape: 'islands', layout: 'mixed', variant: 'classic',
    teams: [human(2), bot(2, 'rookie'), bot(2, 'fighter')],
    rules: { ...isles },
  },
  {
    id: 'cm-4', chapter: 'yard', title: 'Капитан Краб', boss: 'crab',
    twist: 'Круг через круг Краб прячется в панцирь — тогда урон почти не проходит. Бей, когда открыт.',
    brief: 'Пиратский краб приплыл во двор с пушкой вместо клешни. Соседи на твоей стороне — не задень их.',
    foes: 'Капитан Краб (с тобой отряд «Бойцов»)', weapons: ['weight', 'sticky'], stars: { turns: 6 },
    seed: 21004, shape: 'islands', layout: 'large', variant: 'classic',
    teams: [human(3), bot(2, 'fighter')],
    // Посреди карты на земле, не на вершине: и свои, и союзники достают
    monsters: {}, bossHp: 220, bossAt: { x: 1000, y: 1300 }, affixes: [],
    rules: { ...isles, allies: [[0, 1]], ammo: { weight: 2, sticky: 2 } },
  },
  // --- Море островов ---
  {
    id: 'cm-5', chapter: 'sea', title: 'Встречный ветер', boss: null,
    twist: 'Шторм: ветер сильный и каждый ход дует в другую сторону.',
    brief: 'Ветер сносит всё, что летит дугой. Самонаводке и дробовику он не указ.',
    foes: 'двое «Бойцов»', weapons: ['homing', 'shotgun'], stars: { turns: 5 },
    seed: 8808, shape: 'islands', layout: 'stairs', variant: 'classic',
    teams: [human(2), bot(2, 'fighter')],
    rules: { ...isles, affix: 'gale', ammo: { homing: 3, shotgun: 3 } },
  },
  {
    id: 'cm-6', chapter: 'sea', title: 'Край', boss: null,
    twist: 'Под ногами только море, враги стоят у самого края. Не стреляй — толкай.',
    brief: 'Здоровья у них много, плавать они не умеют. Бита, апперкот и вантуз решают быстрее базуки.',
    foes: 'трое «Новичков» на краях островов', weapons: ['bat', 'uppercut', 'plunger'], stars: { turns: 8 },
    seed: 6206, shape: 'islands', layout: 'large', variant: 'classic',
    teams: [human(2), bot(3, 'rookie')],
    placement: [at(0, 250, 900), at(0, 1450, 900), at(1, 800, 900), at(1, 815, 620), at(1, 1595, 620)],
    rules: { ...stage, waterY: 1160, only: ['bat', 'uppercut', 'plunger', 'bazooka'], ammo: { bat: 3, uppercut: 2, plunger: 2 } },
  },
  {
    id: 'cm-7', chapter: 'sea', title: 'Холодный приём', boss: null,
    twist: 'Их четверо, вас двое. Кого не успеешь добить — заморозь: пропустит ход.',
    brief: 'Ледышка много не снимает, зато замёрзший стоит и не стреляет. Считай, кто опаснее.',
    foes: 'четверо «Бойцов»', weapons: ['icicle'], stars: { turns: 8 },
    seed: 9417, shape: 'islands', layout: 'mixed', variant: 'classic',
    teams: [human(2), bot(4, 'fighter')],
    placement: [at(0, 300, 1240), at(0, 480, 1240), at(1, 1250, 1240, 60), at(1, 1450, 1240, 60), at(1, 1650, 1240, 60), at(1, 1850, 1240, 60)],
    rules: { ...isles, ammo: { icicle: 5 } },
  },
  {
    id: 'cm-8', chapter: 'sea', title: 'Тотемы шамана', boss: 'shaman',
    twist: 'Пока стоит хоть один тотем, Шаман неуязвим. Один тотем за стеной, другой — в бункере.',
    brief: 'Шаман прячется за своими истуканами, а они проклинают ближних. За стену — навесом, в бункер — призраком или буром.',
    foes: 'Шаман и три тотема', weapons: ['ghost', 'drill', 'mole'], stars: { turns: 10 },
    seed: 23008, shape: 'islands', layout: 'large', variant: 'lava',
    teams: [human(3)],
    // Тотемы: открытый (левый остров), за стеной (справа), в бункере (посередине)
    totems: [{ x: 420, y: 900 }, { x: 1760, y: 1150 }, { x: 1250, y: 1160 }],
    earth: [
      { rect: [1640, 1020, 40, 280] },
      { rect: [1180, 1100, 140, 190] }, { rect: [1205, 1140, 90, 130], cut: true },
    ],
    monsters: {}, bossHp: 180, bossAt: { x: 1000, y: 950 }, affixes: [],
    rules: { ...stage, ammo: { ghost: 2, drill: 2, mole: 2, weight: 2 } },
  },
  // --- Крепость ---
  {
    id: 'cm-9', chapter: 'fort', title: 'Два фронта', boss: null,
    twist: 'Враги заодно и заходят с двух сторон. Спину не подставляй.',
    brief: 'Ты в середине, слева «Новички», справа «Бойцы», и друг в друга они не стреляют.',
    foes: '«Новички» слева, «Бойцы» справа — заодно', weapons: [], stars: { turns: 10 },
    seed: 3109, shape: 'islands', layout: 'large', variant: 'classic',
    teams: [human(3), bot(2, 'rookie'), bot(2, 'fighter')],
    placement: [
      at(0, 900, 1240), at(0, 1000, 1240), at(0, 1100, 1240),
      at(1, 200, 1240, 70), at(2, 1800, 1240, 70), at(1, 400, 1240, 70), at(2, 1600, 1240, 70),
    ],
    rules: { ...isles, allies: [[1, 2]], ammo: { cluster: 2, airstrike: 2 } },
  },
  {
    id: 'cm-10', chapter: 'fort', title: 'Кукла', boss: null,
    twist: 'У твоих по 15 здоровья, у Громил — по сто. Поделитесь по-братски.',
    brief: 'Кукла вуду делит здоровье поровну: тебе половину, Громиле половину.',
    foes: 'двое Громил («Боец»)', weapons: ['voodoo'], stars: { turns: 6 },
    seed: 1010, shape: 'islands', layout: 'stairs', variant: 'classic',
    teams: [human(3), bot(2, 'fighter')],
    placement: [at(0, 400, 1240, 15), at(0, 560, 1240, 15), at(0, 720, 1240, 15), at(1, 1300, 1240), at(1, 1500, 1240)],
    rules: { ...stage, ammo: { voodoo: 4 } },
  },
  {
    id: 'cm-11', chapter: 'fort', title: 'Звездопад', boss: null,
    twist: 'Каждые три хода с неба падают метеориты. Продержись шесть своих ходов.',
    brief: 'Врагов больше, небо злое. Не обязательно побеждать — обязательно выжить.',
    foes: 'трое «Снайперов»', weapons: ['dirtball'], stars: {},
    seed: 1111, shape: 'islands', layout: 'mixed', variant: 'classic',
    teams: [human(3), bot(3, 'sniper')],
    objective: { kind: 'survive', turns: 6 },
    rules: { ...isles, affix: 'meteors', ammo: { dirtball: 3 } },
  },
  {
    id: 'cm-12', chapter: 'fort', title: 'Железный Смайл', boss: 'robot',
    twist: 'У Смайла три фазы: ракеты, потом удары по меткам ⚠️, потом дроны. Острова плывут.',
    brief: 'Финал. Железный Смайл злеет с каждой третью здоровья: уходи с меток, сбивай дронов, догоняй его по островам.',
    foes: 'Железный Смайл и его дроны', weapons: ['homing', 'weight'], stars: { turns: 14 },
    seed: 1212, shape: 'islands', layout: 'small', variant: 'classic',
    teams: [human(3)],
    monsters: {}, bossHp: 300, affixes: [],
    rules: { ...isles, affix: 'isles', ammo: { homing: 2, weight: 2, sticky: 2 } },
  },
  // --- Ржавый цех: у каждого босса один новый тактический паттерн ---
  {
    id: 'cm-13', chapter: 'foundry', title: 'Печь', boss: 'foundry_heat',
    twist: 'Красная зона вспыхивает через ход. Пока горит метка, Печь защищена.',
    brief: 'Уходи из круга и стреляй, пока Печь остывает.',
    foes: 'Печь', weapons: ['grenade', 'sticky'], stars: { turns: 8 },
    seed: 1313, shape: 'islands', layout: 'large', variant: 'lava',
    teams: [human(3)], placement: [at(0, 490, 1250), at(0, 665, 1250), at(0, 845, 1250)],
    bossAt: { x: 1210, y: 1311 }, bossHp: 165,
    rules: { ...isles, turnTime: 40, ammo: { grenade: 5, sticky: 3 } },
  },
  {
    id: 'cm-14', chapter: 'foundry', title: 'Глухой Колокол', boss: 'foundry_bell',
    twist: 'Удар кольцом от самого Колокола. Опасен край площадки.',
    brief: 'Оставайся за кольцом и перебрасывай снаряды через пролёт.',
    foes: 'Глухой Колокол', weapons: ['ghost', 'drill'], stars: { turns: 9 },
    seed: 1414, shape: 'islands', layout: 'stairs', variant: 'classic',
    teams: [human(3)], placement: [at(0, 420, 1250), at(0, 630, 1250), at(0, 840, 1250)],
    bossAt: { x: 1270, y: 1249 }, bossHp: 190,
    rules: { ...isles, turnTime: 40, ammo: { ghost: 4, drill: 3 } },
  },
  {
    id: 'cm-15', chapter: 'foundry', title: 'Магнитный Дирижёр', boss: 'foundry_magnet',
    twist: 'Пурпурная полоса тянет к боссу, но не перескакивает на другой ярус.',
    brief: 'Уходи на другой уровень тросом. На следующем ходу магниты выключатся.',
    foes: 'Магнитный Дирижёр', weapons: ['weight', 'homing'], stars: { turns: 10 },
    seed: 1515, shape: 'islands', layout: 'mixed', variant: 'classic',
    teams: [human(3)], placement: [at(0, 600, 984), at(0, 900, 986), at(0, 1020, 978)],
    bossAt: { x: 1450, y: 1016 }, bossHp: 215,
    rules: { ...isles, turnTime: 40, ammo: { weight: 4, homing: 3 } },
  },
  {
    id: 'cm-16', chapter: 'foundry', title: 'Ледяная Королева', boss: 'foundry_frost',
    twist: 'Метка ломает землю и замораживает, а ядро летит сразу.',
    brief: 'Не стой на площадке с меткой. Замёрзший пропустит ход.',
    foes: 'Ледяная Королева', weapons: ['homing', 'beacon'], stars: { turns: 11 },
    seed: 1616, shape: 'islands', layout: 'large', variant: 'ice',
    teams: [human(3)], placement: [at(0, 500, 1250), at(0, 810, 1215), at(0, 1030, 955)],
    bossAt: { x: 1510, y: 965 }, bossHp: 240,
    rules: { ...isles, turnTime: 40, ammo: { homing: 5, beacon: 3, ghost: 3 } },
  },
  {
    id: 'cm-17', chapter: 'foundry', title: 'Король Затмения', boss: 'foundry_eclipse',
    twist: 'При половине здоровья босс отмечает две разнесённые цели и выпускает жуков-мин.',
    brief: 'Держи путь отхода, сбивай жуков и бей между золотыми метками.',
    foes: 'Король Затмения', weapons: ['homing', 'weight'], stars: { turns: 13 },
    seed: 1717, shape: 'islands', layout: 'mixed', variant: 'lava',
    teams: [human(3)], placement: [at(0, 586, 1005), at(0, 925, 1000), at(0, 1030, 997)],
    bossAt: { x: 1130, y: 798 }, bossHp: 270,
    rules: { ...isles, turnTime: 40, ammo: { homing: 6, weight: 4, sticky: 4, ghost: 3 } },
  },
  // --- Ночная ярмарка: боссы entities/fairBosses.js ---
  {
    id: 'cm-18', chapter: 'fair', title: 'Бей крота', boss: 'fair_mole',
    twist: 'Землеед каждый круг выкапывается в новом месте — там, где метка ⚠️.',
    brief: 'Уходи с метки, а на неё оставь мину: вылезет прямо на подарок.',
    foes: 'Землеед', weapons: ['mine', 'grenade'], stars: { turns: 10 },
    seed: 1818, shape: 'islands', layout: 'large', variant: 'classic',
    teams: [human(3)], bossHp: 300, bossAt: { x: 1100, y: 1250 },
    rules: { ...isles, turnTime: 40, ammo: { mine: 3, sticky: 3, grenade: 4 } },
  },
  {
    id: 'cm-19', chapter: 'fair', title: 'Комната смеха', boss: 'fair_mirror',
    twist: 'Отражатель отвечает тем же оружием, которым его ударили, и прыгает в другое место.',
    brief: 'Чем сильнее бьёшь, тем больнее ответ. Ударь и спрячься от своего же снаряда.',
    foes: 'Отражатель', weapons: ['shotgun', 'grenade'], stars: { turns: 12 },
    seed: 1919, shape: 'islands', layout: 'mixed', variant: 'classic',
    teams: [human(3)], bossHp: 260, bossAt: { x: 1350, y: 1250 },
    rules: { ...isles, turnTime: 40, ammo: { shotgun: 4, grenade: 4, homing: 2 } },
  },
  {
    id: 'cm-20', chapter: 'fair', title: 'Вверх по башне', boss: 'fair_flyer',
    twist: 'Снизу идёт вода, а Беглец каждый круг улетает выше. 30 урона за круг — оглушён.',
    brief: 'Гонись за ним тросом и бей сильно: оглушённый не улетит.',
    foes: 'Беглец', weapons: ['homing', 'sticky'], stars: { turns: 9 },
    seed: 2020, shape: 'tower', variant: 'classic',
    teams: [human(3)], bossHp: 220, bossAt: { x: 600, y: 1300 },
    placement: [at(0, 140, 1300), at(0, 250, 1300), at(0, 360, 1300)],
    rules: { ...isles, turnTime: 45, hook: 4, flood: { after: 2, step: 45 }, ammo: { homing: 4, sticky: 4, grenade: 4 } },
  },
  {
    id: 'cm-21', chapter: 'fair', title: 'Залпы', boss: 'fair_spray',
    twist: 'Кукловод мечет шары, и каждый залп вдвое больше прошлого. Куда и сколько — написано над ним.',
    brief: 'Успей добить: седьмой залп — 320 шаров. Насыпь и щит выручат ненадолго.',
    foes: 'Кукловод', weapons: ['dirtball', 'guard'], stars: { turns: 7 },
    seed: 2121, shape: 'islands', layout: 'large', variant: 'classic',
    teams: [human(3)], bossHp: 225, bossAt: { x: 1300, y: 1250 },
    rules: { ...isles, turnTime: 40, ammo: { dirtball: 6, guard: 2, grenade: 4, sticky: 3 } },
  },
  // --- Кража праздника: боссы entities/winterBosses.js ---
  {
    id: 'cm-22', chapter: 'winter', title: 'Снежный Ком', boss: 'winter_snowman',
    twist: 'Снял за круг меньше 20 — он накатает снега: вырастет и подлечится.',
    brief: 'Кто-то слепил сторожа и ушёл. Бей каждый ход, не давай ему расти.',
    foes: 'Снежный Ком', weapons: ['shotgun', 'grenade'], stars: { turns: 9 },
    seed: 2222, shape: 'islands', layout: 'large', variant: 'ice',
    teams: [human(3)], bossHp: 230, bossAt: { x: 1200, y: 1250 },
    rules: { ...isles, turnTime: 40, ammo: { shotgun: 4, grenade: 5, homing: 2 } },
  },
  {
    id: 'cm-23', chapter: 'winter', title: 'Крепкий орешек', boss: 'winter_cracker',
    twist: 'Спереди у Щелкунчика щит. Бей в спину или сверху — он поворачивается к ближнему.',
    brief: 'Один отвлекает, другой стреляет в спину. Близко не подходи: щёлкнет.',
    foes: 'Щелкунчик', weapons: ['airstrike', 'sticky'], stars: { turns: 11 },
    seed: 2323, shape: 'islands', layout: 'large', variant: 'classic',
    teams: [human(3)], bossHp: 230, bossAt: { x: 1000, y: 1250 },
    placement: [at(0, 520, 1240), at(0, 1480, 1240), at(0, 380, 1240)],
    rules: { ...isles, turnTime: 40, ammo: { airstrike: 2, sticky: 3, grenade: 4 } },
  },
  {
    id: 'cm-24', chapter: 'winter', title: 'Почтальон', boss: null,
    twist: 'Почтальон несёт письма Деду Морозу. Погибнет он — провал.',
    brief: 'Почтальон стреляет плохо, зато на твоей стороне. Уведи огонь на себя и добей засаду.',
    foes: 'трое «Бойцов» в засаде', weapons: ['guard', 'homing'], stars: { turns: 8 },
    seed: 2424, shape: 'islands', layout: 'mixed', variant: 'ice',
    teams: [human(3), bot(1, 'rookie'), bot(3, 'fighter')],
    placement: [at(0, 620, 1240), at(1, 420, 1240), at(2, 1300, 1240, 70), at(0, 760, 1240), at(2, 1480, 1240, 70), at(0, 900, 1240), at(2, 1660, 1240, 70)],
    objective: { kind: 'eliminate', protect: 1, text: 'Выбить засаду и уберечь Почтальона' },
    rules: { ...isles, allies: [[0, 1]], ammo: { homing: 3, guard: 2, grenade: 3 } },
  },
  {
    id: 'cm-25', chapter: 'winter', title: 'Подарочки', boss: 'winter_tree',
    twist: 'Красный подарок рванёт у тебя, зелёный лечит Ёлку. Подбей зелёный — рванёт на ней.',
    brief: 'Ёлка обиделась, что её срубили. Её же подарками её и бей.',
    foes: 'Злая Ёлка', weapons: ['grenade', 'shotgun'], stars: { turns: 11 },
    seed: 2525, shape: 'islands', layout: 'large', variant: 'classic',
    teams: [human(3)], bossHp: 280, bossAt: { x: 1200, y: 1250 },
    rules: { ...isles, turnTime: 40, ammo: { grenade: 5, shotgun: 4, cluster: 2 } },
  },
  {
    id: 'cm-26', chapter: 'winter', title: 'Дед Отморозок', boss: 'winter_frost',
    twist: 'Каждый третий круг — стужа. Кто не в круге костра, теряет 20 здоровья.',
    brief: 'Грейся, стреляй и держи путь к другому костру: разозлится — начнёт их задувать.',
    foes: 'Дед Отморозок', weapons: ['homing', 'weight'], stars: { turns: 13 },
    seed: 2626, shape: 'islands', layout: 'large', variant: 'ice',
    teams: [human(3)], bossHp: 340, bossAt: { x: 1450, y: 1250 },
    placement: [at(0, 420, 1240), at(0, 620, 1240), at(0, 820, 1240)],
    fires: [{ x: 460, y: 1240 }, { x: 780, y: 1240 }, { x: 1120, y: 1240 }],
    rules: { ...isles, turnTime: 45, ammo: { homing: 4, weight: 3, sticky: 3, grenade: 4 } },
  },
];

export const STORY_BY_ID = Object.fromEntries(STORY.map((m) => [m.id, m]));

/** Открыта ли миссия: первая всегда, дальше — после победы в предыдущей. */
export function storyOpen(done, id) {
  const i = STORY.findIndex((m) => m.id === id);
  if (i < 0) return false;
  return i === 0 || done.has(STORY[i - 1].id);
}

/**
 * Звёзды победы (1…3): ★ — победа; ★★ — не дольше stars.turns своих ходов
 * (у миссии без порога — потерять не больше одного бойца); ★★★ — ещё и
 * без потерь бойцов. lost — сколько своих бойцов выбыло (true = хоть один).
 */
export function storyStarsFor(m, { turns, lost }) {
  const n = Number(lost) || 0;
  const two = m.stars?.turns ? turns <= m.stars.turns : n <= 1;
  if (!two) return 1;
  return n ? 2 : 3;
}

/** Пройдена ли глава целиком. done — Set пройденных id. */
export function storyChapterCleared(done, chapterId) {
  return STORY.filter((m) => m.chapter === chapterId).every((m) => done.has(m.id));
}

/** Задача миссии одной строкой (ключи перевода). */
export function storyObjectiveText(m) {
  if (m.objective?.kind === 'survive') return `Продержаться ${m.objective.turns} своих ходов`;
  if (m.objective?.text) return m.objective.text;
  if (m.boss) return 'Повалить босса';
  return 'Выбить всех врагов';
}
