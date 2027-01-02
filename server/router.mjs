/**
 * Таблица маршрутов /api/* и лимиты частоты.
 *
 * Маршрут — { method, path, run }:
 *   • path — строка (точное совпадение) или RegExp (совпадение передаётся
 *     в run как match); method '*' — любой метод (тогда run сам решает и
 *     отвечает 404 на чужой метод: так auth идёт раньше разбора метода);
 *   • run({ req, url, ip, match }) → объект ответа (send отдаст его JSON с
 *     кодом 200) или HttpError.
 * Точные пути ищутся первыми, шаблоны — по порядку в таблице; ничего не
 * нашлось — 404 'нет такого адреса'. Вебхук бота и общий лимит записи
 * проверяются раньше таблицы (server/index.mjs).
 *
 * Внутри run порядок «auth → лимит → тело» у каждого маршрута свой и
 * определяет, какой код придёт первым (401, 429 или 413): его не менять.
 * Тело читается в run (readJson, предел — у маршрута, по умолчанию 16 КБ).
 */
import { HttpError, limiter } from './http.mjs';

/** Тексты 429 — ключи перевода в src/i18n/en.js. */
export const TOO_OFTEN = 'слишком часто';
export const TOO_MANY_TRIES = 'слишком много попыток, подожди минуту';

/**
 * Лимиты частоты (в памяти процесса, по настоящим часам):
 *   write — 120 POST/PUT в минуту с адреса (кроме вебхука);
 *   login — loginLimit попыток входа в минуту с адреса (подбор пароля);
 *   promo — 10 попыток промокода в минуту на игрока;
 *   media — 30 файлов в час на игрока; clip — 20 отправок клипа в личку в час на игрока;
 *   duel  — 20 в час на игрока: новые дуэли и бои с боссом, вход по ссылке и «стук» в комнату — один счётчик;
 *   tg    — 30 за 10 минут на игрока: запросы, которые сервер превращает в вызов
 *           Bot API (счёт в звёздах, карточка вызова): иначе один игрок мог бы
 *           выбрать общий лимит бота у Telegram (~30 в секунду) и задержать всем
 *           «твой ход» и напоминания;
 *   boot  — 30 отчётов о запуске за 10 минут с адреса: /api/boot без входа, а живой
 *           запуск шлёт 1–3 отчёта; сверх лимита отчёт молча не пишется (иначе
 *           общим лимитом записи с одного адреса можно было писать ~250 МБ в сутки).
 *   guest — 40 шагов гостя за 10 минут с адреса (/api/guest без входа: устройство
 *           шлёт каждый шаг раз в день);
 *   ask — 30 заявок на вход через бота в минуту с адреса, askpoll — 600 опросов заявки;
 *   report — 30 отчётов об ошибках за 10 минут с адреса (/api/report без входа:
 *           игра сама шлёт не больше 20 за запуск), bug — 5 жалоб за 10 минут;
 *   battle — 60 записей боя за 10 минут с адреса (/api/battle, можно без входа).
 * check(bucket, key, message) — засчитать событие или бросить 429.
 */
export function createLimits({ loginLimit = 10 } = {}) {
  const buckets = {
    write: limiter(120, 60_000),
    login: limiter(loginLimit, 60_000),
    ask: limiter(30, 60_000),
    askpoll: limiter(600, 60_000),
    media: limiter(30, 3600_000),
    clip: limiter(20, 3600_000),
    promo: limiter(10, 60_000),
    duel: limiter(20, 3600_000),
    tg: limiter(30, 600_000),
    boot: limiter(30, 600_000),
    guest: limiter(40, 600_000),
    report: limiter(30, 600_000),
    bug: limiter(5, 600_000),
    battle: limiter(60, 600_000),
  };
  return {
    ...buckets,
    check(bucket, key, message) {
      if (!buckets[bucket].hit(key)) throw new HttpError(429, message);
    },
  };
}

/** 404 для адреса, которого нет (и для чужого метода у маршрута с method '*'). */
export const notFound = () => new HttpError(404, 'нет такого адреса');

/**
 * Собрать диспетчер из таблицы маршрутов.
 * @param {Array<{method: string, path: string|RegExp, run: Function}>} routes
 * @returns {(req, url: URL, ip: string) => Promise<object>}
 */
export function createRouter(routes) {
  const exact = new Map();
  const patterns = [];
  for (const r of routes) {
    if (typeof r.path === 'string') {
      const key = `${r.method} ${r.path}`;
      if (exact.has(key)) throw new Error(`маршрут ${key} задан дважды`);
      exact.set(key, r.run);
    } else patterns.push(r);
  }
  return async function dispatch(req, url, ip) {
    const run = exact.get(`${req.method} ${url.pathname}`);
    if (run) return run({ req, url, ip });
    for (const r of patterns) {
      const match = r.path.exec(url.pathname);
      if (match && (r.method === '*' || r.method === req.method)) return r.run({ req, url, ip, match });
    }
    throw notFound();
  };
}
