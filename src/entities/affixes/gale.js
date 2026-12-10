/**
 * «Шторм»: ветер всегда сильный (GALE_MIN…GALE_MAX) и у каждого игрока
 * через ход меняет сторону: знак — от пары ходов floor(n / 2), так что
 * при двух командах твой следующий ход — с ветром в другую сторону.
 * Можно рассчитать заранее: выстрел по ветру — сейчас, против — подождать.
 *
 * ДЕТЕРМИНИЗМ: из потока хода тянется ровно одно число (как обычный
 * rollWind без windRange), знак — от номера хода и зерна. Ветер едет в
 * снимке, зритель его не разыгрывает (game/turn.js rollWind).
 */
import { DEPTH, canvasSize } from '../../config.js';
import { has, animSprite } from '../../core/assets.js';

const GALE_MIN = 210;
const GALE_MAX = 300;

export const gale = {
  wind(ba, rng, n) {
    const v = rng.range(GALE_MIN, GALE_MAX);
    const flip = (Math.floor(n / 2) + (ba.scene.seed & 1)) % 2;
    return flip ? -v : v;
  },

  /**
   * Начало хода — порыв через экран по ветру: три рисованных вихря
   * (anim_gale) пролетают поверх мира. Только вид: сторона — от уже
   * выпавшего ветра (scene.wind), разброс — Math.random.
   */
  turnStart(ba) {
    const s = ba.scene;
    if (s.fastForward || !has(s, 'anim_gale')) return;
    s.time.delayedCall(250, () => {
      if (ba._dead || !s.sys.isActive()) return;
      const dir = (s.wind ?? 0) >= 0 ? 1 : -1;
      const [cw, ch] = canvasSize();
      for (let i = 0; i < 3; i++) {
        const g = animSprite(s, 'anim_gale', dir > 0 ? -90 : cw + 90, ch * (0.22 + 0.16 * i + Math.random() * 0.06),
          { size: 130 + Math.random() * 40 });
        if (!g) return;
        s.rig.ui(g.setScrollFactor(0).setDepth(DEPTH.HUD - 4).setAlpha(0.85).setFlipX(dir < 0));
        s.tweens.add({ targets: g, x: dir > 0 ? cw + 120 : -120, delay: i * 160, duration: 1300 + Math.random() * 300,
          ease: 'Sine.easeIn', onComplete: () => g.destroy() });
      }
    });
  },
};
