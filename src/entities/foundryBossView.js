import { has } from '../core/assets.js';

// Только представление. Не меняет Monster.busy, x/y, ГПСЧ и момент нанесения урона.
const curves = {
  heat:    { strike: 440, xs: 1.11, ys: 0.90, sway: 0.035, idle: 0.022, period: 1250 },
  bell:    { strike: 640, xs: 1.05, ys: 0.95, sway: 0.16, idle: 0.012, period: 1800 },
  magnet:  { strike: 510, xs: 1.13, ys: 0.92, sway: 0.09, idle: 0.021, period: 1500 },
  frost:   { strike: 540, xs: 1.08, ys: 1.03, sway: 0.032, idle: 0.028, period: 1750 },
  eclipse: { strike: 600, xs: 1.16, ys: 0.88, sway: 0.08, idle: 0.017, period: 1600 },
};

export const foundryDown = (base) => `${base}_down`;

export function createFoundryView(monster) {
  const { scene, view, def, baseImage } = monster;
  const c = curves[monster.kind.slice('foundry_'.length)];
  if (!c || !def.boss || scene.fastForward || !view?.setTexture || def.image !== baseImage) return null;

  const art = (pose) => pose === 'idle' ? baseImage : `${baseImage}_${pose}`;
  let pose = 'idle', since = scene.time.now, current = baseImage;
  let pending = null, height = scene.textures.get(baseImage).getSourceImage().height;

  return {
    play(next, ms) {
      if (scene.fastForward || !view.active || !has(scene, art(next))) return;
      pending = { pose: next, from: scene.time.now, to: scene.time.now + (ms ?? c.strike) };
      this.update();
    },
    update() {
      if (scene.fastForward || !view.active) return;
      const now = scene.time.now;
      if (pending && now >= pending.to) pending = null;
      const charged = monster.foundryMarks?.length > 0;
      const want = pending?.pose ?? (charged ? 'charge' : 'idle');
      if (want !== pose) { pose = want; since = now; }
      const desired = art(pose);
      const key = has(scene, desired) ? desired : baseImage;
      if (key !== current) {
        view.setTexture(key); current = key;
        height = scene.textures.get(key).getSourceImage().height;
        if (!pending || pending.pose !== 'hurt') monster._applyTint();
      }
      const scale = def.size / height;
      const wave = Math.sin((now - since) * Math.PI * 2 / c.period);
      const weight = pending ? Math.max(0, Math.min(1, 1 - (now - pending.from) / (pending.to - pending.from))) : 0;
      const snap = Math.sin(weight * Math.PI / 2);
      let sx = 1, sy = 1, lean = 0;
      if (pose === 'strike') {
        sx += (c.xs - 1) * snap; sy += (c.ys - 1) * snap;
        lean = c.sway * snap * Math.cos((1 - weight) * Math.PI * (monster.kind === 'foundry_bell' ? 3 : 1));
      } else if (pose === 'hurt') {
        sx -= 0.06 * snap; sy -= 0.10 * snap; lean = -0.075 * snap;
      } else {
        const breathe = pose === 'charge' ? c.idle * 1.55 : c.idle;
        sx -= breathe * 0.4 * wave; sy += breathe * wave;
        if (pose === 'charge') lean = c.sway * 0.18 * wave;
      }
      view.setScale(scale * sx, scale * sy).setRotation(monster.facing > 0 ? -lean : lean);
    },
  };
}
