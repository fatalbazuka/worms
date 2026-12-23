/**
 * Что бот напишет игрокам о последнем обновлении. Рассылает server/news.mjs:
 * сам, один раз на каждый новый id, после выкладки на сервер.
 *
 * ПЕРЕД КАЖДОЙ ВЫКЛАДКОЙ с заметными игроку изменениями: новый id (дата, при
 * второй за день — с буквой) и новые тексты, ru и en, по несколько коротких
 * строк — что добавили и что исправили. id прежний — рассылки не будет:
 * так выкладывают мелкие правки. Прежний id второй раз не использовать.
 *
 * Простыми словами и только то, что уже видно в игре. Хвост про /mute
 * дописывает news.mjs.
 */
export const RELEASE = {
  id: '2026-12-23',
  ru: `🎄 Вышло обновление Smiles!

Добавили:
• новую главу кампании «Кража праздника» — пять боёв и четыре босса, за каждого — скин
• «Осаду» — волны чудищ, усиления и общая таблица недели
• «Рулетку» — каждый круг обоим выпадает одно и то же оружие
• новые достижения и новогодний наряд

Исправили:
• поворот экрана и отмену выстрела
• кнопки «Поделиться» и «Позвать друга» на сайте`,
  en: `🎄 Smiles has been updated!

New:
• campaign chapter “The Stolen Holiday” — five battles, four bosses, a skin for each
• Siege — waves of monsters, upgrades and a shared weekly table
• Roulette — both sides get the same random weapon each round
• new achievements and a festive look

Fixed:
• screen rotation and cancelling a shot
• the Share and Invite a friend buttons on the website`,
};
