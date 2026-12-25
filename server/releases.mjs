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
  id: '2026-12-26',
  ru: `👹 «Пати на босса» теперь по переписке!

Зови друзей на босса, когда удобно: никому не нужно быть в игре одновременно.

• выбери босса и до троих друзей — и сразу делай первый ход
• друзьям я пришлю кнопку прямо в бой и напишу, когда их очередь
• кто-то не сходил вовремя — бой просто не засчитывается
• нет друга в списке — позови по ссылке

Награды прежние: первая победа дня над каждым боссом — 60 монет.

Где искать: «Режимы» → «Пати на босса».`,
  en: `👹 Boss party now works by turns!

Call your friends to fight a boss whenever it suits you: nobody has to be online at the same time.

• pick a boss and up to three friends, then make the first move right away
• I'll send your friends a button straight into the battle and tell them when it's their turn
• if someone misses their turn, the battle simply doesn't count
• friend not on the list? Invite them by link

Rewards are the same: the first win of the day over each boss pays 60 coins.

Where to find it: Modes → Boss party.`,
};
