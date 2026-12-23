/**
 * Кампания «История» на стороне сцены (match.mode 'story', core/match.js
 * storyMatch, данные — campaign/story.js): союзы сторон, правка земли
 * миссии, итог по задаче миссии, вводная и звёзды на экране итога.
 *
 *   союзы — rules.allies: [[0, 1], [2, 3]] — команды одной группы друг
 *     другу свои: бот не целится в союзника и боится его задеть (Bot.isOwn
 *     зовёт allied), победа — когда не осталось живых врагов стороны игрока;
 *   монстры для бота-союзника — storyMonsterFoes: бот на стороне игрока
 *     видит монстров (босса) целями, как SimBot в tools/sim;
 *   земля — match.earth: [{rect|oval:[x, y, w, h], cut?}] поверх карты от
 *     зерна: стены, ямы, полки. Рисуется в маску до первой картинки земли —
 *     выглядит как своя, а не как насыпь «Кома земли»;
 *   итог — storyVictory (из turn.checkVictory): свои кончились — провал;
 *     objective survive — продержаться N своих ходов (до начала N+1-го);
 *     с боссом — победа, когда босс повержен; иначе — когда враги кончились.
 *
 * Кто зовёт: world._buildTerrain (_shapeEarth), turn.checkVictory
 * (storyVictory), setup._introBanners (_storyIntro), result.onGameOver
 * (_storyRecord, _storyStars, _nextAction), ai/Bot.js (allied,
 * storyMonsterFoes — как scene.x?.(): переименование молча выключит союзы).
 *
 * ДЕТЕРМИНИЗМ: «История» — только офлайн, в сеть не ходит. Всё здесь
 * молчит вне mode 'story' (allied без rules.allies — false), поэтому
 * остальные режимы считаются ровно как раньше. ГПСЧ не тратится.
 * Русские строки — ключи src/i18n/en.js.
 */
import { CFG, DEPTH } from '../../config.js';
import { STORY, STORY_BY_ID, storyStarsFor, storyObjectiveText, storyOpen } from '../../campaign/story.js';
import { has, fitScale } from '../../core/assets.js';
import { storyMatch } from '../../core/match.js';
import { storyDone } from '../../platform/storyProgress.js';
import { TOP_H } from '../../ui/Hud.js';
import { font, UI } from '../../ui/theme.js';

export const Story = {
  /** Миссия «Истории» этого боя или null. */
  get storyDef() {
    return this.match.mode === 'story' ? STORY_BY_ID[this.match.storyId] ?? null : null;
  },

  /** Союзны ли команды a и b (разные; rules.allies). Без союзов — false. */
  allied(a, b) {
    const groups = this.rules?.allies;
    if (!groups || a === b) return false;
    return groups.some((g) => g.includes(a) && g.includes(b));
  },

  /** Своя ли сторона у команды t для игрока: его команда или союзная. */
  _storySide(t) {
    const mine = this.myTeamIndex;
    return t === mine || this.allied(t, mine);
  },

  /**
   * Монстры как цели бота (Bot.foes): только в «Истории» и только боту на
   * стороне игрока — враги игрока босса не трогают. Мелочь — только
   * ближняя. Обёртки с полями
   * бойца, которые читают решатели и оценка (как SimBot в tools/sim/agent.js).
   */
  storyMonsterFoes(worm) {
    if (!['story', 'siege'].includes(this.match.mode) || !this.monsters?.length || !this._storySide(worm.team)) return null;
    // Босс — всегда; мелочь — только подползшая: иначе бот палит по
    // кактусам на краю карты, пока босс бьёт по своим (как SimBot).
    // Тотемы Шамана — всегда и первыми, а сам он под защитой тотемов — мимо
    const shielded = (m) => m.totems?.some((t) => t.alive);
    return this.monsters.filter((m) => m.alive && !shielded(m)
      && (m.def.boss || m.kind === 'totem' || this.siege || Math.hypot(m.x - worm.x, m.y - worm.y) < 260)).map((m) => ({
      x: m.x, y: m.y, centerY: m.centerY, health: Math.min(m.hp, 100), alive: true, team: -1, guard: false,
      boss: Boolean(m.def.boss) || m.kind === 'totem', monster: m,
    }));
  },

  /**
   * Правка земли миссии (match.earth) — сразу после генерации карты: в
   * маску, solid, «верхи» этажей и картинку целиком. Координаты целые.
   */
  _shapeEarth(list) {
    const t = this.terrain;
    const ctx = t.maskCtx;
    for (const e of list) {
      const [x, y, w, h] = (e.rect ?? e.oval).map((v) => Math.round(v));
      ctx.globalCompositeOperation = e.cut ? 'destination-out' : 'source-over';
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      if (e.oval) ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      else ctx.rect(x, y, w, h);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    t._syncSolidFromMask();
    if (t.tops) t._findTops();
    t._paintTexture();
  },

  /**
   * Боец расстановки «Истории» встаёт на первую землю под точкой (y миссии —
   * «примерно здесь», а не пиксель в пиксель): опускается, пока корпус
   * свободен и опоры нет. Не дальше 700 px — дальше вода или край. Точка
   * внутри земли — сперва вверх, пока корпус не освободится (до 300 px).
   */
  _storyLand(worm) {
    for (let i = 0; i < 300 && !worm.bodyClear(worm.x, worm.y); i++) worm.y -= 1;
    for (let i = 0; i < 700 && worm.bodyClear(worm.x, worm.y + 1) && !worm.supported(worm.x, worm.y); i++) worm.y += 1;
  },

  /**
   * Итог боя «Истории»: индекс победителя, -1 (ничья) или null — играем.
   * Проигрыш — победила первая вражеская команда (для экрана итога это
   * просто «Поражение»).
   */
  storyVictory(atTurnEnd) {
    const m = this.storyDef;
    const mine = this.myTeamIndex;
    const n = this.match.teams.length;
    let foe = -1;
    for (let t = 0; t < n; t++) if (!this._storySide(t)) { foe = t; break; }
    // Врагов-бойцов нет (босс, союзники): «не я» — как в бою с Великаном
    // (turn.checkVictory) — 1 или 0, даже если такой команды нет
    const lose = foe >= 0 ? foe : (mine === 0 ? 1 : 0);
    if (!this.teamAlive(mine)) return lose;
    // Подопечный (objective.protect — номер команды): погиб — провал
    const o = m?.objective ?? {};
    if (Number.isInteger(o.protect) && !this.teamAlive(o.protect)) return lose;
    if (o.kind === 'survive' && atTurnEnd && this.myTurns >= (o.turns ?? 8) && this._storyNextTeam() === mine) return mine;
    if (this.match.boss) return this.monsters.some((x) => x.def.boss && x.alive) ? null : mine;
    for (let t = 0; t < n; t++) if (!this._storySide(t) && this.teamAlive(t)) return null;
    // Продержаться — это продержаться: выбил всех раньше срока — тоже победа
    return mine;
  },

  /** Чей ход следующий (как TurnManager._activate): первая живая команда после текущей. */
  _storyNextTeam() {
    const n = CFG.TEAMS, from = this.turn.currentTeam;
    for (let i = 1; i <= n; i++) {
      const t = (from + i) % n;
      if (this.teamAlive(t)) return t;
    }
    return from;
  },

  /** Вводная: строка миссии под верхней панелью и плашка с её особенностью. */
  _storyIntro() {
    const m = this.storyDef;
    if (!m) return;
    // Почтальон — с сумкой (WormView водит её за бойцом)
    if (m.id === 'cm-24' && has(this, 'fx_winter_mailbag')) {
      for (const w of this.worms) {
        if (w.team !== m.objective.protect) continue;
        w.bag = this.rig.world(this.add.image(w.x, w.y, 'fx_winter_mailbag').setScale(fitScale(this, 'fx_winter_mailbag', 24)).setDepth(DEPTH.WORM));
      }
    }
    const W = CFG.VIEW_W;
    const line = `${m.title} · ${storyObjectiveText(m)}`;
    this._storyLine = this.rig.ui(this.add.text(W / 2, TOP_H + 84, line, font(18, 800, UI.hint))
      .setOrigin(0.5, 0).setAlign('center').setScrollFactor(0).setDepth(DEPTH.HUD + 4));
    if (this._storyLine.width > W - 24) this._storyLine.setScale((W - 24) / this._storyLine.width);
    this._introPending++;
    this.time.delayedCall(450, () => {
      this._introPending--;
      this.fx.banner(m.twist, '#ffe27a', 3400, null);
    });
  },

  /**
   * Итог для прогресса (result.onGameOver): звёзды этого боя и потери.
   * @returns {{stars:number, lost:number}}
   */
  _storyScore(won) {
    const m = this.storyDef;
    const lost = this.worms.filter((w) => w.team === this.myTeamIndex && !w.alive).length;
    return { stars: won && m ? storyStarsFor(m, { turns: this.myTurns, lost }) : 0, lost };
  },

  /** Звёзды над заголовком итога и подсказка к следующей. */
  _storyStars(stars, coins) {
    const m = this.storyDef;
    if (!m) return;
    const y = CFG.VIEW_H / 2 - 210;
    for (let i = 0; i < 3; i++) {
      const on = i < stars;
      const t = this.rig.ui(this.add.text(CFG.VIEW_W / 2 + (i - 1) * 74, y, '★',
        font(64, 800, on ? '#ffd23f' : '#3a4052')).setOrigin(0.5).setScrollFactor(0)
        .setDepth(DEPTH.HUD + 11).setStroke('#10131a', 6).setScale(on ? 0.2 : 1));
      if (on) this.tweens.add({ targets: t, scale: 1, duration: 320, delay: 300 + i * 260, ease: 'Back.easeOut' });
      this.gameOverUi?.push(t);
    }
    const turns = m.stars?.turns;
    const hint = !stars ? 'попробуй ещё раз'
      : stars === 1 ? (turns ? `★★ — победи за ${turns} своих ходов` : '★★ — потеряй не больше одного бойца')
        : stars === 2 ? '★★★ — ещё и не потеряв ни одного бойца' : 'идеально!';
    const text = coins ? `${hint} · +${coins} монет за новые звёзды` : hint;
    const t = this.rig.ui(this.add.text(CFG.VIEW_W / 2, y + 52, text, font(19, 800, '#ffe27a'))
      .setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.HUD + 11).setStroke('#10131a', 5)
      .setWordWrapWidth(CFG.VIEW_W - 40).setAlign('center'));
    this.gameOverUi?.push(t);
  },

  /** «Дальше» после победы: следующая миссия, если открыта. */
  _storyNext() {
    const i = STORY.findIndex((x) => x.id === this.match.storyId);
    const next = STORY[i + 1];
    if (!next || !storyOpen(storyDone(), next.id)) return null;
    return { label: 'Дальше', match: storyMatch(next.id) };
  },
};
