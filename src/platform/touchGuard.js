/**
 * Сторож касаний: «залипших» пальцев не бывает.
 *
 * Phaser узнаёт, что палец убрали, только из touchend/touchcancel на канвасе.
 * Событие может не дойти: поверх игры открылось окно (ввод игры выключен),
 * систему отвлёк звонок или шторка. Тогда указатель остаётся «нажатым»
 * навсегда: каждое касание одним пальцем — щипок (кадр зумится сам), трос и
 * рогатка не работают. Поэтому перед каждым событием сверяемся со списком
 * настоящих пальцев из самого события и отпускаем лишние.
 *
 * Экспорт: installTouchGuard(game) — зовёт main.js сразу после new Phaser.Game.
 *
 * Подводные камни:
 *   — слушаем window в фазе перехвата: раньше Phaser и мимо stopPropagation
 *     окон (ui/Overlay.js);
 *   — Android выдаёт номера пальцев заново с нуля: у touchstart «тот же»
 *     номер — уже новый палец, старый указатель с ним залип;
 *   — отпускание по отмене шлёт сценам pointerup: прицел бросаем до него,
 *     иначе отобранный системой палец стрелял бы.
 */

/** Бросить начатое этими указателями натяжение — без выстрела и троса. */
function dropAim(game, ids) {
  const s = game.scene.getScene('Game');
  if (s?.aim && s.sys.isActive() && ids.includes(s.aim.pointerId)) s.aim.cancel();
}

export function installTouchGuard(game) {
  const held = () => game.input?.pointers.slice(1).filter((p) => p.active) ?? [];

  /** Отпустить указатели, которых нет среди живых. Точка — вне экрана: кнопку под пальцем не нажмёт. */
  const release = (live, e) => {
    const stale = held().filter((p) => !live.has(p.identifier));
    if (!stale.length) return;
    dropAim(game, stale.map((p) => p.id));
    game.input.onTouchCancel({
      timeStamp: e.timeStamp,
      changedTouches: stale.map((p) => ({ identifier: p.identifier, pageX: -9999, pageY: -9999, target: game.canvas })),
    });
  };

  const sync = (e) => {
    const live = new Set(Array.from(e.touches, (t) => t.identifier));
    for (const t of e.changedTouches) {
      if (e.type === 'touchstart') live.delete(t.identifier);   // новый палец: Phaser его ещё не видел
      else live.add(t.identifier);                              // уходит сейчас: Phaser отпустит сам
    }
    release(live, e);
    if (e.type === 'touchcancel') {
      const gone = new Set(Array.from(e.changedTouches, (t) => t.identifier));
      dropAim(game, held().filter((p) => gone.has(p.identifier)).map((p) => p.id));
    }
  };
  for (const type of ['touchstart', 'touchend', 'touchcancel']) {
    window.addEventListener(type, sync, { capture: true, passive: true });
  }
  // Свернули приложение с пальцем на экране: отпускания уже не будет
  document.addEventListener('visibilitychange', (e) => { if (document.hidden) release(new Set(), e); });
}
