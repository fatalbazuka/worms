// Настройки развёртывания. Этот файл подменяется на сервере: в Docker его
// пишет deploy/40-worms-env.sh из переменных окружения. Пустые поля —
// значения по умолчанию из src/net/supabase.js и src/platform/telegram.js.
// Имена window.WORMS_* читает код игры — не переименовывать.
//
// window.WORMS_NET = { url: 'https://<проект>.supabase.co', anonKey: 'sb_publishable_…' };
// window.WORMS_TG  = { bot: 'имя_бота', app: '' };
// window.WORMS_UI  = 'desktop' | 'touch';   // интерфейс по умолчанию на сайте: ?ui=, Telegram и выбор игрока главнее
// window.WORMS_API = 'api';                  // сервер аккаунтов (по умолчанию api/ рядом со страницей)
// window.WORMS_TELEGRAM_ONLY = true;         // вне Telegram — сначала экран входа (main.js); скрипт деплоя ставит по умолчанию
