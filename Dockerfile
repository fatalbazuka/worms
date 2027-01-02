# Игра — статика: nginx отдаёт файлы. Это контейнер web из
# docker-compose.yml; /api он проксирует в контейнер api
# (server/Dockerfile), без него /api отвечает 502, а сама игра работает.
#   docker build -t worms .
#   docker run -d -p 8080:80 -e TELEGRAM_BOT=имя_бота worms
# env.js пишется при старте из переменных (deploy/40-worms-env.sh).
#
# Две стадии. Первая склеивает src/ в один game.js (esbuild, только здесь —
# в рантайме игры и в package.json его нет): вместо ~180 мелких запросов
# один, и оборванный запрос на плохой сети не роняет запуск. Склейка не
# обязательна: нет доступа к npm или esbuild упал — стадия всё равно
# проходит (метка .nobundle), образ собирается без game.js, и index.html
# грузит src/main.js как раньше. Папка src/ в образе остаётся в любом
# случае — это запасной путь, если game.js не доехал до браузера.
FROM node:22-alpine AS bundle
WORKDIR /build
COPY src ./src
COPY assets ./assets
COPY vendor ./vendor
COPY index.html tools/build_web.mjs ./
RUN mkdir -p /out \
 && (npx --yes esbuild@0.24.0 src/main.js --bundle --format=esm --minify --sourcemap \
       --outfile=/out/game.js && test -s /out/game.js \
     || { rm -f /out/game.js /out/game.js.map; touch /out/.nobundle; echo 'worms: склейка не вышла, образ без game.js'; })
# Пачка картинок первого экрана, страница без пояснений, файлы запуска кусками.
# Не вышло — образ собирается с обычной страницей, а картинки качаются по одной
RUN node build_web.mjs . /out \
 || { rm -rf /out/menu-*.json /out/index.html /out/parts; echo 'worms: пачка картинок не вышла'; }

FROM nginx:1.27-alpine

COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
# Скрипты из /docker-entrypoint.d nginx выполняет сам перед запуском
COPY deploy/40-worms-env.sh /docker-entrypoint.d/40-worms-env.sh

WORKDIR /usr/share/nginx/html
RUN rm -rf ./*
COPY index.html env.js manifest.webmanifest ./
COPY src ./src
COPY vendor ./vendor
COPY assets ./assets
COPY admin ./admin
# game.js и game.js.map (или только метка .nobundle) — из первой стадии.
# WORMS_BUNDLE в env.js ставит deploy/40-worms-env.sh, только если game.js на месте
COPY --from=bundle /out/ ./
# Исходные рипы спрайтов игре не нужны (их и так режет .dockerignore)
RUN rm -rf ./assets/raw ./.nobundle \
 && chmod +x /docker-entrypoint.d/40-worms-env.sh \
 && chown nginx:nginx ./env.js

EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD wget -qO- http://127.0.0.1/healthz >/dev/null || exit 1
