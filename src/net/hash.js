/**
 * Свёртки состояния партии. ФОРМАТ ЗАМОРОЖЕН.
 *
 * Обе свёртки сравниваются с чужими, посчитанными другими версиями игры:
 *   • stateHash — живой бой: снимок конца хода летит сопернику с этой
 *     свёрткой (net/session.js), он пересчитывает её у себя и сверяет;
 *   • turnHashOf — дуэли: свёртка каждого хода лежит в базе сервера
 *     (server/duels.mjs), и повтор старой дуэли сверяется с ней.
 * Значит, нельзя менять ни порядок подмешивания полей, ни сами поля, ни
 * LEGACY_WEAPONS, ни mixAmmo — иначе все записанные дуэли «разойдутся», а
 * старый и новый клиент в живом бою будут видеть расхождение на каждом ходу.
 * Новое поле в снимке свёртку не трогает, пока сюда не добавлено.
 *
 * Общий здесь только смеситель (FNV-1a по 32-битным словам); порядок
 * подмешивания каждая свёртка пишет сама, целиком и явно.
 *
 * Экспорты: LEGACY_WEAPONS, mixAmmo, stateHash, turnHashOf. Наружу их отдают
 * protocol.js (stateHash, mixAmmo, LEGACY_WEAPONS — тесты импортируют
 * stateHash оттуда) и duel.js (turnHash(scene) — обёртка над turnHashOf).
 * Модуль-лист: ничего не импортирует, считается и в node.
 */

/** Смеситель FNV-1a: mix(n) подмешивает целое (n | 0), hex() — итог шестнадцатеричной строкой. */
function fnv() {
  let h = 2166136261;
  return {
    mix: (n) => { h ^= n | 0; h = Math.imul(h, 16777619); },
    hex: () => (h >>> 0).toString(16),
  };
}

/**
 * Сколько оружий было до новых стволов (пчёлы, бур, магнит, овца, лазер,
 * газ, щит — всё, что добавлено после). Число заморожено: на нём держится
 * mixAmmo, а с ней — свёртки старых дуэлей.
 */
export const LEGACY_WEAPONS = 18;

/**
 * Патроны в свёртку: старые стволы — все, новые — только если они есть.
 * Иначе у клиента с новыми стволами (нули в хвосте) свёртка расходилась
 * со старой на тех же патронах — и ходы старых дуэлей «не сходились».
 * null (бесконечно) подмешивается как −1.
 */
export function mixAmmo(mix, row) {
  row.forEach((n, i) => { if (i < LEGACY_WEAPONS || n) mix(n === null ? -1 : n); });
}

/**
 * Короткая свёртка снимка (captureState) — живой бой сверяет её у обоих,
 * чтобы замечать расхождение раньше, чем оно станет заметным игроку.
 * Порядок: ход, команда, боец, ветер; бойцы (x, y, здоровье, жив, окоп → 7);
 * патроны (mixAmmo); облака газа (x, y, ходы); строка terrain.hash() по символам.
 */
export function stateHash(state) {
  const { mix, hex } = fnv();
  mix(state.turn);
  mix(state.team);
  mix(state.worm);
  mix(state.wind);
  for (const w of state.worms) { mix(w.x); mix(w.y); mix(w.hp); mix(w.alive ? 1 : 0); if (w.guard) mix(7); }
  for (const row of state.ammo) mixAmmo(mix, row);
  for (const g of state.gas ?? []) { mix(g.x); mix(g.y); mix(g.turns); }
  // Журнал взрывов в свёртку не идёт: у принявшего он уже пуст. Сверяется
  // результат — то, во что земля превратилась.
  for (const ch of state.terrain ?? '') mix(ch.charCodeAt(0));
  return hex();
}

/**
 * Свёртка итога хода дуэли по снимку state (captureState) и земле terrain
 * ({width, height, solid}): очередь, ветер, конец партии, бойцы (координаты
 * и здоровье по целым), патроны, ящики, мины, батуты, газ и земля. Земля —
 * не верхняя кромка (terrain.hash), а этажи: по каждому восьмому столбцу,
 * начиная с четвёртого, — где твердь сменяется пустотой, первые восемь раз
 * сверху.
 */
export function turnHashOf(s, terrain) {
  const { mix, hex } = fnv();
  mix(s.turn); mix(s.team); mix(s.worm); mix(s.wind); mix(s.over ? 1 : 0);
  for (const w of s.worms) { mix(w.x); mix(w.y); mix(w.hp); mix(w.alive ? 1 : 0); if (w.guard) mix(7); }
  for (const row of s.ammo) mixAmmo(mix, row);
  for (const c of s.crates) { mix(c.x); mix(c.y); mix(c.weapon ?? -1); }
  for (const m of s.mines) { mix(m.x); mix(m.y); mix(m.armed ? 1 : 0); }
  for (const sp of s.springs) { mix(sp.x); mix(sp.y); mix(sp.uses ?? -1); }
  for (const g of s.gas ?? []) { mix(g.x); mix(g.y); mix(g.turns); }
  const t = terrain;
  for (let x = 4; x < t.width; x += 8) {
    let was = 0, flips = 0;
    for (let y = 0; y < t.height && flips < 8; y++) {
      const v = t.solid[y * t.width + x];
      if (v !== was) { mix(y); was = v; flips++; }
    }
  }
  return hex();
}
