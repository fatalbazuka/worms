/**
 * «Задачи дня» в меню: три карточки дня (лёгкая → средняя → трудная) с
 * отметками «решена» и попытками, серия дней и таблица дня; вводная задачи
 * (цель, ветер, оружие, попытки, подсказка) с «В бой», «Показать решение»
 * и «Вне зачёта».
 *
 * Экспорт: PuzzlesPart — методы для MenuScene.prototype (src/core/mixin.js).
 * Зовут: плитка «Задачи дня» на главном и в «Режимах», возврат из боя
 * (registry returnTo 'puzzles' → showPuzzles), тесты (showPuzzles — await,
 * showPuzzleBrief).
 *
 * Подводные камни:
 *   - showPuzzles — async: ждёт таблицу дня с сервера (без входа — сразу
 *     null) и берёт день оттуда: у сервера день по часовому поясу бота,
 *     в полночь у игрока и сервера дни могут разойтись — тогда как у «Башни
 *     дня»: зачёт по дню сервера.
 *   - showPuzzleBrief кладёт в section стрелку: перерисовка (поворот)
 *     должна помнить, какая задача открыта; день — в this.puzzleDayKey.
 *   - Русские строки — ключи src/i18n/en.js.
 */
import { UI, font } from '../../ui/theme.js';
import { puzzleMatch } from '../../core/match.js';
import {
  puzzlesOfDay, goalText, hintText, PUZZLE_TRIES, PUZZLE_COINS, ALL_SOLVED_COINS, puzzleStreakBonus,
} from '../../core/puzzles.js';
import { CFG } from '../../config.js';
import { dayKey } from '../../core/daily.js';
import { islandVariant } from '../../core/shapes.js';
import { puzzleDay, puzzleStreak, adoptServerPuzzles } from '../../platform/puzzles.js';
import { fetchPuzzles } from '../../net/server.js';
import { plural } from './format.js';

/** Подписи сложностей по месту задачи в дне. */
const DIFF_NAME = ['Лёгкая', 'Средняя', 'Трудная'];
/** Оружие задач — по-русски (вводная). */
const WEAPON_NAME = { bazooka: 'базука', grenade: 'граната', banana: 'банан', mortar: 'миномёт' };

export class PuzzlesPart {
  /** Три задачи дня, серия и таблица дня. Без сервера — задачи играются, таблицы нет. */
  async showPuzzles() {
    this.section = this.showPuzzles;
    this._clear();
    this._title('Головоломки', 'одна позиция · один выстрел · три попытки');
    const cx = this.W / 2;
    const wait = this.add.text(cx, 190, 'загружаю…', font(this.fz(this.fs(14)), 700, UI.textDim)).setOrigin(0.5, 0);
    this.items.push(wait);
    this._back(() => this.showToday());
    const res = await fetchPuzzles();
    if (this.section !== this.showPuzzles) return;
    wait.destroy();
    const day = res?.day ?? dayKey();
    this.puzzleDayKey = day;
    // Сыгранное на другом устройстве — в местные отметки
    if (res?.me?.rows) adoptServerPuzzles(day, res.me.rows);
    const list = puzzlesOfDay(day);
    const rec = puzzleDay(day);
    const w = Math.min(this.W - 48, 620);
    const h = this.portrait ? 132 : 100, step = h + 14;
    let y = 172 + h / 2;
    if (!list.some(Boolean)) {
      this.items.push(this.add.text(cx, y, 'головоломок пока нет', font(this.fz(this.fs(16)), 800, UI.textDim)).setOrigin(0.5));
      return;
    }
    list.forEach((p, slot) => {
      if (!p) return;
      const e = rec[slot];
      const state = e.s ? `✓ решена с ${e.t}-й попытки`
        : e.t >= PUZZLE_TRIES ? '✗ не решена — посмотри решение'
          : e.t ? `попыток: ${e.t} из ${PUZZLE_TRIES}` : `+${PUZZLE_COINS[p.diff]} монет`;
      // Три строки: сложность, цель, состояние. Каждая переводится целиком
      // (своим ключом en.js): склейка «Лёгкая · цель» ловилась чужим
      // образцом en.js и цель оставалась по-русски
      this._button(`pz-${slot}`, cx, y, DIFF_NAME[slot], state,
        () => this.showPuzzleBrief(slot), {
          w, h, titleSize: this.portrait ? 22 : 19, hintSize: this.portrait ? 21 : 17,
          variant: e.s ? 'green' : e.t >= PUZZLE_TRIES ? 'normal' : 'primary',
        });
      const { title, sub } = this.buttonTexts[`pz-${slot}`];
      title.setY(y - h * 0.3);
      sub?.setY(y + h * 0.3);
      const goal = this.add.text(cx, y - h * 0.02, goalText(p), font(this.fz(this.portrait ? 27 : 22), 900, title.style.color))
        .setOrigin(0.5);
      this._fit(goal, w - 36);
      this.items.push(goal);
      y += step;
    });
    y += -h / 2 + 8;
    // Серия: дни подряд с решённой задачей; бонус за три задачи
    const streak = puzzleStreak(day);
    let next = streak + 1;
    while (!puzzleStreakBonus(next)) next++;
    const solved = rec.filter((e) => e.s).length;
    const lines = [
      streak ? `серия: ${streak} ${plural(streak, 'день', 'дня', 'дней')} · на ${next}-й день +${puzzleStreakBonus(next)} монет`
        : `реши головоломку 3 дня подряд — +${puzzleStreakBonus(3)} монет`,
      solved === 3 ? 'все три решены — до завтра!' : `все три за день — ещё +${ALL_SOLVED_COINS} монет`,
    ];
    const sl = this.add.text(cx, y, lines.join('\n'), font(this.fz(this.fs(15)), 800, streak ? '#8fe3ff' : UI.textDim))
      .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(this.W - 60).setLineSpacing(4);
    this.items.push(sl);
    y += sl.height + 18;
    // Таблица дня: кто сколько решил и за сколько попыток
    if (!res) {
      this.items.push(this.add.text(cx, y, 'таблица дня — в Telegram', font(this.fz(this.fs(14)), 700, UI.textDim)).setOrigin(0.5, 0));
      return;
    }
    const head = res.players ? `таблица дня · решали: ${res.players}` : 'сегодня ещё никто не решал — будь первым';
    this.items.push(this.add.text(cx, y, head, font(this.fz(this.fs(15)), 800, UI.accent)).setOrigin(0.5, 0));
    y += 36;
    const rowH = this.portrait ? 38 : 30;
    res.top.slice(0, this.portrait ? 8 : 4).forEach((r, i) => {
      const what = `${r.solved} из 3 · ${r.tries} ${plural(r.tries, 'попытка', 'попытки', 'попыток')}`;
      this.items.push(this.add.text(cx - w / 2, y, `${i + 1}. ${r.name}`, font(this.fz(this.fs(15)), 800, i < 3 ? UI.accent : UI.text)).setOrigin(0, 0));
      this.items.push(this.add.text(cx + w / 2, y, what, font(this.fz(this.fs(15)), 700, UI.textDim)).setOrigin(1, 0));
      y += rowH;
    });
    if (res.me?.place) {
      this.items.push(this.add.text(cx, y + 6, `ты: место ${res.me.place} · решено ${res.me.solved} из 3`,
        font(this.fz(this.fs(15)), 800, '#8ef0a0')).setOrigin(0.5, 0));
      y += 44;
    }
    this._scrollable(y + 20);
  }

  /** Вводная задачи: цель, условия, попытки, подсказка; «В бой» / решение / вне зачёта. */
  showPuzzleBrief(slot) {
    this.section = () => this.showPuzzleBrief(slot);
    this._clear();
    const day = this.puzzleDayKey ?? dayKey();
    const p = puzzlesOfDay(day)[slot];
    if (!p) { this.showPuzzles(); return; }
    const e = puzzleDay(day)[slot];
    const done = e.s, out = !e.s && e.t >= PUZZLE_TRIES;
    this._title(`Головоломка ${slot + 1} · ${DIFF_NAME[slot]}`,
      done ? `решена с ${e.t}-й попытки` : out ? 'попытки кончились' : `попытка ${e.t + 1} из ${PUZZLE_TRIES} · +${PUZZLE_COINS[p.diff]} монет`);
    const cx = this.W / 2;
    const w = Math.min(640, this.W - 56);
    const goal = this.add.text(cx, 176, goalText(p), font(this.fz(this.portrait ? 34 : 30), 900, '#ffe27a'))
      .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(w);
    this.items.push(goal);
    // Та же десятибалльная шкала, что в бою (ui/hud/topBar.js)
    const wind = p.wind ? `ветер: ${p.wind < 0 ? '←' : '→'} ${Math.round((Math.abs(p.wind) / CFG.WIND_MAX) * 10)} из 10` : 'ветра нет';
    const arms = Object.keys(p.weapons).map((id) => WEAPON_NAME[id] ?? id).join(', ');
    const lines = [
      `Оружие: ${arms} · ${wind}`,
      'Один выстрел. Ходить и цепляться тросом нельзя — только прицел и сила.',
      // Вид «Островков» — от зерна задачи (shapes.js): у лавовых внизу лава
      p.waterY ? (islandVariant(p.seed).rules.liquid === 'lava' ? 'Вокруг лава: кто в неё упал — выбыл.'
        : 'Вокруг вода: кто в неё упал — выбыл.') : '',
      '',
      `Три попытки в зачёт — попытка списывается на выстреле.`,
    ].filter((s, i, a) => s || a[i - 1]);
    const hint = !done && e.t > 0 ? hintText(p, e.t) : '';
    if (hint) lines.push('', hint);
    const t = this.add.text(cx, 176 + goal.height + 22, lines.join('\n'), font(this.fz(this.fs(16)), 700))
      .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(w - 20).setLineSpacing(6);
    this.items.push(t);
    const style = this.portrait ? { variant: 'primary', w: Math.min(this.W - 48, 560), h: 96, titleSize: 32 }
      : { variant: 'primary', w: 360, h: 72 };
    let y = 176 + goal.height + 22 + t.height + 80;
    if (!done && !out) {
      this._button('start', cx, y, 'В бой', '', () => this.start(puzzleMatch(p.id, { day, slot, fails: e.t })), style);
    } else {
      if (out) {
        this._button('solution', cx, y, 'Показать решение', '', () => this.start(puzzleMatch(p.id, { day, slot, demo: true, practice: true })), style);
        y += style.h + 18;
      }
      this._button('practice', cx, y, 'Сыграть вне зачёта', '', () => this.start(puzzleMatch(p.id, { day, slot, practice: true })),
        { ...style, variant: 'normal', h: style.h - 16 });
    }
    this._back(() => this.showPuzzles());
  }
}
