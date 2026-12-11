/**
 * Примесь методов к классу — одна на весь проект. Так большие классы
 * разложены по файлам:
 *   MenuScene  ← src/scenes/menu/*.js   (классы-части XxxPart)
 *   GameScene  ← src/scenes/game/*.js   (объекты с методами)
 *   Hud        ← src/ui/hud/*.js, AimController ← src/ui/aimDraw.js
 *   Worm       ← entities/WormView.js, Projectile ← entities/ProjectileMotion.js
 *                и ProjectileView.js, Terrain ← core/terrainPaint.js
 *   Bot        ← ai/position.js, ai/solvers.js, ai/scoring.js, ai/special.js
 *
 *   mixin(GameScene, Setup, World, Spawn, …)
 *
 * Часть — объект с методами и геттерами или класс (тогда берутся свойства
 * его prototype, кроме constructor). Методы ложатся прямо на
 * Class.prototype, как будто написаны в теле класса: `this` прежний, имена
 * прежние. Это не только про читаемость — по имени на прототипе их ищут
 * тесты и инструменты: scene.getScene('Menu').showDuels(), сравнение
 * section === showDuels, scene.onGameOver из TurnManager,
 * Object.create(Worm.prototype) с подменой методов в tools/passability.mjs,
 * обёртки Worm.prototype.damage/kill и Bot.prototype.decide в tools/sim,
 * наследник SimBot с переопределённым bestShot. Свойства записываемые:
 * такие подмены работают.
 *
 * Подводные камни:
 *   - свойства переносятся дескрипторами (getOwnPropertyDescriptors), а не
 *     Object.assign: тот вычислил бы геттер один раз и записал значение;
 *   - имя, которое у класса уже есть (в теле или в прошлой части), —
 *     ошибка при загрузке, а не тихая подмена: так ловятся два метода с
 *     одним именем после переноса;
 *   - свойства неперечислимые, как у методов класса;
 *   - в частях нет super: метод живёт не в той цепочке прототипов, где
 *     объявлен. Части не импортируют друг друга — видят друг друга через this.
 */
export function mixin(Class, ...parts) {
  const proto = Class.prototype;
  for (const part of parts) {
    const src = typeof part === 'function' ? part.prototype : part;
    for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(src))) {
      if (key === 'constructor' && src !== part) continue;
      if (Object.prototype.hasOwnProperty.call(proto, key)) {
        throw new Error(`mixin: ${Class.name}.${key} уже объявлен`);
      }
      Object.defineProperty(proto, key, { ...d, enumerable: false });
    }
  }
  return Class;
}
