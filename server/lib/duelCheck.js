/**
 * Подозрительные ходы дуэли: снимок хода против предыдущего снимка.
 *
 * suspicions(prev, state, {n, team, cmds}) → string[] — причины словами для
 * админа (пусто — всё обычно). Зовёт server/duels.mjs record(); сводка — reports.mjs.
 *
 * Ход при этом НЕ отклоняется: бой сервер не считает, а редкий честный ход
 * тоже сюда попадёт (двое утонули от одного взрыва). Сначала копим и смотрим.
 * Лечение не проверяем: «Вуду» меняет здоровье бойцов местами.
 */
const FULL = 100;          // CFG.MAX_HEALTH
const BIG_KILL = 150;      // столько здоровья у двоих, выбитых за один ход, — уже редкость
const FLOOD_TURN = 10;     // с этого хода поднимается вода и топит без выстрела

/**
 * @param {object|null} prev снимок прошлого хода (null — хода ещё не было)
 * @param {object} state присланный снимок
 * @param {{n: number, team: number, cmds: object[]}} o ход, команда приславшего (0 | 1), приказы
 */
export function suspicions(prev, state, { n, team, cmds }) {
  const out = [];
  const now = state.worms;
  const was = Array.isArray(prev?.worms) ? prev.worms : now.map(() => ({ hp: FULL, alive: true }));
  if (now.length !== was.length) return [`бойцов было ${was.length}, стало ${now.length}`];
  if (now.some((w) => !w || !Number.isFinite(w.hp) || w.hp < 0 || w.hp > FULL)) out.push('здоровье вне 0–100');
  if (now.some((w, i) => w?.alive && !was[i]?.alive)) out.push('погибший боец снова жив');
  // Соперники приславшего, погибшие за этот ход
  const killed = was.filter((w, i) => i % 2 !== team && w?.alive && !now[i]?.alive);
  const hp = killed.reduce((a, w) => a + (Number(w.hp) || 0), 0);
  if (killed.length > 1 && hp >= BIG_KILL) out.push(`за один ход выбиты двое со здоровьем ${hp} на двоих`);
  const traps = [prev?.gas, prev?.fire, prev?.mines].some((x) => x?.length) || prev?.affix;
  if (killed.length && n < FLOOD_TURN && !traps && !cmds.some((c) => c?.k === 'shot')) out.push('соперник погиб, а выстрела не было');
  return out;
}
