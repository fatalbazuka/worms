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
  id: '2026-12-31',
  ru: `🎆 Большое обновление: десять новых стволов!

Попадаются в арсенале боя и в ящиках:
Три семечка, Штамп, Ветродуй, Прыгучее семя, Холодная пена, Газировка, Камертон, Попкорн, Грелка и Калейдоскоп. Все можно попробовать на Полигоне.

🎬 Клип финала
После боя нажми «Клип финала» — пришлю видео последнего выстрела сюда, в личку.

🎓 Новое обучение
Четыре коротких урока: ходьба, выстрел, ход и время, оружие. Зовёшь на дуэль друга, который ещё не играл? Игра всё подскажет ему прямо в первом ходу.

🎯 Задания дня — теперь подвиги
Добей троих гранатой, урони гирю насмерть, утопи соперника. Награды больше.

🤖 Железный Смайл бьёт целым арсеналом: десять разных стволов вместо одной ракеты.

И ещё: «Задачи дня» теперь называются «Головоломки».`,
  en: `🎆 Big update: ten new weapons!

Find them in the battle arsenal and in crates:
Triple Seed, Stamp, Air Bell, Bounce Seed, Cold Foam, Fizz Lift, Tuning Fork, Popcorn, Warm Pack and Kaleidoscope. Try them all at the Range.

🎬 Final clip
After a battle tap “Send me the final clip” and I'll send a video of the last shot right here.

🎓 New training
Four short lessons: walking, shooting, turns and time, weapons. Challenging a friend who has never played? The game will guide them through their very first turn.

🎯 Daily tasks are now feats
Finish three fighters with a grenade, land a deadly weight, drown an opponent. Bigger rewards.

🤖 The Iron Smiley boss now fights with a whole arsenal: ten different weapons instead of a single rocket.

Also: daily brain-teasers are now called Puzzles.`,
};
