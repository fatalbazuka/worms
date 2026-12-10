/**
 * Набор api, часть «stats-shop» (tests/api.mjs грузит части по очереди в одном процессе,
 * на одном сервере и одной базе — порядок важен: части опираются на состояние от прежних).
 * Статистика и напоминания, магазин и подарки.
 */
import { signInitData } from '../../server/lib/telegram.js';
import { check, BOT, ADMIN, clock, setClock, db, app, call, hook, calls, login } from './env.mjs';

// ------------------------------------------------- статистика и напоминания
{
  // Полдень по Москве в известный день — чтобы «вчера», «сегодня» и вечер не
  // зависели от того, когда идёт тест
  setClock(Date.UTC(2026, 10, 17, 9, 0));            // 17 ноября, 12:00 МСК
  const ann = await login(41, 'Аня');
  const ivan = await login(42, 'Иван');
  const r1 = await call('POST', '/api/event', { name: 'open', props: { streak: 3 } }, ann.token);
  await call('POST', '/api/event', { name: 'open', props: { streak: 1 } }, ivan.token);
  await call('POST', '/api/event', { name: 'battle', props: { mode: 'fallback', won: true, turns: 9 } }, ann.token);
  const bad = await call('POST', '/api/event', { name: 'hack', props: {} }, ann.token);
  const anon = await call('POST', '/api/event', { name: 'open', props: {} });
  check('события принимаются от вошедших; чужие имена и анонимы — нет',
    r1.data?.ok === true && bad.data?.ok === false && anon.status === 401);
  check('серия из события запоминается', app.players.byId('tg41').last_streak === 3);

  // На следующий день Аня зашла, Иван — нет. В обед ещё рано
  setClock(Date.UTC(2026, 10, 18, 9, 0));            // 18 ноября, 12:00 МСК
  await call('POST', '/api/event', { name: 'open', props: { streak: 4 } }, ann.token);
  const before = calls('sendMessage').length;
  check('днём не напоминаем', await app.bot.remind() === 0 && calls('sendMessage').length === before);

  setClock(Date.UTC(2026, 10, 18, 16, 30));          // 19:30 МСК
  const sent = await app.bot.remind();
  const msg = calls('sendMessage').at(-1)?.params;
  check('вечером напоминаем тому, кто был вчера и не был сегодня',
    sent === 1 && msg?.chat_id === 42 && /Серия 1 день/.test(msg.text)
      && msg.reply_markup?.inline_keyboard?.[0]?.[0]?.web_app, msg?.text?.split('\n')[0]);
  check('дважды за вечер не напоминаем', await app.bot.remind() === 0);

  // Отписка: на следующий вечер Аня (была вчера, сегодня нет) — отписана
  await hook({ message: { from: { id: 41, first_name: 'Аня' }, chat: { id: 41, type: 'private' }, text: '/mute' } });
  setClock(Date.UTC(2026, 10, 19, 16, 30));          // 19 ноября, 19:30 МСК
  const muted = await app.bot.remind();
  check('после /mute не напоминаем', muted === 0 && !calls('sendMessage').slice(-2).some((c) => c.params.chat_id === 41 && /Серия/.test(c.params.text)));

  setClock(Date.UTC(2026, 10, 18, 16, 40));
  await call('POST', '/api/event', { name: 'step', props: { step: 'first_shot' } }, ann.token);
  const junk = await call('POST', '/api/event', { name: 'step', props: { step: 'hack' } }, ann.token);
  await hook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/metrics' } });
  const rep = calls('sendMessage').at(-1)?.params.text ?? '';
  check('/metrics у админа: игроки, новички, бои, возврат',
    /Сегодня \(2026-11-18\): игроков 1/.test(rep) && /Вчера: игроков 2/.test(rep)
      && /Вчерашние новички вернулись сегодня: 1 из 2/.test(rep), rep.split('\n').slice(0, 4).join(' | '));
  check('/metrics: воронка новичков и возврат через 3 и 7 дней',
    /выстрелил 1/.test(rep) && /Через 3 дня: \d+ из \d+/.test(rep) && junk.data?.ok === false,
    rep.split('\n').slice(4, 7).join(' | '));
  await hook({ message: { from: { id: 3 }, chat: { id: 3, type: 'private' }, text: '/metrics' } });
  check('/metrics не админу не показывается', !/игроков/.test(calls('sendMessage').at(-1)?.params.text ?? ''));
}

// ------------------------------------------------------ магазин и подарки
{
  setClock(Date.now());
  const buyer = await login(51, 'Покупатель');
  let shop = await call('GET', '/api/shop', null, buyer.token);
  check('магазин: товары и пустой профиль покупок',
    shop.data?.items?.some((i) => i.id === 'box5' && i.stars === 99) && shop.data.owned.boxes === 0);
  const buy = await call('POST', '/api/shop/buy', { item: 'box5' }, buyer.token);
  const inv = calls('createInvoiceLink').at(-1)?.params;
  check('счёт на 5 коробок — 99 звёзд', buy.data?.invoice && inv?.currency === 'XTR' && inv.prices[0].amount === 99,
    JSON.stringify(inv?.prices));
  const bad = await call('POST', '/api/shop/buy', { item: 'box1000' }, buyer.token);
  check('несуществующий товар не продаётся', bad.status === 400);

  await hook({ pre_checkout_query: { id: 'pq-shop', from: { id: 51 }, total_amount: 50, invoice_payload: inv.payload } });
  check('чужая цена в оплате отклоняется', calls('answerPreCheckoutQuery').at(-1)?.params.ok === false);
  await hook({ pre_checkout_query: { id: 'pq-shop2', from: { id: 51 }, total_amount: 99, invoice_payload: inv.payload } });
  check('верная цена — оплата разрешена', calls('answerPreCheckoutQuery').at(-1)?.params.ok === true);
  await hook({ message: { from: { id: 51 }, chat: { id: 51, type: 'private' },
    successful_payment: { invoice_payload: inv.payload, total_amount: 99, telegram_payment_charge_id: 'shop-1' } } });
  shop = await call('GET', '/api/shop', null, buyer.token);
  check('после оплаты 5 коробок положены игроку', shop.data.owned.boxes === 5);
  await call('POST', '/api/shop/buy', { item: 'skin-devil' }, buyer.token);
  const skinInv = calls('createInvoiceLink').at(-1)?.params;
  // Оплата скина одобрена, а successful_payment ещё не пришёл: второй счёт на тот же
  // скин (вторая вкладка, та же ссылка) не одобряется — иначе звёзды ушли бы дважды.
  // Повтор того же pre_checkout — одобряется (это не второй счёт)
  const pq = (id) => hook({ pre_checkout_query: { id, from: { id: 51 }, total_amount: skinInv.prices[0].amount, invoice_payload: skinInv.payload } });
  const answer = () => calls('answerPreCheckoutQuery').at(-1)?.params;
  await pq('pq-skin1'); const first = answer();
  await pq('pq-skin1'); const repeat = answer();
  await pq('pq-skin2'); const second = answer();
  check('скин: пока первая оплата не пришла, второй счёт на него не одобряется',
    first?.ok === true && repeat?.ok === true && second?.ok === false && /уже есть/.test(second?.error_message ?? ''),
    JSON.stringify([first, repeat, second]));
  await hook({ message: { from: { id: 51 }, chat: { id: 51, type: 'private' },
    successful_payment: { invoice_payload: skinInv.payload, total_amount: skinInv.prices[0].amount, telegram_payment_charge_id: 'shop-2' } } });
  shop = await call('GET', '/api/shop', null, buyer.token);
  check('купленный скин положен игроку', shop.data.owned.skins.includes('devil') && /Чертёнок/.test(skinInv.title));
  {
    // Повтор: Telegram прислал тот же successful_payment ещё раз, игрок жмёт
    // «купить» снова, новый счёт на тот же скин — ничего не выдаётся и не списывается дважды
    const msgs0 = calls('sendMessage').filter((c) => c.params.chat_id === 51).length;
    await hook({ message: { from: { id: 51 }, chat: { id: 51, type: 'private' },
      successful_payment: { invoice_payload: skinInv.payload, total_amount: skinInv.prices[0].amount, telegram_payment_charge_id: 'shop-2' } } });
    const rows = db.prepare("select count(*) as n from payment where player_id = 'tg51' and ref = 'skin-devil'").get().n;
    const again = await call('POST', '/api/shop/buy', { item: 'skin-devil' }, buyer.token);
    await pq('pq-skin3'); const third = answer();
    const owned = app.shop.owned('tg51').skins.filter((s) => s === 'devil').length;
    check('скин за звёзды: повтор оплаты и покупки не выдаёт и не списывает дважды',
      rows === 1 && owned === 1 && again.status === 409 && third?.ok === false
        && calls('sendMessage').filter((c) => c.params.chat_id === 51).length === msgs0
        && skinInv.prices[0].amount === 60,
      `${rows} ${owned} ${again.status} ${JSON.stringify(third)}`);
  }
  {
    // Деньги в админке и /stars: платящие, звёзды по товарам (скин отдельно от доната)
    const m = app.analytics.money({ fresh: true });
    const skin = m.products.find((x) => x.kind === 'skin');
    await hook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/stars' } });
    const txt = calls('sendMessage').at(-1)?.params.text ?? '';
    check('деньги: платящие, доля, первая покупка, звёзды по товарам',
      m.payers.all >= 2 && m.payers.d7 >= 2 && skin?.stars === 60 && skin.n === 1 && m.products.some((x) => x.kind === 'donate')
        && m.active.d7 >= m.payers.d7 && m.firstBuy.n === m.payers.all && m.firstBuy.buckets[0].n >= 1
        && /Платящих: всего/.test(txt) && /скины 60 ⭐/.test(txt) && /Первая покупка/.test(txt),
      `${txt.replace(/\n/g, ' | ')} | ${JSON.stringify(m)}`);
  }
  await hook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/refund shop-1' } });
  shop = await call('GET', '/api/shop', null, buyer.token);
  check('после возврата звёзд коробки из покупок уходят', shop.data.owned.boxes === 0);

  // Друг по ссылке: новичку и пригласившему — по коробке
  const hostBefore = (await call('GET', '/api/shop', null, buyer.token)).data.owned.boxes;
  const guest = await login(52, 'Новичок', {});
  const viaRef = await call('POST', '/api/telegram', { initData: await signInitData({
    query_id: 'q', user: { id: 53, first_name: 'Друг' }, start_param: 'ref_51', auth_date: String(Math.floor(clock / 1000)),
  }, BOT) });
  const friendShop = await call('GET', '/api/shop', null, viaRef.data.token);
  const hostShop = await call('GET', '/api/shop', null, buyer.token);
  const note = calls('sendMessage').at(-1)?.params;
  check('новичок по ссылке друга: обоим по коробке, другу — сообщение',
    friendShop.data.owned.boxes === 1 && hostShop.data.owned.boxes === hostBefore + 1
      && note?.chat_id === 51 && /по твоему приглашению/.test(note.text), `${friendShop.data.owned.boxes}/${hostShop.data.owned.boxes}`);
  const again = await call('POST', '/api/telegram', { initData: await signInitData({
    query_id: 'q', user: { id: 53, first_name: 'Друг' }, start_param: 'ref_51', auth_date: String(Math.floor(clock / 1000)),
  }, BOT) });
  check('повторный вход по той же ссылке подарков не даёт',
    (await call('GET', '/api/shop', null, again.data.token)).data.owned.boxes === 1);
  const self = await call('POST', '/api/telegram', { initData: await signInitData({
    query_id: 'q', user: { id: 54, first_name: 'Хитрый' }, start_param: 'ref_54', auth_date: String(Math.floor(clock / 1000)),
  }, BOT) });
  check('по своей же ссылке подарка нет', (await call('GET', '/api/shop', null, self.data.token)).data.owned.boxes === 0);
  // Друг сначала нажал /start в чате с ботом, а игру открыл по ссылке позже
  await hook({ message: { from: { id: 56, first_name: 'Осторожный' }, chat: { id: 56, type: 'private' }, text: '/start' } });
  const hostMid = (await call('GET', '/api/shop', null, buyer.token)).data.owned.boxes;
  const late = await call('POST', '/api/telegram', { initData: await signInitData({
    query_id: 'q', user: { id: 56, first_name: 'Осторожный' }, start_param: 'ref_51', auth_date: String(Math.floor(clock / 1000)),
  }, BOT) });
  check('подарок за друга есть, даже если он сперва нажал /start в боте',
    (await call('GET', '/api/shop', null, late.data.token)).data.owned.boxes === 1
      && (await call('GET', '/api/shop', null, buyer.token)).data.owned.boxes === hostMid + 1);
  // Вызов на бой: карточка с кнопкой в комнату башни
  const ch = await call('POST', '/api/challenge', { room: 'ZWAB12', link: 'https://t.me/worms_test_bot/game?startapp=ZWAB12' }, buyer.token);
  const prep = calls('savePreparedInlineMessage').at(-1)?.params;
  check('вызов на бой: карточка с кнопкой «Принять вызов» в ту же комнату',
    ch.status === 200 && prep?.user_id === 51
      && prep.result.reply_markup.inline_keyboard[0][0].url.endsWith('startapp=ZWAB12') && prep.allow_group_chats,
    JSON.stringify(prep?.result?.reply_markup));
  const badLink = await call('POST', '/api/challenge', { room: 'ZWAB12', link: 'https://evil.test/?startapp=ZWAB12' }, buyer.token);
  const badRoom = await call('POST', '/api/challenge', { room: 'A1B2C3', link: 'https://t.me/worms_test_bot/game?startapp=A1B2C3' }, buyer.token);
  check('вызов на бой: чужая ссылка и не башня — отказ', badLink.status === 400 && badRoom.status === 400);
  // Новичок по ссылке в комнату башни или «Лобби» — приведённый друг того, кто звал.
  // Вход и подарки — прямо в модули: лимит записи и входа набор и так выбирает почти весь
  const viaLink = async (id, param) => (await app.auth.telegramLogin({ initData: await signInitData({
    query_id: 'q', user: { id, first_name: 'Гость' }, start_param: param, auth_date: String(Math.floor(clock / 1000)),
  }, BOT) })).player.id;
  const boxesOf = (id) => app.shop.owned(id).boxes;
  let hostNow = boxesOf('tg51');
  const tower = await viaLink(57, 'ZWAB12');
  check('новичок по ссылке в комнату башни: коробка ему и позвавшему',
    boxesOf(app.players.resolve(tower).id) === 1 && boxesOf('tg51') === hostNow + 1, `${boxesOf('tg51')} ${hostNow}`);
  const own = await call('POST', '/api/room/own', { room: 'zpab234' }, buyer.token);
  check('«Лобби»: хозяин — первый поделившийся, чужой не перехватывает',
    own.data?.own === true && app.bot.claimParty('ZPAB234', 52, 'Новичок') === false, JSON.stringify(own.data));
  hostNow = boxesOf('tg51');
  const party = await viaLink(58, 'party_ZPAB234');
  const stray = await viaLink(59, 'party_ZPZZZZZ');
  check('новичок по ссылке в «Лобби»: коробка ему и создателю; неизвестное лобби — без подарка',
    boxesOf(app.players.resolve(party).id) === 1 && boxesOf('tg51') === hostNow + 1 && boxesOf(app.players.resolve(stray).id) === 0);
  check('обычный вход без ссылки подарка не даёт', (await call('GET', '/api/shop', null, guest.token)).data.owned.boxes === 0);

  // Источник прихода: первый start_param при первом открытии игры, категорией
  const src = (id) => app.players.byId(id)?.source;
  const cat = await viaLink(60, 'src_TgCatalog');
  const story = await viaLink(61, 'st_51');
  await viaLink(60, 'ref_51');                             // второй вход по другой ссылке источник не меняет
  check('источник прихода: метка, ссылка друга, сторис, комната, лобби, без метки; второй вход не переписывает',
    src(app.players.resolve(cat).id) === 'src_tgcatalog' && src('tg53') === 'ref' && src(app.players.resolve(story).id) === 'story'
      && src(app.players.resolve(tower).id) === 'room' && src(app.players.resolve(party).id) === 'party' && src('tg52') === 'organic'
      && boxesOf(app.players.resolve(story).id) === 1,
    JSON.stringify([src(app.players.resolve(cat).id), src('tg53'), src(app.players.resolve(story).id), src('tg52')]));
  await hook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/growth' } });
  const growth = calls('sendMessage').at(-1)?.params.text ?? '';
  const g = app.analytics.growth({ fresh: true });
  check('/growth и сводка админки: новички по источникам за 7 и 30 дней',
    /Новички за 7 дней/.test(growth) && /метка tgcatalog: 1/.test(growth) && /сторис: 1/.test(growth)
      && g.sources.d30.some((r) => r.source === 'src_tgcatalog' && r.n === 1 && r.d1.all === 0),
    growth.split('\n').slice(0, 8).join(' | '));
}

// --------------------------------------------- когорты удержания (админка, /growth)
{
  // Неделя прихода с понедельника 8 февраля 2027: двое людей и бот (бот не в счёт).
  // Аня зашла на 1-й и 30-й день, Боря — только на 7-й
  setClock(Date.UTC(2027, 2, 20, 9, 0));                  // 20 марта 2027, 12:00 МСК
  const joined = Date.UTC(2027, 1, 10, 9, 0);             // 10 февраля, среда
  const addP = db.prepare('insert into player (id, name, created_at, seen_at, app_at, sim) values (?, ?, ?, ?, ?, ?)');
  const addE = db.prepare("insert into event (player_id, day, name, props, created_at) values (?, ?, 'open', '{}', ?)");
  addP.run('ucoh1', 'Когорта1', joined, joined, joined, null);
  addP.run('ucoh2', 'Когорта2', joined, joined, joined, null);
  addP.run('ucoh3', 'Бот', joined, joined, joined, 'mid');
  for (const [id, day] of [['ucoh1', '2027-02-11'], ['ucoh1', '2027-03-12'], ['ucoh2', '2027-02-17'],
    ['ucoh3', '2027-02-11'], ['ucoh3', '2027-02-17'], ['ucoh3', '2027-03-12']]) addE.run(id, day, joined);
  const g = app.analytics.growth({ fresh: true });
  const c = g.cohorts.find((x) => x.week === '2027-02-08');
  check('когорты: неделя прихода, только люди, D1/D7/D30 по дням после прихода',
    g.cohorts.length === 8 && c?.n === 2 && c.d1.back === 1 && c.d1.all === 2 && c.d7.back === 1 && c.d30.back === 1
      && c.d30.all === 2 && g.cohorts.at(-1).week === '2027-03-15',
    JSON.stringify(c));
  await hook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/growth' } });
  check('/growth: таблица когорт', /с 02-08: 2 · 50% · 50% · 50%/.test(calls('sendMessage').at(-1)?.params.text ?? ''));

  // Здоровье дуэлей за неделю: человек против бота — доиграна (из группы), по пропускам, неявка
  const t = Date.UTC(2027, 2, 19, 9, 0);
  addE.run('ucoh1', '2027-03-19', t);
  const addD = db.prepare(`insert into duel (p1, p2, seed, status, reason, created_at, updated_at, finished_at, chat_id)
                           values ('ucoh3', 'ucoh1', 1, ?, ?, ?, ?, ?, ?)`);
  const d1 = Number(addD.run('finished', 'kill', t, t, t, -100500).lastInsertRowid);
  addD.run('finished', 'timeout', t, t, t, null);
  addD.run('cancelled', 'noshow', t, t, t, null);
  const addT = db.prepare("insert into duel_turn (duel_id, n, player_id, kind, created_at) values (?, ?, 'ucoh1', ?, ?)");
  addT.run(d1, 1, 'move', t); addT.run(d1, 2, 'skip', t);
  const dh = app.analytics.duelHealth({ fresh: true });
  await hook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/growth' } });
  const gtxt = calls('sendMessage').at(-1)?.params.text ?? '';
  check('здоровье дуэлей: на активного, исходы, пропуски, дуэли из групп',
    dh.started === 3 && dh.fromGroups === 1 && dh.seats === 3 && dh.active === 1 && dh.perActive === 3
      && dh.closed.played === 1 && dh.closed.timeout === 1 && dh.closed.noshow === 1 && dh.turns.skips === 1
      && /Дуэли за 7 дней: начато 3 \(из групп 1\)/.test(gtxt) && /доиграны 33%/.test(gtxt),
    `${JSON.stringify(dh)} | ${gtxt.split('\n').slice(-4).join(' | ')}`);
  setClock(Date.now());
}
