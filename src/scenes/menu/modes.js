/**
 * «Ещё режимы», «Сегодня» и всё, что из них открывается: испытания, «Башня
 * дня», полигон; выбор силы бота; карта кампании «Подъём» и вводные перед боем.
 *
 * Экспорт: ModesPart — методы для MenuScene.prototype (через src/core/mixin.js);
 * todayWaiting() — есть ли что забрать сегодня (точка на главной).
 * Зовут: главная (menu/root.js), возврат из боя (registry returnTo:
 * challenges, daily, ascent), тесты (showDailyTower — await, showTower…).
 *
 * Навигация: «Ещё режимы», «Сегодня» и обе кампании открываются с главной —
 * внизу у них вкладки. Главы (menu/story.js) и «Подъём» — один раздел
 * «Кампания» с переключателем сверху (_campaignTabs). Остальное — второй
 * уровень, у него «назад».
 *
 * Подводные камни:
 *   - showAscentBrief/showChallengeBrief кладут в section стрелку, а не
 *     метод: перерисовка (поворот) должна помнить, какой бой открыт.
 *   - showDailyTower — async: рисует таблицу после ответа сервера; тесты
 *     его ждут. Склонение «хода/ходов» там грубое («1 хода»): правильное
 *     потребовало бы новых строк в src/i18n/en.js.
 *   - showAscent раздаёт коробки за главы, пройденные до того, как за них
 *     стали давать награду (claimChapterBoxes) — при каждом открытии карты.
 */
import { UI, font } from '../../ui/theme.js';
import { towerMatch, rookieMatch, challengeMatch, ascentMatch, dailyMatch, rangeMatch } from '../../core/match.js';
import { onboardStage } from '../../platform/onboard.js';
import { CHALLENGES, challengeOpen, totalStars, STAR_COINS } from '../../campaign/challenges.js';
import { adminOpen } from '../../platform/player.js';
import { ASCENT, CHAPTERS, ascentOpen, ascentStarTurns, bossName, chapterOf } from '../../campaign/ascent.js';
import { AFFIXES, DEFAULT_AFFIXES } from '../../entities/Affixes.js';
import { ascentDone, ascentStars, claimChapterBoxes } from '../../platform/ascent.js';
import { challengeStars } from '../../platform/challenges.js';
import { TASK_BY_ID, dayKey } from '../../core/daily.js';
import { dailyState, rewardWaiting } from '../../platform/daily.js';
import { PUZZLES } from '../../campaign/puzzleSet.js';
import { puzzleDay } from '../../platform/puzzles.js';
import { dailyTowerStreak, dailyTowerWon } from '../../platform/dailytower.js';
import { streakBonus } from '../../core/dailytower.js';
import { fetchDailyTower } from '../../net/server.js';
import { haptic } from '../../platform/telegram.js';
import { sfx } from '../../audio/Sfx.js';
import { grantBoxes, grantChapterSkins } from '../../platform/skins.js';
import { SKIN_BY_ID } from '../../core/skins.js';
import { plural } from './format.js';

/** Подпись «Задач дня»: сколько решено сегодня (или зов). */
function puzzleHint() {
  const solved = puzzleDay(dayKey()).filter((e) => e.s).length;
  return solved ? `решено ${solved} из 3` : 'три в день';
}

/** Точка: задачи есть, а сегодня ещё ни одной попытки. */
function puzzlesWaiting() {
  return PUZZLES.length > 0 && puzzleDay(dayKey()).every((e) => e.t === 0);
}

/** Есть что забрать или решить сегодня — точка на «Сегодня» (menu/root.js). */
export const todayWaiting = () => rewardWaiting() || puzzlesWaiting();

/** Кнопка «В бой» на вводной перед боем. */
const startStyle = (portrait) => (portrait
  ? { variant: 'primary', w: 360, h: 88, titleSize: 30 } : { variant: 'primary', w: 300, h: 66 });

export class ModesPart {
  /** «Ещё режимы»: то, чего нет на главной, — живой бой, испытания, полигон. */
  showModes() {
    this.section = this.showModes;
    this._clear();
    this._title('Ещё режимы');
    const stars = totalStars(challengeStars());
    this._bigRows([
      ['online', 'Бой по сети', 'живой соперник · на рейтинг', () => this.showOnline(), 'blue', 'ui_ic_duel'],
      ['challenges', 'Испытания', `★ ${stars} из ${CHALLENGES.length * 3}`, () => this.showChallenges(), 'orange', 'ui_ic_tasks'],
      ['range', 'Полигон', 'всё оружие · мишени', () => this.start(rangeMatch()), 'green', 'ui_ic_modes'],
    ]);
    this._tabs('battle');
  }

  /** «Сегодня»: всё ежедневное — задания, задачи дня, башня дня. Точка — есть что забрать или решить. */
  showToday() {
    this.section = this.showToday;
    this._clear();
    this._title('Сегодня', 'обновляется каждый день в полночь');
    const { tasks } = dailyState();
    const done = tasks.filter((t) => t.progress >= (TASK_BY_ID[t.id]?.goal ?? Infinity)).length;
    this._bigRows([
      ['tasks', 'Задания', `${done} из ${tasks.length}`, () => this.showTasks(), 'orange', 'ui_ic_tasks', rewardWaiting()],
      ['puzzles', 'Головоломки', puzzleHint(), () => this.showPuzzles(), 'blue', 'ui_ic_tasks', puzzlesWaiting()],
      ['daily', 'Башня дня', dailyTowerWon(dayKey()) ? 'взята · одна на всех' : 'одна башня на всех', () => this.showDailyTower(), 'green', 'ui_ic_tours'],
    ]);
    this._tabs('battle');
  }

  /** Крупные строки под заголовком: [ключ, название, подпись, куда, цвет, значок, точка]. */
  _bigRows(rows) {
    const w = Math.min(this.W - 64, 620), h = this.portrait ? 124 : 96;
    rows.forEach(([key, title, hint, go, variant, icon, dot], i) => {
      const y = 170 + h / 2 + i * (h + 18);
      this._button(key, this.W / 2, y, title, hint, go, { w, h, titleSize: 36, hintSize: 26, variant, icon });
      if (dot) this._dot(this.W / 2 + w / 2 - 12, y - h / 2 + 12);
    });
  }

  /**
   * Низ экрана «Кампании»: вкладки меню, над ними — переключатель «Главы /
   * Подъём» (on — 'story' | 'ascent'). Прибит к экрану: карта крутится под
   * ним. Звать вместо _tabs, до _scrollable (footH — занятое снизу).
   */
  _campaignTabs(on) {
    const cx = this.W / 2, w = 220;
    const tabH = this._tabs('battle');
    const n = this.items.length, y = this.bottomY(0) - tabH - 38;
    [['campaign-story', 'Главы', 'story', () => this.showStory()],
      ['campaign-ascent', 'Подъём', 'ascent', () => this.showAscent()]].forEach(([key, label, id, go], i) => {
      this._button(key, cx + (i ? 1 : -1) * (w / 2 + 8), y, label, '', go, { w, h: 64, variant: id === on ? 'active' : 'normal' });
    });
    this._pinToScreen(n);
    this.footH = (this.footH ?? tabH) + 76;
  }

  /** «Бой с ботом»: сила бота или вдвоём на одном телефоне; выбор запоминается. */
  showTower() {
    this.section = this.showTower;
    this._clear();
    const base = towerMatch('fighter').rules;
    const hooks = base.hook ?? 0;
    this._title('Башня', `по два бойца · ход ${base.turnTime} с · тросов за ход: ${hooks}`);
    const cx = this.W / 2;
    const y0 = 196, step = 106;
    const big = this.rowStyle;
    // Выбор запоминается: «Быстрый бой» на главном запускает его же
    // Новичку без первой победы «Новичок» — бережный бой (rookieMatch), как в итоге боя
    // Стадию читаем ДО записи выбора: запись сама переводит игрока в «free»
    const newbie = onboardStage() === 'rookie';
    const go = (level) => {
      const match = level === 'rookie' && newbie ? rookieMatch() : towerMatch(level);
      this.playChoice = { level };
      this.start(match);
    };
    // Выделен тот, с кого стоит начать: новичку — «Новичок», остальным — «Боец»
    this._button('tower-fighter', cx, newbie ? y0 + step : y0, 'Против бота: Боец', 'считает выстрел и пользуется тросом',
      () => go('fighter'), newbie ? big : { ...big, variant: 'primary' });
    this._button('tower-rookie', cx, newbie ? y0 : y0 + step, 'Против бота: Новичок', newbie ? 'начни с него · стоит на месте, целится грубо' : 'стоит на месте, целится грубо',
      () => go('rookie'), newbie ? { ...big, variant: 'primary' } : big);
    this._button('tower-sniper', cx, y0 + step * 2, 'Против бота: Снайпер', 'промахивается редко',
      () => go('sniper'), big);
    this._button('tower-hotseat', cx, y0 + step * 3, 'Вдвоём на одном телефоне', 'ходы по очереди',
      () => go(null), big);
    // С другом — всегда шахматная партия: каждый со своего телефона, когда удобно
    this._button('tower-friend', cx, y0 + step * 4, '⚔️ С другом', 'дуэль · каждый со своего телефона',
      () => this._inviteFriend(), big);
    this._back();
  }

  /** Башня дня: таблица дня, моё место, «В бой». Без сервера — просто бой. */
  async showDailyTower() {
    this.section = this.showDailyTower;
    this._clear();
    this._title('Башня дня', 'меньше ходов — выше место');
    const cx = this.W / 2;
    const wait = this.add.text(cx, 190, 'загружаю таблицу…', font(this.fz(this.fs(14)), 700, UI.textDim)).setOrigin(0.5, 0);
    this.items.push(wait);
    this._back(() => this.showToday());
    const local = (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    })();
    const res = await fetchDailyTower();
    if (this.section !== this.showDailyTower) return;
    wait.destroy();
    const day = res?.day ?? local;
    const w = Math.min(560, this.W - 48);
    let y = 186;
    if (res) {
      const head = res.players ? `сегодня сыграли: ${res.players}` : 'сегодня ещё никто не играл — будь первым';
      this.items.push(this.add.text(cx, y, head, font(this.fz(this.fs(14)), 700, UI.textDim)).setOrigin(0.5, 0));
      y += 34;
      // Планка дня — чтобы было что побить ещё до боя
      const best = res.top[0];
      if (best?.won) {
        this.items.push(this.add.text(cx, y, `лучший сегодня: ${best.turns} ${best.turns < 5 ? 'хода' : 'ходов'} — ${best.name}`,
          font(this.fz(this.fs(16)), 800, '#ffe27a')).setOrigin(0.5, 0));
        y += 36;
      }
      y += 6;
      res.top.slice(0, this.portrait ? 10 : 5).forEach((r, i) => {
        const what = r.won ? `${r.turns} ${r.turns < 5 ? 'хода' : 'ходов'} · ${r.hp} hp` : 'не взял';
        this.items.push(this.add.text(cx - w / 2, y, `${i + 1}. ${r.name}`, font(this.fz(this.fs(15)), 800, i < 3 ? UI.accent : UI.text)).setOrigin(0, 0));
        this.items.push(this.add.text(cx + w / 2, y, what, font(this.fz(this.fs(15)), 700, UI.textDim)).setOrigin(1, 0));
        y += this.portrait ? 40 : 30;
      });
      if (res.me) {
        const me = res.me.won ? `${res.me.turns} ходов · ${res.me.hp} hp` : 'пока не взята';
        this.items.push(this.add.text(cx, y + 8, `ты: место ${res.me.place} · ${me} · попыток ${res.me.tries}`,
          font(this.fz(this.fs(15)), 800, '#8ef0a0')).setOrigin(0.5, 0));
        y += 40;
      }
    } else {
      this.items.push(this.add.text(cx, y, 'таблица дня — в Telegram', font(this.fz(this.fs(14)), 700, UI.textDim)).setOrigin(0.5, 0));
      y += 40;
    }
    // Своя серия «Башни дня»: дни подряд с победой, бонус на 3-й и 7-й
    const streak = dailyTowerStreak(day);
    let next = streak + 1;
    while (!streakBonus(next)) next++;
    const left = next - streak;
    const streakLine = streak
      ? `серия башни: ${streak} ${plural(streak, 'день', 'дня', 'дней')} · ещё ${left} ${plural(left, 'день', 'дня', 'дней')} — +${streakBonus(next)} монет`
      : `бери башню каждый день: на 3-й день подряд +${streakBonus(3)} монет`;
    const sl = this.add.text(cx, y + 6, streakLine, font(this.fz(this.fs(15)), 800, streak ? '#8fe3ff' : UI.textDim))
      .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(this.W - 60);
    this.items.push(sl);
    y += sl.height + 16;
    const won = dailyTowerWon(day);
    this._button('daily-go', cx, Math.max(y + 70, this.portrait ? 640 : 0), won ? 'Ещё попытка' : 'В бой',
      won ? 'в таблице — лучшая попытка дня' : 'первая победа дня — +60 монет',
      () => this.start(dailyMatch(day)),
      this.portrait ? { variant: 'primary', w: Math.min(this.W - 48, 580), h: 104, titleSize: 34 } : { variant: 'primary', w: 480, h: 84 });
  }

  /**
   * Карта «Подъёма»: тропа снизу вверх — двадцать боёв узлами, четыре главы
   * со своим видом (цвет и значок места), у босса узел крупнее и с его
   * портретом. У узла — звёзды; текущий бой подсвечен, и карта открывается
   * прокрученной к нему. Тап по узлу — описание боя.
   * Плоский список не звал переигрывать; тропа со звёздами — зовёт.
   */
  showAscent() {
    const keep = this.section === this.showAscent ? this.scrollY : null;
    this.section = this.showAscent;
    this._clear();
    const done = ascentDone();
    const stars = ascentStars();
    const total = ASCENT.reduce((a, m) => a + (stars[m.id] ?? 0), 0);
    this._title('Кампания', `пройдено ${done.size} из ${ASCENT.length} · ★ ${total} из ${ASCENT.length * 3}`);
    // Главы, пройденные раньше, чем за них стали давать коробку, — задним числом
    const fresh = claimChapterBoxes();
    // И скины глав (тоже задним числом) — отдельной плашкой ниже
    const skins = grantChapterSkins().map((id) => SKIN_BY_ID[id]?.name).filter(Boolean);
    if (skins.length) {
      haptic('win');
      const note = this.add.text(this.W / 2, 210 + this.oy, `🏆 Скин за главу: ${skins.join(', ')}!`,
        font(this.fz(22), 900, '#1a1408')).setOrigin(0.5).setPadding(16, 8, 16, 8).setBackgroundColor('#ffd166')
        .setScrollFactor(0).setDepth(50);
      this.items.push(note);
      this.tweens.add({ targets: note, alpha: 0, delay: 3600, duration: 500 });
    }
    if (fresh.length) {
      grantBoxes(fresh.length);
      haptic('win');
      sfx.play('pickup');
      // Плашка поверх карты — не крутится вместе с ней
      const note = this.add.text(this.W / 2, 150 + this.oy, fresh.length > 1
        ? `🎁 Главы пройдены — коробки со скином ×${fresh.length}` : '🎁 Глава пройдена — коробка со скином!',
      font(this.fz(22), 900, '#1a1408')).setOrigin(0.5).setPadding(16, 8, 16, 8).setBackgroundColor('#8ef0a0')
        .setScrollFactor(0).setDepth(50);
      this.items.push(note);
      this.tweens.add({ targets: note, alpha: 0, delay: 3200, duration: 500 });
    }

    const W = this.W, cx = W / 2;
    const step = this.portrait ? 132 : 112;
    const head = this.portrait ? 120 : 100;
    const amp = Math.min(W * 0.2, 190);
    const look = {
      foot: { color: 0x4f9a46, icon: 'mountain' }, glacier: { color: 0x6fc3e8, icon: 'snowflake' },
      crater: { color: 0xe0642c, icon: 'volcano' }, space: { color: 0x8a6cf0, icon: 'planet' },
    };
    // Сверху вниз: последняя глава — наверху, первый бой — в самом низу
    const rows = [];
    let y = 190;
    for (const ch of [...CHAPTERS].reverse()) {
      rows.push({ kind: 'chapter', ch, y: y + head / 2 });
      y += head;
      const list = ASCENT.filter((m) => m.chapter === ch.id).reverse();
      for (const m of list) {
        const i = ASCENT.indexOf(m);
        rows.push({ kind: 'node', m, i, y: y + step / 2, x: cx + Math.sin(i * 1.15) * amp });
        y += step;
      }
    }
    const bottom = y;
    const nodes = rows.filter((r) => r.kind === 'node');
    const current = nodes.find((r) => ascentOpen(r.i, done) && !done.has(r.m.id))
      ?? nodes.find((r) => r.i === ASCENT.length - 1);

    // Тропа: отрезки между соседними боями, пройденные — золотом
    const path = this.add.graphics().setDepth(-1);
    for (const r of nodes) {
      const prev = nodes.find((o) => o.i === r.i - 1);
      if (!prev) continue;
      const gone = done.has(prev.m.id);
      path.lineStyle(gone ? 10 : 8, gone ? 0xffc247 : 0x2a3350, 1).lineBetween(prev.x, prev.y, r.x, r.y);
    }
    this.items.push(path);

    for (const r of rows) {
      if (r.kind === 'chapter') {
        const lk = look[r.ch.id];
        const n = ASCENT.filter((m) => m.chapter === r.ch.id);
        const got = n.filter((m) => done.has(m.id)).length;
        const open = adminOpen() || ascentOpen(ASCENT.indexOf(n[0]), done);
        const bw = Math.min(W - 48, 620), bh = head - 28;
        const g = this.add.graphics();
        g.fillStyle(lk.color, open ? 0.28 : 0.12).fillRoundedRect(cx - bw / 2, r.y - bh / 2, bw, bh, 22);
        g.lineStyle(3, lk.color, open ? 0.9 : 0.4).strokeRoundedRect(cx - bw / 2, r.y - bh / 2, bw, bh, 22);
        this.items.push(g);
        const ix = cx - bw / 2 + 44;
        if (this.textures.exists(`emoji_${lk.icon}`)) {
          this.items.push(this.add.image(ix, r.y, `emoji_${lk.icon}`).setScale(52 / 128).setAlpha(open ? 1 : 0.5));
        }
        const idx = CHAPTERS.indexOf(r.ch) + 1;
        this.items.push(this.add.text(ix + 40, r.y - 12, `Глава ${idx} · ${r.ch.title}`, font(this.fz(this.portrait ? 26 : 23), 800, open ? UI.text : UI.textDim))
          .setOrigin(0, 0.5));
        const sub = !open ? 'откроется после предыдущей главы'
          : got === n.length ? '✓ пройдена · коробка со скином получена' : `${got} из ${n.length} · вся глава — коробка со скином`;
        this.items.push(this.add.text(ix + 40, r.y + 18, sub, font(this.fz(this.fs(14)), 700, got === n.length ? '#8ef0a0' : UI.textDim))
          .setOrigin(0, 0.5));
        continue;
      }
      const { m, i } = r;
      const open = adminOpen() || ascentOpen(i, done), won = done.has(m.id), now = r === current;
      const rad = m.boss ? 54 : 38;
      if (now) {
        const ring = this.add.circle(r.x, r.y, rad + 12).setStrokeStyle(5, 0x8fe3ff, 0.9);
        this.tweens.add({ targets: ring, scale: 1.12, alpha: 0.4, duration: 800, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        this.items.push(ring);
      }
      const fill = won ? 0xffc247 : open ? 0x8fe3ff : 0x22293a;
      const node = this.add.circle(r.x, r.y, rad, fill).setStrokeStyle(5, now ? 0xffffff : 0x0b1018);
      this.items.push(node);
      const bossKey = m.boss ? { true: 'mon_boss', yeti: 'mon_yeti', golem: 'mon_golem', slimeking: 'mon_slime' }[m.boss] : null;
      if (bossKey && this.textures.exists(bossKey)) {
        const img = this.add.image(r.x, r.y + 4, bossKey);
        img.setScale(Math.min((rad * 1.8) / img.width, (rad * 1.8) / img.height)).setAlpha(open ? 1 : 0.45);
        if (!open) img.setTint(0x555a66);
        this.items.push(img);
      } else {
        const num = this.add.text(r.x, r.y, `${i + 1}`, font(this.fz(30), 900, open ? '#2a1c06' : UI.textDim)).setOrigin(0.5);
        if (open) num.setStroke('#000000', 0);
        this.items.push(num);
      }
      // Звёзды — под узлом
      const st = stars[m.id] ?? 0;
      for (let k = 0; k < 3; k++) {
        this.items.push(this.add.text(r.x + (k - 1) * 26, r.y + rad + 16, '★',
          font(this.fz(24), 900, k < st ? '#ffd23f' : won ? '#5a5f70' : '#2c3242')).setOrigin(0.5));
      }
      // Название — сбоку, со стороны центра экрана
      const right = r.x <= cx;
      const tx = r.x + (right ? 1 : -1) * (rad + 18);
      const title = this.add.text(tx, r.y - 10, m.title, font(this.fz(this.portrait ? 22 : 20), 800, open ? UI.text : UI.textDim))
        .setOrigin(right ? 0 : 1, 0.5);
      this.items.push(title);
      const hint = now ? (won ? 'ещё звёзды?' : 'ты здесь') : !open ? '' : st < 3 ? `★ ${st} из 3` : 'все звёзды';
      if (hint) {
        this.items.push(this.add.text(tx, r.y + 18, m.boss ? `босс · ${hint}` : hint,
          font(this.fz(this.fs(13)), 700, now ? '#8fe3ff' : UI.textDim)).setOrigin(right ? 0 : 1, 0.5));
      }
      if (open) {
        node.setInteractive({ useHandCursor: true });
        node.on('pointerup', () => { if (!this._dragging) { haptic('tap'); this.showAscentBrief(m); } });
      }
      this.buttons[`up-${m.id}`] = { x: r.x, y: r.y + this.oy, w: rad * 2, h: rad * 2, enabled: open };
    }
    this._campaignTabs('ascent');
    this._scrollable(bottom + 40);
    // Открыли — текущий бой на виду, посередине экрана
    const mid = (this.bottomY(this.footH ?? 96) + 160) / 2;
    this._setScroll(keep ?? (current ? current.y - mid : 0));
  }

  /** Вводная боя «Подъёма»: описание, кто против кого, аффиксы, «В бой». */
  showAscentBrief(m) {
    this.section = () => this.showAscentBrief(m);
    this._clear();
    this._title(m.title, ascentDone().has(m.id) ? 'пройдено' : '');
    const cx = this.W / 2;
    const w = Math.min(640, this.W - 56);
    const mons = m.monsters ?? {};
    const parts = [];
    if (m.boss) parts.push(`босс: ${bossName(m)}`);
    if (mons.slime) parts.push(`слизней: ${mons.slime}`);
    if (mons.cactus) parts.push(`кактусов: ${mons.cactus}`);
    const sides = m.teams.length > 1
      ? `${m.teams[0].worms} против ${m.teams[1].worms}`
      : `${m.teams[0].worms} бойца против босса`;
    // Аффиксы уровня — что здесь особенного
    const affixes = (m.affixes ?? DEFAULT_AFFIXES[chapterOf(m).variant] ?? []).map((id) => AFFIXES[id]).filter(Boolean);
    const affixLines = affixes.length ? ['', ...affixes.map((a) => `◆ ${a.name}: ${a.desc}`)] : [];
    // Условия звёзд — до боя, а не только после
    const st = ascentStarTurns(m);
    const starLines = ['', `★★ — победить за ${st} своих ходов`, '★★★ — и никого не потерять'];
    const t = this.add.text(cx, 176, [m.brief, '', sides, parts.join(' · '), ...affixLines, ...starLines].join('\n'), font(this.fz(this.fs(16)), 700))
      .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(w - 40).setLineSpacing(6);
    this.items.push(t);
    this._button('start', cx, 176 + t.height + 90, 'В бой', '', () => this.start(ascentMatch(m.id)),
      startStyle(this.portrait));
    this._back(() => this.showAscent());
  }

  /** Список испытаний: звёзды у каждого, закрытые — до звезды в предыдущем. */
  showChallenges() {
    this.section = this.showChallenges;
    this._clear();
    const best = challengeStars();
    this._title('Испытания', `★ ${totalStars(best)} из ${CHALLENGES.length * 3} · за новую звезду +${STAR_COINS} монет`);
    const W = this.W;
    const tall = this.portrait;
    const cols = tall ? 1 : 3;
    const w = tall ? Math.min(W - 64, 620) : Math.min(440, (W - 80) / 3);
    const h = tall ? 96 : 84, gap = 12;
    const x0 = W / 2 - ((cols - 1) * (w + 16)) / 2;
    const y0 = 172 + h / 2;
    CHALLENGES.forEach((c, i) => {
      const open = challengeOpen(i, best);
      const n = best[c.id] ?? 0;
      const x = x0 + (i % cols) * (w + 16), y = y0 + Math.floor(i / cols) * (h + gap);
      const next = open && n === 0;
      this._button(`ch-${c.id}`, x, y, `${i + 1}. ${c.title}`,
        open ? `${'★'.repeat(n)}${'☆'.repeat(3 - n)}` : 'нужна звезда в предыдущем',
        () => this.showChallengeBrief(c), {
          w, h, enabled: open, variant: next ? 'primary' : 'normal',
          titleSize: tall ? 28 : 24, hintSize: 26,
        });
    });
    this._back(() => this.showModes());
  }

  /** Вводная испытания: задача и условия трёх звёзд, «В бой». */
  showChallengeBrief(c) {
    this.section = () => this.showChallengeBrief(c);
    this._clear();
    const n = challengeStars()[c.id] ?? 0;
    this._title(c.title, `лучший результат: ${n ? '★'.repeat(n) + '☆'.repeat(3 - n) : 'ещё не пройдено'}`);
    const W = this.W, cx = W / 2;
    const w = Math.min(640, W - 56);
    const lines = [
      c.brief,
      '',
      '★ — победить',
      `★★ — победить не дольше чем за ${c.stars.turns} своих ${c.stars.turns < 5 ? 'хода' : 'ходов'}`,
      '★★★ — и не потерять ни одного очка здоровья',
    ];
    const t = this.add.text(cx, 176, lines.join('\n'), font(this.fz(this.fs(16)), 700))
      .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(w - 40).setLineSpacing(6);
    this.items.push(t);
    this._button('start', cx, 176 + t.height + 90, 'В бой', '', () => this.start(challengeMatch(c.id)),
      startStyle(this.portrait));
    this._back(() => this.showChallenges());
  }
}
