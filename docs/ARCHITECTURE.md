# Архитектура Smiles

Карта кода: что где лежит и как части связаны. Правила, которые нельзя нарушать, и «куда что
добавлять» — в [CLAUDE.md](../CLAUDE.md). У каждого файла есть шапка-комментарий с назначением,
экспортами и тем, кто его вызывает: эта карта — оглавление к ним.

## Общая схема

```
index.html ─► vendor/phaser.min.js ─► src/main.js ─► BootScene ─► MenuScene ⇄ GameScene
   │ экран входа (#gate, SiteAuth)        │                           │          │
   │                                      │                           │          ├─ core/ entities/ weapons/  — симуляция боя
   │                                      │                           │          ├─ ui/ (HUD, прицел, камеры)  — вид и ввод
   │                                      │                           │          └─ net/session|duel            — сеть
   │                                      └─ platform/ (Telegram, хранилища, облако)
   ▼
server/index.mjs (Node + SQLite): /api/* аккаунты, рейтинг, дуэли, турниры, магазин, вебхук бота
```

* **Клиент** — статика: nginx отдаёт файлы как есть, сборки нет. `env.js` пишется при старте
  контейнера (deploy/40-worms-env.sh) или `tools/build.mjs`.
* **Сеть вживую** — Supabase Realtime (src/net/supabase.js); сервер игры в ней не участвует.
* **Дуэли по переписке, рейтинг, турниры, прогресс** — сервер игры (server/).

## Клиент: src/

### Вход и сцены
| Файл | Роль |
|---|---|
| main.js | точка входа: конфиг Phaser, экран входа вне Telegram, облако до старта, сцены |
| config.js | все числа игры: `CFG` (мир, физика, боец, ход, камера, ввод), `DEPTH`, цвета команд |
| scenes/BootScene.js | загрузка картинок, эмодзи и спрайтшитов; до меню — только его картинки и надетый скин, остальное фоном; терпит отсутствие файлов |
| scenes/MenuScene.js + menu/ | одна сцена на всё вне боя; разделы — методы `showXxx` |
| scenes/GameScene.js + game/ | сцена боя для всех режимов: хотсит, бот, кампании, сеть, дуэль |

**menu/**: `widgets` (кнопки, вкладки, плашки, кегль `fz`/`tMin` — общие кирпичи), `root` (главная «Играть»: «Кампания · ДУЭЛЬ · С БОТОМ · С ДРУЗЬЯМИ», «Сегодня» и «Ещё режимы»; каждая ведёт на экран выбора),
`duels` (дуэли по переписке), `online` (лобби и бой вживую), `party` («Лобби» на 3–4), `rating` (топ, турниры),
`season` (сезон и лента), `story` («Кампания»: карточка на главном, главы с тропами, карточка боя), `progress` (уровень, «Дорога наград», достижения), `shop` (скины,
коробки, украшения), `modes` (режимы, «Подъём», испытания, «Башня дня»), `puzzles` («Задачи дня»:
три задачи, таблица дня, вводная), `account` (профиль
и окна), `legacy` (экраны только для тестов), `format` (склонения и подписи).

**game/**: `setup` (шаги `create()`), `world` (биом, фон, вода), `spawn` (расстановка от зерна),
`teams` (кто есть кто), `turn` (ход, ветер, победа, монстры), `combat` (выстрел, взрыв, урон),
`tactics` (трос, «Окопаться»), `crates` (ящики), `input` (клавиши, ходьба), `camera`,
`net` (онлайн-комната), `track` (запись своего хода и показ чужого по записи), `duelUi` (дуэль на стороне сцены), `result` (конец боя), `rewards`
(строки наград), `battleStats` (статистика для достижений), `emotes`, `share` (сторис и клипы),
`puzzle` («Задача дня»: цель, подсказки, показ решения, свой итог), `story` («История»: союзы
команд, правка земли миссии, итог по задаче, звёзды).

### Симуляция боя (детерминированная)
| Файл | Роль |
|---|---|
| core/rng.js | ГПСЧ mulberry32, производные потоки `subRng`, value-noise |
| core/Terrain.js + terrainPaint.js | маска земли: генерация, разрушение, запросы; видимая текстура |
| core/shapes.js, shapeGeometry.js, towerLayouts.js | формы карты, куски башни, раскладка этажей |
| core/islandsLayout.js | «Островки» — карта дуэлей с правил 6: земля, ярусы островков (4 раскладки), валуны, старты по краям |
| core/terrainDetails.js | камешки и корни в теле земли (только вид) |
| core/TurnManager.js | очередь ходов: `STATE` AIM → FLYING → RESOLVE → (OVER); таймер, ветер, победа |
| entities/Worm.js + WormView.js | боец: состояние, пиксельная коллизия, падение; картинка |
| entities/Projectile.js + ProjectileMotion.js + ProjectileView.js | снаряд: подшаги, отскок, фитиль; вид |
| entities/Mine, Spring, Crate, Gas, Fire, Props, Monster, Affixes | мины, батут, ящики (и двойные), газ, огонь перчика, укрытия, монстры, аффиксы мест |
| core/battleAffix.js | аффикс обычного боя: список, выбор по зерну (`rules.affix` в core/match.js), без сцены |
| entities/storyBosses.js | боссы «Истории» (мозги для Monster): Капитан Краб с панцирем, Шаман с тотемами, Железный Смайл с фазами и дронами |
| entities/fairBosses.js, winterBosses.js | боссы глав 5 («Ночная ярмарка») и 6 («Кража праздника»: Ком, Щелкунчик, Ёлка с подарками, Отморозок со стужей и кострами); aim.js — бросок в обход островов |
| entities/raidKit.js, raidBosses.js, raid<Имя>.js | боссы «Пати на босса»: договор мозгов и общие куски (raidKit), Краб и Шаман и сборка всех (raidBosses), по файлу на остальных; части тела — отдельные чудища; картинки и точки крепления — core/raidArt.js (генерирует tools/build_raid.py) |
| ui/bossFx.js | детали вокруг боссов, нарисованные кодом: щит, кнопка на полу, круг зоны, стена пламени, полоса здоровья; рисунок из build_raid.py ставится вместо запасного |
| entities/wormHalo.js | ореол бойца: общая картинка вместо обводки каждого кадра |
| core/phaserTune.js | правки готового Phaser под слабые телефоны (зовёт main.js до создания игры) |
| core/storyTargets.js | монстры как цели самонаводки и бота («Кампания», боссы) |
| core/bodies.js | все, в кого можно попасть напрямую: бойцы и монстры кампании (оружие без взрыва, бумеранг, луч бота); sameSide — свои и союзники |
| entities/BattleAffix.js + entities/affixes/*.js | аффикс боя в сцене: карточка, значок, фаза конца хода, метки, снимок `affix` (net/protocol); у каждого аффикса свой файл |
| core/terrainIsles.js | острова маски: поиск, сдвиг `moveIsle` по абсолютному смещению (откат — Terrain.checkpoint) |
| weapons/index.js | реестр `WEAPONS` (индекс = номер в сети, только дописывать): раскладывает группы описаний подряд |
| weapons/defs/*.js | описания оружия группами по номерам: classic 0–12, tower 13–17, extra 18–24, compat5 25–32 (новое — в конец последней); subshots — подснаряды и общие взрывы (общие объекты, сверяются по ссылке) |
| weapons/base, instant, placed, special, targeted | классы оружия (Weapon.js реэкспортирует их); вихрь, пузырь, трясучка, истукан — ещё ProjectileMotion и Worm |

### Правила, кампании, бот
| Файл | Роль |
|---|---|
| core/match.js | описание партии: режим, стороны, правила, задача |
| core/ledger.js | журнал прихода и расхода монет и коробок по устройствам: сведение копий без возврата потраченного |
| core/{achievements,daily,levels,skins,cosmetics,dailytower,nextgoal,knockouts,emotes,loadout,biomes}.js | правила меты без хранилищ (хранят platform/*); loadout — арсенал боя |
| core/puzzles.js, campaign/puzzleSet.js | «Задачи дня»: выбор по дню, цель, попытки, монеты, серия; набор позиций (генерирует tools/puzzles.mjs) |
| core/assets.js | манифест картинок и размеры кадров лент; что когда качать (`forMenu`, `forMenuRest`, `forMenuLate`, `forBosses`) |
| core/menuPack.js | картинки меню двумя пачками (собирает tools/build_web.mjs, только в сборке); первый вход качает только главный экран, скины и боссов — когда понадобятся (scenes/BootScene.js) |
| campaign/missions.js | «Компостная куча» (широкие карты) |
| campaign/ascent.js | «Подъём»: 20 боёв на башне, 4 главы, боссы |
| campaign/story.js | «История»: 26 миссий в 6 главах — постановки под оружие, аффиксы, союзы, боссы (матч — core/match.js storyMatch, прогресс — platform/storyProgress.js) |
| core/raid.js | «Пати на босса» — боссы, здоровье, нокаут, связка, память чудищ одним числом (сцена — scenes/game/raid.js, боты-друзья — ai/raid.js, снаряды — weapons/raidShots.js, рекорд — platform/raid.js, сбор пати и свои бои — scenes/menu/raid.js, с друзьями — net/raids.js) |
| campaign/challenges.js, objectives.js | испытания на три звезды; цели миссий |
| ai/Bot.js + position.js, solvers.js, scoring.js, special.js, styles.js, pro.js | бот: фазы хода (вживую раздумье идёт по кусочкам, фаза `plan`), решатель выстрела, оценка; special.js — оружие со своим лицом (лучи молнии, вуду и лазера, оценки пчёл, магнита, газа, ледышки, маяка); styles.js — характер соперника (любимые стволы, укрытие, «Окопаться») в обычном бою и дуэлях, у кампаний его нет; pro.js — «Профи», сильнейший соперник дуэлей: лучшее место и ствол, толчок в воду, счёт потопа; замер — `node tools/sim/balance.mjs style` |
| ai/ballistics.js, levels.js | симулятор траектории для бота; уровни бота `BOT_LEVELS` |

### Интерфейс
| Файл | Роль |
|---|---|
| ui/theme.js | палитра, шрифт, кнопки; рисованные детали assets/ui/*.png через 9-slice (`drawNine`, `ensureArt`) |
| ui/icons.js | рисованные иконки одной толщины |
| ui/Hud.js + hud/*.js | HUD боя: верхняя панель, кнопки, стик и рогатка, служебные кнопки, памятка, оружие |
| ui/AimController.js + aimDraw.js | весь ввод указателя в бою: прицел, свайп-выстрел, протяжка камеры |
| ui/CameraRig.js | три камеры (небо / мир / интерфейс), зум и протяжка |
| ui/Inventory.js | арсенал — панель оружия |
| ui/Fx, Ambience, ShotTrace, OffscreenMarkers, KoLog, AchToast, Tips, Coach, coachAim | эффекты, атмосфера, подсказки, обучение |
| ui/holiday | новогодний наряд 20.12–14.01: снег и гирлянда меню, колпаки, салют (`?holiday=on/off`) |
| ui/Overlay.js | основа HTML-окон поверх игры (стили, рисованная рамка) |
| platform/appLink.js | «Игра без Telegram»: ссылка ?app=КОД, вход в браузере, иконка на экран (на iPhone код доезжает до иконки в куке) |
| ui/AccountDialog.js, Tournaments.js, SiteAuth.js | кабинет, турниры, вход с сайта и иконки (подтверждение в боте, код, почта, гость) |

### Сеть
| Файл | Роль |
|---|---|
| net/session.js | живой бой на двоих: рукопожатие, ходы, снимки, переподключение |
| net/party.js | «Лобби»: живой бой на 3–4 по коду, комната ожидания, ходы ботов у «старшего», замена ушедшего ботом |
| net/protocol.js | снимок и применение состояния, команды хода |
| net/hash.js | свёртки `stateHash`/`turnHash` — **формат заморожен** |
| net/track.js | запись хода («трек»): формат кадров и событий, кодирование разностью, прореживание под размер |
| net/trackRec.js, trackPlay.js | ходящий пишет ход (кадры раз в 50 мс и события в их миг); зритель проигрывает его как видео — сам ничего не считает, в конце снимок |
| net/playback.js | живой бой: порядок кусков записи соперника (TrackStream), снимок — после показа; джиттер-буфер — в trackPlay.js |
| net/liveReport.js | отчёт о рейтинговом живом бое, не дошедший до сервера; брошенный бой = поражение (`worms.live.v1`) |
| net/sessionStore.js | запись живой партии на устройстве (`worms.session.v1`) — для возврата после перезапуска |
| net/transport.js, supabase.js, connect.js | транспорт (Supabase Realtime или подставной из тестов) и выбор канала для партии и лобби |
| net/raids.js | «Пати на босса» по переписке: та же сессия, что у дуэли (`RaidSession extends DuelSession`), но игроков 2–4 и показываются все ходы с моего последнего |
| net/duel.js + duelRecord.js + duelStore.js | дуэль по переписке: запись хода ({k:'track'} или шаги с прореживанием), повтор хода соперника, очередь отправки |
| net/duelTime.js | срок хода дуэли на выбор (10 мин, 1 час, 1 день, 3 дня), подписи и последний выбор (worms.duelTime.v1); список — как в server/lib/duelTime.js |
| net/lobby.js, matchmaker.js, rooms.js, invite.js | лобби и столы, подбор по рейтингу, коды комнат и режим боя, приглашение в дуэль |
| platform/touchGuard.js | отпускает «залипшие» пальцы, если touchend до игры не дошёл (окно поверх, звонок) |
| net/compat.js, platform/update.js | номер совместимости боя (заголовок API, hello/hi живого боя; то же число — server/lib/compat.js) и перезапуск игры, когда вышла новая версия |
| net/server.js | клиент API игры (`/api/*`) |

### Платформа, звук, перевод
| Файл | Роль |
|---|---|
| platform/telegram.js | Telegram Mini App: полный экран, отступы, ссылки, «На экран Домой», CloudStorage |
| platform/player.js | кто играет: личность из initData или аккаунт сайта |
| platform/store.js | общий шаблон хранилищ: прочитать, записать, свести с облаком |
| platform/cloud.js, sync.js | облако Telegram и копия на сервере; свод всех хранилищ |
| platform/{achievements,ascent,challenges,cosmetics,daily,dailytower,levels,puzzles,skins,storyProgress}.js | хранилища прогресса `worms.*.vN` |
| platform/device.js | интерфейс для мыши или для пальцев |
| platform/story.js, clip.js | сторис; клип последнего хода боя (в личку его шлёт бот — POST /api/clip) |
| platform/{league,onboard,path,nextgoal}.js | лиги, первые шаги, «Путь новичка», ближайшая цель |
| audio/Sfx.js, Voice.js | эффекты (запись, а пока её нет — синтез WebAudio; владелец AudioContext, громкость, «звук выкл»), голоса смайликов |
| audio/samples.js | записанный звук: таблицы «звук игры → файл» (`SFX_SAMPLES`, `MUSIC_FILES`, `STING_FILES`) и фоновая загрузка `assets/audio` — после меню и боевой графики, эффекты раньше музыки; файлы собирает tools/build_audio.py |
| audio/Music.js + recorded.js | плеер фоновой музыки и дорожка записи (круг с перекрытием, заставка конца боя); тема качается, когда её попросили |
| audio/musicThemes.js, instruments.js, musicTrack.js | синтез музыки — запасной путь, пока запись не доехала: темы-данные, инструменты, дорожка |
| i18n/index.js, en.js | английский поверх русского кода: русская строка → перевод |

## Сервер: server/

| Файл | Роль |
|---|---|
| index.mjs | сборка `createApp(...)` и запуск: база, модули, маршруты, бот, часы |
| router.mjs + routes/*.mjs | таблица маршрутов `/api/*` и лимиты частоты; маршруты по группам |
| http.mjs | JSON, ошибки, адрес клиента, лимиты тела |
| auth.mjs, lib/accounts.js, lib/telegram.js | сессии и токены, scrypt-пароли, подпись initData |
| loginask.mjs | «Войти через Telegram» с иконки и сайта: заявка, число на выбор в боте, вход |
| db.mjs | схема SQLite и миграции (`MIGRATIONS`, только дописывать) |
| players.mjs | игроки: из Telegram, по почте, по логину |
| matches.mjs, lib/elo.js | итог сетевого боя и Эло |
| battles.mjs | Журнал боёв для разбора баланса: приём записей (POST /api/battle), файл для `/battles`; разбор — tools/battles.mjs |
| raids.mjs, routes/raids.mjs, lib/raidBosses.js | «Пати на босса» по переписке: приглашения ботом и по ссылке, очередь по снимку хода, срок (не сходил — бой не засчитан никому) |
| duels.mjs, lib/duelTime.js | дуэли по переписке: ходы, сроки (срок хода — у дуэли, turn_ms), напоминания, бот-соперник |
| releases.mjs, news.mjs | текст последнего обновления и его рассылка ботом: сама, раз на каждый новый id |
| tournaments.mjs, weekly.mjs | турниры (сетка на выбывание), «Турнир недели» |
| groups.mjs + bot/groups.mjs | игра в групповых чатах: открытый вызов, «Лучший стрелок чата», недельный сундук; тексты в чат и лимит сообщений в группу |
| seasons.mjs, social.mjs, friends.mjs | сезоны, лиги и лента, друзья и вызовы |
| shop.mjs, promo.mjs, saves.mjs, media.mjs | подарки и старые покупки, промокоды, прогресс, картинки для сторис |
| dailytower.mjs | «Башня дня» |
| puzzles.mjs, lib/puzzles.js, lib/puzzleIds.js | «Задачи дня»: таблица дня; какие задачи сегодня (зеркало core/puzzles.js) |
| simbots.mjs | игроки-боты, пока живых мало |
| analytics.mjs, bootlog.mjs, admin.mjs | статистика (игроки, гости сайта — `guest_day`) и напоминания, журнал запусков, данные админки (admin/index.html) |
| bot.mjs + bot/*.mjs, tgapi.mjs | Telegram-бот: вебхук, команды, инлайн-вызовы, оплата, тексты; клиент Bot API |
| ticker.mjs, lib/tz.js | дела сервера по часам; часовой пояс бота |
| backup.mjs, restore.mjs | копия базы на ходу и восстановление |

## Инструменты и тесты

* **tests/** — `run.mjs` поднимает сервер и гоняет наборы. Без браузера: `match`, `terrain`,
  `server`, `api`, `weapons`. В Chromium: `smoke` (игровой цикл), `desktop` (мышь и клавиатура),
  `single` (меню и бот), `net` и `lobby` (два браузера), `party` (три браузера, «Лобби»), `raidnet` (трое против босса по переписке), `tower`, `supabase`, `telegram` и `tgapp`
  (поддельный Telegram), `duel` (дуэли по переписке), `affixes` (стенд на каждый аффикс боя;
  `AFFIX=id` у `net`/`duel` гоняет их с нужным аффиксом). Общие хелперы — tests/browser.mjs.
  Большие наборы разложены по частям: `api.mjs` и `weapons.mjs` — входы, которые по очереди
  грузят tests/api/*.mjs и tests/weapons/*.mjs в одном процессе (части делят сервер, базу,
  браузер и порядок; общее окружение — `env.mjs` в каждой папке).
* **tools/** — `passability.mjs` (проходимость башен и «Островков»), `puzzles.mjs` + `puzzleAgent.js`
  (набор «Задач дня»: сборка и проверка решаемости настоящей сценой), `story.mjs` + `storyAgent.js`
  («История»: `--check` — старт и проходимость миссий ботом за игрока, `--shots` — первые кадры),
  `raid.mjs` (боты против боссов «Пати»: баланс и зависания), `sim/` (бои ботов, `sim/affixes.mjs` — баланс аффиксов боя, кривая «Подъёма»,
  замеры, общий harness), `build.mjs` (dist/ без Docker), `build_web.mjs` (пачки картинок меню, страница без пояснений — и для Docker), `build_*.py` (сборка ассетов),
  `build_audio.py` (звук: выбор дубля по замерам ffmpeg, `assets/raw/audio` → `assets/audio`, отчёт — `assets/audio/manifest.json`),
  `ads/`, `record_promo.mjs`, `store_shots.mjs` (материалы для каталогов).
* **deploy/** — nginx, Caddy, systemd-юнит, `40-worms-env.sh`, `agent-prompt.md` (бриф агенту
  выкладки). Подробно — DEPLOY.md.
