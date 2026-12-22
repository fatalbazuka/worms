/**
 * Журнал прихода и расхода для счётчиков, которые живут на нескольких
 * устройствах сразу: монеты (core/daily.js) и коробки (core/skins.js).
 *
 * Зачем. Остаток нельзя свести честно: 1000 на одном устройстве и 400 на
 * другом — это «потратил 600» или «заработал 600»? Раньше брали большее, и
 * потраченное возвращалось. Приход и расход каждого устройства, наоборот,
 * только растут, пишет их только оно само — сводятся по большему без потерь.
 *
 * Форма: { b: остаток до начала журнала, g: поколение, d: { устройство:
 * [приход, расход] } }; остаток = b + Σ приход − Σ расход. Сам остаток
 * (coins, boxes) хранится рядом, как раньше: его читают сервер и старые
 * клиенты. Устройств больше DEVICES_MAX — журнал сворачивается в b, и
 * поколение растёт: старшее поколение побеждает целиком.
 *
 * Чистые функции. Зовут: core/daily.js, core/skins.js (свод),
 * platform/daily.js, platform/skins.js (запись), tests/match.mjs.
 */

/**
 * Общая строка серверных начислений (подарки, призы): каждое устройство
 * кладёт их само, но это одни и те же монеты — в журнале они под одним
 * именем и при сведении считаются один раз.
 */
export const SERVER_ROW = 'srv';

/** Столько устройств помним по отдельности: облако Telegram держит 4 КБ на ключ. */
export const DEVICES_MAX = 40;

const int = (v) => Math.max(0, Math.floor(Number(v) || 0));

/** Остаток по журналу. */
export function ledgerSum(led) {
  return led.b + Object.values(led.d).reduce((a, [i, o]) => a + i - o, 0);
}

/** Журнал из хранилища; null — его нет или он битый. */
export function cleanLedger(raw) {
  if (!raw || typeof raw !== 'object' || !raw.d || typeof raw.d !== 'object') return null;
  const d = {};
  for (const [id, v] of Object.entries(raw.d)) if (Array.isArray(v)) d[id] = [int(v[0]), int(v[1])];
  return { b: Math.floor(Number(raw.b) || 0), g: int(raw.g), d };
}

/** Остаток на этом устройстве стал next вместо prev — записать разницу. */
export function noteLedger(prev, next, led, device) {
  let out = cleanLedger(led) ?? { b: prev, g: 0, d: {} };
  // Старый клиент менял остаток мимо журнала — журнал догоняет его
  if (ledgerSum(out) !== prev) out = { ...out, b: out.b + prev - ledgerSum(out) };
  const diff = next - prev;
  if (!diff) return out;
  if (!out.d[device] && Object.keys(out.d).length >= DEVICES_MAX) out = { b: prev, g: out.g + 1, d: {} };
  const [i, o] = out.d[device] ?? [0, 0];
  return { ...out, d: { ...out.d, [device]: diff > 0 ? [i + diff, o] : [i, o - diff] } };
}

/**
 * Свести остатки a и b с их журналами. Без журнала хотя бы с одной стороны —
 * по-старому, больший остаток (журнал подтягивается к нему).
 * @returns {{value:number, led:object}}
 */
export function mergeLedger(a, ledA, b, ledB) {
  const x = cleanLedger(ledA), y = cleanLedger(ledB);
  if (!x || !y) {
    const value = Math.max(a, b);
    const led = x ?? y ?? { b: value, g: 0, d: {} };
    return { value, led: { ...led, b: led.b + value - ledgerSum(led) } };
  }
  if (x.g !== y.g) {
    const led = x.g > y.g ? x : y;
    return { value: Math.max(0, ledgerSum(led)), led };
  }
  const d = { ...x.d };
  for (const [id, [i, o]] of Object.entries(y.d)) {
    const [pi, po] = d[id] ?? [0, 0];
    d[id] = [Math.max(pi, i), Math.max(po, o)];
  }
  const led = { b: Math.max(x.b, y.b), g: x.g, d };
  // Две копии потратили одно и то же врозь — ниже нуля остаток не бывает
  const sum = ledgerSum(led);
  return { value: Math.max(0, sum), led: sum < 0 ? { ...led, b: led.b - sum } : led };
}
