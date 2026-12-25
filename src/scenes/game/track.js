/**
 * Запись хода и её показ на стороне сцены — «запись вместо пересчёта»:
 * ходящий пишет свой ход (net/trackRec.js), зритель проигрывает его как
 * видео (net/trackPlay.js), формат — net/track.js.
 *
 * Кто зовёт: GameScene.update — _trackRecTick (до физики), _tickTrack;
 * физика update и камера смотрят на trackShow/trackFlying; combat.js —
 * trackRec.fire/died; сессии — trackFinish (sendState: живой бой шлёт
 * последний кусок, дуэль берёт запись целиком), trackStop (перед снимком);
 * net/playback.js — trackPlay (живой показ кусками); net/duel.js —
 * playTrack (повтор хода соперника).
 *
 * Пишет только тот, кто ведёт идущую команду этого хода в сети или дуэли
 * (net.tracks, recTeam/myTeam, у дуэли — net.recording); хотсит и бой с
 * ботом не пишут. Запись живёт один ход: сменился ход или ведущий —
 * бросается, новую начнёт следующий кадр.
 */
import { STATE } from '../../core/TurnManager.js';
import { TrackRecorder } from '../../net/trackRec.js';
import { TrackPlayer } from '../../net/trackPlay.js';
import { TrackReader } from '../../net/track.js';

export const Track = {
  /** Идёт показ хода по записи: бойцов, снаряды и предметы ведёт она, а не физика (GameScene.update). */
  get trackShow() { return Boolean(this.trackPlay?.active); },

  /**
   * Раз в кадр, до физики: своя запись — начать, вести или бросить.
   * turboMs — шаг перемотки (setTurbo): часы записи идут по игре, иначе
   * промотанный ход и пересматривался бы в десять раз быстрее.
   */
  _trackRecTick(turboMs = 0) {
    const net = this.net, t = this.turn;
    const want = Boolean(net?.tracks && net.connected && t && t.turnNumber > 0 && t.state !== STATE.OVER
      && !this.fastForward && !this.replaying && !this.trackShow && !this.waitingPeer
      && t.currentTeam === (net.recTeam ?? net.myTeam) && (!net.isDuel || net.recording));
    let rec = this.trackRec;
    if (rec && (!want || rec.turn !== t.turnNumber || !rec.active)) { rec.stop(); rec = null; this.trackRec = null; }
    if (!rec && want) {
      rec = new TrackRecorder(this, { turn: t.turnNumber, send: net.isDuel ? null : (chunk) => net.sendTrack?.(chunk) });
      this.trackRec = rec;
    }
    rec?.tick(turboMs);
  },

  /**
   * Свой ход кончился (sendState сессии, очередь уже передана): запись
   * закрыть. opts.budget — дуэль: сколько байт можно занять.
   * @returns {{track?: object|null, end: number}|null} null — записи не было
   */
  trackFinish(opts) {
    const rec = this.trackRec;
    this.trackRec = null;
    return rec ? rec.finish(opts) : null;
  },

  /**
   * Дуэль: показать записанный ход ({k:'track', v, n, d}).
   * @returns {TrackPlayer|null} null — запись битая, показывать нечего
   */
  playTrack(track) {
    const frames = new TrackReader().push(track?.d);
    if (frames.length < 2 || !frames[0].key) return null;
    this.trackStop();
    const p = new TrackPlayer(this);
    p.load(frames);
    this.trackPlay = p;
    return p;
  },

  /** Живой бой: показ хода turn по кускам (net/playback.js) — идущий или новый. */
  trackLive(turn) {
    const p = this.trackPlay;
    if (p?.active && p.live && p.turn === turn) return p;
    this.trackStop();
    this.trackPlay = new TrackPlayer(this, { live: true, turn });
    return this.trackPlay;
  },

  /** Показ — долой (перед снимком, пропуском повтора, закрытием сцены). */
  trackStop() {
    this.trackPlay?.stop();
    this.trackPlay = null;
  },

  /**
   * Показ чужой записи этого хода оборвался, а ход дальше ведёт это
   * устройство («Лобби»: ушедшего доигрывает бот старшего, net/party.js):
   * что успели показать — теперь своя партия. Земля остаётся как есть,
   * выбывшие в показе гибнут (у ходившего они уже мертвы), снаряды записи
   * пропадают; итог ход отдаст своим снимком.
   */
  trackAdopt() {
    if (!this.trackPlay) return;
    this.trackStop();
    this.terrain.commit?.();
    this.replaying = false;
    for (const w of this.worms) {
      if (!w.down) continue;
      if (w.alive) w.kill(w.doomed ?? 'сеть');
      w.down = false;
      w.doomed = null;
    }
  },

  /** Кадр показа (часы — свои, performance.now). */
  _tickTrack() {
    this.trackPlay?.tick();
  },
};
