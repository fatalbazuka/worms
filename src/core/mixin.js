/**
 * Примесь методов к классу — так большие классы пакета симуляции разложены
 * по файлам: состояние и физика в файле класса, вид и прочее — в
 * наборах-объектах рядом (entities/WormView.js, entities/ProjectileMotion.js,
 * entities/ProjectileView.js, core/terrainPaint.js).
 *
 * Методы ложатся прямо на Class.prototype, как будто написаны в теле
 * класса: `this` прежний, имена прежние. Это важно не только для
 * читаемости: tools/passability.mjs строит бойца через
 * Object.create(Worm.prototype) и подменяет его методы (и
 * Terrain.prototype._paintTexture), tools/sim/agent.js оборачивает
 * Worm.prototype.damage/kill — все они должны найти метод на прототипе, а
 * не в отдельном объекте. Свойства записываемые: такая подмена работает.
 *
 * Свойства переносятся дескрипторами (getOwnPropertyDescriptors), а не
 * Object.assign: геттер переехал бы значением, посчитанным один раз.
 * Неперечислимые — как методы класса. Имя, которое у класса уже есть, —
 * ошибка раскладки (два файла объявили один метод), а не тихая подмена.
 */
export function mixin(Class, ...parts) {
  const proto = Class.prototype;
  for (const part of parts) {
    for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(part))) {
      if (Object.prototype.hasOwnProperty.call(proto, key)) {
        throw new Error(`mixin: ${Class.name}.${key} уже объявлен`);
      }
      Object.defineProperty(proto, key, { ...d, enumerable: false });
    }
  }
  return Class;
}
