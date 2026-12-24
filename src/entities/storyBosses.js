import { CFG, DEPTH } from '../config.js';
import { animSprite, has } from '../core/assets.js';
import { font } from '../ui/theme.js';
import { Projectile } from './Projectile.js';
import { Weapon } from '../weapons/Weapon.js';
import { skyDrop } from './Affixes.js';
import { makeFoundryBrains } from './foundryBosses.js';
import { makeFairBrains } from './fairBosses.js';
import { makeWinterBrains } from './winterBosses.js';
import { makeSiegeBrains } from './siegeMobs.js';
import { RAID_BRAINS } from './raidBosses.js';

/**
 * Боссы «Истории» (campaign/story.js): у каждого своя механика. Monster
 * (entities/Monster.js) держит тело, физику и урон, а решения — здесь:
 * KINDS[kind].brain → BRAINS[brain]. Ни один босс «Подъёма» мозга не
 * имеет, поэтому их бой идёт ровно как раньше.
 *
 *   crab   — «Капитан Краб»: каждый ход — ядро из клешни в ближайшего;
 *            круг через круг прячется в ПАНЦИРЬ (урон ×0.15). Что будет
 *            в следующем круге — подписано над ним заранее;
 *   shaman — «Шаман»: пока стоит хоть один ТОТЕМ (match.totems), он
 *            неуязвим, каждый тотем за круг проклинает ближнего к нему
 *            бойца (−6). Лечение тотемами вырезано: неуязвимому оно ни к чему;
 *            тотемы сломаны — уязвим и злее (череп сильнее);
 *   robot  — «Железный Смайл»: ФАЗЫ по здоровью. Выше 2/3 — ракета в
 *            ближайшего; до 1/3 — ЯРОСТЬ: метки ⚠️ у бойцов, через круг туда
 *            падает удар (skyDrop); ниже 1/3 — ДРОНЫ (ползут и взрываются,
 *            как слизни) и прыжки с острова на остров.
 *
 * «Круг» — все команды походили: босс решает в фазе монстров, после которой
 * снова ход игрока (scene._storyNextTeam, game/story.js). В бою одной
 * командой круг — каждый ход. Ядро и ракета — каждая фаза.
 *
 * ДЕТЕРМИНИЗМ: случайности нет — всё от положения, здоровья и счётчиков.
 * «История» офлайн, сеть сюда не доходит. Картинок может не быть
 * (assets/raw/story_bosses.png ещё рисуется): тогда тролль в цвете босса
 * (Monster fallback + tint), тотем и дрон — простыми фигурами.
 * Русские строки — ключи src/i18n/en.js.
 */

/** Ядро краба: тяжёлое, ветер почти не сносит. */
export const CANNONBALL = new Weapon({
  id: 'cannonball', name: 'Ядро', color: 0x3a3a44, shotKey: 'shot_rock',
  projectile: { radius: 9, windScale: 0.1, gravityScale: 1 },
  explosion: { radius: 34, damageRadius: 70, damage: 24, knockback: 320, shake: 0.008 },
});
const SKULL = new Weapon({
  id: 'skull', name: 'Череп', color: 0xd8d0b8, shotKey: 'shot_rock',
  projectile: { radius: 8, windScale: 0.1, gravityScale: 1 },
  explosion: { radius: 30, damageRadius: 66, damage: 22, knockback: 260, shake: 0.006 },
});
const SKULL_RAGE = new Weapon({
  id: 'skull', name: 'Череп', color: 0xff8a6a, shotKey: 'shot_rock',
  projectile: { radius: 9, windScale: 0.1, gravityScale: 1 },
  explosion: { radius: 40, damageRadius: 84, damage: 34, knockback: 340, shake: 0.01 },
});
const ROBO_ROCKET = new Weapon({
  id: 'robot_rocket', name: 'Ракета', color: 0xb0b8c8, shotKey: 'shot_homing',
  projectile: { radius: 8, windScale: 0.1, gravityScale: 1, pointed: true },
  explosion: { radius: 36, damageRadius: 74, damage: 26, knockback: 320, shake: 0.008 },
});
/** Удар с неба по метке ярости: шире и больнее ракеты, но виден за круг. */
const ROBO_STRIKE = new Weapon({
  id: 'robot_strike', name: 'Удар', color: 0xff5a3a, shotKey: 'shot_airmissile',
  projectile: { radius: 9, windScale: 0, gravityScale: 1, pointed: true },
  explosion: { radius: 44, damageRadius: 90, damage: 36, knockback: 380, shake: 0.012 },
});

const SHELL_MUL = 0.15;
const TOTEM_CURSE = 6;
const RAGE_MARKS = 2;

/** Закончился ли круг: следующим ходит команда игрока (или боёв без «Истории» нет). */
function roundEnds(m) {
  const s = m.scene;
  return s._storyNextTeam ? s._storyNextTeam() === s.myTeamIndex : true;
}

/** Ближайший живой боец (как Monster._nearest). */
function nearest(m, skip = null) {
  let best = null, bd = Infinity;
  for (const w of m.scene.worms) {
    if (!w.alive || w === skip) continue;
    const d = Math.hypot(w.x - m.x, w.centerY - m.centerY);
    if (d < bd) { bd = d; best = w; }
  }
  return best;
}

/**
 * Навесной выстрел в цель (та же баллистика, что у камня Великана:
 * 55°, скорость — долететь без учёта земли и ветра).
 */
function lob(m, t, weapon, pose, skipPose = false) {
  const dx = t.x - m.x - Math.sign(t.x - m.x) * (m.def.w / 2 + 14);
  const dy = t.centerY - (m.top - 14);
  const ang = (55 * Math.PI) / 180;
  const cos = Math.cos(ang), tan = Math.tan(ang);
  const dist = Math.max(20, Math.abs(dx));
  const denom = 2 * cos * cos * (dist * tan + dy);
  const v = denom > 0 ? Math.min(1100, Math.sqrt((CFG.GRAVITY * dist * dist) / denom)) : 700;
  const dir = dx >= 0 ? 1 : -1;
  m.facing = dir;
  const p = new Projectile(m.scene, m.x + dir * (m.def.w / 2 + 14), m.top - 14,
    dir * v * cos, -v * Math.sin(ang), weapon, null);
  m.scene.projectiles.push(p);
  if (!skipPose) {
    if (pose && has(m.scene, pose)) m._pose(pose, 650); else m._squish();
  }
  m.scene.fx.sound('shot');
}

/** Подпись над боссом (состояние и что дальше) — создаётся лениво. */
function label(m, text, color = '#ffe27a') {
  const s = m.scene;
  if (!m.label) {
    m.label = s.rig.world(s.add.text(m.x, m.top - 34, '', font(15, 800, color))
      .setOrigin(0.5, 1).setStroke('#10131a', 5).setDepth(DEPTH.WORM + 3));
  }
  if (m.labelText !== text) { m.label.setText(text); m.labelText = text; }
  m.label.setColor(color);
}

/** Встать на землю под точкой (тотем): вниз, пока не на опоре; не глубже воды. */
function dropToGround(t, x, y) {
  let yy = Math.round(y);
  while (yy > 0 && t.solidAt(x, yy - 1)) yy -= 1;      // из земли — вверх
  while (yy < CFG.WATER_Y && !t.solidAt(x, yy + 1)) yy += 1;
  return yy;
}

/** Метка ⚠️ на земле (как у аффиксов): нарисованная мишень или круг. */
function warnMark(s, x, y) {
  const w = animSprite(s, 'anim_warn', x, y + 6, { size: 64 });
  if (w) return s.rig.world(w.setOrigin(0.5, 0.85).setDepth(DEPTH.FX));
  const c = s.rig.world(s.add.circle(x, y - 3, 18, 0xff4a2a, 0.35).setStrokeStyle(3, 0xffd166, 0.9).setDepth(DEPTH.FX));
  s.tweens.add({ targets: c, scale: 0.7, alpha: 0.75, yoyo: true, repeat: -1, duration: 260 });
  return c;
}

export const BRAINS = {
  ...makeFoundryBrains({ nearest, lob, label, roundEnds, cannon: CANNONBALL, rocket: ROBO_ROCKET }),
  ...makeFairBrains({ nearest, lob, label, roundEnds, warnMark }),
  ...makeWinterBrains({ nearest, label, roundEnds }),
  ...makeSiegeBrains({ nearest, label, roundEnds }),
  ...RAID_BRAINS,
  // ------------------------------------------------------------ Капитан Краб
  crab: {
    init(m) { m.round = 0; m.shell = false; this.sync(m); },
    act(m) {
      const t = nearest(m);
      if (!t) return false;
      if (roundEnds(m)) {
        m.round += 1;
        m.shell = m.round % 2 === 1;
        m.scene.fx.banner(m.shell ? 'Краб спрятался в панцирь!' : 'Краб открылся — бей!',
          m.shell ? '#9fd8ff' : '#ffe27a', 1300);
      }
      lob(m, t, CANNONBALL, 'mon_crab_attack');
      this.sync(m);
      return true;
    },
    hurt(m, amount) { return m.shell ? Math.max(1, Math.round(amount * SHELL_MUL)) : amount; },
    pose(m) { return m.shell ? 'mon_crab_shell' : null; },
    tint(m) { return m.shell ? 0x7aa0c8 : null; },
    sync(m) {
      if (m.shell) label(m, 'В панцире ×0.15 · дальше — открыт', '#9fd8ff');
      else label(m, 'Открыт · дальше — панцирь', '#ffe27a');
      m.showPose(this.pose(m), this.tint(m));
    },
  },

  // ------------------------------------------------------------------ Шаман
  shaman: {
    init(m) {
      const s = m.scene, t = s.terrain;
      m.totems = [];
      for (const p of s.match.totems ?? []) {
        const x = Math.round(p.x);
        m.totems.push(s.addMonster('totem', x, dropToGround(t, x, p.y)));
      }
      m.angry = false;
      this.sync(m);
    },
    standing(m) { return m.totems.filter((x) => x.alive); },
    act(m) {
      const t = nearest(m);
      if (!t) return false;
      const up = this.standing(m);
      if (roundEnds(m) && up.length) {
        // Проклятие: каждому тотему — ближайший к нему боец стороны игрока
        for (const tm of up) {
          let w = null, bd = Infinity;
          for (const x of m.scene.worms) {
            if (!x.alive || !(m.scene._storySide?.(x.team) ?? true)) continue;
            const d = Math.hypot(x.x - tm.x, x.y - tm.y);
            if (d < bd) { bd = d; w = x; }
          }
          if (w) {
            // Урон «от места», не от того, чей был ход (combat: _blastBy 'env')
            const prev = m.scene._blastBy;
            m.scene._blastBy = 'env';
            w.damage(TOTEM_CURSE, 'взрыв');
            m.scene._blastBy = prev;
            m.scene.fx.pickup?.(w.x, w.y - 40, 'проклятие', '#c69cff');
          }
        }
      }
      if (!up.length && !m.angry) {
        m.angry = true;
        m.scene.fx.banner('Тотемы сломаны — Шаман в ярости!', '#ff9a6a', 1600);
      }
      lob(m, t, m.angry ? SKULL_RAGE : SKULL, 'mon_shaman_attack');
      this.sync(m);
      return true;
    },
    hurt(m, amount) {
      if (!this.standing(m).length) return amount;
      const s = m.scene;
      if ((m.shieldAt ?? -1) !== s.turn?.turnNumber) {
        m.shieldAt = s.turn?.turnNumber;
        s.fx.pickup?.(m.x, m.top - 10, 'неуязвим — сломай тотемы', '#c69cff');
      }
      return 0;
    },
    tint(m) { return this.standing(m).length ? 0xb48cff : (m.angry ? 0xff8a6a : null); },
    sync(m) {
      const n = this.standing(m).length;
      if (n) label(m, `Неуязвим · тотемов: ${n}`, '#c69cff');
      else label(m, 'Уязвим и зол!', '#ff9a6a');
      m.showPose(null, this.tint(m));
    },
    onChildDied(m, c) {
      if (c.kind !== 'totem') return;
      const s = m.scene;
      if (has(s, 'mon_totem_broken')) {
        s.rig.world(s.add.image(c.x, c.y, 'mon_totem_broken').setOrigin(0.5, 1)
          .setScale(46 / (s.textures.get('mon_totem_broken').getSourceImage().height || 46)).setDepth(DEPTH.WORM - 1));
      }
      this.sync(m);
    },
  },

  // --------------------------------------------------------- Железный Смайл
  robot: {
    init(m) { m.marks = []; m.stage = 0; m.hops = 0; this.sync(m); },
    stageOf(m) { return m.hp > (m.maxHp * 2) / 3 ? 0 : m.hp > m.maxHp / 3 ? 1 : 2; },
    act(m) {
      const s = m.scene;
      const t = nearest(m);
      if (!t) return false;
      const st = this.stageOf(m);
      if (st !== m.stage) {
        m.stage = st;
        s.fx.banner(st === 1 ? 'Железный Смайл в ярости! Уходи с меток ⚠️' : 'Железный Смайл выпустил дронов!',
          '#ff7a5a', 1600);
      }
      // Метки прошлого круга — удар с неба точно в них
      if (m.marks.length && roundEnds(m)) {
        for (const k of m.marks) {
          k.view?.destroy();
          skyDrop(s, ROBO_STRIKE, k.x, s.terrain.surfaceYAt(k.x, 0) ?? k.y, 0);
        }
        m.marks = [];
      }
      if (st >= 1 && roundEnds(m)) {
        // Новые метки — у бойцов стороны игрока, ближние первыми
        const side = s.worms.filter((w) => w.alive && (s._storySide?.(w.team) ?? true))
          .sort((a, b) => Math.hypot(a.x - m.x, a.y - m.y) - Math.hypot(b.x - m.x, b.y - m.y));
        for (const w of side.slice(0, RAGE_MARKS)) {
          const x = Math.round(w.x);
          const y = s.terrain.surfaceYAt(x, 0) ?? Math.round(w.y);
          m.marks.push({ x, y, view: s.fastForward ? null : warnMark(s, x, y) });
        }
      }
      if (st === 2 && roundEnds(m)) {
        // Круг — пара дронов, круг — прыжок на другой остров
        m.hops += 1;
        if (m.hops % 2 === 0) this.hop(m);
        else {
          for (const dx of [-60, 60]) {
            const x = Math.max(40, Math.min(s.terrain.width - 40, m.x + dx));
            s.addMonster('drone', x, m.y - 30);
          }
        }
      }
      if (st !== 1) lob(m, t, ROBO_ROCKET, 'mon_robot_attack');
      else m._squish();
      this.sync(m);
      return true;
    },
    /** Прыжок на другое место: самое далёкое от ближайшего бойца, где хватает простора. */
    hop(m) {
      const s = m.scene, t = s.terrain;
      const spots = t.standSpots?.(10, 40) ?? [];
      let best = null, bs = -1;
      for (const p of spots) {
        if (t.solidInRect(p.x - 46, p.y - 104, p.x + 46, p.y - 6)) continue;
        let d = Infinity;
        for (const w of s.worms) if (w.alive) d = Math.min(d, Math.hypot(w.x - p.x, w.y - p.y));
        if (d > bs && d < 900) { bs = d; best = p; }
      }
      if (!best) return;
      s.fx.puff?.(m.x, m.centerY);
      m.x = best.x; m.y = best.y; m.vy = 0;
      s.fx.banner('Железный Смайл перепрыгнул!', '#ffe27a', 1200);
    },
    pose(m) { return m.stage === 1 ? 'mon_robot_rage' : null; },
    tint(m) { return m.stage === 1 ? 0xff7a5a : m.stage === 2 ? 0xffb15a : null; },
    sync(m) {
      const st = m.stage;
      if (st === 0) label(m, 'Ракеты · ярость с 2/3 здоровья', '#cfd8e8');
      else if (st === 1) label(m, 'ЯРОСТЬ: удар по меткам ⚠️', '#ff7a5a');
      else label(m, 'Дроны и прыжки', '#ffb15a');
      m.showPose(this.pose(m), this.tint(m));
    },
    onDie(m) { for (const k of m.marks) k.view?.destroy(); m.marks = []; },
  },
};
