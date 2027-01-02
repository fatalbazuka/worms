/**
 * Объезд зависшего соединения. Через VPN и мобильную сеть соединение с сервером
 * порой замирает без ошибки, и браузер ещё долго (Chrome — 20 с, Safari — дольше)
 * шлёт в него всё новое. Страница на запуске это замечает (index.html, kick) и
 * докачивает файлы по другому соединению — credentials: 'omit', у браузеров для
 * таких запросов оно своё; куки игре не нужны, вход — по токену в заголовке.
 * Но дальше игра снова шла бы в мёртвое: прогресс, картинки, проверка версии.
 *
 * installDetour() — из main.js до создания игры. Пока __BOOT.detour не поднят,
 * ничего не меняет: fetch и загрузчик Phaser (у него XHR, а тому «без куки» на
 * своём адресе не скажешь) работают как обычно.
 */
const on = () => globalThis.__BOOT?.detour === true;

export function installDetour() {
  const plain = globalThis.fetch;
  globalThis.fetch = (url, opts) => plain.call(globalThis, url,
    on() && !opts?.credentials ? { ...opts, credentials: 'omit' } : opts);

  const File = globalThis.Phaser?.Loader?.File;
  if (!File) return;
  const load = File.prototype.load;
  File.prototype.load = function detoured() {
    const path = typeof this.url === 'string' ? this.url : '';
    if (!on() || !path || /^(blob|data):/.test(path)) { load.call(this); return; }
    const url = /^(https?:)?\/\//.test(path) ? path : this.loader.baseURL + path;
    globalThis.fetch(url).then((res) => (res.ok ? res.blob() : null)).catch(() => null).then((blob) => {
      if (!this.loader) return;   // сцену закрыли, пока ехало
      if (!blob) { this.loader.nextFile(this, false); return; }
      this.url = URL.createObjectURL(blob);
      setTimeout(() => URL.revokeObjectURL(this.url), 30_000);
      load.call(this);
    });
  };
}
