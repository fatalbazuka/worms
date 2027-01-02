/**
 * Картинки первого экрана одной пачкой (menu-pack.json, собирает
 * tools/build_web.mjs): один запрос вместо сотни — на слабой сети меню
 * открывается в разы быстрее.
 *
 * Пачек две: menu-pack.json — главный экран, menu-more.json — остальные разделы
 * (core/assets.js forMenuRest).
 *
 * Экспорт: loadMenuPack() — первая, из main.js до создания игры; loadMenuMore() —
 * вторая, из BootScene; packUrl(key) — адрес картинки из пачки или null
 * (BootScene._queue); dropPacked(key) — не разобралась, качать обычным файлом.
 *
 * Пачка есть только в сборке (env.js WORMS_MENU). Запрос уходит ещё из
 * index.html (window.__MENU), рядом с кодом игры. Не доехала — null у всех
 * ключей, и картинки качаются по одной, как в разработке.
 */
const WAIT = 20_000;
const pack = new Map();

export const loadMenuPack = () => unpack(globalThis.__MENU);

export const loadMenuMore = () => unpack(globalThis.WORMS_MENU
  && fetch(`./menu-more.json?v=${globalThis.WORMS_MENU}`).then((r) => (r.ok ? r.json() : null)).catch(() => null));

async function unpack(req) {
  if (!req) return;
  const data = await Promise.race([req, new Promise((r) => setTimeout(() => r(null), WAIT))]);
  if (!data || typeof data !== 'object') return;
  for (const [key, uri] of Object.entries(data)) {
    const m = /^data:([^;]+);base64,(.*)$/s.exec(uri);
    if (!m) continue;
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    pack.set(key, URL.createObjectURL(new Blob([bytes], { type: m[1] })));
  }
}

export const packUrl = (key) => pack.get(key) ?? null;

export function dropPacked(key) {
  const url = pack.get(key);
  if (!url) return;
  pack.delete(key);
  URL.revokeObjectURL(url);
}
