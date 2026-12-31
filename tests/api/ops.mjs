/**
 * Набор api, часть «ops» (tests/api.mjs грузит части по очереди в одном процессе,
 * на одном сервере и одной базе — порядок важен: части опираются на состояние от прежних).
 * Клип WebM → MP4, журнал запусков, мониторинг ошибок и жалоб.
 */
import { check, ADMIN, mediaDir, app, base, call, hook, calls, signed } from './env.mjs';

// Клип из Android приходит WebM — сервер с ffmpeg отдаёт MP4 (Telegram берёт в сторис только его)
{
  const { spawnSync } = await import('node:child_process');
  const { readFileSync } = await import('node:fs');
  const src = `${mediaDir}/in.webm`;
  const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=15', '-t', '0.6', '-c:v', 'libvpx', src]);
  if (made.status === 0) {
    const T = (await call('POST', '/api/telegram', { initData: await signed({ id: 4243, first_name: 'Клип' }) })).data?.token;
    const up = await fetch(`${base}/api/media`, { method: 'POST', headers: { authorization: `Bearer ${T}`, 'content-type': 'video/webm' }, body: readFileSync(src) });
    const r = await up.json();
    const got = await fetch(`${base}${r.path}?dl=1`);
    check('клип: WebM перекодирован в MP4 и отдаётся на скачивание',
      r.ext === 'mp4' && got.status === 200 && got.headers.get('content-type') === 'video/mp4'
        && /attachment/.test(got.headers.get('content-disposition')), JSON.stringify(r));
  }
}

// --- журнал запусков: без входа, мусор отброшен, сводка только админу ---
{
  const post = (b) => fetch(`${base}/api/boot`, { method: 'POST', body: JSON.stringify(b) }).then((r) => r.json());
  const ok = await post({ boot: 'b1', outcome: 'ok', stage: 'menu', ms: 2100, platform: 'ios',
    stages: { html: 5, tg_sdk: 400, phaser: 900, modules: 1500, tg_ready: 1510, menu: 2100 } });
  await post({ boot: 'b2', outcome: 'stuck', stage: 'phaser', ms: 15000, platform: 'ios' });
  await post({ boot: 'b2', outcome: 'closed', stage: 'phaser', ms: 21000, platform: 'ios',
    error: 'load module(+imports) https://x/src/main.js' });
  await post({ boot: 'b3', outcome: 'stuck', stage: 'save', ms: 15000, platform: 'android' });
  await post({ boot: 'b3', outcome: 'ok', stage: 'menu', ms: 17000, platform: 'android', stages: { menu: 17000 } });
  const junk = await post({ outcome: 'взлом', stage: 'x' });
  check('журнал запусков: отчёт принят без входа, мусор отброшен', ok.ok === true && junk.ok === false);
  const rep = app.bootlog.report(24);
  check('журнал запусков: сводка — открылись, застряли, ошибки',
    /Запуски за 24 ч: 3/.test(rep) && /открылись: 2/.test(rep) && /дольше 15 с: 1/.test(rep)
      && /closed после «phaser»: 1/.test(rep) && /src\/main\.js/.test(rep), rep);
  await hook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/boot' } });
  check('/boot у админа', /Запуски за 24 ч/.test(calls('sendMessage').at(-1)?.params.text ?? ''));
  await hook({ message: { from: { id: 3 }, chat: { id: 3, type: 'private' }, text: '/boot' } });
  check('/boot не админу не показывается', !/Запуски/.test(calls('sendMessage').at(-1)?.params.text ?? ''));
}

// --- мониторинг: ошибка игры и рассинхрон без входа, жалоба — сразу админу, /errors — сводка ---
{
  const postR = (path, b, t) => fetch(`${base}/api${path}`, { method: 'POST',
    headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify(b) });
  const T = (await call('POST', '/api/telegram', { initData: await signed({ id: 4301, first_name: 'Тестер' }) })).data?.token;
  const e1 = await (await postR('/report', { kind: 'error', message: 'TypeError: x is undefined @ src/a.js:10:5', version: 'abc12345', screen: 'бой duel · ход 3' }, T)).json();
  await postR('/report', { kind: 'error', message: 'TypeError: x is undefined @ src/a.js:11:7', version: 'abc12345' });
  const junk = await (await postR('/report', { kind: 'hack', message: 'x' })).json();
  await postR('/report', { kind: 'desync', message: 'дуэль: состояние разошлось', detail: { duel: 5, turn: 7 } }, T);
  const before = calls('sendMessage').length;
  const bug = await postR('/bug', { text: 'пропал мой ход в дуэли', version: 'abc12345', screen: 'меню showDuels' }, T);
  const empty = await postR('/bug', { text: ' ' }, T);
  const toAdmin = calls('sendMessage').slice(before).filter((m) => m.params.chat_id === ADMIN).map((m) => m.params.text).join(' | ');
  await hook({ message: { from: { id: 4301 }, chat: { id: 4301, type: 'private' }, text: '/bug кнопка не нажимается' } });
  const thanks = calls('sendMessage').at(-1)?.params.text ?? '';
  await hook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/errors' } });
  const sum = calls('sendMessage').at(-1)?.params.text ?? '';
  check('мониторинг: ошибки склеиваются, мусор отброшен, жалоба сразу админу с экраном и ошибками, /bug, /errors',
    e1.ok === true && junk.ok === false && bug.status === 200 && empty.status === 400
      && /Жалоба от Тестер/.test(toAdmin) && /пропал мой ход/.test(toAdmin) && /меню showDuels/.test(toAdmin) && /x is undefined/.test(toAdmin)
      && /Спасибо/.test(thanks) && /2× \(1 игр\.\) TypeError/.test(sum) && /Рассинхрон/.test(sum) && /жалоб 2/.test(sum),
    `${toAdmin.slice(0, 200)} || ${sum.slice(0, 300)}`);
  // Ошибка сервера: админу одно сообщение, а не по штуке на ошибку
  const b2 = calls('sendMessage').length;
  app.reports.serverError('GET /api/x', new Error('boom'));
  app.reports.serverError('GET /api/x', new Error('boom'));
  await new Promise((res) => setTimeout(res, 300));        // сообщение уходит в Telegram без ожидания
  const alerts = calls('sendMessage').slice(b2).filter((m) => /Ошибки сервера/.test(m.params.text));
  check('ошибки сервера: админу одно оповещение на пачку', alerts.length === 1, String(alerts.length));
}

// --- журнал боёв: запись с устройства, повтор не двоит, чужую не переписать, файл — только админу ---
{
  const { gunzipSync } = await import('node:zlib');
  const rec = (extra = {}) => ({ v: 1, id: 'abcdef123456', mode: 'quick', me: 0, teams: [{ c: 'me' }, { c: 'bot' }], end: 'closed',
    turns: [{ n: 1, t: 0, s: ['bazooka'], h: [['bazooka', 0, 1, 40, 'hit']] }], ...extra });
  // Прямо в модуль, не по HTTP: лимит записи (120 в минуту с адреса) у набора общий, и он уже на пределе
  const put = (r, who) => app.battles.record(r, who);
  put(rec(), 'tg4301');
  put(rec({ end: 'over', win: 0 }), 'tg4301');
  put(rec({ end: 'over', win: 1 }), 'tg4302');
  const junk = put(rec({ id: 'junk12345678', mode: 'hack' }), 'tg4301');
  const guest = put(rec({ id: 'guest1234567' }), null);
  const rows = app.battles.file(1);
  const list = gunzipSync(rows.data).toString().split('\n').map((l) => JSON.parse(l));
  const mine = list.filter((r) => r.id === 'abcdef123456');
  const duels = list.filter((r) => r.mode === 'duel');
  check('журнал боёв: повтор обновляет запись, чужой её не меняет, гость пишет, мусор отброшен',
    mine.length === 1 && mine[0].end === 'over' && mine[0].win === 0 && list.some((r) => r.id === 'guest1234567' && r.p === null)
      && guest && junk === false, JSON.stringify({ mine, junk }));
  check('журнал боёв: без имён и id игроков, дуэли — из истории ходов',
    !/Тестер|tg4301/.test(JSON.stringify(list)) && duels.length > 0 && duels.every((d) => d.teams.length === 2 && Array.isArray(d.turns)), `дуэлей ${duels.length}`);
  await hook({ message: { from: { id: ADMIN }, chat: { id: ADMIN, type: 'private' }, text: '/battles 1' } });
  const sent = calls('sendDocument').length;
  await hook({ message: { from: { id: 4302 }, chat: { id: 4302, type: 'private' }, text: '/battles 1' } });
  check('/battles: файл — админу, не админу — нет', sent === 1 && calls('sendDocument').length === 1
    && calls('sendDocument')[0].params.form.includes('battles-'));
}
