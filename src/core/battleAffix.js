/**
 * Аффикс боя: одно особое правило на обычный бой (дуэль по переписке
 * правил 8+, живой бой, «Лобби», бой с ботом). Здесь — только данные и
 * выбор: что за аффиксы, какой выпал этому бою. Живёт он в
 * entities/BattleAffix.js (сцена), выбирается в game/setup.js
 * (_buildBattleAffix).
 *
 * Где включён — решает описание партии: rules.affix (core/match.js):
 *   true    — выбрать от зерна (pickBattleAffix);
 *   'id'    — именно этот (тесты, tools/sim); 'none' — без аффикса;
 *   false / нет поля — без аффикса (обучение, «Задачи дня», кампании,
 *           «Подъём», испытания, «Башня дня», дуэли правил < 8).
 * Адрес ?affix=id (или none) перекрывает выбор от зерна там, где аффикс
 * вообще включён — так тесты фиксируют аффикс у обоих клиентов.
 *
 * ДЕТЕРМИНИЗМ. Выбор — одно число своего потока subRng(seed, AFFIX_SALT)
 * (core/rng.js, таблица потоков): у обоих клиентов, в записи дуэли и у
 * бота выходит одно и то же. Порядок ROTATION — часть выбора: дописывать
 * только в конец (иначе у идущих живых партий старых клиентов разъедется
 * — партии поднимают COMPAT, но и дуэли по переписке хранят только зерно).
 *
 * Строки name и tip — ключи перевода (src/i18n/en.js).
 * Экспорты: BATTLE_AFFIXES, ROTATION, AFFIX_SALT, NO_AFFIX_SHARE,
 * pickBattleAffix. Модуль без импортов сцены: его читают node-тесты.
 */
import { subRng } from './rng.js';

/** Соль потока выбора аффикса (core/rng.js). */
export const AFFIX_SALT = 0xaf1c;

/** Доля боёв без аффикса — «обычный бой», чтобы база оставалась. */
export const NO_AFFIX_SHARE = 0.2;

/**
 * Аффиксы боя. icon — эмодзи (assets/emoji, ключ emoji_<icon>); isles —
 * только на карте с парящими островками (terrain.islands).
 */
export const BATTLE_AFFIXES = {
  isles: {
    icon: 'palm', name: 'Плывущие острова', isles: true,
    tip: 'Островки переезжают между ходами, бойцы едут на них. Стрелка — куда дальше.',
  },
  height: {
    icon: 'mountain', name: 'Сила высоты',
    tip: 'Бьёшь сверху — +25% урона тем, кто заметно ниже тебя.',
  },
  source: {
    icon: 'herb', name: 'Источник',
    tip: 'Закончи ход у источника 🌿 — вылечишься на 12.',
  },
  gale: {
    icon: 'tornado', name: 'Шторм',
    tip: 'Ветер сильный и в каждый твой ход дует в другую сторону.',
  },
  fragile: {
    icon: 'rock', name: 'Хрупкая земля',
    tip: 'Воронки в полтора раза больше: укрытия тают быстро.',
  },
  mines: {
    icon: 'skull', name: 'Минное поле',
    tip: 'С начала боя на карте лежат мины. Смотри под ноги.',
  },
  meteors: {
    icon: 'comet', name: 'Метеориты',
    tip: 'Каждые три хода падают метеориты. Метка ⚠️ — за круг до удара.',
  },
  storm: {
    icon: 'zap', name: 'Гроза',
    tip: 'Молния бьёт туда, где стоит самый высокий боец. Метка — за круг до удара.',
  },
  gravity: {
    icon: 'cyclone', name: 'Скачок гравитации',
    tip: 'Каждый четвёртый ход тяжесть вдвое слабее — всё летит выше.',
  },
};

/**
 * Порядок выбора от зерна. Только дописывать в конец; недоделанный
 * аффикс сюда не попадает.
 */
export const ROTATION = ['isles', 'height', 'source', 'gale', 'fragile', 'mines', 'meteors', 'storm', 'gravity'];

/**
 * Аффикс боя по зерну. hasIsles — есть ли на карте парящие островки
 * (без них «Плывущие острова» не выпадают). null — обычный бой.
 */
export function pickBattleAffix(seed, { hasIsles = false } = {}) {
  const r = subRng(seed >>> 0, AFFIX_SALT)();
  if (r < NO_AFFIX_SHARE) return null;
  const pool = ROTATION.filter((id) => hasIsles || !BATTLE_AFFIXES[id].isles);
  if (!pool.length) return null;
  const k = Math.min(pool.length - 1, Math.floor(((r - NO_AFFIX_SHARE) / (1 - NO_AFFIX_SHARE)) * pool.length));
  return pool[k];
}

/**
 * Какой аффикс у этого боя. rules — правила партии, seed — зерно,
 * forced — перекрытие из адреса (?affix=…) или null.
 */
export function battleAffixOf(rules, seed, { hasIsles = false, forced = null } = {}) {
  const want = rules?.affix;
  if (!want || want === 'none') return null;
  if (typeof want === 'string') return BATTLE_AFFIXES[want] ? want : null;
  if (forced === 'none') return null;
  if (forced && BATTLE_AFFIXES[forced] && (hasIsles || !BATTLE_AFFIXES[forced].isles)) return forced;
  return pickBattleAffix(seed, { hasIsles });
}
