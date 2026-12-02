import { TrackReader } from './track.js';

/**
 * Очередь показа хода соперника в живом бою (TrackStream): куски записи
 * (trk, net/trackRec.js) → кадры (TrackReader) → показ сцены
 * (scene.trackLive → net/trackPlay.js), там и jitter-буфер: показ отстаёт
 * от последнего кадра на запас и догоняет, если отстал.
 *
 * Здесь — порядок кусков:
 *   • кусок прошлого хода — мимо; будущего (снимок этого хода ещё не
 *     показан — у зрителя очередь отстала) — ждёт в later, пока не придёт;
 *   • запись начинается с опорного кадра (key): без него разность не от
 *     чего считать. Новый src (ход повёл другой: в «Лобби» — бот старшего)
 *     — показ того же хода начинается заново с его опорного кадра;
 *   • пропал кусок (seq не по порядку) — ждём следующий опорный (раз в
 *     2 с), повтор — мимо;
 *   • снимок хода (finish): показ доигрывает запись до её конца (tend) и
 *     только потом кладёт снимок (apply); следующий снимок, пока этот
 *     ждёт, — сперва досмотреть этот сразу. Полный снимок (sync) — сразу.
 *
 * Хозяева — NetSession (net/session.js) и PartySession (net/party.js):
 * push из обработчика trk, finish из обработчика state, clear при новой
 * партии. Сцена берётся у хозяина при каждом обращении (sceneOf): после
 * перезапуска она другая; null — сцены сейчас нет.
 */
export class TrackStream {
  /** @param {() => object|null} sceneOf — текущая сцена хозяина */
  constructor(sceneOf) {
    this.sceneOf = sceneOf;
    this.clear();
  }

  /** Новая партия: всё, что не показано, — уже не про неё. */
  clear() {
    this.reader = null;
    this.src = null;
    this.turn = null;
    this.seq = -1;
    this.broken = false;
    this.later = [];
  }

  /** Кусок записи {turn, src, seq, key, d}. */
  push(msg) {
    const s = this.sceneOf();
    if (!s?.turn || !Array.isArray(msg?.d) || !Number.isInteger(msg.seq)) return;
    const now = s.turn.turnNumber;
    if (msg.turn < now) return;
    if (msg.turn > now) {
      this.later.push(msg);
      if (this.later.length > 400) this.later.shift();
      return;
    }
    let p = s.trackPlay;
    if (msg.src !== this.src || msg.turn !== this.turn || !p?.active || !p.live || p.turn !== msg.turn) {
      if (!msg.key) return;
      if (p?.active && p.live && p.turn === msg.turn) p.rebase();
      else p = s.trackLive(msg.turn);
      this.src = msg.src;
      this.turn = msg.turn;
      this.reader = new TrackReader();
      this.seq = msg.seq - 1;
      this.broken = false;
    }
    if (msg.seq <= this.seq) return;
    if (msg.seq !== this.seq + 1) this.broken = true;
    this.seq = msg.seq;
    if (this.broken) {
      if (!msg.key) return;
      this.broken = false;
    }
    p.push(this.reader.push(msg.d));
  }

  /**
   * Пришёл снимок: доиграть запись и положить его (apply). Показа нет или
   * снимок полный — сразу.
   */
  finish(msg, apply) {
    const s = this.sceneOf();
    if (!s) return;
    let p = s.trackPlay;
    // Прошлый снимок ещё ждал конца записи — досмотреть его сразу
    if (p?.ending) p.finishNow();
    p = s.trackPlay;
    const run = () => {
      if (this.sceneOf() !== s) return;
      s.trackStop();
      apply();
      this.src = null;
      // Куски следующего хода, пришедшие раньше этого снимка
      const later = this.later;
      this.later = [];
      for (const m of later) this.push(m);
    };
    if (p?.active && p.live && !msg.state?.full) p.end(msg.tend, run);
    else run();
  }
}
