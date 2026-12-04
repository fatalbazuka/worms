/**
 * Сервер целиком: HTTP, база в памяти, бот — против поддельного Telegram.
 *
 *   node tests/api.mjs     (свой сервер в процессе; или node tests/run.mjs api)
 *   node tests/api.mjs     (свой сервер в процессе; или node tests/run.mjs api)
 *
 * Проверяется то, что ломать нельзя: вход только по подписи Telegram,
 * рейтинг по подтверждённым дуэлям, турнир от создания до чемпиона (с
 * проходом без игры и неявкой), звёзды — оплата и возврат, защита вебхука.
 *
 * Проверки разложены по темам в tests/api/*.mjs; общее окружение (поддельный
 * Telegram, сервер, часы, помощники) — tests/api/env.mjs. Части грузятся здесь
 * по очереди в одном процессе: они делят сервер и базу, поздние опираются на
 * состояние от ранних (игроки из core.mjs и т. п.), поэтому порядок PARTS — важен.
 */
import { finish } from './api/env.mjs';

const PARTS = ['core', 'stats-shop', 'daily', 'site-admin', 'extras', 'friends', 'duels', 'groups', 'ops',
  'simbots', 'seasons', 'web'];
for (const part of PARTS) await import(`./api/${part}.mjs`);

finish();
