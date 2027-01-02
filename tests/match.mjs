/**
 * Подбор соперника — проверки без браузера.
 *
 * Модуль подбора нарочно сделан чистой функцией, чтобы его можно было
 * гонять прямо в node: главное свойство здесь — симметричность. Если два
 * клиента из одинаковых данных получают разные пары, лобби разъезжается, и
 * поймать это в браузерном тесте гораздо дороже, чем здесь.
 *
 * Дальше в том же наборе — остальные чистые правила, которые гоняются без
 * браузера: коды комнат (клиент и сервер понимают режим одинаково), скины
 * и коробки, задания и бонус дня, кошелёк и покупки, испытания, заморозки,
 * опыт, подарки и достижения, главы «Подъёма», арсенал боя, «что дальше»,
 * башня дня.
 *
 *   node tests/match.mjs   (или node tests/run.mjs match)
 */

import { findMatch, band, BAND_OPEN_AFTER } from '../src/net/matchmaker.js';
import { isCasualRoom, randomRoom, queueOf } from '../src/net/rooms.js';
import { isCasualRoom as serverCasual } from '../server/lib/rooms.js';
import { COMPAT as clientCompat, COMPAT_HEADER as clientCompatHeader } from '../src/net/compat.js';
import { RAID_BOSSES } from '../src/core/raid.js';
import { RAID_BOSS_NAMES } from '../server/lib/raidBosses.js';
import { COMPAT as serverCompat, COMPAT_HEADER as serverCompatHeader } from '../server/lib/compat.js';
import { TURN_TIMES as clientTurnTimes, DEFAULT_TURN_MS as clientTurnDefault } from '../src/net/duelTime.js';
import { TURN_TIMES as serverTurnTimes, DEFAULT_TURN_MS as serverTurnDefault, parseTurnTime } from '../server/lib/duelTime.js';
import { checker } from './browser.mjs';

const { check, failures } = checker();

const p = (id, rating, waited = 0) => ({ id, rating, waited });

// --- коридор ---
check('коридор в начале узкий', band(0) === 120, String(band(0)));
check('коридор растёт со временем', band(10) > band(0), `${band(0)} → ${band(10)}`);
check('после ожидания коридор снимается', band(BAND_OPEN_AFTER) === Infinity);

// --- пара из двух ---
{
  const a = p('a', 1000, 0), b = p('b', 1040, 0);
  const ma = findMatch(a, [b]);
  const mb = findMatch(b, [a]);
  check('двое близких по рейтингу сходятся', ma?.peer.id === 'b' && mb?.peer.id === 'a');
}

// --- слишком разные не сходятся сразу ---
{
  const a = p('a', 1000, 0), b = p('b', 1500, 0);
  check('далёкие по рейтингу сразу не сходятся',
    findMatch(a, [b]) === null && findMatch(b, [a]) === null);
}

// --- но сходятся, когда коридор раскрылся ---
{
  const a = p('a', 1000, BAND_OPEN_AFTER), b = p('b', 1500, BAND_OPEN_AFTER);
  check('после долгого ожидания сходятся кто угодно',
    findMatch(a, [b])?.peer.id === 'b' && findMatch(b, [a])?.peer.id === 'a');
}

// --- коридор считается по минимуму ожиданий, значит симметричен ---
{
  const a = p('a', 1000, 30), b = p('b', 1500, 0);
  check('свежий соперник не втягивается в раскрытый коридор',
    findMatch(a, [b]) === null && findMatch(b, [a]) === null);
}

// --- симметрия на случайных наборах ---
{
  let bad = null;
  let rnd = 12345;
  const next = () => (rnd = (rnd * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

  for (let round = 0; round < 400 && !bad; round++) {
    const n = 2 + Math.floor(next() * 7);
    const pool = [];
    for (let i = 0; i < n; i++) {
      pool.push(p(`p${i}${round}`, 800 + Math.round(next() * 800), Math.floor(next() * 40)));
    }
    for (const me of pool) {
      const mine = findMatch(me, pool.filter((x) => x !== me));
      if (!mine) continue;
      const peer = mine.peer;
      const theirs = findMatch(peer, pool.filter((x) => x !== peer));
      if (theirs?.peer.id !== me.id) {
        bad = `${me.id}→${peer.id}, но ${peer.id}→${theirs?.peer.id ?? 'никого'}`;
      }
    }
  }
  check('подбор взаимный на случайных лобби', bad === null, bad ?? '400 раскладов');
}

// --- нечётное лобби: кто-то остаётся ждать, но не зависает пара ---
{
  const pool = [p('a', 1000, 0), p('b', 1010, 0), p('c', 1020, 0)];
  const got = pool.map((me) => findMatch(me, pool.filter((x) => x !== me))?.peer.id ?? null);
  const paired = got.filter(Boolean).length;
  check('в лобби из троих сходится ровно одна пара', paired === 2, JSON.stringify(got));
}

// --- одиночка не матчится сам с собой ---
check('один в лобби никого не находит', findMatch(p('a', 1000, 99), []) === null);

// --- номер совместимости боя: клиент и сервер согласны (иначе сервер не пустит в дуэль новую версию) ---
check('номер совместимости и заголовок одинаковы у клиента и сервера',
  clientCompat === serverCompat && clientCompatHeader === serverCompatHeader, `${clientCompat} ${serverCompat}`);
// Имена боссов в сообщениях бота — те же, что в игре, и сервер знает каждого
check('боссы пати у сервера те же, что в игре', JSON.stringify(Object.entries(RAID_BOSSES).map(([id, b]) => [id, b.title]))
  === JSON.stringify(Object.entries(RAID_BOSS_NAMES).map(([id, [ru]]) => [id, ru])));

// --- режим боя по коду комнаты: клиент и сервер согласны ---
{
  const rated = Array.from({ length: 2000 }, () => randomRoom(false));
  const casual = Array.from({ length: 200 }, () => randomRoom(true));
  check('рейтинговый код никогда не начинается с Z', rated.every((r) => !isCasualRoom(r) && /^[A-Z2-9]{6}$/.test(r)));
  check('код без рейтинга — всегда на Z', casual.every((r) => isCasualRoom(r) && queueOf(r) === 'casual'));
  const codes = ['ZAB123', 'zab123', 'MAB123', 'ABC123', '', null];
  check('сервер понимает режим так же, как клиент',
    codes.every((c) => isCasualRoom(c) === serverCasual(c)));
}

// --- сроки хода дуэли: игра предлагает ровно те, что примет сервер ---
// (чужой срок сервер молча превратит в сутки — игрок выбрал бы одно, а играл другое)
check('сроки хода дуэли одинаковы у клиента и сервера, по умолчанию — сутки',
  clientTurnTimes.join() === serverTurnTimes.map((t) => t.ms).join() && clientTurnDefault === serverTurnDefault
    && serverTurnDefault === 86_400_000, `${clientTurnTimes} | ${serverTurnTimes.map((t) => t.ms)}`);
check('бот-игрок «думает» не дольше половины срока хода и не мгновенно; напоминание — до середины срока',
  serverTurnTimes.every((t) => t.think[0] >= 1 && t.think[1] * 60_000 <= t.ms / 2 && t.remind < t.ms / 2));
check('срок из инлайн-запроса бота: 10м, 1ч, 3d — да; 5м и мусор — нет',
  parseTurnTime('10м') === 600_000 && parseTurnTime(' 1 ч') === 3600_000 && parseTurnTime('3d') === 3 * 86_400_000
    && parseTurnTime('сутки') === 86_400_000 && parseTurnTime('5м') === null && parseTurnTime('привет') === null && parseTurnTime('') === null);

// --- без рейтинга: коридор открыт сразу, разница в 900 не мешает ---
{
  const a = p('a', 1900, BAND_OPEN_AFTER);
  const b = p('b', 1000, BAND_OPEN_AFTER);
  check('с открытым коридором сводит любых', findMatch(a, [b])?.peer.id === 'b' && findMatch(b, [a])?.peer.id === 'a');
}

// --- скины и коробки: правила без браузера ---
{
  const { RARITY, SKIN_BY_ID, emptyState, normalize, rewardMissions, claimBoxes, openBox, equip, skinPrice } = await import('../src/core/skins.js');
  const missions = Array.from({ length: 12 }, (_, i) => `m${i}`);
  const rewards = rewardMissions(missions);
  // Кампания даёт коробки за первую миссию, через одну и за последнюю;
  // остальные скины — из купленных и подаренных коробок
  check('коробки за кампанию: первая миссия, через одну и последняя',
    rewards.join(',') === 'm0,m2,m4,m6,m8,m10,m11', rewards.join(','));

  let st = emptyState();
  let r = claimBoxes(st, ['m0', 'm1'], missions);
  check('за первую миссию — коробка, за вторую — нет', r.gained === 1 && r.state.boxes === 1);
  const again = claimBoxes(r.state, ['m0', 'm1'], missions);
  check('дважды за одну миссию коробку не дают', again.gained === 0 && again.state.boxes === 1);

  // Гача: новый скин — в коллекцию; повтор — коробка тратится, монеты назад
  st = { ...emptyState(), boxes: 2 };
  const first = openBox(st, () => 0.1);
  const dup = openBox(first.state, () => 0.1);
  const rar = RARITY[SKIN_BY_ID[first.skin].rarity];
  check('коробка: новый скин в коллекцию, повтор — монеты назад по редкости',
    !first.dup && first.state.owned.includes(first.skin) && dup.dup && dup.skin === first.skin
      && dup.refund === rar.dup && dup.state.boxes === 0 && dup.state.owned.length === first.state.owned.length,
    `${first.skin} → ${dup.skin} +${dup.refund}`);
  check('пустую коробку открыть нельзя', openBox(emptyState()).skin === null);
  check('цена скина по редкости: обычный дешевле редкого, редкий — эпического, легендарный дороже всех',
    skinPrice('cool') < skinPrice('bubblegum') && skinPrice('bubblegum') < skinPrice('devil') && skinPrice('devil') < skinPrice('rainbow')
      && skinPrice('classic') === 0, ['cool', 'bubblegum', 'devil', 'rainbow'].map(skinPrice).join());
  st = { ...emptyState(), owned: ['classic', 'devil'] };
  check('надеть можно только свой скин',
    equip(emptyState(), 'devil').equipped === 'classic' && equip(st, 'devil').equipped === 'devil');
  const bad = normalize({ owned: ['devil', 'нет такого'], equipped: 'clown', boxes: -5, claimed: 'x' });
  check('мусор из хранилища приводится к правильному состоянию',
    bad.owned.join() === 'classic,devil' && bad.equipped === 'classic' && bad.boxes === 0 && bad.claimed.length === 0);
}

// --- задания, монеты и серия дней ---
{
  const D = await import('../src/core/daily.js');
  const days = ['2026-11-18', '2026-11-19', '2026-11-20', '2026-01-01', '2027-02-28'];
  const sets = days.map((d) => D.tasksFor(d));
  check('в день три задания, все с разными счётчиками',
    sets.every((ids) => ids.length === 3 && new Set(ids.map((id) => D.TASK_BY_ID[id].stat)).size === 3),
    sets.map((x) => x.join('+')).join(' | '));
  check('задания дня одни и те же при повторном расчёте', D.tasksFor('2026-11-18').join() === sets[0].join());
  check('в разные дни задания разные', new Set(sets.map((x) => x.join())).size > 1);
  check('вчера считается через границу месяца и года',
    D.prevDay('2026-12-01') === '2026-11-30' && D.prevDay('2027-01-01') === '2026-12-31');

  // Бой двигает задания и приносит монеты; выполненное забирается один раз
  const day = '2026-11-18';
  let st = D.rollDay(D.emptyState(), day);
  const big = Object.fromEntries(D.STATS.map((k) => [k, 999]));
  let r = D.addBattle(st, day, big, true);
  check('бой с большими счётчиками выполняет все три задания',
    r.done.length === 3 && r.coins === D.BATTLE_COINS.win, `${r.done.join(',')} · +${r.coins}`);
  st = r.state;
  const id = st.tasks[0].id;
  const c1 = D.claimTask(st, day, id);
  const c2 = D.claimTask(c1.state, day, id);
  check('награду за задание дают один раз', c1.coins === D.TASK_BY_ID[id].coins && c2.coins === 0);
  r = D.addBattle(c1.state, day, big, true);
  check('уже выполненное задание второй раз не «выполняется»', r.done.length === 0);

  // Подвиги: добитый оружием дня засчитан сразу, без монет за бой; оружие выдают, пока не готово
  const gun = D.TASK_BY_ID[D.tasksFor(day)[0]];
  const p1 = D.addProgress(D.rollDay(D.emptyState(), day), day, { [gun.stat]: 1 });
  const p2 = D.addProgress(p1.state, day, { [gun.stat]: 99 });
  check('задание оружия: сразу в счёт, монет за бой нет, оружие дают до выполнения',
    p1.state.tasks[0].progress === 1 && p1.state.coins === 0 && D.taskWeapon(p1.state, day) === gun.weapon
      && p2.done.join() === gun.id && D.taskWeapon(p2.state, day) === null);
  const { WEAPONS: ALL_GUNS } = await import('../src/weapons/index.js');
  check('оружие заданий есть в реестре', D.TASKS.every((t) => !t.weapon || ALL_GUNS.some((w) => w.id === t.weapon)));

  // Монеты за бои — только за первые BATTLE_COIN_LIMIT в сутки
  let s2 = D.rollDay(D.emptyState(), day);
  let got = 0;
  for (let i = 0; i < D.BATTLE_COIN_LIMIT + 5; i++) {
    const x = D.addBattle(s2, day, {}, false); s2 = x.state; got += x.coins;
  }
  check('монеты за бои ограничены в сутки', got === D.BATTLE_COIN_LIMIT * D.BATTLE_COINS.loss, String(got));
  const next = D.addBattle(s2, '2026-11-19', {}, false);
  check('новый день — новые задания и снова монеты за бои',
    next.coins === D.BATTLE_COINS.loss && next.state.day === '2026-11-19'
      && next.state.tasks.every((t) => t.progress === 0 && !t.claimed));

  // Серия: подряд растёт, пропуск — с начала, на 7-й день коробка
  let ss = D.emptyState();
  const streakDays = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07'];
  let boxes = 0, total = 0;
  for (const d of streakDays) { const x = D.claimStreak(ss, d); ss = x.state; total += x.coins; if (x.box) boxes++; }
  check('семь дней подряд — серия 7 и одна коробка',
    ss.streak === 7 && boxes === 1 && total === D.STREAK_COINS.reduce((a, b) => a + b, 0), `${ss.streak}, коробок ${boxes}`);
  check('дважды за день бонус не дают', D.claimStreak(ss, '2026-11-07').coins === 0);
  // Без заморозок в запасе (бесплатная за эту неделю уже выдана)
  const gap = D.claimStreak({ ...ss, freezes: 0, freezeWeek: D.weekKey('2026-11-09') }, '2026-11-09');
  check('пропустил день без заморозки — серия с начала', gap.streak === 1 && gap.coins === D.STREAK_COINS[0]);

  // Коробка за монеты
  check('без монет коробку не купить', !D.payForBox({ ...D.emptyState(), coins: D.BOX_PRICE - 1 }).ok);
  const paid = D.payForBox({ ...D.emptyState(), coins: D.BOX_PRICE + 5 });
  check('коробка стоит BOX_PRICE монет', paid.ok && paid.state.coins === 5);
  const junk = D.normalize({ coins: -50, tasks: [{ id: 'нет' }, { id: 'win1', progress: 'x' }], streak: 'a' });
  check('мусор из хранилища приводится к правильному состоянию',
    junk.coins === 0 && junk.tasks.length === 1 && junk.tasks[0].progress === 0 && junk.streak === 0);
}

// --- облачная копия и покупки с сервера ---
{
  const K = await import('../src/core/skins.js');
  const D = await import('../src/core/daily.js');
  const { SKIN_IDS, CHAPTER_SKIN_IDS, STORY_SKIN_IDS, PROMO_SKIN_IDS, SKIN_RARITY } = await import('../server/shop.mjs');
  check('сервер и игра знают одни и те же скины',
    SKIN_IDS.join() === K.SKINS.filter((x) => x.id !== K.DEFAULT_SKIN && !x.chapter && !x.storyMission && !x.promo).map((x) => x.id).join()
      && CHAPTER_SKIN_IDS.join() === K.SKINS.filter((x) => x.chapter).map((x) => x.id).join()
      && STORY_SKIN_IDS.join() === K.SKINS.filter((x) => x.storyMission).map((x) => x.id).join()
      && PROMO_SKIN_IDS.join() === K.SKINS.filter((x) => x.promo).map((x) => x.id).join()
      && SKIN_IDS.every((id) => SKIN_RARITY[id] === K.SKIN_BY_ID[id].rarity), SKIN_IDS.join());

  const phone = { owned: ['classic', 'ice'], equipped: 'ice', boxes: 1, claimed: ['m0'], paidSeen: 0 };
  const cloud = { owned: ['classic', 'devil'], equipped: 'devil', boxes: 3, claimed: ['m2'], paidSeen: 5 };
  const m = K.mergeSkins(phone, cloud);
  check('копии скинов сводятся: собранное объединяется, счётчики — больший',
    m.owned.join() === 'classic,ice,devil' && m.equipped === 'ice' && m.boxes === 3
      && m.claimed.join() === 'm0,m2' && m.paidSeen === 5, JSON.stringify(m));

  const worn = (a, b) => K.mergeSkins({ owned: ['ice', 'devil'], ...a }, { owned: ['ice', 'devil'], ...b }).equipped;
  check('надетый скин: новое устройство его не снимает, а выбранное позже — главнее',
    worn({}, { equipped: 'devil' }) === 'devil' && worn({ equipped: 'ice' }, {}) === 'ice'
      && worn({ equipped: K.DEFAULT_SKIN, eqAt: 9 }, { equipped: 'devil', eqAt: 5 }) === K.DEFAULT_SKIN
      && worn({ equipped: 'ice', eqAt: 5 }, { equipped: 'devil', eqAt: 9 }) === 'devil');

  let st = K.emptyState();
  let r = K.applyOwned(st, { boxes: 5, skins: ['devil'] });
  check('купленные коробки и скин ложатся в профиль', r.boxes === 5 && r.state.boxes === 5
    && r.state.owned.includes('devil') && r.state.paidSeen === 5);
  const again = K.applyOwned(r.state, { boxes: 5, skins: ['devil'] });
  check('повторная проверка покупок ничего не добавляет', again.boxes === 0 && again.state.boxes === 5);
  const more = K.applyOwned(r.state, { boxes: 6, skins: ['devil'] });
  check('новая покупка добавляет только разницу', more.boxes === 1 && more.state.boxes === 6);
  const gc = K.applyOwned(K.emptyState(), { boxes: 0, coins: 500, skins: ['king'] });
  const gc2 = K.applyOwned(gc.state, { boxes: 0, coins: 500, skins: ['king'] });
  const gc3 = K.applyOwned(gc2.state, { boxes: 0, coins: 800, skins: ['king'] });
  check('подарок монет от админа: кладётся один раз, новый — разницей',
    gc.coins === 500 && gc.state.owned.includes('king') && gc2.coins === 0 && gc3.coins === 300, `${gc.coins} ${gc2.coins} ${gc3.coins}`);
  const refunded = K.applyOwned(more.state, { boxes: 1, skins: [] });
  check('после возврата звёзд открытое не отбирается', refunded.state.boxes === 6 && refunded.state.owned.includes('devil'));

  const a1 = { coins: 120, day: '2026-11-18', tasks: [{ id: 'win1', progress: 0, claimed: false }, { id: 'play3', progress: 2, claimed: false }], battlesToday: 2, streak: 3, streakDay: '2026-11-18' };
  const b1 = { coins: 80, day: '2026-11-18', tasks: [{ id: 'win1', progress: 1, claimed: true }, { id: 'play3', progress: 1, claimed: false }], battlesToday: 4, streak: 2, streakDay: '2026-11-17' };
  const md = D.mergeDaily(a1, b1);
  check('копии кошелька и заданий сводятся без потерь',
    md.coins === 120 && md.tasks[0].progress === 1 && md.tasks[0].claimed && md.tasks[1].progress === 2
      && md.battlesToday === 4 && md.streak === 3, JSON.stringify(md));
  const old = { ...b1, day: '2026-11-17' };
  check('задания вчерашней копии не мешают сегодняшним', D.mergeDaily(a1, old).tasks[0].progress === 0);

  // Потраченное на одном устройстве не возвращается со второго (core/ledger.js)
  const L = await import('../src/core/ledger.js');
  const put = (s, coins, dev) => ({ ...s, coins, led: L.noteLedger(s.coins, coins, s.led, dev) });
  const both = D.mergeDaily({ coins: 1000 }, { coins: 1000 });
  const spent = put(both, 400, 'a');
  const earned = put(both, 1100, 'b');
  check('монеты с двух устройств: потрачено 600 и заработано 100 — осталось 500, в любом порядке и повторно',
    D.mergeDaily(both, spent).coins === 400 && D.mergeDaily(spent, earned).coins === 500
      && D.mergeDaily(D.mergeDaily(earned, spent), both).coins === 500);
  const gift = (dev) => put(put(both, 1050, L.SERVER_ROW), 1060, dev);
  check('подарок сервера, положенный двумя устройствами, — один раз', D.mergeDaily(gift('a'), gift('b')).coins === 1070);
}

// --- испытания: звёзды ---
{
  const C = await import('../src/campaign/challenges.js');
  const c = C.CHALLENGE_BY_ID.first;
  check('звёзды: поражение 0, долго 1, быстро с потерями 2, быстро без потерь 3',
    C.starsFor(c, { won: false, myTurns: 1, hpLost: 0 }) === 0
      && C.starsFor(c, { won: true, myTurns: c.stars.turns + 1, hpLost: 0 }) === 1
      && C.starsFor(c, { won: true, myTurns: 1, hpLost: 10 }) === 2
      && C.starsFor(c, { won: true, myTurns: 1, hpLost: 0 }) === 3);
  let r = C.recordStars({}, 'first', 2);
  const r2 = C.recordStars(r.best, 'first', 3);
  const r3 = C.recordStars(r2.best, 'first', 1);
  check('монеты только за новые звёзды', r.coins === 2 * C.STAR_COINS && r2.coins === C.STAR_COINS
    && r3.coins === 0 && r3.best.first === 3);
  check('следующее испытание открывается после звезды в предыдущем',
    C.challengeOpen(0, {}) && !C.challengeOpen(1, {}) && C.challengeOpen(1, { first: 1 }));
}

// --- заморозка серии и украшения ---
{
  const D = await import('../src/core/daily.js');
  const K = await import('../src/core/cosmetics.js');
  // Пропустил один день: с заморозкой серия растёт, без — с начала
  let st = { ...D.emptyState(), streak: 4, streakDay: '2026-11-16', freezes: 1, freezeWeek: D.weekKey('2026-11-18') };
  let r = D.claimStreak(st, '2026-11-18');
  check('заморозка: пропуск одного дня не сжигает серию, заморозка тратится',
    r.streak === 5 && r.frozen && r.state.freezes === 0, JSON.stringify({ s: r.streak, f: r.state.freezes }));
  r = D.claimStreak({ ...st, freezes: 0 }, '2026-11-18');
  check('без заморозки пропуск — серия с начала', r.streak === 1 && !r.frozen);
  r = D.claimStreak({ ...st, streakDay: '2026-11-15' }, '2026-11-18');
  check('два пропущенных дня заморозка не спасает', r.streak === 1 && r.state.freezes === 1);
  // Новая неделя — бесплатная заморозка, но не больше FREEZE_MAX
  r = D.claimStreak({ ...D.emptyState(), streak: 2, streakDay: '2026-11-22', freezes: 0, freezeWeek: '2026-11-16' }, '2026-11-23');
  const capped = D.claimStreak({ ...D.emptyState(), freezes: D.FREEZE_MAX, freezeWeek: '2026-11-16' }, '2026-11-23');
  check('новая неделя — бесплатная заморозка, запас не больше максимума',
    r.state.freezes === 1 && r.state.freezeWeek === '2026-11-23' && capped.state.freezes === D.FREEZE_MAX);
  const bought = D.buyFreeze({ ...D.emptyState(), coins: D.FREEZE_PRICE, freezes: 0 });
  const poor = D.buyFreeze({ ...D.emptyState(), coins: D.FREEZE_PRICE - 1 });
  check('заморозку можно купить за монеты', bought.ok && bought.state.coins === 0 && bought.state.freezes === 1 && !poor.ok);
  // Украшения: купить — списать и надеть; дважды не продаётся; мусор из сети чистится
  const c0 = K.emptyCos();
  const b = K.buyCos(c0, 'rope', 'gold', 500);
  const again = K.buyCos(b.state, 'rope', 'gold', 500);
  const cheap = K.buyCos(c0, 'grave', 'crown', 10);
  check('украшение: покупка надевает, повтор и бедность — отказ',
    b.ok && b.price === 200 && b.state.equipped.rope === 'gold' && !again.ok && !cheap.ok);
  const merged = K.mergeCos({ owned: { rope: ['gold'] }, equipped: { rope: 'gold' } }, { owned: { trail: ['fire'] } });
  const net = K.cleanEquipped({ rope: 'hacked', trail: 'fire', grave: 42 });
  check('украшения: облако объединяет купленное, чужое из сети чистится',
    merged.owned.rope.includes('gold') && merged.owned.trail.includes('fire') && merged.equipped.rope === 'gold'
      && net.rope === 'classic' && net.trail === 'fire' && net.grave === 'ghost');
}

// --- гача: редкость выпадает по шансам, видным игроку ---
{
  const K = await import('../src/core/skins.js');
  const counts = {};
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 3000; i++) {
    const r = K.openBox({ ...K.emptyState(), boxes: 1 }, rnd);
    const rar = K.SKIN_BY_ID[r.skin].rarity;
    counts[rar] = (counts[rar] ?? 0) + 1;
  }
  const share = (rar) => (counts[rar] ?? 0) / 3000 * 100;
  const near = (rar) => Math.abs(share(rar) - K.RARITY[rar].odds) <= Math.max(1, K.RARITY[rar].odds * 0.25);
  check('коробка: доли редкостей совпадают с шансами на экране',
    ['common', 'rare', 'epic', 'legendary'].every(near)
      && K.RARITY_ORDER.reduce((a, k) => a + K.RARITY[k].odds, 0) === 100, JSON.stringify(counts));
  check('у каждого скина есть редкость', K.SKINS.every((s) => K.RARITY[s.rarity]));
}

// --- уровень игрока: опыт, кривая, подарки, облачная копия ---
{
  const L = await import('../src/core/levels.js');
  // Обучение — победа с тремя новыми звёздами — сразу даёт второй уровень,
  // а проигрыш без урона — хотя бы что-то
  const tutorial = L.battleXp({ won: true, damage: 100, stars: 3 }).total;
  check('обучение сразу даёт второй уровень', L.levelOf(tutorial).level === 2, String(tutorial));
  check('проигрыш тоже приносит опыт', L.battleXp({ won: false }).total > 0);
  // Вдвоём на телефоне победа и урон «свои» с обеих сторон — только за бой
  check('вдвоём на телефоне — только опыт за бой',
    L.battleXp({ hotseat: true, won: true, damage: 500 }).total === L.XP.battle);
  check('урон даёт опыт, но не больше потолка',
    L.battleXp({ damage: 10000 }).total === L.XP.battle + L.XP.damageMax);
  // Кривая: каждый уровень не дешевле прошлого, дальше потолка не дорожает
  let mono = true;
  for (let l = 1; l < 80; l++) mono &&= L.levelCost(l + 1) >= L.levelCost(l) && L.levelCost(l) <= L.LEVEL_CAP;
  check('кривая уровней растёт и упирается в потолок', mono && L.levelCost(60) === L.LEVEL_CAP);
  // levelOf и xpForLevel согласны на границах
  let edges = true;
  for (let l = 1; l < 60; l++) {
    const at = L.levelOf(L.xpForLevel(l)), before = L.levelOf(L.xpForLevel(l) - 1);
    edges &&= at.level === l && at.into === 0 && (l === 1 || before.level === l - 1);
  }
  check('опыт → уровень: ровно на границе — новый уровень', edges);
  check('подарок есть на каждом уровне, кроме первого',
    L.rewardFor(1) === null && Array.from({ length: 98 }, (_, i) => L.rewardFor(i + 2))
      .every((r) => r && (r.coins > 0 || r.boxes > 0 || r.cos)));
  // Прыжок через несколько уровней — подарки за каждый, по разу
  const a = L.addXp(L.emptyLevel(), L.xpForLevel(4) + 5);
  check('за пропущенные уровни подарки тоже, по порядку',
    a.levels.join() === '2,3,4' && a.state.rewarded === 4, JSON.stringify(a));
  check('повтор не выдаёт подарок второй раз', L.addXp(a.state, 1).levels.length === 0);
  // Облако: опыт — больший, выданное — по большей копии, мусор не ломает
  const m = L.mergeLevel({ xp: 900, rewarded: 5 }, { xp: 300, rewarded: 7 });
  check('облачная копия: опыт и выданные подарки — по максимуму',
    m.xp === 900 && m.rewarded === 7 && L.normalizeLevel('мусор').xp === 0, JSON.stringify(m));
}

// --- достижения: таблица, открытие один раз, трюки, облачная копия ---
{
  const A = await import('../src/core/achievements.js');
  const { EMOJI } = await import('../src/core/assets.js');
  const groups = new Set(A.GROUPS.map((g) => g.id));
  check('достижения: id не повторяются, у каждого группа, значок, порог и награда',
    new Set(A.ACHIEVEMENTS.map((a) => a.id)).size === A.ACHIEVEMENTS.length
      && A.ACHIEVEMENTS.every((a) => groups.has(a.group) && EMOJI.includes(a.icon) && a.target >= 1 && a.coins > 0));
  // Порог взят — открыто один раз; повтор того же события ничего не открывает
  const t0 = 1_700_000_000_000;
  const one = A.addStats(A.emptyAch(), { wins: 1, rope_kill: 1 }, { level: 10 }, t0);
  const two = A.addStats(one.state, { wins: 1, rope_kill: 1 }, { level: 3 }, t0 + 5);
  check('достижение открывается один раз, «лучшее» не убавляется',
    one.unlocked.join() === 'rope_kill,wins_1,level_10' && two.unlocked.length === 0
      && two.state.n.wins === 2 && two.state.n.level === 10 && two.state.got.wins_1 === t0,
    JSON.stringify({ one: one.unlocked, two: two.state }));
  // Трюки выстрела: что засчитывается, а что нет
  const s = A.shotStats({ weapon: 'bat', hang: true, kills: 2, drowns: 1, hits: 2 });
  check('трюки: на тросе + двое + бита в воду; батут без попадания — не трюк',
    s.rope_kill === 1 && s.double_kill === 1 && s.homerun === 1 && s.drown === 1 && !s.triple
      && !A.shotStats({ sprung: true, hits: 0 }).spring_shot && A.shotStats({ sprung: true, hits: 1 }).spring_shot === 1,
    JSON.stringify(s));
  // Конец боя: испытание не идёт в победы; «На волоске» — 1–10 здоровья
  const end = (o) => A.battleEndStats({ won: true, mode: 'tower', myTurns: 6, hurt: true, ...o });
  check('конец боя: испытание не победа, «На волоске» и «Ни царапины» по правилам',
    !A.battleEndStats({ won: true, mode: 'challenge', myTurns: 1, hurt: false }).wins
      && end({ mine: [{ alive: true, health: 7 }, { alive: false, health: 0 }] }).last_stand === 1
      && !end({ mine: [{ alive: true, health: 11 }] }).last_stand
      && end({ hurt: false, myTurns: 2, mine: [{ alive: true, health: 100 }] }).flawless === 1
      && !end({ hurt: false, mine: [{ alive: true, health: 100 }, { alive: false, health: 0 }] }).flawless);
  // Глава «Подъёма» засчитывается, только когда пройдена вся
  const { ASCENT } = await import('../src/campaign/ascent.js');
  const foot = ASCENT.filter((m) => m.chapter === 'foot').map((m) => m.id);
  check('глава «Подъёма» — только целиком',
    A.progressStats({ ascent: foot }).ascent === 1 && A.progressStats({ ascent: foot.slice(1) }).ascent === 0);
  // Облако: открытое — объединение с более ранней датой, счётчики — максимум
  const m = A.mergeAch({ got: { wins_1: 50, junk: 1 }, n: { wins: 3 } }, { got: { wins_1: 20, promo: 9 }, n: { wins: 1, kills: 4 } });
  check('облачная копия достижений: объединение, ранняя дата, максимум счётчиков',
    m.got.wins_1 === 20 && m.got.promo === 9 && !m.got.junk && m.n.wins === 3 && m.n.kills === 4
      && Object.keys(A.normalizeAch('мусор').got).length === 0, JSON.stringify(m));
}

// --- «Арсенал боя»: по зерну, одинаковый у обеих сторон и у всех клиентов ---
{
  const { battleLoadout, loadoutApplies } = await import('../src/core/loadout.js');
  const { WEAPONS } = await import('../src/weapons/index.js');
  const { towerMatch, onlineMatch, challengeMatch, tutorialMatch, dailyMatch, ascentMatch } = await import('../src/core/match.js');
  const a = battleLoadout(123456, WEAPONS), b = battleLoadout(123456, WEAPONS);
  const zero = new Set(WEAPONS.filter((w) => w.startAmmo === 0).map((w) => w.id));
  check('арсенал боя: то же зерно — тот же набор из восьми без стартовых',
    a.length === 8 && a.join() === b.join() && a.every((id) => zero.has(id)) && new Set(a).size === 8, a.join());
  // С человеком — двенадцать: те же восемь и ещё четыре
  const eight = battleLoadout(123456, WEAPONS, 12);
  check('арсенал боя с человеком: двенадцать разных, в них те же восемь',
    eight.length === 12 && new Set(eight).size === 12 && a.every((id) => eight.includes(id)) && eight.every((id) => zero.has(id)), eight.join());
  // Правила 2 (дуэли COMPAT 5–8): пять и восемь — начало тех же наборов
  const five = battleLoadout(123456, WEAPONS, 5);
  check('арсенал правил 2 — начало набора правил 3: пять гостей среди восьми',
    five.length === 5 && five.every((id) => a.includes(id)), five.join());
  const seen = new Set();
  for (let s = 1; s <= 200; s++) for (const id of battleLoadout(s, WEAPONS)) seen.add(id);
  const fresh = ['pepper', 'twister', 'bubble', 'plunger', 'swap', 'quake', 'statue', 'uppercut'];
  check('арсенал боя: разные зёрна — разные гости, новое оружие в их числе',
    seen.size >= 16 && fresh.every((id) => seen.has(id)), `${seen.size}: ${fresh.filter((id) => !seen.has(id)).join(',')}`);
  // Старые дуэли (правила арсенала 1): тот же набор, что давала игра до
  // COMPAT 5 (числа сняты с прежнего кода) — иначе доигрываемая дуэль
  // разошлась бы со своей историей
  const { arsenalOf, LEGACY_WEAPON_COUNT } = await import('../src/core/loadout.js');
  const old = arsenalOf({ arsenal: 1 });
  const legacy = [4242, 99, 123456].map((sd) => battleLoadout(sd, WEAPONS, old.pvp, old.count));
  const legacy3 = [4242, 99, 123456].map((sd) => battleLoadout(sd, WEAPONS, old.size, old.count));
  check('арсенал правил 1 (старые дуэли): тот же, что до нового оружия — 5 и 3 гостя из 25 стволов',
    JSON.stringify(legacy) === JSON.stringify([['mine', 'boomerang', 'homing', 'bees', 'laser'], ['holy', 'mortar', 'boomerang', 'bees', 'laser'],
      ['banana', 'mortar', 'mine', 'airstrike', 'magnet']])
      && JSON.stringify(legacy3) === JSON.stringify([['mine', 'bees', 'laser'], ['holy', 'mortar', 'laser'], ['banana', 'airstrike', 'magnet']])
      && LEGACY_WEAPON_COUNT === 25 && arsenalOf({}).pvp === 12 && arsenalOf({}).size === 8
      && arsenalOf({ arsenal: 2 }).pvp === 8 && arsenalOf({ arsenal: 2 }).size === 5, JSON.stringify(legacy));
  // Ящики правил 1 — те же, что прежде (те же вызовы turnRng), правил 2 — бывают двойные и с новым оружием
  const { Crates } = await import('../src/scenes/game/crates.js');
  const { subRng } = await import('../src/core/rng.js');
  const crate = (rules, sd) => Crates._crateWeapon.call({ rules, turnRng: subRng(sd * 7919, 5), turn: { randomCrateWeapon: () => -1 } });
  const oldCrates = Array.from({ length: 24 }, (_, i) => crate({ arsenal: 1 }, i + 1));
  check('ящики правил 1 (старые дуэли): то же оружие, что до нового, и не двойные',
    JSON.stringify(oldCrates.map((c) => c.index)) === '[4,1,5,6,20,1,5,9,7,11,10,8,16,4,22,8,11,12,8,10,21,8,8,8]'
      && oldCrates.every((c) => c.extra === undefined), JSON.stringify(oldCrates.map((c) => c.index)));
  const newCrates = Array.from({ length: 400 }, (_, i) => crate({}, i + 1));
  const doubles = newCrates.filter((c) => c.extra != null);
  check('ящики правил 2: четверть двойных (второе — другое), новое оружие в ящиках есть',
    doubles.length > 60 && doubles.length < 140 && doubles.every((c) => c.extra !== c.index)
      && newCrates.some((c) => c.index >= LEGACY_WEAPON_COUNT), `двойных ${doubles.length}`);
  // Дуэль: правила 7 — новый арсенал; начатая на правилах 6 — прежний и ящики 0.3
  const { duelMatch } = await import('../src/net/duel.js');
  const d6 = duelMatch({ id: 1, seed: 5, rules: 6 }).rules, d7 = duelMatch({ id: 1, seed: 5, rules: 7 }).rules;
  check('дуэль правил 7 — арсенал 2 и ящики 0.45; начатая на правилах 6 — арсенал 1 и ящики 0.3',
    arsenalOf(d7).v === 2 && d7.crateChance === 0.45 && arsenalOf(d6).v === 1 && d6.crateChance === 0.3
      // правила 8 доигрываются с восемью гостями, с правил 9 — двенадцать
      && arsenalOf(duelMatch({ id: 1, seed: 5, rules: 8 }).rules).pvp === 8
      && arsenalOf(duelMatch({ id: 1, seed: 5, rules: 9 }).rules).pvp === 12
      // Стволы мастерской — только с правил 10: начатые дуэли их не получат
      && arsenalOf(duelMatch({ id: 1, seed: 5, rules: 9 }).rules).count === 41
      && arsenalOf(duelMatch({ id: 1, seed: 5, rules: 10 }).rules).count === 51,
    JSON.stringify({ d6: [d6.arsenal, d6.crateChance], d7: [d7.arsenal, d7.crateChance] }));
  check('арсенал боя: только в боях без своих правил оружия',
    loadoutApplies(towerMatch('rookie')) && loadoutApplies(dailyMatch('2026-11-20'))
      && loadoutApplies(onlineMatch())
      && loadoutApplies({ ...towerMatch(null), mode: 'duel', rules: { loadout: true } })
      && !loadoutApplies({ ...towerMatch(null), mode: 'duel', rules: { loadout: false } })
      && !loadoutApplies(challengeMatch('first')) && !loadoutApplies(tutorialMatch())
      && !loadoutApplies(ascentMatch('up-1')));
}

// --- авиаудар на башне: бьёт в этаж под прицелом, этажи выше пролетает ---
{
  const { WEAPONS } = await import('../src/weapons/index.js');
  const { CFG } = await import('../src/config.js');
  const air = WEAPONS.find((w) => w.id === 'airstrike');
  // Два этажа: верхний на y 300..330, нижний на 900..930, по всей ширине
  const floors = [[300, 330], [900, 930]];
  const solidAt = (x, y) => floors.some(([a, b]) => y >= a && y <= b);
  const terrain = (width, height) => ({
    width, height, solidAt,
    surfaceYAt: (x, from = 0) => { for (let y = Math.max(0, from | 0); y < height; y++) if (solidAt(x, y)) return y; return null; },
  });
  const tower = { terrain: terrain(720, 1560) };
  const me = { x: 100, y: 290, centerY: 280 };
  // Целимся в точку (500, 880) — над нижним этажом, под верхним
  const dx = 400, dy = 600, dist = Math.hypot(dx, dy);
  const speed = (dist / air.reachOf(tower)) * CFG.AIM_MAX_POWER;
  const plan = air.plan(tower, me, (dx / dist) * speed, (dy / dist) * speed);
  check('авиаудар на башне: точка — этаж под прицелом, а не верхний',
    plan.t.tall && Math.abs(plan.t.x - 500) < 2 && plan.t.y === 900, JSON.stringify(plan.t));
  check('авиаудар на башне: ракеты взводятся ниже верхнего этажа и накрывают полосу у цели',
    plan.missiles.length === 5 && plan.missiles.every((m) => m.armY > 330 && m.armY < 900 && m.y < m.armY)
      && Math.abs(plan.missiles[2].landX - 500) < 2 && plan.missiles[4].landX - plan.missiles[0].landX === 4 * air.spacing,
    JSON.stringify(plan.missiles.map((m) => [Math.round(m.x), Math.round(m.y), Math.round(m.armY), Math.round(m.landX)])));
  check('авиаудар на башне: полная сила достаёт через всю карту, но не дальше её',
    air.reachOf(tower) < air.reach && air.reachOf(tower) > 1000, String(air.reachOf(tower)));
  // Широкая карта — как было: с неба, без «взвода»
  const wide = { terrain: terrain(2400, 720) };
  const old = air.plan(wide, me, 600, -600);
  check('авиаудар на широкой карте — по-прежнему с неба',
    !old.t.tall && old.missiles.every((m) => m.armY === null && m.y < 0) && air.reachOf(wide) === air.reach, JSON.stringify(old.t));
}

// --- секретная «Вечеринка»: 3–4 команды, люди и боты, вода позже ---
{
  const { partyMatch, towerMatch } = await import('../src/core/match.js');
  const p3 = partyMatch(['human', 'human', 'rookie']);
  const p4 = partyMatch(['human', 'fighter', 'rookie', 'human', 'human']);
  check('вечеринка: 3 и 4 команды (не больше), боты где просили, вода позже обычного',
    p3.party && p3.teams.length === 3 && p3.teams[2].control === 'bot' && p3.teams[2].level === 'rookie'
      && p4.teams.length === 4 && p4.teams[1].level === 'fighter'
      && p4.rules.flood.after > towerMatch(null).rules.flood.after && !towerMatch(null).party,
    JSON.stringify(p4.teams));
}

// --- «Что дальше»: одна ближайшая цель по порядку важности ---
{
  const { nextGoal } = await import('../src/core/nextgoal.js');
  const level = { level: 5, into: 100, need: 170 };
  const base = { daily: { tasks: [], coins: 0 }, boxes: 0, level, ach: [] };
  check('что дальше: выполненное задание — первым',
    nextGoal({ ...base, boxes: 2, daily: { coins: 0, tasks: [{ id: 'hits6', progress: 6, claimed: false }] } })?.action === 'tasks');
  check('что дальше: коробка ждёт', nextGoal({ ...base, boxes: 1 })?.action === 'skins');
  const t = nextGoal({ ...base, daily: { coins: 0, tasks: [
    { id: 'play3', progress: 1, claimed: false }, { id: 'hits6', progress: 4, claimed: false }] } });
  check('что дальше: задание ближе всего к концу', t?.text === 'Попади ещё 2 раза — +60 монет', t?.text);
  const lv = nextGoal({ ...base, level: { level: 5, into: 150, need: 170 } });
  check('что дальше: уровень в паре боёв', lv?.text === 'ещё 1 бой до ур. 6: +100 монет', lv?.text);
  check('что дальше: монеты до коробки', nextGoal({ ...base, level: { level: 9, into: 0, need: 290 }, daily: { tasks: [], coins: 460 } })?.text === 'до коробки 140 монет');
  check('что дальше: всегда есть что сказать', nextGoal(base)?.kind === 'level');
}

// --- «Башня дня»: серия дней с победой и бонус на 3-й и 7-й ---
{
  const D = await import('../src/core/dailytower.js');
  let st = D.normalizeDT(null);
  const run = (day, won) => { const r = D.recordDailyRun(st, day, won); st = r.state; return r; };
  const a = run('2026-11-18', true);
  const again = run('2026-11-18', true);
  run('2026-11-19', false);
  const b = run('2026-11-19', true);
  const c = run('2026-11-20', true);
  check('башня дня: монеты за первую победу дня — один раз', a.coins === 60 && again.coins === 0 && again.bonus === 0);
  check('башня дня: серия растёт по дням, бонус на 3-й', b.streak === 2 && c.streak === 3 && c.bonus === 100 && b.bonus === 0,
    `${b.streak} ${c.streak} ${c.bonus}`);
  check('башня дня: пропуск дня — серия с начала', D.streakNow(st, '2026-11-21') === 3 && D.streakNow(st, '2026-11-22') === 0
    && D.recordDailyRun(st, '2026-11-23', true).streak === 1);
  check('башня дня: облако — по более поздней победе',
    D.mergeDT({ lastWin: '2026-11-20', streak: 3 }, { lastWin: '2026-11-19', streak: 9 }).streak === 3);
}

// --- «Подъём»: звёзды боя и глава целиком ---
{
  const { ASCENT, ascentStarsFor, ascentStarTurns, chapterCleared } = await import('../src/campaign/ascent.js');
  const m = ASCENT[0], n = ascentStarTurns(m);
  check('подъём: звёзды — победа, ходы, без потерь',
    ascentStarsFor(m, { won: false, myTurns: 1, lost: false }) === 0
      && ascentStarsFor(m, { won: true, myTurns: n + 1, lost: false }) === 1
      && ascentStarsFor(m, { won: true, myTurns: n, lost: true }) === 2
      && ascentStarsFor(m, { won: true, myTurns: n, lost: false }) === 3);
  const foot = ASCENT.filter((x) => x.chapter === 'foot').map((x) => x.id);
  check('подъём: глава пройдена только целиком',
    chapterCleared('foot', new Set(foot)) && !chapterCleared('foot', new Set(foot.slice(1))));
}

// «Задачи дня»: цель по итогу выстрела, попытки и монеты, серия, свод с облаком
{
  const P = await import('../src/core/puzzles.js');
  const w = (team, hp, alive = true, cause = '') => ({ team, hp, alive, cause });
  const before = [w(0, 100), w(0, 100), w(1, 30)];
  check('задачи дня: цель — добить, в воду, не задеть своего',
    P.judgePuzzle('kill', before, [w(0, 100), w(0, 100), w(1, 0, false)]).ok
      && !P.judgePuzzle('kill', before, [w(0, 100), w(0, 100), w(1, 5)]).ok
      && !P.judgePuzzle('drown', before, [w(0, 100), w(0, 100), w(1, 0, false, 'взрыв')]).ok
      && P.judgePuzzle('drown', before, [w(0, 100), w(0, 100), w(1, 0, false, 'утонул')]).ok
      && P.judgePuzzle('spare', before, [w(0, 100), w(0, 92), w(1, 0, false)]).why === 'задет свой'
      && !P.judgePuzzle('kill', [w(0, 100), w(1, 30), w(1, 30)], [w(0, 100), w(1, 0, false), w(1, 4)]).ok);
  let st = null;
  const day = '2026-12-02';
  for (let i = 0; i < 4; i++) st = P.recordAttempt(st, day, 2).state;
  const t2 = P.dayRecord(st, day)[2];
  st = P.recordAttempt(st, day, 0).state;
  const s0 = P.recordSolve(st, day, 0, 'easy');
  const s0again = P.recordSolve(s0.state, day, 0, 'easy');
  const after = P.recordAttempt(s0.state, day, 0);
  check('задачи дня: не больше трёх попыток, монеты — раз, решённая попыток не тратит',
    t2.t === P.PUZZLE_TRIES && s0.coins === P.PUZZLE_COINS.easy && s0again.coins === 0 && !after.counted
      && s0.streak === 1 && s0.bonus === 0);
  let s = { state: s0.state };
  s = P.recordSolve(P.recordAttempt(s.state, day, 1).state, day, 1, 'medium');
  const all = P.recordSolve(s.state, day, 2, 'hard');
  check('задачи дня: бонус за все три — один раз', all.all === P.ALL_SOLVED_COINS
    && P.recordSolve(all.state, day, 2, 'hard').all === 0);
  // Серия: 3 дня подряд — бонус; пропуск — заново
  let z = null;
  const series = ['2026-12-01', '2026-12-02', '2026-12-03'].map((d) => { const r = P.recordSolve(z, d, 0, 'easy'); z = r.state; return r; });
  check('задачи дня: серия и бонус на 3-й день, после пропуска — заново',
    series.map((r) => r.streak).join() === '1,2,3' && series[2].bonus === P.puzzleStreakBonus(3)
      && P.puzzleStreakNow(z, '2026-12-05') === 0 && P.recordSolve(z, '2026-12-05', 0, 'easy').streak === 1);
  const a = P.recordAttempt(null, day, 1).state;
  const b = P.recordSolve(P.recordAttempt(P.recordAttempt(null, day, 1).state, day, 1).state, day, 0, 'easy').state;
  const m = P.mergePZ(a, b);
  check('задачи дня: свод — больше попыток, решённое остаётся, и в обе стороны одинаково',
    P.dayRecord(m, day)[1].t === 2 && P.dayRecord(m, day)[0].s === 1
      && JSON.stringify(P.mergePZ(b, a)) === JSON.stringify(m) && P.normalizePZ('мусор').streak === 0);
  // Выбор задач дня: в дне цели разные (ключи goalKey), внутри очереди
  // (сложность и ключ) задача повторяется, только когда показаны все её
  // соседи по очереди; пустой пул — пустое место
  const L = [['kill', 'drown', 'kill', 'kill'], ['drown', 'kill', 'drown2', 'kill2'], ['spare', 'kill', 'drown', 'spare', 'kill2']];
  let distinct = true, fair = true;
  const shownQ = new Map();
  for (let i = 0; i < 90; i++) {
    const at = P.puzzleSlotsOfDay(new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10), L);
    if (new Set(at.map((k, s) => L[s][k])).size < 3) distinct = false;
    at.forEach((k, s) => {
      const q = `${s}/${L[s][k]}`, size = L[s].filter((g) => g === L[s][k]).length;
      const list = shownQ.get(q) ?? [];
      if (size > 1 && list.slice(1 - size).includes(k)) fair = false;
      shownQ.set(q, [...list, k]);
    });
  }
  const empty = P.puzzleSlotsOfDay('2026-12-20', [['kill'], [], ['kill', 'spare']]);
  check('задачи дня: в дне разные цели, очереди по кругу без ранних повторов', distinct && fair
    && empty[1] === -1 && empty[0] === 0 && empty[2] === 1);
}

// Записанный звук: каждой строке таблиц src/audio/samples.js отвечает файл в
// assets/audio. Строку легко добавить, не пересобрав файлы
// (tools/build_audio.py), — игра тогда молча останется на синтезе
{
  const { existsSync } = await import('node:fs');
  const { SFX_SAMPLES, MUSIC_FILES, STING_FILES } = await import('../src/audio/samples.js');
  const lost = [
    ...Object.values(SFX_SAMPLES).flatMap((s) => [s.file, s.vary?.({ radius: 10 })?.file])
      .filter(Boolean).map((f) => `sfx/${f}`),
    ...[...Object.values(MUSIC_FILES).flat(), ...Object.values(STING_FILES)].map((f) => `music/${f}`),
  ].filter((f) => !existsSync(new URL(`../assets/audio/${f}.mp3`, import.meta.url)));
  check('записанный звук: у каждой строки samples.js есть файл в assets/audio', lost.length === 0, lost.join(', '));
}

console.log(failures.length
  ? `\nне прошло: ${failures.length}`
  : '\nпроверки подбора пройдены');
process.exit(failures.length ? 1 : 0);
