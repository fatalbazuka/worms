/**
 * Набор api, часть «site-admin» (tests/api.mjs грузит части по очереди в одном процессе,
 * на одном сервере и одной базе — порядок важен: части опираются на состояние от прежних).
 * Вход с сайта по логину от админа, топ-10 лестницей, админка.
 */
import { check, ADMIN, db, base, call, hook, calls, signed, login } from './env.mjs';
import { realId } from './core.mjs';

// --- вход с сайта: админ выдаёт логин и пароль, это тот же аккаунт ---
{
  const tgUser = await login(71, 'Сайтовый');
  // Игрок узнаёт свой id
  await hook({ message: { from: { id: 71 }, chat: { id: 71, type: 'private' }, text: '/id' } });
  const idMsg = calls('sendMessage').at(-1)?.params.text ?? '';
  // Не админ выдать вход не может
  await hook({ message: { from: { id: 71 }, chat: { id: 71, type: 'private' }, text: '/web 71 hacker' } });
  const denied = calls('sendMessage').at(-1)?.params.text ?? '';
  await hook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/web 71 Site.User' } });
  const issued = calls('sendMessage').at(-1)?.params.text ?? '';
  const pass = /пароль: (\S+)/.exec(issued)?.[1];
  check('/id и /web: админ выдаёт логин и пароль к аккаунту Telegram',
    /71/.test(idMsg) && !/пароль/.test(denied) && /логин: site\.user/.test(issued) && pass?.length === 8, issued.split('\n')[0]);
  const bad = await call('POST', '/api/login', { login: 'site.user', password: 'wrong-pass' });
  const ok = await call('POST', '/api/login', { login: 'Site.User', password: pass });
  check('вход с сайта: неверный пароль — отказ, верный — тот же аккаунт',
    bad.status === 401 && ok.status === 200 && ok.data.player.id === 'tg71' && ok.data.player.id === tgUser.player.id,
    `${bad.status} ${ok.status} ${ok.data?.player?.id}`);
  // Прогресс: из Telegram записали — с сайта прочли
  const saved = await call('PUT', '/api/save', { key: 'worms.skins.v1', value: JSON.stringify({ owned: ['classic', 'devil'] }) }, tgUser.token);
  const read = await call('GET', '/api/save', null, ok.data.token);
  const junk = await call('PUT', '/api/save', { key: 'worms.player.v1', value: '{}' }, ok.data.token);
  check('прогресс на сервере: записано в Telegram — видно с сайта; чужие ключи — отказ',
    saved.status === 200 && JSON.parse(read.data.items['worms.skins.v1']).owned.includes('devil') && junk.status === 400,
    JSON.stringify(read.data?.items));
  // Повторная выдача меняет пароль: старый больше не подходит
  await hook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/web 71 site.user' } });
  const old = await call('POST', '/api/login', { login: 'site.user', password: pass });
  check('повторная выдача — новый пароль, старый не подходит', old.status === 401);
}

// --- топ-10 лестницей: у каждого — надетый скин из его прогресса ---
{
  const a = await login(81, 'Нинзя'), b = await login(82, 'Битый');
  db.prepare('update player set wins = 5, rating = 3001 where id = ?').run(a.player.id);
  db.prepare('update player set wins = 4, rating = 3000 where id = ?').run(b.player.id);
  await call('PUT', '/api/save', { key: 'worms.skins.v1', value: JSON.stringify({ owned: ['classic', 'ninja'], equipped: 'ninja' }) }, a.token);
  await call('PUT', '/api/save', { key: 'worms.skins.v1', value: '{битый' }, b.token);
  const top = await call('GET', '/api/top?limit=10');
  // Без входа в топе все под публичным id: Telegram ID не виден
  const ra = top.data.players.find((r) => r.id === a.player.publicId), rb = top.data.players.find((r) => r.id === b.player.publicId);
  check('топ отдаёт надетый скин; битая копия — обычный смайлик, топ не падает',
    top.status === 200 && ra?.skin === 'ninja' && rb?.skin === 'classic', JSON.stringify({ ra: ra?.skin, rb: rb?.skin }));
}

// --- админка: вход по ссылке из бота, сводка, игрок, подарок, бан, рассылка, копия базы ---
{
  const victim = await login(91, 'Игрок91');
  db.prepare('update player set wins = 3, rating = 3500 where id = ?').run(victim.player.id);
  // Не админу /admin ссылки не даёт, админу — даёт одноразовую
  await hook({ message: { from: { id: 91 }, chat: { id: 91, type: 'private' }, text: '/admin' } });
  const noLink = calls('sendMessage').at(-1)?.params.text ?? '';
  await hook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/admin' } });
  const linkMsg = calls('sendMessage').at(-1)?.params.text ?? '';
  const key = /admin\/\?key=([\w-]+)/.exec(linkMsg)?.[1];
  const enter = await call('POST', '/api/admin/enter', { key });
  const reuse = await call('POST', '/api/admin/enter', { key });
  const T = enter.data.token;
  const notAdmin = await call('GET', '/api/admin/overview', null, victim.token);
  check('админка: ссылка из /admin только админу, одноразовая; не админа не пускает',
    !/key=/.test(noLink) && Boolean(key) && enter.status === 200 && reuse.status === 401 && notAdmin.status === 403,
    `${enter.status} ${reuse.status} ${notAdmin.status}`);
  const ov = await call('GET', '/api/admin/overview', null, T);
  check('админка: сводка — 14 дней, возврат, воронка, всего игроков',
    ov.status === 200 && ov.data.series.length === 14 && ov.data.retention.d1 && ov.data.funnel.steps.length > 0 && ov.data.totals.players > 0,
    JSON.stringify(ov.data?.totals));
  const found = await call('GET', '/api/admin/players?q=91', null, T);
  const card = await call('GET', `/api/admin/player?id=${victim.player.id}`, null, T);
  check('админка: поиск по Telegram ID и карточка игрока без хэша пароля',
    found.data.players.some((p) => p.id === victim.player.id) && card.data.player.id === victim.player.id
      && !('pass_hash' in card.data.player) && Array.isArray(card.data.duels),
    JSON.stringify(found.data.players.map((p) => p.id)));
  // Подарок: монеты, коробка, скин — придут в owned, игроку — сообщение в бот
  const before = (await call('GET', '/api/shop', null, victim.token)).data.owned;
  const gift = await call('POST', '/api/admin/gift', { id: victim.player.id, coins: 500, boxes: 2, skin: 'king', notify: true }, T);
  const after = (await call('GET', '/api/shop', null, victim.token)).data.owned;
  const giftMsg = calls('sendMessage').at(-1)?.params;
  const bad = await call('POST', '/api/admin/gift', { id: victim.player.id, skin: 'нет-такого' }, T);
  check('админка: подарок монет, коробок и скина ложится в owned, игроку пишет бот; пустой — отказ',
    gift.status === 200 && after.coins === before.coins + 500 && after.boxes === before.boxes + 2 && after.skins.includes('king')
      && giftMsg?.chat_id === 91 && /подарок/.test(giftMsg?.text ?? '') && bad.status === 400,
    JSON.stringify({ before, after }));
  // Бан: игра не пускает, из топа пропадает; админа забанить нельзя; разбан возвращает
  const topBefore = (await call('GET', '/api/top?limit=50')).data.players.some((p) => realId(p.id) === victim.player.id);
  await call('POST', '/api/admin/ban', { id: victim.player.id, ban: true }, T);
  const blocked = await call('GET', '/api/me', null, victim.token);
  const topBanned = (await call('GET', '/api/top?limit=50')).data.players.some((p) => realId(p.id) === victim.player.id);
  const relogin = await call('POST', '/api/telegram', { initData: await signed({ id: 91, first_name: 'Игрок91' }) });
  const selfBan = await call('POST', '/api/admin/ban', { id: `tg${ADMIN}`, ban: true }, T);
  await call('POST', '/api/admin/ban', { id: victim.player.id, ban: false }, T);
  const back = await call('GET', '/api/me', null, victim.token);
  check('админка: бан — вход закрыт и в топе нет; админа не банят; разбан возвращает',
    topBefore && blocked.status === 403 && !topBanned && relogin.status === 403 && selfBan.status === 409 && back.status === 200,
    `${blocked.status} ${relogin.status} ${selfBan.status} ${back.status}`);
  // Турнир из админки
  const tour = await call('POST', '/api/admin/tours', { name: 'Админский', size: 8 }, T);
  const tours = await call('GET', '/api/admin/tours', null, T);
  const cancel = await call('POST', '/api/admin/tours/cancel', { id: tour.data.tournament?.id }, T);
  check('админка: турнир создаётся и отменяется',
    tour.status === 200 && tours.data.items.some((t) => t.name === 'Админский') && cancel.status === 200, `${tour.status} ${cancel.status}`);
  // Рассылка: сначала превью, потом отправка всем с Telegram, кроме отписавшихся
  const sentBefore = calls('sendMessage').length;
  const prev = await call('POST', '/api/admin/broadcast', { text: 'Турнир в 20:00!' }, T);
  const noSend = calls('sendMessage').length === sentBefore;
  const go = await call('POST', '/api/admin/broadcast', { text: 'Турнир в 20:00!', confirm: true }, T);
  let status = null;
  for (let i = 0; i < 100 && !status?.items?.[0]?.done_at; i++) {
    await new Promise((r) => setTimeout(r, 50));
    status = (await call('GET', '/api/admin/broadcast', null, T)).data;
  }
  const delivered = calls('sendMessage').slice(sentBefore).filter((c) => c.params.text === 'Турнир в 20:00!').length;
  check('админка: рассылка — превью ничего не шлёт, отправка доходит до всех',
    prev.data.preview && prev.data.audience > 0 && noSend && go.status === 200 && delivered === go.data.total
      && status.items[0].sent === go.data.total, `превью ${prev.data.audience}, ушло ${delivered} из ${go.data.total}`);
  // Аккаунт только для сайта: из админки со своим паролем и из бота с придуманным
  const acc = await call('POST', '/api/admin/accounts', { login: 'EXS', name: 'Экс', password: 'exs123' }, T);
  const dup = await call('POST', '/api/admin/accounts', { login: 'exs', password: 'other1' }, T);
  const short = await call('POST', '/api/admin/accounts', { login: 'exs2', password: '123' }, T);
  const web = await call('POST', '/api/login', { login: 'exs', password: 'exs123' });
  const webMe = await call('GET', '/api/me', null, web.data.token);
  check('аккаунт для сайта: создаётся со своим паролем, вход работает, без Telegram; занятый логин и короткий пароль — отказ',
    acc.status === 200 && acc.data.password === null && web.status === 200 && /^u[0-9a-f]+$/.test(webMe.data.player.id)
      && webMe.data.player.name === 'Экс' && dup.status === 409 && short.status === 409,
    JSON.stringify({ acc: acc.data, me: webMe.data?.player?.id, dup: dup.status, short: short.status }));
  await hook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/newweb vasya Вася' } });
  const nw = calls('sendMessage').at(-1)?.params.text ?? '';
  const nwPass = /пароль: (\S+)/.exec(nw)?.[1];
  const nwLogin = await call('POST', '/api/login', { login: 'vasya', password: nwPass });
  const reset = await call('POST', '/api/admin/password', { id: webMe.data.player.id }, T);
  const oldPass = await call('POST', '/api/login', { login: 'exs', password: 'exs123' });
  const newPass = await call('POST', '/api/login', { login: 'exs', password: reset.data.password });
  check('/newweb в боте придумывает пароль; «новый пароль» в админке — старый больше не подходит',
    /логин: vasya/.test(nw) && nwLogin.status === 200 && reset.status === 200 && oldPass.status === 401 && newPass.status === 200,
    `${nwLogin.status} ${oldPass.status} ${newPass.status}`);
  // Копия базы — файл SQLite
  const res = await fetch(`${base}/api/admin/backup`, { headers: { authorization: `Bearer ${T}` } });
  const buf = Buffer.from(await res.arrayBuffer());
  const noAuth = await fetch(`${base}/api/admin/backup`);
  check('админка: копия базы скачивается файлом SQLite, без входа — нет',
    res.status === 200 && buf.subarray(0, 15).toString() === 'SQLite format 3' && noAuth.status === 401, `${res.status} ${buf.length} байт`);
}
