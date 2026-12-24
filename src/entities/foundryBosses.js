/**
 * Боссы четвёртой главы. Один видимый рисунок атаки на раунд, затем его
 * исполнение. Координаты запоминаются до действий игрока; ГПСЧ не тратится.
 * makeFoundryBrains создаёт мозги для Monster через storyBosses.js.
 */
import { DEPTH } from '../config.js';

const shades = { heat: 0xff7045, bell: 0xffd068, magnet: 0xdb8fff, frost: 0x87e6ff, eclipse: 0xffc94b };
const roundSpec = {
  heat: { radius: 115, damage: 14, push: 85, tell: 'Печь: красная зона вспыхнет' },
  bell: { radius: 460, height: 165, damage: 17, push: 150, tell: 'Колокол: отойди за край кольца' },
  magnet: { radius: 180, height: 72, damage: 10, push: 190, pull: true, tell: 'Магнит: смени ярус, пока не потянуло' },
  frost: { radius: 105, damage: 18, push: 35, chill: true, terrain: 25, tell: 'Королева: лёд обрушится на метку' },
  eclipse: { radius: 120, damage: 21, push: 130, terrain: 35, tell: 'Затмение: уйди из золотой зоны' },
};

function removeMarks(m) {
  for (const mark of m.foundryMarks) mark.view?.destroy();
  m.foundryMarks = [];
}

function addMark(m, x, y, spec, type) {
  const s = m.scene;
  const h = spec.height ?? spec.radius;
  const view = s.fastForward ? null : s.rig.world(s.add.ellipse(x, y, spec.radius * 2, h * 2, shades[type], 0.13)
    .setStrokeStyle(4, shades[type], 0.85).setDepth(DEPTH.FX));
  m.foundryMarks.push({ x, y, view });
}

function strike(m, spec) {
  const s = m.scene;
  for (const { x, y } of m.foundryMarks) {
    if (spec.terrain) {
      const cr = spec.terrain;
      const iy = Math.round(y + 24);
      s.terrain.destroyCircle(Math.round(x), iy, cr);
      s.fx.explosion(x, iy, cr);
    } else s.fx.puff?.(x, y);
    for (const w of s.worms) {
      if (!w.alive) continue;
      const dx = (w.x - x) / spec.radius, dy = (w.centerY - y) / (spec.height ?? spec.radius);
      if (dx * dx + dy * dy > 1) continue;
      w.damage(spec.damage, 'взрыв');
      if (!w.alive) continue;
      // Магнит тянет к центру, звон и удар отталкивают.
      if (spec.chill) { if (!w.frozen) s.fx.flare?.(w.x, w.centerY, 'ice', 1); w.frozen = true; }
      const direction = spec.pull ? Math.sign(m.x - w.x) || 1 : Math.sign(dx) || 1;
      w.applyImpulse(direction * spec.push, -70);
    }
  }
  removeMarks(m);
}

const restText = {
  heat: 'Печь остывает — время стрелять',
  bell: 'Колокол молчит — время стрелять',
  magnet: 'Магнит отключён — время стрелять',
  frost: 'Королева собирает новую корону',
  eclipse: 'Король уязвим — бей!',
};

export function makeFoundryBrains({ nearest, lob, label, roundEnds, cannon, rocket }) {
  const make = (type) => {
    const spec = roundSpec[type];
    return {
      init(m) { m.foundryRound = 0; m.foundryMarks = []; label(m, spec.tell); },
      act(m) {
        const s = m.scene, target = nearest(m);
        if (!target || !roundEnds(m)) return false;
        m.foundryRound += 1;
        if (m.foundryMarks.length) {
          strike(m, spec);
          m.foundryView?.play('strike');
          if (type === 'eclipse' && m.hp * 2 <= m.maxHp && m.foundryRound % 4 === 0
            && s.monsters.filter((n) => n.alive && n.kind === 'foundry_bug').length < 2) {
            const x = Math.round(m.x + (m.facing > 0 ? 68 : -68));
            s.addMonster('foundry_bug', Math.max(40, Math.min(s.terrain.width - 40, x)), m.y - 20);
          }
          label(m, restText[type]);
        } else {
          if (type === 'bell') addMark(m, m.x, m.centerY, spec, type);
          else {
            addMark(m, Math.round(target.x), Math.round(target.centerY), spec, type);
            if (type === 'eclipse' && m.hp * 2 <= m.maxHp) {
              const other = nearest(m, target);
              if (other && Math.hypot(other.x - target.x, other.centerY - target.centerY) > spec.radius * 1.55) {
                addMark(m, Math.round(other.x), Math.round(other.centerY), spec, type);
              }
            }
          }
          label(m, spec.tell, '#' + shades[type].toString(16).padStart(6, '0'));
          // Только поздние боссы требуют следить и за меткой, и за полётом.
          if (type === 'frost') lob(m, target, cannon, `${m.def.image}_strike`, Boolean(m.foundryView));
          else if (type === 'eclipse') lob(m, target, rocket, `${m.def.image}_strike`, Boolean(m.foundryView));
          else if (!m.foundryView) m._squish();
          if (type === 'frost' || type === 'eclipse') m.foundryView?.play('strike', 290);
          else m.foundryView?.update();
        }
        return true;
      },
      // Защита открывается именно после удара; включение видно по метке и цвету босса.
      hurt(m, amount) {
        if (type === 'heat' && m.foundryMarks.length) return Math.max(1, Math.round(amount * 0.55));
        if (type === 'eclipse' && m.foundryMarks.length) return Math.max(1, Math.round(amount * 0.7));
        return amount;
      },
      tint(m) { return m.foundryMarks.length ? shades[type] : null; },
      onDie(m) { removeMarks(m); },
    };
  };
  return {
    foundry_heat: make('heat'), foundry_bell: make('bell'), foundry_magnet: make('magnet'),
    foundry_frost: make('frost'), foundry_eclipse: make('eclipse'),
  };
}
