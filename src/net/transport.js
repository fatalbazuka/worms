/**
 * Транспорт сетевой игры.
 *
 * Сессия ничего не знает про то, как ходят сообщения — ей нужен объект с
 * connect/send/close. Благодаря этому весь сетевой слой проверяется без
 * интернета: ChannelTransport гоняет сообщения между вкладками одного
 * браузера, а рабочий транспорт (Supabase Realtime) подставляется потом
 * той же парой методов. Выбирает транспорт net/connect.js; тесты
 * подставляют свой через window.WORMS_TRANSPORT.
 *
 * Контракт: async connect(room, onMessage) — канал 'worms:<room>' (лобби —
 * room 'lobby'), ошибка — исключением; send(msg); close(); необязательный
 * reconnect() — подтолкнуть сокет после фона (NetSession.resume).
 *
 * Формат сообщения: { type, from, ... }. Поле from проставляет транспорт —
 * случайный id самого транспорта, а не игрока: своё поле from в сообщении
 * затрётся. Своё же сообщение транспорт игроку не возвращает.
 *
 * Здесь же две мелочи без своего дома: randomId (id транспорта и сессии)
 * и copyText (буфер обмена для ссылок — GameScene, MenuScene, invite.js);
 * randomRoom — реэкспорт из rooms.js под старым путём.
 */

/**
 * Транспорт между вкладками одного браузера.
 *
 * Это не заглушка: на одном компьютере в двух вкладках так реально можно
 * играть вдвоём, и на нём же гоняются тесты.
 */
export class ChannelTransport {
  constructor() {
    this.id = randomId();
  }

  async connect(room, onMessage) {
    this.channel = new BroadcastChannel(`worms:${room}`);
    this.channel.onmessage = (e) => {
      const msg = e.data;
      if (!msg || msg.from === this.id) return;   // своё эхо не слушаем
      onMessage(msg);
    };
    return this;
  }

  send(msg) {
    this.channel?.postMessage({ ...msg, from: this.id });
  }

  /** Есть ли связь у нас самих (session.js: молчит соперник или пропала своя сеть). */
  alive() { return Boolean(this.channel); }

  close() {
    if (this.channel) {
      this.channel.onmessage = null;
      this.channel.close();
      this.channel = null;
    }
  }
}

/**
 * Транспорт через Supabase Realtime Broadcast.
 *
 * Важное: используется ТОЛЬКО broadcast — сообщения проходят через сервис
 * и нигде не сохраняются. Ни одной таблицы не читается и не создаётся,
 * SQL не выполняется, миграций нет, presence нет. Ключ нужен публичный
 * (publishable или anon). Событие broadcast — 'msg', payload — само
 * сообщение с from: так слушают все выпущенные клиенты.
 *
 * Каждый транспорт — свой клиент и свой сокет (лобби и партия — два).
 */
export class SupabaseTransport {
  constructor({ url, keys, createClient }) {
    this.id = randomId();
    this.url = url;
    this.keys = keys.filter(Boolean);
    this.createClient = createClient;
  }

  async connect(room, onMessage) {
    this.closed = false;
    // Ключей может быть два: новый publishable и старый anon. Проекты
    // разного возраста принимают на Realtime разные, поэтому пробуем по
    // очереди — иначе «онлайн не работает» без единого внятного признака.
    let last = null;
    for (const key of this.keys) {
      try {
        await this._connectWith(key, room, onMessage);
        if (!this.closed) return this;
        last = new Error('Realtime: CLOSED');
      } catch (e) {
        last = e;
      }
      this._teardown();
      // Закрыли посреди рукопожатия (ушли в меню): следующий ключ не
      // пробуем — иначе транспорт ожил бы после close() на свежем сокете
      if (this.closed) break;
    }
    throw last ?? new Error('нет ключей для Realtime');
  }

  async _connectWith(key, room, onMessage) {
    const client = this.createClient(this.url, key, {
      realtime: { params: { eventsPerSecond: 20 } },
    });
    this.client = client;
    this.channel = client.channel(`worms:${room}`, {
      config: { broadcast: { self: false } },
    });
    this.channel.on('broadcast', { event: 'msg' }, ({ payload }) => {
      if (!payload || payload.from === this.id) return;
      onMessage(payload);
    });

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('нет ответа от Realtime')), 10000);
      this.channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') { clearTimeout(timer); resolve(); }
        // CLOSED приходит и на наш собственный close() — тогда таймер не ждём
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || (status === 'CLOSED' && this.closed)) {
          clearTimeout(timer);
          reject(new Error(`Realtime: ${status}`));
        }
      });
    });
  }

  send(msg) {
    this.channel?.send({ type: 'broadcast', event: 'msg', payload: { ...msg, from: this.id } });
  }

  /** Жив ли свой сокет: сердцебиение Realtime замечает обрыв за минуту. */
  alive() {
    const rt = this.client?.realtime;
    return typeof rt?.isConnected === 'function' ? rt.isConnected() : Boolean(rt);
  }

  /**
   * Вернулись из фона: iOS убивает сокет у свёрнутого приложения. Клиент
   * Realtime переподключается сам, но не сразу — подталкиваем. Каналы
   * при этом переподписываются автоматически.
   */
  reconnect() {
    const rt = this.client?.realtime;
    if (!rt) return;
    try {
      if (typeof rt.isConnected === 'function' && rt.isConnected()) return;
      rt.connect();
    } catch (e) {
      console.warn('[net] переподключение', e);
    }
  }

  close() {
    this.closed = true;
    this._teardown();
  }

  /** Погасить канал и сокет. Без этого клиент долбится в сокет вечно, даже когда мы уже сдались и играем локально. */
  _teardown() {
    this.channel?.unsubscribe();
    this.client?.removeAllChannels();
    this.client?.realtime?.disconnect();
    this.channel = null;
    this.client = null;
  }
}

// ------------------------------------------------------------- мелочи

/** Случайный идентификатор, до 12 знаков [0-9a-z]. */
export function randomId() {
  return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
}

/**
 * Скопировать текст в буфер. Современный способ работает не везде
 * (нужен https и разрешение), поэтому есть старый запасной.
 */
export function copyText(text) {
  try {
    const clip = globalThis.navigator?.clipboard;
    if (clip?.writeText) {
      // Отказ приходит не исключением, а отвергнутым обещанием (нет
      // разрешения, вкладка не в фокусе) — тогда старым способом
      clip.writeText(text).catch(() => legacyCopy(text));
      return true;
    }
  } catch { /* ниже — старый способ */ }
  // Буфера нет совсем (страница по http, старый WebView)
  return legacyCopy(text);
}

function legacyCopy(text) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    return true;
  } catch {
    return false;
  }
}

/** Код комнаты для ссылки: короткий, без похожих друг на друга символов. */
export { randomRoom } from './rooms.js';
