/**
 * Свод всех облачных хранилищ прогресса разом — main.js зовёт при запуске.
 *
 * Реестр ключей localStorage 'worms.*' — где что живёт:
 *
 *   на устройстве + облако Telegram + сервер игры (store.js, этот список;
 *   на сервере — только ключи из server/saves.mjs SAVE_KEYS):
 *     worms.skins.v1, worms.daily.v1, worms.challenges.v1, worms.ascent.v1,
 *     worms.ascentstars.v1, worms.cosmetics.v1, worms.level.v1,
 *     worms.ach.v1, worms.dailytower.v1
 *   на устройстве + облако Telegram, на сервер НЕ уходит:
 *     worms.player.v1 (player.js; для аккаунта источник — /me на сервере)
 *   только на устройстве (на ноябрь 2026; искать — grep "'worms\."):
 *     онбординг — worms.onboard.v1, worms.path.v1, worms.play.v1,
 *       worms.slingUses, worms.hookUses, worms.tips.v1;
 *     настройки — worms.ui, worms.aim (device.js), worms.sound.v1,
 *       worms.music.v1 (audio/), worms.lang.v1 (i18n);
 *     вход и сеть — worms.account.v1 (токен), worms.steps.v1
 *       (net/server.js), worms.session.v1, worms.duels.v1, worms.guest.v1;
 *     меню — worms.quick.v1, worms.online.queue, worms.leagueParty,
 *       worms.seasonSeen; старая кампания — worms.campaign.v1;
 *     worms.dailyTower.v1 — прежний ключ башни дня, только чтение;
 *     worms_boot — журнал запуска (index.html)
 *
 * Новое облачное хранилище: свой sync*Cloud сюда, ключ — в SAVE_KEYS
 * (иначе сервер молча ответит 400 на каждую запись).
 */
import { syncSkinsCloud } from './skins.js';
import { syncDailyCloud } from './daily.js';
import { syncChallengesCloud } from './challenges.js';
import { syncAscentCloud, syncAscentStarsCloud } from './ascent.js';
import { syncCosmeticsCloud } from './cosmetics.js';
import { syncLevelCloud } from './levels.js';
import { syncAchCloud } from './achievements.js';
import { syncDailyTowerCloud } from './dailytower.js';

/**
 * Свести с облаком все хранилища параллельно. Профиль игрока сюда не
 * входит: loadCloudProfile (player.js) зовётся отдельно и только при
 * запуске — он сбрасывает кеш player(), а на объект профиля держат ссылки.
 */
export function syncAllClouds() {
  return Promise.all([
    syncSkinsCloud(), syncDailyCloud(), syncChallengesCloud(), syncAscentCloud(), syncCosmeticsCloud(),
    syncLevelCloud(), syncAchCloud(), syncDailyTowerCloud(), syncAscentStarsCloud(),
  ]);
}
