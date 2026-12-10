/**
 * Детерминированный ГПСЧ (mulberry32), производные потоки и сглаженный
 * value-noise для ландшафта.
 *
 * На этом стоит сетевая игра и дуэли: карта — чистая функция зерна и
 * порядка вызовов в каждом потоке, случайность хода — функция (зерно,
 * номер хода). Формулы makeRng/subRng/range/int менять нельзя: от них
 * зависят все карты, старты, ящики, ветер, арсенал и укрытия.
 *
 * Потоки (у каждого — свой порядок вызовов, он и есть результат):
 *   поток               | соль / откуда              | кто тянет, по порядку                        | у двух игроков
 *   основной            | makeRng(seed)              | GameScene: pickBiome, Terrain.generate        | обязан совпасть
 *                       |                            | (фазы, makeNoise1D, пещеры), старты и десант  |
 *   форма               | shapeRng: subRng(seed,     | shapes.js profile/carve, towerLayouts.js      | обязан
 *                       |   0x5eed5)                 | (башня целиком)                               |
 *   выбор формы         | subRng(seed, 0x5eed5 + 1)  | shapes.pickShape — одно число                 | обязан
 *   вид башни           | subRng(seed, 0x5eed5 + 7)  | shapes.towerVariant — одно число              | обязан
 *   ход                 | turnRng: subRng(seed, n)   | GameScene: ящик (maybeDropCrate, _crateWeapon,| см. ниже
 *                       |   (n — номер хода, 0 до    | pick места), ветер (rollWind); бот            |
 *                       |   первого)                 | (Bot.withError, Bot.mind); кассета/улей       |
 *                       |                            | (ClusterWeapon.onDetonate)                    |
 *   укрытия башни       | subRng(seed, 0x51ed)       | entities/Props: задник, потом предметы        | обязан
 *   монстры             | subRng(seed, 0xb055)       | GameScene._spawnMonsters (и passability)      | обязан
 *   арсенал боя         | subRng(seed, 7331)         | core/loadout.battleLoadout                    | обязан
 *   аффиксы             | subRng(seed ^ 0x9e37, n)   | entities/Affixes.run (только без сети)        | —
 *   аффикс боя: выбор   | subRng(seed, 0xaf1c)       | core/battleAffix.pickBattleAffix — одно число | обязан
 *   аффикс боя: фазы    | subRng(seed^0xaf1c, n*8+k) | entities/BattleAffix.rng (k — своя у фазы)    | обязан
 *   блики земли         | makeRng(seed ^ 0x5eed7e11) | core/terrainDetails (только картинка)         | не важно
 *   звёзды, задник      | subRng(seed, 0x57a2 /      | GameScene._buildStars, ui/Ambience (картинка) | не важно
 *                       |   0xa7b1 / 0x5e77)         |                                               |
 *
 * Поток хода у двух игроков совпадает не во всём: ходивший сам зовёт
 * TurnManager._activate (ящик и ветер тратят поток), а принявший очередь
 * по сети — forceTurn (поток свежий; ящик и ветер приходят снимком).
 * Поэтому всё, что тянет поток хода после этого, у зрителя показа может
 * разойтись со стрелком (так сейчас с кассетой) — итог хода всё равно
 * приносит снимок.
 *
 * Правила:
 *   • Math.random — только для картинки и звука (взгляд бойца, дым,
 *     голос), никогда для того, что меняет бой;
 *   • не тянуть число в зависимости от того, загрузилась ли картинка,
 *     есть ли звук и т. п. — у соперника поток уедет;
 *   • новому потребителю — своя соль, а не чужой поток: лишний вызов в
 *     общем потоке сдвигает всё, что идёт за ним.
 */

/** Генератор: функция () → [0, 1) с помощниками range/int/pick. */
export function makeRng(seed) {
  let a = seed >>> 0;
  const rng = function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.range = (min, max) => min + rng() * (max - min);
  rng.int = (min, max) => Math.floor(rng.range(min, max + 1));   // целое в [min, max] включительно
  rng.pick = (arr) => arr[Math.floor(rng() * arr.length)];
  return rng;
}

/**
 * Производный генератор от пары (зерно, соль).
 *
 * Нужен для сети: полагаться на общий поток случайных чисел нельзя — стоит
 * одному клиенту дёрнуть генератор лишний раз, и разъедется всё дальнейшее.
 * Случайность берётся как функция от номера хода, а не из running-потока.
 */
export function subRng(seed, salt) {
  let h = (seed >>> 0) ^ Math.imul(salt + 1, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return makeRng((h ^ (h >>> 16)) >>> 0);
}

/**
 * Выбор по весам: одно число из rng, веса — weightOf(элемент) (по
 * умолчанию поле weight), суммируются в порядке списка. Ни один не выпал
 * (все веса нулевые) — первый элемент. Порядок списка — часть результата.
 */
export function pickWeighted(rng, list, weightOf = (x) => x.weight) {
  const total = list.reduce((a, x) => a + weightOf(x), 0);
  let r = rng() * total;
  for (const x of list) {
    r -= weightOf(x);
    if (r < 0) return x;
  }
  return list[0];
}

/**
 * Одномерный value-noise: случайные опорные точки через каждые `cell` пикселей,
 * между ними — интерполяция smoothstep. Возвращает функцию x -> [-1, 1].
 * При создании тянет из rng ровно ceil(length / cell) + 2 числа — это часть
 * порядка основного потока карты.
 */
export function makeNoise1D(rng, length, cell) {
  const count = Math.ceil(length / cell) + 2;
  const pts = new Float32Array(count);
  for (let i = 0; i < count; i++) pts[i] = rng() * 2 - 1;

  return function noise(x) {
    const fx = x / cell;
    const i = Math.floor(fx);
    const t = fx - i;
    const a = pts[((i % count) + count) % count];
    const b = pts[(((i + 1) % count) + count) % count];
    const s = t * t * (3 - 2 * t);
    return a + (b - a) * s;
  };
}
