/**
 * Правила тактики и крюка: трос (куда зацепится, можно ли, пустить),
 * подсказки рогатки и троса со счётчиками за все партии, запас шагов на
 * ход и его полоска, отход после выстрела, «Окопаться», подсказки «один
 * раз» (ui/Tips.js).
 *
 * Кто зовёт: Hud/AimController/бот — hookAnchor, canHook, tryHook,
 * slingHint/cancelHint/hookHint, digIn; Worm — walkBudget, spendWalk;
 * TurnManager — onRetreat, clearGuard; GameScene.update — _drawWalkBar,
 * _tipsTick; выстрел (Combat) — _bumpUse('sling').
 *
 * Ключи localStorage worms.slingUses и worms.hookUses не переименовывать:
 * worms.slingUses читает ещё и platform/onboard.js.
 */
import { CFG, DEPTH } from '../../config.js';
import { WEAPONS } from '../../weapons/index.js';
import { trackStep } from '../../net/server.js';
import { haptic } from '../../platform/telegram.js';

/** Подсказки своего хода: отправил ход — не показанные из них снимаются (Tips.cancel). */
export const TURN_TIPS = ['duel_play', 'wind', 'tac_move', 'tac_arm', 'tac_guard'];

export const Tactics = {
  /**
   * Куда зацепится трос, если пустить его от бойца в сторону точки (px, py):
   * первая твердь на луче в пределах длины троса.
   * @returns {{x:number, y:number}|null}
   */
  hookAnchor(worm, px, py) {
    const ox = worm.x, oy = worm.centerY;
    const d = Math.hypot(px - ox, py - oy);
    if (d < 6) return null;
    const dx = (px - ox) / d, dy = (py - oy) / d;
    const ray = this.terrain.raycast(ox, oy, ox + dx * CFG.HOOK_RANGE, oy + dy * CFG.HOOK_RANGE);
    if (!ray.hit) return null;
    if (Math.hypot(ray.x - ox, ray.y - oy) < CFG.HOOK_MIN) return null;
    return { x: ray.x, y: ray.y };
  },

  /** Можно ли сейчас пустить крюк (свой ход, крюки остались, не в полёте). */
  canHook() {
    const w = this.turn.activeWorm;
    return this.hooksLeft > 0 && this.canAct() && !!w && w.alive && !w.zip && !this.charging;
  },

  /**
   * Пустить крюк в сторону точки. Промах (не за что зацепиться) крюк не
   * тратит: наказывать за тап в небо незачем.
   */
  tryHook(px, py) {
    if (!this.canHook()) {
      // Молчать нельзя: игрок тапает в стену и не понимает, почему ничего
      if (this.hookPerTurn > 0 && this.hooksLeft <= 0 && this.canPlayerAct()) {
        this.fx.banner('тросы на этот ход кончились', '#ffd166', 900);
      }
      return false;
    }
    const w = this.turn.activeWorm;
    const a = this.hookAnchor(w, px, py);
    if (!a) {
      this.fx.banner('не достаёт', '#ffd166', 700);
      return false;
    }
    this.hooksLeft--;
    if (this._myStrike()) this.battleStats.hooks++;
    if (!this.isBotTurn()) this._countHookUse();
    w.startZip(a.x, a.y);
    w.setActiveMarker(false);
    this.fx.sound('rope');
    if (!this.isBotTurn()) haptic('shot');
    this.setCameraManual(false);
    return true;
  },

  /**
   * Подсказка про рогатку: пока игрок не выстрелил дважды, у бойца ходит
   * «палец» и показывает жест. Сначала учим стрелять, потом — тросу:
   * две подсказки разом на первом ходу только путают.
   */
  get slingHint() {
    if (this.coach) return this.coach.wantsSlingHint;
    if (!this.slingAim) return false;
    return this._uses('sling') < 2;
  },

  /**
   * Подпись у круга отмены («отпусти здесь — выстрела не будет»): первые
   * выстрелы рогаткой. Как отменить выстрел, сам никто не догадывался.
   */
  get cancelHint() {
    if (!this.slingAim) return false;
    return this._uses('sling') < 6;
  },

  /**
   * Подсказка про трос: пока игрок не пустил его три раза (за все партии),
   * точки, куда можно зацепиться, светятся, а под панелью висит строка.
   * Потом подсказка уходит сама — опытному она только мешает. Пока висит
   * подсказка рогатки — молчит: две разом на первом ходу только путают.
   */
  get hookHint() {
    if (this.coach) return this.coach.wantsHookHint;
    if (!this.sling || this.hookPerTurn <= 0 || this.slingHint) return false;
    // Только в первых двух своих ходах боя: дальше строка висела весь бой
    if (this.myTurns > 2) return false;
    return this._uses('hook') < 3;
  },

  /** Игрок пустил трос: шаг воронки «первый трос» и +1 к счётчику. */
  _countHookUse() {
    trackStep('first_hook', { once: true });
    this._bumpUse('hook');
  },

  /**
   * Сколько раз игрок пускал рогатку или трос (name: 'sling' | 'hook') —
   * за все партии. Читается из localStorage один раз (worms.slingUses,
   * worms.hookUses — ключи читает и platform/onboard.js) и дальше живёт в
   * _slingUses/_hookUses, переживая рестарт сцены. Раньше счётчик читался
   * только в подсказке, а та при обучении (Coach) молчала — и первый же
   * выстрел записывал 1 поверх настоящего числа.
   */
  _uses(name) {
    const f = `_${name}Uses`;
    if (this[f] == null) {
      try { this[f] = Number(localStorage.getItem(`worms.${name}Uses`)) || 0; } catch { this[f] = 0; }
    }
    return this[f];
  },

  /** +1 к счётчику _uses(name) — и сразу в localStorage. */
  _bumpUse(name) {
    const f = `_${name}Uses`;
    this[f] = this._uses(name) + 1;
    try { localStorage.setItem(`worms.${name}Uses`, String(this[f])); } catch { /* инкогнито */ }
  },

  /** Запас шагов полоской под своим бойцом: видно, сколько ещё пройдёт. */
  _drawWalkBar() {
    const w = this.turn.activeWorm;
    const show = this.walkPerTurn && w?.alive && this.canPlayerAct()
      && this.isLocalTeam(this.turn.currentTeam) && !w.zip && !this.charging;
    if (!show) { this.walkGfx?.setVisible(false); return; }
    // Кэш на одну партию: _initState обнуляет его, рестарт сцены уничтожает объект
    this.walkGfx ??= this.rig.world(this.add.graphics().setDepth(DEPTH.AIM));
    const g = this.walkGfx.setVisible(true);
    g.clear();
    const k = Math.max(0, Math.min(1, this.walkLeft / this.walkPerTurn));
    const bw = 40, bx = Math.round(w.x - bw / 2), by = Math.round(w.y + 6);
    g.fillStyle(0x10131a, 0.75).fillRoundedRect(bx - 2, by - 2, bw + 4, 9, 4);
    if (k > 0) g.fillStyle(k > 0.3 ? 0x8fe36b : 0xffb347, 1).fillRoundedRect(bx, by, Math.max(4, bw * k), 5, 2.5);
    else g.lineStyle(1.5, 0xff8a8a, 0.9).strokeRoundedRect(bx, by, bw, 5, 2.5);
  },

  /** Тактика: сколько ещё можно пройти этим бойцом в этом ходу; null — без счёта. */
  walkBudget(worm) {
    if (this.walkLeft == null || this.replaying || worm !== this.turn.activeWorm) return null;
    return this.walkLeft;
  },

  /** Потратить px из запаса шагов хода (Worm.walk, прыжок — 40). */
  spendWalk(px) {
    if (this.walkLeft != null) this.walkLeft = Math.max(0, this.walkLeft - px);
  },

  /** Тактика: выстрел долетел — три секунды на отход, шагов хватит на укрытие. */
  onRetreat() {
    // Обучение (Coach) говорит об отходе само
    if (!this.coach && !this.replaying && !this.isBotTurn() && this.isLocalTeam(this.turn.currentTeam)) {
      this.tips?.show('tac_retreat', '🏃 После выстрела — 3 секунды отойти в укрытие: стик или трос, если остался');
    }
    this.retreatAt = performance.now();
    if (this.walkLeft != null) this.walkLeft = Math.max(this.walkLeft, 160);
    if (this.isLocalTeam(this.turn.currentTeam) && !this.replaying) this.fx.banner('Отход!', '#9fd2ff', 900);
  },

  /** Можно ли закончить отход раньше: свой отход после выстрела, и палец уже не с самого выстрела. */
  canEndRetreat() {
    const t = this.turn;
    return Boolean(t.retreating && t.retreated && this.canPlayerAct() && !this.coachLessons && !t.activeWorm?.zip
      && performance.now() - (this.retreatAt ?? 0) >= 300);
  },

  /** «Готово»: отход не нужен — ход кончается сразу, как по часам (TurnManager.update). */
  endRetreat() {
    if (!this.canEndRetreat()) return false;
    this.turn.timeLeft = 0;
    this.haptic?.('tap');
    return true;
  },

  /** «Окопаться»: вместо выстрела — защита до своего следующего хода. */
  digIn() {
    const i = WEAPONS.findIndex((w) => w.id === 'guard');
    const w = this.turn.activeWorm;
    if (i < 0 || !w || !this.canAct() || this.turn.ammoOf(i) <= 0) return false;
    if (this.turn.weaponIndex !== i) this.turn.setWeaponIndex(i);
    if (this.turn.weaponIndex !== i) return false;
    this.fireActiveWorm(w.facing * 10, -10);
    return true;
  },

  /** Начало хода команды: её бойцы вылезают из окопа. */
  clearGuard(team) {
    for (const w of this.worms) if (w.team === team) w.guard = false;
  },

  /**
   * Подсказки «один раз» по ходу боя: первая дуэль — что за повтор, что
   * значит свой ход; первый ход с ветром — стрелка; новые правила — трос
   * и шаги, взвод, «Окопаться».
   * Обучение (Coach) говорит своё — тогда здесь молчим.
   */
  _tipsTick() {
    const t = this.tips;
    if (!t || this.fastForward || this.gameOverUi || this.match.tutorial) return;
    // Дуэль: свой ход ушёл — подсказки этого хода, не успевшие показаться, снимаем
    if (this.net?.isDuel && this.net.phase !== 'play' && t.busy) t.cancel(TURN_TIPS);
    // Плашка (вводная башни, «Ход: …») висит на том же месте под рядом
    // оружия — карточка подождёт, иначе закрыла бы её
    if (this._introPending > 0 || this._cardsWait
      || Math.max(this.fx?.bannerUntil ?? 0, this.cardsUntil ?? 0) > this.time.now) return;
    const n = this.net;
    if (n?.isDuel) {
      if (n.isRaid) {
        if (n.showing) t.show('raid_replay', '👀 Это повтор: так сходили друзья. Надоело — «Пропустить повтор» внизу');
        else if (n.phase === 'play' && this.canPlayerAct()) t.show('raid_play', '👹 Твой ход! Можно выйти и вернуться — только сходи до срока: иначе бой не засчитается никому');
      } else if (n.showing) t.show('duel_replay', '👀 Это повтор хода соперника — смотри, куда он стрелял. Надоело — «Пропустить повтор» внизу');
      else if (n.phase === 'play' && this.canPlayerAct()) {
        t.show('duel_play', '⚔️ Твой ход! На него сутки — можно выйти и вернуться. Часы пойдут, когда начнёшь');
      }
    }
    const mine = this.canPlayerAct() && this.isLocalTeam(this.turn.currentTeam) && !n?.showing;
    // Первый свой ход с заметным ветром — один раз: что значит стрелка вверху
    if (mine && Math.abs(this.wind ?? 0) >= 20) t.show('wind', 'Ветер сносит снаряд — смотри стрелку вверху');
    if (this.tactics && mine && !this.turn.retreating) {
      // Тросов за ход — по правилам партии (на башне два, в обучении один)
      t.show('tac_move', this.hookPerTurn === 1
        ? '🪢 Трос — один за ход, шаги — полоска под бойцом. За ход к врагу не подбежать — стреляй издалека'
        : `🪢 Тросов за ход — ${this.hookPerTurn}, шаги — полоска под бойцом. Цепляйся выше и стреляй издалека`);
      t.show('tac_arm', '🎯 Ракета взводится не сразу: вплотную почти не ранит. Прямое попадание — +40% урона');
      t.show('tac_guard', '🛡 Не достаёшь врага — тапни 🛡 на ленте два раза: окопаешься, урон вдвое меньше до твоего хода');
    }
  },
};
