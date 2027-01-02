/**
 * «Кампания» в меню: карточка на главном (_storyBanner), экран глав
 * (showStory) и карточка боя поверх него (_storyCard).
 *
 * Экран: три главы сверху вниз. У главы — табличка (номер-медаль,
 * название, вводная, «2 из 4 · ★ 5», пройдена — зелёная печать) и тропа
 * из четырёх узлов; четвёртый — босс: узел крупнее, с короной и портретом
 * (запертый — тёмный силуэт). Узел: пройден — золотой со звёздами, открыт
 * (следующий бой) — голубой и дышит, заперт — тёмный с замком. Тап по
 * открытому или пройденному — карточка боя: вводная, особенность боя
 * (twist), кто против, оружие боя значками, условия звёзд и «В бой»
 * (storyMatch). Тап по запертому — подсказка, какой бой его откроет.
 * В портрете табличка над тропой, в ландшафте — слева от неё. Длиннее
 * экрана — крутится (_scrollable); открывается прокрученным к главе
 * следующего боя.
 *
 * Экспорт: StoryPart — методы для MenuScene.prototype (через src/core/mixin.js).
 * Зовут: главная (_storyBanner, menu/root.js), переключатель
 * «Главы / Подъём» (_campaignTabs, menu/modes.js), возврат из боя (registry returnTo 'story'
 * → showStory, MenuScene RETURN_TO), тесты.
 *
 * Данные — только по контракту ветки боя: campaign/story.js (STORY,
 * STORY_CHAPTERS, storyOpen, storyChapterCleared), platform/storyProgress.js
 * (storyDone, storyStars), core/match.js storyMatch. Наград за главы
 * контракт не даёт — у пройденной главы только печать «пройдена».
 *
 * Ключи кнопок (контракт с тестами): story-card (на главной),
 * story-<id> (узлы: enabled — можно
 * открыть), story-go («В бой» в карточке боя), story-close.
 *
 * Подводные камни:
 *   - Карточка боя — окно (_modal) поверх экрана: пока она открыта,
 *     прокрутка выключена (scrollMax = 0), иначе экран уезжал бы из-под
 *     окна. section при этом — стрелка, чтобы поворот перерисовал и окно.
 *   - Значки оружия — боевые картинки (hand_*): меню их ждёт не всегда
 *     (догружаются фоном, core/assets.js forMenu). Нет картинки — значок
 *     оружия из его описания (Weapon.icon) на той же дощечке.
 *   - Своей картинки у кампании нет: значок рисуется на холсте
 *     (_storyEmblem); появится ui_ic_story — возьмётся она.
 */
import { UI, font, hasArt, ensureArt, ensureButton } from '../../ui/theme.js';
import { STORY, STORY_CHAPTERS, storyOpen, storyChapterCleared } from '../../campaign/story.js';
import { storyDone, storyStars } from '../../platform/storyProgress.js';
import { adminOpen } from '../../platform/player.js';
import { storyMatch } from '../../core/match.js';
import { WEAPONS_BY_ID } from '../../weapons/index.js';
import { weaponIcon, fitScale } from '../../core/assets.js';
import { haptic } from '../../platform/telegram.js';

/** Портреты боссов (как на карте «Подъёма»); неизвестный — Великан. */
const BOSS_ART = { crab: 'mon_crab', shaman: 'mon_shaman', robot: 'mon_robot',
  ...Object.fromEntries(['heat', 'bell', 'magnet', 'frost', 'eclipse'].map((id) => [`foundry_${id}`, `mon_foundry_${id}`])),
  ...Object.fromEntries(['mole', 'mirror', 'spray', 'flyer'].map((id) => [`fair_${id}`, `mon_fair_${id}`])),
  ...Object.fromEntries(['snowman', 'cracker', 'tree', 'frost'].map((id) => [`winter_${id}`, `mon_winter_${id}`])) };
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];

/** Цвета узлов: пройден, открыт, заперт. */
const GOLD = 0xffc247, SKY = 0x8fe3ff, SHUT = 0x2a3046;
const SKY_CSS = '#8fe3ff';

export class StoryPart {
  /**
   * Сводка для карточек: пройденное (Set), звёзды, их сумма и предел,
   * следующий бой (первый открытый непройденный; всё пройдено — null).
   */
  _storySummary() {
    const done = storyDone();
    const stars = storyStars();
    const total = STORY.reduce((a, m) => a + (stars[m.id] ?? 0), 0);
    const next = STORY.find((m) => !done.has(m.id) && storyOpen(done, m.id)) ?? null;
    return { done, stars, total, max: STORY.length * 3, next };
  }

  /**
   * Значок кампании: ui_ic_story, если нарисован, иначе медаль с флажком
   * на холсте (128×128, рисуется один раз). @returns {string} ключ текстуры
   */
  _storyEmblem() {
    if (this.textures.exists('ui_ic_story')) return 'ui_ic_story';
    const key = 'menu-story-emblem';
    if (this.textures.exists(key)) return key;
    const tex = this.textures.createCanvas(key, 128, 128);
    const g = tex.getContext();
    // Медаль: тёмный обод, золотое кольцо, красное поле
    g.fillStyle = '#3a1d00';
    g.beginPath(); g.arc(64, 66, 60, 0, Math.PI * 2); g.fill();
    const ring = g.createLinearGradient(0, 8, 0, 124);
    ring.addColorStop(0, '#fff1a8'); ring.addColorStop(0.5, '#f0a81e'); ring.addColorStop(1, '#a85e06');
    g.fillStyle = ring;
    g.beginPath(); g.arc(64, 64, 55, 0, Math.PI * 2); g.fill();
    const field = g.createLinearGradient(0, 24, 0, 108);
    field.addColorStop(0, '#e0584a'); field.addColorStop(1, '#7d2020');
    g.fillStyle = field;
    g.beginPath(); g.arc(64, 64, 43, 0, Math.PI * 2); g.fill();
    // Холмик, древко и развевающийся жёлтый флажок
    g.fillStyle = '#4f9a46';
    g.beginPath(); g.ellipse(64, 98, 30, 10, 0, Math.PI, 0); g.fill();
    g.strokeStyle = '#3a1d00'; g.lineWidth = 6; g.lineCap = 'round';
    g.beginPath(); g.moveTo(52, 96); g.lineTo(52, 32); g.stroke();
    g.fillStyle = '#ffd23a'; g.lineWidth = 4; g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(54, 34); g.quadraticCurveTo(72, 28, 90, 40); g.quadraticCurveTo(76, 48, 88, 60);
    g.quadraticCurveTo(70, 54, 54, 62); g.closePath();
    g.stroke(); g.fill();
    // Блик сверху
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.beginPath(); g.ellipse(50, 36, 18, 9, -0.5, 0, Math.PI * 2); g.fill();
    tex.refresh();
    return key;
  }

  /**
   * Карточка «Кампании» на главном (x, y — центр): красная дощечка,
   * медаль, «Кампания», «3 из 12 · ★ 7», строкой ниже — следующий бой
   * (всё пройдено — звёзды), и двенадцать бусин по главам (босс крупнее,
   * следующий бой мигает). Ничего не пройдено — плашка «NEW» вместо счёта.
   * Тап — showStory.
   */
  _storyBanner(key, x, y, w, h) {
    const { done, total, max, next } = this._storySummary();
    w = Math.round(w);
    const texKey = `menu-story-${w}x${h}`;
    ensureButton(this, texKey, w, h, 'red');
    const img = this.add.image(x, y, texKey);
    this.items.push(img);
    const left = x - w / 2;
    const size = Math.min(h * 0.8, 96);
    const em = this._storyEmblem();
    this.items.push(this.add.image(left + 16 + size / 2, y, em).setScale(fitScale(this, em, size)));
    const tx = left + 16 + size + 14;
    const right = x + w / 2 - 46;
    const room = right - tx;
    const pips = h >= 96;
    const tSize = this.fz(h >= 110 ? 36 : 30);
    const y1 = pips ? y - h * 0.24 : y - h * 0.15;
    const y2 = pips ? y + h * 0.03 : y + h * 0.2;
    // Счёт справа — сначала: заголовок займёт то, что осталось. Ничего
    // не пройдено — вместо «0 из 12» плашка «NEW»
    const count = done.size
      ? this.add.text(right, y1, `${done.size} из ${STORY.length} · ★ ${total}`, font(this.fz(24), 900, '#ffffff'))
        .setOrigin(1, 0.5).setStroke('#4a0e08', 5)
      : this.add.text(right, y1, 'NEW', font(this.fz(24), 900, '#4a2600'))
        .setOrigin(1, 0.5).setPadding(12, 4, 12, 4).setBackgroundColor('#ffd23a').setStroke('#ffd23a', 0);
    this.items.push(count);
    const title = this.add.text(tx, y1, 'Кампания', font(tSize, 900, '#ffe27a'))
      .setOrigin(0, 0.5).setStroke('#4a0e08', Math.max(5, Math.round(tSize / 6)));
    this._fit(title, Math.max(80, room - count.displayWidth - 14));
    this.items.push(title);
    const line = next ? `дальше: ${next.title}` : `все бои пройдены · ★ ${total} из ${max}`;
    const sub = this.add.text(tx, y2, line, font(this.fz(24), 800, '#fff1d6')).setOrigin(0, 0.5).setStroke('#4a0e08', 4);
    this._fit(sub, room);
    this.items.push(sub);
    if (pips) this._storyPips(tx, y + h * 0.3, Math.min(room, 360), done, next);
    this.items.push(this.add.text(x + w / 2 - 26, y - 2, '›', font(this.fz(56), 900, '#ffffff')).setOrigin(0.5).setStroke('#4a0e08', 6));
    const go = () => this.showStory();
    img.setInteractive({ useHandCursor: true });
    img.on('pointerdown', () => { img.setTint(0xdddddd); haptic('tap'); });
    const release = () => img.clearTint();
    img.on('pointerout', release);
    img.on('pointerup', () => { release(); if (!this._dragging) go(); });
    this.buttonTexts[key] = { title, sub };
    this.buttonHandlers ??= {};
    this.buttonHandlers[key] = go;
    this.buttons[key] = { x, y: y + this.oy, w, h, enabled: true };
    return img;
  }

  /**
   * Бусины прогресса на карточке: по главе — четыре, между главами шире
   * промежуток; пройденные — золотые, следующий бой — голубой и мигает.
   */
  _storyPips(x, y, w, done, next) {
    const groups = STORY_CHAPTERS.length;
    const gapK = 1.6;   // промежуток между главами — в шагах бусин
    const stepX = w / (STORY.length - 1 + (groups - 1) * (gapK - 1));
    let px = x;
    STORY.forEach((m, i) => {
      if (i > 0 && STORY[i - 1].chapter !== m.chapter) px += stepX * (gapK - 1);
      const r = m.boss ? 8 : 6;
      const col = done.has(m.id) ? GOLD : m === next ? SKY : 0x3a1410;
      const c = this.add.circle(px + r, y, r, col).setStrokeStyle(2, 0x2a0806);
      this.items.push(c);
      if (m === next) this.tweens.add({ targets: c, alpha: 0.35, duration: 600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      px += stepX;
    });
  }

  /**
   * Экран «Кампании»: главы с тропами, см. шапку файла. Открыт с главного
   * и из «Всех режимов» — внизу вкладки (возврат — «Играть»).
   */
  showStory() {
    const keep = this.section === this.showStory ? this.scrollY : (this._storyKeep ?? null);
    this._storyKeep = null;
    this.section = this.showStory;
    this._clear();
    const { done, stars, total, max, next } = this._storySummary();
    this._title('Кампания', `пройдено ${done.size} из ${STORY.length} · ★ ${total} из ${max}`);
    const W = this.W, cx = W / 2;
    const portrait = this.portrait;
    let y = 160;
    let focus = null;   // низ главы со следующим боем — её показать целиком
    STORY_CHAPTERS.forEach((ch, ci) => {
      const list = STORY.filter((m) => m.chapter === ch.id);
      if (!list.length) return;
      if (portrait) {
        const w = Math.min(W - 40, 680);
        const hb = this._storyChapterHead(ch, ci, list, cx - w / 2, y, w, null, done, stars);
        y += hb + 16;
        y = this._storyTrail(list, cx - w / 2, y, w, done, stars, next) + 24;
      } else {
        const w = Math.min(W - 48, 1400);
        const hw = Math.min(400, Math.round(w * 0.32));
        const rowH = 168;
        this._storyChapterHead(ch, ci, list, cx - w / 2, y + 6, hw, rowH - 12, done, stars);
        this._storyTrail(list, cx - w / 2 + hw + 24, y, w - hw - 24, done, stars, next, rowH);
        y += rowH + 14;
      }
      if (next && list.includes(next)) focus = y;
    });
    this._campaignTabs('story');
    this._scrollable(y);
    // Открыли — глава следующего боя на виду целиком, но не дальше нужного:
    // заголовок экрана уезжает, только если иначе её не видно (вернулись из
    // карточки — где были)
    this._setScroll(keep ?? (focus !== null ? focus - this.bottomY(this.footH ?? 96) : 0));
  }

  /**
   * Табличка главы: пергамент (без картинки — тёмная плашка), медаль с
   * номером, «Глава N · Название», счёт «2 из 4 · ★ 5», вводная. Пройдена —
   * зелёная печать; заперта (первый бой закрыт) — блёклая, с подсказкой.
   * h — высота (null — по тексту). @returns {number} высота таблички
   */
  _storyChapterHead(ch, ci, list, x, y, w, h, done, stars) {
    const paper = hasArt(this, 'panel');
    const open = adminOpen() || storyOpen(done, list[0].id);
    const cleared = storyChapterCleared(done, ch.id);
    const got = list.filter((m) => done.has(m.id)).length;
    const st = list.reduce((a, m) => a + (stars[m.id] ?? 0), 0);
    const ink = paper ? '#3b2410' : UI.text, dim = paper ? '#7a5a36' : UI.textDim;
    const inkT = (t) => (paper ? t.setStroke('#f3e2bf', 0).setShadow(0, 1, 'rgba(255,248,230,0.6)', 0) : t);
    const wide = !this.portrait;
    const medR = wide ? 30 : 34;
    const pad = 26;
    const mx = x + pad + medR, my = y + pad + medR - 4;
    const tx = mx + medR + 16;
    const right = x + w - pad;
    const objs = [];
    const keep = (o) => { objs.push(o); this.items.push(o); return o; };
    // Обложка главы; пока не догрузилась — медаль с номером
    const cover = `story_ch_${ch.id}`;
    this._lateIf(cover);
    if (this.textures.exists(cover)) {
      const side = medR * 2 + 6;
      keep(this.add.rectangle(mx, my, side + 8, side + 8, 0x3a1d00));
      const img = keep(this.add.image(mx, my, cover).setDisplaySize(side, side));
      if (!open) img.setTint(0x6a6f80);
    } else {
      keep(this.add.circle(mx, my, medR + 4, 0x3a1d00));
      keep(this.add.circle(mx, my, medR, cleared ? 0x5cc46a : open ? GOLD : 0x8a7a64).setStrokeStyle(3, 0xfff1a8, open ? 0.9 : 0.3));
      keep(this.add.text(mx, my, ROMAN[ci] ?? String(ci + 1), font(this.fz(wide ? 26 : 30), 900, '#3a1d00')).setOrigin(0.5));
    }
    // Название; счёт — справа в той же строке (в ландшафте — строкой ниже)
    // В ландшафте печати нет места — пройденная глава отмечена в счёте
    const tally = cleared && wide ? `✓ пройдена · ★ ${st} из ${list.length * 3}` : `${got}/${list.length} · ★ ${st}/${list.length * 3}`;
    const count = keep(inkT(this.add.text(wide ? tx : right, wide ? my + 18 : my - 14, tally,
      font(this.fz(22), 800, cleared && wide ? (paper ? '#2f7a3a' : '#8ef0a0') : dim)).setOrigin(wide ? 0 : 1, 0.5)));
    const title = keep(inkT(this.add.text(tx, wide ? my - 14 : my - 14, `Глава ${ci + 1} · ${ch.title}`,
      font(this.fz(wide ? 26 : 30), 900, open ? ink : dim)).setOrigin(0, 0.5)));
    this._fit(title, (wide ? right : right - count.displayWidth - 12) - tx);
    // Вводная — под медалью во всю ширину; заперта — что откроет главу
    const prev = STORY[STORY.indexOf(list[0]) - 1];
    const blurb = open ? ch.blurb : prev ? `откроется после главы ${ci} · «${prev.title}»` : `откроется после главы ${ci}`;
    const by = my + medR + 12;
    const bt = keep(inkT(this.add.text(x + pad, by, blurb, font(this.fz(wide ? 20 : 22), 700, open ? (paper ? '#5a3d20' : '#e8ecf5') : dim))
      .setOrigin(0, 0).setWordWrapWidth(w - pad * 2, true).setLineSpacing(2)));
    let hh = h ?? Math.round(by - y + bt.height + 22);
    // Не влезла в заданную высоту (ландшафт) — ужать
    if (h && by + bt.height > y + h - 14) {
      bt.setScale(Math.max(this.tMin / parseFloat(bt.style.fontSize), (y + h - 14 - by) / bt.height));
    }
    if (cleared && !wide) {
      const stamp = keep(this.add.text(right - 4, y + hh - 18, '✓ глава пройдена', font(this.fz(20), 900, '#2f7a3a'))
        .setOrigin(1, 1).setPadding(10, 4, 10, 4).setAngle(-4));
      if (paper) stamp.setBackgroundColor('rgba(92,196,106,0.18)');
      else stamp.setColor('#8ef0a0');
      // Печать не должна лечь на вводную: место — под ней
      if (!h && stamp.y - stamp.displayHeight < bt.y + bt.height) {
        hh += stamp.displayHeight + 4;
        stamp.setY(y + hh - 14);
      }
    }
    // Подложка — под всем, что уже нарисовано
    let bg;
    if (paper) {
      bg = this.add.image(x + w / 2, y + hh / 2, ensureArt(this, `menu-paper-${Math.round(w)}x${hh}`, Math.round(w), hh, 'panel', 0.42));
    } else {
      bg = this.add.graphics();
      bg.fillStyle(0x1c1440, 0.94).fillRoundedRect(x, y, w, hh, 18);
      bg.lineStyle(3, open ? 0xffd166 : 0x3a4060, 0.85).strokeRoundedRect(x, y, w, hh, 18);
    }
    bg.setDepth(-0.5).setAlpha(open ? 1 : 0.72);
    this.items.push(bg);
    if (!open) for (const o of objs) o.setAlpha(o.alpha * 0.75);
    return hh;
  }

  /**
   * Тропа главы: четыре узла слева направо волной, между ними — пунктир
   * (пройденный отрезок золотой). x, y — левый верхний угол полосы шириной
   * w; rowH — высота полосы (null — по содержимому).
   * @returns {number} низ полосы
   */
  _storyTrail(list, x, y, w, done, stars, next, rowH = null) {
    const wide = !this.portrait;
    const n = list.length;
    if (!wide && n === 5) {
      const first = this._storyTrail(list.slice(0, 3), x, y, w, done, stars, next);
      return this._storyTrail(list.slice(3), x + w * 0.13, first + 12, w * 0.74, done, stars, next);
    }
    const cell = w / n;
    const r0 = wide ? 32 : 38, rb = Math.min(wide ? 44 : 52, cell * 0.39);
    const wave = [6, -10, 8, -4];
    const midY = wide ? y + rowH * 0.36 : y + rb + 18;
    const pts = list.map((m, i) => ({ m, x: x + cell * (i + 0.5), y: midY + wave[i % wave.length], r: m.boss ? rb : r0 }));
    // Пунктир между узлами
    const trail = this.add.graphics().setDepth(-0.8);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const gone = done.has(a.m.id);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const from = a.r + 10, to = len - b.r - 10;
      for (let d = from; d <= to; d += 18) {
        const k = d / len;
        trail.fillStyle(0x0b1018, 0.55).fillCircle(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k + 2, gone ? 7 : 6);
        trail.fillStyle(gone ? GOLD : 0xc9b48f, gone ? 1 : 0.55).fillCircle(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, gone ? 6 : 5);
      }
    }
    this.items.push(trail);
    let bottom = midY;
    for (const p of pts) bottom = Math.max(bottom, this._storyNode(p.m, p.x, p.y, p.r, cell - 12, done, stars, next));
    return rowH ? y + rowH : bottom;
  }

  /**
   * Узел боя (x, y — центр, r — радиус): см. шапку файла. Под узлом —
   * звёзды (пройден), «в бой!» (следующий) и название в cellW.
   * @returns {number} низ подписи
   */
  /** Картинка босса; пока его лист не нарисован — прежний тролль. */
  _storyBossKey(m) {
    const key = BOSS_ART[m.boss];
    if (key) this._lateIf(key);
    return key && this.textures.exists(key) ? key : 'mon_boss';
  }

  _storyNode(m, x, y, r, cellW, done, stars, next) {
    const won = done.has(m.id);
    const open = won || adminOpen() || storyOpen(done, m.id);
    const now = m === next;
    const wide = !this.portrait;
    this.items.push(this.add.ellipse(x, y + r * 0.9, r * 1.7, r * 0.45, 0x000000, 0.25));
    if (now) {
      const ring = this.add.circle(x, y, r + 11).setStrokeStyle(5, SKY, 0.9);
      this.tweens.add({ targets: ring, scale: 1.14, alpha: 0.35, duration: 800, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.items.push(ring);
    }
    const node = this.add.circle(x, y, r, won ? GOLD : open ? SKY : SHUT)
      .setStrokeStyle(5, now ? 0xffffff : won ? 0x5a3a08 : 0x0b1018);
    this.items.push(node);
    // Блик — узел выглядит выпуклой бусиной, а не плоским кругом
    this.items.push(this.add.ellipse(x - r * 0.28, y - r * 0.42, r * 0.8, r * 0.38, 0xffffff, open ? 0.28 : 0.08));
    if (m.boss) {
      const key = this._storyBossKey(m);
      if (this.textures.exists(key)) {
        const img = this.add.image(x, y + r * 0.08, key);
        img.setScale(Math.min((r * 1.75) / img.width, (r * 1.75) / img.height));
        // Запертый босс — тёмный силуэт: кто там, видно, но не разглядеть
        if (!open) img.setTint(0x262a36).setAlpha(0.9);
        this.items.push(img);
      } else {
        this.items.push(this.add.text(x, y, '!', font(this.fz(44), 900, open ? '#2a1c06' : UI.textDim)).setOrigin(0.5));
      }
      if (this.textures.exists('emoji_crown')) {
        this.items.push(this.add.image(x, y - r - 4, 'emoji_crown').setScale((r * 0.85) / 128).setAlpha(open ? 1 : 0.55));
      }
    } else if (this.textures.exists(`story_badge_${STORY.indexOf(m) + 1}`)) {
      // Значок боя; запертый — тёмный, под замком
      const img = this.add.image(x, y, `story_badge_${STORY.indexOf(m) + 1}`);
      img.setScale((r * 2.1) / img.height);
      if (!open) img.setTint(0x3a3f52);
      this.items.push(img);
      if (!open) this._storyLock(x, y, r * 0.5);
    } else if (open) {
      this.items.push(this.add.text(x, y, String(STORY.indexOf(m) + 1), font(this.fz(wide ? 30 : 34), 900, '#2a1c06')).setOrigin(0.5));
    } else {
      this._storyLock(x, y, r * 0.5);
    }
    // Под узлом: звёзды пройденного, «в бой!» у следующего
    let ly = y + r + (wide ? 14 : 16);
    if (won) {
      const st = stars[m.id] ?? 0;
      for (let k = 0; k < 3; k++) {
        const sk = k < st ? 'story_star' : 'story_star_off';
        if (this.textures.exists(sk)) {
          this.items.push(this.add.image(x + (k - 1) * 24, ly, sk).setDisplaySize(24, 24));
          continue;
        }
        this.items.push(this.add.text(x + (k - 1) * 24, ly, '★', font(this.fz(24), 900, k < st ? '#ffd23f' : '#4a4f60'))
          .setOrigin(0.5).setStroke('#1a1206', 4));
      }
    } else if (now) {
      this.items.push(this.add.text(x, ly, 'в бой!', font(this.fz(22), 900, SKY_CSS)).setOrigin(0.5).setStroke('#0b1018', 5));
    }
    ly += wide ? 16 : 18;
    const label = this.add.text(x, ly, m.title, font(this.fz(wide ? 20 : 22), 800, open ? UI.text : UI.textDim))
      .setOrigin(0.5, 0).setAlign('center').setStroke('#0b1018', 4);
    if (wide) this._fit(label, cellW);
    else label.setWordWrapWidth(cellW, true);
    this.items.push(label);
    const key = `story-${m.id}`;
    const tap = open ? () => this._storyCard(m) : () => this._storyLocked(m);
    node.setInteractive(new Phaser.Geom.Circle(r, r, r + 8), Phaser.Geom.Circle.Contains);
    node.input.cursor = 'pointer';
    node.on('pointerdown', () => haptic('tap'));
    node.on('pointerup', () => { if (!this._dragging) tap(); });
    this.buttons[key] = { x, y: y + this.oy, w: r * 2, h: r * 2, enabled: open };
    this.buttonHandlers ??= {};
    this.buttonHandlers[key] = open ? tap : null;
    return ly + label.displayHeight;
  }

  /** Замок на запертом узле: дужка и корпус (эмодзи 🔒 есть не везде). */
  _storyLock(x, y, s) {
    if (this.textures.exists('story_lock')) {
      const img = this.add.image(x, y, 'story_lock');
      this.items.push(img.setScale((s * 1.9) / img.height));
      return;
    }
    const g = this.add.graphics();
    g.lineStyle(s * 0.28, 0x8a93ad, 1).beginPath();
    g.arc(x, y - s * 0.15, s * 0.42, Math.PI, 0, false).strokePath();
    g.fillStyle(0x8a93ad, 1).fillRoundedRect(x - s * 0.62, y - s * 0.15, s * 1.24, s * 0.95, s * 0.16);
    g.fillStyle(0x2a3046, 1).fillCircle(x, y + s * 0.25, s * 0.14);
    this.items.push(g);
  }

  /** Тап по запертому бою: какой бой его откроет. */
  _storyLocked(m) {
    const prev = STORY[STORY.indexOf(m) - 1];
    this._toast(prev ? `Сначала пройди «${prev.title}»` : 'Этот бой пока закрыт',
      { y: this.topY(this.portrait ? 200 : 150), size: 24, color: '#ffd166', stroke: true, hold: 1800 });
  }

  /**
   * Карточка боя поверх экрана: см. шапку файла. В портрете — столбцом,
   * в ландшафте — в две колонки (слева — о бое, справа — оружие, звёзды,
   * «В бой»). Окно ставится по центру экрана с учётом прокрутки.
   */
  _storyCard(m) {
    this._storyKeep = this.scrollY;
    this.section = () => { this.showStory(); this._storyCard(m); };
    const done = storyDone();
    const got = storyStars()[m.id] ?? 0;
    const won = done.has(m.id);
    const W = this.W, H = this.H, cx = W / 2;
    const wide = !this.portrait;
    const paper = hasArt(this, 'panel');
    const C = paper
      ? { ink: '#3b2410', dim: '#7a5a36', text: '#4a3018', twist: '#9a3c08', star: '#e09a10', off: '#c2a77c' }
      : { ink: UI.text, dim: UI.textDim, text: '#e8ecf5', twist: '#ffb36b', star: '#ffd23f', off: '#4a4f60' };
    const savedMax = this.scrollMax;
    this.scrollMax = 0;   // окно поверх — не крутить экран под ним
    const { add, layer, shade, close } = this._modal(50, 0.72);
    this.modalShade = null;   // карточка — часть раздела (this.section ниже): перерисовать с картинками можно
    const D = 52;
    const cw = wide ? Math.min(W - 80, 1000) : Math.min(W - 36, 660);
    const pad = wide ? 40 : 34;
    const objs = [];   // содержимое — сдвигается целиком, когда известна высота
    const put = (o) => { add(o, D); objs.push(o); return o; };
    const txt = (x, y, s, size, weight, color, ox = 0.5) => put(this.add.text(x, y, s, font(this.fz(size), weight, color)).setOrigin(ox, 0));
    const inkT = (t) => (paper ? t.setStroke('#f3e2bf', 0).setShadow(0, 1, 'rgba(255,248,230,0.55)', 0) : t);

    // --- о бое: глава и номер, название, вводная, особенность, против кого ---
    const ci = STORY_CHAPTERS.findIndex((c) => c.id === m.chapter);
    const inCh = STORY.filter((s) => s.chapter === m.chapter);
    const colW = wide ? (cw - pad * 3) / 2 : cw - pad * 2;
    const ax = wide ? cx - cw / 2 + pad + colW / 2 : cx;
    let y = pad;
    const kicker = m.boss ? `Глава ${ci + 1} · босс` : `Глава ${ci + 1} · бой ${inCh.indexOf(m) + 1} из ${inCh.length}`;
    y += inkT(txt(ax, y, kicker, 22, 800, m.boss ? '#c0301e' : C.dim)).height + 2;
    const title = inkT(txt(ax, y, m.title, wide ? 38 : 40, 900, C.ink)).setAlign('center').setWordWrapWidth(colW, true);
    y += title.height + 10;
    if (m.brief) {
      const b = inkT(txt(ax, y, m.brief, 23, 700, C.text)).setAlign('center').setWordWrapWidth(colW, true).setLineSpacing(3);
      y += b.height + 14;
    }
    if (m.twist) {
      const t = inkT(txt(ax, y + 8, `◆ ${m.twist}`, 23, 900, C.twist)).setAlign('center').setWordWrapWidth(colW - 32, true);
      const g = this.add.graphics();
      g.fillStyle(0xe07a2a, paper ? 0.16 : 0.22).fillRoundedRect(ax - colW / 2, y, colW, t.height + 16, 14);
      g.lineStyle(2, 0xc0601a, 0.6).strokeRoundedRect(ax - colW / 2, y, colW, t.height + 16, 14);
      put(g).setDepth(D - 0.5);
      y += t.height + 16 + 14;
    }
    if (m.foes) {
      const f = inkT(txt(ax, y, `Против: ${m.foes}`, 23, 800, C.ink)).setAlign('center').setWordWrapWidth(colW, true);
      y += f.height + 14;
    }
    // Босс — портретом под описанием (в ландшафте там свободно)
    const bossKey = m.boss ? this._storyBossKey(m) : null;
    if (wide && bossKey && this.textures.exists(bossKey)) {
      const img = put(this.add.image(ax, y + 4, bossKey).setOrigin(0.5, 0));
      img.setScale(Math.min(130 / img.width, 130 / img.height));
      y += img.displayHeight + 12;
    }
    const leftBottom = y;

    // --- оружие боя, звёзды, «В бой» (в ландшафте — правая колонка) ---
    const bx = wide ? cx + cw / 2 - pad - colW / 2 : cx;
    y = wide ? pad : y + 4;
    const weapons = (m.weapons ?? []).map((id) => WEAPONS_BY_ID[id]).filter(Boolean);
    if (weapons.length) {
      y += inkT(txt(bx, y, 'Оружие боя', 22, 800, C.dim)).height + 8;
      const tile = wide ? 72 : 80;
      // Названия на телефоне крупные — каждому оружию поровну ширины
      const step = Math.min(260, colW / weapons.length);
      let nameH = 0;
      weapons.forEach((wp, i) => {
        const wx = bx + (i - (weapons.length - 1) / 2) * step;
        put(this.add.image(wx, y + tile / 2, ensureButton(this, `menu-wtile-${tile}`, tile, tile, 'wood')));
        const key = weaponIcon(this, wp);
        if (key) put(this.add.image(wx, y + tile / 2, key).setScale(fitScale(this, key, tile * 0.66)));
        else put(this.add.text(wx, y + tile / 2, wp.icon ?? '?', font(this.fz(34), 900, '#ffffff')).setOrigin(0.5).setStroke('#3a1d00', 5));
        const nm = this._fit(inkT(txt(wx, y + tile + 4, wp.name, 18, 800, C.ink)), step - 8);
        nameH = Math.max(nameH, nm.displayHeight);
      });
      y += tile + 4 + nameH + 14;
    }
    // Условия звёзд: заработанные — золотом
    const turns = m.stars?.turns;
    const lines = [
      // Цель миссии бывает не «победить»: «Звездопад» — выжить N своих ходов
      ['★', m.objective?.kind === 'survive' ? `продержаться ${m.objective.turns} своих ходов` : 'победить'],
      ['★★', turns ? `победить не дольше чем за ${turns} своих ${turns < 5 ? 'хода' : 'ходов'}` : 'потерять не больше одного бойца'],
      ['★★★', 'и не потерять ни одного бойца'],
    ];
    const sw = Math.min(colW, 520);
    lines.forEach(([s, text], i) => {
      const on = got > i;
      const st = put(this.add.text(bx - sw / 2, y, s, font(this.fz(22), 900, on ? C.star : C.off)).setOrigin(0, 0));
      if (on) st.setStroke(paper ? '#5a3a08' : '#1a1206', 3);
      else inkT(st);
      const tt = inkT(put(this.add.text(bx - sw / 2 + 92, y, text, font(this.fz(21), 700, on ? C.ink : C.dim)).setOrigin(0, 0)
        .setWordWrapWidth(sw - 92, true)));
      y += Math.max(st.height, tt.height) + 6;
    });
    y += 8;
    const btnH = wide ? 74 : 86, btnW = wide ? 300 : 340;
    const btnY = y + btnH / 2;
    y += btnH + pad;
    const bottom = Math.max(y, wide ? leftBottom + pad : 0);

    // --- окно: по центру экрана, подложка под содержимым ---
    const ch = Math.round(bottom);
    const top = Math.round(this.topY(Math.max(12, (H - ch) / 2)));
    for (const o of objs) o.y += top;
    const bgKey = `menu-storycard-${cw}x${ch}`;
    if (paper) add(this.add.image(cx, top + ch / 2, ensureArt(this, bgKey, cw, ch, 'panel', 0.5)), D - 1);
    else {
      const g = add(this.add.graphics(), D - 1);
      g.fillStyle(0x1c1440, 0.97).fillRoundedRect(cx - cw / 2, top, cw, ch, 22);
      g.lineStyle(3, 0xffd166, 0.85).strokeRoundedRect(cx - cw / 2, top, cw, ch, 22);
    }
    // Тап по самому окну — не мимо него: затемнение ниже закрывает окно
    add(this.add.zone(cx, top + ch / 2, cw, ch).setInteractive(), D - 1);
    const shut = () => { close(); this.scrollMax = savedMax; this.section = this.showStory; };
    shade.on('pointerup', () => { if (!this._dragging) shut(); });
    this._button('story-go', bx, top + btnY, won ? 'Ещё раз' : 'В бой', won && got < 3 ? 'за новыми звёздами' : '',
      () => this.start(storyMatch(m.id)), { w: btnW, h: btnH, variant: 'primary', titleSize: 32, hintSize: 20, depth: D, into: layer });
    this._button('story-close', cx + cw / 2 - 30, top + 30, '✕', '', shut, { w: 60, h: 60, titleSize: 26, depth: D + 1, into: layer });
  }
}
