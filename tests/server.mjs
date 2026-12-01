/**
 * Чистые части сервера рейтинга: подпись Telegram и Эло.
 *
 *   node tests/server.mjs  (без браузера и без сервера; или node tests/run.mjs server)
 *
 * Проверка подписи Telegram (server/lib/telegram.js) и Эло
 * (server/lib/elo.js). Сервер целиком, с базой и HTTP, проверяет
 * tests/api.mjs.
 */
import { verifyInitData, signInitData, displayName } from '../server/lib/telegram.js';
import { eloDelta, settle, MIN_RATING } from '../server/lib/elo.js';
import { eloDelta as clientElo } from '../src/platform/player.js';
import { checker } from './browser.mjs';

const { check, failures } = checker();

const TOKEN = '8870109026:AAtest-token-not-real';
const now = Date.now();
const user = { id: 42, first_name: 'Тест', last_name: 'Телеграмов', username: 'tester' };

// --- подпись ---
const good = await signInitData({
  query_id: 'AAH', user, auth_date: String(Math.floor(now / 1000)), start_param: 'ROOM42',
}, TOKEN);
let v = await verifyInitData(good, TOKEN, { now });
check('правильная подпись принимается', v.ok, v.ok ? '' : v.reason);
check('пользователь и start_param прочитаны', v.ok && v.user.id === 42 && v.startParam === 'ROOM42');

v = await verifyInitData(good, 'другой-токен', { now });
check('чужой токен — подпись не сходится', !v.ok && v.reason === 'подпись не сошлась', v.reason);

const tampered = good.replace('%22id%22%3A42', '%22id%22%3A43');
v = await verifyInitData(tampered, TOKEN, { now });
check('подмена пользователя ловится', !v.ok, v.reason);

const old = await signInitData({ user, auth_date: String(Math.floor(now / 1000) - 2 * 86400) }, TOKEN);
v = await verifyInitData(old, TOKEN, { now });
check('устаревшая подпись отвергается', !v.ok && v.reason === 'подпись устарела', v.reason);

v = await verifyInitData('', TOKEN, { now });
check('пустой initData отвергается', !v.ok);
v = await verifyInitData(good, '', { now });
check('без токена сервер честно говорит, что не настроен', !v.ok && /не настроен/.test(v.reason), v.reason);

check('имя для таблицы — как в Telegram', displayName(user) === 'Тест Телеграмов', displayName(user));
check('без имени — username, без всего — «Игрок N»',
  displayName({ id: 7, username: 'x' }) === 'x' && displayName({ id: 7 }) === 'Игрок 7');

// --- Эло: сервер и клиент считают одинаково ---
let same = true;
for (const a of [100, 800, 1000, 1200, 1500, 2000]) {
  for (const b of [100, 800, 1000, 1200, 1500, 2000]) {
    for (const won of [true, false]) {
      if (eloDelta(a, b, won) !== clientElo(a, b, won)) same = false;
    }
  }
}
check('Эло сервера совпадает с клиентским на сетке значений', same);

const s = settle(1100, 1100);
check('равные: победитель +10, проигравший −10', s.delta === 10 && s.winner === 1110 && s.loser === 1090,
  JSON.stringify(s));
const up = settle(1100, 1300), down = settle(1300, 1100);
check('над сильным на 200 — +15, над слабым — +5 (проигравший сильному теряет меньше)',
  up.delta === 15 && down.delta === 5, `+${up.delta} +${down.delta}`);
const floor = settle(1005, 1000);
check('рейтинг не уходит ниже 1000; loss — сколько проигравший потерял на самом деле', MIN_RATING === 1000 && floor.loser === 1000 && floor.delta >= 1
  && floor.loss === 0 && settle(1000, 1005).loss === 5 && s.loss === 10, JSON.stringify(floor));

console.log(failures.length ? `\nПРОВАЛЕНО: ${failures.length} — ${failures.join(', ')}` : '\nпроверки сервера пройдены');
process.exit(failures.length ? 1 : 0);
