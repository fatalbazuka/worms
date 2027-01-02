/**
 * Набор api, часть «web» (tests/api.mjs грузит части по очереди в одном процессе,
 * на одном сервере и одной базе — порядок важен: части опираются на состояние от прежних).
 * Сайт (регистрация и вход по почте, через бота и по коду иконки), заблокировавшие бота,
 * Telegram ID чужих не уходит наружу.
 */
import { createServer } from 'node:http';
import { openDb } from '../../server/db.mjs';
import { createApp } from '../../server/index.mjs';
import {
  check, tgCalls, tgBlocked, tgFail, fakeTg, BOT, ADMIN, clock, setClock, mediaDir, app, call, hook, callAt, calls,
  signed, login,
} from './env.mjs';
import { a } from './core.mjs';

// --- сайт: регистрация по почте, вход по почте ---
{
  const xdb = openDb(':memory:');
  const xapp = createApp({
    db: xdb, botToken: BOT, mediaDir, adminIds: [ADMIN], publicUrl: 'https://example.test/worms',
    telegramApiBase: `http://127.0.0.1:${fakeTg.address().port}`, now: () => clock, loginLimit: 1000,
    log: { warn() {}, log() {}, info() {}, error: console.error },
  });
  const xsrv = createServer(xapp);
  await new Promise((res) => xsrv.listen(0, '127.0.0.1', res));
  const at = `http://127.0.0.1:${xsrv.address().port}`;
  const call = (method, path, body, token, headers = {}) => callAt(method, path, body, token, headers, at);
  const reg = await call('POST', '/api/register', { email: 'Site.User@Example.com ', password: 'secret77', name: '  Новый   игрок ' });
  check('регистрация по почте: аккаунт без Telegram, имя почищено, вход сразу',
    reg.status === 200 && reg.data.token && reg.data.player.name === 'Новый игрок' && reg.data.player.email === 'site.user@example.com'
      && reg.data.player.hasTelegram === false, JSON.stringify(reg.data));
  const dup = await call('POST', '/api/register', { email: 'site.user@example.com', password: 'other123', name: 'Двойник' });
  const bad = await call('POST', '/api/register', { email: 'not-an-email', password: 'secret77', name: 'Имя' });
  const short = await call('POST', '/api/register', { email: 'x@y.ru', password: '123', name: 'Имя' });
  check('регистрация: занятая почта, кривая почта и короткий пароль — отказ',
    dup.status === 409 && bad.status === 400 && short.status === 400, `${dup.status} ${bad.status} ${short.status}`);
  const byMail = await call('POST', '/api/login', { login: 'SITE.USER@example.com', password: 'secret77' });
  const wrong = await call('POST', '/api/login', { login: 'site.user@example.com', password: 'nope1234' });
  check('вход по почте и паролю; неверный пароль — 401',
    byMail.status === 200 && byMail.data.player.id === reg.data.player.id && wrong.status === 401, `${byMail.status} ${wrong.status}`);

  // «Игра без Telegram»: код из Telegram входит в тот же аккаунт, новый гасит прежний, через сутки не действует
  {
    const tg = (await call('POST', '/api/telegram', { initData: await signed({ id: 8811, first_name: 'Иконка' }) })).data;
    const old = (await call('POST', '/api/me/app-link', {}, tg.token)).data.code;
    const code = (await call('POST', '/api/me/app-link', {}, tg.token)).data.code;
    const enter = (c) => call('POST', '/api/app-login', { code: c });
    // Руками вводят как попало: строчными и без чёрточки
    const ok = await enter(` ${code.toLowerCase().replace('-', '')} `);
    const again = [];
    for (let i = 0; i < 10; i++) again.push((await enter(code)).status);
    const late = (await call('POST', '/api/me/app-link', {}, tg.token)).data.code;
    xdb.prepare('update app_link set expires_at = ?').run(clock - 1);
    check('вход по ссылке «Игра без Telegram»: свой аккаунт, не больше десяти раз; прежний, просроченный и пустой код — отказ',
      ok.status === 200 && ok.data.player.id === tg.player.id && (await call('GET', '/api/me', null, ok.data.token)).status === 200
        && again.join() === `${'200,'.repeat(9)}401` && (await enter(old)).status === 401 && (await enter(late)).status === 401
        && (await enter('')).status === 401 && (await call('POST', '/api/me/app-link', {})).status === 401, `${ok.status} ${again}`);
  }

  // «Войти через Telegram» с иконки и сайта: заявка, число в боте, вход в тот же аккаунт
  const viaApp = await call('POST', '/api/telegram', { initData: await signed({ id: 8801, first_name: 'Сайтовый' }) });
  {
    await xapp.setupBot();   // имя бота для ссылки
    const from = { id: 8801, first_name: 'Сайтовый' };
    const hook = (update) => callAt('POST', '/api/bot/webhook', update, null, { 'x-telegram-bot-api-secret-token': xapp.webhookSecret }, at);
    const ask = async () => (await call('POST', '/api/login-ask', {})).data;
    const poll = (a) => call('POST', '/api/login-ask/poll', { id: a.id });
    const buttons = async (a) => {
      await hook({ message: { from, chat: { id: 8801, type: 'private' }, text: `/start login_${a.key}` } });
      return calls('sendMessage').at(-1).params.reply_markup?.inline_keyboard?.flat().map((b) => b.callback_data) ?? [];
    };
    const press = (data, who = from) => hook({ callback_query: { id: 'l1', from: who, data, message: { message_id: 5, chat: { id: who.id, type: 'private' } } } });
    const a = await ask();
    const before = await poll(a);
    const keys = await buttons(a);
    await press(`login:${a.n}:${a.key}`);
    const got = [await poll(a), await poll(a)];   // ответ мог потеряться — второй раз тоже отдаёт
    await press(`login:${a.n}:${a.key}`);          // двойное нажатие — всё то же «Готово»
    const twice = calls('editMessageText').at(-1).params.text;
    const late = await buttons(a);                // решённую заявку второй раз не подтвердить
    setClock(clock + 61_000);
    const gone = await poll(a);
    check('вход через бота: число среди трёх кнопок, тот же аккаунт, повтор в течение минуты',
      before.data.wait === true && keys.length === 4 && keys.includes(`login:${a.n}:${a.key}`)
        && got.every((r) => r.data?.player?.id === viaApp.data.player.id && r.data.token) && !late.length && gone.status === 410 && /Готово/.test(twice),
      JSON.stringify([before.data, keys, got.map((r) => r.status), late, gone.status]));
    // Впустил чужого: тот не заведёт себе запасного входа, «Это был не я» закрывает
    // все входы и код иконки — и когда заявка давно истекла
    const me2 = { id: 8811, first_name: 'Доверчивый' };
    const own = (await call('POST', '/api/telegram', { initData: await signed(me2) })).data.token;
    const spare = (await call('POST', '/api/me/app-link', {}, own)).data.code;
    const back = await ask();
    await press(`login:${back.n}:${back.key}`, me2);
    const tok = (await poll(back)).data.token;
    const dig = [(await call('POST', '/api/me/app-link', {}, tok)).status,
      (await call('POST', '/api/me/email', { email: 'evil@example.com', password: 'secret77' }, tok)).status];
    await press(`login:undo:${back.key}`, { id: 8899, first_name: 'Чужой' });
    const still = (await call('GET', '/api/me', null, tok)).status;
    setClock(clock + 11 * 60_000);
    await press(`login:undo:${back.key}`, me2);
    const dead = [(await call('GET', '/api/me', null, tok)).status, (await call('POST', '/api/app-login', { code: spare })).status];
    // То же кнопкой «Это не я» со второго сообщения, пока заявка жива
    const two = await ask();
    await press(`login:${two.n}:${two.key}`, me2);
    const tok2 = (await poll(two)).data.token;
    await press(`login:no:${two.key}`, me2);
    dead.push((await call('GET', '/api/me', null, tok2)).status, (await poll(two)).status);
    // Вход с иконки у админа открывает игру, но не админку и не задаёт пароль
    const boss = await ask();
    await press(`login:${boss.n}:${boss.key}`, { id: ADMIN, first_name: 'Админ' });
    const bt = (await poll(boss)).data.token;
    const adm = [(await call('GET', '/api/me', null, bt)).status, (await call('GET', '/api/admin/overview', null, bt)).status,
      (await call('POST', '/api/me/email', { email: 'boss@example.com', password: 'secret77' }, bt)).status];
    check('вход через бота: «Это был не я» закрывает все входы; админку, код иконки и первую почту такой вход не даёт',
      dig.join() === '403,403' && still === 200 && dead.join() === '401,401,401,403' && adm.join() === '200,403,403', JSON.stringify([dig, still, dead, adm]));
    const wrong = await ask();
    const bad = (await buttons(wrong)).find((k) => !k.includes(`:${wrong.n}:`) && !k.includes(':no:'));
    await press(bad);
    await press(`login:${wrong.n}:${wrong.key}`);   // после промаха верное число уже не впустит
    const no = await ask();
    await press(`login:no:${no.key}`);
    const old = await ask();
    const denied = [await poll(wrong), await poll(no)];
    setClock(clock + 11 * 60_000);
    await press(`login:${old.n}:${old.key}`);
    const r = [...denied, await poll(old), await call('POST', '/api/login-ask/poll', { id: old.key }), await call('POST', '/api/login-ask/poll', {})].map((x) => x.status);
    check('вход через бота: не то число, «Это не я», вышел срок, ключ из ссылки вместо секрета — отказ', r.join() === '403,403,410,410,410', r.join());
  }

  // Почта для входа с сайта — у аккаунта из Telegram; сменить пароль — со старым или подписью Telegram
  const T = viaApp.data.token;
  const set1 = await call('POST', '/api/me/email', { email: 'tg.user@example.com', password: 'first123' }, T);
  const login1 = await call('POST', '/api/login', { login: 'tg.user@example.com', password: 'first123' });
  const noCur = await call('POST', '/api/me/email', { email: 'tg.user@example.com', password: 'second12' }, T);
  const withInit = await call('POST', '/api/me/email', { email: 'tg.user@example.com', password: 'second12',
    initData: await signed({ id: 8801, first_name: 'Сайтовый' }) }, T);
  const login2 = await call('POST', '/api/login', { login: 'tg.user@example.com', password: 'second12' });
  const taken = await call('POST', '/api/me/email', { email: 'site.user@example.com', password: 'zzz12345', current: 'second12' }, T);
  check('почта для сайта у Telegram-аккаунта: вход тем же аккаунтом, смена — с паролем или подписью Telegram, чужая почта — нет',
    set1.status === 200 && login1.data?.player?.id === viaApp.data.player.id && noCur.status === 403
      && withInit.status === 200 && login2.status === 200 && taken.status === 409,
    `${set1.status} ${login1.status} ${noCur.status} ${withInit.status} ${login2.status} ${taken.status}`);
  // Пароль сменили с T: он работает дальше, вход со старым паролем погашен
  const mineAfter = await call('GET', '/api/me', undefined, T);
  const oldAfter = await call('GET', '/api/me', undefined, login1.data.token);
  check('смена пароля гасит прежние входы, кроме своего', mineAfter.status === 200 && oldAfter.status === 401,
    `${mineAfter.status} ${oldAfter.status}`);
  // Клип финала — в личку от бота: видео с кнопкой «Играть»
  const { writeFileSync } = await import('node:fs');
  const file = `${'ab'.repeat(12)}.mp4`;
  writeFileSync(`${mediaDir}/${file}`, 'видео');
  const n = calls('sendVideo').length;
  const sent = await call('POST', '/api/clip', { file, won: true, w: 720, h: 1558, sec: 9 }, T);
  const form = calls('sendVideo').at(-1)?.params.form?.toString('utf8') ?? '';
  const alien = await call('POST', '/api/clip', { file: '../../worms.db' }, T);
  tgFail.add('sendVideo');
  const closed = await call('POST', '/api/clip', { file, won: false }, T);
  tgFail.delete('sendVideo');
  check('клип финала: бот шлёт видео в личку; чужой путь — 404, писать нельзя — closed',
    sent.data?.ok === true && calls('sendVideo').length === n + 2 && /8801/.test(form) && /Победа/.test(form) && /reply_markup/.test(form)
      && alien.status === 404 && closed.data?.ok === false && closed.data.closed === true, JSON.stringify([sent, alien, closed]));
  xsrv.close();
  xdb.close();
}

// --- заблокировал бота: после 403 сам бот ему не пишет, пока он не придёт снова ---
{
  const z = await login(9901, 'Ушедший');
  const toZ = () => tgCalls.filter((c) => c.params?.chat_id === 9901).length;
  const blockedAt = () => app.players.byId(z.player.id).blocked_at;
  const audience0 = app.admin.audienceSize();
  tgBlocked.add(9901);
  const first = await app.bot.notify(z.player.id, 'привет');
  const n1 = toZ();
  const second = await app.bot.notify(z.player.id, 'ещё раз');
  check('заблокировал бота: после 403 — отметка, второй раз в Telegram не стучимся, из рассылки выпал',
    first === null && blockedAt() != null && second === null && toZ() === n1 && app.admin.audienceSize() === audience0 - 1,
    `${blockedAt()} ${toZ()}/${n1} ${app.admin.audienceSize()}/${audience0}`);
  tgBlocked.delete(9901);
  await hook({ message: { from: { id: 9901, first_name: 'Ушедший' }, chat: { id: 9901, type: 'private' }, text: 'я вернулся' } });
  const reply = calls('sendMessage').at(-1)?.params;
  const back = await app.bot.notify(z.player.id, 'с возвращением');
  check('написал боту сам — ответ дошёл, отметка снята, бот снова пишет',
    reply?.chat_id === 9901 && blockedAt() == null && back !== null, `${reply?.chat_id} ${blockedAt()}`);
  tgBlocked.add(9901);
  await app.bot.notify(z.player.id, 'опять');
  tgBlocked.delete(9901);
  const was = blockedAt();
  await login(9901, 'Ушедший');
  check('вход в мини-приложение снимает отметку', was != null && blockedAt() == null);
}

// --- Telegram ID чужих не уходит наружу: топ без входа и со входом ---
{
  const anon = (await call('GET', '/api/top?limit=100')).data.players;
  const z = await login(9901, 'Ушедший');
  const mine = (await call('GET', '/api/top?limit=100&kind=tourney', null, z.token)).data.players;
  const own = (await call('GET', '/api/top?limit=100', null, a.token)).data.players;
  check('топ: у чужих только публичный id, свой вошедший видит под своим',
    anon.length > 0 && anon.every((p) => /^p[0-9a-f]{16}$/.test(p.id)) && mine.every((p) => !/^tg/.test(p.id))
      && own.some((p) => p.id === a.player.id) && own.filter((p) => /^tg/.test(p.id)).length === 1,
    JSON.stringify(anon.map((p) => p.id).slice(0, 5)));
  // Своё место вне показанной части: me — место и по два соседа, тем же порядком, что весь топ
  const full = (await call('GET', '/api/top?limit=100', null, a.token)).data.players;
  const at = full.findIndex((p) => p.id === a.player.id);
  const cut = (await call('GET', '/api/top?limit=1', null, a.token)).data;
  const near = cut.me?.around ?? [];
  check('топ: своё место и соседи (публичные id), как в полной таблице',
    cut.me?.rank === at + 1 && near.some((p) => p.id === a.player.id && p.rank === at + 1)
      && near.every((p) => p.id === full[p.rank - 1]?.id) && near.length === Math.min(full.length, at + 3) - Math.max(0, at - 2)
      && near.filter((p) => /^tg/.test(p.id)).length === 1
      && (await call('GET', '/api/top?limit=1')).data.me === undefined,
    JSON.stringify({ at, me: cut.me }));
}
