#!/bin/sh
# Пишет env.js из переменных окружения при каждом старте контейнера web
# (nginx сам запускает скрипты из /docker-entrypoint.d, см. Dockerfile).
# Пустая переменная — значение по умолчанию из кода игры.
#
# Переменные: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_LEGACY_KEY →
# window.WORMS_NET; TELEGRAM_BOT, TELEGRAM_APP → window.WORMS_TG; WORMS_API,
# WORMS_UI (desktop|touch); TELEGRAM_ONLY (1 по умолчанию) →
# window.WORMS_TELEGRAM_ONLY; window.WORMS_VERSION — отпечаток src/ и
# index.html (версия сборки для отчётов об ошибках); window.WORMS_ASSETS —
# отпечаток assets/ (сброс кэша картинок), window.WORMS_ASSET_DIRS — то же по
# папкам, window.WORMS_ASSET_FILES — по файлам (скины и items/); window.WORMS_BUNDLE = true — рядом
# лежит склеенный game.js (стадия bundle в Dockerfile), index.html грузит его
# вместо src/main.js. WORMS_ENV_FILE — куда писать (для проверки
# вне контейнера). Сборка без Docker пишет тот же env.js в tools/build.mjs.
set -eu

OUT="${WORMS_ENV_FILE:-/usr/share/nginx/html/env.js}"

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
  ver=$(cd "$(dirname "$OUT")" && find src index.html -type f 2>/dev/null | sort | xargs cat 2>/dev/null | md5sum | cut -c1-8)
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
  # Пачка картинок первого экрана (tools/build_web.mjs): есть — игра берёт её
  if [ -s "$(dirname "$OUT")/menu-pack.json" ]; then
    echo "window.WORMS_MENU = '$(cat "$(dirname "$OUT")"/menu-*.json | md5sum | cut -c1-8)';"
  fi
  case "${WORMS_UI:-}" in
    desktop|touch) echo "window.WORMS_UI = window.WORMS_UI || '$WORMS_UI';" ;;
  esac
} > "$OUT"

echo "worms: env.js записан в $OUT"
