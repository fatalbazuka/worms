/**
 * Общее у боссов «Пати на босса»: как бросить снаряд, мозг босса (bossBrain) и
 * чем чудище может отличаться. Сами боссы — raidBosses.js (краб, шаман, робот),
 * raidKraken.js, raidDoll.js, raidClock.js, raidGenie.js, raidDragon.js; тело и физика — Monster.js, ход боя —
 * scenes/game/raid.js.
 *
 * Вид чудища (kinds, поля def сверх обычных у Monster.KINDS):
 *   part   — часть тела босса: удары по ней идут в связку (CHAIN), как по нему;
 *   still  — взрывом не подбросить;
 *   fixed  — стоит где поставили: ни падения, ни воды (голова Кракена);
 *   holds  — может держать бойца: в памяти поле held — команда пленника + 1, 0 —
 *            никого. Поле обязательно в pack;
 *   grips  — держит на весу: каждый кадр ставит пленника в brain.holdAt(m);
 *   hides  — пленника не видно и взрывом не достать (проглочен);
 *   bite, cause — укус пленника в конце круга и его причина;
 *   plea   — плашка пленнику в его ход вместо «Ты в клетке!…».
 *
 * Мозг (brain) — методы, которые зовёт сцена, все необязательны (HOOKS):
 *   aimable(m, team) — цель ли для самонаводки; нет метода — цель;
 *   rank(m, worm)    — очередь цели для бота: меньше — важнее, -1 — не стрелять;
 *   only(m)          — чем боту в неё стрелять: id стволов; нет метода — чем угодно;
 *   cost(m, worm, x, y) — насколько плохо бойцу-боту стоять в точке (ai/raid.js);
 *   step(m, dt)      — каждый шаг у того, кто ведёт ход: следить, двигаться; true —
 *                      сдвинул тело сам (прыжок), падать не надо; m.busy держит ход;
 *   sign(m)          — знак над бойцом {team, text, color, r} или null: каждый кадр у всех;
 *   turnStart(m, w)  — начался ход бойца w (у того, кто его ведёт);
 *   bar(m)           — {hp, max} для полосы сверху, если жизнь босса — в частях;
 *   frame(m)         — каждый кадр у всех (и у зрителя): расставить m.extras —
 *                      свои картинки сверх view; их уберёт Monster.destroyView;
 *   holdAt(m)        — {x, y} ног пленника (def.grips);
 *   release(m)       — отпустить пленника, не погибая; нет метода — гибнет сама;
 *   onDie(m);
 *   fall(m)          — повержен, у всех: свои картинки к поваленной позе def.down.
 *
 * Правила: память — целые от нуля, меньше размера в pack; случайность —
 * только subRng(зерно, соль + ход); act, hurt, roundEnd и specials зовёт один
 * ведущий ход, а sync и frame — все, поэтому они только рисуют по памяти.
 */
import { CFG, DEPTH } from '../config.js';
import { has } from '../core/assets.js';
import { RAID_ART, RAID_PX } from '../core/raidArt.js';
import { RAID_BOSSES, SPECIAL_NAMES, RAGE } from '../core/raid.js';
import { RAID_SHOTS } from '../weapons/raidShots.js';
import { Projectile } from './Projectile.js';

const HOOKS = ['aimable', 'rank', 'only', 'cost', 'step', 'turnStart', 'sign', 'bar', 'frame', 'onDie', 'holdAt', 'release', 'fall'];

/** Углы броска по порядку: обычный навес, круче, полого, почти в зенит. */
const ANGLES = [55, 70, 38, 80, 20];

/**
 * Как бросить снаряд в точку: первый угол, при котором он долетит до цели
 * раньше, чем врежется в остров; не долетает никак — тот, что ближе.
 */
export function aimShot(m, t) {
  const s = m.scene, g = CFG.GRAVITY;
  const dir = t.x >= m.x ? 1 : -1;
  const x0 = m.x + dir * (m.def.w / 2 + 14), y0 = m.top - 14;
  const dx = Math.max(20, Math.abs(t.x - x0)), dy = t.centerY - y0;
  let best = null;
  for (const deg of ANGLES) {
    const a = (deg * Math.PI) / 180, cos = Math.cos(a);
    const denom = 2 * cos * cos * (dx * Math.tan(a) + dy);
    if (denom <= 0) continue;
    const v = Math.sqrt((g * dx * dx) / denom);
    if (v > 1250) continue;
    const vx = dir * v * cos, vy = -v * Math.sin(a);
    // Полёт по дуге шагами: где впервые твердь
    let x = x0, y = y0, w = vy, miss = Infinity;
    for (let i = 0; i < 260; i++) {
      x += vx * 0.02; w += g * 0.02; y += w * 0.02;
      miss = Math.min(miss, Math.hypot(x - t.x, y - t.centerY));
      if (y > CFG.WATER_Y || s.terrain.solidAt(Math.round(x), Math.round(y))) break;
    }
    if (!best || miss < best.miss - 1) best = { x0, y0, vx, vy, dir, miss };
    if (miss < 45) break;
  }
  return best;
}

export function throwAt(m, t, weapon, pose) {
  const a = aimShot(m, t);
  if (!a) return false;
  m.facing = a.dir;
  m.scene.projectiles.push(new Projectile(m.scene, a.x0, a.y0, a.vx, a.vy, weapon, null));
  if (has(m.scene, pose)) m._pose(pose, 650); else m._squish();
  m.scene.fx.sound('shot');
  return true;
}

/**
 * Мозг босса id (core/raid.js RAID_BOSSES). pack — что из памяти едет в запись
 * хода: [поле, сколько значений]. own — что у босса своё, всё необязательно:
 *   pose         — картинка броска;       mem — начальная память (целые);
 *   setup(m)     — при рождении босса (расставить части тела — scene.addMonster);
 *   roundEnd(m)  — круг кончился, до особого действия;
 *   specials     — {имя: (m, ctx) => bool}: свои особые действия, ctx — из
 *                  scenes/game/raid.js _raidSpecial;
 *   shoot(m, t)  — свой бросок в цель t вместо обычного снаряда;
 *   guard(m,src) — множитель урона по боссу, 0 — неуязвим;
 *   методы сцены из HOOKS — см. шапку;
 *   look, color, label — поза, краска и подпись по памяти.
 */
export function bossBrain(id, pack, own) {
  const def = RAID_BOSSES[id];
  const shoot = (m, t) => (own.shoot ? own.shoot(m, t) : throwAt(m, t, RAID_SHOTS[id], own.pose));
  const hooks = Object.fromEntries(HOOKS.filter((k) => own[k]).map((k) => [k, own[k]]));
  return {
    ...hooks,
    pack,
    init(m) { m.mem = { cyc: 0, aim: 0, rage: 0, ...own.mem }; },
    setup(m) { own.setup?.(m); },
    act(m) {
      const s = m.scene;
      const end = s._raidRoundEnds();
      if (end) s._raidRoundEnd();
      const { hp, max } = this.bar?.(m) ?? { hp: m.hp, max: m.maxHp };
      if (!m.mem.rage && hp < max * RAGE.at) {
        m.mem.rage = 1;
        s.raidSay(`${m.name} в ярости — удары больнее!`, '#ff7a5a', 1600);
      }
      if (end) this.special(m);
      else {
        const t = s._raidAggro(m);
        if (t) shoot(m, t);
      }
      s._raidSync();
      return true;
    },
    /** Действие конца круга; своё занято (тотемы стоят) — следующее по очереди. */
    special(m) {
      own.roundEnd?.(m);
      for (let i = 0; i < def.special.length; i++) {
        const what = def.special[m.mem.cyc];
        m.mem.cyc = (m.mem.cyc + 1) % def.special.length;
        if (m.scene._raidSpecial(what, m, own)) return;
      }
      // Ничего не вышло (все лежат или в клетке) — просто бросок
      const t = m.scene._raidAggro(m);
      if (t) shoot(m, t);
    },
    // Своим снарядом босса не ранить
    hurt(m, amount, src) { return src?.owner ? m.scene._raidHit(m, amount, src, own.guard ? own.guard(m, src) : 1) : 0; },
    pose(m) { return own.look?.(m) ?? null; },
    tint(m) { return own.color?.(m) ?? (m.mem.rage ? 0xff9a7a : null); },
    sync(m) {
      const next = SPECIAL_NAMES[def.special[m.mem.cyc]];
      const [text, color] = own.label?.(m) ?? [];
      m.scene._raidLabel(m, text ?? `Дальше: ${next}`, color ?? (m.mem.rage ? '#ff9a6a' : '#ffe27a'));
      m.showPose(this.pose(m), this.tint(m));
    },
  };
}

/**
 * Картинка части (core/raidArt.js) — точкой крепления в (x, y), размером как
 * задумано × scale; картинка не загрузилась — null. Класть в m.extras.
 */
export function partImage(scene, key, x, y, { depth = 0, scale = 1 } = {}) {
  if (!has(scene, key)) return null;
  return scene.rig.world(scene.add.image(x, y, key).setOrigin(...RAID_ART[key]).setScale(scale / RAID_PX).setDepth(DEPTH.WORM + depth));
}

/** Подпись над частью тела — по памяти; пустая — убрать. */
export const partLabel = (m, text, color = '#ffe27a') => m.scene._raidLabel(m, text, color);
