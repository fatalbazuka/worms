/**
 * «Рулетка» (rules.roulette, match.mode 'roulette' — core/match.js
 * rouletteMatch): каждый круг барабан даёт обеим сторонам одно и то же
 * оружие, другого нет (кроме «Окопаться»). Только офлайн: с ботом или
 * вдвоём на одном телефоне. Крутит scenes/game/turn.js onTurnBegin.
 *
 * Святой, овцы, лазера и цепи в барабане нет: бот с ними одними часто пропускает ход.
 * Оружие круга — функция от зерна и номера хода, подряд не повторяется.
 */
import { subRng } from './rng.js';

/** Чем можно навредить с любого места: без ловушек, телепортов и ближнего боя. */
export const ROULETTE = ['bazooka', 'grenade', 'cluster', 'banana', 'mortar', 'shotgun', 'airstrike', 'sticky',
  'homing', 'boomerang', 'weight', 'bees', 'drill', 'ghost', 'icicle', 'snowroll'];

/** id оружия на ход turn (с единицы). Стороны две: ходы 1–2 — один круг, 3–4 — следующий. */
export function rouletteWeapon(seed, turn) {
  const round = Math.floor((turn - 1) / 2);
  const bag = Math.floor(round / ROULETTE.length);
  // Мешок: все стволы по разу в порядке от зерна, потом новый мешок
  const list = ROULETTE.slice();
  const rng = subRng(seed >>> 0, 0x20111 + bag);
  for (let i = list.length - 1; i > 0; i--) { const j = rng.int(0, i); [list[i], list[j]] = [list[j], list[i]]; }
  return list[round % list.length];
}
