/**
 * Свои победы над боссами пати (worms.raid.v1): сколько раз повален каждый и
 * за сколько кругов в лучшем бою — на устройстве и копией в облаке (store.js).
 * Монеты за босса — раз в день на каждого (core/raid.js RAID_COINS): режим
 * зовёт поиграть со всеми тремя, а не фармить одного.
 *
 * Зовут: scenes/game/raid.js (_raidOver), scenes/menu/raid.js (рекорды),
 * platform/sync.js (syncRaidCloud).
 */
import { RAID_BOSS_IDS, RAID_COINS } from '../core/raid.js';
import { dayKey } from '../core/daily.js';
import { readJson, writeJson, syncCloud } from './store.js';
import { grantCoins } from './daily.js';

const STORE_KEY = 'worms.raid.v1';
const num = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
const day = (v) => (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? v : '');
const clean = (raw) => Object.fromEntries(RAID_BOSS_IDS.map((id) => {
  const r = raw?.[id];
  return [id, { wins: num(r?.wins, 99999), best: num(r?.best, 999), day: day(r?.day) }];
}));

const load = () => readJson(STORE_KEY, clean);
const save = (st) => writeJson(STORE_KEY, st);

/** { crab: {wins, best, day}, … }; best — кругов в лучшей победе, 0 — ещё не повален. */
export const raidRecord = load;

/** Меньше кругов — лучше; ноль — победы ещё не было. */
const fewer = (a, b) => (a && b ? Math.min(a, b) : a || b);

/** Бой окончен. @returns {{coins:number}} монеты за первую сегодня победу над этим боссом */
export function recordRaid(boss, { won, rounds = 0 }) {
  const st = load();
  const r = st[boss];
  if (!won || !r) return { coins: 0 };
  const today = dayKey();
  const coins = r.day < today ? RAID_COINS : 0;
  save({ ...st, [boss]: { wins: r.wins + 1, best: fewer(r.best, num(rounds, 999)), day: coins ? today : r.day } });
  if (coins) grantCoins(coins);
  return { coins };
}

export function syncRaidCloud() {
  return syncCloud(STORE_KEY, {
    load,
    merge: (st, raw) => {
      const c = clean(raw);
      return Object.fromEntries(RAID_BOSS_IDS.map((id) => [id, {
        wins: Math.max(st[id].wins, c[id].wins),
        best: fewer(st[id].best, c[id].best),
        day: st[id].day > c[id].day ? st[id].day : c[id].day,
      }]));
    },
    save,
  });
}
