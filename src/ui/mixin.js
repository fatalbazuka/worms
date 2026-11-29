/**
 * Миксины на прототип: большой класс разложен по файлам, а методы живут на
 * Class.prototype так, как если бы были написаны в самом классе.
 *
 * Экспорт: mixin(Class, ...parts). Зовут Hud.js (части из src/ui/hud/) и
 * AimController.js (aimDraw.js).
 *
 * Каждая часть — обычный объект с методами (this — экземпляр класса).
 * Переносятся дескрипторы (getOwnPropertyDescriptors), а не значения:
 * геттеры остаются геттерами. Методы не перечисляются, как у class. Имя,
 * которое уже есть на прототипе (в классе или в другой части), — ошибка
 * сразу при загрузке модуля, а не тихая подмена метода.
 */
export function mixin(Class, ...parts) {
  for (const part of parts) {
    for (const [name, desc] of Object.entries(Object.getOwnPropertyDescriptors(part))) {
      if (Object.getOwnPropertyDescriptor(Class.prototype, name)) {
        throw new Error(`${Class.name}: метод ${name} определён дважды`);
      }
      Object.defineProperty(Class.prototype, name, { ...desc, enumerable: false });
    }
  }
  return Class;
}
