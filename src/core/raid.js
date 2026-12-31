/**
 * «Пати на босса» (match.mode 'raid') — правила без сцены: какие боссы, сколько
 * у них здоровья, сколько лежит сбитый, чем крепка клетка, как растёт связка.
 *
 * Смысл режима — выручать друг друга, поэтому каждое число здесь про двоих:
 *   • сбитый не гибнет, а лежит KO_ROUNDS кругов — поднимает его касание друга;
 *   • клетку, проклятие, панцирь и тотемы-близнецы один не осилит;
 *   • удары разных игроков за один круг складываются в связку (CHAIN).
 *
 * Зовут: scenes/game/raid.js (ход боя), entities/raidBosses.js (решения боссов),
 * core/match.js (raidMatch), net/party.js и menu/party.js (выбор босса),
 * net/trackRec.js и trackPlay.js (упаковка памяти босса в число).
 *
 * ДЕТЕРМИНИЗМ: чистые функции. Считает только тот, кто ведёт ход, остальные
 * получают запись и снимок (net/protocol.js raid). Числа влияют на бой:
 * поменял — подними COMPAT (net/compat.js). Русские строки — ключи en.js.
 */

/**
 * Боссы пати. special — по кругу, что босс делает в конце каждого круга; hp —
 * здоровье на одного игрока, crowd — поправка к нему для двоих, троих и
 * четверых (raidBossHp): подобрана боями ботов, чтобы те побеждали в двух боях
 * из трёх (tools/raid.mjs). draft — ещё не нарисован: в меню и в
 * «любом боссе» его нет, но сыграть можно (node tools/raid.mjs --boss id);
 * arsenal — у пати на этот бой всё оружие игры.
 */
export const RAID_BOSSES = {
  crab: {
    kind: 'raid_crab', hp: 270, crowd: [1.2, 1.18, 1.38], title: 'Капитан Краб', hint: 'панцирь — вскрывать вдвоём',
    special: ['shell', 'marks'],
  },
  shaman: {
    kind: 'raid_shaman', hp: 150, crowd: [0.88, 1.2, 1.32], title: 'Шаман', hint: 'тотемы-близнецы и проклятие',
    special: ['totems', 'curse', 'marks'],
  },
  robot: {
    kind: 'raid_robot', hp: 150, crowd: [0.76, 0.84, 1.18], title: 'Железный Смайл', hint: 'щит снимают две кнопки, а бьёт он всем арсеналом',
    special: ['drones', 'marks', 'salvo'],
  },

  kraken: {
    kind: 'raid_kraken', hp: 95, crowd: [1.05, 1.22, 1.65], title: 'Кракен', hint: 'рубите щупальца, вытаскивайте схваченных',
    special: ['grab', 'slam'],
  },

  doll: {
    kind: 'raid_doll', hp: 255, crowd: [0.81, 0.98, 1.2], title: 'Матрёна', hint: 'верх и низ — за один круг, внутри ещё одна',
    special: ['eggs', 'marks'],
  },

  clock: {
    kind: 'raid_clock', hp: 100, crowd: [1, 1.75, 2.2], title: 'Злые Ходики', hint: 'стрелка выбирает жертву — делите удар на всех',
    special: ['cuckoo', 'rest', 'cage'],
  },

  genie: {
    kind: 'raid_genie', hp: 160, crowd: [0.98, 1.06, 1.14], arsenal: true, title: 'Джинн', hint: 'загадывает оружие — ранит только оно',
    special: ['fist', 'marks'],
  },

  dragon: {
    kind: 'raid_dragon', hp: 285, crowd: [1.05, 1.38, 1.41], title: 'Дракон', hint: 'вдохнул — заткните пасть, взлетел — рвите крылья',
    special: ['breath', 'fly'],
  },
};
/** Кого можно выбрать и встретить случайно. */
export const RAID_BOSS_IDS = Object.keys(RAID_BOSSES).filter((id) => !RAID_BOSSES[id].draft);

/** Что босс готовит — словами для подписи над ним. */
export const SPECIAL_NAMES = {
  cage: 'клетка', marks: 'удары с неба', shell: 'панцирь', totems: 'тотемы',
  curse: 'проклятие', drones: 'дроны', salvo: 'залп',

  eggs: 'яйца-бомбы',

  cuckoo: 'кукушка', rest: 'передышка',

  fist: 'кулак',

  breath: 'пламя', fly: 'взлёт',
};

/** Босс боя: выбранный или, если «случайный», — от зерна (у всех один). */
export function raidBoss(id, seed = 0) {
  if (Object.hasOwn(RAID_BOSSES, id ?? '')) return id;
  return RAID_BOSS_IDS[(Number(seed) >>> 0) % RAID_BOSS_IDS.length];
}

/** Здоровье босса: на каждого игрока, с поправкой на их число. */
export function raidBossHp(id, seats) {
  const n = Math.max(2, Math.min(4, seats)), b = RAID_BOSSES[id];
  return Math.round(b.hp * n * b.crowd[n - 2]);
}

/** Сбит: сколько кругов ждёт друга; сколько здоровья у поднятого; как близко подойти, px. */
export const KO_ROUNDS = 3;
export const REVIVE_HP = 45;
export const REVIVE_R = 40;
/** Падение больнее не бьёт: удары босса и так сбрасывают с островов. */
export const FALL_MAX = 18;
/** Лёжа стреляет вполсилы. */
export const KO_DAMAGE = 0.5;

/** Множитель урона по боссу: сколько разных игроков уже попало за круг (с собой). */
export const CHAIN = [1, 1, 1.25, 1.5, 1.75];
export const chainMul = (n) => CHAIN[Math.max(1, Math.min(4, n))];

/** Клетка: здоровье, рывок пленника (раз за тап), рывков за ход, укус в конце круга. */
export const CAGE = { hp: 55, shake: 3, shakes: 8, bite: 10, time: 7 };
/** Проклятие: друг ближе near к концу круга — снято, иначе hit урона. */
export const CURSE = { near: 120, hit: 34 };
/** Панцирь: урон сквозь него и удар, которым его вскрыли. */
export const SHELL = { mul: 0.15, open: 1.5 };
/** Тотемы сломаны — столько кругов босс открыт. */
export const TOTEM_OPEN = 2;
/**
 * Матрёна: доля всего здоровья в каждой из четырёх половинок (остальное — у
 * малютки), сколько вернёт половина, если срослась, и сколько ей достаётся от
 * взрыва по соседней; weak — столько снимает хороший выстрел (расчёт ботов).
 * Малютка: ниже scared напугана, прыгает не ближе hop px, летит air секунд.
 */
export const DOLLS = { half: 0.2, heal: 0.4, splash: 0.5, weak: 40, scared: 0.5, hop: 260, air: 0.9 };
/**
 * Кракен. Щупалец — по одному на игрока и ещё одно, не больше max; здоровья в
 * каждом hp, а за третьего и четвёртого игрока — на more больше. Голова на
 * виду open кругов (считая этот), и толпой её бьют всю сразу.
 * soft — урон по всплывшей. Щупальце отпустит, когда с него снимут base и ещё
 * grip за каждого друга; bite — душит за круг. Удар — в reach px от щупальца:
 * slam — взрыв, push — отброс вбок.
 */
export const TENT = {
  hp: 60, more: 10, max: 5, open: 3, soft: 1.25, base: 12, grip: 8, bite: 18, reach: 62, push: 420,
  slam: { radius: 22, damageRadius: 86, damage: 44, knockback: 120, shake: 0.012 },
};
/**
 * Дракон. Сидит на высоте sit (доля до воды). burn — урон пламени каждому, кого
 * оно достало, ember — от огня, что остаётся на земле; choke — доля всего
 * здоровья за заткнутую пасть. open — кругов с открытым рубином, считая этот,
 * soft — урон по нему. air — кругов в воздухе, lift — на сколько взлетает, high —
 * урон по летящему; wing — здоровье крыла и more за каждого сверх двоих (weak —
 * столько снимает хороший выстрел, расчёт ботов).
 */
export const DRAKE = {
  sit: 0.85, burn: 45, ember: 6, choke: 0.12, open: 2, soft: 1.5, air: 2, lift: 120, high: 0.2, wing: 36, more: 20, weak: 28,
};
/**
 * Злые Ходики. Полночь: hit урона (за каждого сверх двоих ещё more) поровну на
 * всех, кто стоит не дальше near от того, на кого показывает стрелка; на ногах
 * один — бьют на долю alone.
 * open — множитель урона по часам, пока дверцы открыты. Кукушка: здоровье bird,
 * висит в hover px над бойцом; сбили — каждому стоящему heal здоровья.
 * after — секунд от боя часов до кукушки и клетки.
 */
export const CLOCKS = { hit: 50, more: 13, near: 120, alone: 0.5, open: 1.5, bird: 30, hover: 150, heal: 40, after: 1.1 };
/** С этого круга босс бьёт всё сильнее: бой не бесконечен. */
export const ENRAGE = { from: 10, step: 0.15 };
/** Ниже этой доли здоровья босс злится: урон ×RAGE.mul. */
export const RAGE = { at: 0.35, mul: 1.2 };

/** Во сколько раз больнее бьёт босс. */
export function bossMul(round, rage) {
  return (1 + Math.max(0, round - ENRAGE.from + 1) * ENRAGE.step) * (rage ? RAGE.mul : 1);
}

/** Состояние боя с боссом — целиком JSON: едет в снимке хода. */
export function newRaid(boss, teams) {
  return {
    boss, round: 1,
    ids: 0,                                 // номер последнего чудища (rid)
    chain: [],                              // кто попал по боссу за круг
    dmg: new Array(teams).fill(0),          // урон по боссу и его свите — по игрокам
    saves: new Array(teams).fill(0),        // сколько раз выручил
    marks: [],                              // [{x, y}] — куда ударит в конце круга
    curse: -1,                              // чья команда проклята
  };
}

/**
 * Память босса ⇄ одно целое для записи хода (net/track.js, поле a):
 * fields — [[имя, сколько значений]], значения — целые от нуля.
 */
export function packMem(fields, mem) {
  let n = 0;
  for (const [k, size] of [...fields].reverse()) n = n * size + Math.max(0, Math.min(size - 1, mem?.[k] | 0));
  return n;
}
export function unpackMem(fields, n, mem = {}) {
  let v = Math.max(0, Math.floor(Number(n) || 0));
  for (const [k, size] of fields) { mem[k] = v % size; v = Math.floor(v / size); }
  return mem;
}

/** Награда за босса — монеты сверх обычных за бой, раз в день на босса. */
export const RAID_COINS = 60;
