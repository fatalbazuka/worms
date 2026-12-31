/**
 * «Задача дня» на стороне сцены (match.mode 'puzzle', core/match.js
 * puzzleMatch): цель и попытка вверху экрана, подсказки после неудач,
 * показ решения, проверка цели после выстрела и свой экран итога.
 *
 * Ход один: игрок стреляет, всё затихает, и TurnManager.next зовёт
 * checkVictory(true) → puzzleOutcome — здесь цель сверяется по итогу
 * выстрела (core/puzzles.js judgePuzzle). Посреди хода (гибель бойца)
 * задача не решается: «двое одним» и «не задень своего» видно только в конце.
 *
 * Зачёт (_pzPractice, _pzFails — по сохранению на старте): попытка списывается на выстреле (_puzzleFired, из
 * Combat.fireActiveWorm), а не на итоге — выйти до разрыва и стрелять
 * заново нельзя. practice — переигровка вне зачёта (задача решена или
 * попытки кончились), demo — показ решения: выстрел делает сама сцена по
 * записи решения из набора, игрок только смотрит (canPlayerAct — false).
 *
 * Кто зовёт: setup._introBanners (_puzzleIntro), turn.checkVictory
 * (puzzleOutcome), combat.fireActiveWorm (_puzzleFired), result.onGameOver
 * (_puzzleOver), camera.frameTurn (_puzzleFrame). Тесты и tools/puzzles.mjs
 * читают _pzResult ({ok, why, counted, tries}).
 *
 * ДЕТЕРМИНИЗМ: ничего из этого не трогает rng и физику; показ решения
 * стреляет теми же vx, vy, что записал tools/puzzles.mjs. Русские строки —
 * ключи src/i18n/en.js.
 */
import { CFG, DEPTH } from '../../config.js';
import { STATE } from '../../core/TurnManager.js';
import { WEAPONS } from '../../weapons/index.js';
import { PUZZLES } from '../../campaign/puzzleSet.js';
import { puzzleMatch } from '../../core/match.js';
import { judgePuzzle, goalText, hintText, PUZZLE_TRIES, PUZZLE_DIFFS, puzzlesOfDay } from '../../core/puzzles.js';
import { recordPuzzleAttempt, recordPuzzleSolve, puzzleDay } from '../../platform/puzzles.js';
import { submitPuzzle } from '../../net/server.js';
import { haptic } from '../../platform/telegram.js';
import { music } from '../../audio/Music.js';
import { TOP_H } from '../../ui/Hud.js';
import { font, UI } from '../../ui/theme.js';
import { plural } from '../../core/nextgoal.js';

export const Puzzle = {
  /** Задача из набора по описанию партии (или null — описание без задачи). */
  get puzzleDef() {
    const id = this.match.puzzle?.id;
    return id ? this.match.puzzleDef ?? PUZZLES.find((p) => p.id === id) ?? null : null;
  },

  /**
   * Начало: здоровье до выстрела (для «не задень своего»), строка цели
   * вверху, подсказка по прошлым неудачам, в показе — сам выстрел.
   */
  _puzzleIntro() {
    const p = this.puzzleDef;
    const pz = this.match.puzzle;
    this._pzBefore = this.worms.map((w) => ({ team: w.team, hp: w.health, alive: w.alive }));
    // Зачёт — по сохранению, а не по описанию партии: перезапуск сцены
    // (клавиша R, «Ещё раз») несёт старое описание. Решена или попытки
    // кончились — партия вне зачёта
    const rec = pz.day && !pz.practice && !pz.demo ? puzzleDay(pz.day)[pz.slot] : null;
    this._pzPractice = pz.practice || pz.demo || !pz.day || !rec || Boolean(rec.s) || rec.t >= PUZZLE_TRIES;
    this._pzFails = rec && !this._pzPractice ? rec.t : pz.fails;
    this._pzShot = false;
    this._pzResult = null;
    if (!p) return;
    const goal = goalText(p);
    const n = pz.slot + 1;
    const head = pz.demo ? `Решение головоломки ${n}` : this._pzPractice ? `Головоломка ${n} · вне зачёта`
      : `Головоломка ${n} · попытка ${Math.min(PUZZLE_TRIES, this._pzFails + 1)} из ${PUZZLE_TRIES}`;
    const W = CFG.VIEW_W;
    const ui = (o) => this.rig.ui(o.setScrollFactor(0).setDepth(DEPTH.HUD + 4));
    // Ниже служебных кнопок под верхней панелью («☺», «⋯», арсенал)
    this._pzLine = ui(this.add.text(W / 2, TOP_H + 84, `${head}\n${goal}`, font(19, 800, UI.hint))
      .setOrigin(0.5, 0).setAlign('center').setLineSpacing(2));
    if (this._pzLine.width > W - 24) this._pzLine.setScale((W - 24) / this._pzLine.width);
    this.time.delayedCall(400, () => this.fx.banner(goal, '#ffe27a', 2400, null));
    const hint = pz.demo ? '' : hintText(p, this._pzFails);
    if (hint) this.time.delayedCall(2900, () => this.fx.banner(hint, '#8fe3ff', 3200, null));
    // После второй неудачи — направление и сила решения бледной стрелкой
    if (!pz.demo && this._pzFails >= 2) this._puzzleGhost(p.sol, 0.55);
    if (pz.demo) this._puzzleDemo(p.sol);
  },

  /** Кадр в начале: все бойцы задачи разом, а не только стрелок. */
  _puzzleFrame(worm) {
    const xs = this.worms.map((w) => w.x), ys = this.worms.map((w) => w.centerY);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    this.rig.frame(cx, Number.isFinite(cy) ? cy : worm.centerY);
  },

  /**
   * Стрелка решения: от бойца в сторону выстрела, длина — по силе. alpha —
   * насколько заметна (подсказка бледнее, чем показ решения).
   */
  _puzzleGhost(sol, alpha = 0.9) {
    const w = this.turn.activeWorm;
    if (!w || !sol) return;
    const len = Math.hypot(sol.vx, sol.vy) || 1;
    const k = 60 + 160 * Math.min(1, len / CFG.AIM_MAX_POWER);
    const nx = sol.vx / len, ny = sol.vy / len;
    const g = this.rig.world(this.add.graphics().setDepth(DEPTH.AIM));
    const x0 = w.x + nx * 22, y0 = w.centerY + ny * 22;
    for (let d = 0; d < k; d += 14) {
      g.lineStyle(5, 0x8fe3ff, alpha).lineBetween(x0 + nx * d, y0 + ny * d, x0 + nx * Math.min(k, d + 8), y0 + ny * Math.min(k, d + 8));
    }
    const ex = x0 + nx * k, ey = y0 + ny * k;
    const a = Math.atan2(ny, nx);
    g.fillStyle(0x8fe3ff, alpha).fillTriangle(
      ex + Math.cos(a) * 14, ey + Math.sin(a) * 14,
      ex + Math.cos(a + 2.4) * 12, ey + Math.sin(a + 2.4) * 12,
      ex + Math.cos(a - 2.4) * 12, ey + Math.sin(a - 2.4) * 12,
    );
    this._pzGhost = g;
  },

  /** Показ решения: оружие решения, стрелка, через секунду с небольшим — выстрел. */
  _puzzleDemo(sol) {
    if (!sol) return;
    const i = WEAPONS.findIndex((w) => w.id === sol.w);
    this.time.delayedCall(1300, () => {
      if (this.turn.state !== STATE.AIM || !this.turn.activeWorm) return;
      if (i >= 0) this.turn.setWeaponIndex(i);
      this.turn.activeWorm.facing = sol.vx >= 0 ? 1 : -1;
      this._puzzleGhost(sol, 0.95);
      this.time.delayedCall(1200, () => {
        this._pzGhost?.destroy();
        if (this.turn.state === STATE.AIM) this.fireActiveWorm(sol.vx, sol.vy);
      });
    });
  },

  /** Выстрел сделан (Combat.fireActiveWorm): в зачётной партии — попытка списана. */
  _puzzleFired() {
    if (this._pzShot) return;
    this._pzShot = true;
    this._pzGhost?.destroy();
    const pz = this.match.puzzle;
    this._pzCount = { counted: false, tries: this._pzFails };
    if (this._pzPractice) return;
    this._pzCount = recordPuzzleAttempt(pz.day, pz.slot);
  },

  /**
   * Итог задачи (checkVictory): только в конце хода (atTurnEnd), иначе null —
   * гибель посреди полёта задачу не решает. 'win' / 'lose'.
   */
  puzzleOutcome(atTurnEnd) {
    if (!atTurnEnd) return null;
    if (!this._pzShot) {
      this._pzResult = { ok: false, why: 'время вышло', counted: false, tries: this._pzFails ?? 0 };
      return 'lose';
    }
    const after = this.worms.map((w) => {
      const ko = this.kos?.find((k) => k.worm === w);
      return { team: w.team, hp: w.health, alive: w.alive, cause: ko && (ko.kind === 'off' || ko.kind === 'drown') ? 'утонул' : '' };
    });
    const r = judgePuzzle(this.puzzleDef?.goal ?? 'kill', this._pzBefore ?? after, after);
    this._pzResult = { ...r, counted: this._pzCount?.counted ?? false, tries: this._pzCount?.tries ?? 0 };
    return r.ok ? 'win' : 'lose';
  },

  /**
   * Экран итога задачи — вместо обычного (без опыта, заданий и рейтинга:
   * задачи не фармят бои). Решено — монеты; мимо — что не так и подсказка;
   * три неудачи — «Показать решение».
   */
  _puzzleOver() {
    const p = this.puzzleDef;
    const pz = this.match.puzzle;
    const r = this._pzResult ?? { ok: false, why: '', counted: false, tries: this._pzFails };
    const W = CFG.VIEW_W, H = CFG.VIEW_H, cx = W / 2;
    const ui = (o, d = 11) => { this.rig.ui(o.setScrollFactor(0).setDepth(DEPTH.HUD + d)); this.gameOverUi.push(o); return o; };
    this.gameOverUi = [];
    this._pzLine?.destroy();
    this.fx.raiseBanners();
    this.koLog?.clear();
    ui(this.add.rectangle(0, 0, W, H, 0x070b14, 0.55).setOrigin(0, 0), 10);

    // Зачёт: решено — монеты и серия; попытка — на сервер (таблица дня)
    let reward = null;
    if (r.ok && r.counted) reward = recordPuzzleSolve(pz.day, pz.slot, p?.diff ?? PUZZLE_DIFFS[pz.slot]);
    if (r.counted && p) submitPuzzle({ day: pz.day, n: pz.slot, id: p.id, tries: r.tries, solved: r.ok });

    const fails = r.ok ? this._pzFails : this._pzFails + (r.counted ? 1 : 0);
    const left = PUZZLE_TRIES - fails;
    const title = pz.demo ? 'Вот решение' : r.ok ? 'Решено!' : r.why === 'время вышло' ? 'Время вышло' : 'Мимо';
    const t = ui(this.add.text(cx, H / 2 - 40, title, font(50, 900, r.ok ? '#8ef0a0' : pz.demo ? UI.hint : '#ff9a9a')).setOrigin(0.5));
    t.setScale(0.3);
    this.tweens.add({ targets: t, scale: 1, duration: 420, ease: 'Back.easeOut' });

    const lines = [];
    if (r.ok && !pz.demo) {
      if (r.counted) lines.push(`с ${r.tries}-й попытки`);
      else lines.push('вне зачёта');
    } else if (!r.ok && !pz.demo) {
      if (r.why && r.why !== 'время вышло') lines.push(r.why);
      if (r.why === 'время вышло') lines.push('выстрела не было — попытка не списана');
      else if (r.counted && left > 0) lines.push(`осталось ${left} ${plural(left, ['попытка', 'попытки', 'попыток'])}`);
      else if (r.counted) lines.push('попытки кончились — посмотри решение');
    }
    const sub = ui(this.add.text(cx, H / 2 + 10, lines.join(' · '), font(22, 800, UI.text)).setOrigin(0.5));
    if (sub.width > W - 32) sub.setScale((W - 32) / sub.width);

    // Монеты — строкой над заголовком
    if (reward) {
      const parts = [];
      if (reward.coins) parts.push(`+${reward.coins} монет`);
      if (reward.all) parts.push(`все три головоломки — ещё +${reward.all}`);
      if (reward.bonus) parts.push(`серия ${reward.streak} ${plural(reward.streak, ['день', 'дня', 'дней'])} — +${reward.bonus}`);
      if (parts.length) {
        const c = ui(this.add.text(cx, H / 2 - 104, parts.join(' · '), font(22, 800, '#ffe27a')).setOrigin(0.5).setScale(0.4));
        this.tweens.add({ targets: c, scale: Math.min(1, (W - 32) / c.width), duration: 380, delay: 250, ease: 'Back.easeOut' });
      }
    }
    // Подсказка к следующей попытке
    const hint = !r.ok && !pz.demo && r.counted && left > 0 && p ? hintText(p, fails) : '';
    if (hint) {
      const h = ui(this.add.text(cx, H / 2 + 46, hint, font(18, 800, '#8fe3ff')).setOrigin(0.5).setAlign('center')
        .setWordWrapWidth(W - 40));
      if (h.width > W - 32) h.setScale((W - 32) / h.width);
    }

    const ok = r.ok && !pz.demo;
    this.fx.sound(ok ? 'victory' : 'defeat');
    music.sting(ok ? 'victory' : 'defeat');
    haptic(ok ? 'win' : 'lose');
    if (ok) this.fx.confetti();

    this.time.delayedCall(450, () => {
      if (!this.gameOverUi) return;
      const again = (opts) => this._startNext(puzzleMatch(p.id, { day: pz.day, slot: pz.slot, ...opts }));
      const open = !this._pzPractice;
      const play = (label, key, fn) => this._overButton(-140, label, fn, key);
      if (ok && open) {
        // Следующая нерешённая задача дня — сразу отсюда
        const next = this._nextPuzzle();
        if (next) play('Дальше', 'next', () => this._startNext(next));
        else play('Ещё раз', 'again', () => again({ practice: true }));
      } else if (!r.ok && !pz.demo && open && r.why === 'время вышло') {
        play('Ещё раз', 'again', () => again({ fails: this._pzFails }));
      } else if (!r.ok && !pz.demo && open && left > 0) {
        play('Ещё попытка', 'again', () => again({ fails }));
      } else if (!pz.demo && !r.ok) {
        play('Показать решение', 'solution', () => again({ demo: true, practice: true }));
      } else {
        play('Ещё раз', 'again', () => again({ practice: true }));
      }
      this._overButton(140, 'К головоломкам', () => this.toMenu(), 'menu');
    });
  },

  /** Следующая задача дня, ещё открытая в зачёт (по кругу после этой), — описание партии или null. */
  _nextPuzzle() {
    const pz = this.match.puzzle;
    const list = puzzlesOfDay(pz.day);
    const rec = puzzleDay(pz.day);
    for (let k = 1; k <= 2; k++) {
      const slot = (pz.slot + k) % 3;
      const e = rec[slot];
      if (list[slot] && e && !e.s && e.t < PUZZLE_TRIES) {
        return puzzleMatch(list[slot].id, { day: pz.day, slot, fails: e.t });
      }
    }
    return null;
  },
};
