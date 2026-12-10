/**
 * Реестр аффиксов боя: id (core/battleAffix.js BATTLE_AFFIXES) → объект с
 * хуками (entities/BattleAffix.js — какие и когда зовутся). Новый аффикс —
 * свой файл здесь, строка импорта и id в конец ROTATION.
 * Зовёт: entities/BattleAffix.js.
 */
import { isles } from './isles.js';
import { height } from './height.js';
import { source } from './source.js';
import { gale } from './gale.js';
import { fragile } from './fragile.js';
import { mines } from './mines.js';
import { meteors } from './meteors.js';
import { storm } from './storm.js';
import { gravity } from './gravity.js';

export const IMPLS = {
  isles,
  height,
  source,
  gale,
  fragile,
  mines,
  meteors,
  storm,
  gravity,
};
