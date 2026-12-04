# Ночь 2026-12-04 — этап 4 «Порядок в коде»

Ветка `night/tidy` (от `claude/funny-edison-j52e5y`, с коммитом 341f62a). Правило этапа —
поведение не меняется: только перенос кода между файлами и удаление того, на что нет ссылок.

| Пункт | Итог | Коммит |
|---|---|---|
| 1. Мёртвый код | сделано: одна функция | 59bc86e |
| 2. tests/api.mjs → tests/api/*.mjs | сделано | 9b4f251 |
| 3. tests/weapons.mjs → tests/weapons/*.mjs | сделано | e0b022d |
| 4. src/weapons/index.js → src/weapons/defs/*.js | сделано | cc34f7d |
| 5. server/duels.mjs → server/duels/*.mjs | **пропущено** | — |
| 6. ARCHITECTURE.md, CLAUDE.md, шапки | сделано | (последний коммит ветки) |

## 1. Мёртвый код

Как искал: все `export (async) function|const|let|class` в src, server, tools, tests, admin;
каждое имя — целым словом с `--no-ignore` (видны en.js и vendor) по src, server, tests,
tools, admin, index.html. Плюс разовый eslint (no-undef, no-unused-vars) по src, server,
tools — чисто: ни одной неиспользуемой переменной или функции внутри файлов.

Удалено:
- `puzzleOpen` (src/platform/puzzles.js) — ни одной ссылки нигде; ушёл и ставший лишним
  импорт `PUZZLE_TRIES` в этом файле. Файл 74 → 68 строк.

Не тронуто (сомнительно — по правилу «сомневаешься — не удаляй»):
- реэкспорты-фасады (`export { … } from` в net/transport.js, net/lobby.js, net/session.js,
  net/protocol.js, net/duel.js, weapons/Weapon.js, ui/theme.js, bot.mjs и др.) — тесты
  берут имена через `await import('/src/net/protocol.js')` и `mod.X`, проверить все пути
  поиском нельзя;
- экспорты, которые используются только внутри своего файла (константы MAX_ACTIVE,
  RIVALS_N, LOADOUT_SIZE и т. п., около ста имён) — это не мёртвый код, а лишнее слово `export`;
  снимать его — правка без пользы.
- методы классов и миксинов — по условию не трогались вовсе.

### Неиспользуемые картинки (не удалены, только список)

Сверка: каждое имя файла из assets/ (кроме raw/) против src, index.html, manifest,
server, env.js; динамические имена (`hand_${id}`, `shot_${id}`, `ui_league_${l}`,
`medal_${m.medal}`) — против `IMAGES` из src/core/assets.js и списков MEDAL_LOOK/лиг.

- `assets/items/hand_banana.png`, `assets/items/shot_banana.png` — banana в IMAGES
  перенаправлен на `hand_bouncer.png`/`shot_bouncer.png` (src/core/assets.js:91–92);
- `assets/items/hand_fist.png`, `assets/items/hand_point.png` — «про запас»
  (tools/build_items.py их режет, игра не грузит);
- `assets/crate_util.png` — пишет tools/build_assets.py, в игре ссылок нет.

## 2. tests/api.mjs → tests/api/*.mjs

`tests/api.mjs` (1686 строк) стал входом на 21 строку: грузит части по очереди
(`for (const part of PARTS) await import(…)`) в одном процессе, затем `finish()`.
Части делят один сервер, базу и поддельный Telegram — поздние опираются на игроков из
core.mjs, поэтому порядок прежний. tests/run.mjs не менялся, набор по-прежнему `api`.

| Файл | Строк | Что |
|---|---|---|
| api/env.mjs | 94 | поддельный Telegram, сервер на базе в памяти, часы (`clock`, `setClock`), call/hook/calls/signed/login, check, `finish()` |
| api/core.mjs | 154 | вход, дуэль на рейтинг, турнир, звёзды, команды бота; экспорт игроков a–d и realId |
| api/stats-shop.mjs | 133 | статистика, напоминания, магазин и подарки |
| api/daily.mjs | 102 | «Башня дня», «Задачи дня» |
| api/site-admin.mjs | 150 | вход с сайта, топ-10, админка |
| api/extras.mjs | 94 | инлайн-карточка, турнир недели, промокоды, сторис |
| api/friends.mjs | 125 | друзья |
| api/duels.mjs | 352 | дуэли по переписке |
| api/groups.mjs | 162 | группы |
| api/ops.mjs | 76 | клип WebM→MP4, журнал запусков, мониторинг |
| api/simbots.mjs | 113 | игроки-боты |
| api/seasons.mjs | 134 | сезоны, лиги, лента |
| api/web.mjs | 108 | сайт, заблокировавшие бота, приватность Telegram ID |

Единственная правка текста проверок: `clock = X` → `setClock(X)` и `clock += X` →
`setClock(clock + X)` (импортированную переменную присвоить нельзя); чтение `clock` —
живая привязка, как раньше. Относительные `await import('../server/…')` внутри частей
стали `../../server/…`. Тела проверок сверены построчно с исходником (difflib: отличия —
только пустые строки на стыках и строки с часами). eslint no-undef и no-import-assign по
частям — чисто.

Неизменность: `node tests/run.mjs api -v` до — 178 строк `ok`, после — 178, список имён
проверок совпадает построчно (diff пуст), итог «проверки сервера пройдены».

## 3. tests/weapons.mjs → tests/weapons/*.mjs

Вход `tests/weapons.mjs` (1060 → 27 строк) грузит части по очереди в одном процессе и
одном браузере. Резал по границам блоков `{ … }` верхнего уровня, содержимое
`page.evaluate` не дробилось.

| Файл | Строк | Что |
|---|---|---|
| weapons/env.mjs | 177 | браузер, первая страница (хотсит, без ветра), стенд shoot/settle/nextSpot, URL, errors, check, `finish()` |
| weapons/basic.mjs | 131 | взрывное, стрелковое, ближний бой, снаряжение, мина |
| weapons/targeted.mjs | 80 | оружие с целью |
| weapons/mechanics.mjs | 150 | свои механики стволов |
| weapons/compat5.mjs | 277 | оружие COMPAT 5 и запись хода (своя страница) |
| weapons/tower.mjs | 277 | оружие башни и эмодзи-предметы (своя страница) |

Подводный камень, пойманный при переносе: `URL` в env.mjs заслоняет глобальный класс
`URL`, поэтому no-undef не видит, если часть его не импортировала (молча получила бы
класс). compat5.mjs и tower.mjs импортируют `URL` явно; камень записан в шапке env.mjs.

Неизменность: `node tests/run.mjs weapons -v` до — 68 строк `ok`, после — 68, список
совпадает построчно, «проверки оружия пройдены». Тела сверены построчно с исходником.

## 4. src/weapons/index.js → src/weapons/defs/*.js

| Файл | Строк | Что |
|---|---|---|
| weapons/index.js | 815 → 76 | шапка, `WEAPONS = [...CLASSIC, ...TOWER, ...EXTRA, ...COMPAT5]`, WEAPONS_BY_ID, реэкспорт подснарядов, WEAPON_RARITY |
| defs/subshots.js | 111 | BOMBLET, SPLITLET, AIR_MISSILE, BEE, MAGNET_ZAP, MAGNET_FIELD, STATUE, NO_BLAST |
| defs/classic.js | 278 | оружие 0–12 |
| defs/tower.js | 96 | 13–17 |
| defs/extra.js | 155 | 18–24 |
| defs/compat5.js | 175 | 25–32 (сюда, в конец, — новое оружие) |

Описания перенесены скриптом по номерам строк без единой правки текста. Общие объекты
(MAGNET_ZAP у магнита и его поля, NO_BLAST у пяти стволов, подснаряды) живут в одном
модуле и импортируются — остаются одним объектом.

Неизменность: до переноса выгружен эталон (scratchpad, `dump_weapons.mjs`): список
экспортов index.js; для каждого экспорта и каждого оружия по порядку — id и
`JSON.stringify` всех не-функций рекурсивно (вложенные bombletWeapon/fieldWeapon/
missileWeapon/split…), класс каждого объекта, имена методов его прототипа и метки общих
ссылок (один объект в двух местах — `$ref` на ту же метку); WEAPONS_BY_ID как id → индекс.
После — то же: `cmp` — побайтно совпадает. Сборка
`OUT_DIR=<scratchpad>/night-tidy/dist node tools/build.mjs` — «код склеен в game.js».

Не тронуто: комментарий в src/config.js:98 («weapon.retreat в weapons/index.js») — файл
в запретном списке; README.md:533/555 и tools/i18n_strings.json (выход i18n_extract.py)
всё ещё называют src/weapons/index.js — правка README не входила в пункт.

## 5. server/duels.mjs — пропущено

Почти вся логика (778 строк) живёт в замыкании `createDuels` на `db`, `q`, `players`,
`now`, `notify`. Чисто выносятся только пять однострочников (moverOf, otherOf, isInvite,
parse, turnMsFor) — около десяти строк; проверка хода в `record` переплетена с `view`,
`q.turn` и транзакцией, её вынос — уже переделка, а не перенос. По условию «мало что
выносится чисто — пропусти».

## 6. Документация

- docs/ARCHITECTURE.md: строка про weapons/defs/*.js, абзац про части наборов api/weapons.
- CLAUDE.md: в таблице «Где что менять» у «Новое оружие» — путь defs/compat5.js.
- Шапки у всех новых файлов (назначение, экспорты, кто вызывает, подводные камни);
  шапка src/weapons/index.js — где теперь описания и куда дописывать новое.

## Тесты

Все под замком `flock …/browser-tests.lock node tests/run.mjs <набор>`, по одному:
- после п.1 — `smoke`: пройден;
- п.2 — `api` (`-v`, до и после): пройден, 178/178;
- п.3 — `weapons` (`-v`, до и после): пройден, 68/68;
- п.4 — `weapons`: пройден; `duel`: «партии сходятся», пройден;
- `node --check` и eslint (no-undef, no-import-assign) по всем новым и изменённым файлам — чисто.
Перезапусков не понадобилось.
