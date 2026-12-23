/**
 * Набор api, часть «extras» (tests/api.mjs грузит части по очереди в одном процессе,
 * на одном сервере и одной базе — порядок важен: части опираются на состояние от прежних).
 * Инлайн-карточка @бота, турнир недели, промокоды, сторис и клипы.
 */
import { createNews, START_DELAY } from '../../server/news.mjs';
import { check, ADMIN, clock, setClock, db, app, base, call, hook, calls, signed } from './env.mjs';

// @бот в любом чате: одна карточка — шахматная партия (первым ходит принявший)
{
  await hook({ update_id: 9001, inline_query: { id: 'iq1', from: { id: 555, first_name: 'Вася', language_code: 'ru' }, query: '' } });
  const a = calls('answerInlineQuery').at(-1)?.params;
  const duel = a?.results?.[0]?.reply_markup?.inline_keyboard?.[0]?.[0]?.url ?? '';
  const code = /startapp=duel_([A-Z2-9]{6})$/.exec(duel)?.[1];
  check('инлайн: одна карточка — дуэль, ведёт в вызов',
    Boolean(code) && a.results.length === 1 && a.results[0].input_message_content.message_text.includes('Вася'),
    JSON.stringify(a)?.slice(0, 300));
  // Инлайн-запрос летит на каждую букву — вызов тот же, новых дуэлей нет
  await hook({ update_id: 9002, inline_query: { id: 'iq2', from: { id: 555, first_name: 'Вася', language_code: 'ru' }, query: 'а' } });
  const again = calls('answerInlineQuery').at(-1)?.params?.results?.[0]?.reply_markup?.inline_keyboard?.[0]?.[0]?.url ?? '';
  check('инлайн: повторный запрос — тот же вызов', again === duel, again);
  // Срок хода — после имени бота: «@бот 1ч» — свой вызов на час, карточка о нём пишет
  await hook({ update_id: 9003, inline_query: { id: 'iq3', from: { id: 555, first_name: 'Вася', language_code: 'ru' }, query: '1ч' } });
  const hour = calls('answerInlineQuery').at(-1)?.params?.results?.[0];
  const hourCode = /startapp=duel_([A-Z2-9]{6})$/.exec(hour?.reply_markup?.inline_keyboard?.[0]?.[0]?.url ?? '')?.[1];
  check('инлайн «@бот 1ч»: отдельный вызов со сроком 1 час, в карточке «на ход 1 час»; без срока — сутки',
    hourCode && hourCode !== code && /на ход 1 час/.test(hour.input_message_content.message_text)
      && /на ход 24 часа/.test(a.results[0].input_message_content.message_text)
      && db.prepare('select turn_ms from duel where code = ?').get(hourCode)?.turn_ms === 3600_000
      && db.prepare('select turn_ms from duel where code = ?').get(code)?.turn_ms === 86_400_000,
    hour?.input_message_content?.message_text);
  check('при запуске: вебхук принимает инлайн-запросы',
    calls('setWebhook').at(-1)?.params.allowed_updates?.includes('inline_query'));
}

// Турнир недели: заводится сам, один раз за неделю, старт в субботу в 19:00 МСК; чемпиону — коробки
{
  const realNow = clock;
  // Среда 12:00 МСК
  setClock(Date.UTC(2026, 10, 18, 9, 0));
  const t1 = app.weekly.tick();
  const t2 = app.weekly.tick();
  const st = t1 ? new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Moscow', weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).format(new Date(t1.starts_at)) : '';
  // Воскресенье: старт этой недели прошёл — ничего не заводим
  setClock(Date.UTC(2026, 10, 22, 9, 0));
  const t3 = app.weekly.tick();
  const boxCount = () => db.prepare("select coalesce(sum(boxes), 0) as n from bonus where player_id = 'tg1'").get().n;
  const before = boxCount();
  app.weekly.onFinish({ name: t1?.name }, 'tg1');
  const boxes = boxCount() - before;
  setClock(realNow);
  check('турнир недели: заводится раз в неделю на субботу 19:00, чемпиону 3 коробки',
    t1?.name.startsWith('Турнир недели') && t1.size === 16 && st === 'Sat, 19' && !t2 && !t3 && boxes === 3,
    `${t1?.name} ${st} ${Boolean(t2)} ${Boolean(t3)} коробок ${boxes}`);
}

// Новость об обновлении: каждому один раз, 429 не теряет игрока, перезапуск — не дважды
{
  let t = Date.UTC(2027, 0, 13, 9, 0);          // 12:00 МСК
  const who = db.prepare(`select id from player where tg_id is not null and banned_at is null and remind = 1
                          and blocked_at is null and created_at <= ?`).all(t).map((r) => r.id).sort();
  const got = [], admin = [];
  let n = 0;
  const make = (id) => createNews({ db, now: () => t, gap: 0, log: {}, release: { id, ru: 'Новое', en: 'News' },
    notifyAdmins: async (m) => { admin.push(m); },
    notify: async (pid, text) => {
      n++;
      if (n === 2) return { ok: false, error_code: 429, parameters: { retry_after: 5 } };
      if (n === 3) return { ok: false, error_code: 0 };   // сеть: проход прерван, дальше — следующий
      got.push(pid); return { ok: true, text: text(false) };
    } });
  const a = make('t1');
  await a.tick();
  const early = got.length;
  t += START_DELAY; await a.tick();              // первый получил, второй — 429
  await a.tick();                                // пауза ещё идёт
  const paused = got.length;
  t += 6000; await a.tick();                     // сеть упала
  const b = make('t1');                          // сервер перезапустили
  t += START_DELAY; await b.tick(); await b.tick();
  const once = got.length === new Set(got).size && got.length === who.length - 1;
  const doneMsgs = admin.length;
  const night = make('t2');
  t = Date.UTC(2027, 0, 13, 22, 0); await night.tick();   // 01:00 МСК
  const quiet = got.length === who.length - 1;
  check('новость об обновлении: не сразу после запуска, каждому один раз и после перезапуска, ночью — молчит',
    who.length > 3 && early === 0 && paused === 1 && once && doneMsgs === 1 && quiet,
    JSON.stringify({ who: who.length, got: got.length, early, paused, doneMsgs, quiet }));
}

// Промокоды: SKIPPER77 есть сразу, один раз на игрока; админ заводит свой с лимитом
{
  const tokenOf = async (id, name) => (await call('POST', '/api/telegram', { initData: await signed({ id, first_name: name }) })).data?.token;
  const A = await tokenOf(5101, 'Промо А'), B = await tokenOf(5102, 'Промо Б');
  const r1 = await call('POST', '/api/promo', { code: 'Skipper77' }, A);
  const r2 = await call('POST', '/api/promo', { code: 'SKIPPER77' }, A);
  const r3 = await call('POST', '/api/promo', { code: 'nope-code' }, A);
  await hook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/newpromo friends1 коробок=2 раз=1' } });
  // Не просто последнее сообщение: в фоне ещё идёт анонс турнира недели
  const promoTo = (chat) => calls('sendMessage').filter((c) => Number(c.params.chat_id) === Number(chat) && /промокод/i.test(c.params.text)).at(-1)?.params.text ?? '';
  const made = promoTo(ADMIN);
  const r4 = await call('POST', '/api/promo', { code: 'friends1' }, A);
  const r5 = await call('POST', '/api/promo', { code: 'friends1' }, B);
  await hook({ message: { from: { id: 5102 }, chat: { id: 5102, type: 'private' }, text: '/promo skipper77' } });
  const viaBot = promoTo(5102);
  check('промокод: SKIPPER77 даёт 3 коробки, повтор и чужой код — отказ',
    r1.status === 200 && r1.data.boxes === 3 && r1.data.owned.boxes >= 3 && r2.status === 409 && r3.status === 404,
    `${r1.status} ${JSON.stringify(r1.data)?.slice(0, 80)} ${r2.status} ${r3.status}`);
  const r6 = await call('POST', '/api/promo', { code: 'SKIPPER95' }, B);
  check('промокод: SKIPPER95 даёт легендарный скин «Шкипер» (только по коду)',
    r6.status === 200 && r6.data.skin === 'penguin' && r6.data.owned.skins.includes('penguin'),
    `${r6.status} ${JSON.stringify(r6.data)?.slice(0, 120)}`);
  check('промокод: админ заводит в боте, лимит активаций работает, игрок вводит и через /promo',
    /FRIENDS1/.test(made) && r4.status === 200 && r4.data.boxes === 2 && r5.status === 410 && viaBot.includes('активирован'),
    `${made.slice(0, 60)} | ${r4.status} ${r5.status} | ${viaBot.slice(0, 60)}`);
}

// Сторис и клипы: картинка ложится на сервер и отдаётся по ссылке; чужое — нет
{
  const T = (await call('POST', '/api/telegram', { initData: await signed({ id: 4242, first_name: 'Сторис' }) })).data?.token;
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 7)]);
  const up = await fetch(`${base}/api/media`, { method: 'POST', headers: { authorization: `Bearer ${T}`, 'content-type': 'image/jpeg' }, body: jpg });
  const r = await up.json();
  const got = r.path ? await fetch(base + r.path) : null;
  const body = got ? Buffer.from(await got.arrayBuffer()) : Buffer.alloc(0);
  const html = await fetch(`${base}/api/media`, { method: 'POST', headers: { authorization: `Bearer ${T}`, 'content-type': 'text/html' }, body: '<b>x</b>'.repeat(20) });
  const anon = await fetch(`${base}/api/media`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: jpg });
  check('медиа: картинка для сторис загружается и отдаётся, HTML и без входа — нет',
    up.status === 200 && got?.status === 200 && got.headers.get('content-type') === 'image/jpeg' && body.equals(jpg)
      && html.status === 415 && anon.status === 401, `${up.status} ${JSON.stringify(r)} ${got?.status} ${html.status} ${anon.status}`);
}
