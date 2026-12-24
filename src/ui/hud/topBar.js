/**
 * Верхняя панель HUD (миксин Hud.prototype): чей ход, таймер-кольцо,
 * здоровье команд, ветер.
 *
 * Две раскладки: _buildTopBar (ПК и обычный телефон: имя бойца слева, ветер
 * справа) и _buildTopBarCompact (арена с крюком на телефоне: ветер слева,
 * без имени бойца, крупнее; там же строка подсказки hintText). Таймер и
 * полосы команд у них общие (_buildTimer, _buildTeamBars) — отличаются мерки.
 *
 * Чей ход видно и без баннеров: сторона ходящего подсвечена цветом команды, у
 * таймера — стрелка к ней (_drawActive). Подписи — «Ты» и имя соперника, а
 * не «Красные/Синие» (_teamLabel): вспоминать свой цвет незачем. Число —
 * сумма здоровья, точки — бойцы (погасшая — выбыл).
 *
 * Наружу: turnText и windText читают тесты (tests/telegram.mjs).
 */
import { CFG, DEPTH, TEAM_COLORS, TEAM_NAMES } from '../../config.js';
import { UI, font, inkFont, setTextColor, cssColor } from '../theme.js';
import { TOP_H } from './layout.js';

/**
 * Мерки полос здоровья. one — две команды (с именами), many — вечеринка на
 * 3–4 команды: по две полосы на сторону, тоньше, без имён; rowH — шаг рядов.
 */
const BARS = {
  wide: {
    gap: 52, nameY: 8, nameSize: 13, rowH: 24,
    one: { cntY: 8, cntSize: 12, barY: 36, imgH: 12, barH: 8 },
    many: { cntY: 6, cntSize: 12, barY: 26, imgH: 8, barH: 5 },
  },
  compact: {
    gap: 46, nameY: 2, nameSize: 20, rowH: 28,
    one: { cntY: 3, cntSize: 19, barY: 42, imgH: 14, barH: 10 },
    many: { cntY: 4, cntSize: 13, barY: 24, imgH: 10, barH: 6 },
  },
};

export const topBar = {
  /** Подложка верхней панели: создаётся один раз на игру. */
  _topBarTexture() {
    const s = this.scene;
    const key = 'ui-topbar';
    if (!s.textures.exists(key)) {
      const tex = s.textures.createCanvas(key, 8, TOP_H);
      const ctx = tex.getContext();
      const g = ctx.createLinearGradient(0, 0, 0, TOP_H);
      g.addColorStop(0, 'rgba(16,19,26,0.94)');
      g.addColorStop(1, 'rgba(16,19,26,0.72)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 8, TOP_H);
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(0, TOP_H - 2, 8, 2);
      tex.refresh();
    }
    return key;
  },

  _buildTopBar(W) {
    const s = this.scene;
    const key = this._topBarTexture();
    this.fix(s.add.image(0, 0, key).setOrigin(0, 0).setDisplaySize(W, TOP_H));

    // В полноэкранном Telegram по углам панели лежат кнопки клиента:
    // левый и правый блоки отодвигаются от них, середина остаётся на месте
    const pad = CFG.CORNER || 0;

    // Кто ходит: цветная метка команды + имя бойца
    this.teamChip = this.fix(s.add.rectangle(16 + pad, 14, 6, 32, 0xffffff).setOrigin(0, 0));
    this.turnText = this.fix(s.add.text(32 + pad, 10, '', font(19, 800)));
    this.subText = this.fix(s.add.text(32 + pad, 35, '', font(12, 700, UI.textDim)));

    this._buildTimer(W, 21);
    // Здоровье команд сходится к таймеру: слева красные, справа синие
    this._buildTeamBars(190, BARS.wide);

    this.fix(s.add.text(W - 16 - pad, 8, 'ВЕТЕР', font(11, 700, UI.textDim)).setOrigin(1, 0));
    this.windText = this.fix(s.add.text(W - 16 - pad, 22, '0', font(17, 800)).setOrigin(1, 0));
    this.windGfx = this.fix(s.add.graphics());
    this.windCx = W - 150 - pad;
    this.windCy = 38;
  },

  /**
   * Верхняя панель для узкого экрана: слева ветер, по центру здоровье
   * команд и таймер, справа — сколько крюков осталось. Имени бойца и
   * строки с картой тут нет: чей ход, говорит баннер и стрелка над бойцом.
   */
  _buildTopBarCompact(W) {
    const s = this.scene;
    this.fix(s.add.image(0, 0, this._topBarTexture()).setOrigin(0, 0).setDisplaySize(W, TOP_H));
    const pad = CFG.CORNER || 0;

    this._buildTimer(W, 24);
    const barW = Math.round(Math.max(90, Math.min(190, W / 2 - BARS.compact.gap - 126 - pad)));
    this._buildTeamBars(barW, BARS.compact);

    // Ветер — слева: подпись, число и шкала под ними
    this.windHalf = 46;
    this.fix(s.add.text(16 + pad, 6, 'ВЕТЕР', font(14, 700, UI.textDim)));
    this.windText = this.fix(s.add.text(16 + pad + this.windHalf * 2, 2, '0', font(19, 800)).setOrigin(1, 0));
    this.windGfx = this.fix(s.add.graphics());
    this.windCx = 16 + pad + this.windHalf;
    this.windCy = 40;

    // Подсказка новичку под панелью: гаснет сама после трёх тросов (_updateHint)
    this.hintText = this.fix(s.add.text(Math.round(W / 2), TOP_H + 96,
      'коснись светящейся точки — трос подтянет туда', inkFont(23))
      .setOrigin(0.5, 0).setPadding(12, 6, 12, 6).setBackgroundColor(UI.hint), DEPTH.HUD + 1)
      .setVisible(false);
  },

  /** Таймер по центру панели — кольцо вокруг цифры. */
  _buildTimer(W, fontSize) {
    const s = this.scene;
    this.timerGfx = this.fix(s.add.graphics());
    this.timerCx = Math.round(W / 2);
    this.timerCy = Math.round(TOP_H / 2) - 1;
    this.timerText = this.fix(s.add.text(this.timerCx, this.timerCy, '30',
      font(fontSize, 800)).setOrigin(0.5));
  },

  /**
   * Полосы здоровья по сторонам таймера: чётные команды слева, нечётные
   * справа. Заполняет this.teamBars [{bar, cnt, width}] для _updateTeams.
   */
  _buildTeamBars(barW, M) {
    const s = this.scene;
    this.teamBars = [];
    this.activeGfx = this.fix(s.add.graphics());
    this.activeTeam = -1;
    const many = CFG.TEAMS > 2;
    const m = many ? M.many : M.one;
    for (let t = 0; t < CFG.TEAMS; t++) {
      const right = t % 2 === 1;
      const x = right ? this.timerCx + M.gap : this.timerCx - M.gap - barW;
      const row = many ? Math.floor(t / 2) : 0;
      let name = null;
      if (!many) {
        name = this.fix(s.add.text(right ? x : x + barW, M.nameY, '',
          font(M.nameSize, 800, cssColor(TEAM_COLORS[t]))).setOrigin(right ? 0 : 1, 0));
      }
      const cnt = this.fix(s.add.text(right ? x + barW : x, m.cntY + row * M.rowH, '',
        font(m.cntSize, 700, many ? cssColor(TEAM_COLORS[t]) : UI.textDim)).setOrigin(right ? 1 : 0, 0));
      const by = m.barY + row * M.rowH;
      this.fix(this._barImage(x, by, barW, m.imgH));
      const bar = this.fix(s.add.rectangle(right ? x + 2 : x + barW - 2, by,
        barW - 4, m.barH, TEAM_COLORS[t]).setOrigin(right ? 0 : 1, 0.5), DEPTH.HUD + 1);
      const pips = many ? null : this.fix(s.add.graphics(), DEPTH.HUD + 1);
      this.teamBars.push({ bar, cnt, name, pips, right, x, barW, width: barW - 4,
        zone: many ? [m.cntY + row * M.rowH - 3, M.rowH] : [1, TOP_H - 4] });
    }
  },

  /** Подпись стороны: «Ты», имя соперника; двое на одном телефоне — цвета команд. */
  _teamLabel(scene, t) {
    if (!scene._vsOpponent) return TEAM_NAMES[t];
    if (t === scene.myTeamIndex) return 'Ты';
    return scene.net?.opponent?.name || 'Соперник';
  },

  /** Подсветка стороны, чей ход: подложка цвета команды и стрелка у таймера. */
  _drawActive(team) {
    const b = this.teamBars[team];
    if (!b || this.activeTeam === team) return;
    this.activeTeam = team;
    const g = this.activeGfx, dir = b.right ? 1 : -1;
    const [y, h] = b.zone;
    g.clear();
    g.fillStyle(TEAM_COLORS[team], 0.26).fillRoundedRect(b.x - 8, y, b.barW + 16, h, 10);
    g.lineStyle(2, TEAM_COLORS[team], 0.9).strokeRoundedRect(b.x - 8, y, b.barW + 16, h, 10);
    const ax = this.timerCx + dir * 36, ay = b.pips ? this.timerCy : y + h / 2;
    g.fillStyle(0xffffff, 0.95).fillTriangle(ax - dir * 5, ay - 8, ax - dir * 5, ay + 8, ax + dir * 5, ay);
  },

  /** Точки бойцов рядом с числом здоровья: горит — жив, погасла — выбыл. */
  _drawPips(b, t, living, size) {
    const g = b.pips, r = 5, step = 15;
    g.clear();
    const y = b.cnt.y + b.cnt.height / 2 + 1;
    for (let i = 0; i < size; i++) {
      const off = b.cnt.width + 14 + i * step;
      const x = b.right ? b.x + b.barW - off : b.x + off;
      if (i < living) g.fillStyle(TEAM_COLORS[t], 1).fillCircle(x, y, r);
      g.lineStyle(2, i < living ? 0xffffff : 0x6b7488, 0.9).strokeCircle(x, y, r);
    }
    // Имя соперника бывает длинным: место — что осталось от числа и точек
    const room = b.barW - b.cnt.width - 14 - size * step - 4;
    b.name.setScale(1);
    if (b.name.width > room) b.name.setScale(Math.max(0.5, room / b.name.width));
  },

  /** Тёмный жёлоб полосы здоровья w×h (текстура на размер). */
  _barImage(x, y, w, h) {
    const s = this.scene;
    const key = `ui-bar-${w}x${h}`;
    if (!s.textures.exists(key)) {
      const tex = s.textures.createCanvas(key, w, h);
      const ctx = tex.getContext();
      ctx.fillStyle = UI.bar;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 1;
      ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
      tex.refresh();
    }
    return s.add.image(x, y, key).setOrigin(0, 0.5);
  },

  // ----------------------------------------------------------- каждый кадр

  /** Чей ход: метка команды, имя бойца и строка «команда · биом · оружие». */
  _updateTurn(scene) {
    const turn = scene.turn;
    const team = turn.currentTeam;
    const worm = turn.activeWorm;
    this.teamChip.fillColor = TEAM_COLORS[team];
    this.turnText.setText(worm ? `Боец ${worm.name}` : TEAM_NAMES[team]);
    setTextColor(this.turnText, cssColor(TEAM_COLORS[team]));
    const shape = scene.shape && scene.shape.id !== 'island' ? ` · ${scene.shape.name}` : '';
    const hooks = scene.hookPerTurn > 0 ? ` · крюков ${scene.hooksLeft}` : '';
    this.subText.setText(`${TEAM_NAMES[team]} · ${scene.terrain.biome.name}${shape} · ${turn.weapon.name}${hooks}`);
  },

  _updateTimer(turn) {
    const left = Math.max(0, turn.timeLeft);
    const frac = Phaser.Math.Clamp(left / (this.scene.turnTime ?? CFG.TURN_TIME), 0, 1);
    const urgent = left <= 5;
    const color = urgent ? 0xff6b6b : left <= 12 ? 0xffd166 : 0x6ee36e;

    this.timerText.setText(Math.ceil(left).toString());
    setTextColor(this.timerText, urgent ? '#ff9a9a' : UI.text);
    // Под конец хода цифра пульсирует: одного цвета мало, его не замечают
    this.timerText.setScale(urgent ? 1 + Math.sin(this.scene.time.now / 90) * 0.09 : 1);

    const g = this.timerGfx;
    const r = 23;
    g.clear();
    g.lineStyle(5, 0x11151d, 0.9);
    g.strokeCircle(this.timerCx, this.timerCy, r);
    if (frac > 0) {
      g.lineStyle(5, color, 1);
      g.beginPath();
      g.arc(this.timerCx, this.timerCy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      g.strokePath();
    }
  },

  /**
   * Ветер: стрелка туда, куда дует, длиной и цветом — сила; число — та же
   * сила по десятибалльной шкале. Прежняя полоска без наконечника и число
   * до трёхсот не говорили ни куда сносит, ни много ли это.
   */
  _updateWind(wind) {
    if (wind === this.windShown) return;
    this.windShown = wind;
    const g = this.windGfx;
    const half = this.windHalf ?? 52, cy = this.windCy, cx = this.windCx;
    const k = Phaser.Math.Clamp(wind / CFG.WIND_MAX, -1, 1), a = Math.abs(k);
    this.windText.setText(String(Math.round(a * 10)));
    g.clear();
    g.fillStyle(0x11151d, 0.9).fillRoundedRect(cx - half, cy - 7, half * 2, 14, 7);
    const color = a < 0.05 ? 0x8b95a8 : a < 0.4 ? 0x6ecbff : a < 0.75 ? 0xffd166 : 0xff7b5c;
    g.fillStyle(color, 1);
    if (a < 0.05) { g.fillCircle(cx, cy, 4); return; }
    // Стрелка — от середины дорожки; самый слабый ветер тоже с наконечником
    const dir = Math.sign(k), len = Math.max(16, half * 2 * a), x0 = cx - dir * len / 2, x1 = cx + dir * len / 2;
    g.fillRect(Math.min(x0, x1 - dir * 10), cy - 2.5, Math.abs(x1 - dir * 10 - x0), 5);
    g.fillTriangle(x1 - dir * 13, cy - 9, x1 - dir * 13, cy + 9, x1, cy);
  },

  /** Против бойцов — босс, а не команда: полоса и число — его здоровье. @returns {boolean} */
  _bossBar(scene, b) {
    // «Осада» (game/siege.js): вместо второй команды — волна и сколько чудищ осталось
    if (scene.siege) {
      const left = scene._siegeLeft();
      const max = b.waveNo === scene.siege.wave ? Math.max(b.waveMax, left) : left;
      if (b.waveNo !== scene.siege.wave || b.waveLeft !== left) {
        b.waveNo = scene.siege.wave;
        b.name?.setText(`Волна ${b.waveNo}`).setScale(1);
        b.cnt.setText(String(left));
      }
      b.waveLeft = left; b.waveMax = max;
      b.bar.width += (b.width * (max ? left / max : 0) - b.bar.width) * 0.15;
      return true;
    }
    const bosses = (scene.monsters ?? []).filter((m) => m.def.boss);
    if (!bosses.length && !b.bossMax) return false;
    const hp = bosses.reduce((a, m) => a + m.hp, 0);
    b.bossMax = Math.max(b.bossMax ?? 0, bosses.reduce((a, m) => a + m.maxHp, 0));
    if (b.name && bosses.length && b.boss !== bosses[0]) {
      b.boss = bosses[0];
      b.name.setText(b.boss.name).setScale(1);
      const room = b.width - 34;    // рядом — число здоровья
      if (b.name.width > room) b.name.setScale(room / b.name.width);
    }
    const want = b.width * Phaser.Math.Clamp(hp / b.bossMax, 0, 1);
    b.shown = b.shown == null ? want : b.shown + (want - b.shown) * 0.12;
    b.bar.width = Math.abs(want - b.shown) < 0.5 ? want : b.shown;
    b.cnt.setText(String(Math.ceil(hp)));
    return true;
  },

  _updateTeams(scene) {
    this._drawActive(scene.turn.currentTeam);
    for (let t = 0; t < CFG.TEAMS; t++) {
      // Состав команды — из самой партии: в миссиях и в настройках быстрой
      // игры бойцов бывает и один, и четыре, а не всегда по два
      const all = scene.worms.filter((w) => w.team === t);
      if (!all.length && this._bossBar(scene, this.teamBars[t])) continue;
      const living = all.filter((w) => w.alive);
      const total = living.reduce((a, w) => a + w.health, 0);
      const size = Math.max(1, all.length);
      const b = this.teamBars[t];
      // Полоса не прыгает к новому значению, а стекает к нему
      const want = b.width * Phaser.Math.Clamp(total / (CFG.MAX_HEALTH * size), 0, 1);
      b.shown = b.shown == null ? want : b.shown + (want - b.shown) * 0.12;
      b.bar.width = Math.abs(want - b.shown) < 0.5 ? want : b.shown;
      // Вечеринка: места мало — только сколько бойцов в строю
      if (!b.pips) { b.cnt.setText(`${living.length}/${size}`); continue; }
      const key = `${Math.ceil(total)}|${living.length}|${size}|${this._teamLabel(scene, t)}`;
      if (key === b.key) continue;
      b.key = key;
      b.cnt.setText(String(Math.ceil(total)));
      b.name.setText(this._teamLabel(scene, t));
      this._drawPips(b, t, living.length, size);
    }
  },
};
