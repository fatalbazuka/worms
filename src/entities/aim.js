/**
 * Бросок чудища с прицелом: aimedLob — для боссов главы «Кража праздника»
 * (winterBosses.js) и плевунов «Осады» (siegeMobs.js).
 *
 * Прежние боссы кидают вслепую под одним углом (lob в storyBosses.js) — их
 * не трогаем: миссии проверены с ними.
 *
 * ДЕТЕРМИНИЗМ: ГПСЧ не тратится — только положения и земля.
 */
import { CFG } from '../config.js';
import { has } from '../core/assets.js';
import { Projectile } from './Projectile.js';

/** Углы броска, градусы: сперва привычный навес, потом настильно и круто. */
const ANGLES = [55, 38, 68, 25, 78, 12];

/**
 * Пробует углы и берёт первый, при котором дуга долетает до цели t, не
 * воткнувшись в остров; не долетает ни один — навес. pose — картинка
 * броска (null — без позы: второй снаряд того же хода).
 */
export function aimedLob(m, t, weapon, pose) {
  const s = m.scene, terrain = s.terrain, g = CFG.GRAVITY;
  const dir = t.x >= m.x ? 1 : -1;
  const x0 = m.x + dir * (m.def.w / 2 + 14), y0 = m.top - 14;
  const dist = Math.max(20, (t.x - x0) * dir), dy = t.centerY - y0;
  let shot = null;
  for (const deg of ANGLES) {
    const a = (deg * Math.PI) / 180, cos = Math.cos(a), tan = Math.tan(a);
    const denom = 2 * cos * cos * (dist * tan + dy);
    if (denom <= 0) continue;
    const v = Math.sqrt((g * dist * dist) / denom);
    if (v > 1100) continue;
    const vx = dir * v * cos, vy = -v * Math.sin(a), T = dist / (v * cos);
    shot ??= { vx, vy };
    let clear = true;
    for (let i = 1; i < 40 && clear; i++) {
      const k = (T * i) / 40, x = x0 + vx * k, y = y0 + vy * k + (g * k * k) / 2;
      if (Math.hypot(x - t.x, y - t.centerY) < 34) break;
      clear = !terrain.solidAt(Math.round(x), Math.round(y));
    }
    if (clear) { shot = { vx, vy }; break; }
  }
  shot ??= { vx: dir * 420, vy: -560 };
  m.facing = dir;
  s.projectiles.push(new Projectile(s, x0, y0, shot.vx, shot.vy, weapon, null));
  if (pose && has(s, pose)) m._pose(pose, 650); else if (pose !== null) m._squish();
  s.fx.sound('shot');
}
