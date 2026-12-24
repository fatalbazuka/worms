/**
 * /duellog у админа: разбор дуэли по переписке по истории ходов — чем
 * стрелял, куда пришёл взрыв, здоровье бойцов и где у соперника итог
 * сошёлся иначе. Истина партии — снимок хода (duel_turn.state); здесь
 * видно то, что записал ходивший (cmds: shot и boom — src/net/duel.js).
 */

/**
 * Оружие по номеру — порядок WEAPONS в src/weapons/index.js (он только
 * дописывается). Образ сервера собирается без кода игры (server/Dockerfile
 * копирует только server/), поэтому список повторён руками: добавил оружие
 * в игре — допиши сюда. Нет в списке — печатается «#номер».
 */
export const DUEL_WEAPONS = ['базука', 'граната', 'кассета', 'крот', 'попрыгунчик', 'святая граната', 'динамит',
  'сплит-ракета', 'дробовик', 'магнитная мина', 'бита', 'авиаудар', 'телепорт', 'гиря', 'липучка', 'батут', 'бумеранг',
  'самонаводка', 'пчёлы', 'бур', 'магнит', 'овца', 'лазер', 'ядовитый газ', 'окопаться',
  'перчик', 'вихрь', 'пузырь', 'вантуз', 'рокировка', 'трясучка', 'истукан', 'апперкот',
  'маяк', 'ледышка', 'ком земли', 'вампир', 'кукла вуду', 'цепная молния', 'снежный ком', 'призрак',
  'три семечка', 'штамп', 'ветродуй', 'прыгучее семя', 'холодная пена', 'газировка', 'камертон', 'попкорн',
  'грелка', 'калейдоскоп', 'липкая жвачка', 'луна на резинке', 'музыкальная шкатулка', 'корона конфетти'];

const json = (t) => { try { return JSON.parse(t); } catch { return null; } };

/**
 * Текст разбора: заголовок и по строке на ход (последние 14), до 4000 знаков.
 * @param {object} d строка duel
 * @param {object[]} turns строки duel_turn по порядку
 * @param {(playerId: string) => string} nameOf имя игрока
 */
export function formatDuelLog(d, turns, nameOf) {
  let prev = null;
  const lines = turns.map((t) => {
    const who = nameOf(t.player_id);
    if (t.kind === 'skip') return `${t.n}. ${who}: ход пропущен`;
    const cmds = json(t.cmds) ?? [], st = json(t.state);
    const shots = cmds.filter((c) => c.k === 'shot').map((c) => DUEL_WEAPONS[c.cmd?.weapon] ?? `#${c.cmd?.weapon}`);
    const booms = cmds.filter((c) => c.k === 'boom').map((b) => (b.hits?.length
      ? `задел ${b.hits.map(([i, dmg]) => `#${i} −${dmg}`).join(', ')}`
      : `мимо${b.near != null ? ` (до бойца ${b.near}px, радиус ${b.r})` : ''}`));
    const hp = st?.worms?.map((w) => (w.alive ? w.hp : '†')) ?? [];
    const delta = prev && hp.length === prev.length
      ? hp.map((h, i) => (typeof h === 'number' && typeof prev[i] === 'number' && h !== prev[i] ? `#${i} ${h - prev[i] > 0 ? '+' : ''}${h - prev[i]}` : null)).filter(Boolean).join(', ')
      : '';
    prev = hp;
    const diverged = t.seen_hash && t.hash && t.seen_hash !== t.hash ? ' ⚠️ у соперника итог сошёлся иначе' : '';
    return `${t.n}. ${who}: ${shots.length ? shots.join('+') : 'без выстрела'}`
      + `${booms.length ? ` → ${booms.join('; ')}` : ''}\n   HP ${hp.join('/')}${delta ? ` (${delta})` : ''}${diverged}`;
  });
  const head = `⚔️ Дуэль ${d.id}: ${nameOf(d.p1)} (бойцы #0,#2) — ${d.p2 ? nameOf(d.p2) : '…'} (бойцы #1,#3) · ${d.status} · ход ${d.turn}`;
  return [head, ...(lines.length > 14 ? ['…', ...lines.slice(-14)] : lines)].join('\n').slice(0, 4000);
}
