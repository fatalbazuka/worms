/**
 * Сборка класса из частей: методы, геттеры и сеттеры классов-частей
 * переносятся на Target.prototype как есть.
 *
 * Зачем так, а не наследованием: MenuScene — одна сцена Phaser, а тесты и
 * сама сцена сравнивают разделы по тождеству метода (section === showDuels)
 * и зовут их на экземпляре (scene.getScene('Menu').showRoot()). Методу
 * нужно жить именно на MenuScene.prototype — с тем же `this`, что и раньше.
 *
 * Подводные камни:
 *   - Переносим дескрипторы (Object.getOwnPropertyDescriptors), а не
 *     значения: Object.assign вычислил бы геттер один раз и заморозил ответ
 *     (roomy, boxKey, playChoice, onlineQueue, quickOptions).
 *   - Имя, которое уже есть у Target или у предыдущей части, — ошибка при
 *     загрузке: так ловятся два метода с одним именем после переноса.
 *   - В частях нет super: метод живёт не в той цепочке прототипов, где
 *     объявлен.
 */
export function mixin(Target, ...parts) {
  for (const Part of parts) {
    for (const [key, desc] of Object.entries(Object.getOwnPropertyDescriptors(Part.prototype))) {
      if (key === 'constructor') continue;
      // Текст — латиницей: это не строка интерфейса и не ключ перевода
      if (Object.hasOwn(Target.prototype, key)) throw new Error(`mixin: ${Target.name}.${key} defined twice (${Part.name})`);
      Object.defineProperty(Target.prototype, key, desc);
    }
  }
  return Target;
}
