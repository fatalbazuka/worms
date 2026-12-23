import { player, publicPid } from '../platform/player.js';
import { findMatch, searchStatus, BAND_OPEN_AFTER } from './matchmaker.js';
import { makeTransport } from './connect.js';
import { isCasualRoom, roomFor } from './rooms.js';

export { roomFor } from './rooms.js';

/**
 * Лобби: кто сейчас онлайн и с кем свести.
 *
 * Присутствие сделано на обычных широковещательных сообщениях, а не на
 * механизме presence конкретного сервиса. Причина простая: транспорт у нас
 * подменяемый (вкладки, Supabase, что угодно потом), и если завязаться на
 * фирменный presence, лобби перестанет работать везде, кроме одного
 * сервиса, и его нечем будет проверить в тестах.
 *
 * Каждый раз в HEARTBEAT шлёт «я здесь» со своим состоянием. Кого не
 * слышно дольше TIMEOUT — считается ушедшим.
 *
 * Подбор без сервера и без арбитра: пару считает matchmaker.js из данных,
 * которые видят обе стороны, поэтому решение у них совпадает. Здесь только
 * присутствие, счётчик ожидания и вход в комнату.
 *
 * Открытые игры («столы», как в «Дураке»): кто нажал «Создать игру», шлёт
 * в heartbeat код своей комнаты — и все в лобби видят его стол. «Войти»
 * — это сообщение join с кодом комнаты: хозяин, услышав его, заходит в
 * комнату, вошедший заходит сразу. Друг по ссылке минует лобби и попадает
 * прямо в партию, поэтому игровая сцена стучится тем же join (knock),
 * иначе хозяин, ждущий на экране стола, ничего бы не узнал.
 *
 * Режимов два, и у каждого свои очереди и столы: «рейтинг» — подбор по
 * рейтингу, бой меняет рейтинг; «без рейтинга» — подбор с кем угодно, сразу,
 * и бой ни на что не влияет. Режим едет в heartbeat (queue), а у стола он
 * зашит в код комнаты (rooms.js). Старый клиент без queue считается
 * рейтинговым.
 *
 * Сообщения канала 'lobby' (общие с выпущенными клиентами):
 *   here{id, name, rating, state, queue, waited, room?} — раз в HEARTBEAT;
 *   join{room, name, rating} — вхожу в твой стол (трижды, см. sendRepeated).
 * Поле from в сообщениях — транспортное (случайный id транспорта, не игрока),
 * поэтому кто вошёл, хозяин знает только по name и rating из самого join.
 *
 * Lobby — одна на вкладку (registry 'lobby', MenuScene создаёт и никогда не
 * гасит). GameScene зовёт busy() и unhost(), меню и тесты читают state,
 * room, me, matched, list(), tables(), searchingCount(). Экспорты: Lobby,
 * knock (GameScene — пришедший по ссылке), roomFor (реэкспорт из rooms.js).
 */

const HEARTBEAT = 1500;   // мс между «я здесь»
const TIMEOUT = 5000;     // мс молчания, после которых игрок считается ушедшим

export class Lobby {
  constructor(transport) {
    this.transport = transport;
    this.me = player();
    this.peers = new Map();      // id игрока -> { id, name, rating, state, queue, waited, room, seen }
    this.state = 'idle';         // idle | searching | hosting | playing
    this.queue = 'rated';        // rated | casual — режим поиска или стола
    this.room = null;            // код своей открытой игры, пока hosting
    this.searchStart = 0;        // когда нажали «искать» — для ширины коридора
    this.onChange = null;        // сцена перерисовывает список
    this.onMatch = null;         // (room, opponent) — нашли пару
    this.matched = null;
  }

  /** Подключиться к каналу 'lobby' и начать heartbeat. Ошибку транспорта отдаёт наверх (меню: «сеть недоступна»). */
  async start() {
    await this.transport.connect('lobby', (msg) => this._onMessage(msg));
    if (this.dead) { this.transport.close(); return; }
    // Телефон гасит сокет у свёрнутой игры: вернулись — подталкиваем
    this._wake = () => { if (!globalThis.document?.hidden) this.transport.reconnect?.(); };
    globalThis.document?.addEventListener?.('visibilitychange', this._wake);
    globalThis.addEventListener?.('online', this._wake);
    this._beat();
    this.timer = setInterval(() => this._beat(), HEARTBEAT);
  }

  /** Сколько секунд я уже ищу. Не ищу — ноль. */
  waited() {
    if (this.state !== 'searching' || !this.searchStart) return 0;
    return Math.floor((Date.now() - this.searchStart) / 1000);
  }

  /** Подпись под кнопкой поиска: во что сейчас упирается подбор. */
  statusText() {
    if (this.state !== 'searching') return '';
    if (this.queue === 'casual') return 'Ищем соперника без рейтинга…';
    return searchStatus(this.waited(), this.searching().length);
  }

  /**
   * Сколько человек сейчас ищут бой в этом режиме — вместе со мной, если
   * я тоже ищу. Это и есть «сейчас ищут N» в меню.
   */
  searchingCount(queue = this.queue) {
    const me = this.state === 'searching' && this.queue === queue ? 1 : 0;
    return this.searching(queue).length + me;
  }

  _beat() {
    this._forget();
    this.transport.send({
      type: 'here',
      id: publicPid(),
      name: this.me.name,
      rating: this.me.rating,
      state: this.state,
      queue: this.queue,
      waited: this.waited(),
      room: this.state === 'hosting' ? this.room : undefined,
    });
    if (this.state === 'searching') this._tryMatch();
    this.onChange?.(this.list());
  }

  /** Убрать тех, кого давно не слышно. */
  _forget() {
    const now = Date.now();
    let changed = false;
    for (const [id, p] of this.peers) {
      if (now - p.seen > TIMEOUT) { this.peers.delete(id); changed = true; }
    }
    if (changed) this.onChange?.(this.list());
  }

  /** onChange зовётся на каждый чужой heartbeat — меню перерисовывает список столов. */
  _onMessage(msg) {
    if (msg.type === 'here' && msg.id && msg.id !== publicPid()) {
      this.peers.set(msg.id, {
        id: msg.id, name: msg.name, rating: msg.rating,
        state: msg.state, queue: msg.queue === 'casual' ? 'casual' : 'rated',
        waited: msg.waited ?? 0, room: msg.room ?? null, seen: Date.now(),
      });
      if (this.state === 'searching') this._tryMatch();
      this.onChange?.(this.list());
      return;
    }
    // Кто-то вошёл в мою открытую игру — иду в комнату
    if (msg.type === 'join' && this.state === 'hosting' && msg.room === this.room) {
      this._enter(this.room, msg.name ? { name: msg.name, rating: msg.rating } : null);
    }
  }

  list() {
    return [...this.peers.values()].sort((a, b) => b.rating - a.rating);
  }

  /**
   * Открытые игры: кто ждёт соперника за своим столом. С queue — только
   * столы этого режима (режим стола — по коду его комнаты).
   */
  tables(queue = null) {
    return [...this.peers.values()]
      .filter((p) => p.state === 'hosting' && p.room)
      .filter((p) => !queue || (queue === 'casual') === isCasualRoom(p.room))
      .sort((a, b) => b.rating - a.rating);
  }

  /** Открыть свою игру: стол виден всем, ждём, пока кто-то войдёт. */
  host(room) {
    this.state = 'hosting';
    this.queue = isCasualRoom(room) ? 'casual' : 'rated';
    this.room = room;
    this.matched = null;
    this.searchStart = 0;
    this._beat();
  }

  /** Передумал ждать. */
  unhost() {
    if (this.state !== 'hosting') return;
    this.state = 'idle';
    this.room = null;
    this._beat();
  }

  /** В бою: в списке виден, но не как стол и не как ищущий. */
  busy() {
    this.state = 'playing';
    this.room = null;
    this.searchStart = 0;
  }

  /** Снова в меню: можно искать, создавать и входить. */
  idle() {
    this.state = 'idle';
    this.room = null;
    this.searchStart = 0;
    this.matched = null;
  }

  /** Войти в чужую открытую игру (стол игрока peerId). @returns {string|null} код комнаты */
  join(peerId) {
    const t = this.peers.get(peerId);
    if (!t?.room || t.state !== 'hosting') return null;
    sendRepeated(this.transport, joinMsg(t.room, this.me));
    this.matched = null;
    this._enter(t.room, t);
    return t.room;
  }

  /** Только те, кто тоже ищет бой — в том же режиме. */
  searching(queue = this.queue) {
    return [...this.peers.values()].filter((p) => p.state === 'searching' && p.queue === queue);
  }

  search(on = true, queue = this.queue) {
    if (on) this.queue = queue === 'casual' ? 'casual' : 'rated';
    this.state = on ? 'searching' : 'idle';
    this.searchStart = on ? Date.now() : 0;
    this.matched = null;
    this._beat();
  }

  /** Пару считает matchmaker: одинаковые данные — одинаковый ответ у обоих. */
  _tryMatch() {
    if (this.matched) return;
    // Без рейтинга подходит любой и сразу: для подбора все будто ждали
    // достаточно, чтобы коридор открылся полностью. Пары по-прежнему
    // считаются одинаково у обоих — входные данные те же.
    const casual = this.queue === 'casual';
    const waited = (p) => (casual ? BAND_OPEN_AFTER : p.waited);
    const me = { id: publicPid(), rating: this.me.rating, waited: casual ? BAND_OPEN_AFTER : this.waited() };
    const others = this.searching().map((p) => ({ ...p, waited: waited(p), ref: p }));
    const found = findMatch(me, others);
    if (!found) return;
    // found.peer — элемент others, его ref — сама запись из peers
    const peer = found.peer.ref ?? found.peer;
    this._enter(roomFor(publicPid(), peer.id, casual), peer);
  }

  _enter(room, opponent) {
    if (this.matched) return;
    this.matched = room;
    this.state = 'idle';
    this.room = null;
    this.searchStart = 0;
    this.onMatch?.(room, opponent ?? null);
  }

  /** Закрыть лобби: меню зовёт, когда оно не поднялось (дальше — новая попытка). */
  destroy() {
    this.dead = true;
    globalThis.document?.removeEventListener?.('visibilitychange', this._wake);
    globalThis.removeEventListener?.('online', this._wake);
    clearInterval(this.timer);
    this.transport.close();
  }
}

/**
 * Постучаться в комнату через лобби — для того, кто пришёл по ссылке,
 * минуя лобби: хозяин ждёт на экране стола и слушает только join. Своего
 * лобби у такого игрока нет, поэтому канал открывается на несколько
 * секунд и закрывается.
 */
export async function knock(room) {
  const msg = joinMsg(room, player());
  try {
    const transport = await makeTransport();
    await transport.connect('lobby', () => {});
    sendRepeated(transport, msg);
    setTimeout(() => transport.close(), 4000);
  } catch (e) {
    console.warn('[лобби] постучаться не вышло', e);
  }
}

/** Сообщение «вхожу в стол room». */
function joinMsg(room, me) {
  return { type: 'join', room, name: me.name, rating: me.rating };
}

/**
 * join шлётся трижды (сразу, через 1 и 2,5 с): одно сообщение может
 * потеряться, а хозяин, не услышав его, так и останется ждать за столом.
 */
function sendRepeated(transport, msg) {
  transport.send(msg);
  setTimeout(() => transport.send(msg), 1000);
  setTimeout(() => transport.send(msg), 2500);
}
