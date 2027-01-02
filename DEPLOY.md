# Развёртывание на своём сервере

Из чего состоит:

| Часть  | Что это                                              | Где живёт                    |
|--------|------------------------------------------------------|------------------------------|
| `web`  | nginx: раздаёт игру, проксирует `/api` в `api`       | контейнер, без состояния     |
| `api`  | аккаунты и рейтинг: Node 22 + SQLite, без зависимостей | контейнер, база в томе `worms_data` |
| `caddy`| HTTPS: сам получает и продлевает сертификат          | контейнер, сертификаты в томе `caddy_data` |

Сетевые ходы идут через Supabase Realtime (облако, уже прописано в коде),
серверу для этого ничего не нужно.

HTTPS обязателен: Telegram Mini App открывается только по HTTPS, а
браузеры без него не дают части возможностей.

## Что нужно

* Linux-сервер с Docker и плагином compose (`docker compose version`);
* открытые порты 80 и 443;
* домен с A-записью на IP сервера.

## Настройки — файл `.env`

Образец — `.env.example`.

| Переменная            | Что это                                                        |
|-----------------------|----------------------------------------------------------------|
| `DOMAIN`              | домен для HTTPS, например `worms.example.com`                  |
| `HTTP_BIND`, `HTTP_PORT` | где слушает контейнер игры; с Caddy — `127.0.0.1` и `8080`  |
| `TELEGRAM_BOT_TOKEN`  | **секрет**, токен бота от @BotFather: игроки из Telegram входят в аккаунт сами. Уходит только в контейнер `api`. Пусто — вход только по нику и паролю |
| `TELEGRAM_BOT`        | имя бота без `@` — для ссылок-приглашений `t.me/бот?startapp=`  |
| `TELEGRAM_APP`        | короткое имя Mini App, если он заведён через `/newapp`         |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | свой проект Supabase для сетевой игры; пусто — прописанный в коде |
| `WORMS_UI`            | `desktop` или `touch` — навязать интерфейс; пусто — по устройству |
| `WORMS_API`           | адрес API для браузера; пусто — `/api` на этом же домене       |
| `WORMS_MEDIA_MAX_MB`  | потолок папки картинок и клипов для сторис, МБ (по умолчанию 1024): она на одном томе с базой; переполнена и после чистки — загрузка получает 507. Только для `api` |

Всё, кроме `TELEGRAM_BOT_TOKEN`, попадает в `env.js`, который видит любой
игрок, — секретов туда не класть. `env.js` пишется при каждом старте
контейнера: поменял `.env` — `docker compose up -d`. Тогда же значения
вписываются в `index.html`: его телефоны держат в кэше две недели и
обновляют фоном, увидев новую версию в `env.js`. Свой nginx перед
контейнером не должен менять `Cache-Control`.

## Установка (Docker + автоматический HTTPS)

```bash
git clone https://github.com/fatalbazuka/worms.git
cd worms
cp .env.example .env
nano .env     # DOMAIN=…, HTTP_BIND=127.0.0.1, по желанию TELEGRAM_BOT и TELEGRAM_BOT_TOKEN
docker compose --profile https up -d --build
```

Проверка:

```bash
docker compose --profile https ps          # api, web — healthy; caddy — Up
curl https://$DOMAIN/api/health            # {"ok":true}
curl -I https://$DOMAIN/                   # 200, text/html
```

Открыть `https://ДОМЕН/` → «Аккаунт» → ник и пароль → «Создать аккаунт».

## Если на сервере уже есть nginx или Traefik

Caddy не нужен: `HTTP_BIND=127.0.0.1`, `HTTP_PORT=8080`, и

```bash
docker compose up -d --build        # без --profile https
```

В своём nginx:

```nginx
server {
    server_name worms.example.com;
    # … listen 443 ssl и сертификаты …
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

`/api` контейнер `web` проксирует сам.

## Telegram-бот

Игра живёт в боте. Что нужно:

1. Токен бота от @BotFather — в `.env` как `TELEGRAM_BOT_TOKEN` (секрет,
   никуда больше не класть), имя бота без @ — `TELEGRAM_BOT`.
2. `PUBLIC_URL` — адрес игры снаружи, например `https://fatalbazuka.ru/worms`.
   По нему сервер при запуске сам ставит вебхук, кнопку меню «Играть» и
   команды бота. В логах `api` должно появиться
   `[bot] @имя_бота: вебхук …/api/bot/webhook`.
3. `ADMIN_TG_IDS` — твой Telegram ID числом (узнать — @userinfobot): админ
   создаёт турниры и делает возвраты командами бота.
4. В @BotFather → Bot Settings → Configure Mini App указать тот же адрес
   с `/` на конце — тогда работают ссылки `t.me/бот?startapp=…`.

Проверка: напиши боту `/start` — придёт кнопка «Играть»; `/help` у админа
покажет команды турниров.

Статистика: `/metrics` (только админу) — сколько игроков сегодня и вчера,
сколько новых, сколько боёв и в каких режимах, сколько вчерашних новичков
вернулись. Считается по событиям, которые игра шлёт серверу.

Журнал боёв: `/battles [дней]` (только админу) — бот пришлёт файл
`battles-….jsonl.gz` со всеми боями: кто чем стрелял, урон, выбывшие, итог.
Имён и контактов в нём нет. Разбор — `node tools/battles.mjs файл`. Записи
хранятся 60 дней, дуэли по переписке — всегда.

Напоминания: вечером, с 19:00 до 23:00 по `BOT_TZ`, бот один раз пишет тем,
кто вчера заходил, а сегодня нет: серия дней сгорит в полночь. Больше бот
сам ничего не пишет. Игрок отключает напоминания командой `/mute`,
включает — `/unmute`.

## Админка

Страница `PUBLIC_URL/admin/` (например, https://fatalbazuka.ru/worms/admin/).
Пускает только тех, чей Telegram ID есть в `ADMIN_TG_IDS`.

- **Вход:** напиши боту `/admin` — он пришлёт одноразовую ссылку на 10 минут.
  Можно и логином с паролем от `/web`, выданными самому себе.
- **Сводка:** игроки и новички по дням, бои по режимам, возврат через 1/3/7
  дней, воронка новичков.
- **Игроки:** поиск по нику или Telegram ID, карточка (рейтинг, бои, монеты,
  скины, платежи, события), бан и разбан, подарок — монеты, коробки, скин.
  Подарок игра заберёт при следующем входе, по желанию бот напишет игроку.
- **Аккаунт для сайта без Telegram:** на вкладке «Игроки» — логин, имя и
  пароль (пусто — придумаю), или командой бота `/newweb логин [имя]`. Человек
  входит на сайте этим логином, прогресс хранится на сервере. В карточке
  любого игрока — «Вход на сайт»: выдать логин или сменить пароль.
- **Турниры:** создать, начать, отменить.
- **Рассылка:** сообщение от бота всем, кто не в бане и не отписался `/mute`.
  Сначала видно, сколько человек получат, отправка — вторым нажатием.
- **Новость об обновлении** уходит сама: через 10 минут после выкладки, днём (9–23 по поясу
  бота), по одному разу, если в `server/releases.mjs` новый `id`. По окончании админу придёт итог.
- **База:** скачать свежую копию SQLite одним файлом. Внутри токены входа
  и платежи — храни у себя.

Таблицы для подарков, бана и рассылок добавляет миграция 8 — применится сама.

## Вход с сайта по логину и паролю

Сайт вне Telegram показывает ссылку на бота и форму входа. Логин и пароль
выдаёт админ: игрок пишет боту `/id` и присылает число, админ пишет
`/web ЭТО_ЧИСЛО логин` — бот придумает пароль и пришлёт пару. Повторная
команда меняет пароль (старый перестаёт подходить). На сайте это тот же
аккаунт, что в Telegram: рейтинг, история, покупки, а скины, монеты,
задания, испытания, кампания и украшения хранятся копией на сервере
(таблица `save_kv`, миграция 7 — применится сама).

## Игра по пути, а не в корне домена (https://домен/worms)

Игра сама работает в любой папке сайта: все её адреса относительные, API —
`api/` рядом со страницей. Нужно только, чтобы веб-сервер отдавал её по
этому пути и срезал префикс.

**На сервере уже есть nginx с сайтом** — поднять игру без Caddy и вставить
в `server { … }` нужного домена два блока из `deploy/nginx-subpath.conf`:

```bash
# .env: HTTP_BIND=127.0.0.1, HTTP_PORT=8080
docker compose up -d --build
sudo nano /etc/nginx/sites-available/<сайт>   # вставить блоки location
sudo nginx -t && sudo systemctl reload nginx
```

**Своего веб-сервера нет** — Caddy с отдельным конфигом:

```bash
# .env: DOMAIN=…, HTTP_BIND=127.0.0.1, WORMS_PATH=/worms, CADDYFILE=Caddyfile.subpath
docker compose --profile https up -d --build
```

Адрес без слэша (`/worms`) перенаправляется на `/worms/`: иначе браузер
считал бы относительные адреса от корня.

## Без Docker

Нужен Node 22.13+ и nginx.

```bash
sudo useradd --system --home /opt/worms worms
sudo git clone https://github.com/fatalbazuka/worms.git /opt/worms
sudo mkdir -p /var/lib/worms && sudo chown worms: /var/lib/worms
sudo cp /opt/worms/deploy/worms-api.service /etc/systemd/system/
sudo systemctl enable --now worms-api          # API на 127.0.0.1:3000

cd /opt/worms && sudo npm run build            # игра → dist/
sudo rsync -a --delete dist/ /var/www/worms/
sudo cp deploy/nginx-site.conf /etc/nginx/sites-available/worms   # поправить server_name
sudo ln -s ../sites-available/worms /etc/nginx/sites-enabled/
sudo certbot --nginx -d worms.example.com
sudo nginx -t && sudo systemctl reload nginx
```

Токен бота — строкой `Environment=TELEGRAM_BOT_TOKEN=…` в юните (или
`EnvironmentFile=`).

## Копии базы

База — один файл SQLite в томе `worms_data`. Снимок на ходу, без остановки:

```bash
docker compose exec api node server/backup.mjs
# → /data/backups/worms-<время>.db, хранятся последние 14
```

Раз в сутки по cron (`crontab -e`):

```
17 4 * * * cd /путь/к/worms && docker compose exec -T api node server/backup.mjs >/dev/null && mkdir -p backups && docker compose cp api:/data/backups/. ./backups >/dev/null && find backups -name 'worms-*.db' -mtime +30 -delete
```

Копия проверяется сразу (`integrity_check`), повреждённая не сохраняется. Нет
свежей копии больше полутора суток — бот напишет об этом админу в утренней
сводке. Вторая часть строки кладёт копии ещё и в папку `backups` рядом с
игрой: они переживут потерю тома, но не самого сервера. Поэтому раз в
несколько дней забирай их к себе — с домашнего компьютера:
`rsync -av сервер:/путь/к/worms/backups/ ./worms-backups/`.

Восстановить из копии (`./backups/worms-…db` на сервере):

```bash
docker compose stop api
docker compose run --rm --no-deps -v "$PWD/backups:/restore:ro" api \
  node server/restore.mjs /restore/worms-<время>.db
docker compose start api
```

Скрипт сначала проверяет копию и только потом ставит её на место; прежняя
база не удаляется, а переименовывается в `worms.db.before-restore-<время>`.

## Обновление

```bash
git pull
docker compose --profile https up -d --build
```

База и сертификаты в томах — при обновлении не трогаются. Схема базы
обновляется сама при старте `api` (миграции в `server/db.mjs`). Код игры
отдаётся с перепроверкой, игроки получат новую версию при следующем
открытии страницы.

**Не делать** `docker compose down -v` — `-v` удаляет тома вместе с базой.

### Откат

```bash
git checkout <прежний коммит>
docker compose --profile https up -d --build
```

Если новая версия успела добавить шаг схемы, прежний `api` не запустится:
«база новее кода». Два выхода:

* впишите в `.env` `WORMS_DB_NEWER_OK=1` — прежний код поднимется на новой
  базе. Шаги схемы только добавляют, так что обычно это безопасно; после
  возврата на свежую версию строку уберите;
* или восстановите копию базы, снятую до обновления (раздел выше), — всё,
  что игроки сделали после неё, пропадёт.

## Telegram

Если игра живёт и как Mini App: @BotFather → Bot Settings → Configure
Mini App → `https://ДОМЕН/`; имя бота — в `TELEGRAM_BOT`, токен — в
`TELEGRAM_BOT_TOKEN`. Тогда игрок из Telegram сразу в аккаунте под своим
именем, без пароля.

## Что внутри

* `web` — `nginx:1.27-alpine`, конфиг `deploy/nginx.conf`: gzip, кэш по
  типу файлов, CSP `frame-ancestors` (встраивание только в Telegram),
  `nosniff`, скрытые файлы не отдаются, `/healthz`. Внутри только файлы
  для браузера, около 2,5 МБ.
* `api` — `node:22-alpine`, работает от пользователя `node`, порт наружу
  не открыт. Пароли — scrypt, токены в базе — только хэшами, ограничитель
  перебора паролей и массовой регистрации. `/api/health` — проверка
  живости.
* `caddy` — `caddy:2-alpine`, конфиг `deploy/Caddyfile`.
