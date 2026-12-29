/** Стволы мастерской (41–50): числа и тексты. Классы и где выпадают — weapons/workshop.js. */
import {
  SeedPod, GroundStamp, AirBell, BounceSeed, ColdFoam,
  FizzLift, TuningFork, Popcorn, FirstAid, Prism,
} from '../workshop.js';

/** Удар без вреда своим: воронка маленькая, урон — врагам вокруг. */
const kind = { radius: 10, spareOwn: true, shake: 0.007 };
const toss = { radius: 6, freeImpact: true, windScale: 0.55, armless: true, trailStyle: 'dots' };
const item = (Class, id, name, hint, extra = {}) => new Class({
  id, name, hint, startAmmo: 0, crateAmmo: 2, rarity: 'rare',
  category: 'снаряжение', color: 0x7fd7ef, icon: '✦', sound: 'toss',
  iconKey: `hand_${id}`, shotKey: `shot_${id}`, projectile: toss,
  ...extra,
});

export const WORKSHOP = [
  item(SeedPod, 'work_seedpod', 'Три семечка', 'колючий хлопок и до трёх опор; тап раскрывает стручок в воздухе', {
    color: 0xd78b46, projectile: { ...toss, tapBoom: true }, tapHint: 'тапни — вырастут опоры',
    explosion: { ...kind, damageRadius: 88, damage: 44, knockback: 260, fx: 'thorn' },
  }),
  item(GroundStamp, 'work_stamp', 'Штамп', 'удар с неба в метку: урон и широкая канава', {
    instant: true, category: 'стрелковое', color: 0xf2b854, reach: 670,
    explosion: { radius: 28, damageRadius: 82, damage: 48, knockback: 340, shake: 0.014, fx: 'stone' },
  }),
  item(AirBell, 'work_airbell', 'Ветродуй', 'сдувает врагов далеко в стороны; своих не трогает', {
    effectRange: 150, push: 440, color: 0x52d9c7, projectile: { ...toss, tapBoom: true }, tapHint: 'тапни — выпусти воздух',
    explosion: { ...kind, damageRadius: 120, damage: 28, knockback: 0, fx: 'gust' },
  }),
  item(BounceSeed, 'work_bounceseed', 'Прыгучее семя', 'отбрасывает врага и сажает батут на один прыжок', {
    color: 0x88c06a,
    explosion: { ...kind, damageRadius: 76, damage: 40, knockback: 460, fx: 'thorn' },
  }),
  item(ColdFoam, 'work_coldfoam', 'Холодная пена', 'ранит холодом, гасит огонь и газ; точно в цель — враг пропустит ход', {
    color: 0xa6cef7, freeze: 22, projectile: { ...toss, tapBoom: true }, tapHint: 'тапни — распыли пену',
    explosion: { ...kind, damageRadius: 100, damage: 28, knockback: 120, fx: 'frost' },
  }),
  item(FizzLift, 'work_fizzlift', 'Газировка', 'струя подбрасывает врагов высоко вверх — падать больно', {
    effectRange: 120, push: 760, drop: 75, color: 0x75b6ff, projectile: { ...toss, tapBoom: true }, tapHint: 'тапни — выпусти газировку',
    explosion: { ...kind, damageRadius: 100, damage: 26, knockback: 0, fx: 'fizz' },
  }),
  item(TuningFork, 'work_tuningfork', 'Камертон', 'звуковой луч; окопавшемуся сбивает щит и бьёт сильнее', {
    category: 'стрелковое', range: 640, color: 0xb886f1, sound: 'thunk', crack: 56,
    explosion: { radius: 8, damageRadius: 40, damage: 38, knockback: 260, shake: 0.007, fx: 'sonic' },
  }),
  item(Popcorn, 'work_popcorn', 'Попкорн', 'хлопок и пять зёрен — каждое взрывается само', {
    category: 'взрывное', rarity: 'epic', crateAmmo: 1, color: 0xf78268,
    explosion: { radius: 20, damageRadius: 56, damage: 18, knockback: 160, shake: 0.006, fx: 'candy' },
    kernel: { radius: 18, damageRadius: 48, damage: 11, knockback: 170, shake: 0.004, fx: 'candy' },
  }),
  item(FirstAid, 'work_firstaid', 'Грелка', 'лечит и размораживает своих рядом, а врагов обжигает', {
    color: 0xff90af,
    explosion: { ...kind, damageRadius: 90, damage: 32, knockback: 140, fx: 'fire' },
  }),
  item(Prism, 'work_prism', 'Калейдоскоп', 'три луча, каждый отражается от стен; сойдутся на одном — втрое больнее', {
    category: 'стрелковое', pellets: 3, spread: 0.12, range: 560, color: 0xe4adf5, sound: 'thunk',
    explosion: { radius: 7, damageRadius: 32, damage: 17, knockback: 110, shake: 0.004, fx: 'prism' },
  }),
];
