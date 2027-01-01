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
  id: '2027-01-01',
  ru: `📲 Smiles — теперь и без Telegram!

Поставь иконку на экран телефона: игра откроется сразу, в твоём аккаунте. Telegram и VPN для этого не нужны. Как сделать: профиль → «Добавить на экран „Домой“».

🔧 Исправили дуэли: если в конце боя пропадала связь, рейтинг за победу мог зависнуть, а новый вызов открывал старый бой. Теперь итог досылается сам.`,
  en: `📲 Smiles now works without Telegram!

Add the icon to your phone's home screen: the game opens right away, in your account. No Telegram or VPN needed. How to: profile → “Add to Home Screen”.

🔧 Duels fixed: if the connection dropped at the end of a battle, the rating for your win could get stuck, and a new challenge opened the old battle. Now the result is sent automatically.`,
};
