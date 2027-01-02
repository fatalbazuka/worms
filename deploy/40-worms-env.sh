#!/bin/sh
# Пишет env.js из переменных окружения при каждом старте контейнера web
# (nginx сам запускает скрипты из /docker-entrypoint.d, см. Dockerfile).
# Пустая переменная — значение по умолчанию из кода игры.
#
# Переменные: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_LEGACY_KEY →
# window.WORMS_NET; TELEGRAM_BOT, TELEGRAM_APP → window.WORMS_TG; WORMS_API,
# WORMS_UI (desktop|touch); TELEGRAM_ONLY (1 по умолчанию) →
# window.WORMS_TELEGRAM_ONLY; window.WORMS_BUILD и WORMS_BUILT — отпечаток и время
# всей сборки (см. ниже); window.WORMS_VERSION — отпечаток src/ и
# index.html (версия сборки для отчётов об ошибках); window.WORMS_ASSETS —
# отпечаток assets/ (сброс кэша картинок), window.WORMS_ASSET_DIRS — то же по
# папкам, window.WORMS_ASSET_FILES — по файлам (скины и items/); window.WORMS_BUNDLE = true — рядом
# лежит склеенный game.js (стадия bundle в Dockerfile), index.html грузит его
# вместо src/main.js. WORMS_ENV_FILE — куда писать (для проверки
# вне контейнера). Сборка без Docker пишет тот же env.js в tools/build.mjs.
set -eu

OUT="${WORMS_ENV_FILE:-/usr/share/nginx/html/env.js}"
# Страница без вклеенных настроек — образец: контейнер могут перезапустить, а
# отпечаток версии и вклейка должны считаться от чистой страницы (см. конец)
PAGE="$(dirname "$OUT")/index.html"
CLEAN="$(dirname "$OUT")/index.clean.html"
[ -s "$CLEAN" ] || cp "$PAGE" "$CLEAN" 2>/dev/null || true

# Строка для JS: экранируем обратную косую и кавычку
js() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e "s/'/\\\\'/g"; }

{
  echo "// Сгенерировано при старте контейнера ($(date -u +%Y-%m-%dT%H:%M:%SZ))."
  echo "window.WORMS_NET = Object.assign({"
  [ -n "${SUPABASE_URL:-}" ] && echo "  url: '$(js "$SUPABASE_URL")',"
  [ -n "${SUPABASE_ANON_KEY:-}" ] && echo "  anonKey: '$(js "$SUPABASE_ANON_KEY")',"
  [ -n "${SUPABASE_LEGACY_KEY:-}" ] && echo "  legacyKey: '$(js "$SUPABASE_LEGACY_KEY")',"
  echo "}, window.WORMS_NET || {});"
  echo "window.WORMS_TG = Object.assign({"
  [ -n "${TELEGRAM_BOT:-}" ] && echo "  bot: '$(js "$TELEGRAM_BOT")',"
  [ -n "${TELEGRAM_APP:-}" ] && echo "  app: '$(js "$TELEGRAM_APP")',"
  echo "}, window.WORMS_TG || {});"
  [ -n "${WORMS_API:-}" ] && echo "window.WORMS_API = window.WORMS_API || '$(js "$WORMS_API")';"
  # Только Telegram: в обычном браузере — ссылка на бота (по умолчанию да)
  case "${TELEGRAM_ONLY:-1}" in
    1|true|yes) echo "window.WORMS_TELEGRAM_ONLY = true;" ;;
  esac
  # Версия сборки — отпечаток кода игры: видна в отчётах об ошибках и жалобах
  # (src/platform/report.js), по ней понятно, на старой ли версии игрок
  ver=$(cd "$(dirname "$OUT")" && find src index.clean.html -type f 2>/dev/null | sort | xargs cat 2>/dev/null | md5sum | cut -c1-8)
  [ -n "$ver" ] && echo "window.WORMS_VERSION = '$ver';"
  # Отпечаток картинок и звуков: игра дописывает его к адресам assets/
  # (?v=…, core/assets.js assetUrl). Картинки кэшируются на год
  # (nginx.conf), а имена у них без хэшей — без отпечатка перерисованный
  # скин показывался бы старым
  aver=$(cd "$(dirname "$OUT")" && find assets -type f 2>/dev/null | sort | xargs cat 2>/dev/null | md5sum | cut -c1-8)
  [ -n "$aver" ] && echo "window.WORMS_ASSETS = '$aver';"
  # И по папкам: правка одной картинки не должна сбрасывать у всех игроков
  # кэш остальных пяти мегабайт (root — файлы прямо в assets/)
  (
    cd "$(dirname "$OUT")"
    [ -d assets ] || exit 0
    sum() { sort | xargs cat 2>/dev/null | md5sum | cut -c1-8; }
    printf 'window.WORMS_ASSET_DIRS = {'
    for d in assets/*/; do
      [ -d "$d" ] && printf " '%s': '%s'," "$(js "$(basename "$d")")" "$(find "$d" -type f | sum)"
    done
    printf " root: '%s' };\n" "$(find assets -maxdepth 1 -type f | sum)"
    # У скинов (прямо в assets/ — root) и у сотен картинок оружия и боссов в
    # items/ отпечаток свой: новая картинка не заставляет качать все остальные
    each() {
      [ -d "$1" ] || return 0
      (cd "$1" && find . -maxdepth 1 -type f -name '[a-z0-9]*' | sort | xargs md5sum) \
        | awk '{ sub(/^\.\//, "", $2); if ($2 ~ /^[A-Za-z0-9_.-]+$/) printf "\047%s\047:\047%s\047,", $2, substr($1, 1, 6) }'
    }
    printf 'window.WORMS_ASSET_FILES = { root: {%s}, items: {%s} };\n' "$(each assets)" "$(each assets/items)"
  )
  # Склейка есть, только если файл реально на месте и не пустой: без метки
  # игра грузит src/main.js, как без склейки
  # WORMS_GAME — отпечаток самой склейки: её адрес кэшируется на год
  if [ -s "$(dirname "$OUT")/game.js" ]; then
    echo "window.WORMS_BUNDLE = true;"
    echo "window.WORMS_GAME = '$(md5sum < "$(dirname "$OUT")/game.js" | cut -c1-8)';"
  fi
  # Файлы запуска кусками (tools/build_web.mjs): страница качает их вместо целых
  if [ -s "$(dirname "$OUT")/parts/list.json" ]; then
    echo "window.WORMS_PARTS = $(cat "$(dirname "$OUT")/parts/list.json");"
  fi
  # Пачка картинок первого экрана (tools/build_web.mjs): есть — игра берёт её
  if [ -s "$(dirname "$OUT")/menu-pack.json" ]; then
    echo "window.WORMS_MENU = '$(cat "$(dirname "$OUT")"/menu-*.json | md5sum | cut -c1-8)';"
  fi
  case "${WORMS_UI:-}" in
    desktop|touch) echo "window.WORMS_UI = window.WORMS_UI || '$WORMS_UI';" ;;
  esac
} > "$OUT"

# WORMS_BUILD — отпечаток всего, что видит игрок: страницы, кода, картинок и
# настроек. Страница лежит в кэше телефона, и по нему игра узнаёт, что пора
# обновиться (platform/update.js), — даже если поменялся один .env.
# WORMS_BUILT — когда запущена: из двух сборок новее та, что запущена позже
build=$(grep -v '^//' "$OUT" | cat - "$CLEAN" 2>/dev/null | md5sum | cut -c1-8)
{
  echo "window.WORMS_BUILD = '$build';"
  echo "window.WORMS_BUILT = $(date +%s);"
} >> "$OUT"

echo "worms: env.js записан в $OUT"

# Отпечатки для nginx (deploy/nginx.conf map $worms_code_cache): на год в кэш —
# только файл, у которого ?v= и правда его. Старая страница из кэша просит
# game.js?v=<прежний>, получает новый код, и под старым адресом он остался бы навсегда
MAP="${WORMS_CACHE_MAP:-/etc/nginx/worms-cache.map}"
if ! { sed -nE "s/^window\.WORMS_(VERSION|GAME|MENU) = '([0-9a-f]+)';$/\2 \"public, max-age=31536000, immutable\";/p" "$OUT" \
    | sort -u > "$MAP"; } 2>/dev/null; then
  echo "worms: $MAP не записан — код игры телефоны будут переспрашивать"
fi

# Настройки — ещё и прямо в странице, вместо <script src="./env.js">: без этого
# запроса игра начинает качать код сразу, а через VPN это до секунды на каждом
# запуске. env.js остаётся: по нему игра узнаёт о новой версии (platform/update.js).
# Не вышло — страница остаётся прежней и берёт env.js файлом
TAG='<script src="./env.js"></script>'
if [ "$(grep -cF "$TAG" "$CLEAN" 2>/dev/null)" = 1 ]; then
  if awk -v tag="$TAG" -v env="$OUT" '
      index($0, tag) { print "<script>"; while ((getline line < env) > 0) print line; print "</script>"; next }
      { print }' "$CLEAN" > "$PAGE.new" && grep -q 'window.WORMS_TG' "$PAGE.new"; then
    cat "$PAGE.new" > "$PAGE" && echo 'worms: настройки вклеены в index.html'
  fi
  rm -f "$PAGE.new"
fi
