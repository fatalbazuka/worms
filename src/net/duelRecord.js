/**
 * Запись хода дуэли: сколько шагов влезет в запрос и как проредить лишние.
 *
 * Чистые функции без сцены и сети — считаются и в node. Зовёт их
 * DuelSession (net/duel.js) перед отправкой хода; duel.js реэкспортирует
 * movesBudget и thin под старым путём.
 *
 * Запись хода — массив cmds со временем от начала хода (at, мс):
 *   {k:'move', at, m}       — живой ход (protocol.captureMove);
 *   {k:'shot', at, cmd}     — приказ на выстрел (protocol.captureCommand);
 *   {k:'split', at, turn, t} — деление ракеты в полёте;
 *   {k:'boom', at, x, y, r, hits, near} — взрыв, только для разбора (/duellog).
 * Сервер берёт не больше 600 записей и 96 КБ на ход (server/duels.mjs).
 */

/** Минимальный бюджет шагов в записи хода и значение thin() по умолчанию. */
export const MAX_MOVES = 160;

/**
 * Сколько шагов влезет в запрос: сервер берёт ход до 96 КБ, снимок
 * поля тоже там. Шаг в JSON — около 150 байт. От MAX_MOVES до 400.
 */
export function movesBudget(state) {
  const room = 80_000 - JSON.stringify(state ?? {}).length;
  return Math.max(MAX_MOVES, Math.min(400, Math.floor(room / 150)));
}

/**
 * Шагов слишком много — прореживаем, но так, чтобы движение не пропадало:
 * всегда остаются первый и последний шаг, смена троса, повиса, оружия и
 * бойца (раньше прореживание выкидывало их, и рывок по тросу в повторе
 * исчезал), шаг прямо перед выстрелом и делением ракеты. Из остальных —
 * сначала уходят те, где боец стоял и только вёл прицел, потом — через один.
 * Не-шаги (выстрел, деление, взрыв) остаются все и на своих местах.
 */
export function thin(cmds, max = MAX_MOVES) {
  const moves = cmds.filter((c) => c.k === 'move');
  if (moves.length <= max) return cmds;
  const keep = new Set();
  const key = (m) => `${m.worm}|${m.zip}|${m.hang}|${m.weapon}`;
  moves.forEach((c, i) => {
    const prev = moves[i - 1], next = moves[i + 1];
    if (!prev || !next || key(prev.m) !== key(c.m) || key(next.m) !== key(c.m)) keep.add(c);
  });
  cmds.forEach((c, i) => {
    if (c.k === 'move' || i === 0) return;
    const before = cmds.slice(0, i).findLast((x) => x.k === 'move');
    if (before) keep.add(before);
  });
  // Остальные: сперва — где боец сдвинулся, потом — где только целился
  const rest = moves.filter((c) => !keep.has(c));
  const moved = rest.filter((c) => {
    const p = moves[moves.indexOf(c) - 1]?.m;
    return p && (p.x !== c.m.x || p.y !== c.m.y);
  });
  const still = rest.filter((c) => !moved.includes(c));
  for (const group of [moved, still]) {
    const room = max - keep.size;
    if (room <= 0) break;
    if (group.length <= room) { group.forEach((c) => keep.add(c)); continue; }
    const step = group.length / room;
    for (let j = 0; j < room; j++) keep.add(group[Math.floor(j * step)]);
  }
  return cmds.filter((c) => c.k !== 'move' || keep.has(c));
}
