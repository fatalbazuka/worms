/**
 * Рекорд «Осады» (worms.siege.v1): сколько волн отбито за один забег и
 * сколько чудищ повалено в лучшем — на устройстве и копией в облаке
 * (store.js). Сведение — максимум. Правила — core/siege.js.
 *
 * Рекорд и монеты пишутся после каждой волны (scenes/game/siege.js): забег
 * длинный, и закрытое приложение не должно его стирать. Забег «Осады недели»
 * ждёт отправки в worms.siege.send.v1 (только на устройстве): не ушёл из-за
 * связи — уйдёт с экрана «Осада». Сервер хранит лучший, повтор безопасен.
 */
import { siegeCoins, weekKey } from '../core/siege.js';
import { dayKey } from '../core/daily.js';
import { submitSiege } from '../net/server.js';
import { readJson, writeJson, syncCloud } from './store.js';
import { grantCoins } from './daily.js';

const STORE_KEY = 'worms.siege.v1';
const SEND_KEY = 'worms.siege.send.v1';
const num = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
const clean = (raw) => ({ best: num(raw?.best, 999), kills: num(raw?.kills, 99999), runs: num(raw?.runs, 99999) });

const load = () => readJson(STORE_KEY, clean);
const save = (st) => writeJson(STORE_KEY, st);

export const siegeRecord = load;

/**
 * Отбитые волны — в рекорд, монеты за новые — сразу в кошелёк.
 * done — забег окончен (считаем его), иначе волна посреди забега.
 * @returns {{coins:number, best:number}}
 */
export function recordSiege(waves, kills, { done = true } = {}) {
  const st = load();
  const coins = siegeCoins(waves, st.best);
  save({ best: Math.max(st.best, waves), kills: Math.max(st.kills, kills), runs: st.runs + (done ? 1 : 0) });
  if (coins) grantCoins(coins);
  return { coins, best: Math.max(st.best, waves) };
}

/** Запомнить забег недели {week, waves, kills} до отправки: лучший из неотправленных. */
export function keepSiegeRun(run) {
  try {
    const was = JSON.parse(localStorage.getItem(SEND_KEY) ?? 'null');
    if (was?.week === run.week && was.waves > run.waves) return;
    localStorage.setItem(SEND_KEY, JSON.stringify(run));
  } catch { /* инкогнито */ }
}

/** Отправить запомненный забег. @returns {Promise<object|null>} таблица недели; null — нечего или не вышло */
export async function sendSiegeRun() {
  let run = null;
  try { run = JSON.parse(localStorage.getItem(SEND_KEY) ?? 'null'); } catch { /* битая запись */ }
  if (!run) return null;
  const res = run.week === weekKey(dayKey()) ? await submitSiege(run) : {};
  if (res) try { localStorage.removeItem(SEND_KEY); } catch { /* инкогнито */ }
  return res?.week ? res : null;
}

export function syncSiegeCloud() {
  return syncCloud(STORE_KEY, {
    load,
    merge: (st, raw) => {
      const c = clean(raw);
      return { best: Math.max(st.best, c.best), kills: Math.max(st.kills, c.kills), runs: Math.max(st.runs, c.runs) };
    },
    save,
  });
}
