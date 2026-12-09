/**
 * Тексты бота, которые не зависят от состояния: описание бота в Telegram,
 * справка админа, ответы /stats, /top, /tours. Сообщения по событиям
 * (дуэли, турниры, друзья) собирают сами модули — рядом с правилами, когда
 * их слать. Тексты ответов проверяют тесты через вебхук — менять осторожно.
 */

/**
 * Описание бота. long — экран до «Старт» (до 512 знаков: сейчас ~430/460), short — профиль
 * бота и превью ссылки (до 120). '' — по умолчанию (русский), en — английский.
 * Число видов оружия — WEAPONS.length (src/weapons/index.js); добавили
 * оружие — поправь здесь и в витрине (docs/store, tools/store_shots.mjs, tools/ads).
 */
export const DESCRIPTIONS = {
  '': {
    short: 'Smiles — пошаговая артиллерия со смайликами: башня, трос, рогатка, 33 вида оружия, онлайн и турниры.',
    long: '💥 Smiles — пошаговая артиллерия со смайликами прямо в Telegram.\n\n'
      + '🏰 Бои на высокой башне: цепляйся тросом, стреляй рогаткой, роняй врагов с этажей.\n'
      + '🎯 33 вида оружия: сплит-ракета, бумеранг, самонаводка, святая граната — и ящики с редкостью.\n'
      + '🤝 Онлайн-дуэли (на ход от 10 минут до 3 дней), турниры, таблица дня. Вызови друга из любого чата.\n'
      + '🎁 Задания каждый день, серия, скины и кампания с боссами.\n\n'
      + 'Жми «Старт» — и в бой!',
  },
  en: {
    short: 'Smiles — turn-based smiley artillery: a tower, a grappling rope, a slingshot, 33 weapons, online duels.',
    long: '💥 Smiles — turn-based smiley artillery right in Telegram.\n\n'
      + '🏰 Battle on a tall tower: swing on a rope, shoot with a slingshot, knock enemies off the floors.\n'
      + '🎯 33 weapons: split rocket, boomerang, homing missile, holy grenade — plus crates with rarity.\n'
      + '🤝 Online duels (10 minutes to 3 days per move), tournaments, a daily leaderboard. Challenge a friend from any chat.\n'
      + '🎁 Daily tasks, streaks, skins and a campaign with bosses.\n\n'
      + 'Tap «Start» and fight!',
  },
};

/**
 * Справка админа (/help у админа, /admin, ошибки команд). Ведётся руками,
 * как и меню команд админа в bot.mjs setup(): добавил команду — допиши сюда.
 */
export const ADMIN_HELP = [
  'Команды админа:',
  '/newtour 8 [20:00 | +30] [взнос=0] [название] — новый турнир на 4/8/16 мест',
  '/starttour ID — начать сейчас',
  '/canceltour ID — отменить (взносы вернутся)',
  '/settle МАТЧ 1|2 — решить спорный матч',
  '/refund CHARGE_ID — вернуть платёж звёздами',
  '/stars — звёзды: всего, платящие (7/30 дней, доля среди активных), первая покупка, по товарам',
  '/metrics — игроки, новички, бои, возврат на второй день',
  '/growth — рост (только люди): новички по источникам за 7/30 дней (D1/D7), когорты по неделям (D1/D7/D30), дуэли и группы за 7 дней',
  '/boot [часов=24] — запуски игры: сколько открылось, где застревают, ошибки',
  '/errors [часов=24] — ошибки игры после загрузки, рассинхрон, жалобы, ошибки сервера',
  '/simbots [on|off|hide] — игроки-боты: сводка, включить, выключить, спрятать из топа',
  '/season — сезон рейтинга: сколько идёт, сколько в зачёте',
  '/finish season — закрыть сезон: награды, медали, рейтинг всем 1000, сразу новый',
  '/web TG_ID логин — выдать вход на сайт (пароль придумаю сам; повтор — новый пароль)',
  '/newweb логин [имя] — отдельный аккаунт только для сайта, без Telegram',
  '/newpromo КОД [коробок=3] [монет=0] [скин=id] [раз=100] [дней=30] — новый промокод',
  '/promos — промокоды и сколько активировали · /delpromo КОД — выключить',
  '/duellog [ID] — разбор дуэли по ходам: чем стрелял, куда пришёл взрыв, здоровье (без ID — твоя последняя)',
].join('\n');

/** /stats: v — players.view(игрок). */
export function statsText(v, en = false) {
  if (en) {
    const out = [
      `👤 ${v.name}`,
      `Rating: ${v.rating}${v.rank ? ` · #${v.rank}` : ''}`,
      `Wins ${v.wins} · losses ${v.losses}${v.winrate != null ? ` · ${v.winrate}%` : ''}`,
      `Streak: ${v.streak} · best ${v.bestStreak}`,
      `Tournaments won: ${v.tourneyWins}`,
    ];
    if (v.titles.length) out.push(`Titles: ${v.titles.slice(0, 3).map((t) => t.title).join(', ')}`);
    return out.join('\n');
  }
  const lines = [
    `👤 ${v.name}`,
    `Рейтинг: ${v.rating}${v.rank ? ` · место ${v.rank}` : ''}`,
    `Побед ${v.wins} · поражений ${v.losses}${v.winrate != null ? ` · ${v.winrate}%` : ''}`,
    `Серия: ${v.streak} · лучшая ${v.bestStreak}`,
    `Турниров выиграно: ${v.tourneyWins}`,
  ];
  if (v.titles.length) lines.push(`Титулы: ${v.titles.slice(0, 3).map((t) => t.title).join(', ')}`);
  return lines.join('\n');
}

/** /top: rows — players.top(10). */
export function topText(rows, en = false) {
  if (!rows.length) return en ? 'The leaderboard is empty — play the first online battle.' : 'Таблица пока пуста — сыграй первый бой по сети.';
  return [en ? '🏅 Top 10 by rating' : '🏅 Топ-10 по рейтингу', ...rows.map((r, i) => `${i + 1}. ${r.name} — ${r.rating}`)].join('\n');
}

/** /tours: list — tournaments.list(null) без доигранных; fmtTime — время в поясе бота. */
export function toursText(list, en, fmtTime) {
  if (!list.length) return en ? 'No tournaments right now. Stay tuned!' : 'Сейчас турниров нет. Следи за анонсами!';
  if (en) {
    return ['🏆 Tournaments', ...list.map((t) => `#${t.id} «${t.name}» — ${t.status === 'open'
      ? `sign-up ${t.count}/${t.size}${t.fee ? `, fee ${t.fee} ⭐` : ''}` : 'in progress'}`)].join('\n');
  }
  return ['🏆 Турниры', ...list.map((t) => `#${t.id} «${t.name}» — ${t.status === 'open'
    ? `запись ${t.count}/${t.size}${t.startsAt ? `, старт ${fmtTime(t.startsAt)}` : ''}${t.fee ? `, взнос ${t.fee} ⭐` : ''}`
    : 'идёт'}`)].join('\n');
}

/** «день», «дня» или «дней» после числа n. */
export function daysWord(n) {
  return n % 10 === 1 && n % 100 !== 11 ? 'день'
    : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'дня' : 'дней';
}
