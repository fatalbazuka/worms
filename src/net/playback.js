import { applyCommand, applyMove } from './protocol.js';

/**
 * Очередь показа живого хода соперника (jitter-буфер): шаги, выстрел,
 * деление ракеты — строго по порядку, и каждый шаг показан.
 *
 * На мобильном интернете шаги приходят не ровно раз в 100 мс, а пачками:
 * сеть подвисла на полсекунды — и пять шагов прилетают разом. Если каждый
 * следующий тут же перебивал бы предыдущий, на экране оставалась бы только
 * последняя точка. Поэтому шаги ложатся в очередь и проигрываются с тем
 * шагом времени, с каким их снимал соперник (поле at); отстали — догоняем
 * быстрее, но не пропуская ни одного. Показ идёт по часам (performance.now),
 * а не по шагу на кадр: длинный кадр слабого телефона «съедает» сразу
 * несколько шагов.
 *
 * Элементы очереди — в том же виде, что записи хода дуэли (duelRecord.js):
 *   {k:'move', m, at} | {k:'shot', cmd} | {k:'split', turn, t}.
 *
 * Хозяин — NetSession (net/session.js): push() из обработчиков move/shot/
 * split, pump() раз в кадр (GameScene.update → net.pump), drain() перед
 * снимком конца хода, clear() при новой партии. Сцена берётся у хозяина
 * при каждом обращении: после перезапуска сцены она другая.
 *
 * Связь со сценой: ведёт бойца между точками GameScene.followMove(m, dur)
 * (плавно, если smoothable), сразу ставит applyMove, выстрел — applyCommand,
 * деление — scene.remoteSplit. Идёт ли плавный шаг, очередь узнаёт по
 * scene._moveTrack ({t0, dur}) и сдвигает его t0, если шаг начат с
 * опозданием, — это внутреннее поле GameScene (followMove/_tickMoveTrack),
 * менять их нужно вместе.
 *
 * Подводный камень: пока идут шаги (до выстрела), scene.replaying не поднят
 * — его ставит applyCommand. Физика зрителя в это время живая: мина или
 * батут рядом с идущим бойцом сработают у зрителя сами, с настоящим уроном.
 * Снимок потом выровняет здоровье и позиции, но не гибель (kill необратим).
 * С выстрела до снимка гибели у зрителя нет (net/protocol.applyCommand).
 */
export class MovePlayback {
  /** @param {() => object|null} sceneOf — текущая сцена хозяина */
  constructor(sceneOf) {
    this.sceneOf = sceneOf;
    this.inbox = [];          // ждут показа
    this.endAt = null;        // когда кончается показ последнего начатого шага (часы performance)
    this.lastShownAt = null;  // метка at последнего показанного шага — от неё длительность следующего
    this.holdUntil = 0;       // шаг без плавного перехода встал сразу, но следующий ждёт до этого времени
  }

  /** Начатый плавный шаг: очередь ждёт, пока он не дойдёт. */
  static WAIT = -1;

  /** Новая партия: всё, что не показано, — уже не про неё. */
  clear() {
    this.inbox = [];
  }

  /**
   * В очередь. Не-шаг (выстрел, деление) при пустой очереди и без идущего
   * шага показывается сразу; шаги — всегда через очередь, чтобы шёл отсчёт.
   */
  push(item) {
    const idle = !this.inbox.length && !this._moving();
    if (item.k !== 'move' && idle) { this._run(item); return; }
    // Показ стоял — отсчёт времени заново: иначе первые шаги после паузы
    // «догоняли» бы простой и пролетали
    if (idle) { this.endAt = performance.now(); this.lastShownAt = null; }
    this.inbox.push(item);
    // Совсем отстали (вкладка спала): старое — сразу, хвост — показом
    if (this.inbox.length > 120) this.drain(this.inbox.length - 20);
  }

  /** Раз в кадр: следующие шаги, когда показан прошлый. */
  pump() {
    if (!this.inbox.length || this._moving()) return;
    // Сколько времени прошло сверх показа прошлого шага (не больше 0,5 с)
    let spare = Math.min(500, Math.max(0, performance.now() - (this.endAt ?? performance.now())));
    while (this.inbox.length) {
      spare = this._run(this.inbox.shift(), spare);
      if (spare === MovePlayback.WAIT) break;
    }
  }

  /** Показать сразу n первых из очереди (или все), без анимации. */
  drain(n = Infinity) {
    const s = this.sceneOf();
    let k = 0;
    while (this.inbox.length && k++ < n) {
      const item = this.inbox.shift();
      if (item.k === 'move') { s?.followMove?.(null); applyMove(s, item.m); } else this._run(item);
    }
  }

  /** Идёт ли сейчас показ шага (сцена ведёт бойца между точками или держит паузу). */
  _moving() {
    const now = performance.now();
    if (now < this.holdUntil) return true;
    const tr = this.sceneOf()?._moveTrack;
    return Boolean(tr?.dur) && now - tr.t0 < tr.dur;
  }

  /**
   * Показать один элемент. spare — сколько мс показ уже опаздывает.
   * @returns {number} MovePlayback.WAIT — начат плавный шаг, ждать его;
   *   иначе — остаток spare для следующего элемента
   */
  _run(item, spare = 0) {
    const s = this.sceneOf();
    if (!s) return 0;
    if (item.k === 'move') {
      const prevAt = this.lastShownAt;
      this.lastShownAt = item.at ?? null;
      // Сколько шёл этот шаг у соперника; без метки времени (старый клиент) — 100 мс
      let dur = prevAt != null && item.at != null ? item.at - prevAt : 100;
      dur = Math.min(250, Math.max(30, dur));
      // Есть ещё шаги в очереди — этот проходим быстрее: запас держим не
      // больше одного шага, иначе зритель видит соперника с опозданием
      const behind = this.inbox.length;
      if (behind >= 2) dur = Math.max(16, dur * (1.5 / behind));
      else if (behind === 1) dur *= 0.75;
      const now = performance.now();
      // Шаг уже «прошёл» за длинный кадр (слабый телефон) — ставим сразу
      // и идём к следующему: показ идёт по часам, а не по шагу на кадр
      if (spare >= dur) {
        s.followMove?.(null);
        applyMove(s, item.m);
        this.endAt = now - (spare - dur);
        this.holdUntil = 0;
        return spare - dur;
      }
      if (s.followMove) s.followMove(item.m, dur);
      else applyMove(s, item.m);
      // Начат с опозданием на spare — столько уже и прошло
      if (s._moveTrack?.dur) s._moveTrack.t0 = now - spare;
      this.endAt = now - spare + dur;
      // Шаг без плавного перехода (трос, повис, другой боец) встал сразу —
      // следующий всё равно ждёт своё время, иначе рывок пролетал за кадр
      this.holdUntil = s._moveTrack?.dur ? 0 : this.endAt;
      return MovePlayback.WAIT;
    } else if (item.k === 'shot') {
      s.followMove?.(null);
      this.holdUntil = 0;
      this.lastShownAt = null;
      applyCommand(s, item.cmd);
    } else if (item.k === 'split') {
      s.remoteSplit?.({ turn: item.turn, t: item.t });
    }
    return spare;
  }
}
