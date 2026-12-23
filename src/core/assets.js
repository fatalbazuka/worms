import { SPRITE_META } from './sprite-meta.js';
import { BIOMES } from './biomes.js';
import { SKINS } from './skins.js';

/**
 * Манифест спрайтов.
 *
 * Содержимое assets/ собирается из рипов Worms Armageddon скриптом
 * tools/build_assets.py — он же выписывает размеры кадров в sprite-meta.js.
 * Пересобрать: `python3 tools/build_assets.py`.
 *
 * Любого файла может не быть — тогда движок молча рисует цветной
 * плейсхолдер, и игра остаётся играбельной.
 *
 * Платформенный модуль: манифест (IMAGES, SHEETS, EMOJI, UI_ART, meta,
 * rotFrame) чистый, а has, fitScale и weaponIcon требуют сцены Phaser
 * (scene.textures), missing заполняет BootScene. В node-тестах импорт
 * безопасен, звать помощники с текстурами — нет.
 *
 * Зовут: BootScene (загрузка по манифесту: до меню — forMenu, остальное
 * фоном, reportBattleAssets), GameScene.preload (watchBattleAssets — ждёт
 * боевые картинки), сущности и UI (has, meta, fitScale, weaponIcon,
 * rotFrame), tests/match.mjs (EMOJI).
 *
 * ИНВАРИАНТЫ: каждый ключ текстуры, который рисуют сущности и UI, объявлен
 * здесь; всё, что рисует меню, проходит forMenu() (иначе меню покажется
 * без картинки, пока бой догружается); значок достижения — имя из EMOJI
 * (сверяет tests/match.mjs);
 * ROT_FRAMES/ROT_ZERO_FRAME соответствуют нарезке поворотных листов.
 */

/**
 * Адрес файла из assets/ с отпечатком сборки картинок (?v=…, window.WORMS_ASSETS
 * из env.js; пишут deploy/40-worms-env.sh и tools/build.mjs). Картинки
 * кэшируются на неделю, а имена у них без хэшей: без отпечатка
 * перерисованный скин неделю оставался у игроков старым. Отпечатка нет
 * (npm run dev, тесты) — адрес как есть.
 */
export function assetUrl(path) {
  const v = globalThis.WORMS_ASSETS;
  return v ? `${path}${path.includes('?') ? '&' : '?'}v=${encodeURIComponent(v)}` : path;
}

/** Одиночные картинки. */
export const IMAGES = {
  grave: 'assets/grave.png',
  crate_weapon: 'assets/crate_weapon.png',
  crate_health: 'assets/crate_health.png',
  crate_chute: 'assets/crate_chute.png',
  worm_chute: 'assets/worm_chute.png',
  crosshair_0: 'assets/crosshair_0.png',
  crosshair_1: 'assets/crosshair_1.png',
  icon_bazooka: 'assets/icon_bazooka.png',
  icon_grenade: 'assets/icon_grenade.png',
  icon_cluster: 'assets/icon_cluster.png',
  icon_mole: 'assets/icon_mole.png',
  icon_banana: 'assets/icon_banana.png',
  icon_holy: 'assets/icon_holy.png',
  // Нарисованные фоны мест (tools/build_location_art.py): bg_<вид башни>
  ...Object.fromEntries(['classic', 'ice', 'lava', 'space', 'wind'].map((id) => [`bg_${id}`, `assets/bg/${id}.jpg`])),
  icon_dynamite: 'assets/icon_dynamite.png',
  icon_mine: 'assets/icon_mine.png',
  icon_airstrike: 'assets/icon_airstrike.png',
  icon_shotgun: 'assets/icon_shotgun.png',
  icon_bat: 'assets/icon_bat.png',
  icon_teleport: 'assets/icon_teleport.png',
  icon_mortar: 'assets/icon_mortar.png',
};

/**
 * Своё оружие и предметы (tools/build_items.py): по картинке на штуку.
 * hand_<id> — оружие в перчатке: значок арсенала и то, что боец держит;
 * shot_<id> — снаряд в полёте, мина, ящик, парашют, крюк. Где своей
 * картинки нет, остаётся прежняя.
 */
const HANDS = ['bazooka', 'grenade', 'cluster', 'mole', 'banana', 'holy', 'dynamite', 'mine',
  'airstrike', 'shotgun', 'bat', 'teleport', 'mortar', 'hook', 'weight', 'sticky', 'spring',
  'pepper', 'twister', 'bubble', 'plunger', 'swap', 'quake', 'statue', 'uppercut'];
const SHOTS = ['bazooka', 'grenade', 'cluster', 'bomblet', 'mole', 'banana', 'holy', 'dynamite',
  'mine', 'mine_on', 'mortar', 'airmissile', 'crate_weapon', 'crate_health', 'chute', 'hook',
  'weight', 'sticky', 'spring', 'rock', 'snowball', 'fireball',
  'pepper', 'twister', 'bubble', 'plunger', 'statue'];
for (const id of HANDS) IMAGES[`hand_${id}`] = `assets/items/hand_${id}.png`;
for (const id of SHOTS) IMAGES[`shot_${id}`] = `assets/items/shot_${id}.png`;
// Нарисованные отдельно (tools/build_new_weapons.py): бумеранг, самонаводка
// и попрыгунчик — у него мяч вместо прежнего банана
for (const id of ['boomerang', 'homing']) {
  IMAGES[`hand_${id}`] = `assets/items/hand_${id}.png`;
  IMAGES[`shot_${id}`] = `assets/items/shot_${id}.png`;
}
IMAGES.hand_banana = 'assets/items/hand_bouncer.png';
IMAGES.shot_banana = 'assets/items/shot_bouncer.png';
// Монстры «Подъёма» (tools/build_tower_sheet.py): слизень, кактус, боссы
// (тролль-Великан, йети, голем) в трёх позах — и эффекты аффиксов
for (const id of ['mon_slime', 'mon_cactus', 'mon_boss', 'mon_boss_throw', 'mon_boss_down',
  'mon_yeti', 'mon_yeti_throw', 'mon_yeti_down', 'mon_golem', 'mon_golem_throw', 'mon_golem_down',
  // эффекты аффиксов (лист affixes_sheet.png)
  'fx_vent1', 'fx_vent2', 'fx_geyser', 'fx_icicles', 'fx_shatter', 'fx_bolt', 'fx_impact', 'fx_vortex']) {
  IMAGES[id] = `assets/items/${id}.png`;
}
// Боссы «Истории» (лист assets/raw/story_bosses.png → tools/build_tower_sheet.py):
// краб, шаман, робот в позах, тотем, дрон, их снаряды. Нет картинки (не
// догрузилась) — Monster рисует тролля в цвете босса, тотем и дрон — фигурами
// (entities/storyBosses.js)
export const STORY_BOSS_ART = ['mon_crab', 'mon_crab_attack', 'mon_crab_shell', 'mon_crab_down',
  'mon_shaman', 'mon_shaman_attack', 'mon_shaman_down', 'mon_totem', 'mon_totem_broken',
  'mon_robot', 'mon_robot_attack', 'mon_robot_rage', 'mon_robot_down', 'mon_drone',
  'shot_cannonball', 'shot_skull',
  ...['heat', 'bell', 'magnet', 'frost', 'eclipse', 'bug'].map((id) => `mon_foundry_${id}`)];
export const FOUNDRY_BOSSES = ['heat', 'bell', 'magnet', 'frost', 'eclipse'].map((id) => `mon_foundry_${id}`);
for (const id of STORY_BOSS_ART) IMAGES[id] = `assets/items/${id}.${id.startsWith('mon_foundry_') ? 'webp' : 'png'}`;
for (const id of FOUNDRY_BOSSES) {
  for (const pose of ['charge', 'strike', 'hurt', 'down']) IMAGES[`${id}_${pose}`] = `assets/items/${id}_${pose}.webp`;
}
// Экран «Кампании» (tools/build_story.py): обложки глав, значки боёв, замок,
// звёзды. Грузятся фоном; пока их нет, экран рисует медали и бусины с номерами
for (const id of ['yard', 'sea', 'fort', 'fair', 'winter']) IMAGES[`story_ch_${id}`] = `assets/story/ch_${id}.jpg`;
for (const i of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 18, 19, 20, 21, 22, 23, 24, 25, 26]) IMAGES[`story_badge_${i}`] = `assets/story/badge_${i}.png`;
// «Ночная ярмарка» (лист assets/raw/fair_bosses.png и fair_extras.png → tools/build_tower_sheet.py):
// боссы в четырёх позах, метка Землееда, снаряды Отражателя и Беглеца (entities/fairBosses.js)
export const FAIR_BOSSES = ['mole', 'mirror', 'spray', 'flyer'].map((id) => `mon_fair_${id}`);
const FAIR_POSES = { mole: 'hide', mirror: 'shields', spray: 'rage', flyer: 'fly' };
for (const [id, pose] of Object.entries(FAIR_POSES)) {
  for (const p of ['', '_attack', `_${pose}`, '_down']) IMAGES[`mon_fair_${id}${p}`] = `assets/items/mon_fair_${id}${p}.png`;
}
for (const id of ['fx_fair_mound', 'fx_fair_target', 'shot_mirror_shard', 'shot_flyer_bolt']) IMAGES[id] = `assets/items/${id}.png`;
// «Кража праздника» (промт — assets/raw/PROMPTS_winter.md; картинки пришли уже нарезанными):
// боссы в четырёх позах, подарки, костёр, сумка Почтальона, снаряды (entities/winterBosses.js)
export const WINTER_BOSSES = ['snowman', 'cracker', 'tree', 'frost'].map((id) => `mon_winter_${id}`);
const WINTER_POSES = { snowman: 'grow', cracker: 'march', tree: 'gifts', frost: 'storm' };
for (const [id, pose] of Object.entries(WINTER_POSES)) {
  for (const p of ['', '_attack', `_${pose}`, '_down']) IMAGES[`mon_winter_${id}${p}`] = `assets/items/mon_winter_${id}${p}.png`;
}
for (const id of ['mon_winter_gift', 'mon_winter_gift_green', 'fx_winter_fire', 'fx_winter_mailbag',
  'shot_winter_bauble', 'shot_winter_ice', 'shot_winter_walnut',
  // чудища «Осады» (entities/siegeMobs.js)
  'mon_spitter', 'mon_healer', 'mon_fatso']) IMAGES[id] = `assets/items/${id}.png`;
for (const id of ['lock', 'star', 'star_off']) IMAGES[`story_${id}`] = `assets/story/${id}.png`;

/**
 * Графика COMPAT 8 (tools/build_compat8.py, раскладка — assets/raw/PROMPTS_compat8.md):
 * оружие 33–40 и то старое, что ещё было эмодзи (пчёлы, бур, магнит, овца),
 * лёд на замёрзшем, пузырь вокруг бойца, значки аффиксов боя affix_<id>,
 * стрелки островков, эффекты fx_*, значки состояний st_*. Всё боевое — грузится
 * фоном после меню. Нет файла — остаётся прежний эмодзи или примитив.
 */
for (const id of ['beacon', 'icicle', 'dirtball', 'vampire', 'voodoo', 'chain', 'snowroll', 'ghost',
  'bees', 'drill', 'magnet', 'sheep']) IMAGES[`hand_${id}`] = `assets/items/hand_${id}.png`;
for (const id of ['beaconshell', 'icicle', 'dirtball', 'vampire', 'beacon', 'snowroll', 'ghost',
  'bee', 'bees', 'drill', 'magnet', 'sheep']) IMAGES[`shot_${id}`] = `assets/items/shot_${id}.png`;
// Поле магнита и падающий идол — те же картинки, что у самого оружия
IMAGES.shot_magnetfield = IMAGES.shot_magnet;
IMAGES.shot_statuedrop = IMAGES.shot_statue;
for (const id of ['fx_iceblock', 'fx_bubble', 'fx_arrow_r', 'fx_arrow_l', 'fx_bonus_down',
  'fx_iceburst', 'fx_chain', 'fx_leech', 'fx_voodoo', 'fx_skybeam', 'fx_earth', 'fx_ghosttrail', 'fx_snowburst',
  ...['shield', 'frozen', 'marked', 'poison', 'burn'].map((k) => `st_${k}`),
  ...['isles', 'height', 'source', 'gale', 'fragile', 'mines', 'meteors', 'storm', 'gravity'].map((k) => `affix_${k}`)]) {
  IMAGES[id] = `assets/items/${id}.png`;
}

// Мастерская: один лёгкий силуэт для руки, инвентаря и снаряда.
for (const id of ['seedpod', 'stamp', 'airbell', 'bounceseed', 'coldfoam', 'fizzlift',
  'tuningfork', 'popcorn', 'firstaid', 'prism']) {
  IMAGES[`shot_work_${id}`] = IMAGES[`hand_work_${id}`] = `assets/items/work_${id}.webp`;
}

for (const id of ['gum', 'orbit', 'music', 'confetti']) {
  IMAGES[`shot_bazaar_${id}`] = IMAGES[`hand_bazaar_${id}`] = `assets/items/bazaar_${id}.webp`;
}

/**
 * Рисованный интерфейс (docs/ui-art-prompts.md): дощечки-кнопки, панели,
 * значки вкладок и разделов, щиты лиг. Лист нарезан по зелёному фону.
 */
export const UI_ART = ['ui_btn_orange', 'ui_btn_blue', 'ui_btn_red', 'ui_btn_green', 'ui_btn_wood',
  'ui_panel', 'ui_chip', 'ui_season', 'ui_progress', 'ui_progress_fill', 'ui_feed',
  'ui_tab_battle', 'ui_tab_duels', 'ui_tab_rating', 'ui_tab_skins', 'ui_tab_profile', 'ui_tab_glow', 'ui_tabbar',
  'ui_ic_tasks', 'ui_ic_tours', 'ui_ic_modes', 'ui_ic_friend', 'ui_ic_quick', 'ui_ic_duel', 'ui_ic_coin', 'ui_ic_box',
  ...['wood', 'iron', 'bronze', 'silver', 'gold', 'ruby', 'legend'].map((l) => `ui_league_${l}`)];
for (const id of UI_ART) IMAGES[id] = `assets/ui/${id}.png`;

/**
 * Эмодзи как графика: декор башни, разрушаемые предметы, монстры.
 * Картинки — Twemoji (CC-BY 4.0, см. README), SVG; грузятся растром
 * 128×128 под ключом emoji_<имя>.
 */
export const EMOJI = ['pine', 'tree', 'palm', 'mushroom', 'rock', 'barrel', 'cactus', 'ogre',
  'slime', 'cloud', 'sun', 'mountain', 'herb', 'sunflower', 'bricks', 'box', 'volcano', 'ice',
  'snowflake', 'fire', 'snowman', 'blossom', 'headstone', 'skull', 'crown',
  'planet', 'rocket', 'satellite', 'moon', 'star', 'comet', 'ufo', 'gem',
  // аффиксы: оживлённые эмодзи (entities/Affixes.js)
  'dash', 'warning', 'boom', 'windface', 'storm', 'zap', 'cyclone', 'sparkles',
  // новое оружие: пчёлы, бур, магнит
  'bee', 'honey', 'nutbolt', 'magnet',
  // овца, лазер, газ
  'sheep', 'flashlight', 'testtube',
  // «Окопаться»
  'shield',
  // оружие COMPAT 5: перчик, вихрь, пузырь, вантуз, рокировка, трясучка,
  // истукан, апперкот (огонь перчика — 'fire' выше)
  'pepper', 'tornado', 'bubbles', 'plunger', 'swap', 'shaking', 'moai', 'glove',
  // оружие COMPAT 8 (weapons/novel.js) — запасные значки, если рисованные
  // hand_/shot_ (tools/build_compat8.py) не загрузились
  'antenna', 'siren', 'icecube', 'vampire', 'doll', 'chains', 'ghost'];

/** Текстуры ландшафта: по четыре файла на каждую тему из biomes.js. */
for (const b of BIOMES) {
  IMAGES[`${b.id}_soil`] = `assets/terrain/${b.id}/soil.png`;
  IMAGES[`${b.id}_grass`] = `assets/terrain/${b.id}/grass.png`;
  IMAGES[`${b.id}_back`] = `assets/terrain/${b.id}/back.png`;
  IMAGES[`${b.id}_sky`] = `assets/terrain/${b.id}/sky.png`;
}

/**
 * Анимации листа бойца: у всех скинов одна раскладка кадров, отличается
 * только имя листа — оно же приставка к именам анимаций. Worm._setAnim
 * превращает «worm_<суффикс>» (так же названы emotes.pose) в «<лист>_<суффикс>».
 */
function fighterAnims(sheet) {
  return {
    [`${sheet}_idle`]: { frameRate: 6, repeat: -1, frames: [0, 0, 0, 2, 0, 3, 0, 0, 0, 0, 1, 0, 0, 2, 0, 3] },
    [`${sheet}_walk`]: { frameRate: 12, repeat: -1, frames: [4, 5, 6, 7] },
    [`${sheet}_fall`]: { frameRate: 6, repeat: -1, frames: [6, 9] },
    [`${sheet}_fly`]: { frameRate: 1, repeat: -1, frames: [8] },
    [`${sheet}_hurt`]: { frameRate: 1, repeat: -1, frames: [10] },
    [`${sheet}_dizzy`]: { frameRate: 1, repeat: -1, frames: [11] },
    [`${sheet}_aim`]: { frameRate: 1, repeat: -1, frames: [12] },
    [`${sheet}_win`]: { frameRate: 5, repeat: -1, frames: [13, 3] },
    [`${sheet}_cry`]: { frameRate: 1, repeat: -1, frames: [14] },
    [`${sheet}_surprised`]: { frameRate: 1, repeat: -1, frames: [9] },
  };
}

/**
 * Спрайтшиты: горизонтальные ленты кадров. Размер кадра берётся из
 * sprite-meta.js, число кадров Phaser определяет сам.
 *
 * `anims` описывает анимации, которые надо создать при загрузке.
 * `rotational: true` означает, что кадры — это не анимация, а 32
 * предрассчитанных поворота (кадр выбирается по направлению полёта).
 */
export const SHEETS = {
  // Боец-смайлик и его скины: по листу на все позы (tools/build_smiley.py).
  // Если лист загрузился, бойцы рисуются им, а червяки ниже остаются
  // запасными. Анимации — наборы кадров по номерам, а не отрезки подряд.
  ...Object.fromEntries(SKINS.map((s) => [s.sheet, { anims: fighterAnims(s.sheet) }])),
  worm_idle: { anims: { worm_idle: { frameRate: 10, repeat: -1 } } },
  worm_walk: { anims: { worm_walk: { frameRate: 18, repeat: -1 } } },
  worm_fall: { anims: { worm_fall: { frameRate: 8, repeat: -1 } } },

  marker_0: { anims: { marker_0: { frameRate: 12, repeat: -1 } } },
  marker_1: { anims: { marker_1: { frameRate: 12, repeat: -1 } } },

  proj_bazooka: { rotational: true },
  proj_grenade: { anims: { proj_grenade: { frameRate: 24, repeat: -1 } } },
  proj_cluster: { anims: { proj_cluster: { frameRate: 24, repeat: -1 } } },
  proj_bomblet: { anims: { proj_bomblet: { frameRate: 16, repeat: -1 } } },
  proj_mole: { anims: { proj_mole: { frameRate: 16, repeat: -1 } } },
  proj_banana: { anims: { proj_banana: { frameRate: 24, repeat: -1 } } },
  proj_holy: { anims: { proj_holy: { frameRate: 20, repeat: -1 } } },
  proj_dynamite: { anims: { proj_dynamite: { frameRate: 14, repeat: -1 } } },
  proj_mortar: { anims: { proj_mortar: { frameRate: 24, repeat: -1 } } },
  proj_airmissile: { rotational: true },
  // Мина: два состояния, не анимация — спокойная и заведённая
  proj_mine: {},
  proj_mine_on: { anims: { proj_mine_on: { frameRate: 12, repeat: -1 } } },

  fx_flash: {},
  fx_smoke: { anims: { fx_smoke: { frameRate: 30, repeat: 0 } } },

  // Анимации COMPAT 8 (tools/build_compat8.py): лента из 4 кадров в
  // assets/anim/<file>.png, размер кадра — ANIM_META. Анимация зовётся так же,
  // как ключ. shot_meteor — снаряд аффикса «Метеориты» (вместо кометы ☄️).
  anim_fire: { file: 'anim/fire', anims: { anim_fire: { frameRate: 8, repeat: -1 } } },
  anim_gas: { file: 'anim/gas', anims: { anim_gas: { frameRate: 4, repeat: -1 } } },
  anim_heal: { file: 'anim/heal', anims: { anim_heal: { frameRate: 8, repeat: 0 } } },
  anim_beacon: { file: 'anim/beacon', anims: { anim_beacon: { frameRate: 4, repeat: -1 } } },
  anim_spring: { file: 'anim/spring', anims: { anim_spring: { frameRate: 5, repeat: -1 } } },
  shot_meteor: { file: 'anim/meteor', anims: { shot_meteor: { frameRate: 12, repeat: -1 } } },
  anim_cloud: { file: 'anim/cloud', anims: { anim_cloud: { frameRate: 3, repeat: -1 } } },
  anim_bolt: { file: 'anim/bolt', anims: { anim_bolt: { frameRate: 14, repeat: 0 } } },
  anim_gale: { file: 'anim/gale', anims: { anim_gale: { frameRate: 8, repeat: -1 } } },
  anim_crumble: { file: 'anim/crumble', anims: { anim_crumble: { frameRate: 10, repeat: 0 } } },
  anim_gravity: { file: 'anim/gravity', anims: { anim_gravity: { frameRate: 8, repeat: -1 } } },
  anim_warn: { file: 'anim/warn', anims: { anim_warn: { frameRate: 6, repeat: -1 } } },
};

/** Число предрассчитанных поворотов у снарядов с rotational: true. */
export const ROT_FRAMES = 32;
/**
 * Кадр 7 смотрит вправо, дальше кадры идут по часовой стрелке с шагом
 * 360/32 градуса. Проверено по центроиду носа ракеты в tools.
 */
export const ROT_ZERO_FRAME = 7;

/** Ключи, которые не удалось загрузить. Заполняется в BootScene. */
export const missing = new Set();

/** Загружена ли текстура key (нужна сцена Phaser). */
export function has(scene, key) {
  return !missing.has(key) && scene.textures.exists(key);
}

/**
 * Что меню рисует само, кроме UI_ART (ui_*) и EMOJI (значки мест,
 * достижений, украшений, коробок): лист обычного смайлика, задник bg_classic,
 * боссы на карте «Подъёма» (menu/modes.js) и запасная коробка
 * shot_crate_weapon (menu/widgets.js boxKey).
 */
const MENU_KEYS = new Set(['bg_classic', 'mon_boss', 'mon_yeti', 'mon_golem', 'mon_slime',
  'shot_crate_weapon', 'smiley']);
/** Меню рисует и это, но не на первом экране: скины (кроме надетого) и портреты боссов. */
const MENU_LATE = new Set([...SKINS.map((s) => s.sheet), ...FOUNDRY_BOSSES, ...FAIR_BOSSES, ...WINTER_BOSSES]);

/**
 * Нужна ли картинка меню. До меню BootScene грузит только такие (около
 * половины файлов), остальное — боевое: земля, фоны мест, оружие, снаряды,
 * эффекты — догружает фоном уже при показанном меню, а GameScene.preload
 * ждёт эту догрузку (экран «Загрузка…»).
 *
 * ПОДВОДНЫЙ КАМЕНЬ: меню проверяет textures.exists и без картинки молча
 * обходится — новую картинку для меню впиши сюда (MENU_KEYS), иначе до
 * конца фоновой догрузки её в меню не будет. Бою список не важен: бой не
 * начнётся, пока не загружено всё.
 */
export function forMenu(key) {
  return key.startsWith('ui_') || key.startsWith('emoji_') || MENU_KEYS.has(key);
}

/**
 * Первая очередь фоновой догрузки: скины и боссы (1,5 МБ — на слабой сети
 * это секунды до меню). Доехали — событие игры 'worms-skins', меню
 * перерисует экран, если на нём кого-то заменял обычный смайлик.
 */
export function forMenuLate(key) { return MENU_LATE.has(key) && !MENU_KEYS.has(key); }

/**
 * Фоновая догрузка боевых картинок (ведёт BootScene). ready — загружено
 * всё, что могло: что не доехало и со второго раза, лежит в missing и
 * рисуется плейсхолдером, как раньше; progress — доля от 0 до 1.
 */
export const battleAssets = { ready: false, progress: 0 };
const battleWatchers = new Set();

/** BootScene: новый прогресс догрузки; done — догрузка закончена. */
export function reportBattleAssets(progress, done = false) {
  battleAssets.progress = progress;
  if (done) battleAssets.ready = true;
  for (const fn of [...battleWatchers]) fn(battleAssets);
  if (done) battleWatchers.clear();
}

/**
 * Следить за догрузкой: fn(battleAssets) на каждом шаге прогресса и в
 * конце (уже готово — сразу). Возвращает отписку.
 */
export function watchBattleAssets(fn) {
  if (battleAssets.ready) { fn(battleAssets); return () => {}; }
  battleWatchers.add(fn);
  return () => battleWatchers.delete(fn);
}

/**
 * Размеры листов, которые собирает не build_assets.py (он пишет
 * sprite-meta.js), а отдельный скрипт. scale — во сколько раз кадр
 * уменьшается на экране, originY — где в кадре линия ног, ghost — кадр
 * призрака.
 */
const FIGHTER_META = { frameWidth: 100, frameHeight: 100, frames: 16, originY: 0.92, scale: 0.52, ghost: 15 };
/** Кадры анимаций COMPAT 8 (печатает tools/build_compat8.py): [ширина, высота]. */
const ANIM_META = {
  anim_fire: [93, 96], anim_gas: [117, 128], anim_heal: [104, 112], anim_beacon: [67, 96],
  anim_spring: [112, 104], shot_meteor: [96, 94], anim_cloud: [144, 119], anim_bolt: [186, 256],
  anim_gale: [112, 73], anim_crumble: [112, 93], anim_gravity: [128, 127], anim_warn: [112, 70],
};
const EXTRA_META = {
  ...Object.fromEntries(SKINS.map((s) => [s.sheet, FIGHTER_META])),
  ...Object.fromEntries(Object.entries(ANIM_META).map(([k, [w, h]]) => [k, { frameWidth: w, frameHeight: h, frames: 4 }])),
};

/** Размер кадра листа: из sprite-meta.js или FIGHTER_META для листов скинов; null — не лист. */
export function meta(key) {
  return SPRITE_META[key] ?? EXTRA_META[key] ?? null;
}

/** Масштаб, при котором картинка вписывается в квадрат box. */
export function fitScale(scene, key, box) {
  const src = scene.textures.get(key).getSourceImage();
  return box / Math.max(src.width, src.height, 1);
}

/**
 * Масштаб, при котором кадр вписывается в квадрат box: у листа — по размеру
 * кадра из meta, у картинки — как fitScale.
 */
export function frameFit(scene, key, box) {
  const m = meta(key);
  return m ? box / Math.max(m.frameWidth, m.frameHeight, 1) : fitScale(scene, key, box);
}

/**
 * Анимация или картинка в мире: лист key с анимацией того же имени играет
 * её (с кадра start; once — один раз и исчезнуть), иначе — картинка key.
 * null — текстуры нет (зовущий рисует прежний эмодзи или примитив).
 * Только вид: кадр — по часам Phaser, не по ГПСЧ боя.
 */
export function animSprite(scene, key, x, y, { size = 64, once = false, start = null } = {}) {
  if (!has(scene, key)) return null;
  const anim = scene.anims.exists(key);
  const o = anim ? scene.add.sprite(x, y, key) : scene.add.image(x, y, key);
  o.setScale(frameFit(scene, key, size));
  if (anim) {
    o.play({ key, startFrame: start ?? (once ? 0 : Math.floor(Math.random() * 4)) });
    if (once) o.once('animationcomplete', () => o.destroy());
  }
  return o;
}

/** Значок оружия: свой, если загрузился, иначе прежний; null — картинки нет. */
export function weaponIcon(scene, weapon) {
  const own = `hand_${weapon.id}`;
  if (has(scene, own)) return own;
  return has(scene, weapon.iconKey) ? weapon.iconKey : null;
}

/** Оружие, которое в руках смотрит стволом на цель; остальное просто держат. */
export const AIMED = new Set(['bazooka', 'mole', 'shotgun', 'bat']);

/** Индекс предрассчитанного поворота для направления (vx, vy). */
export function rotFrame(vx, vy) {
  const a = Math.atan2(-vy, vx);                       // угол в «математической» системе
  const step = (Math.PI * 2) / ROT_FRAMES;
  let f = Math.round(ROT_ZERO_FRAME - a / step) % ROT_FRAMES;
  if (f < 0) f += ROT_FRAMES;
  return f;
}
