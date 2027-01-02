/**
 * Токены, пароли и проверки ввода для входа (server/auth.mjs, admin.mjs, бот).
 *
 * Вход в игру — через Telegram (подпись initData или подтверждение в
 * боте) или, с сайта, по логину (выдаёт админ: /web, /newweb, админка) или почте и паролю;
 * после проверки сервер выдаёт токен: случайные 32 байта. В базе лежит лишь
 * его SHA-256, так что утёкшая база не даёт войти ни под кем. Пароль —
 * scrypt с солью, сравнение — timingSafeEqual. Формат «scrypt$соль$хеш»
 * менять нельзя: старые пароли перестанут подходить.
 */
import { randomBytes, createHash, scryptSync, timingSafeEqual } from 'node:crypto';

export function newToken() {
  return randomBytes(32).toString('base64url');
}

export function tokenHash(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

/** Пароль — scrypt с солью: «scrypt$соль$хеш». */
export function hashPassword(password) {
  const salt = randomBytes(16).toString('base64url');
  const hash = scryptSync(String(password), salt, 32).toString('base64url');
  return ['scrypt', salt, hash].join('$');
}

export function verifyPassword(password, stored) {
  const [kind, salt, hash] = String(stored ?? '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const got = scryptSync(String(password), salt, 32);
  const want = Buffer.from(hash, 'base64url');
  return want.length === got.length && timingSafeEqual(got, want);
}

/** Пароль, который удобно продиктовать: 8 знаков без похожих (0/O, 1/l). */
export function newPassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(8);
  return [...bytes].map((b) => abc[b % abc.length]).join('');
}

// ------------------------------------------------ проверки ввода с сайта
// Тексты ошибок — ключи перевода клиента (src/i18n/en.js): не менять.
// Админка (server/admin.mjs) проверяет пароль и имя по-своему (6–64 знака,
// имя без чистки) — это известное расхождение, см. шапку admin.mjs.

/** Почта для регистрации и входа с сайта. @returns {string|null} ошибка или null */
export function checkEmail(email) {
  const e = String(email ?? '').trim();
  return e.length <= 254 && /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@.]{2,}$/.test(e) ? null : 'проверь почту';
}

/** Пароль с сайта: 6–100 знаков. @returns {string|null} ошибка или null */
export function checkPassword(pw) {
  const p = String(pw ?? '');
  return p.length < 6 ? 'пароль — хотя бы 6 знаков' : p.length > 100 ? 'слишком длинный пароль' : null;
}

/** Имя с сайта: без управляющих знаков и < >, пробелы схлопнуты, до 24 знаков. */
export function cleanName(name) {
  return String(name ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);
}
