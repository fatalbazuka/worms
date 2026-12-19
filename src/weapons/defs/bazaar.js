/** Индексы 51–54: полигон, только в пробном балансе. */
import { ConfettiJar, GumBomb, MusicBox, OrbitToy } from '../bazaar.js';

const art = (Class, id, name, hint, rarity, color, damage, damageRadius, radius, knockback) => new Class({
  id, name, hint, rarity, color, icon: '✦', startAmmo: 0, crateAmmo: 0,
  iconKey: `hand_${id}`, shotKey: `shot_${id}`,
  projectile: { radius: 6, windScale: 0.45, armless: true, freeImpact: true, trailStyle: 'sparkle' },
  explosion: { damage, damageRadius, radius, knockback, shake: 0.006, spareOwn: rarity === 'legendary' },
});

export const BAZAAR = [
  art(GumBomb,'bazaar_gum','Липкая жвачка','гасит отскок и сбивает щит у врагов в пятне','rare',0xfa84b3,34,68,14,105),
  art(OrbitToy,'bazaar_orbit','Луна на резинке','подбрасывает и тянет открытых врагов к точке удара','epic',0x77d0ed,22,105,0,0),
  art(MusicBox,'bazaar_music','Шкатулка','бьёт открытого врага и лечит одного раненого союзника рядом','epic',0xffcc6d,42,115,0,0),
  art(ConfettiJar,'bazaar_confetti','Корона конфетти','широкий взрыв щадит и лечит своих, но разрушает землю','legendary',0xffadf0,72,108,45,410),
];
