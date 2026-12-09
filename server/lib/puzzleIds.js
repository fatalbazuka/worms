/**
 * id задач набора «Задач дня» по сложности и ключи их целей (в том же
 * порядке; core/puzzles.js goalKey — выбор задач дня с разными целями) —
 * пишет tools/puzzles.mjs вместе с src/campaign/puzzleSet.js. Руками не править.
 */
export const PUZZLE_IDS = {
  easy: ['a-e01', 'a-e02', 'a-e03', 'a-e04', 'a-e05', 'a-e06', 'a-e07', 'a-e08', 'a-e09', 'a-e10', 'a-e11', 'a-e12', 'a-e13', 'a-e14', 'a-e15', 'a-e16', 'a-e17', 'a-e18', 'a-e19', 'a-e20', 'a-e21'],
  medium: ['a-m01', 'a-m02', 'a-m03', 'a-m04', 'a-m05', 'a-m06', 'a-m07', 'a-m08', 'a-m09', 'a-m10', 'a-m11', 'a-m12', 'a-m13', 'a-m14', 'a-m15', 'a-m16', 'a-m17', 'a-m18', 'a-m19', 'a-m20', 'a-m21'],
  hard: ['a-h01', 'a-h04', 'a-h08', 'a-h10', 'a-h17', 'a-h20', 'a-h23', 'a-h24', 'a-h25', 'a-h26', 'a-h27', 'a-h28', 'a-h29', 'a-h30', 'a-h31', 'a-h32', 'a-h33', 'a-h34', 'a-h35', 'a-h36', 'a-h37'],
};

export const PUZZLE_GOALS = {
  easy: ['kill', 'kill', 'kill', 'kill', 'kill', 'kill', 'drown', 'kill', 'kill', 'kill', 'kill', 'drown', 'kill', 'kill', 'kill', 'kill', 'drown', 'kill', 'kill', 'kill', 'kill'],
  medium: ['kill', 'kill', 'drown', 'kill', 'kill', 'drown', 'kill', 'kill', 'drown', 'drown', 'drown', 'kill', 'kill', 'kill', 'drown', 'kill', 'kill2', 'kill', 'kill2', 'drown', 'drown'],
  hard: ['kill', 'kill', 'kill', 'kill', 'drown', 'kill', 'kill', 'kill', 'spare', 'kill', 'spare', 'kill', 'kill', 'kill', 'spare', 'spare', 'spare', 'spare', 'spare', 'spare', 'spare'],
};
