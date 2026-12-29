/**
 * Общее окружение набора api: поддельный Telegram (tgCalls, tgBlocked, tgMembers),
 * сервер игры на базе в памяти (app, db, server, base), часы сервера (clock, setClock),
 * помощники запросов (call, callAt, hook, calls, signed, login) и check/failures.
 * Зовут: tests/api.mjs (finish) и части tests/api/*.mjs.
 */
import { createServer } from 'node:http';
import { openDb } from '../../server/db.mjs';
import { createApp } from '../../server/index.mjs';
import { signInitData } from '../../server/lib/telegram.js';
import { checker } from '../browser.mjs';
import { COMPAT, COMPAT_HEADER } from '../../server/lib/compat.js';

export const { check, failures } = checker();

// --- поддельный Telegram: запоминает вызовы, отвечает как настоящий ---
export const tgCalls = [];
export const tgBlocked = new Set();      // chat_id, заблокировавшие бота: на них — 403, как у настоящего
export const tgMembers = new Map();      // «чат:пользователь» → статус в группе (getChatMember); нет — member
/** Методы Bot API, на которые Telegram отвечает ошибкой. */
export const tgFail = new Set();
export const fakeTg = createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => { chunks.push(c); });
  req.on('end', () => {
    const method = req.url.split('/').pop();
    // Файл (sendDocument) приходит формой, а не JSON — оставляем как есть
    const body = Buffer.concat(chunks);
    const form = /^multipart/.test(req.headers['content-type'] ?? '');
    const params = form ? { form: body } : body.length ? JSON.parse(body) : {};
    tgCalls.push({ method, params, at: Date.now() });
    if (tgBlocked.has(params.chat_id)) {
      res.writeHead(403, { 'content-type': 'application/json' })
        .end(JSON.stringify({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }));
      return;
    }
    if (tgFail.has(method)) {
      res.writeHead(400, { 'content-type': 'application/json' })
        .end(JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request' }));
      return;
    }
    const result = {
      getMe: { id: 1, is_bot: true, username: 'worms_test_bot' },
      sendMessage: { message_id: tgCalls.length },
      savePreparedInlineMessage: { id: `prep-${tgCalls.length}`, expiration_date: 0 },
      getChatMember: { status: tgMembers.get(`${params.chat_id}:${params.user_id}`) ?? 'member', user: { id: params.user_id } },
    }[method] ?? true;
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, result }));
  });
});
await new Promise((r) => fakeTg.listen(0, '127.0.0.1', r));

export const BOT = '123456:test-token';
export const ADMIN = 777;
export let clock = Date.now();
/** Перевести часы сервера (части не могут присвоить импортированную clock). */
export function setClock(v) { clock = v; }
export const db = openDb(':memory:');
const { mkdtempSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
export const mediaDir = mkdtempSync(`${tmpdir()}/smiles-media-`);
export const app = createApp({
  db, botToken: BOT, mediaDir, adminIds: [ADMIN], publicUrl: 'https://example.test/worms',
  telegramApiBase: `http://127.0.0.1:${fakeTg.address().port}`, now: () => clock,
  log: { warn() {}, log() {}, error: console.error },
});
export const server = createServer(app);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
export const base = `http://127.0.0.1:${server.address().port}`;

export async function call(method, path, body, token, headers = {}, at = base) {
  const res = await fetch(at + path, {
    method,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}), [COMPAT_HEADER]: String(COMPAT), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* не JSON */ }
  // Сообщения о ходе и итоге дуэли уходят после ответа (duels.mjs later) — даём им дойти
  if (method === 'POST' && /^\/api\/duels\/\d+\//.test(path)) await new Promise((r) => setTimeout(r, 40));
  return { status: res.status, data };
}
export const hook = (update, secret = app.webhookSecret) =>
  call('POST', '/api/bot/webhook', update, null, { 'x-telegram-bot-api-secret-token': secret });
export const callAt = call;
export const calls = (method) => tgCalls.filter((c) => c.method === method);
export const signed = (user) => signInitData({ query_id: 'q', user, auth_date: String(Math.floor(clock / 1000)) }, BOT);

export async function login(id, first_name, extra = {}) {
  const r = await call('POST', '/api/telegram', { initData: await signed({ id, first_name, ...extra }) });
  return { token: r.data?.token, player: r.data?.player, status: r.status };
}

/** Погасить сервер и поддельный Telegram, напечатать итог. */
export function finish() {
  server.close();
  fakeTg.close();
  db.close();
  if (failures.length) {
    console.log(`\nПРОВАЛЕНО: ${failures.length} — ${failures.join('; ')}`);
    process.exit(1);
  }
  console.log('\nпроверки сервера пройдены');
}
