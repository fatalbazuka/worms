import {
  SeedPod, GroundStamp, AirBell, BounceSeed, ColdFoam,
  FizzLift, TuningFork, Popcorn, FirstAid, Prism,
} from '../workshop.js';

const safe = { radius: 0, damageRadius: 0, damage: 0, knockback: 0, shake: 0 };
const toss = { radius: 6, freeImpact: true, windScale: 0.55, armless: true, trailStyle: 'dots' };
const item = (Class, id, name, hint, extra = {}) => new Class({
  id, name, hint, startAmmo: 0, crateAmmo: 0, rarity: 'rare',
  category: 'снаряжение', color: 0x7fd7ef, icon: '✦', sound: 'toss',
  iconKey: `hand_${id}`, shotKey: `shot_${id}`, explosion: safe, projectile: toss,
  ...extra,
});

export const WORKSHOP = [
  item(SeedPod, 'work_seedpod', 'Три семечка', 'выращивает до трёх опор; тап раскрывает стручок в воздухе', {
    color: 0xd78b46, projectile: { ...toss, tapBoom: true }, tapHint: 'тапни — вырастут опоры',
  }),
  item(GroundStamp, 'work_stamp', 'Штамп', 'оставляет широкую неглубокую канаву под меткой', {
    instant: true, category: 'стрелковое', color: 0xf2b854, reach: 670,
    explosion: { ...safe, radius: 19, damageRadius: 54, damage: 25, knockback: 170 },
  }),
  item(AirBell, 'work_airbell', 'Ветродуй', 'сдувает врагов в стороны; укрытия и союзники в безопасности', {
    effectRange: 112, color: 0x52d9c7, projectile: { ...toss, tapBoom: true }, tapHint: 'тапни — выпусти воздух',
  }),
  item(BounceSeed, 'work_bounceseed', 'Прыгучее семя', 'сажает одноразовый батут там, куда упадёт семечко', {
    color: 0x88c06a,
  }),
  item(ColdFoam, 'work_coldfoam', 'Холодная пена', 'гасит огонь и рассеивает газ, не задевая бойцов', {
    color: 0xa6cef7, projectile: { ...toss, tapBoom: true }, tapHint: 'тапни — распыли пену',
  }),
  item(FizzLift, 'work_fizzlift', 'Газировка', 'подкидывает врагов вверх, не сдвигая их в стороны', {
    effectRange: 88, color: 0x75b6ff, projectile: { ...toss, tapBoom: true }, tapHint: 'тапни — выпусти газировку',
  }),
  item(TuningFork, 'work_tuningfork', 'Камертон', 'луч снимает щит; окопавшийся враг получает 28 урона вместо 14', {
    category: 'стрелковое', range: 520, color: 0xb886f1, sound: 'thunk',
  }),
  item(Popcorn, 'work_popcorn', 'Попкорн', 'при ударе рассыпается на три подпрыгивающих зёрнышка с коротким фитилём', {
    category: 'взрывное', rarity: 'epic', color: 0xf78268,
  }),
  item(FirstAid, 'work_firstaid', 'Грелка', 'лечит и размораживает союзников рядом с точкой падения', {
    color: 0xff90af,
  }),
  item(Prism, 'work_prism', 'Калейдоскоп', 'три луча веером; каждый враг получает урон только один раз', {
    category: 'стрелковое', pellets: 3, spread: 0.18, range: 475, color: 0xe4adf5, sound: 'thunk',
  }),
];
