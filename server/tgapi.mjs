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
 *
 * request(name, params) — то же, но ответ целиком: {ok, result} или
 * {ok: false, error_code, description, parameters} (retry_after у 429,
 * migrate_to_chat_id у группы, ставшей супергруппой). Нужен группам
 * (server/bot/groups.mjs): им важно, почему Telegram отказал. Хуки 403 и
 * skip — те же, что у call (они только про личные чаты).
 */
export function createTelegramApi({ token = '', base = 'https://api.telegram.org', log = console,
  onForbidden = () => {}, skip = () => false } = {}) {
  if (!token) {
    return {
      enabled: false,
      async call(method) { log.warn?.(`[bot] нет токена, ${method} пропущен`); return null; },
      async sendFile() { return false; },
      async upload() { return { ok: false, error_code: 0 }; },
      async request(method) { log.warn?.(`[bot] нет токена, ${method} пропущен`); return { ok: false, error_code: 0, description: 'no token' }; },
    };
  }
  const root = `${base.replace(/\/+$/, '')}/bot${token}`;
  /** chat_id личного чата игрока (положительное число) или null — группы, каналы и вызовы без чата. */
  const userChat = (params) => {
    const id = Number(params?.chat_id);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
  };
  /** Вызов с ответом Telegram целиком (см. шапку); сеть упала — error_code 0. */
  async function request(method, params = {}) {
    const chat = userChat(params);
    if (chat && skip(chat)) return { ok: false, error_code: 0, description: 'skipped: blocked' };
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
      return { ok: false, error_code: 0, description: e.message };
    }
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!data?.ok) {
      const code = data?.error_code ?? res.status;
      log.warn?.(`[bot] ${method}: ${data?.description ?? res.status}`);
      if (chat && code === 403) {
        try { onForbidden(chat, String(data?.description ?? '')); } catch (e) { log.warn?.('[bot] отметка 403', e.message); }
      }
      return { ok: false, error_code: code, description: String(data?.description ?? ''), parameters: data?.parameters ?? {} };
    }
    return { ok: true, result: data.result };
  }
  /**
   * Файл в чат: Telegram берёт до 50 МБ. kind — поле и метод: document
   * (sendDocument) или video (sendVideo); extra — остальные параметры.
   * Хуки 403 и skip — как у request. @returns {Promise<{ok, error_code?}>}
   */
  async function upload(chatId, name, data, { kind = 'document', type = '', caption = '', extra = {}, timeout = 120_000 } = {}) {
    if (userChat({ chat_id: chatId }) && skip(chatId)) return { ok: false, error_code: 403 };
    const method = kind === 'video' ? 'sendVideo' : 'sendDocument';
    const form = new FormData();
    form.set('chat_id', String(chatId));
    form.set('caption', caption.slice(0, 1024));
    for (const [k, v] of Object.entries(extra)) if (v != null) form.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    form.set(kind, new Blob([data], { type }), name);
    try {
      const res = await fetch(`${root}/${method}`, { method: 'POST', body: form, signal: AbortSignal.timeout(timeout) });
      const r = await res.json();
      if (r?.ok) return { ok: true };
      log.warn?.(`[bot] ${method}: ${r?.description ?? res.status}`);
      if (r?.error_code === 403 && userChat({ chat_id: chatId })) onForbidden(chatId, String(r.description ?? ''));
      return { ok: false, error_code: r?.error_code ?? res.status };
    } catch (e) {
      log.warn?.(`[bot] ${method}: сеть — ${e.message}`);
      return { ok: false, error_code: 0 };
    }
  }
  /** Документ в чат. @returns {Promise<boolean>} */
  const sendFile = async (chatId, name, data, caption = '') => (await upload(chatId, name, data, { caption })).ok;
  return {
    enabled: true,
    request,
    sendFile,
    upload,
    async call(method, params = {}) {
      const r = await request(method, params);
      return r.ok ? r.result : null;
    },
  };
}
