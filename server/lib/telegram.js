/**
 * Проверка подписи initData от Telegram Mini App.
 *
 * Telegram подписывает данные запуска ключом, выведенным из токена бота:
 *   secret = HMAC_SHA256(key = "WebAppData", msg = токен)
 *   hash   = HMAC_SHA256(key = secret, msg = data_check_string)
 * где data_check_string — все поля, кроме hash, в виде «ключ=значение»,
 * отсортированные и склеенные через перевод строки.
 *
 * Файл чистый: WebCrypto и одно сравнение из node:crypto, — его гоняет и
 * сервер (server/auth.mjs, server/players.mjs), и тесты (tests/server.mjs,
 * tests/api.mjs подписывают initData и виджет через sign*). В браузер не идёт.
 *
 * Подпись сверяется с hash, а возраст — по auth_date (maxAgeSec, сутки):
 * старую подпись не принять. Ослаблять эти проверки нельзя: это весь вход.
 */

import { timingSafeEqual } from 'node:crypto';

const enc = new TextEncoder();

/** Совпадает ли подпись (hex) с присланной — за время, не зависящее от места расхождения. */
function sameSig(sig, hash) {
  const a = Buffer.from(sig, 'utf8'), b = Buffer.from(String(hash).toLowerCase(), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

async function hmac(keyBytes, msgBytes) {
  const key = await crypto.subtle.importKey(
    'raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, msgBytes));
}

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

/** data_check_string по правилам Telegram. */
function checkString(params) {
  const pairs = [];
  for (const [k, v] of params) if (k !== 'hash') pairs.push(`${k}=${v}`);
  pairs.sort();
  return pairs.join('\n');
}

/**
 * @returns {Promise<{ok:true,user:object,startParam:string|null,chatType:string|null}|{ok:false,reason:string}>}
 */
export async function verifyInitData(initData, botToken, { maxAgeSec = 86400, now = Date.now() } = {}) {
  if (!botToken) return { ok: false, reason: 'сервер не настроен: нет токена бота' };
  if (!initData || typeof initData !== 'string') return { ok: false, reason: 'нет initData' };
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return { ok: false, reason: 'нет подписи' };

  const secret = await hmac(enc.encode('WebAppData'), enc.encode(botToken));
  const sig = hex(await hmac(secret, enc.encode(checkString(params))));
  if (!sameSig(sig, hash)) return { ok: false, reason: 'подпись не сошлась' };

  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || now / 1000 - authDate > maxAgeSec) {
    return { ok: false, reason: 'подпись устарела' };
  }

  let user = null;
  try { user = JSON.parse(params.get('user') ?? 'null'); } catch { user = null; }
  if (!user || !Number.isFinite(Number(user.id))) return { ok: false, reason: 'нет пользователя' };

  // chat_type — откуда открыли (group/supergroup — из группы): источник прихода (analytics.sourceOf)
  return { ok: true, user, startParam: params.get('start_param'), chatType: params.get('chat_type') };
}

/**
 * Собрать подписанный initData — для тестов, чтобы не зависеть от
 * настоящего клиента. Поля как у Telegram: user — JSON, auth_date — секунды.
 */
export async function signInitData(fields, botToken) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) {
    params.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  }
  const secret = await hmac(enc.encode('WebAppData'), enc.encode(botToken));
  params.set('hash', hex(await hmac(secret, enc.encode(checkString(params)))));
  return params.toString();
}

/** Имя для таблицы лидеров: как в Telegram, без пустот. */
export function displayName(user) {
  const full = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
  return (full || user.username || `Игрок ${user.id}`).slice(0, 32);
}

/**
 * Подпись виджета «Войти через Telegram» на сайте (telegram.org/js/telegram-widget.js).
 * Не то же, что initData мини-приложения: ключ — SHA-256 токена бота, а
 * строка — все поля, кроме hash, по алфавиту через перевод строки.
 * @returns {Promise<{ok:true,user:object}|{ok:false,reason:string}>}
 */
export async function verifyLoginWidget(data, botToken, { maxAgeSec = 86400, now = Date.now() } = {}) {
  if (!botToken) return { ok: false, reason: 'сервер не настроен: нет токена бота' };
  if (!data || typeof data !== 'object') return { ok: false, reason: 'нет данных входа' };
  const hash = String(data.hash ?? '');
  if (!/^[0-9a-f]{64}$/i.test(hash)) return { ok: false, reason: 'нет подписи' };
  const fields = Object.keys(data).filter((k) => k !== 'hash' && data[k] != null && /^[a-z_]{1,32}$/.test(k)).sort();
  const check = fields.map((k) => `${k}=${data[k]}`).join('\n');
  const key = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(botToken)));
  const sig = hex(await hmac(key, enc.encode(check)));
  if (!sameSig(sig, hash)) return { ok: false, reason: 'подпись не сошлась' };
  const authDate = Number(data.auth_date);
  if (!Number.isFinite(authDate) || now / 1000 - authDate > maxAgeSec) return { ok: false, reason: 'подпись устарела' };
  if (!Number.isFinite(Number(data.id))) return { ok: false, reason: 'нет пользователя' };
  return { ok: true, user: { id: Number(data.id), first_name: data.first_name, last_name: data.last_name, username: data.username, photo_url: data.photo_url } };
}

/** Подписать данные виджета — для тестов. */
export async function signLoginWidget(fields, botToken) {
  const keys = Object.keys(fields).sort();
  const check = keys.map((k) => `${k}=${fields[k]}`).join('\n');
  const key = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(botToken)));
  return { ...fields, hash: hex(await hmac(key, enc.encode(check))) };
}
