import { MISSION_BY_ID } from '../campaign/missions.js';
import { CHALLENGE_BY_ID } from '../campaign/challenges.js';
import { ASCENT_BY_ID, chapterOf } from '../campaign/ascent.js';
import { PUZZLES } from '../campaign/puzzleSet.js';
import { STORY_BY_ID } from '../campaign/story.js';
import { siegeSeed } from '../core/siege.js';
import { isTowerRoom } from '../net/rooms.js';

/**
 * Описание партии: что именно строить сцене.
 *
 * Меню кладёт такой объект в registry ('match'), сцена его читает. Прямой
 * заход по адресу (или тест) описания не даёт — тогда берётся обычный
 * хотсит, ровно как было до всяких меню.
 *
 * ЭКСПОРТЫ — фабрики описаний: HOTSEAT, quickMatch, towerMatch, islandsMatch, partyMatch,
 * partyOnlineMatch (живая «Лобби», net/party.js),
 * rookieMatch, tutorialMatch, campaignMatch, dailySeed/dailyMatch,
 * ascentMatch, challengeMatch, puzzleMatch, storyMatch, onlineMatch, fallbackMatch; QUICK_OPTIONS.
 * Зовут: MenuScene, BootScene (onlineMatch), GameScene (fallbackMatch,
 * перезапуск), net/duel.js (duelMatch строится из towerMatch), tools/sim,
 * tools/passability.mjs, tests (match, terrain, single).
 *
 * СХЕМА ОПИСАНИЯ (что читают GameScene, net/*, loadout, аналитика):
 *   mode      — 'quick' | 'campaign' | 'ascent' | 'daily' | 'challenge' |
 *               'puzzle' | 'story' | 'siege' | 'roulette' | 'raid' | 'online' | 'duel'; строки ходят в server/analytics.mjs
 *               (MODES), core/loadout.js loadoutApplies и GameScene;
 *   teams     — [{ worms, control: 'human' | 'bot', level? (id BOT_LEVELS) }];
 *   rules     — { turnTime, hook (тросов за ход), walk (запас шагов),
 *               tactics, crateChance, bounce, roll, flood: { after, step,
 *               death? } | null, wind, windRange, ammo, enemyAmmo, only, loadout,
 *               arsenal (версия правил арсенала и ящиков, core/loadout.js),
 *               gravity, hookRange, groundFriction, liquid, affix (аффикс
 *               боя: true — от зерна, 'id' — этот, false — нет;
 *               core/battleAffix.js) } — часть полей
 *               дописывает вид башни (shapes.js TOWER_VARIANTS);
 *   seed, shape ('tower', 'island'…), variant (вид башни), biome;
 *   monsters  — { slime, cactus } (только башня); boss (true | id босса |
 *               false), bossHp; affixes (null — по виду башни, [] — нет);
 *               «История»: bossAt, totems (entities/storyBosses.js), fires (костры, winterBosses.js);
 *   missionId / challengeId / ascentId / storyId / day / duelId — откуда бой;
 *   earth     — правка земли «Истории» [{rect|oval:[x,y,w,h], cut?}]
 *               (game/story.js); rules.allies — союзы команд [[0, 1]];
 *   puzzle    — «Задача дня» (puzzleMatch): { id, slot, day, practice,
 *               demo, fails }; placement — [{team, x, y, hp}] вместо
 *               расстановки от зерна (spawn.js); rules.sling (рогатка без
 *               троса), rules.still (ни шагу), rules.waterY (вода выше);
 *   tutorial, party, fallback — флаги особых режимов;
 *   raid      — «Пати на босса»: { boss: id | 'random', seats } (core/raid.js);
 *   partyRoom, partySeats, partyTeam — живая «Лобби»: код комнаты,
 *               места [{id,name,skin,cos}|null] (null — бот) и своё место
 *               этого клиента (только вид: скины, «моя команда» до сессии).
 * Вложенные объекты (flood, ammo) бывают общими с данными кампаний —
 * описание не менять на месте, только копией.
 *
 * ИНВАРИАНТЫ.
 *   • towerMatch().rules (через islandsMatch) уходят в onlineMatch,
 *     partyOnlineMatch и в net/duel.js duelMatch:
 *     их считают оба клиента (и старые, из кэша) — это протокол, а не
 *     настройка. dailyMatch — правила общей таблицы дня: одинаковы у всех.
 *   • dailySeed совпадает с server/dailytower.mjs (сверяет tests/api.mjs).
 *
 * Подводный камень: onlineMatch читает globalThis.location (?map=classic)
 * и net/rooms.js — платформа внутри core.
 */

export const HOTSEAT = {
  mode: 'quick',
  teams: [
    { worms: 2, control: 'human' },
    { worms: 2, control: 'human' },
  ],
  rules: {},
};

/**
 * Быстрая игра: случайная карта, соперник — человек рядом или бот.
 *
 * opts — настройки из меню: worms (бойцов в команде), turnTime (секунд на
 * ход), shape (форма карты или 'random'). Без них — как раньше: 2 на 2,
 * 30 секунд, форма от зерна.
 */
export function quickMatch(botLevel = null, opts = {}) {
  const worms = Math.max(1, Math.min(4, Number(opts.worms) || 2));
  const rules = {};
  if (Number(opts.turnTime) > 0) rules.turnTime = Number(opts.turnTime);
  return {
    mode: 'quick',
    teams: [
      { worms, control: 'human' },
      botLevel
        ? { worms, control: 'bot', level: botLevel }
        : { worms, control: 'human' },
    ],
    rules,
    ...(opts.shape && opts.shape !== 'random' ? { shape: opts.shape } : {}),
  };
}

/**
 * Башня: высокая арена, крюк-трос, короткий ход. Соперник — бот или
 * человек рядом. Играется в любой ориентации телефона.
 */
export function towerMatch(botLevel = null) {
  return {
    mode: 'quick',
    shape: 'tower',
    teams: [
      { worms: 2, control: 'human' },
      botLevel
        ? { worms: 2, control: 'bot', level: botLevel }
        : { worms: 2, control: 'human' },
    ],
    // Протокол сетевого боя: см. шапку, не менять без версии правил дуэли.
    // bounce и roll — граната на тесных этажах прыгает и катится вдвое слабее
    // flood — с 9-го хода вода каждый ход поднимается на 85 px: бой сам
    // сжимается к верхним этажам и кончается за несколько минут
    // hook — тросов на ход: два (с одним по башне не добраться до соперника;
    // в дуэлях — с правил 5, net/duel.js)
    // tactics — тактические правила (GameScene): запас шагов на ход, ракета вплотную не взводится, прямое попадание сильнее,
    // отброс слабее, отход после выстрела, «Окопаться», честный первый ход
    // walk — запас шагов на ход, px: 440 (было 260 — бегать по этажам было
    // тесно); в дуэлях — с правил 6, начатые раньше — 260 (net/duel.js)
    // climb — ступеньки между этажами (towerLayouts.js addSteps): кто внизу,
    // забирается легче, а сидящий наверху меньше выигрывает
    // crateChance 0.45 (было 0.3) — с COMPAT 5: ящиков больше, в них новое
    // оружие и двойные (правила арсенала 2, core/loadout.js arsenalOf); в
    // дуэлях — с правил 7, начатые раньше — 0.3 и прежний арсенал (net/duel.js)
    // affix — аффикс боя от зерна (core/battleAffix.js): один на бой, примерно
    // каждый пятый бой без него; в дуэлях — с правил 8 (net/duel.js). Аффиксы
    // «Подъёма» по виду башни (match.affixes) в таком бою молчат — см. ниже
    rules: {
      turnTime: 25, hook: 2, walk: 440, tactics: true, crateChance: 0.45, bounce: 0.5, roll: 0.7,
      flood: { after: 8, step: 85 }, climb: true, affix: true,
    },
    affixes: [],
  };
}

/**
 * «Островки» — карта всех боёв с людьми: дуэлей по переписке с правил 6
 * (net/duel.js duelMatch), живого боя и «Лобби» (onlineMatch, partyMatch)
 * и быстрого боя с ботом-подменой (fallbackMatch): правила башни, но
 * карта shapes.js islands — широкая земля внизу и ярусы островков над
 * ней, старт на земле по разные стороны (в «Лобби» — полосами).
 * flood.death — вода идёт вверх с хода after+1 ИЛИ сразу со следующего
 * хода после первой гибели (что раньше; World.applyFlood). step 80: от
 * исходной воды (1440) до верхнего яруса (~350) — около 14 ходов.
 * Аффиксов нет: им хватает башни. Протокол дуэли — не менять без версии.
 */
export function islandsMatch(botLevel = null) {
  const m = towerMatch(botLevel);
  return {
    ...m,
    shape: 'islands',
    affixes: [],
    rules: { ...m.rules, flood: { after: 9, step: 80, death: true } },
  };
}

/**
 * Секретный режим «Вечеринка»: 3–4 команды на «Островках», каждая —
 * человек (по очереди на одном телефоне) или бот. Спрятан от обычного
 * меню (вход — пять тапов по заголовку «Режимы»), рейтинг не трогает.
 * seats — по месту на команду: 'human' или уровень бота ('rookie'…).
 * Вода поднимается позже: на круг уходит больше ходов, чем вдвоём.
 */
export function partyMatch(seats = ['human', 'human', 'human']) {
  const n = Math.max(3, Math.min(4, seats.length));
  const m = islandsMatch(null);
  return {
    ...m,
    party: true,
    teams: seats.slice(0, n).map((s) => (s === 'human'
      ? { worms: 2, control: 'human' }
      : { worms: 2, control: 'bot', level: s })),
    // Вода — по ходам, не от первой гибели: при 3–4 командах первая
    // гибель приходит рано, и бой сжимался бы раньше, чем все сходили
    rules: { ...m.rules, flood: { after: 4 * n, step: 80 } },
  };
}

/**
 * Живая «Лобби» по коду (net/party.js): правила «Вечеринки» на 3–4
 * команды, но каждый человек — со своего телефона, пустые места — боты
 * «Боец». mode 'online': арсенал как с человеком, бой без рейтинга (код
 * комнаты на «Z»). Описание у всех клиентов одно и то же, кроме partyTeam —
 * его сцена берёт только для вида.
 * @param {{seed:number, seats:Array<object|null>}} game — что разослал создатель
 */
export function partyOnlineMatch(game, room, myTeam) {
  const seats = game.seats.map((s) => (s ? 'human' : 'fighter'));
  const m = partyMatch(seats);
  return {
    ...m,
    mode: 'online',
    seed: game.seed,
    partyRoom: room,
    partySeats: game.seats.map((s) => (s ? { ...s } : null)),
    partyTeam: myTeam,
  };
}

/**
 * Первые бои новичка: спокойная классическая башня, вода поднимается
 * позже обычного. Случайный вариант
 * (лава с извержением, лёд, ветер) в первом же бою путал: победа приходила
 * от стихии, а не от выстрела.
 */
export function rookieMatch() {
  const m = towerMatch('rookie');
  // Вода — позже (с 15-го хода): первые бои должны решаться выстрелами.
  // Слепые игроки побеждали, потому что соперник тонул сам, и не понимали за что
  // windRange — ветер слабый (±60 вместо ±300): первый бой учит целиться,
  // а не угадывать снос. Только этот офлайн-бой: CFG, дуэли и сеть — как были.
  // При lo < 0 rollWind не тянет лишнего числа из ГПСЧ хода
  // affix — без аффикса боя: первые бои учат стрелять, а не стихии
  return { ...m, variant: 'classic', rules: { ...m.rules, flood: { after: 14, step: 85 }, windRange: [-60, 60], affix: false } };
}

/**
 * Обучение: «Первый выстрел» без потопа — мишень не должна утонуть сама.
 * lesson — номер короткого урока 1…3 (src/ui/Coach.js; без тренера — на
 * компьютере — это просто весь бой целиком).
 */
export function tutorialMatch(lesson = 1) {
  const m = challengeMatch('first');
  // Правила — как в бою на башне (тактика): тренировка учит тому, во что потом играть
  return { ...m, tutorial: true, lesson, rules: { ...m.rules, flood: null, tactics: true, hook: 1, walk: 260 } };
}

/**
 * «Полигон»: всё оружие без счёта патронов, против трёх мишеней (бот
 * «dummy» пропускает ход) на «Островках» без воды. Ни монет, ни рейтинга,
 * ни заданий — итог свой (game/result.js → _rangeOver). Арсенал боя
 * (core/loadout.js) сюда не применяется: режим не из его списка.
 */
export function rangeMatch({ balance = false, shape = 'islands' } = {}) {
  const m = shape === 'tower' ? towerMatch(null) : islandsMatch(null);
  return {
    ...m,
    mode: 'range', rangeBalance: balance,
    teams: [{ worms: 1, control: 'human' }, { worms: 3, control: 'bot', level: 'dummy' }],
    rules: { ...m.rules, flood: null, unlimited: true, turnTime: 90, affix: false },
  };
}

/**
 * «Осада»: трое против бесконечных волн чудищ на «Островках» без воды.
 * Волны, усиления и итог — scenes/game/siege.js, правила — core/siege.js.
 * week — «Осада недели»: зерно недели, итог идёт в общую таблицу
 * (server/siege.mjs); без неё — случайная карта, только свой рекорд.
 */
export function siegeMatch(week = null) {
  const m = islandsMatch(null);
  return {
    ...m,
    mode: 'siege', layout: 'large',
    ...(week ? { siegeWeek: week, seed: siegeSeed(week) } : {}),
    teams: [{ worms: 3, control: 'human' }],
    rules: { ...m.rules, turnTime: 40, flood: null, affix: false, crateChance: 0.25,
      ammo: { grenade: 4, shotgun: 3, homing: 1, sticky: 1 } },
  };
}

/**
 * «Пати на босса»: 2–4 игрока одной стороной против босса, у каждого — один
 * боец. Правила — core/raid.js, бой — scenes/game/raid.js.
 * @param {object} o
 * @param {string} [o.boss] — id босса или 'random' (от зерна)
 * @param {string[]} [o.seats] — на одном телефоне: 'human' | 'bot' на место
 * @param {object} [o.game] — живая «Лобби»: {seed, seats, raid} из net/party.js,
 *   тогда же room и myTeam (как в partyOnlineMatch)
 */
export function raidMatch({ boss = 'random', seats = null, game = null, room = null, myTeam = null } = {}) {
  const list = (game ? game.seats.map((s) => (s ? 'human' : 'bot')) : seats ?? ['human', 'bot']).slice(0, 4);
  const m = islandsMatch(null);
  return {
    ...m,
    mode: 'raid', layout: 'large',
    raid: { boss: game?.raid ?? boss, seats: list },
    teams: list.map((s) => (s === 'human' ? { worms: 1, control: 'human' } : { worms: 1, control: 'bot', level: 'fighter' })),
    rules: { ...m.rules, turnTime: 40, hook: 3, walk: 440, flood: null, affix: false, crateChance: 0.35,
      allies: [list.map((_, i) => i)] },
    ...(game ? {
      seed: game.seed, partyRoom: room, partyTeam: myTeam,
      partySeats: game.seats.map((s) => (s ? { ...s } : null)),
    } : {}),
  };
}

/**
 * «Рулетка»: «Островки» двое на двое, оружие на каждый круг выдаёт барабан
 * (core/roulette.js). botLevel null — вдвоём на одном телефоне.
 */
export function rouletteMatch(botLevel = 'fighter') {
  const m = islandsMatch(botLevel);
  return { ...m, mode: 'roulette', rules: { ...m.rules, roulette: true, crateChance: 0, affix: false, turnTime: 35 } };
}

/** Варианты настроек быстрой игры — для меню и проверки сохранённых. */
export const QUICK_OPTIONS = {
  worms: [2, 3, 4, 1],
  turnTime: [30, 45, 60, 20],
};

/** Миссия кампании: карта, стороны и особые условия из описания миссии. */
export function campaignMatch(missionId) {
  const m = MISSION_BY_ID[missionId];
  if (!m) return quickMatch(null);
  return {
    mode: 'campaign',
    missionId: m.id,
    seed: m.seed,
    biome: m.biome,
    shape: m.shape ?? 'island',
    teams: m.teams.map((t) => ({ ...t })),
    rules: { ...m.rules },
  };
}

/** Зерно «Башни дня» из строки YYYY-MM-DD. То же — dailySeed в server/dailytower.mjs. */
export function dailySeed(day) {
  let h = 2166136261;
  for (const ch of `daily:${day}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 900000 + 100000;
}

/**
 * «Башня дня»: одна башня на всех на сутки — двое против двух «Бойцов», два
 * слизня и кактус. Вид башни — от зерна. Итог (ходы, здоровье) уходит в
 * таблицу дня на сервер, поэтому правила здесь — свои и неизменные (не
 * общие с «Подъёмом»): подкрутка кривой кампании не должна менять таблицу.
 */
export function dailyMatch(day) {
  return {
    mode: 'daily',
    day,
    seed: dailySeed(day),
    shape: 'tower',
    teams: [{ worms: 2, control: 'human' }, { worms: 2, control: 'bot', level: 'fighter' }],
    rules: { turnTime: 35, hook: 3, crateChance: 0.25, bounce: 0.5, roll: 0.7, flood: { after: 8, step: 85 } },
    monsters: { slime: 2, cactus: 1 },
    boss: false,
  };
}

/** Бой кампании «Подъём»: башня главы, монстры, Великан в конце главы. */
export function ascentMatch(id) {
  const m = ASCENT_BY_ID[id];
  if (!m) return towerMatch('rookie');
  return {
    mode: 'ascent',
    ascentId: m.id,
    seed: m.seed,
    shape: 'tower',
    variant: chapterOf(m).variant,
    teams: m.teams.map((t) => ({ ...t })),
    rules: { flood: { after: 9, step: 85 }, ...m.rules },
    monsters: { ...(m.monsters ?? {}) },
    boss: m.boss === true ? true : (m.boss || false),
    bossHp: m.bossHp ?? null,
    // null — по виду башни (entities/Affixes.js, DEFAULT_AFFIXES)
    affixes: m.affixes ?? null,
  };
}

/** Испытание на башне: его зерно, вид башни, стороны и правила (вода — с 9-го хода, если своей нет). */
export function challengeMatch(id) {
  const c = CHALLENGE_BY_ID[id];
  if (!c) return towerMatch('rookie');
  return {
    mode: 'challenge',
    challengeId: c.id,
    seed: c.seed,
    shape: 'tower',
    variant: c.variant,
    teams: c.teams.map((t) => ({ ...t })),
    rules: { flood: { after: 8, step: 85 }, ...c.rules },
  };
}

/** Сетевая партия: обе стороны — люди, состав как в обычной быстрой игре. */
export function onlineMatch(room = null) {
  // Все сетевые бои — на «Островках», как дуэли: и рейтинг, и без рейтинга,
  // и турниры, и с другом по ссылке. Режим по-прежнему зашит в код
  // комнаты, карта — нет.
  // ?map=classic в адресе — прежняя широкая карта: для отладки и для
  // проверки сетевого движка в tests/net.mjs
  const classic = new URLSearchParams(globalThis.location?.search ?? '').get('map') === 'classic';
  // Аффикс боя — и здесь: сетевой движок проверяется с ним (tests/net.mjs)
  if (classic && !isTowerRoom(room)) return { ...HOTSEAT, mode: 'online', rules: { affix: true } };
  return { ...islandsMatch(null), mode: 'online' };
}

/**
 * Быстрый бой, где соперник не нашёлся: «Островки» против бота — та же
 * карта, что и с человеком. В рейтинг не идёт — бой с ботом рейтинг не
 * двигает нигде. Игроку это говорится прямо.
 */
export function fallbackMatch() {
  return { ...islandsMatch('fighter'), fallback: true };
}

/**
 * «Задача дня» (core/puzzles.js): готовая позиция из набора — «Островки»
 * по зерну задачи, бойцы на своих местах и со своим здоровьем, ветер,
 * выданное оружие, один выстрел. Ни шагов, ни троса, ни таймера-угрозы;
 * рогатка — как на башне (rules.sling). Цель и итог — scenes/game/puzzle.js.
 * opts: day, slot (0..2), practice (вне зачёта), demo (показать решение),
 * fails (сколько зачётных попыток уже не вышло — для подсказки).
 * Правила — часть проверки набора (tools/puzzles.mjs гоняет ровно это
 * описание): поменял — перепроверь набор.
 */
export function puzzleMatch(id, opts = {}) {
  const p = PUZZLES.find((x) => x.id === id);
  if (!p) return towerMatch('rookie');
  return puzzleMatchOf(p, opts);
}

/** То же по самой задаче (tools/puzzles.mjs строит кандидатов, которых ещё нет в наборе). */
export function puzzleMatchOf(p, opts = {}) {
  const teams = [0, 1].map((t) => ({ worms: p.worms.filter((w) => w[0] === t).length, control: t ? 'bot' : 'human', ...(t ? { level: 'dummy' } : {}) }));
  return {
    mode: 'puzzle',
    seed: p.seed,
    shape: 'islands',
    layout: p.layout,
    affixes: [],
    teams,
    placement: p.worms.map(([team, x, y, hp]) => ({ team, x, y, hp })),
    puzzle: {
      id: p.id, slot: opts.slot ?? 0, day: opts.day ?? null, practice: Boolean(opts.practice),
      demo: Boolean(opts.demo), fails: opts.fails ?? 0,
    },
    // Сама задача: цель и решение берёт сцена (game/puzzle.js puzzleDef) —
    // и у кандидата tools/puzzles.mjs, которого ещё нет в наборе
    puzzleDef: p,
    rules: {
      turnTime: 99, hook: 0, sling: true, still: true, wind: p.wind, crateChance: 0,
      bounce: 0.5, roll: 0.7, flood: null, waterY: p.waterY ?? null,
      only: Object.keys(p.weapons), ammo: { ...p.weapons },
    },
  };
}

/**
 * Миссия «Истории» (campaign/story.js): карта по зерну миссии, стороны,
 * правила, расстановка и правка земли, монстры и босс. Аффиксов башни нет,
 * если миссия их не задала (на «Островках» их бы иначе выбрал вид места).
 * Итог, союзы и звёзды — scenes/game/story.js. Только офлайн.
 */
export function storyMatch(id) {
  const m = STORY_BY_ID[id];
  if (!m) return towerMatch('rookie');
  return {
    mode: 'story',
    storyId: m.id,
    seed: m.seed,
    shape: m.shape ?? 'islands',
    ...(m.layout ? { layout: m.layout } : {}),
    ...(m.variant ? { variant: m.variant } : {}),
    teams: m.teams.map((t) => ({ ...t })),
    rules: { ...m.rules, ...(m.rules.allies ? { allies: m.rules.allies.map((g) => [...g]) } : {}) },
    ...(m.placement ? { placement: m.placement.map((p) => ({ ...p })) } : {}),
    ...(m.earth ? { earth: m.earth.map((e) => ({ ...e })) } : {}),
    monsters: { ...(m.monsters ?? {}) },
    boss: m.boss === true ? true : (m.boss || false),
    bossHp: m.bossHp ?? null,
    ...(m.bossAt ? { bossAt: { ...m.bossAt } } : {}),
    ...(m.fires ? { fires: m.fires.map((p) => ({ ...p })) } : {}),
    ...(m.totems ? { totems: m.totems.map((p) => ({ ...p })) } : {}),
    affixes: m.affixes ?? [],
  };
}
