# CLAUDE.md — путеводитель для модели

«Smiles» — пошаговая артиллерия в духе Worms: Telegram Mini App (бот @Fatalgame) и сайт.
Клиент — Phaser 3 **без встроенной физики** (интегратор и коллизии свои), ES-модули без
сборщика. Сервер — Node ≥ 22.13 + `node:sqlite`, без npm-зависимостей.
Прод: https://fatalbazuka.ru/worms, сервер `/opt/worms`, Docker Compose (`web` nginx + `api` + `caddy`).

Карта модулей — [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Игровые правила и подробности
механик — README.md. Развёртывание — DEPLOY.md.

## Команды
| Что | Команда |
|---|---|
| Игра + API локально | `npm run dev` → http://localhost:5173 (база `data/dev.db`) |
| Быстрые тесты (~2–5 мин) | `npm run test:quick` (match terrain server api weapons smoke) |
| Все тесты (~30–40 мин) | `npm test` (без терминала — только провалы; `-v` — всё) |
| Выбранные наборы | `node tests/run.mjs net duel` (имена — `ALL` в tests/run.mjs) |
| Проверка синтаксиса | `node --check файл.js` |
| Проходимость башен | `node tools/passability.mjs` |
| Сборка без Docker | `npm run build` → `dist/` |

`tests/run.mjs` сам поднимает настоящий сервер на свободном порту с временной базой.
Браузерные наборы чувствительны ко времени: гоняй их по одному, не параллельно.
Линтера в зависимостях нет; если подключаешь eslint разово — `no-undef` обязан быть чистым
(после переноса методов по файлам забытый импорт виден только им или в рантайме).

## Инварианты — нарушать нельзя
1. **Детерминизм боя.** Оба клиента, запись дуэли и бот считают бой одинаково по зерну:
   случайность хода — `subRng(seed, номер хода)` (src/core/rng.js), воронки по целым
   координатам, свёртки `turnHash`/`stateHash` (src/net/hash.js — формат заморожен).
   Не менять формулы, константы `src/config.js`, порядок вызовов ГПСЧ и шагов симуляции.
   Даже «эквивалентная» перестановка float-арифметики может разъехать клиентов.
2. **`WEAPONS` (src/weapons/index.js) — только дописывать в конец.** Индекс оружия уходит в сеть и в записи дуэлей.
3. **Миграции `server/db.mjs` — только дописывать.** Версия схемы = `PRAGMA user_version` = число шагов.
4. **Русские строки — ключи перевода.** `src/i18n/en.js` переводит по точному совпадению.
   Поменял русскую строку в коде — поменяй ключ в en.js (иначе в английской версии вылезет русский).
5. **Технические имена не переименовывать:** ключи localStorage `worms.*.vN` (данные игроков),
   том `worms_worms_data`, переменные `WORMS_*`, путь `/opt/worms`, сервисы compose.
   На проде никогда `docker compose down -v` — это удаление базы игроков.
6. **Имена методов сцен и классов — API.** Тесты и модули зовут `scene.getScene('Menu').showDuels()`,
   читают `menu.buttons`/`buttonHandlers`, `hud.*`, `scene.onGameOver`, `Worm.prototype.damage`
   (tools/sim патчит), `Bot.prototype.decide`. Переименование часто молча выключает хук (`scene.x?.()`).
7. **Секреты.** Токен бота — только в `.env` на сервере и только в контейнере `api`.
   Не в репозиторий, не в чат, не в `env.js` (его видит любой игрок).

## Как устроены большие классы (миксины)
Большие классы разложены по файлам, но **каждый метод живёт на `Class.prototype` под прежним
именем** — как если бы был написан в теле класса. Свойства переносятся дескрипторами
(геттеры остаются геттерами); одно имя в двух частях — ошибка при загрузке.

Сборка — одна функция `mixin(Class, ...части)` из src/core/mixin.js (её шапка — подробности).

| Класс | Ядро | Части |
|---|---|---|
| `MenuScene` | src/scenes/MenuScene.js | src/scenes/menu/*.js (классы-части `XxxPart`) |
| `GameScene` | src/scenes/GameScene.js | src/scenes/game/*.js (объекты с методами) |
| `Hud`, `AimController` | src/ui/Hud.js, src/ui/AimController.js | src/ui/hud/*.js, src/ui/aimDraw.js |
| `Worm`, `Projectile`, `Terrain` | src/entities/Worm.js, Projectile.js, src/core/Terrain.js | WormView, ProjectileMotion, ProjectileView, terrainPaint |
| `Bot` | src/ai/Bot.js | src/ai/position.js, solvers.js, scoring.js, special.js, styles.js |

Новый метод — в ту часть, к которой он относится по смыслу; новая часть — добавить в вызов
`mixin(...)` в конце ядра. Части не импортируют друг друга, видят друг друга через `this`.

## Где что менять
| Задача | Куда |
|---|---|
| Новое оружие | класс в src/weapons/{base,instant,placed,special,targeted}.js, экземпляр — **в конец** `WEAPONS` (конец последней группы src/weapons/defs/compat5.js; WEAPONS собирает src/weapons/index.js) |
| Числа физики, мира, хода | src/config.js (`CFG`) — сломает совместимость с записанными дуэлями; подними `COMPAT` в src/net/compat.js и server/lib/compat.js, иначе старая и новая версия сыграют вместе и разойдутся |
| Экран меню | src/scenes/menu/*.js; общие кнопки/вкладки — menu/widgets.js |
| Логика боя | src/scenes/game/*.js (ход — turn.js, выстрел и взрыв — combat.js, итог — result.js) |
| Интерфейс боя | src/ui/hud/*.js; палитра, кнопки, 9-slice рисованных деталей — src/ui/theme.js |
| HTML-окна (кабинет, турниры, вход) | src/ui/Overlay.js (основа), AccountDialog.js, Tournaments.js, SiteAuth.js |
| Сетевой бой вживую | src/net/session.js (+ protocol.js, playback.js, transport.js) |
| Дуэли по переписке | клиент src/net/duel.js (+ duelRecord.js, duelStore.js), сервер server/duels.mjs |
| Хранилище прогресса | src/platform/*.js по шаблону src/platform/store.js; правила — src/core/*.js |
| API-маршрут | server/routes/*.mjs (таблица — server/router.mjs), логика — server/*.mjs |
| Схема БД | новый шаг **в конец** `MIGRATIONS` в server/db.mjs |
| Новость об обновлении | server/releases.mjs: **перед каждой заметной выкладкой** — новый id и тексты ru/en (что добавили, что исправили); бот сам разошлёт игрокам (server/news.mjs). Мелкая правка — id не трогать |
| Тексты и команды бота | server/bot.mjs, server/bot/*.mjs (texts.mjs — постоянные тексты) |
| Журнал боёв, разбор баланса | запись — src/scenes/game/battleLog.js (отправка — src/platform/battleLog.js), сервер и файл `/battles` — server/battles.mjs, разбор файла — `node tools/battles.mjs файл` |
| Обучение: уроки и подсказки первого боя по вызову | src/ui/Coach.js (LESSONS, LIVE), прогресс — src/platform/onboard.js |
| Клип финала (запись, кнопка, отправка ботом) | src/platform/clip.js, src/scenes/game/share.js, сервер — `sendClip` в server/bot.mjs |
| Перевод | src/i18n/en.js (русская строка → английская) |
| Кампании | src/campaign/{missions,ascent,challenges,objectives}.js |
| Босс «Пати на босса» | строка в RAID_BOSSES (src/core/raid.js), мозг и тело — свой файл src/entities/raid*.js по договору из шапки raidKit.js, снаряд — src/weapons/raidShots.js; после правок `node tools/raid.mjs --boss id --seats 2,3,4` и `node tests/run.mjs raidnet`; новый босс — ещё и строка в server/lib/raidBosses.js (бой с друзьями — по переписке: server/raids.mjs, src/net/raids.js) |
| «Задачи дня» (для игрока — «Головоломки») | правила и выбор по дню — src/core/puzzles.js (зеркало — server/lib/puzzles.js); набор — только `node tools/puzzles.mjs --gen`, после правок физики/карт — `--check`; сцена — src/scenes/game/puzzle.js, меню — src/scenes/menu/puzzles.js, сервер — server/puzzles.mjs |
| Звук (эффекты, музыка) | «звук игры → файл» — таблицы в src/audio/samples.js; новый звук — строка там (поле `synth` — что звучит, пока записи нет) и вызов `sfx.play('имя')`; файлы — `python3 tools/build_audio.py` (сырые дубли assets/raw/audio → assets/audio); плеер — src/audio/Sfx.js, Music.js |
| Картинки оружия | листы 4×4 на зелёном в assets/raw/items → `python3 tools/build_items.py`; имена — в src/core/assets.js (HANDS/SHOTS) |
| Скины бойца | листы 4×4 в assets/raw/skins → `python3 tools/build_smiley.py <имя>`; рост тела — таблица SCALE там же (тело — как у смайлика), список — src/core/skins.js |

## Экономия токенов
- Поиск по коду идёт мимо `.ignore` (vendor, en.js, набор задач, сырые картинки). Перевод
  ищи точечно: `rg --no-ignore -F 'русская строка' src/i18n/en.js`.
- Большие файлы не читать целиком: сначала `rg -n`, потом Read с offset/limit.
- `tests/run.mjs` без терминала печатает только провалы и итоги (`-v` — всё). Гоняй
  наборы по затронутому месту, полный `npm test` — только перед выкладкой и по просьбе.
- Помощники (субагенты): не больше двух сразу; кадры и скриншоты — только когда о них
  просили или без них не проверить; свои кадры не пересматривать по многу раз; отчёт короткий.
- Рутину (нарезка, перенос, переименование, прогон тестов) можно отдавать более дешёвой модели.

## Соглашения
- Комментарии и документация — по-русски. В начале каждого файла — шапка: назначение,
  главные экспорты, кто вызывает, подводные камни (у части файлов — сразу после импортов).
- Никаких сборщиков и npm-зависимостей в рантайме; Phaser и Supabase лежат в vendor/.
- Тесты гоняют настоящую игру в Chromium (Playwright) и настоящий сервер; ничего не мокается,
  кроме Telegram SDK и транспорта. Новые тесты — только когда они ловят реальный риск.
- Сообщения коммитов — по-русски: что и почему. Ветку и PR определяет пользователь.
