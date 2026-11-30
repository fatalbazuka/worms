/**
 * Мониторинг багов на стороне игры: ошибки после загрузки, рассинхрон и
 * «Сообщить о баге». Сервер — server/reports.mjs (POST /api/report, /api/bug);
 * админ смотрит /errors в боте, жалобы приходят ему сразу.
 *
 * До меню ошибки ловит журнал запусков (index.html, window.__BOOT); здесь —
 * всё, что после: installErrorReports() из main.js слушает error и
 * unhandledrejection, но молчит, пока __BOOT не дошёл до меню (иначе одно и
 * то же ушло бы дважды).
 *
 * Экспорт: installErrorReports, reportProblem(kind, message, detail) — kind
 * 'error' | 'desync' (зовут net/duel.js, net/session.js, net/party.js),
 * sendBug(text) — жалоба (AccountDialog, «⋯» в бою), gameContext() — где игрок.
 * В каждом отчёте — версия сборки (window.WORMS_VERSION, пишет
 * deploy/40-worms-env.sh), экран и телефон.
 *
 * Подводные камни: за запуск — не больше MAX_SENT отчётов, одинаковое
 * сообщение — один раз (зависший цикл не завалит сервер); recent хранит
 * последние ошибки — их видно в жалобе. Модуль не должен сам бросать: отчёт
 * об ошибке, который падает, хуже, чем его отсутствие.
 */
import { apiBase } from '../net/server.js';

const MAX_SENT = 20;
const seen = new Set();
const recent = [];
let sent = 0;

export const version = () => String(globalThis.WORMS_VERSION ?? 'dev');

/** Где сейчас игрок: раздел меню или бой (режим и ход). */
export function gameContext() {
  try {
    const game = globalThis.__WORMS__;
    const g = game?.scene?.getScene('Game');
    if (g?.sys?.isActive()) {
      const m = g.match ?? {};
      return `бой ${m.mode ?? '?'}${m.party ? ' компания' : ''}${m.shape ? ` ${m.shape}` : ''} · ход ${g.turn?.turnNumber ?? '?'}`;
    }
    const menu = game?.scene?.getScene('Menu');
    return `меню ${menu?.section?.name ?? '?'}`;
  } catch { return '?'; }
}

function token() {
  // Тот же ключ, что у net/server.js (вход в аккаунт)
  try { return JSON.parse(localStorage.getItem('worms.account.v1') ?? 'null')?.token ?? null; } catch { return null; }
}

function post(path, body) {
  const headers = { 'content-type': 'application/json' };
  const t = token();
  if (t) headers.authorization = `Bearer ${t}`;
  return fetch(`${apiBase()}${path}`, { method: 'POST', headers, body: JSON.stringify(body), keepalive: true });
}

/** Отчёт об ошибке или рассинхроне. Не бросает. */
export function reportProblem(kind, message, detail = null) {
  try {
    const msg = String(message ?? '').slice(0, 500);
    if (!msg) return;
    const screen = gameContext();
    recent.push({ kind, message: msg.slice(0, 160), screen, at: Date.now() });
    if (recent.length > 8) recent.shift();
    const key = `${kind}:${msg.split('\n')[0]}`;
    if (seen.has(key) || sent >= MAX_SENT) return;
    seen.add(key);
    sent++;
    post('/report', { kind, message: msg, detail, version: version(), screen, ua: navigator.userAgent })
      .catch(() => {});
  } catch { /* отчёт не должен ронять игру */ }
}

/** Слушать ошибки игры после загрузки (до меню их ловит журнал запусков). */
export function installErrorReports() {
  const booted = () => Boolean(globalThis.__BOOT?.done);
  window.addEventListener('error', (e) => {
    if (!booted()) return;
    const t = e.target;
    if (t && t !== window && (t.src || t.href)) {
      reportProblem('error', `load ${t.src || t.href}`);
      return;
    }
    const where = `${String(e.filename || '').split('/').slice(-2).join('/')}:${e.lineno}:${e.colno}`;
    reportProblem('error', `${e.message || e.error} @ ${where}`, e.error?.stack ? String(e.error.stack).slice(0, 3000) : null);
  }, true);
  window.addEventListener('unhandledrejection', (e) => {
    if (!booted()) return;
    const r = e.reason;
    reportProblem('error', `promise ${(r && r.message) || r}`, r?.stack ? String(r.stack).slice(0, 3000) : null);
  });
}

/**
 * Жалоба игрока. @returns {Promise<void>} отклоняется с понятным текстом,
 * если не дошло (показать игроку).
 */
export async function sendBug(text) {
  let res;
  try {
    res = await post('/bug', {
      text, version: version(), screen: gameContext(), ua: navigator.userAgent,
      extra: { recent: recent.slice(-5), size: `${innerWidth}x${innerHeight}` },
    });
  } catch { throw new Error('сервер недоступен — попробуй позже'); }
  if (!res.ok) {
    let err = null;
    try { err = (await res.json())?.error; } catch { /* — */ }
    throw new Error(err || `сервер ответил ${res.status}`);
  }
}
