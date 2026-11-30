/**
 * Прежние экраны, которых больше нет в интерфейсе: «Свои правила» (быстрая
 * игра с выбором карты и числа бойцов) и «Классика» — кампания на широких
 * картах с вводной перед миссией. Из меню их убрали (дублировали «Подъём»),
 * но тесты открывают их напрямую: tests/smoke.mjs — showQuick → hotseat,
 * tests/single.mjs — showCampaign → миссия → start. Не удалять, пока тесты
 * на них опираются.
 *
 * Экспорт: LegacyPart — методы для MenuScene.prototype (через src/core/mixin.js).
 * Ключ localStorage 'worms.quick.v1' — настройки «Своих правил».
 */
import { UI, font, ensureButton } from '../../ui/theme.js';
import { MISSIONS, loadProgress, isUnlocked } from '../../campaign/missions.js';
import { objectiveText } from '../../campaign/objectives.js';
import { quickMatch, campaignMatch, QUICK_OPTIONS } from '../../core/match.js';
import { SHAPES } from '../../core/shapes.js';
import { BOT_LEVELS } from '../../ai/Bot.js';
import { rewardMissions } from '../../core/skins.js';
import { skinState } from '../../platform/skins.js';
import { fitScale } from '../../core/assets.js';

export class LegacyPart {
  /** «Свои правила»: карта, число бойцов, время хода; вдвоём или против бота. */
  showQuick() {
    this.section = this.showQuick;
    this._clear();
    const o = this.quickOptions;
    this._title('Быстрая игра', `${o.worms} на ${o.worms} · ход ${o.turnTime} с`);
    const cx = this.W / 2;

    // Настройки партии: каждая кнопка перебирает свои варианты по кругу.
    // Выбор запоминается и действует и на игру вдвоём, и против бота.
    const shapes = ['random', ...SHAPES.filter((sh) => !sh.hidden).map((sh) => sh.id)];
    const shapeName = (id) => (id === 'random' ? 'любая' : SHAPES.find((sh) => sh.id === id)?.name ?? id);
    const cycle = (list, cur) => list[(list.indexOf(cur) + 1) % list.length];
    const roomy = this.roomy;
    const opt = (key, x, w, label, next) => this._button(key, x, roomy ? 180 : 168, label, '',
      () => { this.quickOptions = { ...this.quickOptions, ...next() }; this.showQuick(); },
      roomy ? { w, h: 58, titleSize: 20 } : { w, h: 44 });
    opt('opt-shape', cx - 140, 270, `Карта: ${shapeName(o.shape)}`,
      () => ({ shape: cycle(shapes, o.shape) }));
    opt('opt-worms', cx + 70, 140, `Бойцов: ${o.worms}`,
      () => ({ worms: cycle(QUICK_OPTIONS.worms, o.worms) }));
    opt('opt-time', cx + 215, 140, `Ход: ${o.turnTime} с`,
      () => ({ turnTime: cycle(QUICK_OPTIONS.turnTime, o.turnTime) }));

    const y0 = roomy ? 286 : 240, step = roomy ? 106 : 74;
    const row = roomy ? this.rowStyle : {};
    this._button('hotseat', cx, y0, 'Вдвоём на одном устройстве', 'ходы по очереди',
      () => this.start(quickMatch(null, o)), { ...row, variant: 'primary' });

    const levels = ['rookie', 'fighter', 'sniper'];
    const hints = {
      rookie: 'только базука, целится грубо',
      fighter: 'считает траекторию, бьёт уверенно',
      sniper: 'всё оружие, промахивается редко',
    };
    levels.forEach((id, i) => {
      this._button(id, cx, y0 + step * (i + 1), `Против бота: ${BOT_LEVELS[id].name}`,
        hints[id], () => this.start(quickMatch(id, o)), row);
    });
    this._back(() => this.showModes());
  }

  /** Настройки быстрой игры: запоминаются в браузере. */
  get quickOptions() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem('worms.quick.v1') ?? 'null'); } catch { saved = null; }
    const pick = (list, v, d) => (list.includes(v) ? v : d);
    const shapes = ['random', ...SHAPES.filter((sh) => !sh.hidden).map((sh) => sh.id)];
    return {
      shape: pick(shapes, saved?.shape, 'random'),
      worms: pick(QUICK_OPTIONS.worms, saved?.worms, 2),
      turnTime: pick(QUICK_OPTIONS.turnTime, saved?.turnTime, 30),
    };
  }

  set quickOptions(v) {
    try { localStorage.setItem('worms.quick.v1', JSON.stringify(v)); } catch { /* инкогнито */ }
  }

  /** «Классика»: восемь миссий, следующая открывается после предыдущей. */
  showCampaign() {
    this.section = this.showCampaign;
    this._clear();
    const done = loadProgress();
    this._title('Кампания', `пройдено ${done.size} из ${MISSIONS.length}`);

    // Восемь миссий в столбик не влезают по высоте — раскладываем в две
    // колонки. Ширина плашки при этом меньше обычной кнопки меню.
    // В вертикальном телефоне места по высоте хватает на один столбец
    // крупных строк — так и читать, и попадать пальцем проще
    const roomy = this.roomy;
    const w = roomy ? Math.min(this.W - 64, 620) : Math.min(400, (this.W - 60) / 2);
    const rows = roomy ? MISSIONS.length : Math.ceil(MISSIONS.length / 2);
    const step = roomy ? 94 : 70;
    const y0 = roomy ? 178 : 168;
    const colX = roomy ? [this.W / 2] : [this.W / 2 - w / 2 - 14, this.W / 2 + w / 2 + 14];

    const rewards = new Set(rewardMissions(MISSIONS.map((mm) => mm.id)));
    const claimed = new Set(skinState().claimed);
    MISSIONS.forEach((m, i) => {
      const open = isUnlocked(i, done);
      const mark = done.has(m.id) ? ' ✓' : '';
      // Красная плашка — только у той миссии, которую играть дальше:
      // тусклая красная у запертой читалась как «сломано», а не «закрыто».
      const next = open && !done.has(m.id);
      this._button(m.id, colX[Math.floor(i / rows)], y0 + step * (i % rows),
        `${i + 1}. ${m.title}${mark}`,
        open ? m.subtitle : 'откроется после предыдущей',
        () => this.showBrief(m),
        roomy
          ? { enabled: open, variant: next ? 'primary' : 'normal', w, h: 82, titleSize: 25, hintSize: 17 }
          : { enabled: open, variant: next ? 'primary' : 'normal', w, h: 60 });
      // Миссии с наградой помечены коробкой, пока она не получена
      if (rewards.has(m.id) && !claimed.has(m.id) && this.textures.exists(this.boxKey)) {
        const size = roomy ? 44 : 32;
        this.items.push(this.add.image(colX[Math.floor(i / rows)] + w / 2 - size * 0.8,
          y0 + step * (i % rows), this.boxKey)
          .setScale(fitScale(this, this.boxKey, size)).setAlpha(open ? 1 : 0.5));
      }
    });
    this._back(() => this.showModes());
  }

  /** Вводная перед миссией: без неё условия видно только по факту. */
  showBrief(mission) {
    this.section = () => this.showBrief(mission);
    this._clear();
    this._title(mission.title, mission.subtitle);
    const cx = this.W / 2;

    // Строки переносятся по ширине плашки, высота считается по тексту:
    // на телефоне кегль крупнее, и длинная фраза в одну строку не влезает
    const w = Math.min(640, this.W - 56);
    const y = 168;
    let ty = y + 24;
    const lines = mission.brief.map((line) => {
      const t = this.add.text(cx, ty, line, font(this.fz(this.fs(15)), 700))
        .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(w - 48);
      ty += t.height + 10;
      this.items.push(t);
      return t;
    });
    const h = ty - y + 14;
    ensureButton(this, `menu-panel-${w}x${Math.round(h)}`, w, Math.round(h), 'normal');
    const panel = this.add.image(cx, y + h / 2, `menu-panel-${w}x${Math.round(h)}`).setOrigin(0.5).setDepth(-1);
    this.items.push(panel);
    for (const t of lines) t.setDepth(1);
    this.items.push(this.add.text(cx, y + h + 14,
      `Задача: ${objectiveText(mission.objective)}`, font(this.fz(this.fs(14)), 800, UI.accent))
      .setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(w));

    this._button('start', cx, y + h + (this.roomy ? 110 : 74), 'В бой', '',
      () => this.start(campaignMatch(mission.id)),
      this.roomy ? { variant: 'primary', w: 360, h: 88, titleSize: 30 } : { variant: 'primary', w: 300, h: 62 });
    this._back(() => this.showCampaign());
  }
}
