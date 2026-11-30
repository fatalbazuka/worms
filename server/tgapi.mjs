/**
 * Клиент Telegram Bot API: один метод call(name, params).
 *
 * Без токена — заглушка, которая только пишет в лог: сервер должен
 * работать и без бота (локальная разработка, тесты без Telegram).
 * Базовый адрес подменяется (TELEGRAM_API_BASE) — так тесты поднимают
 * свой поддельный Telegram и смотрят, что бот туда отправил.
 *
 * Заблокировавшие бота (createApp передаёт хуки из server/players.mjs):
 *   • onForbidden(chatId, description) — Telegram ответил 403 на вызов с
 *     chat_id игрока (бот заблокирован, аккаунт удалён, «can't initiate
 *     conversation»): игрок помечается (player.blocked_at);
 *   • skip(chatId) → true — помеченному вызовы с его chat_id не шлются
 *     вовсе (call сразу отвечает null, как при отказе Telegram). Так
 *     напоминания, анонсы, рассылки и прочее, что бот пишет сам, не
 *     долбятся в закрытый чат каждый день.
 * Ответы на команды и платежи этим не задеты: входящее сообщение игрока
 * снимает отметку раньше ответа (bot.handleUpdate, players.upsertTg).
 * Вызовы без chat_id (счета, возврат звёзд, inline) хуки не трогают.
 */
export function createTelegramApi({ token = '', base = 'https://api.telegram.org', log = console,
  onForbidden = () => {}, skip = () => false } = {}) {
  if (!token) {
    return {
      enabled: false,
      async call(method) { log.warn?.(`[bot] нет токена, ${method} пропущен`); return null; },
    };
  }
  const root = `${base.replace(/\/+$/, '')}/bot${token}`;
  /** chat_id личного чата игрока (положительное число) или null — группы, каналы и вызовы без чата. */
  const userChat = (params) => {
    const id = Number(params?.chat_id);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  };
  return {
    enabled: true,
    async call(method, params = {}) {
      const chat = userChat(params);
      if (chat && skip(chat)) return null;
      let res;
      try {
        res = await fetch(`${root}/${method}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(params),
          signal: AbortSignal.timeout(10_000),
        });
      } catch (e) {
        log.warn?.(`[bot] ${method}: сеть — ${e.message}`);
        return null;
      }
      let data = null;
      try { data = await res.json(); } catch { data = null; }
      if (!data?.ok) {
        log.warn?.(`[bot] ${method}: ${data?.description ?? res.status}`);
        if (chat && (data?.error_code ?? res.status) === 403) {
          try { onForbidden(chat, String(data?.description ?? '')); } catch (e) { log.warn?.('[bot] отметка 403', e.message); }
        }
        return null;
      }
      return data.result;
    },
  };
}
