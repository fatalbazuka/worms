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
  id: '2026-12-25',
  ru: `👹 Новый режим — «Пати на босса»!

Соберись вдвоём, втроём или вчетвером против одного босса: по коду комнаты, на одном телефоне или с ботами.

• восемь боссов, к каждому свой подход: Кракен душит щупальцами, Дракон жжёт пол-арены, Джинн загадывает, чем его бить
• сбитый не выбывает: подойди и подними друга
• бьёте по боссу все за один круг — урон растёт
• первая победа дня над каждым боссом — 60 монет

И ещё: игра и рейтинг загружаются быстрее, а скины за кампанию больше не мельче остальных.

Где искать: «Режимы» → «Пати на босса».`,
  en: `👹 New mode: Boss party!

Team up with one, two or three friends against a single boss: by room code, on one phone or with bots.

• eight bosses, each needs its own trick: the Kraken chokes with tentacles, the Dragon burns half the arena, the Genie picks the weapon that can hurt it
• a downed fighter is not out: walk up and lift your friend
• hit the boss with everyone in one round and the damage grows
• the first win of the day over each boss pays 60 coins

Also: the game and the rating load faster, and campaign skins are no longer smaller than the rest.

Where to find it: Modes → Boss party.`,
};
