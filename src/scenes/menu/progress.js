/**
 * Прогресс игрока: уровень и «Дорога наград», витрина достижений, задания
 * дня и окно бонуса серии дней.
 *
 * Экспорт: ProgressPart — методы для MenuScene.prototype (через src/core/mixin.js).
 * Зовут: главный экран (плашка уровня, плитка «Задания», окно серии),
 * профиль (достижения), возврат из боя по «Что дальше» (registry returnTo:
 * tasks, road, achievements).
 *
 * Подводные камни:
 *   - Подарки уровней выдаются на экране итога боя (GameScene), здесь их
 *     только показывают; задания и бонус серии забираются кнопками отсюда.
 *   - Бонус серии забирается ТОЛЬКО окном _streakPopup. streakShown = true
 *     ставится по «Забрать» (и тестами — чтобы окно не всплывало).
 */
import { UI, font, ensureButton } from '../../ui/theme.js';
import { track } from '../../net/server.js';
import { haptic } from '../../platform/telegram.js';
import { sfx } from '../../audio/Sfx.js';
import { TASK_BY_ID, STREAK_COINS, STREAK_BOX_DAY, dayKey, claimStreak } from '../../core/daily.js';
import { dailyState, claimDailyTask, claimDailyStreak } from '../../platform/daily.js';
import { item as cosItem } from '../../core/cosmetics.js';
import { fitScale } from '../../core/assets.js';
import { XP, TABLE_END, rewardFor, COS_LABEL } from '../../core/levels.js';
import { levelState } from '../../platform/levels.js';
import { LANG } from '../../i18n/index.js';
import { GROUPS } from '../../core/achievements.js';
import { achState } from '../../platform/achievements.js';
import { plural } from './format.js';

export class ProgressPart {
  /**
   * Плашка уровня на главном: «Ур. 5», тонкая полоса опыта и значок
   * следующего подарка. Тап — «Дорога наград». x — левый край.
   */
  _levelBadge(x, y, w) {
    const lv = levelState();
    const h = 62, cx = x + w / 2;
    this.items.push(this._plate(x + w / 2, y, w, h, 0x8fe3ff));
    const label = this.add.text(x + 22, y, `Ур. ${lv.level}`, font(this.fz(28), 900, '#ffe27a')).setOrigin(0, 0.5);
    this.items.push(label);
    // Полоса — между надписью и значком подарка; число опыта не пишем:
    // мелким не читалось, а полоса и так говорит «сколько ещё»
    const bx = x + 34 + label.width, bw = Math.max(40, x + w - 66 - bx);
    this._bar(bx, y, bw, 14, lv.progress, 0x8fe3ff);
    // Что дадут на следующем — маленьким значком в конце
    const icon = this._rewardIcon(x + w - 32, y, rewardFor(lv.level + 1), 38);
    if (icon) this.tweens.add({ targets: icon, scale: icon.scale * 1.15, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    const zone = this.add.zone(cx, y, w, h).setInteractive({ useHandCursor: true });
    zone.on('pointerdown', () => { haptic('tap'); label.setScale(0.92); });
    zone.on('pointerout', () => label.setScale(1));
    zone.on('pointerup', () => { label.setScale(1); if (!this._dragging) this.showRoad(); });
    this.items.push(zone);
    this.buttons.level = { x: cx, y: y + this.oy, w, h, enabled: true };
  }

  /**
   * Значок подарка: монета (горка из трёх — если куча), коробка, образец
   * украшения. @returns {object|null} главный объект значка
   */
  _rewardIcon(x, y, r, size, alpha = 1) {
    if (!r) return null;
    const push = (o) => { this.items.push(o.setAlpha(alpha)); return o; };
    if (r.boxes && this.textures.exists(this.boxKey)) {
      const img = push(this.add.image(x, y, this.boxKey).setScale(fitScale(this, this.boxKey, size)));
      if (r.boxes > 1) {
        push(this.add.text(x + size * 0.45, y - size * 0.4, `×${r.boxes}`, font(this.fz(Math.round(size * 0.42)), 900, '#1a1408'))
          .setOrigin(0.5).setPadding(4, 0, 4, 0).setBackgroundColor('#ffe27a'));
      }
      return img;
    }
    if (r.cos) {
      const it = cosItem(r.cos.kind, r.cos.id);
      if (it?.emoji && this.textures.exists(`emoji_${it.emoji}`)) {
        return push(this.add.image(x, y, `emoji_${it.emoji}`).setScale(size / 128));
      }
      // Трос и след — образцом цвета: полоска или три точки, радуга — всеми
      const colors = it?.rainbow ? [0xff5a5a, 0xffd45a, 0x6ee36e, 0x5aa9ff, 0xc58bff] : [it?.color ?? 0xffffff];
      const g = push(this.add.graphics({ x, y }));
      if (r.cos.kind === 'trail') {
        for (let i = 0; i < 3; i++) {
          g.fillStyle(colors[(i * 2) % colors.length], 1)
            .fillCircle((i - 1) * size * 0.34, (1 - i) * size * 0.18, size * (0.1 + i * 0.04));
        }
      } else {
        const n = colors.length, seg = size / n;
        for (let i = 0; i < n; i++) {
          g.lineStyle(Math.max(4, size * 0.16), colors[i], 1);
          g.lineBetween(-size / 2 + i * seg, size * 0.3 - i * seg * 0.6, -size / 2 + (i + 1) * seg, size * 0.3 - (i + 1) * seg * 0.6);
        }
      }
      return g;
    }
    const key = this._coinTexture();
    if (r.big) {
      push(this.add.image(x - size * 0.22, y + size * 0.12, key).setScale(size / 60));
      push(this.add.image(x + size * 0.22, y + size * 0.12, key).setScale(size / 60));
      return push(this.add.image(x, y - size * 0.16, key).setScale(size / 56));
    }
    return push(this.add.image(x, y, key).setScale(size / 48));
  }

  /** Подпись подарка: «+100 монет», «Коробка со скином», «Трос «Неоновый»». */
  _rewardLabel(r) {
    if (!r) return { title: 'Начало пути', hint: 'опыт — за каждый бой' };
    if (r.boxes) {
      return { title: r.boxes > 1 ? `Коробки со скином ×${r.boxes}` : 'Коробка со скином', hint: 'случайный скин' };
    }
    if (r.cos) {
      const name = cosItem(r.cos.kind, r.cos.id)?.name ?? '';
      const kind = COS_LABEL[r.cos.kind];
      return { title: `${kind[0].toUpperCase()}${kind.slice(1)} «${name}»`, hint: 'украшение' };
    }
    return { title: `+${r.coins} монет`, hint: r.big ? 'куча монет' : '' };
  }

  /**
   * «Дорога наград»: уровни столбиком, на каждом — подарок. Взятые
   * отмечены галочкой, текущий подсвечен, следующий — с полосой «сколько
   * ещё». Подарки выдаются сами, как только уровень взят (на экране итога
   * боя), — здесь их не забирают, а смотрят, что впереди. В горизонтальном
   * экране слева стоит карточка уровня, справа крутится дорога.
   */
  showRoad() {
    const keep = this.section === this.showRoad ? this.scrollY : null;
    this.section = this.showRoad;
    this._clear();
    const W = this.W;
    const wide = !this.portrait;
    const lv = levelState();

    // --- шапка и карточка уровня; в ландшафте — прибиты слева ---
    const pinFrom = this.items.length;
    const hx = wide ? Math.round(Math.min(W * 0.27, 380)) : W / 2;
    this._title('Дорога наград', 'подарок на каждом уровне');
    if (wide) for (const o of this.items.slice(pinFrom)) o.setX(hx);
    const hw = wide ? Math.min(W * 0.42, 560) : Math.min(W - 48, 640);
    const hTop = wide ? 150 : 146, hh = wide ? 246 : 236;
    if (!this._rowArt((o) => { this.items.push(o); return o; }, hx - hw / 2, hTop, hw, hh, 'blue')) {
      const card = this.add.graphics();
      card.fillStyle(0x1c1440, 0.92).fillRoundedRect(hx - hw / 2, hTop, hw, hh, 26);
      card.lineStyle(4, 0xffc247, 0.85).strokeRoundedRect(hx - hw / 2, hTop, hw, hh, 26);
      this.items.push(card);
    }
    this.items.push(this.add.text(hx, hTop + 50, `Уровень ${lv.level}`, font(this.fz(46), 900, '#ffe27a'))
      .setOrigin(0.5).setStroke('#5a2a08', 7));
    const bw = hw - 64, bl = hx - bw / 2, by = hTop + 112;
    this._bar(bl, by, bw, 20, lv.progress, 0x8fe3ff, { min: 6 });
    this.items.push(this.add.text(bl, by + 20, `${lv.into} из ${lv.need} опыта`, font(this.fz(19), 800, UI.text)).setOrigin(0, 0));
    // Откуда берётся опыт — чтобы было понятно, что делать (коротко:
    // полная раскладка крупным кеглем не влезала в карточку)
    this.items.push(this._fit(this.add.text(hx, by + 70, `опыт: бой +${XP.battle} · победа +${XP.win}`,
      font(this.fz(this.fs(14)), 700, '#e9f6ff')).setOrigin(0.5, 0), hw - 40));
    if (wide) {
      // Дорога крутится справа, а шапка и карточка стоят на месте
      this._pinToScreen(pinFrom, 40);
    }

    // --- дорога ---
    const last = Math.max(TABLE_END, lv.level + 10);
    const rw = wide ? Math.min(W - hx - hw / 2 - 80, 660) : Math.min(W - 48, 640);
    const lx = wide ? Math.round(hx + hw / 2 + 40 + rw / 2) : W / 2;
    const rh = this.portrait ? 100 : 86, gap = 14;
    const y0 = wide ? 40 : hTop + hh + 34;
    const rowY = (level) => y0 + (level - 1) * (rh + gap) + rh / 2;
    const x0 = lx - rw / 2;
    const nodeX = x0 + 46;
    // Сама дорога: линия через кружки уровней, пройденная часть — золотом
    this.items.push(this.add.rectangle(nodeX, rowY(1), 8, rowY(last) - rowY(1), 0x2a3350).setOrigin(0.5, 0).setDepth(-1));
    this.items.push(this.add.rectangle(nodeX, rowY(1), 8, rowY(lv.level) - rowY(1) + rh / 2, 0xffc247)
      .setOrigin(0.5, 0).setDepth(-1));
    for (let level = 1; level <= last; level++) {
      const y = rowY(level);
      const got = level <= lv.level, now = level === lv.level, next = level === lv.level + 1;
      const variant = now ? 'active' : 'normal';
      const key = `menu-road-${rw}x${rh}-${variant}`;
      ensureButton(this, key, rw, rh, variant);
      this.items.push(this.add.image(lx, y, key).setAlpha(got && !now ? 0.55 : got || next ? 1 : 0.8));
      const ink = now ? '#2a1c06' : UI.text;
      // Кружок с номером уровня
      this.items.push(this.add.circle(nodeX, y, 28, got ? 0xffc247 : next ? 0x8fe3ff : 0x22293a)
        .setStrokeStyle(4, now ? 0xffffff : 0x0b1018));
      // Тёмные буквы на светлом — без тёмной обводки, иначе они мажутся
      const dark = (t) => t.setStroke('#000000', 0);
      const num = this.add.text(nodeX, y, `${level}`, font(this.fz(24), 900, got || next ? '#2a1c06' : UI.textDim)).setOrigin(0.5);
      if (got || next) dark(num);
      this.items.push(num);
      // Подарок: значок и подпись
      const r = rewardFor(level);
      const label = this._rewardLabel(r);
      this._rewardIcon(x0 + 122, y, r, 50, got && !now ? 0.6 : 1);
      const tx = x0 + (r ? 164 : 100);
      const hint = now ? 'ты здесь' : next ? `ещё ${lv.need - lv.into} опыта` : label.hint;
      const head = this.add.text(tx, hint ? y - 13 : y, label.title, font(this.fz(this.portrait ? 25 : 23), 800, ink)).setOrigin(0, 0.5);
      this.items.push(now ? dark(head) : head);
      if (hint) {
        const sub = this.add.text(tx, y + 17, hint,
          font(this.fz(this.fs(14)), 700, now ? '#5a3a08' : next ? '#8fe3ff' : UI.textDim)).setOrigin(0, 0.5);
        this.items.push(now ? dark(sub) : sub);
      }
      // Справа: галочка за взятый, полоса — у следующего
      const rx = x0 + rw - 30;
      if (got && r) {
        const tick = this.add.text(rx, y, '✓', font(this.fz(34), 900, now ? '#2a1c06' : '#8ef0a0')).setOrigin(1, 0.5);
        this.items.push(now ? dark(tick) : tick);
      } else if (next) {
        const pw = Math.min(120, rw * 0.2);
        this._bar(rx - pw, y, pw, 12, lv.progress, 0x8fe3ff);
      }
    }
    this.items.push(this.add.text(lx, rowY(last) + rh / 2 + 24, 'дальше — тоже подарки',
      font(this.fz(this.fs(14)), 700, UI.textDim)).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(rw));
    this._back();
    this._scrollable(rowY(last) + rh / 2 + 90);
    // Открыли — свой уровень и следующий на виду: если они ниже экрана,
    // дорога сама прокручена к ним, а не стоит на втором уровне
    this._setScroll(keep ?? Math.max(0, rowY(lv.level + 1) + rh - this.bottomY(110)));
  }

  /**
   * Витрина достижений: группами (трюки, вехи, коллекция), карточки сеткой.
   * Открытое — в цвете и с датой; закрытое — силуэтом, с условием и
   * прогрессом «7/10». Награда видна у каждого: ради неё и тянутся.
   * Забирать нечего — награда выдаётся сама, как только открыл.
   */
  showAchievements() {
    const keep = this.section === this.showAchievements ? this.scrollY : null;
    this.section = this.showAchievements;
    this._clear();
    const W = this.W;
    const st = achState();
    this._title('Достижения', `открыто ${st.got} из ${st.total}`);
    // На телефоне — один столбец (крупный текст в два не влезал), в
    // ландшафте — сколько влезет, до четырёх
    const cols = this.portrait ? 1 : Math.max(2, Math.min(4, Math.floor((W - 64) / 380)));
    const gap = 14;
    const cw = Math.floor((Math.min(W - 48, this.portrait ? W : cols * 440) - gap * (cols - 1)) / cols);
    const ch = this.portrait ? 180 : 200;
    const span = cols * cw + gap * (cols - 1);
    const x0 = Math.round((W - span) / 2);
    let y = this.portrait ? 170 : 160;
    for (const g of GROUPS) {
      const list = st.list.filter((a) => a.group === g.id);
      const got = list.filter((a) => a.done).length;
      const head = this.add.text(x0, y, g.title, font(this.fz(30), 900, UI.accent)).setOrigin(0, 0.5);
      this.items.push(head);
      this.items.push(this._fit(this.add.text(x0 + span, y, `${got}/${list.length} · ${g.hint}`,
        font(this.fz(this.fs(14)), 700, UI.textDim)).setOrigin(1, 0.5), span - head.width - 24));
      y += 36;
      list.forEach((a, i) => {
        this._achCard(a, x0 + (i % cols) * (cw + gap), y + Math.floor(i / cols) * (ch + gap), cw, ch);
      });
      y += Math.ceil(list.length / cols) * (ch + gap) + 34;
    }
    // Открыли из профиля — «назад» снова в профиль (achFrom ставит openAccount)
    this._back(this.achFrom === 'account' ? () => this._backToAccount() : undefined);
    this._scrollable(y + 40);
    this._setScroll(keep ?? 0);
  }

  /** Карточка достижения: x, y — левый верхний угол. */
  _achCard(a, x, y, w, h) {
    const done = a.done;
    // Открытое — оранжевая дощечка, закрытое — простое дерево
    const art = this._rowArt((o) => { this.items.push(o); return o; }, x, y, w, h, done ? 'orange' : 'wood');
    if (!art) {
      const g = this.add.graphics();
      g.fillStyle(done ? 0x241a4e : 0x121826, 0.94).fillRoundedRect(x, y, w, h, 18);
      g.lineStyle(3, done ? 0xffc247 : 0x2a3350, done ? 0.9 : 1).strokeRoundedRect(x, y, w, h, 18);
      this.items.push(g);
    }
    // Значок: открытое — цветной эмодзи, закрытое — силуэт
    const key = `emoji_${a.icon}`;
    if (this.textures.exists(key)) {
      const img = this.add.image(x + 46, y + 46, key).setScale(62 / 128);
      if (!done) img.setTintFill(art ? 0x6b4526 : 0x3a4560);
      this.items.push(img);
    }
    this.items.push(this.add.text(x + 88, y + 46, a.title, font(this.fz(21), 800, done && !art ? '#ffe27a' : UI.text))
      .setOrigin(0, 0.5).setWordWrapWidth(w - 100));
    this.items.push(this.add.text(x + 16, y + 86, a.desc, font(this.fz(this.fs(13)), 700, art ? '#fff1d6' : done ? UI.text : UI.textDim))
      .setOrigin(0, 0).setWordWrapWidth(w - 32));
    // Низ: когда открыто — или сколько набрано; справа — награда
    const by = y + h - 24;
    if (done) {
      const date = a.at > 1
        ? new Date(a.at).toLocaleDateString(LANG === 'en' ? 'en-GB' : 'ru-RU', { day: 'numeric', month: 'short' }) : '';
      this.items.push(this.add.text(x + 16, by, date ? `✓ открыто ${date}` : '✓ открыто', font(this.fz(this.fs(13)), 800, '#8ef0a0'))
        .setOrigin(0, 0.5));
    } else if (a.target > 1) {
      const bw = Math.max(60, w - 190);
      this._bar(x + 16, by, bw, 12, a.n / a.target, 0x8fe3ff, { bgAlpha: 0.95, skipEmpty: true });
      this.items.push(this.add.text(x + 24 + bw, by, `${a.n}/${a.target}`, font(this.fz(this.fs(13)), 800, '#8fe3ff')).setOrigin(0, 0.5));
    }
    let rx = x + w - 14;
    if (a.boxes && this.textures.exists(this.boxKey)) {
      const box = this.add.image(rx - 14, by, this.boxKey).setScale(fitScale(this, this.boxKey, 28));
      this.items.push(box.setAlpha(done ? 1 : 0.7));
      rx -= 34;
    }
    if (a.coins) {
      const t = this.add.text(rx, by, `${a.coins}`, font(this.fz(19), 800, done ? '#ffe27a' : '#c9b37a')).setOrigin(1, 0.5);
      this.items.push(t, this.add.image(rx - t.width - 16, by, this._coinTexture()).setScale(0.55).setAlpha(done ? 1 : 0.7));
    }
  }

  /**
   * Задания дня: три карточки с прогрессом, монеты за каждое. Выполненное
   * забирается кнопкой — с россыпью монет. Ниже (в ландшафте — справа) —
   * серия дней.
   */
  showTasks() {
    this.fromShop = false;
    this.section = this.showTasks;
    this._clear();
    const st = dailyState();
    this._title('Задания', 'обновляются каждый день в полночь');
    const W = this.W;
    this._coinBadge(W - 40, 72, true);
    // В вертикальном экране всё в один столбец; в горизонтальном задания
    // слева, серия — справа: иначе не влезает по высоте
    const wide = !this.portrait;
    let cx = wide ? W * 0.32 : W / 2;
    const cw = Math.min(wide ? W * 0.56 : W - 48, 660), ch = wide ? 112 : 132;
    let y = wide ? 150 : 196;
    st.tasks.forEach((t) => {
      const def = TASK_BY_ID[t.id];
      const done = t.progress >= def.goal;
      const variant = t.claimed ? 'normal' : done ? 'active' : 'normal';
      const key = `menu-task-${cw}x${ch}-${variant}`;
      ensureButton(this, key, cw, ch, variant);
      this.items.push(this.add.image(cx, y + ch / 2, key).setAlpha(t.claimed ? 0.5 : 1));
      const left = cx - cw / 2 + 24;
      const ink = done && !t.claimed ? '#2a1c06' : UI.text;
      this.items.push(this.add.text(left, y + 20, def.text, font(this.fz(25), 800, ink)).setOrigin(0, 0));
      // Полоса прогресса и число
      const bw = cw - 230, by = y + ch - 48;
      const k = Math.min(1, t.progress / def.goal);
      this._bar(left, by, bw, 16, k, done ? 0x6ee36e : 0xffc247, { bgAlpha: 0.85, min: 6, skipEmpty: true });
      this.items.push(this.add.text(left + bw + 12, by, `${t.progress}/${def.goal}`, font(this.fz(19), 800, ink)).setOrigin(0, 0.5));
      // Справа — награда или кнопка «Забрать»
      const rx = cx + cw / 2 - 80;
      if (done && !t.claimed) {
        this._button(`task-${t.id}`, rx, y + ch / 2, `+${def.coins}`, 'забрать', () => {
          const got = claimDailyTask(t.id);
          if (got) { haptic('win'); sfx.play('coin'); this._coinBurst(rx, y + ch / 2); }
          this.showTasks();
        }, { w: 140, h: 84, variant: 'primary', titleSize: 26, hintSize: 16, depth: 2 });
      } else {
        this.items.push(this.add.image(rx - 34, y + ch / 2, this._coinTexture()).setScale(0.8).setAlpha(t.claimed ? 0.5 : 1));
        this.items.push(this.add.text(rx - 12, y + ch / 2, t.claimed ? '✓' : `${def.coins}`,
          font(this.fz(26), 800, t.claimed ? '#8ef0a0' : '#ffe27a')).setOrigin(0, 0.5));
      }
      y += ch + (wide ? 10 : 16);
    });

    // Серия дней
    if (wide) { cx = W * 0.79; y = 150; }
    y += 10;
    this.items.push(this.add.text(cx, y, st.streak > 0
      ? `Серия: ${st.streak} ${plural(st.streak, 'день', 'дня', 'дней')} подряд · на ${STREAK_BOX_DAY}-й день — коробка · заморозок: ${st.freezes ?? 0}`
      : `Заходи каждый день: на ${STREAK_BOX_DAY}-й день подряд — коробка`,
      font(this.fz(19), 700, UI.textDim)).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(wide ? W * 0.36 : cw));

    // Только задания и серия: коробка и украшения — в магазине, достижения —
    // в профиле, позвать друга — на главном
    this._tabs('battle');
  }

  /**
   * Бонус серии дней: окно поверх главного экрана. Дни серии кружками,
   * сегодняшний подсвечен; на седьмом — коробка. Закрывается «Забрать»
   * или «Позже» (до следующего запуска); планирует его showRoot (_rootLater).
   */
  _streakPopup() {
    const W = this.W, H = this.H, cx = W / 2;
    const st = dailyState();
    // Что даст «Забрать» — те же правила, что и само забирание (с заморозкой)
    const pre = claimStreak(st, dayKey());
    const day = pre.streak, coins = pre.coins, box = pre.box;
    const cy = this.topY(H * 0.42);
    const { add, close } = this._modal(50, 0.78);
    const pw = Math.min(W - 48, 640), ph = 420;
    ensureButton(this, `menu-streak-${pw}x${ph}`, pw, ph, 'blue');
    add(this.add.image(cx, cy, `menu-streak-${pw}x${ph}`));
    add(this.add.text(cx, cy - 160, `День ${day} подряд`, font(this.fz(36), 800, UI.accent)).setOrigin(0.5));
    add(this.add.text(cx, cy - 116, pre.frozen ? 'вчера пропустил — заморозка спасла серию!' : 'заходи каждый день — награда растёт',
      font(this.fz(18), 700, pre.frozen ? '#8fe3ff' : UI.textDim)).setOrigin(0.5));
    // Семь кружков недели
    const n = STREAK_BOX_DAY, step = Math.min(78, (pw - 60) / n);
    const inWeek = ((day - 1) % n) + 1;
    for (let i = 1; i <= n; i++) {
      const x = cx + (i - (n + 1) / 2) * step, y = cy - 40;
      const past = i < inWeek, now = i === inWeek;
      add(this.add.circle(x, y, now ? 30 : 24, now ? 0xffc247 : past ? 0x4f7a3a : 0x22293a)
        .setStrokeStyle(3, now ? 0xffffff : 0x0b1018));
      if (i === n && this.textures.exists(this.boxKey)) {
        add(this.add.image(x, y, this.boxKey).setScale(fitScale(this, this.boxKey, now ? 40 : 32)));
      } else {
        add(this.add.text(x, y, past ? '✓' : `${STREAK_COINS[i - 1]}`, font(this.fz(now ? 20 : 16), 800, now ? '#2a1c06' : UI.text)).setOrigin(0.5));
      }
    }
    add(this.add.image(cx - 70, cy + 52, this._coinTexture()).setScale(1.3));
    add(this.add.text(cx - 40, cy + 52, `+${coins}${box ? '  и коробка!' : ''}`, font(this.fz(34), 800, '#ffe27a')).setOrigin(0, 0.5));
    this._button('streak-claim', cx, cy + 140, 'Забрать', '', () => {
      this.streakShown = true;
      const res = claimDailyStreak();
      // Серия выросла — серверу, чтобы вечернее напоминание знало число
      if (res) track('streak', { streak: res.streak });
      haptic('win');
      sfx.play('pickup');
      close();
      if (res) this._coinBurst(cx, cy);
      this.showRoot();
    }, { w: 300, h: 80, variant: 'primary', titleSize: 30, depth: 51 });
    // «Позже» — окно не держит игрока: бонус никуда не денется, предложим
    // при следующем запуске игры в этот же день
    this._button('streak-later', cx, cy + ph / 2 + 44, 'Позже', '', () => {
      this.streakShown = true;
      close();
      this.showRoot();
    }, { w: 200, h: 56, titleSize: 22, depth: 51 });
  }
}
