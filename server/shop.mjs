/**
 * Магазин за звёзды и подарки.
 *
 * Что куплено и что подарено, знает только сервер — это его и не даёт
 * накрутить. Игра при входе спрашивает owned(): сколько всего коробок
 * игроку положено (куплено + подарено) и какие скины куплены напрямую, и
 * применяет разницу к своему сохранению (platform/skins.js). Так покупка не
 * теряется, даже если игрок сменил телефон или стёр данные.
 *
 * Возврат звёзд (refundStarPayment) покупку из owned убирает, но уже
 * открытое не отбирает: коробку, ставшую скином, назад не забрать.
 *
 * Подарки (таблица bonus): коробка обоим за приглашённого друга. Друг
 * должен быть новым — прийти в игру впервые по ссылке t.me/бот?startapp=
 * ref_<tg id> (или по ссылке на дуэль duel_<КОД> — подарок её создателю,
 * в комнату башни ZW… или «Лобби» party_ZP… — тому, кто звал).
 * С одного пригласившего — не больше REF_LIMIT подарков. Туда же пишут
 * админ, промокоды, лиги и сезоны — owned() суммирует всё.
 *
 * SKIN_NAMES/SKIN_IDS/SKIN_RARITY — зеркало src/core/skins.js (tests/match.mjs сверяет).
 *
 * Друзья: referral — новичку по ссылке и пригласившему по коробке;
 * friendPlayed (зовёт onRated в index.mjs) — когда приглашённый доиграл
 * первый бой на рейтинг, обоим по скину, которого у них нет. Эти
 * «сыгравшие» друзья (bonus ref-play-host) — зачёт «кто привёл больше» в
 * сезоне (seasons.mjs INVITE_PRIZES).
 * Счёт оплачивается в bot/payments.mjs: ref товара — shopItem().id.
 */

/** Скины, которые можно купить напрямую. Тот же список — в src/core/skins.js. */
export const SKIN_NAMES = {
  ice: 'Ледышка', alien: 'Пришелец', toxic: 'Токсик', pumpkin: 'Тыква',
  rage: 'Злюка', devil: 'Чертёнок', clown: 'Клоун',
  cool: 'Крутой', nerd: 'Ботаник', sleepy: 'Соня', ninja: 'Ниндзя', pirate: 'Пират',
  robot: 'Робот', astro: 'Космонавт', king: 'Король', rainbow: 'Радуга',
  detective: 'Детектив', chef: 'Шеф', bubblegum: 'Жвачка', zipper: 'Молния',
  knight: 'Рыцарь', bomb: 'Бомба', beardo: 'Бородач', poophead: 'Какашка',
};
export const SKIN_IDS = Object.keys(SKIN_NAMES);
/** Редкость продаваемых скинов — зеркало src/core/skins.js (tests/match.mjs сверяет). */
export const SKIN_RARITY = {
  ice: 'rare', alien: 'common', toxic: 'rare', pumpkin: 'common', rage: 'common', devil: 'epic', clown: 'epic',
  cool: 'common', nerd: 'common', sleepy: 'common', ninja: 'common', pirate: 'common', robot: 'common', astro: 'epic',
  king: 'legendary', rainbow: 'legendary', detective: 'common', chef: 'rare', bubblegum: 'rare', zipper: 'rare',
  knight: 'epic', bomb: 'epic', beardo: 'legendary', poophead: 'legendary',
};
/** Награда за друга, сыгравшего первый бой: скин, которого ещё нет, — сначала редкий, потом реже. */
const FRIEND_RARITIES = ['rare', 'epic', 'legendary'];
/** Скины за главы «Подъёма»: не продаются, но их надевают — показывать другим. */
export const CHAPTER_SKIN_IDS = ['frostdandy', 'hothead', 'rocketeer'];
export const STORY_SKIN_IDS = ['foundry_furnace', 'foundry_bell', 'foundry_magnet', 'foundry_ice_crown', 'foundry_eclipse',
  'fair_mole', 'fair_mirror', 'fair_flame', 'fair_puppet'];
/** Скины только по промокоду (server/promo.mjs): не продаются, но их надевают — показывать другим. */
export const PROMO_SKIN_NAMES = { penguin: 'Шкипер' };
export const PROMO_SKIN_IDS = Object.keys(PROMO_SKIN_NAMES);

/**
 * Скин для показа другим (топ, друзья, дуэли): только из известных, иначе
 * 'classic'. Надетый скин сервер берёт из копии прогресса, а её пишет клиент.
 */
export const safeSkin = (id) => (SKIN_IDS.includes(id) || CHAPTER_SKIN_IDS.includes(id) || STORY_SKIN_IDS.includes(id) || PROMO_SKIN_IDS.includes(id) ? id : 'classic');

export const SHOP = [
  { id: 'box1', title: 'Коробка со скином', stars: 25, boxes: 1 },
  { id: 'box5', title: '5 коробок со скинами', stars: 99, boxes: 5 },
];
export const SKIN_STARS = 60;
export const REF_LIMIT = 20;

/**
 * Товар по ref из счёта: «box1», «box5» или «skin-devil». Двоеточия в ref
 * быть не может: им разделены части полезной нагрузки счёта.
 */
export function shopItem(ref) {
  const box = SHOP.find((i) => i.id === ref);
  if (box) return { ...box, kind: 'boxes' };
  const m = /^skin[-:]([a-z]+)$/.exec(String(ref ?? ''));
  if (m && SKIN_IDS.includes(m[1])) {
    return { id: `skin-${m[1]}`, title: `Скин «${SKIN_NAMES[m[1]]}»`, stars: SKIN_STARS, kind: 'skin', skin: m[1] };
  }
  return null;
}

export function createShop({ db, now = () => Date.now() }) {
  const q = {
    paid: db.prepare(`select ref from payment
                      where player_id = ? and purpose = 'shop' and refunded_at is null`),
    bonus: db.prepare('select coalesce(sum(boxes), 0) as n, coalesce(sum(coins), 0) as coins from bonus where player_id = ?'),
    giftSkins: db.prepare('select distinct skin from bonus where player_id = ? and skin is not null'),
    giftAdd: db.prepare(`insert into bonus (player_id, boxes, coins, skin, reason, ref, created_at)
                         values (?, ?, ?, ?, 'admin', ?, ?)`),
    bonusAdd: db.prepare('insert into bonus (player_id, boxes, reason, ref, created_at) values (?, ?, ?, ?, ?)'),
    refCount: db.prepare("select count(*) as n from bonus where reason = 'ref-host' and player_id = ?"),
    referred: db.prepare('update player set referred_by = ? where id = ? and referred_by is null'),
    referrer: db.prepare('select referred_by from player where id = ?'),
    friendDone: db.prepare("select 1 from bonus where player_id = ? and reason = 'ref-play-guest'"),
    savedSkins: db.prepare("select value from save_kv where player_id = ? and key = 'worms.skins.v1'"),
    friendAdd: db.prepare('insert into bonus (player_id, boxes, coins, skin, reason, ref, created_at) values (?, ?, 0, ?, ?, ?, ?)'),
  };

  /**
   * Что положено игроку: всего коробок (куплено + подарено), монет в
   * подарок от админа, скины (купленные и подаренные) и сколько друзей
   * он привёл. Всё — итогами:
   * игра сама помнит, сколько уже положила, и добавляет только разницу.
   */
  function owned(playerId) {
    const b = q.bonus.get(playerId);
    let boxes = b.n;
    const coins = b.coins;
    const skins = new Set(q.giftSkins.all(playerId).map((r) => r.skin));
    for (const { ref } of q.paid.all(playerId)) {
      const it = shopItem(ref);
      if (it?.kind === 'boxes') boxes += it.boxes;
      if (it?.kind === 'skin') skins.add(it.skin);
    }
    // invited — сколько друзей пришло по ссылке игрока: игре для достижения
    return { boxes, coins, skins: [...skins], invited: q.refCount.get(playerId).n };
  }

  /** Скины игрока: с сервера (куплено, подарено) и из копии прогресса (save_kv). */
  function knownSkins(playerId) {
    const have = new Set(owned(playerId).skins);
    try {
      const saved = JSON.parse(q.savedSkins.get(playerId)?.value ?? 'null');
      for (const id of saved?.owned ?? []) have.add(id);
    } catch { /* битая копия — считаем по серверу */ }
    return have;
  }

  /** Скин в награду: которого у игрока нет, сначала редкий (FRIEND_RARITIES); все есть — null. */
  function pickFriendSkin(playerId, random) {
    const have = knownSkins(playerId);
    for (const rarity of FRIEND_RARITIES) {
      const pool = SKIN_IDS.filter((id) => SKIN_RARITY[id] === rarity && !have.has(id));
      if (pool.length) return pool[Math.floor(random() * pool.length)];
    }
    return null;
  }

  /**
   * Приглашённый другом сыграл первый бой на рейтинг: обоим по скину,
   * которого у них нет (у кого собраны все — коробка). Один раз на
   * приглашённого (bonus reason ref-play-guest / ref-play-host). Без tx:
   * зовут и изнутри транзакции дуэлей, а проверка и запись идут подряд.
   * @returns {{hostId, guestId, hostSkin, guestSkin} | null}
   */
  function friendPlayed(playerId, random = Math.random) {
    const hostId = q.referrer.get(playerId)?.referred_by;
    if (!hostId || q.friendDone.get(playerId)) return null;
    const t = now();
    const hostSkin = pickFriendSkin(hostId, random), guestSkin = pickFriendSkin(playerId, random);
    q.friendAdd.run(playerId, guestSkin ? 0 : 1, guestSkin, 'ref-play-guest', hostId, t);
    q.friendAdd.run(hostId, hostSkin ? 0 : 1, hostSkin, 'ref-play-host', playerId, t);
    return { hostId, guestId: playerId, hostSkin, guestSkin };
  }

  /**
   * Новичок пришёл по ссылке друга: обоим по коробке. Вызывается только
   * для только что созданного игрока.
   * @returns {string|null} id пригласившего, если подарок выдан
   */
  function referral(newcomer, startParam, players, duelHost = null) {
    // Приглашение на шахматную партию — тоже приглашение: пришёл по ссылке
    // на партию (duel_КОД) — подарок тому, кто её создал (duelHost); так же
    // ссылка в комнату башни или «Лобби» — тому, кто звал (auth.mjs, bot/rooms.mjs)
    // ref_<Telegram ID> — так ссылку строит выкаченный клиент; ref_<публичный
    // id> (players.publicId) — без Telegram ID в ссылке
    // st_ — та же ссылка друга, но со сторис (platform/story.js): для учёта источника
    const m = /^(?:ref|st)_(\d{1,15}|p[0-9a-f]{16})$/.exec(String(startParam ?? ''));
    if (!m && !duelHost) return null;
    const host = m ? (/^\d/.test(m[1]) ? players.byId(`tg${m[1]}`) : players.resolve(m[1])) : players.byId(duelHost);
    if (!host || host.id === newcomer.id) return null;
    if (q.refCount.get(host.id).n >= REF_LIMIT) return null;
    if (q.referred.run(host.id, newcomer.id).changes === 0) return null;
    const t = now();
    q.bonusAdd.run(host.id, 1, 'ref-host', newcomer.id, t);
    q.bonusAdd.run(newcomer.id, 1, 'ref-guest', host.id, t);
    return host.id;
  }

  /**
   * Подарок от админа: монеты, коробки и/или скин. Игра заберёт его при
   * следующем входе (owned). note — за что, видно в карточке игрока.
   */
  function gift(playerId, { coins = 0, boxes = 0, skin = null, note = '' } = {}) {
    const c = Math.max(0, Math.min(1_000_000, Math.floor(Number(coins) || 0)));
    const b = Math.max(0, Math.min(99, Math.floor(Number(boxes) || 0)));
    const s = skin && SKIN_IDS.includes(skin) ? skin : null;
    if (!c && !b && !s) return { ok: false, error: 'нечего дарить' };
    q.giftAdd.run(playerId, b, c, s, String(note || '').slice(0, 120) || null, now());
    return { ok: true, coins: c, boxes: b, skin: s };
  }

  return { owned, referral, friendPlayed, gift };
}
