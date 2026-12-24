/**
 * Джинн — босс «Пати на босса» (raidKit.js). Загадывает желание — оружие, и до
 * конца круга ранит его только оно; у пати на этот бой весь арсенал
 * (RAID_BOSSES.genie.arsenal, scenes/game/raid.js _raidKit). Загадал новое —
 * перелетел: к ближнему бою подлетает сам, иначе — к середине карты.
 *
 * Кулак (raid_fist) висит над игроком, летает за ним и в конце следующего круга
 * падает. Сам под ним он ничего не сделает — сбивают друзья, любым оружием.
 *
 * Экспорт: GENIE {kinds, brains} — собирает raidBosses.js. Память: wish — номер в
 * WISHES, у кулака t — команда жертвы + 1. Список желаний — порядок в записи и
 * снимке: только дописывать в конец.
 */
import { WEAPONS } from '../weapons/index.js';
import { weaponIcon } from '../core/assets.js';
import { subRng } from '../core/rng.js';
import { RAID_SHOTS } from '../weapons/raidShots.js';
import { bossBrain, partImage, partLabel } from './raidKit.js';
import { Projectile } from './Projectile.js';
import { DEPTH } from '../config.js';

/** Чем Джинн разрешает себя бить: всё, что само наносит урон чудищу. */
const WISHES = ['bazooka', 'grenade', 'cluster', 'mole', 'banana', 'holy', 'dynamite', 'mortar', 'shotgun', 'bat', 'airstrike', 'weight',
  'sticky', 'boomerang', 'homing', 'bees', 'drill', 'sheep', 'laser', 'pepper', 'uppercut', 'icicle', 'vampire', 'chain', 'snowroll', 'ghost'];
/** Этим бьют вплотную: Джинн подлетает сам. */
const CLOSE = new Set(['dynamite', 'bat', 'uppercut']);
/** На сколько Джинн висит над землёй и кулак над головой, px. */
const FLOAT = 16;
const HOVER = 150;

const wished = (m) => WEAPONS.find((w) => w.id === WISHES[m.mem.wish]);

/** Новое желание — не то, что было, — и новое место под него. */
function makeWish(m, say) {
  const s = m.scene;
  const rng = subRng(s.seed >>> 0, 0x9e11 + s.raid.round);
  m.mem.wish = (m.mem.wish + 1 + Math.floor(rng() * (WISHES.length - 1))) % WISHES.length;
  const w = wished(m);
  const i = WEAPONS.indexOf(w);
  for (const row of s.turn?.ammo ?? []) if (row[i] !== null) row[i] = Math.max(1, row[i]);

  const mates = s.worms.filter((o) => o.alive && !o.ko);
  const gap = (p) => Math.min(...mates.map((o) => Math.hypot(o.x - p.x, o.y - p.y)));
  const price = CLOSE.has(w.id) ? gap : (p) => Math.abs(p.x - s.terrain.width / 2) + rng() * 500;
  const spots = s._siegeSpots().filter((p) => gap(p) > 70 && !s.terrain.solidInRect(p.x - 40, p.y - 200, p.x + 40, p.y - 6))
    .map((p) => ({ ...p, v: price(p) }));
  if (spots.length) {
    const p = spots.reduce((a, b) => (b.v < a.v ? b : a));
    if (say) s.fx.warp(m.x, m.centerY, true);
    m.x = p.x; m.y = p.y - FLOAT;
    m.facing = s.terrain.width / 2 >= m.x ? 1 : -1;
  }
  if (say) s.raidSay(`Желаю: ${w.name}! Другим — не ранить`, '#7ad8ff', 2000);
}

/** Где кулаку висеть над бойцом: на HOVER выше, но под ближней крышей. */
function over(s, w) {
  let y = w.y - 60;
  while (y > w.y - HOVER && !s.terrain.solidInRect(w.x - 20, y - 56, w.x + 20, y - 50)) y -= 6;
  return y;
}
const victim = (m) => m.scene.worms.find((w) => w.alive && w.team === m.mem.t - 1) ?? null;

export const GENIE = {
  kinds: {
    raid_genie: { boss: true, fixed: true, hp: 300, w: 84, h: 190, image: 'mon_raid_genie', size: 150, name: 'Джинн', brain: 'raid_genie',
      down: 'mon_raid_genie_down', color: 0x4ac8ff },
    raid_fist: { fixed: true, hp: 40, w: 54, h: 56, image: 'mon_raid_fist_slam', size: 60, name: 'Кулак', brain: 'raid_fist', color: 0xffc83a },
  },

  brains: {
    raid_genie: bossBrain('genie', [['cyc', 4], ['aim', 5], ['rage', 2], ['wish', 64]], {
      pose: 'mon_raid_genie_attack',
      mem: { wish: 0 },
      setup(m) { makeWish(m, false); },

      roundEnd(m) {
        const s = m.scene;
        for (const f of s.monsters.filter((o) => o.alive && o.kind === 'raid_fist')) {
          s.projectiles.push(new Projectile(s, f.x, f.y - 20, 0, 640, RAID_SHOTS.fist, null));
          f.vanish();
        }
        makeWish(m, true);
      },
      specials: {
        fist(m, { seats, free, helped, target }) {
          if (!helped) return false;
          const s = m.scene;
          const list = [target, ...free.filter((w) => w !== target)].slice(0, seats > 3 ? 2 : 1);
          for (const w of list) {
            const f = s.addMonster('raid_fist', w.x, over(s, w));
            f.mem.t = w.team + 1;
          }
          s._raidSync();
          s.fx.sound('thunk');
          s.raidSay(list.length > 1 ? 'Кулаки над головой — сбивайте друг у друга!' : `Кулак над головой: ${s._raidName(target.team)} — друзья, сбивайте!`,
            '#ffb15a', 1900);
          return true;
        },
      },

      guard(m, src) {
        const w = wished(m);
        if (src.weapon?.id === w.id || m.scene.turn.weapon.id === w.id) return 1;
        m.scene._raidOnce(m, 'не то желание!');
        return 0;
      },
      only: (m) => [WISHES[m.mem.wish]],
      /** Желаемое — сразу в руку: искать его среди полусотни стволов незачем. */
      turnStart(m) {
        if (!m.scene.isBotTurn()) m.scene.turn.setWeaponIndex(WEAPONS.indexOf(wished(m)));
      },
      label: (m) => [`Желаю: ${wished(m).name}`, '#7ad8ff'],

      /** Голова на вороте, лампа под хвостом, на ладони — желаемое оружие. */
      frame(m) {
        const s = m.scene, dir = m.facing > 0 ? -1 : 1;
        m.extras ??= [
          partImage(s, 'mon_raid_lamp', 0, 0, { depth: -1 }),
          partImage(s, 'mon_raid_genie_head', 0, 0, { depth: 1 }),
          partImage(s, 'mon_raid_fist_cast', 0, 0, { depth: 1 }),
          s.rig.world(s.add.image(0, 0, '__DEFAULT').setDepth(DEPTH.WORM + 2).setVisible(false)),
        ];
        const [lamp, head, hand, icon] = m.extras;
        const t = s.time.now / 420;
        lamp?.setPosition(m.x, m.y + FLOAT).setFlipX(dir < 0);
        const angry = m.view.texture.key.endsWith('_attack');
        head?.setTexture(angry ? 'mon_raid_genie_head_attack' : m.mem.rage ? 'mon_raid_genie_head_weak' : 'mon_raid_genie_head')
          .setPosition(m.x + dir * 2, m.y - 92 + Math.sin(t) * 2).setFlipX(dir < 0);
        const hx = m.x + dir * -74, hy = m.y - 84 + Math.sin(t + 1) * 5;
        hand?.setPosition(hx, hy).setFlipX(dir < 0);
        const key = weaponIcon(s, wished(m));
        if (key && key !== icon.texture.key) icon.setTexture(key).setVisible(true).setScale(46 / Math.max(icon.width, icon.height));
        icon.setPosition(hx + dir * 2, hy - 26);
      },
    }),

    raid_fist: {
      pack: [['t', 5]],
      init(m) { m.mem = { t: 0 }; },
      act: () => false,
      /** Летит за жертвой; выбыла или сбита — кулак ни к чему. */
      step(m) {
        const w = victim(m);
        if (!w || w.ko) { m.vanish(); return; }
        m.x += (w.x - m.x) * 0.12;
        m.y += (over(m.scene, w) - m.y) * 0.12;
      },
      hurt(m, amount, src) {
        if (!src?.owner) return 0;
        if (src.owner.team === m.mem.t - 1 && !m.scene._raidAlone()) { m.scene._raidOnce(m, 'сам не достанешь — друг!'); return 0; }
        return m.scene._raidHit(m, amount, src);
      },
      aimable: (m, team) => m.mem.t !== team + 1,
      rank: (m, worm) => (m.mem.t === worm.team + 1 ? -1 : 0),
      sync: (m) => partLabel(m, 'Сбейте кулак!', '#ffb15a'),
      onDie(m) {
        const w = victim(m);
        if (!w) return;
        if (m.lastBy !== w.team) m.scene._raidSaved(m.lastBy);
        m.scene.fx.callout(w.x, w.y - 64, 'Спасён!', '#8ef0a0', 30);
      },
    },
  },
};
