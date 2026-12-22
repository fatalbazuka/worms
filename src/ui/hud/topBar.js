/**
 * Верхняя панель HUD (миксин Hud.prototype): чей ход, таймер-кольцо,
 * здоровье команд, ветер.
 *
 * Две раскладки: _buildTopBar (ПК и обычный телефон: имя бойца слева, ветер
 * справа) и _buildTopBarCompact (арена с крюком на телефоне: ветер слева,
 * без имени бойца, крупнее; там же строка подсказки hintText). Таймер и
 * полосы команд у них общие (_buildTimer, _buildTeamBars) — отличаются мерки.
 *
 * Наружу: turnText и windText читают тесты (tests/telegram.mjs).
 */
import { CFG, DEPTH, TEAM_COLORS, TEAM_NAMES } from '../../config.js';
import { UI, font, setTextColor, cssColor } from '../theme.js';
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
    gap: 46, nameY: 4, nameSize: 17, rowH: 28,
    one: { cntY: 5, cntSize: 15, barY: 40, imgH: 14, barH: 10 },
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
      'коснись светящейся точки — трос подтянет туда', font(22, 800, UI.ink))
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
    const many = CFG.TEAMS > 2;
    const m = many ? M.many : M.one;
    for (let t = 0; t < CFG.TEAMS; t++) {
      const right = t % 2 === 1;
      const x = right ? this.timerCx + M.gap : this.timerCx - M.gap - barW;
      const row = many ? Math.floor(t / 2) : 0;
      let name = null;
      if (!many) {
        name = this.fix(s.add.text(right ? x : x + barW, M.nameY, TEAM_NAMES[t],
          font(M.nameSize, 800, cssColor(TEAM_COLORS[t]))).setOrigin(right ? 0 : 1, 0));
      }
      const cnt = this.fix(s.add.text(right ? x + barW : x, m.cntY + row * M.rowH, '',
        font(m.cntSize, 700, many ? cssColor(TEAM_COLORS[t]) : UI.textDim)).setOrigin(right ? 1 : 0, 0));
      const by = m.barY + row * M.rowH;
      this.fix(this._barImage(x, by, barW, m.imgH));
      const bar = this.fix(s.add.rectangle(right ? x + 2 : x + barW - 2, by,
        barW - 4, m.barH, TEAM_COLORS[t]).setOrigin(right ? 0 : 1, 0.5), DEPTH.HUD + 1);
      this.teamBars.push({ bar, cnt, name, width: barW - 4 });
    }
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

  /** Шкала ветра: от середины вправо (голубая) или влево (оранжевая). */
  _updateWind(wind) {
    const g = this.windGfx;
    const half = this.windHalf ?? 52, cy = this.windCy, cx = this.windCx;
    this.windText.setText(`${Math.abs(Math.round(wind))}`);
    g.clear();
    g.fillStyle(0x11151d, 0.9).fillRect(cx - half, cy - 6, half * 2, 12);
    const k = Phaser.Math.Clamp(wind / CFG.WIND_MAX, -1, 1);
    g.fillStyle(k >= 0 ? 0x6ecbff : 0xffa46e, 1);
    if (k >= 0) g.fillRect(cx, cy - 5, half * k, 10);
    else g.fillRect(cx + half * k, cy - 5, -half * k, 10);
    g.fillStyle(0xffffff, 0.85).fillRect(cx - 1, cy - 9, 2, 18);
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
      b.cnt.setText(`${living.length}/${size}`);
    }
  },
};
