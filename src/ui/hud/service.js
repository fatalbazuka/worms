/**
 * Служебные кнопки HUD (миксин Hud.prototype): подсказка, звук, музыка,
 * обзор, меню, полный экран, ссылка-приглашение; эмоции; строка сети.
 *
 * У каждой раскладки свой ряд (набор и порядок кнопок разные):
 *   _buildCompactService — арена с крюком: «⋯» раскрывает список с подписями
 *     (подсказка, звук, музыка, обзор, жалоба, домой), рядом «☺»;
 *   _buildDesktopBar     — ПК: полоса внизу слева с подсказкой при наведении;
 *   _buildTouchService   — обычный телефон: полоса между ходьбой и оружием.
 * Каждый пишет this.netText (строка сети и партии), ПК и телефон — ещё
 * this.serviceEnd: где ряд кончился (по нему встаёт плашка оружия), арена
 * с крюком — this.serviceLeft: левый край «☺» (до него — лента и Coach).
 *
 * Спрятанная кнопка выключается вместе со своим прямоугольником в uiRects:
 * rect.h = 0 (setMore, toggleEmotes) — иначе невидимка ловила бы касания поля.
 * Экран итога прячет «☺» и «⋯» — hideServiceButtons (Result.onGameOver, relayout).
 * «Домой» двумя касаниями (askHome) — только в списке «⋯»; в полосах ПК и
 * телефона одно касание сразу уходит в меню.
 */
import { DEPTH } from '../../config.js';
import { UI, font, ensureButton, ensureIcon } from '../theme.js';
import { sfx } from '../../audio/Sfx.js';
import { music } from '../../audio/Music.js';
import { EMOTES } from '../../core/emotes.js';
import { isCasualRoom } from '../../net/rooms.js';
import { TOP_H } from './layout.js';
import { openBugDialog } from '../BugDialog.js';

const soundLabel = () => (sfx.muted ? 'Звуки: выкл' : 'Звуки: вкл');
const musicLabel = () => (music.enabled ? 'Музыка: вкл' : 'Музыка: выкл');

export const service = {
  /**
   * Редкие кнопки под одной: «⋯» в правом верхнем углу раскрывает список с
   * подписями (подсказка, звук, карта, выход). В бою они не нужны, а место
   * под большим пальцем — самое дорогое. Подписи — потому что значок без
   * слова («динамик», «уголки», «жук») каждый раз приходилось угадывать.
   */
  _buildCompactService(W, H) {
    const s = this.scene;
    const SB = 76, step = 84;
    const x = W - 10 - SB;
    // Левый край «☺»: левее него встают лента оружия и панель Coach
    this.serviceLeft = x - step;
    const y = TOP_H + 10;
    // «⋯» и «☺» с их прямоугольниками — для hideServiceButtons (экран итога)
    this.serviceTaps = [];
    const corner = (bx, icon, onTap) => {
      const img = this._tap(bx, y, SB, icon, onTap);
      this.serviceTaps.push({ img, rect: this.uiRects[this.uiRects.length - 1] });
    };
    corner(x, 'more', () => this.setMore(!this.moreOpen));
    this.buttons.more = { x: x + SB / 2, y: y + SB / 2 };
    // Эмоции — слева от «⋯»: смайлик, по нажатию — ряд рож с фразами
    corner(x - step, 'emote', () => this.toggleEmotes());
    this.buttons.emote = { x: x - step + SB / 2, y: y + SB / 2 };
    this._buildEmotes(W, y + SB + 14);

    this.moreItems = [];
    const rows = [
      ['help', 'Как играть', () => this.toggleHelp()],
      [sfx.muted ? 'mute' : 'sound', soundLabel(), () => this.toggleSound(), 'keep'],
      // Музыка — отдельно от звуков, как на главном экране: «выключить
      // музыку, оставив звуки» в бою иначе было не сделать
      [music.enabled ? 'music' : 'music-off', musicLabel(), () => this.toggleMusic(), 'keep'],
      ['overview', 'Вся карта', () => s.rig.toggleOverview()],
      // Жалоба разработчику: экран, версия и последние ошибки приложатся сами
      ['bug', 'Сообщить об ошибке', () => openBugDialog()],
    ];
    if (s.scale.fullscreen.available) rows.push(['fullscreen', 'Во весь экран', () => this._toggleFullscreen()]);
    if (s.match?.mode === 'online') rows.push(['link', 'Позвать друга', () => s.shareInvite()]);
    // Домой — двумя касаниями: первое спрашивает, второе выходит. Одно
    // касание посреди хода бросало бой без вопроса
    rows.push(['home', 'Выйти из боя', () => this.askHome(), 'keep']);
    // Портрет — столбик, альбомная — в два: столбик не влез бы по высоте
    const cols = H > W ? 1 : 2, bw = 350, bh = 82, gap = 6;
    const x0 = W - 10 - cols * bw - (cols - 1) * gap, y0 = y + SB + 10;
    rows.forEach(([icon, label, onTap, keep], i) => {
      const bx = x0 + (i % cols) * (bw + gap), by = y0 + Math.floor(i / cols) * (bh + gap);
      const img = this._row(bx, by, bw, bh, icon, label, () => { onTap(); if (!keep) this.setMore(false); });
      this.moreItems.push({ img, rect: this.uiRects[this.uiRects.length - 1], h: bh });
      if (label === soundLabel()) this.soundBtn = img;
      if (label === musicLabel()) this.musicBtn = img;
      if (icon === 'home') this.homeBtn = img;
    });
    this.setMore(false);
    // Касание мимо раскрытого списка закрывает его и дальше не идёт
    this._closeMenus = (pointer, over = []) => {
      if (!this.moreOpen && !this.emotesOpen) return;
      const own = [...this.moreItems, ...this.emoteItems, ...this.serviceTaps];
      if (own.some((it) => over.includes(it.img))) return;
      this._swallowDown = pointer?.downTime ?? null;
      this.setMore(false);
      this.toggleEmotes(false);
    };
    s.input.on('pointerdown', this._closeMenus);

    // Строка сети и партии — под рядом оружия, по центру, на подложке:
    // наверху она ложилась прямо на иконки оружия и не читалась
    this.netText = this.fix(s.add.text(Math.round(W / 2), TOP_H + 98, '', font(19, 800, UI.accent))
      .setOrigin(0.5, 0).setPadding(12, 6, 12, 6), DEPTH.HUD + 1);
    this.netCompact = true;
  },

  /**
   * Строка списка «⋯»: значок и подпись на тёмной плашке. Поля картинки —
   * как у _plate (plateSize, iconImage), плюс label — подпись.
   */
  _row(x, y, w, h, iconName, label, onTap) {
    const s = this.scene;
    const key = `ui-row-${w}x${h}`;
    ensureButton(s, key, w, h, 'flat');
    const img = this.fix(s.add.image(x + w / 2, y + h / 2, key), DEPTH.HUD + 6);
    img.setInteractive({ useHandCursor: true });
    img.plateSize = 68;
    img.iconImage = this.fix(s.add.image(x + 46, y + h / 2, ensureIcon(s, iconName, Math.round(68 * 0.62))), DEPTH.HUD + 7);
    img.label = this.fix(s.add.text(x + 86, y + h / 2, label, font(24, 800)).setOrigin(0, 0.5), DEPTH.HUD + 7);
    if (img.label.width > w - 102) img.label.setScale((w - 102) / img.label.width);
    this.uiRects.push({ x, y, w, h });
    this._register(img, onTap, null);
    return img;
  },

  /** Ряд эмоций под верхней панелью; скрыт, пока не нажали смайлик. */
  _buildEmotes(W, y) {
    const s = this.scene;
    this.emoteItems = [];
    const list = EMOTES;
    const bw = Math.min(210, Math.floor((W - 24) / 3) - 8), bh = 84, gap = 8;
    const cols = 3;
    const x0 = Math.round((W - (cols * bw + (cols - 1) * gap)) / 2);
    ensureButton(s, `ui-emote-${bw}x${bh}`, bw, bh, 'flat');
    list.forEach((e, i) => {
      const x = x0 + (i % cols) * (bw + gap), yy = y + Math.floor(i / cols) * (bh + gap);
      const img = this.fix(s.add.image(x + bw / 2, yy + bh / 2, `ui-emote-${bw}x${bh}`), DEPTH.HUD + 6);
      const t = this.fix(s.add.text(x + bw / 2, yy + bh / 2, e.text, font(23, 800)).setOrigin(0.5), DEPTH.HUD + 7);
      if (t.width > bw - 16) t.setScale((bw - 16) / t.width);
      img.setInteractive({ useHandCursor: true });
      img.on('pointerup', () => {
        this.toggleEmotes(false);
        s.showEmote(s.myTeamIndex, e.id, { send: true });
      });
      const rect = { x, y: yy, w: bw, h: bh };
      this.uiRects.push(rect);
      this.emoteItems.push({ img, t, rect, h: bh });
      this.buttons[`emote-${e.id}`] = { x: x + bw / 2, y: yy + bh / 2 };
    });
    this.toggleEmotes(false);
  },

  /** Показать/спрятать ряд эмоций (открытый закрывает список «⋯»). */
  toggleEmotes(on = !this.emotesOpen) {
    this.emotesOpen = on;
    if (on) this.setMore(false);
    for (const it of this.emoteItems ?? []) {
      it.img.setVisible(on); it.t.setVisible(on);
      if (on) it.img.setInteractive(); else it.img.disableInteractive();
      it.rect.h = on ? it.h : 0;
    }
  },

  /** Раскрыть/свернуть список «⋯» (открытый закрывает эмоции). */
  setMore(on) {
    this.moreOpen = on;
    if (on) this.toggleEmotes(false);
    // Свернули — вопрос «точно выйти?» забыт
    this.homeAskAt = 0;
    this.homeBtn?.label.setText('Выйти из боя').setColor(UI.text);
    for (const it of this.moreItems ?? []) {
      it.img.setVisible(on);
      it.img.iconImage?.setVisible(on);
      it.img.label.setVisible(on);
      if (on) it.img.setInteractive(); else it.img.disableInteractive();
      it.rect.h = on ? it.h : 0;
    }
  },

  /**
   * Конец боя: «☺» и «⋯» (с раскрытыми рядами) уходят с экрана итога — они
   * лежали под его затемнением и всё равно нажимались. Прямоугольники
   * гасим (rect.h = 0), как у спрятанных кнопок столбика. Обратно не
   * включаются: рестарт сцены собирает HUD заново, relayout после итога
   * зовёт это снова.
   */
  hideServiceButtons() {
    this.setMore(false);
    this.toggleEmotes(false);
    for (const { img, rect } of this.serviceTaps ?? []) {
      img.setVisible(false);
      img.iconImage?.setVisible(false);
      img.disableInteractive();
      rect.h = 0;
    }
  },

  /**
   * Нижняя полоса для мыши: маленькие кнопки слева с подсказкой при
   * наведении (в ней же горячая клавиша) и памятка по управлению справа.
   */
  _buildDesktopBar(W, H) {
    const s = this.scene;
    const SB = 50, step = 58;
    const sy = H - SB - 16;
    let sx = 20;
    this.tip = this.fix(s.add.text(0, 0, '', font(13, 800))
      .setOrigin(0, 1).setPadding(8, 5, 8, 5)
      .setBackgroundColor('rgba(16,19,26,0.92)'), DEPTH.HUD + 30).setVisible(false);

    const service = (icon, tip, onTap) => {
      const x = sx;
      const img = this._tap(x, sy, SB, icon, onTap);
      img.on('pointerover', () => {
        this.tip.setText(typeof tip === 'function' ? tip() : tip).setPosition(x, sy - 8).setVisible(true);
      });
      img.on('pointerout', () => this.tip.setVisible(false));
      sx += step;
      return img;
    };

    service('overview', 'Обзор карты · V', () => s.rig.toggleOverview());
    service('focus', 'Камера к бойцу · F', () => s.focusCamera());
    this.soundBtn = service(sfx.muted ? 'mute' : 'sound',
      () => (sfx.muted ? 'Включить звук · M' : 'Выключить звук · M'), () => this.toggleSound());
    service('help', 'Управление · F1', () => this.toggleHelp());
    service('home', 'В меню', () => s.toMenu());
    if (s.scale.fullscreen.available) {
      service('fullscreen', 'Полный экран · F11', () => this._toggleFullscreen());
    }
    if (s.match?.mode === 'online') service('link', 'Позвать второго по ссылке', () => s.shareInvite());
    this.serviceEnd = sx - step + SB;

    this.netText = this.fix(s.add.text(20, sy - 8, '', font(13, 800, UI.accent))
      .setOrigin(0, 1), DEPTH.HUD + 1);

    // Памятка на подложке: полоса под ней пёстрая, голый текст тонул
    this.fix(s.add.text(W - 18, H - 16, [
      'мышь — прицел · ЛКМ держать — сила, отпустить — выстрел',
      'A/D — ходьба · Enter — прыжок · ПКМ — двигать карту · колесо — зум',
      'Tab — арсенал · 1–9, Q/E — оружие · F1 — все клавиши',
    ].join('\n'), font(12, 700, UI.textDim)).setOrigin(1, 1).setAlign('right')
      .setLineSpacing(3).setPadding(12, 7, 12, 7)
      .setBackgroundColor('rgba(16,19,26,0.82)'));
  },

  _buildTouchService(W, H) {
    const s = this.scene;
    // Редкие кнопки собраны в одну полосу между блоком ходьбы и панелью
    // оружия: маленькие, одинаковые, под большой палец не просятся.
    // Полоса начинается за колонкой прицела и обязана кончиться до оружия.
    const SB = 62, step = 70;
    let sx = 328;   // за колонкой прицела: 24 + 3·87 + 2·14 + 16
    const sy = H - SB - 16;
    const service = (icon, onTap) => {
      const img = this._tap(sx, sy, SB, icon, onTap);
      sx += step;
      return img;
    };

    service('help', () => this.toggleHelp());
    this.soundBtn = service(sfx.muted ? 'mute' : 'sound', () => this.toggleSound());
    service('home', () => s.toMenu());
    // Полного экрана нет в Safari на iPhone — там кнопку не показываем
    if (s.scale.fullscreen.available) service('fullscreen', () => this._toggleFullscreen());
    // Приглашение по ссылке нужно только в сетевой партии: в кампании эта
    // кнопка молча бросала бы миссию
    if (s.match?.mode === 'online') service('link', () => s.shareInvite());
    this.serviceEnd = sx - step + SB;

    // Строка сетевого статуса живёт над этими кнопками и в локальной
    // партии пуста — обычной игре она не мешает
    this.netText = this.fix(s.add.text(328, sy - 8, '', font(13, 800, UI.accent))
      .setOrigin(0, 1), DEPTH.HUD + 1);
  },

  /** Полный экран: включить или выключить (кнопка есть, только если он доступен). */
  _toggleFullscreen() {
    const sc = this.scene.scale;
    if (sc.isFullscreen) sc.stopFullscreen();
    else sc.startFullscreen();
  },

  // -------------------------------------------------------- переключатели

  /** Переключить музыку (звуки остаются); иконка на кнопке меняется вместе с ней. */
  toggleMusic() {
    music.toggle();
    if (!this.musicBtn) return;
    const key = ensureIcon(this.scene, music.enabled ? 'music' : 'music-off', Math.round(this.musicBtn.plateSize * 0.62));
    this.musicBtn.iconImage?.setTexture(key);
    // В списке «⋯» всё видно по подписи; баннер — там, где подписи нет
    if (this.musicBtn.label) { this.musicBtn.label.setText(musicLabel()); return; }
    this.scene.fx?.banner(music.enabled ? 'музыка включена' : 'музыка выключена · звуки остались', '#ffd166', 1200);
  },

  /** «Домой» в бою: первое касание — вопрос, второе в течение 3 с — выход. */
  askHome() {
    const s = this.scene;
    if (this.homeAskAt && Date.now() - this.homeAskAt < 3000) { this.homeAskAt = 0; s.toMenu(); return; }
    this.homeAskAt = Date.now();
    // Живой бой на рейтинг: выйти — отдать победу сопернику
    const costly = Boolean(s.net && !s.net.isDuel && !s.net.isParty && s.net.connected && s.turn.state !== 'over' && !isCasualRoom(s.room));
    this.homeBtn?.label.setText(costly ? 'Выйти — поражение' : 'Точно? Ещё раз').setColor('#ff9a9a');
  },

  /** Переключить звуки (клавиша M, кнопка динамика); иконка и подсказка — следом. */
  toggleSound() {
    sfx.setMuted(!sfx.muted);
    if (!this.soundBtn) return;
    const size = this.soundBtn.plateSize;
    const key = ensureIcon(this.scene, sfx.muted ? 'mute' : 'sound', Math.round(size * 0.62));
    this.soundBtn.iconImage?.setTexture(key);
    if (this.soundBtn.label) { this.soundBtn.label.setText(soundLabel()); if (this.moreOpen) return; }
    this.scene.fx?.banner(sfx.muted ? 'звук выключен' : 'звук включён', '#ffd166', 1000);
    if (this.tip?.visible) this.tip.setText(sfx.muted ? 'Включить звук · M' : 'Выключить звук · M');
  },

  /** Строка сети и партии (GameScene._netStatus); пустая строка — спрятать. */
  setNetStatus(text, color = UI.accent) {
    this.netText?.setText(text).setColor(color);
    // На телефоне — с подложкой, только когда есть что сказать
    if (this.netCompact) this.netText?.setBackgroundColor(text ? 'rgba(16,19,26,0.78)' : 'rgba(0,0,0,0)');
  },
};
