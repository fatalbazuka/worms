import { CFG } from '../config.js';
import { WEAPONS } from '../weapons/index.js';
import { subRng } from '../core/rng.js';

/**
 * Характер соперника: любимые стволы, кого выбирает целью, прячется ли
 * после выстрела и когда окапывается. Уровень (levels.js) — рука и знания,
 * характер — вкус: два «Бойца» играют по-разному.
 *
 * Экспорты: STYLES; styleFor(key) — характер по ключу (id игрока или
 * зерно боя): один и тот же соперник всегда играет в своей манере;
 * styleMethods — методы Bot.prototype (Bot.js, mixin).
 *
 * Кто задаёт: game/teams.js (обычный бой с ботом), net/duel.js (соперник в
 * дуэли). Кампании, испытания и симуляции характера не дают — там бот
 * прежний, их сложность измерена (docs/ascent-curve.md).
 *
 * Поля характера:
 *   love   — любимые стволы: считает их и тогда, когда хватило бы базуки,
 *            а патрон на них не жалеет (LOVE — прибавка к оценке);
 *   whim   — вероятность, что в этот ход захочется чего-то особенного: любимое
 *            возьмёт, даже если базукой вышло бы чуть больнее (WHIM), а нет его
 *            или не достаёт — любое другое, кроме базуки и гранаты (CURIOUS);
 *   rush   — ради этих стволов подбежит к врагу, а после выстрела не прячется,
 *            а подбирается ближе (advanceSpot), пока здоровья больше HURT;
 *   rookie — что из них уже знает «Новичок» (сверх базуки и гранаты);
 *   prey   — вес здоровья цели: больше — добивает слабых, меньше — бьёт ближнего;
 *   cover  — вероятность за ход отойти в укрытие после выстрела (afterSpot);
 *   dig    — здоровье, ниже которого вместо пустого выстрела окопается.
 *
 * Подводные камни: случайность характера — свой поток от зерна боя и номера
 * хода (styleRoll), не turnRng: порядок чисел хода (ящики, разлёт кассеты)
 * он не меняет, а тот же ход, разыгранный заново (дуэль открыли второй
 * раз), выходит тем же. Бот дуэли живёт один ход — что было в прошлый,
 * ему рассказывает recall (net/duel.js).
 */
export const STYLES = [
  { id: 'gunner', love: ['cluster', 'mortar', 'banana', 'pepper', 'airstrike'], rookie: ['cluster'], prey: 4, cover: 0.4, dig: 25, whim: 0.55 },
  { id: 'brawler', love: ['shotgun', 'bat', 'uppercut', 'dynamite', 'vampire'], rookie: ['vampire'], prey: 1.5, cover: 0.2, dig: 0, whim: 0.6, rush: ['shotgun', 'bat', 'uppercut'] },
  { id: 'trickster', love: ['bees', 'sheep', 'mole', 'boomerang', 'snowroll', 'sticky', 'beacon'], rookie: ['snowroll', 'bees'], prey: 3, cover: 0.5, dig: 30, whim: 0.55 },
  { id: 'physicist', love: ['laser', 'chain', 'magnet', 'voodoo', 'ghost', 'icicle'], rookie: ['icicle'], prey: 4, cover: 0.6, dig: 35, whim: 0.55 },
  { id: 'cautious', love: ['mine', 'gas', 'homing', 'drill', 'weight', 'statue'], rookie: ['homing'], prey: 5, cover: 0.7, dig: 40, whim: 0.55 },
];

/** Насколько выстрел любимым стволом кажется лучше (в очках оценки, scoring.js SCORE). */
export const LOVE = 9;
/** То же в ход, когда захотелось именно его (whim). */
export const WHIM = 24;
/** В такой ход — прибавка любому стволу интереснее базуки и гранаты. */
const CURIOUS = 10;
/** Тем же, чем и в прошлый ход, — скучно (любимого не касается). */
const AGAIN = 6;
const PLAIN = ['bazooka', 'grenade'];
/** Дальше стольких px к врагу не бежим (rush). */
const RUSH = 230;
/** Раненый задира ближе не лезет. */
const HURT = 30;
/** Сколько px прикидывать на отход (запас шагов отхода — tactics.js onRetreat). */
const REACH = 130;
/** Не ближе стольких px к краю воды прячемся. */
const DRY = 40;
/** Навес — земля не выше стольких px над головой; обрыв ищем в стольких px сбоку. */
const ROOF = 170, EDGE = 48;

/** Характер по ключу: одинаковый ключ — одинаковый характер. */
export function styleFor(key) {
  let h = 2166136261;
  for (const c of String(key)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return STYLES[((h ^ (h >>> 13)) >>> 0) % STYLES.length];
}

export const styleMethods = {
  /** Любимый ли это ствол: его считают и при чистом выстреле базукой. */
  loves(w) { return Boolean(this.style?.love.includes(w.id)); },

  /** Случайное число хода 0…1 для броска k: одно и то же при повторе того же хода. */
  styleRoll(k) {
    const s = this.scene;
    return subRng((s.seed ^ 0x57e1e) >>> 0, (s.turn?.turnNumber ?? 0) * 4 + k)();
  },

  /** Хочется ли в этот ход чего-то особенного: решается раз на ход (reset). */
  whimsical() { return (this.whim ??= Boolean(this.style) && this.styleRoll(0) < this.style.whim); },

  /** Насколько ствол по вкусу в этот ход, в очках оценки; без характера — 0. */
  fondness(w) {
    if (!this.style || this.level.pro) return 0;
    if (this.loves(w)) return this.whimsical() ? WHIM : LOVE;
    const again = this.lastShot === w.id ? AGAIN : 0;
    return (this.whimsical() && !PLAIN.includes(w.id) ? CURIOUS : 0) - again;
  },

  /** Стволы, ради которых стоит подбежать к цели; null — не тот характер, настроение или расстояние. */
  rushWeapons(worm, here) {
    if (!this.style?.rush || !this.whimsical() || this.noWalk) return null;
    if (here && this.loves(WEAPONS[here.weapon])) return null;
    const foe = this.foes(worm)[0];
    if (!foe || Math.hypot(foe.x - worm.x, foe.y - worm.y) > RUSH) return null;
    return this.style.rush;
  },

  /** Знает ли бот ствол: по уровню или — новичок — по характеру. */
  knows(w) {
    return this.level.weapons.includes(w.id)
      || (this.level.id === 'rookie' && Boolean(this.style?.rookie.includes(w.id)));
  },

  /**
   * Куда уйти после выстрела (rules.tactics). Место, откуда стрелял, враг уже
   * пристрелял, поэтому годится любая точка в паре шагов не хуже нынешней:
   * дальше от воды, обрыва, мин и своих, лучше — под навесом и не на виду.
   * null — кругом хуже, стоим.
   */
  coverSpot(worm) {
    const s = this.scene;
    const foes = this.foes(worm).slice(0, 4);
    if (!foes.length) return null;
    const cost = (x, y) => {
      let c = 0;
      for (const f of foes) if (!s.terrain.raycast(f.x, f.centerY - 4, x, y - 12).hit) c += 1;
      if (s.terrain.raycast(x, y - 24, x, y - ROOF).hit) c -= 0.4;
      // Обрыв к воде в шаге от точки — столкнут взрывом
      for (const dx of [-EDGE, EDGE]) if ((s.terrain.surfaceYAt(x + dx, y - 40) ?? Infinity) > CFG.WATER_Y - 6) c += 0.5;
      // Своих не подпираем: одним взрывом накроет обоих
      for (const w of s.worms) if (w !== worm && w.alive && this.isOwn(w, worm) && Math.abs(w.x - x) < 60 && Math.abs(w.y - y) < 60) c += 0.4;
      if (y > CFG.WATER_Y - DRY) c += 0.6;
      for (const m of s.mines ?? []) if (m.alive !== false && Math.hypot(m.x - x, m.y - y) < 80) c += 3;
      return c + ((s.battleAffix?.danger(x, y) ?? 0) + (s.raid ? s._raidCost(worm, x, y) : 0)) / 20;
    };
    const here = cost(worm.x, worm.y);
    let best = null;
    for (const p of this.walkableSpots(worm, REACH, [30, 60, 90, 120])) {
      const c = cost(p.x, p.y);
      if (c <= here && (!best || c < best.c)) best = { x: p.x, c };
    }
    return best?.x ?? null;
  },

  /** Идти ли после выстрела (TurnManager, отход тактики): считает куда — coverTo. */
  wantsCover() {
    const w = this.scene.turn.activeWorm;
    if (this.level.pro) { this.coverTo = null; return Boolean(w); }      // сам решит (pro.js proLeave)
    this.coverTo = this.style && w?.grounded ? this.afterSpot(w) : null;
    return this.coverTo != null;
  },

  /** Куда отойти: задира — к врагу, остальные — в укрытие; null — стоим. */
  afterSpot(worm) {
    if (this.style.rush && worm.health > HURT) return this.advanceSpot(worm);
    return this.styleRoll(1) < this.style.cover ? this.coverSpot(worm) : null;
  },

  /** Точка в нескольких шагах, откуда до ближайшего врага ближе: сухая, без мин и меток аффикса. */
  advanceSpot(worm) {
    const s = this.scene;
    const foe = this.foes(worm)[0];
    if (!foe) return null;
    const dist = (p) => Math.hypot(foe.x - p.x, foe.y - p.y);
    const here = dist(worm);
    if (here < 110) return null;
    let best = null;
    for (const p of this.walkableSpots(worm, REACH, [30, 60, 90, 120])) {
      if (p.y > CFG.WATER_Y - DRY || (s.battleAffix?.danger(p.x, p.y) ?? 0) > 0) continue;
      if ((s.mines ?? []).some((m) => m.alive !== false && Math.hypot(m.x - p.x, m.y - p.y) < 80)) continue;
      const d = dist(p);
      if (d > 60 && d < here - 20 && (!best || d < best.d)) best = { x: p.x, d };
    }
    return best?.x ?? null;
  },

  /** Можно ли окопаться вместо выстрела: есть чем, и в прошлый свой ход не окапывались. */
  canDigIn() {
    const s = this.scene;
    if (!this.style || !s.tactics || !s.digIn) return false;
    if (s.turn.ammoOf(WEAPONS.findIndex((w) => w.id === 'guard')) <= 0) return false;
    return this._dugAt == null || s.turn.turnNumber - this._dugAt > s.match.teams.length;
  },

  _digIn() {
    if (!this.canDigIn() || !this.scene.digIn()) return false;
    this._dugAt = this.scene.turn.turnNumber;
    return true;
  },

  /** Что было в прошлый свой ход (n — его номер, id — ствол): боту, созданному заново. */
  recall(n, id) {
    if (id === 'guard') this._dugAt = n;
    else if (id) this.lastShot = id;
  },
};
