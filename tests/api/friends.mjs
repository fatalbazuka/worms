/**
 * Набор api, часть «friends» (tests/api.mjs грузит части по очереди в одном процессе,
 * на одном сервере и одной базе — порядок важен: части опираются на состояние от прежних).
 * Друзья: кого позвал, кто позвал, «обогнал» раз в день.
 */
import { createServer } from 'node:http';
import { openDb } from '../../server/db.mjs';
import { createApp } from '../../server/index.mjs';
import { signInitData } from '../../server/lib/telegram.js';
import { check, fakeTg, BOT, clock, setClock, mediaDir, callAt, calls } from './env.mjs';

// --- друзья: кого позвал, кто позвал, с кем доиграл бой на рейтинг; «обогнал» раз в день ---
{
  // Свой сервер: здесь много боёв подряд, а лимит записи — на адрес в минуту
  const fdb = openDb(':memory:');
  const fapp = createApp({
    db: fdb, botToken: BOT, mediaDir, publicUrl: 'https://example.test/worms',
    telegramApiBase: `http://127.0.0.1:${fakeTg.address().port}`, now: () => clock,
    log: { warn() {}, log() {}, error: console.error },
  });
  const fsrv = createServer(fapp);
  await new Promise((res) => fsrv.listen(0, '127.0.0.1', res));
  const at = `http://127.0.0.1:${fsrv.address().port}`;
  const call = (method, path, body, token, headers = {}) => callAt(method, path, body, token, headers, at);
  const hook = (update) => callAt('POST', '/api/bot/webhook', update, null, { 'x-telegram-bot-api-secret-token': fapp.webhookSecret }, at);
  const login = async (id, first_name, extra = {}) => {
    const r = await call('POST', '/api/telegram', { initData: await signInitData({
      query_id: 'q', user: { id, first_name }, auth_date: String(Math.floor(clock / 1000)), ...extra,
    }, BOT) });
    return { token: r.data?.token, player: r.data?.player };
  };
  const db = fdb;
  // Друзья и знакомые в списке — под публичным id, сам игрок — под своим
  const realId = (x) => fapp.players.resolve(x)?.id ?? null;
  const realNow = clock;
  setClock(Date.UTC(2026, 10, 20, 10, 0));            // 20 ноября, 13:00 МСК — днём бот пишет
  const host = await login(6001, 'Хозяин');
  const guest = await login(6002, 'Гость', { start_param: 'ref_6001' });
  const foe = await login(6003, 'Соперник'), spat = await login(6004, 'Спорщик'), far = await login(6005, 'Чужой');
  const duel = async (w, l, room) => {
    await call('POST', '/api/result', { room, seed: 1, opponent: l.player.id, won: true }, w.token);
    return call('POST', '/api/result', { room, seed: 1, opponent: w.player.id, won: false }, l.token);
  };
  await duel(host, foe, 'FRND01');
  // Спорный бой (оба «победили») друзьями не делает; бой соперника с чужим — не мой друг
  await call('POST', '/api/result', { room: 'FRND02', seed: 1, opponent: spat.player.id, won: true }, host.token);
  await call('POST', '/api/result', { room: 'FRND02', seed: 1, opponent: host.player.id, won: true }, spat.token);
  // Гость повыше: победа соперника над чужим не должна «обогнать» гостя раньше проверки ниже
  db.prepare('update player set rating = 1100 where id = ?').run(guest.player.id);
  await duel(foe, far, 'FRND03');
  const mine = (await call('GET', '/api/friends', null, host.token)).data;
  const ids = mine.friends.map((f) => realId(f.id));
  const ratings = mine.friends.map((f) => f.rating);
  check('друзья: позванный и соперник по бою на рейтинг, сам игрок с местом; спорный бой и друг друга — нет',
    ids.length === 3 && ids.includes(guest.player.id) && ids.includes(foe.player.id) && ids.includes(host.player.id)
      && !ids.includes(spat.player.id) && !ids.includes(far.player.id)
      && ratings.every((x, i) => !i || ratings[i - 1] >= x) && mine.place >= 1 && mine.friends.find((f) => f.me)?.place === mine.place
      && mine.total === 3 && mine.friends.every((f) => f.skin && f.place && f.seenAt), JSON.stringify(mine));
  const theirs = (await call('GET', '/api/friends', null, guest.token)).data.friends.map((f) => realId(f.id));
  check('друзья взаимны: позвавший — друг позванного', theirs.length === 2 && theirs.includes(host.player.id));

  // Гость выше хозяина; хозяин выигрывает — и обгоняет его
  const setRating = (id, rating) => db.prepare('update player set rating = ?, wins = max(wins, 1) where id = ?').run(rating, id);
  const overtakes = () => calls('sendMessage').filter((c) => c.params.chat_id === 6002 && /обогнал/.test(c.params.text));
  const round = async (room) => {
    setRating(host.player.id, 1000); setRating(guest.player.id, 1005); setRating(foe.player.id, 1000);
    await duel(host, foe, room);
    await new Promise((res) => setTimeout(res, 150));
  };
  await round('OVER01');
  const first = overtakes();
  check('обогнал друга — другу сообщение с кнопкой в топ друзей; соперник по бою такого не получает',
    first.length === 1 && first[0].params.reply_markup.inline_keyboard[0][0].web_app.url.endsWith('?top=friends')
      && !calls('sendMessage').some((c) => c.params.chat_id === 6003 && /обогнал/.test(c.params.text)), JSON.stringify(first[0]?.params));
  await round('OVER02');
  check('та же пара в тот же день — второго сообщения нет', overtakes().length === 1);
  setClock(clock + 86400_000);
  await round('OVER03');
  check('на следующий день — снова можно', overtakes().length === 2);
  await hook({ message: { from: { id: 6002, first_name: 'Гость' }, chat: { id: 6002, type: 'private' }, text: '/mute' } });
  setClock(clock + 86400_000);
  await round('OVER04');
  check('после /mute «обогнал» не приходит', overtakes().length === 2);
  await hook({ message: { from: { id: 6002, first_name: 'Гость' }, chat: { id: 6002, type: 'private' }, text: '/unmute' } });

  // Вызов другу через бота: только другу и не чаще раза в 10 минут
  // Знакомые: друзья друзей — Гостю виден Соперник (он сыграл с Хозяином), через кого — тоже
  {
    const fr = (await call('GET', '/api/friends', null, guest.token)).data;
    const k = fr.known?.find((x) => x.id === foe.player.publicId);
    check('знакомые: друг твоего друга виден с пометкой, через кого; сам друг и ты — не в знакомых',
      Boolean(k) && k.via === 'Хозяин' && !fr.known.some((x) => [host.player.id, guest.player.id].includes(realId(x.id))),
      JSON.stringify(fr.known?.map((x) => [x.name, x.via])));
  }
  // Друга зовут по публичному id из списка; повтор — по прежнему tg-id (выкаченный клиент)
  const sentBefore = calls('sendMessage').length;
  let ch = await call('POST', '/api/friends/challenge', { id: guest.player.publicId, room: 'ZWFR12' }, host.token);
  // Сообщение бот шлёт фоном — под нагрузкой оно уходит чуть позже ответа
  // и вперемешку с чужими, отправленными без ожидания: ищем своё, а не последнее
  const called = () => calls('sendMessage').slice(sentBefore)
    .find((c) => c.params.reply_markup?.inline_keyboard?.[0]?.[0]?.web_app?.url?.endsWith('?room=ZWFR12'))?.params;
  for (let i = 0; i < 40 && !called(); i++) await new Promise((r) => setTimeout(r, 25));
  check('«Вызвать»: бот пишет другу, кнопка — сразу в комнату башни',
    ch.data?.sent === true && called()?.chat_id === 6002, JSON.stringify(ch.data));
  const again = await call('POST', '/api/friends/challenge', { id: guest.player.id, room: 'ZWFR13' }, host.token);
  const stranger = await call('POST', '/api/friends/challenge', { id: far.player.id, room: 'ZWFR14' }, host.token);
  check('«Вызвать»: повтор сразу — нет (игра позовёт карточкой), не другу — отказ',
    again.data?.sent === false && again.data.reason === 'limit' && stranger.status === 403, `${JSON.stringify(again.data)} ${stranger.status}`);

  // Друг открыл вызов, когда позвавшего уже нет: бот пишет позвавшему «заходи»
  const knock = await call('POST', '/api/room/knock', { room: 'ZWFR12' }, guest.token);
  // Последнее сообщение Хозяину (рядом могут лететь чужие, отправленные без ожидания)
  const kn = calls('sendMessage').filter((c) => c.params.chat_id === 6001).at(-1)?.params;
  check('друг ждёт в комнате вызова — позвавшему сообщение с кнопкой в ту же комнату',
    knock.data?.sent === true && knock.data.owner === 'Хозяин' && kn?.chat_id === 6001
      && kn.reply_markup.inline_keyboard[0][0].web_app.url.endsWith('?room=ZWFR12'), JSON.stringify(knock.data));
  const knock2 = await call('POST', '/api/room/knock', { room: 'ZWFR12' }, guest.token);
  const own = await call('POST', '/api/room/knock', { room: 'ZWFR12' }, host.token);
  const unknown = await call('POST', '/api/room/knock', { room: 'ZWNOPE' }, guest.token);
  check('«заходи»: не чаще раза в 10 минут, себе не пишем, чужую комнату не знаем',
    knock2.data?.sent === false && knock2.data.reason === 'limit' && own.data?.reason === 'own'
      && unknown.data?.reason === 'unknown', `${JSON.stringify(knock2.data)} ${JSON.stringify(own.data)} ${JSON.stringify(unknown.data)}`);
  setClock(realNow);
  fsrv.close();
  fdb.close();
}
