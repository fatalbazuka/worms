/**
 * Сборка GameScene из частей: каждая часть (src/scenes/game/*.js) — объект
 * с методами и геттерами, mixin() кладёт их на GameScene.prototype.
 *
 *   mixin(GameScene, Setup, World, Spawn, …)
 *
 * Зачем так, а не наследованием: метод остаётся методом сцены с тем же
 * именем и тем же this — TurnManager, net/*, сущности, бот, тесты и
 * инструменты зовут scene.explode(), scene.canAct(), читают
 * scene.myTeamIndex и т. д., а tools/* подменяют scene._impact на
 * экземпляре. Части друг друга не импортируют: они видят друг друга
 * только через this.
 *
 * Подводные камни:
 *   • свойства переносятся дескрипторами (Object.getOwnPropertyDescriptors),
 *     а не Object.assign: тот вычислил бы геттеры (waitingPeer,
 *     myTeamIndex, slingHint, …) один раз на прототипе и записал бы
 *     значения;
 *   • имя, заданное дважды (в двух частях или в части и в самом классе),
 *     — ошибка при загрузке: молча победил бы последний;
 *   • свойства неперечислимые, как у методов класса.
 */

/**
 * Положить методы и геттеры частей на прототип класса.
 * @param {Function} cls класс (GameScene)
 * @param {...object} parts объекты-части с методами и геттерами
 */
export function mixin(cls, ...parts) {
  const proto = cls.prototype;
  for (const part of parts) {
    for (const [key, desc] of Object.entries(Object.getOwnPropertyDescriptors(part))) {
      if (Object.prototype.hasOwnProperty.call(proto, key)) {
        throw new Error(`${cls.name}.${key} задан дважды`);
      }
      Object.defineProperty(proto, key, { ...desc, enumerable: false });
    }
  }
  return cls;
}
