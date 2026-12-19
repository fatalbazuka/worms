/**
 * Пробный баланс Полигона. Не меняет реестр, снимки, миссии или дуэли.
 * Назначение каждого изменения и контрольные случаи — docs/ARSENAL-BALANCE.md.
 */
const BLAST = {
  sticky: { damage: 56, damageRadius: 94, knockback: 365 },
  mole: { damage: 47, damageRadius: 91, radius: 56 },
  weight: { damage: 55, damageRadius: 82, radius: 43 },
  mortar: { damage: 50, damageRadius: 76 },
  homing: { damage: 45, damageRadius: 82 },
  drill: { damage: 51, damageRadius: 83 },
  pepper: { damage: 29, damageRadius: 60 },
  vampire: { damage: 39, damageRadius: 74 },
  ghost: { damage: 37, damageRadius: 74 },
  icicle: { damage: 17, damageRadius: 49 },
  work_stamp: { damage: 33, damageRadius: 62 },
};
const PROJECTILE = {
  sticky: { stickFuse: 1.65 },
  homing: { homeDelay: 0.36, homing: 4.2 },
  boomerang: { hitRadius: 35 },
  bubble: { bubble: { time: 2.55, rise: 130, drift: 0.4, damage: 16 } },
};
// Прямому урону — небольшой бонус за редкость. Специальные эффекты
// не умножаем вслепую: заморозка/перемещения настраиваются отдельно.
const RARE_DAMAGE = { rare: 1.08, epic: 1.16, legendary: 1.23 };
const BLASTS = new WeakMap();
const PROJECTILES = new WeakMap();

export function rangeBalance(scene) {
  return scene.match?.mode === 'range' && scene.match.rangeBalance === true && !scene.net && !scene.replaying;
}

/** У снаряда, который летит сейчас, один и тот же конфиг до конца полёта. */
export function rangeProjectile(scene, weapon) {
  const p = weapon.projectile;
  if (!rangeBalance(scene) || !Object.hasOwn(PROJECTILE, weapon.id)) return p;
  if (!PROJECTILES.has(weapon)) PROJECTILES.set(weapon, { ...p, ...PROJECTILE[weapon.id] });
  return PROJECTILES.get(weapon);
}

export function rangeBlast(scene, cfg, weapon) {
  if (!rangeBalance(scene) || !weapon || !cfg || cfg.damage <= 0) return cfg;
  const tuned = Object.hasOwn(BLAST,weapon.id) ? BLAST[weapon.id] : null;
  const mul = RARE_DAMAGE[weapon.rarity] ?? 1;
  if (!tuned && mul === 1) return cfg;
  if (cfg === weapon.explosion) {
    if (!BLASTS.has(weapon)) BLASTS.set(weapon, { ...cfg, damage: Math.round(cfg.damage * mul), ...tuned });
    return BLASTS.get(weapon);
  }
  return cfg;
}
