import { STORY_BY_ID } from '../../campaign/story.js';
/**
 * Всё, на что тратятся монеты: магазин (вкладка «Скины»), скины поштучно,
 * украшения и заморозка серии, промокод, покупка и открытие коробки.
 *
 * Скин можно купить и за звёзды (_skinOffer → _buySkinStars, только в
 * Telegram): счёт выписывает сервер (POST /api/shop/buy, server/shop.mjs),
 * выдаёт — бот после оплаты; платные коробки за звёзды не продаются.
 *
 * Экспорт: ShopPart — методы для MenuScene.prototype (через src/core/mixin.js).
 * Зовут: вкладка «Скины» (showShop), плашка монет на главном, тап по бойцу
 * и коробке на главном (showSkins), «Путь новичка», возврат из боя по
 * «Что дальше» (returnTo skins), тесты (showShop, _buySkin, _openBox).
 *
 * Подводные камни:
 *   - Что выпадет из коробки, решает openSkinBox() сразу; _openBox только
 *     показывает. Перерисовка раздела посреди шоу (поворот) его обрывает,
 *     но скин уже в коллекции.
 *   - fromShop: Украшения открыты из магазина — «назад» ведёт туда; у Скинов
 *     внизу вкладки (в магазин — вкладка «Скины»).
 *   - showSkins/showShop перерисовываются после каждой примерки и покупки;
 *     trackStep('shop_open') при этом уходит повторно (сервер считает шаги
 *     воронки по разным игрокам, так что отчёт это не портит).
 *   - Текстуры 'fx-dot', 'fx-star', 'fx-rays' строит _fxTextures
 *     ('fx-dot' умеет строить и ui/Fx.js — ключ общий).
 */
import { UI, font, ensureButton } from '../../ui/theme.js';
import { trackStep, redeemPromo, fetchShop, skinInvoice, loggedIn, ApiError } from '../../net/server.js';
import { askText } from '../../ui/Overlay.js';
import { haptic, inTelegram, openInvoice } from '../../platform/telegram.js';
import { sfx } from '../../audio/Sfx.js';
import { SKINS, SKIN_BY_ID, BOX_SKINS, RARITY, RARITY_ORDER, skinPrice } from '../../core/skins.js';
import { CHAPTERS } from '../../campaign/ascent.js';
import { skinState, equipSkin, openSkinBox, buySkin, applyServerOwned } from '../../platform/skins.js';
import { BOX_PRICE, FREEZE_PRICE, FREEZE_MAX } from '../../core/daily.js';
import { dailyState, buyBox, buyStreakFreeze } from '../../platform/daily.js';
import { COSMETICS, KINDS, KIND_NAMES } from '../../core/cosmetics.js';
import { cosState, buyCosmetic, equipCosmetic } from '../../platform/cosmetics.js';
import { fitScale } from '../../core/assets.js';
import { notePromo } from '../../platform/achievements.js';

/**
 * Покупка скина за звёзды в карточке скина. Выключена решением владельца
 * (09.12): кнопки нет, код и серверная продажа (/api/shop/buy) остаются —
 * включить обратно значит поставить true.
 */
const STARS_SKINS = false;

export class ShopPart {
  /**
   * Монеты на главном — кнопка магазина: плашка с монетой, числом и
   * зелёным «+», как в любой игре. right — правый край, y — середина.
   * @returns {number} ширина плашки
   */
  _coinShopLink(right, y) {
    // Ширина — по числу монет
    const digits = String(dailyState().coins).length;
    const w = 112 + digits * 19, h = 62, x = right - w / 2;
    this.items.push(this._plate(x, y, w, h, 0xffc247));
    const coin = this._coinBadge(right - 58, y, true);
    const plus = this.add.circle(right - 28, y, 20, 0x5ad13a).setStrokeStyle(3, 0x1d4d0e);
    const sign = this.add.text(right - 28, y - 1, '+', font(this.fz(34), 900, '#ffffff')).setOrigin(0.5).setStroke('#1d4d0e', 5);
    this.tweens.add({ targets: [plus, sign], scale: 1.12, duration: 600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.items.push(plus, sign);
    const zone = this.add.zone(x, y, w, h).setInteractive({ useHandCursor: true });
    zone.on('pointerdown', () => { haptic('tap'); coin.icon.setScale(0.8); });
    zone.on('pointerout', () => coin.icon.setScale(0.9));
    zone.on('pointerup', () => { coin.icon.setScale(0.9); if (!this._dragging) this.showShop(); });
    this.items.push(zone);
    this.buttons['coins-shop'] = { x, y: y + this.oy, w, h, enabled: true };
    return w;
  }

  /**
   * Магазин: всё, на что тратятся монеты, в одном месте. Сверху кошелёк,
   * главная витрина — коробка-сюрприз (светится и покачивается, рядом шансы),
   * ниже — скины поштучно, украшения и промокод. Купил коробку — она
   * открывается сразу, без перехода в другой раздел.
   */
  showShop() {
    this.section = this.showShop;
    this.fromShop = true;
    this._clear();
    trackStep('shop_open');
    this._fxTextures();
    const W = this.W;
    const wide = !this.portrait;
    const st = skinState();
    const coins = dailyState().coins;
    const full = BOX_SKINS.every((s) => st.owned.includes(s.id));
    this._title('Магазин', 'монеты — за бои и задания');

    // Кошелёк
    const wy = 160;
    const n = this.add.text(W / 2 + 26, wy, `${coins}`, font(this.fz(46), 900, '#ffe27a')).setOrigin(0.5).setStroke('#5a2a08', 6);
    const ic = this.add.image(n.x - n.width / 2 - 30, wy, this._coinTexture()).setScale(1.3);
    this.items.push(n, ic);

    // Витрина: коробка-сюрприз
    const cardW = Math.min(W - 40, 560);
    const cx = wide ? Math.max(cardW / 2 + 30, W * 0.3) : W / 2;
    const cardTop = wide ? 212 : 216;
    const cardH = 440;
    const card = this.add.graphics();
    card.fillStyle(0x1c1440, 0.92).fillRoundedRect(cx - cardW / 2, cardTop, cardW, cardH, 28);
    card.lineStyle(4, 0xffc247, 0.85).strokeRoundedRect(cx - cardW / 2, cardTop, cardW, cardH, 28);
    this.items.push(card);
    const by = cardTop + 130;
    const rays = this.add.image(cx, by, 'fx-rays').setTint(0xffc247).setAlpha(0.32).setScale(0.85);
    this.tweens.add({ targets: rays, angle: 360, duration: 12000, repeat: -1 });
    const glow = this.add.circle(cx, by, 80, 0xffc247, 0.22);
    this.tweens.add({ targets: glow, scale: 1.2, alpha: 0.1, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    this.items.push(rays, glow);
    if (this.textures.exists(this.boxKey)) {
      const box = this.add.image(cx, by, this.boxKey).setScale(fitScale(this, this.boxKey, 150));
      this.tweens.add({ targets: box, y: by - 10, angle: { from: -4, to: 4 }, duration: 1100, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      box.setInteractive({ useHandCursor: true }).on('pointerup', () => {
        if (this._dragging) return;
        // Картинка только открывает уже купленное: монеты списывает лишь кнопка с ценой
        if (st.boxes > 0) this._openBox(() => this.showShop());
      });
      this.items.push(box);
      if (st.boxes > 0) {
        this.items.push(this.add.text(cx + 70, by - 70, `×${st.boxes}`, font(this.fz(28), 900, '#1a1408'))
          .setOrigin(0.5).setPadding(10, 2, 10, 2).setBackgroundColor('#ffe27a'));
      }
    }
    this.items.push(this.add.text(cx, cardTop + 236, 'Коробка-сюрприз', font(this.fz(32), 900, '#ffffff'))
      .setOrigin(0.5).setStroke('#140a20', 6));
    // Шансы — цветом редкости, в строку
    const parts = RARITY_ORDER.map((k) => this.add.text(0, 0, `${RARITY[k].name} ${RARITY[k].odds}%`, font(this.fz(17), 800, RARITY[k].color)));
    // Не влезли в строку крупным кеглем — двумя строками по две
    const gap = 14;
    const width = (list) => list.reduce((a, t) => a + t.width, 0) + gap * (list.length - 1);
    const lines = width(parts) > cardW - 30 ? [parts.slice(0, 2), parts.slice(2)] : [parts];
    lines.forEach((line, i) => {
      let px = cx - width(line) / 2;
      const ly = cardTop + (lines.length > 1 ? 276 + i * 36 : 290);
      for (const t of line) { t.setPosition(px, ly).setOrigin(0, 0.5); px += t.width + gap; this.items.push(t); }
    });
    const bw = cardW - 60;
    if (st.boxes > 0) {
      this._button('shop-open', cx, cardTop + 382, `Открыть коробку${st.boxes > 1 ? ` · ×${st.boxes}` : ''}`, '',
        () => this._openBox(() => this.showShop()), { w: bw, h: 76, variant: 'primary', titleSize: 27 });
    } else {
      const can = coins >= BOX_PRICE && !full;
      this._button('shop-box', cx, cardTop + 382, `Купить · ${BOX_PRICE} 🪙`,
        full ? 'все скины уже собраны' : can ? 'повтор — монеты назад' : `не хватает ${BOX_PRICE - coins}`,
        () => this._buyBox(), { w: bw, h: 76, variant: 'primary', titleSize: 27, hintSize: 15, enabled: can });
    }

    // Остальное: скины поштучно, украшения, промокод
    const lx = wide ? Math.min(W - 250, W * 0.72) : W / 2;
    const lw = wide ? Math.min(420, W - cx - cardW / 2 - 60) : cardW;
    let y = wide ? 250 : cardTop + cardH + 66;
    const row = (key, title, hint, onTap, variant) => {
      this._button(key, lx, y, title, hint, onTap, { w: lw, h: 90, titleSize: 25, hintSize: 16, variant });
      y += 106;
    };
    row('shop-skins', 'Скины', `собрано ${st.owned.length} из ${SKINS.length}`, () => this.showSkins());
    row('shop-cosmetics', 'Украшения', 'трос, след, надгробие', () => this.showCosmetics());
    row('shop-promo', '🎟 Промокод', 'подарок от друга', () => this._askPromo());
    this._tabs('skins');
    this._scrollable(y + 20);
  }

  /**
   * Украшения за монеты: по ряду на трос, след и надгробие. Купленное —
   * тап, и надето; некупленное — цена, тап — купить и надеть. Внизу —
   * заморозка серии.
   */
  showCosmetics() {
    this.section = this.showCosmetics;
    this._clear();
    this._title('Украшения', 'на бой не влияют · соперник видит их тоже');
    const W = this.W, cx = W / 2;
    this._coinBadge(W - 40, 72, true);
    const st = cosState();
    const coins = dailyState().coins;
    let y = 176;
    const rowH = this.portrait ? 92 : 70;
    for (const kind of KINDS) {
      this.items.push(this.add.text(cx, y, KIND_NAMES[kind], font(this.fz(this.fs(15)), 800, UI.accent)).setOrigin(0.5, 0));
      y += 34;
      const list = COSMETICS[kind];
      const cols = this.portrait ? 3 : list.length;
      const bw = Math.min(200, (W - 48 - (cols - 1) * 10) / cols), bh = rowH - 10;
      list.forEach((it, i) => {
        const x = cx + ((i % cols) - (cols - 1) / 2) * (bw + 10);
        const yy = y + Math.floor(i / cols) * rowH + bh / 2;
        const own = st.owned[kind].includes(it.id);
        const on = st.equipped[kind] === it.id;
        const key = `cos-${kind}-${it.id}`;
        this._button(key, x, yy, it.name, on ? 'надето' : own ? 'надеть' : `${it.price} монет`, () => {
          if (own) { equipCosmetic(kind, it.id); haptic('select'); this.showCosmetics(); return; }
          const res = buyCosmetic(kind, it.id);
          if (res === 'ok') { haptic('win'); sfx.play('pickup'); this.showCosmetics(); this._toast(`«${it.name}» куплено и надето`, { color: '#8ef0a0' }); return; }
          haptic('warn'); this._toast('не хватает монет');
        }, {
          w: bw, h: bh, titleSize: this.portrait ? 21 : 18, hintSize: 15,
          variant: on ? 'active' : 'normal', enabled: own || coins >= it.price,
        });
        // Не по карману: бледные плашка и цена, название — ярким, его читают
        if (!own && coins < it.price) this._brightTitle(key);
        // Образец цвета у троса и следа
        if (it.color || it.rainbow) {
          const c = it.rainbow ? 0xff7ad9 : it.color;
          this.items.push(this.add.rectangle(x - bw / 2 + 12, yy, 8, bh - 22, c).setOrigin(0.5).setDepth(1));
        }
      });
      y += Math.ceil(list.length / cols) * rowH + 12;
    }
    // Заморозка серии
    const d = dailyState();
    const full = (d.freezes ?? 0) >= FREEZE_MAX;
    this._button('freeze', cx, y + 40, `Заморозка серии · ${FREEZE_PRICE}`,
      `в запасе ${d.freezes ?? 0} из ${FREEZE_MAX} · спасает серию, если пропустил день · одна бесплатно в неделю`, () => {
        if (buyStreakFreeze()) { haptic('win'); sfx.play('pickup'); this.showCosmetics(); this._toast('заморозка в запасе', { color: '#8fe3ff' }); return; }
        haptic('warn'); this._toast(full ? 'запас полон' : 'не хватает монет');
      }, { w: Math.min(W - 48, 620), h: 84, titleSize: 24, hintSize: 14, enabled: !full && d.coins >= FREEZE_PRICE });
    if (!full && d.coins < FREEZE_PRICE) this._brightTitle('freeze');
    // Украшения — вкладка рядом со скинами: туда и обратно одной кнопкой
    this._button('to-skins', 92, 80, 'Скины', '', () => this.showSkins(), { w: 150, h: 52, titleSize: 20 });
    this._back(() => (this.fromShop ? this.showShop() : this.showRoot()));
  }

  /**
   * Недоступная кнопка (не хватает монет) бледнеет целиком (alpha 0.45) —
   * название товара на ней возвращаем ярким, бледными остаются плашка и цена.
   */
  _brightTitle(key) {
    this.buttonTexts[key]?.title.setAlpha(1).setColor(UI.text);
  }

  /** Купить коробку и сразу открыть; назад — в раздел, откуда покупали. */
  _buyBox() {
    const from = this.section ?? this.showSkins;
    const back = () => from.call(this);
    const res = buyBox();
    if (res === 'ok') {
      haptic('win');
      sfx.play('pickup');
      this._openBox(back);
      return;
    }
    haptic('warn');
    this._toast(res === 'full' ? 'все скины уже собраны' : 'не хватает монет', { size: 24, stroke: true });
  }

  /**
   * Скины бойца: что надето, что собрано, что ещё закрыто, и коробки.
   * Закрытые показаны тёмным силуэтом — видно, что там кто-то есть, но не
   * кто именно: открытие коробки остаётся сюрпризом.
   */
  showSkins() {
    // Перерисовка того же раздела (надел скин, закрыл окно) — место прокрутки
    // сохраняем, а не прыгаем наверх
    const keep = this.section === this.showSkins ? this.scrollY : 0;
    this.section = this.showSkins;
    this._clear();
    const st = skinState();
    this._title('Скины', `собрано ${st.owned.length} из ${SKINS.length}`);
    const W = this.W, cx = W / 2;

    // Промокод — в шапке: низ раздела на телефоне за краем экрана
    this._button('promo', W - 92, 80, '🎟 Код', '', () => this._askPromo(), { w: 150, h: 56, titleSize: 24 });
    this._button('to-cosmetics', 112, 80, 'Украшения', '', () => this.showCosmetics(), { w: 190, h: 56, titleSize: 24 });

    // --- коробки ---
    const full = BOX_SKINS.every((s) => st.owned.includes(s.id));
    const coins = dailyState().coins;
    const boxY = 186;
    if (this.textures.exists(this.boxKey)) {
      this.items.push(this.add.image(cx - 190, boxY, this.boxKey)
        .setScale(fitScale(this, this.boxKey, 72)).setAlpha(st.boxes > 0 ? 1 : 0.4));
    }
    this.items.push(this.add.text(cx - 140, boxY - 24, `Коробок: ${st.boxes}`, font(this.fz(24), 800)).setOrigin(0, 0));
    this.items.push(this.add.text(cx - 140, boxY + 8, `монет: ${coins}`,
      font(this.fz(17), 700, UI.accent)).setOrigin(0, 0));
    if (st.boxes > 0) {
      this._button('open-box', cx + 190, boxY, 'Открыть', '', () => this._openBox(),
        { w: 170, h: 64, variant: 'primary', titleSize: 24 });
    } else {
      this._button('buy-box', cx + 190, boxY, `Коробка · ${BOX_PRICE}`, '', () => this._buyBox(),
        { w: 190, h: 64, enabled: coins >= BOX_PRICE && !full, titleSize: 21 });
    }
    // Шансы коробки — в «Магазине» (витрина коробки); здесь одной строкой
    this.items.push(this.add.text(cx, boxY + 52, 'повтор — монеты назад',
      font(this.fz(15), 700, UI.textDim)).setOrigin(0.5, 0));

    // --- сетка скинов ---
    const cols = this.portrait ? 4 : 8;
    const cw = Math.min(170, Math.floor((W - 40) / cols));
    const ch = cw + 34;
    const x0 = cx - (cols * cw) / 2 + cw / 2;
    const y0 = 300 + ch / 2;
    SKINS.forEach((skin, i) => {
      const x = x0 + (i % cols) * cw, y = y0 + Math.floor(i / cols) * (ch + 10);
      const owned = st.owned.includes(skin.id);
      const on = st.equipped === skin.id;
      const key = `menu-skin-${cw - 10}x${ch}-${on ? 'active' : 'normal'}`;
      ensureButton(this, key, cw - 10, ch, on ? 'active' : 'normal');
      const plate = this.add.image(x, y, key).setAlpha(owned ? 1 : 0.6);
      this.items.push(plate);
      const sheet = this._skinSheet(skin.id);
      const face = this.add.sprite(x, y + cw * 0.22, sheet, 0).setOrigin(0.5, 0.92)
        .setScale((cw - 30) / 100).setFlipX(true);
      if (owned) face.play(`${sheet}_idle`);
      else face.setTintFill(0x10141f).setAlpha(0.85);
      this.items.push(face);
      const rar = RARITY[skin.rarity] ?? RARITY.common;
      // Закрытый: цена в монетах цветом редкости; тап — окно покупки
      const chapter = skin.chapter && CHAPTERS.find((c) => c.id === skin.chapter);
      const mission = skin.storyMission && STORY_BY_ID[skin.storyMission];
      // Подпись ячейки — коротко: «за главу …» целиком в узкую ячейку не
      // влезала крупным кеглем; что за глава — скажет тап
      this.items.push(this._fit(this.add.text(x, y + ch / 2 - 18,
        owned ? (on ? 'надет' : skin.name) : chapter ? `🏔 ${chapter.title}` : mission ? 'За босса' : skin.promo ? '🎟 код' : `${skinPrice(skin.id)} 🪙`,
        font(this.fz(17), 800, on ? '#2a1c06' : rar.color)).setOrigin(0.5), cw - 20));
      plate.setInteractive({ useHandCursor: true });
      if (owned) plate.on('pointerup', () => { if (this._dragging) return; haptic('select'); equipSkin(skin.id); this.showSkins(); });
      else if (chapter) {
        plate.on('pointerup', () => {
          if (this._dragging) return;
          haptic('select');
          this._toast(`Пройди главу «${chapter.title}» в «Подъёме» — скин твой`, { color: '#ffd166', hold: 2200 });
        });
      } else if (mission) {
        plate.on('pointerup', () => {
          if (this._dragging) return;
          this._toast(`Победи босса в бою «${mission.title}» кампании`, { color: '#ffd166', hold: 2500 });
        });
      } else if (skin.promo) {
        // Только по промокоду — тап открывает ввод кода
        plate.on('pointerup', () => { if (this._dragging) return; haptic('select'); this._askPromo(); });
      } else plate.on('pointerup', () => { if (this._dragging) return; haptic('select'); this._skinOffer(skin); });
      this.buttons[`skin-${skin.id}`] = { x, y: y + this.oy, w: cw - 10, h: ch, enabled: true };
    });

    // --- магазин: коробка за монеты ---
    const rows = Math.ceil(SKINS.length / cols);
    const sy = y0 + rows * (ch + 10) - ch / 2 + 26;
    this.items.push(this.add.text(cx, sy, 'Магазин', font(this.fz(26), 800, UI.accent)).setOrigin(0.5, 0));
    trackStep('shop_open');
    this._button('shop-box', cx, sy + 92, `Коробка-сюрприз · ${BOX_PRICE} 🪙`,
      full ? 'все скины уже собраны' : coins >= BOX_PRICE ? 'случайный скин по шансам выше' : `не хватает ${BOX_PRICE - coins}`,
      () => this._buyBox(), { w: Math.min(W - 48, 520), h: 88, titleSize: 24, hintSize: 16, enabled: coins >= BOX_PRICE && !full });
    this.items.push(this.add.text(cx, sy + 148,
      'монеты — за бои, задания дня, серию дней и первое прохождение кампании',
      font(this.fz(16), 700, UI.textDim)).setOrigin(0.5, 0).setAlign('center').setWordWrapWidth(W - 48));
    // Ниже экрана на телефоне — крутится пальцем. Внизу вкладки: в магазин
    // — вкладка «Скины», на главный — «Играть»
    this._tabs('skins');
    this._scrollable(sy + 210);
    this._setScroll(keep);
  }

  /** Ввести промокод: сервер проверяет, подарок сразу в коробки и кошелёк. */
  _askPromo() {
    let got = null;
    askText({
      title: 'Промокод', label: 'Код',
      maxLength: 32, upper: true, okText: 'Активировать',
      note: 'Один код — один раз на игрока.',
      validate: async (v) => {
        if (!/^[A-Z0-9_-]{3,32}$/.test(v)) return 'код — от 3 до 32 букв и цифр';
        try { got = await redeemPromo(v); return null; } catch (e) { return e.message || 'не вышло'; }
      },
    }).then(() => {
      if (!got) return;
      if (got.owned) applyServerOwned(got.owned);
      // Скин по коду — сразу надеть: ради него код и вводили
      const skin = got.skin && SKIN_BY_ID[got.skin];
      if (skin && skinState().owned.includes(skin.id)) equipSkin(skin.id);
      notePromo();
      haptic('win');
      (this.section === this.showShop ? this.showShop : this.showSkins).call(this);
      const parts = [got.boxes && `коробок: ${got.boxes}`, got.coins && `монет: ${got.coins}`,
        skin && `скин «${skin.name}»`].filter(Boolean).join(' · ');
      const t = this.add.text(this.W / 2, 120, `🎁 ${parts}`, font(this.fz(30), 800, UI.accent)).setOrigin(0.5).setScale(0.4);
      this.items.push(t);
      this.tweens.add({ targets: t, scale: 1, duration: 300, ease: 'Back.easeOut' });
      this.tweens.add({ targets: t, alpha: 0, delay: 2200, duration: 500 });
    });
  }

  /**
   * Окно покупки закрытого скина: кто это, какой редкости, сколько стоит.
   * Прямая покупка — скин виден целиком (живой, моргает): покупают того,
   * кого видят. Силуэт-сюрприз остаётся у коробки и в сетке скинов.
   * Под ценой в монетах — «или N⭐ сейчас» (только в Telegram и со входом:
   * звёзды платятся через бота). Цена в звёздах — с сервера (GET /api/shop
   * skinStars, одна на все скины); пока ответа нет — кнопки звёзд нет.
   */
  _skinOffer(skin) {
    this.scrollMax = 0;          // окно поверх — раздел под ним не крутится
    const W = this.W, H = this.H, cx = W / 2, cy = this.topY(H * 0.45);
    const price = skinPrice(skin.id);
    const coins = dailyState().coins;
    const rar = RARITY[skin.rarity] ?? RARITY.common;
    // Тап мимо окна — закрыть (раздел рисуется заново)
    const { add, shade } = this._modal(50, 0.8);
    shade.on('pointerup', () => this.showSkins());
    const sheet = this._skinSheet(skin.id);
    // Ореол цвета редкости и сам скин — живой
    add(this.add.circle(cx, cy - 110, 120, Phaser.Display.Color.HexStringToColor(rar.color).color, 0.16));
    const face = add(this.add.sprite(cx, cy - 20, sheet, 0).setOrigin(0.5, 0.92).setScale(2.2).setFlipX(true));
    if (this.anims.exists(`${sheet}_idle`)) face.play(`${sheet}_idle`);
    add(this.add.text(cx, cy - 250, skin.name, font(this.fz(40), 800, UI.text)).setOrigin(0.5));
    add(this.add.text(cx, cy - 205, rar.name, font(this.fz(24), 800, rar.color)).setOrigin(0.5));
    add(this.add.text(cx, cy + 30, `у тебя ${coins} 🪙`, font(this.fz(20), 700, UI.textDim)).setOrigin(0.5));
    this._button('skin-buy', cx, cy + 110, `Купить · ${price} 🪙`, coins >= price ? '' : `не хватает ${price - coins}`,
      () => this._buySkin(skin), { w: 320, h: 84, variant: 'primary', titleSize: 26, hintSize: 16, enabled: coins >= price, depth: 50 });
    // Звёзды — только в Telegram и со входом; цена — с сервера
    const starsOk = STARS_SKINS && inTelegram() && loggedIn();
    const cancelY = starsOk ? cy + 300 : cy + 210;
    this._button('skin-cancel', cx, cancelY, 'Отмена', '', () => this.showSkins(), { w: 220, h: 64, titleSize: 22, depth: 50 });
    if (!starsOk) return;
    const draw = (info) => {
      if (!shade.active || !info?.stars || !info.skinStars) return;
      this._button('skin-stars', cx, cy + 204, `или ${info.skinStars} ⭐ сейчас`, '',
        () => this._buySkinStars(skin), { w: 320, h: 72, titleSize: 24, depth: 50 });
    };
    if (this._shopInfo) draw(this._shopInfo);
    else fetchShop().then((info) => { this._shopInfo = info; draw(info); }).catch(() => {});
  }

  /** Купить закрытый скин за монеты: он сразу надет; не хватило — назад к скинам. */
  _buySkin(skin) {
    trackStep('buy_click');
    const res = buySkin(skin.id);
    if (res !== 'ok') { haptic('warn'); this.showSkins(); return; }
    haptic('win');
    sfx.play('pickup');
    this.showSkins();
    this._toast(`«${skin.name}» твой и уже надет`, { color: '#8ef0a0', hold: 1600 });
  }

  /**
   * Купить скин за звёзды: счёт от сервера, оплата родным окном Telegram.
   * Скин выдаёт сервер, когда бот получит successful_payment, — это может
   * прийти на секунду позже «paid» в окне, поэтому спрашиваем магазин
   * несколько раз. Не дождались — скин придёт при следующем входе
   * (applyServerOwned), звёзды не теряются.
   */
  async _buySkinStars(skin) {
    if (this._starsBusy) return;
    this._starsBusy = true;
    trackStep('buy_click');
    haptic('tap');
    const back = () => { if (this.section === this.showSkins) this.showSkins(); };
    try {
      let status;
      try {
        status = await openInvoice(await skinInvoice(skin.id));
      } catch (e) {
        haptic('warn');
        // Уже куплен (409) — значит, просто не дошёл до этого телефона: забрать
        if (e instanceof ApiError && e.status === 409) {
          const info = await fetchShop();
          if (info?.owned) applyServerOwned(info.owned);
        }
        back();
        this._toast(e instanceof ApiError && e.message ? e.message : 'оплата недоступна', { hold: 2200 });
        return;
      }
      if (status !== 'paid' && status !== 'pending') {
        if (status === 'failed') { haptic('warn'); this._toast('оплата не прошла', { hold: 2000 }); }
        return;
      }
      haptic('win');
      for (let i = 0; i < 8; i++) {
        const info = await fetchShop();
        if (info?.owned?.skins?.includes(skin.id)) {
          applyServerOwned(info.owned);
          if (skinState().owned.includes(skin.id)) equipSkin(skin.id);
          sfx.play('pickup');
          back();
          this._toast(`«${skin.name}» твой и уже надет`, { color: '#8ef0a0', hold: 1800 });
          return;
        }
        await new Promise((ok) => setTimeout(ok, 1500));
      }
      back();
      this._toast('Оплата прошла — скин появится через минуту', { color: '#ffd166', hold: 2600 });
    } finally {
      this._starsBusy = false;
    }
  }

  /**
   * Открытие коробки — маленькое шоу. Что выпадет, решается сразу
   * (openSkinBox), анимация только показывает. Коробка трясётся всё сильнее и
   * светится, перебирая цвета редкостей, пока не остановится на выпавшей:
   * чем реже скин, тем дольше перебор. Потом вспышка цвета редкости,
   * вращающиеся лучи, конфетти, скин выпрыгивает с прыжком, крупная
   * надпись редкости. Легендарный — золотой дождь и тряска экрана;
   * повтор — россыпь монет. back — куда по «Дальше»/«Потом»/«Надеть».
   */
  _openBox(back = () => this.showSkins()) {
    const res = openSkinBox();
    if (!res.skin) { back(); return; }
    const skin = SKIN_BY_ID[res.skin];
    this.scrollMax = 0;          // окно поверх — раздел под ним не крутится
    const W = this.W, H = this.H, cx = W / 2;
    // В альбомной экран низкий: всё окно чуть плотнее
    const zoom = Math.min(1, (H - 120) / 680);
    const cy = this.topY(H * (this.portrait ? 0.42 : 0.47));
    const hex = (c) => parseInt(String(c).slice(1), 16);
    const rank = Math.max(0, RARITY_ORDER.indexOf(skin.rarity));
    const rar = RARITY[skin.rarity] ?? RARITY.common;
    const color = hex(rar.color);
    this._fxTextures();

    // Затемнение ловит касания: под ним ничего нажать нельзя
    const { add, shade } = this._modal(50, 0.86);
    // Лучи за коробкой: медленно вращаются, пока белые
    const rays = add(this.add.image(cx, cy, 'fx-rays').setAlpha(0.18).setScale(1.6));
    this.tweens.add({ targets: rays, angle: 360, duration: 9000, repeat: -1 });
    // Свечение — перебирает цвета редкостей
    const glow = add(this.add.circle(cx, cy, 120, hex(RARITY.common.color), 0.35));
    this.tweens.add({ targets: glow, scale: 1.25, alpha: 0.15, duration: 260, yoyo: true, repeat: -1 });
    const box = add(this.add.image(cx, cy, this.boxKey).setScale(fitScale(this, this.boxKey, 190)));
    const base = box.scale;
    haptic('tap');
    sfx.play('crateDrop');

    // Нарастание: тряска сильнее, коробка разбухает, цвет ступенькой вверх
    const steps = 3 + rank * 2;
    const stepMs = 260;
    const timers = [];
    for (let i = 0; i < steps; i++) {
      timers.push(this.time.delayedCall(i * stepMs, () => {
        if (!box.active) return;
        const lvl = Math.min(rank, Math.floor((i / (steps - 1)) * (rank + 0.999)));
        const c = hex(RARITY[RARITY_ORDER[lvl]].color);
        glow.setFillStyle(c, 0.4);
        rays.setTint(c);
        const amp = 5 + i * 2.2;
        this.tweens.add({ targets: box, angle: { from: -amp, to: amp }, duration: 60, yoyo: true, repeat: 1 });
        box.setScale(base * (1 + i * 0.035));
        haptic('select');
        if (i === steps - 1) sfx.play('tick');
      }));
    }

    const reveal = () => {
      if (!box.active) return;
      for (const t of timers) t.remove(false);
      box.destroy();
      haptic('win');
      sfx.play('chest');
      sfx.play('explosion', { radius: 24 + rank * 14 });
      this.uiCam.shake(180 + rank * 120, 0.004 + rank * 0.003);
      glow.setFillStyle(color, 0.45);
      rays.setTint(color);
      this.tweens.add({ targets: rays, alpha: 0.3 + rank * 0.1, scale: 2.4, duration: 400, ease: 'Cubic.easeOut' });

      // Вспышка цвета редкости и белая середина
      const flash = add(this.add.circle(cx, cy, 40, color, 0.9));
      // scale, не radius: сеттер радиуса бросает на уничтоженном круге
      this.tweens.add({ targets: flash, scale: 13, alpha: 0, duration: 600, ease: 'Cubic.easeOut' });
      const core = add(this.add.circle(cx, cy, 30, 0xffffff, 1));
      this.tweens.add({ targets: core, scale: 7.3, alpha: 0, duration: 380, ease: 'Cubic.easeOut' });
      const ring = add(this.add.circle(cx, cy, 60).setStrokeStyle(10, color, 1));
      this.tweens.add({ targets: ring, scale: 6, alpha: 0, duration: 700, ease: 'Cubic.easeOut' });

      // Конфетти: цвет редкости, белый и золото — и звёздочки
      const palette = [color, 0xffffff, 0xffd166, color, 0xff8ad4, 0x8ef0a0];
      const em = add(this.add.particles(cx, cy, 'fx-dot', {
        speed: { min: 200, max: 640 }, angle: { min: 0, max: 360 }, gravityY: 560,
        lifespan: { min: 1000, max: 1900 }, scale: { start: 1.5, end: 0.3 }, rotate: { min: 0, max: 360 },
        tint: palette, emitting: false,
      }), 52);
      em.explode(70 + rank * 40);
      const stars = add(this.add.particles(cx, cy, 'fx-star', {
        speed: { min: 80, max: 300 }, angle: { min: 0, max: 360 }, lifespan: { min: 700, max: 1300 },
        scale: { start: 1.1, end: 0 }, rotate: { start: 0, end: 360 }, tint: [color, 0xffffff], emitting: false,
      }), 52);
      stars.explode(18 + rank * 10);
      // Легендарный — золотой дождь сверху ещё полторы секунды
      if (rank >= 3) {
        const rain = add(this.add.particles(0, this.topY(-20), 'fx-star', {
          x: { min: 0, max: W }, speedY: { min: 220, max: 420 }, speedX: { min: -40, max: 40 },
          lifespan: 2400, scale: { start: 0.9, end: 0.4 }, rotate: { start: 0, end: 540 },
          tint: [0xffd166, 0xffb347, 0xffffff], frequency: 30, quantity: 2,
        }), 52);
        this.time.delayedCall(1600, () => rain.active && rain.stop());
      }

      // Скин выпрыгивает и подпрыгивает
      const sheet = this._skinSheet(skin.id);
      const hero = add(this.add.sprite(cx, cy + 70 * zoom, sheet, 0).setOrigin(0.5, 0.92).setScale(0.2).setFlipX(true), 53);
      hero.play(`${sheet}_win`);
      this.tweens.add({ targets: hero, scale: 3 * zoom, duration: 560, ease: 'Back.easeOut' });
      this.tweens.add({ targets: hero, y: cy + 50 * zoom, duration: 360, delay: 600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });

      // Редкость — крупно, с ударом; ниже имя
      const tag = res.dup ? 'ПОВТОР' : `${rar.name.toUpperCase()}!`;
      const head = add(this.add.text(cx, cy - 280 * zoom, tag, font(rank >= 2 ? 54 : 46, 900, rar.color))
        .setOrigin(0.5).setStroke('#140a20', 10).setShadow(0, 6, '#000000', 12, true, true).setScale(2.4).setAlpha(0), 54);
      this.tweens.add({ targets: head, scale: 1, alpha: 1, duration: 360, ease: 'Back.easeOut' });
      this.tweens.add({ targets: head, scale: 1.08, duration: 520, delay: 400, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      const name = add(this.add.text(cx, cy + 130 * zoom, skin.name, font(this.fz(50), 900, '#ffffff'))
        .setOrigin(0.5).setStroke('#140a20', 8).setScale(0.3), 54);
      this.tweens.add({ targets: name, scale: 1, duration: 420, delay: 180, ease: 'Back.easeOut' });
      add(this.add.text(cx, cy + 180 * zoom, res.dup ? `уже есть — +${res.refund} монет назад` : 'новый скин в коллекции',
        font(this.fz(22), 800, res.dup ? '#ffe27a' : '#cfe8ff')).setOrigin(0.5).setStroke('#140a20', 6), 54);

      // Повтор — монеты сыплются вверх
      if (res.dup) {
        const coins = add(this.add.particles(cx, cy + 40, this._coinTexture(), {
          speed: { min: 260, max: 520 }, angle: { min: 230, max: 310 }, gravityY: 700,
          lifespan: 1400, scale: { start: 0.8, end: 0.5 }, emitting: false,
        }), 52);
        coins.explode(18);
        sfx.play('pickup');
      }

      const btn = (key, dx, label, variant, onTap) => {
        this._button(key, cx + dx, cy + 260 * zoom, label, '', onTap, { w: 250, h: 78, variant, titleSize: 26, depth: 56 });
      };
      this.time.delayedCall(450, () => {
        if (!shade.active) return;
        if (res.dup) btn('skin-later', 0, 'Дальше', 'primary', back);
        else {
          btn('skin-wear', -140, 'Надеть', 'primary', () => { equipSkin(skin.id); back(); });
          btn('skin-later', 140, 'Потом', 'normal', back);
        }
      });
    };
    // Тап по экрану — сразу к раскрытию: на медленном телефоне нарастание
    // тянется дольше, а ждать его никто не обязан
    shade.on('pointerup', () => { if (box.active) reveal(); });
    timers.push(this.time.delayedCall(steps * stepMs + 120, reveal));
  }

  /** Текстуры эффектов меню: точка конфетти, звёздочка, лучи. */
  _fxTextures() {
    if (!this.textures.exists('fx-dot')) {
      const tex = this.textures.createCanvas('fx-dot', 12, 12);
      const c = tex.getContext();
      c.fillStyle = '#ffffff';
      c.beginPath(); c.arc(6, 6, 5.5, 0, Math.PI * 2); c.fill();
      tex.refresh();
    }
    if (!this.textures.exists('fx-star')) {
      const tex = this.textures.createCanvas('fx-star', 28, 28);
      const c = tex.getContext();
      c.fillStyle = '#ffffff';
      c.beginPath();
      for (let k = 0; k < 10; k++) {
        const r = k % 2 ? 5 : 13, a = -Math.PI / 2 + (k * Math.PI) / 5;
        c.lineTo(14 + Math.cos(a) * r, 14 + Math.sin(a) * r);
      }
      c.closePath(); c.fill();
      tex.refresh();
    }
    if (!this.textures.exists('fx-rays')) {
      const S = 512, tex = this.textures.createCanvas('fx-rays', S, S);
      const c = tex.getContext();
      const g = c.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2, w = Math.PI / 22;
        c.beginPath(); c.moveTo(S / 2, S / 2);
        c.arc(S / 2, S / 2, S / 2, a - w, a + w);
        c.closePath(); c.fill();
      }
      tex.refresh();
    }
  }
}
