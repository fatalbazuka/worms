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
  id: '2026-12-24',
  ru: `🎄 Вышло обновление Smiles!

Переделали оружие, которое редко брали в бой:
• Снежный ком катится и растёт, Крот роет стену насквозь
• Маяк цепляется к врагу, Липучка взрывается быстрее
• Цепная молния бьёт дугой из земли, Лазер жжёт искрами
• Вампир прямым попаданием пьёт досуха, Кукла вуду колет слабых
• с Битой боец сам делает рывок к врагу

Ещё:
• новые взрывы, дым и брызги
• бой идёт плавнее, игра открывается быстрее
• поправили «Осаду» и бой вживую`,
  en: `🎄 Smiles has been updated!

We reworked the weapons people rarely picked:
• the Snowball rolls and grows, the Mole digs right through walls
• the Beacon sticks to an enemy, the Sticky Bomb goes off sooner
• Chain Lightning arcs from the ground, the Laser burns with sparks
• a direct Vampire hit drinks it all, the Voodoo Doll pricks the weak
• with the Bat your fighter dashes at the enemy

Also:
• new explosions, smoke and splashes
• smoother battles and faster loading
• fixes for Siege and live battles`,
};
