/**
 * Мир боя: биом, небо, нарисованный фон или параллакс, подложка верхней
 * панели, земля (Terrain и её текстуры по чанкам), вода/лава/пустота,
 * звёзды космоса и потоп.
 *
 * Кто зовёт: GameScene.create() (_chooseBiome, _build*), relayout()
 * (_fitBg, _buildBarBacking), update() (_scrollBg), resetAim → applyFlood
 * в начале каждого хода.
 *
 * ДЕТЕРМИНИЗМ: _chooseBiome тратит this.rng ровно один раз (pickBiome) и
 * только когда биом не задан; Terrain в _buildTerrain тратит this.rng;
 * форма — от shapeRng(seed), звёзды — subRng(seed, 0x57a2). applyFlood —
 * функция номера хода (и, у «Островков», хода первой гибели — floodDeath)
 * и правит общий CFG.WATER_Y/DROWN_Y.
 * tools/passability.mjs повторяет _buildTerrain вручную.
 */
import { CFG, DEPTH, canvasSize } from '../../config.js';
import { subRng } from '../../core/rng.js';
import { BIOMES, pickBiome } from '../../core/biomes.js';
import { shapeRng } from '../../core/shapes.js';
import { Terrain } from '../../core/Terrain.js';
import { has, IMAGES, assetUrl, onDemand } from '../../core/assets.js';
import { TOP_H } from '../../ui/Hud.js';

/** Тема земли → нарисованный фон места (assets/bg): острова, каньон и прочее без вида места. */
const BIOME_BG = { jungle: 'classic', forest: 'classic', desert: 'wind', snow: 'ice', hell: 'lava', urban: 'space' };

export const World = {
  /**
   * Биом случайный; можно зафиксировать через ?biome=tundra — удобно для
   * отладки. ДЕТЕРМИНИЗМ: pickBiome — ровно один вызов this.rng.
   */
  _chooseBiome() {
    const forced = this.registry.get('forceBiome')
      ?? new URLSearchParams(location.search).get('biome');
    const own = BIOMES.find((b) => b.id === forced) ?? BIOMES.find((b) => b.id === this.variant?.biome);
    if (own) return own;
    // Случайная — из списка вида башни; ГПСЧ расходуется как раньше
    const picked = pickBiome(this.rng);
    const list = this.variant?.biomes;
    if (!list?.length) return picked;
    return BIOMES.find((b) => b.id === list[BIOMES.indexOf(picked) % list.length]) ?? picked;
  },

  /** Небо (градиент темы — пока нет фона), фон места, подложка панели. */
  _buildSky(biome) {
    // Градиент неба из темы: узкая вертикальная полоска, растянутая по ширине.
    // По высоте НЕ ужимаем: градиент рассчитан на карту выше экрана, и его
    // нижняя (почти чёрная) часть должна остаться за кадром.
    // Небо — на весь канвас, включая рамку безопасной области
    const [cw, ch] = canvasSize();
    const key = 'sky-tex';
    if (this.textures.exists(key)) this.textures.remove(key);
    const tex = this.textures.createCanvas(key, 8, ch);
    const ctx = tex.getContext();
    const g = ctx.createLinearGradient(0, 0, 0, ch);
    g.addColorStop(0, biome.fallback.sky[0]);
    g.addColorStop(1, biome.fallback.sky[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 8, ch);
    tex.refresh();
    this.skyImage = this.rig.bg(this.add.image(0, 0, key).setOrigin(0, 0)
      .setDisplaySize(cw, ch)
      .setScrollFactor(0).setDepth(DEPTH.SKY));
    this.skyHeight = ch;

    // Нарисованный фон места; у карты без вида места — по теме земли
    const bgKey = `bg_${this.variant?.id ?? BIOME_BG[biome.id]}`;
    this.bgImage = null;
    // Фон прошлого места больше не нужен (7 МБ видеопамяти); classic — и меню
    for (const key of Object.keys(IMAGES)) {
      if (onDemand(key) && key !== bgKey && this.textures.exists(key)) this.textures.remove(key);
    }
    this._bgWant = bgKey;
    this.bgPainted = Boolean(IMAGES[bgKey]);   // рисованный фон есть (пусть ещё и едет) — см. _buildTowerExtras
    if (has(this, bgKey)) this._showBg(bgKey);
    else if (IMAGES[bgKey]) {
      // Ещё не грузили: пока едет (20–30 КБ), видно небо, потом фон проступает.
      // Мимо загрузчика сцены: рестарт посреди загрузки грузил бы его дважды
      const img = new Image();
      const sky = this.skyImage;
      img.onload = () => {
        if (!sky.active || this._bgWant !== bgKey || this.textures.exists(bgKey)) return;
        this.textures.addImage(bgKey, img);
        this._showBg(bgKey, true);
      };
      img.src = assetUrl(IMAGES[bgKey]);
    }
    this._buildBarBacking();
  },

  /** Поставить фон места. fade — проступить поверх уже видного неба. */
  _showBg(key, fade = false) {
    this.bgImage = this.rig.bg(this.add.image(0, 0, key).setOrigin(0.5, 0)
      .setScrollFactor(0).setDepth(DEPTH.SKY + 0.5));
    this._fitBg();
    // Фон — непрозрачный jpg и всегда шире и выше экрана (_fitBg): небо под
    // ним не видно ни в одном кадре. Не рисуем его — минус целый экран
    // заливки каждый кадр (на телефоне бой упирается именно в заливку)
    const hideSky = () => this.skyImage?.setVisible(false);
    if (!fade) { hideSky(); return; }
    this.bgImage.setAlpha(0);
    this.tweens.add({ targets: this.bgImage, alpha: 1, duration: 350, onComplete: hideSky });
  },

  /**
   * Фон места — во весь экран и чуть выше него: пока камера идёт по башне
   * сверху вниз, фон медленно едет от неба к силуэтам у его низа.
   */
  _fitBg() {
    const img = this.bgImage;
    if (!img) return;
    const [cw, ch] = canvasSize();
    const src = img.texture.getSourceImage();
    const k = Math.max(cw / src.width, (ch * 1.3) / src.height);
    img.setScale(k).setX(cw / 2);
    this._bgTravel = src.height * k - ch;
    this._scrollBg();
  },

  /** Фон места едет вслед за камерой: от неба вверху к силуэтам у воды (кадр update). */
  _scrollBg() {
    if (!this.bgImage) return;
    const r = this.rig;
    const span = Math.max(1, CFG.WATER_Y - r.visibleH);
    const p = Math.min(1, Math.max(0, r.viewTop / span));
    this.bgImage.y = -this._bgTravel * p;
  },

  /**
   * Фон верхней панели до самых краёв экрана. Сама панель живёт в камере
   * интерфейса и начинается от безопасной области; без этого по бокам
   * от неё, под «чёлкой», торчали бы клочки неба.
   */
  _buildBarBacking() {
    this.barBacking?.destroy();
    this.barBacking = null;
    const f = CFG.FRAME;
    if (!f.left && !f.right && !f.top) return;
    const [cw] = canvasSize();
    this.barBacking = this.rig.bg(this.add.rectangle(0, 0, cw, f.top + TOP_H, 0x10131a, 0.9)
      .setOrigin(0, 0).setScrollFactor(0).setDepth(DEPTH.SKY + 1));
  },

  /**
   * Земля партии и её текстуры. ДЕТЕРМИНИЗМ: Terrain тратит this.rng,
   * форма — shapeRng(seed); у обоих игроков в сети земля одна.
   */
  _buildTerrain(biome) {
    this.terrain = new Terrain(CFG.WORLD_W, CFG.WORLD_H, biome, this.rng);
    this.terrain.setTextures({
      soil: has(this, `${biome.id}_soil`)
        ? this.textures.get(`${biome.id}_soil`).getSourceImage() : null,
      grass: has(this, `${biome.id}_grass`)
        ? this.textures.get(`${biome.id}_grass`).getSourceImage() : null,
    });
    // Форма башни — от места: карнизы, вулкан, астероиды (shapes.js)
    // У «Островков» — их раскладка (setup.js isleLayout)
    this.terrain.layout = this.isleLayout?.id ?? this.variant?.layout ?? null;
    // Стены по краям — у некоторых мест; у остальных за краем обрыв в воду
    this.terrain.walls = Boolean(this.variant?.walls);
    // Ступеньки между этажами — правило партии (match.js climb)
    this.terrain.climb = Boolean(this.rules.climb);
    // Детали в теле земли — по месту (terrainDetails.js); на обычных картах нет
    if (this.variant) { this.terrain.look = this.variant.id; this.terrain.decorSeed = this.seed; }
    this.terrain.generate(this.shape, shapeRng(this.seed));
    // «История»: стены и ямы миссии поверх карты от зерна (game/story.js)
    if (this.match.earth?.length) this._shapeEarth(this.match.earth);

    // По одной Phaser-текстуре на чанк: после взрыва в GPU уходит
    // только задетый кусок, а не вся карта целиком.
    this.terrainTextures = this.terrain.chunks.map((chunk, i) => {
      const key = `terrain-tex-${i}`;
      if (this.textures.exists(key)) this.textures.remove(key);
      const tex = this.textures.addCanvas(key, chunk.canvas);
      this.rig.world(this.add.image(chunk.x0, 0, key).setOrigin(0, 0).setDepth(DEPTH.TERRAIN));
      return tex;
    });
    this.terrain.dirtyChunks.clear();
  },

  /** Вода (лава, пустота космоса) ниже мира и шире его; запоминает уровень для потопа. */
  _buildWater(biome) {
    // Вода уходит заметно ниже мира: при отдалении под землёй не должно
    // зиять ничего, там продолжается вода.
    const deep = CFG.WORLD_H - CFG.WATER_Y + 900;
    // Шире мира: на узкой башне в горизонтальном экране по бокам от неё
    // иначе была бы пустота вместо моря
    const wide = CFG.WORLD_W + 4000;
    // Лава — гуще и ярче воды, с огненной кромкой
    const lava = this.rules.liquid === 'lava';
    // Пустота космоса: тёмная, с фиолетовой кромкой — упал туда, и всё
    const space = this.rules.liquid === 'void';
    this.waterBody = this.rig.world(this.add.rectangle(-2000, CFG.WATER_Y, wide, deep + 2000,
      lava ? 0xd2400f : space ? 0x07041a : biome.water, lava ? 0.93 : space ? 0.97 : biome.waterAlpha)
      .setOrigin(0, 0).setDepth(DEPTH.WATER));
    this.waterLine = this.rig.world(this.add.rectangle(-2000, CFG.WATER_Y, wide, lava || space ? 6 : 3,
      lava ? 0xffc23a : space ? 0x9a6bff : 0xffffff, lava || space ? 0.9 : 0.25)
      .setOrigin(0, 0).setDepth(DEPTH.WATER));
    if (space) this._buildStars();
    this.waterBase = CFG.WATER_Y;
    this.floodLevel = 0;
    // Ход, начавшийся с первым погибшим (правило flood.death, applyFlood)
    this.floodDeath = null;
  },

  /** Космос: небо темнее и в звёздах — от зерна, у всех одинаково. */
  _buildStars() {
    this.skyImage?.setTint(0x3a2a6a);
    const [cw, ch] = canvasSize();
    const r = subRng(this.seed >>> 0, 0x57a2);
    const g = this.rig.bg(this.add.graphics().setScrollFactor(0).setDepth(DEPTH.SKY + 1));
    for (let i = 0; i < 140; i++) {
      g.fillStyle(0xffffff, 0.35 + r() * 0.6)
        .fillRect(r() * cw, r() * ch, ...(r() < 0.15 ? [3, 3] : [2, 2]));   // точка 2 px: квадрат от круга не отличить
    }
  },

  /**
   * Потоп: с хода rules.flood.after вода каждый ход поднимается на step.
   * Без него бой на башне мог тянуться, пока двое прячутся по этажам;
   * с ним партия сама сжимается к верху и кончается за несколько минут.
   * Уровень — функция от номера хода, поэтому в сети он у обоих один.
   *
   * flood.death («Островки»): вода идёт вверх и раньше — сразу с хода,
   * который начался с погибшим (floodDeath; что раньше — то и считается).
   * Кто жив к началу хода, у обоих одинаково: у ходившего — итог его хода
   * (TurnManager.next), у второго и в повторе дуэли — снимок (applyState
   * до forceTurn), так что и floodDeath у всех один. Запоминается один раз.
   * ДЕТЕРМИНИЗМ: правит общий CFG.WATER_Y/DROWN_Y; зовёт resetAim.
   */
  applyFlood() {
    const f = this.rules.flood;
    if (!f || !this.waterBody) return;
    const turn = this.turn?.turnNumber ?? 0;
    const lava = this.rules.liquid === 'lava';
    let start = f.after;
    let byDeath = false;
    if (f.death) {
      const first = this.floodDeath == null && this.worms.some((w) => !w.alive);
      if (first) this.floodDeath = turn;
      if (this.floodDeath != null) start = Math.min(start, this.floodDeath - 1);
      byDeath = first && start < f.after;
    }
    const level = Math.max(0, turn - start) * f.step;
    if (turn === f.after && start === f.after && !this.fastForward) {
      this.fx.banner(lava ? 'Со следующего хода лава пойдёт вверх' : 'Со следующего хода вода пойдёт вверх',
        lava ? '#ffb37a' : '#9fd8ff', 1800);
    }
    if (level === this.floodLevel) return;
    this.floodLevel = level;
    CFG.WATER_Y = this.waterBase - level;
    CFG.DROWN_Y = CFG.WATER_Y + 15;
    // Дуэль перематывает историю: вода сразу на месте, без шума на каждый ход
    if (this.fastForward) {
      this.waterBody.y = CFG.WATER_Y;
      this.waterLine.y = CFG.WATER_Y;
      return;
    }
    this.tweens.add({ targets: [this.waterBody, this.waterLine], y: CFG.WATER_Y, duration: 900, ease: 'Sine.easeInOut' });
    const text = byDeath
      ? (lava ? 'Первая потеря — лава пошла вверх!' : 'Первая потеря — вода пошла вверх!')
      : (lava ? 'Лава поднимается!' : 'Вода поднимается!');
    this.fx.banner(text, lava ? '#ffb37a' : '#9fd8ff', byDeath ? 1800 : 1300, 'splash');
    this.rig.shake(260, 0.004);
  },
};
