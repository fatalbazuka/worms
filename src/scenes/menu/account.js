/**
 * Окна поверх меню и настройки: профиль (вкладка «Профиль» — DOM-окно
 * ui/AccountDialog.js с настройками главной — «Расширенный интерфейс»,
 * прицела, языка и управления), турниры
 * (ui/Tournaments.js) и экран выбора прицела.
 *
 * Экспорт: AccountPart — методы для MenuScene.prototype (через src/core/mixin.js).
 * Зовут: вкладка «Профиль», чип «Турниры», ссылка ?tour=, возврат из
 * турнирного боя (registry returnTour), тесты (openAccount, openTournaments).
 *
 * Подводные камни:
 *   - Профиль и турниры — DOM поверх канваса, а не раздел: section не
 *     меняется, под окном остаётся прежний экран.
 *   - Из профиля в достижения — achFrom = 'account': «назад» вернёт в профиль.
 */
import { openAccountDialog } from '../../ui/AccountDialog.js';
import { openTournaments } from '../../ui/Tournaments.js';
import { haptic, inTelegram } from '../../platform/telegram.js';
import { isDesktop, setUiMode, aimScheme, setAimScheme } from '../../platform/device.js';
import { LANG, setLang } from '../../i18n/index.js';
import { menuPrefs, setMenuPrefs } from '../../platform/menu.js';

/** Надпись переключателя главной в профиле. */
const advLabel = () => (menuPrefs().advanced ? 'Расширенный интерфейс: вкл' : 'Расширенный интерфейс: выкл');

export class AccountPart {
  /**
   * Выбор схемы прицела: три способа стрелять, у каждого — строка о том,
   * как им пользоваться. Схема читается в начале боя, поэтому выбор — здесь,
   * а не посреди партии.
   */
  showAim() {
    this.section = this.showAim;
    this._clear();
    this._title('Прицел', 'как целиться и стрелять в бою');
    const W = this.W, cx = W / 2;
    const cur = aimScheme();
    const w = Math.min(W - 48, 620), h = this.portrait ? 150 : 140;
    const list = [
      ['sling', 'Рычаг', 'жёлтый рычаг у большого пальца: тяни от цели и отпусти'],
      ['anywhere', 'С любого места', 'тяни пальцем где угодно на поле · камера — двумя пальцами'],
      ['buttons', 'Классика', 'кнопки ▲▼ — угол, держи «Огонь» — сила, отпустил — выстрел'],
    ];
    list.forEach(([id, title, hint], i) => {
      const on = id === cur;
      const y = 212 + i * (h + 18);
      const key = `aim-${id}`;
      this._button(key, cx, y, on ? `✓ ${title}` : title, hint, () => {
        setAimScheme(id);
        haptic('select');
        this.showAim();
      }, { w, h, titleSize: 30, hintSize: 26, variant: on ? 'active' : 'normal' });
      // Как пользоваться — двумя строками крупно, а не одной мелкой
      const { title: t, sub } = this.buttonTexts[key];
      t.setY(y - h * 0.26);
      sub.setScale(1).setText(hint).setWordWrapWidth(w - 56).setAlign('center').setOrigin(0.5, 0).setY(y - h * 0.08);
    });
    this._back(() => this._backToAccount());
    this._scrollable(212 + list.length * (h + 18) + 60);
  }

  /** «Назад» в профиль: под окном — главный экран. */
  _backToAccount() {
    this.showRoot();
    this.openAccount();
  }

  /** Профиль (личный кабинет): статистика, топ, турниры, достижения, настройки. */
  openAccount() {
    openAccountDialog({
      onTop: () => { this.topFrom = 'tab'; this.showTop(); },
      onTours: () => this.openTournaments(),
      onAch: () => { this.achFrom = 'account'; this.showAchievements(); },
      // Настройки переехали с главного экрана
      settings: {
        // Простая главная или карточки; переключили — главная под окном
        // перерисовывается сразу (если открыта она)
        advanced: {
          label: advLabel(),
          toggle: () => {
            setMenuPrefs({ advanced: !menuPrefs().advanced });
            if (this.section === this.showRoot) this.showRoot();
            return advLabel();
          },
        },
        aim: isDesktop() ? null : { label: `Прицел: ${{ sling: 'рычаг', anywhere: 'где угодно', buttons: 'классика' }[aimScheme()]}`, go: () => this.showAim() },
        lang: { label: LANG === 'en' ? 'Язык: English' : 'Язык: русский', go: () => setLang(LANG === 'en' ? 'ru' : 'en') },
        ui: inTelegram() ? null : { label: isDesktop() ? 'Управление: ПК' : 'Управление: сенсор',
          go: () => { setUiMode(isDesktop() ? 'touch' : 'desktop'); this.showRoot(); } },
      },
    });
  }

  /**
   * Турниры. Из экрана матча — в бой; по возвращении из боя меню снова
   * откроет этот турнир (registry 'returnTour'), чтобы видеть сетку.
   */
  openTournaments(tour = null) {
    openTournaments({
      tour,
      onPlay: (room, tid) => {
        this.registry.set('returnTour', tid);
        this.startOnline(room);
      },
    });
  }
}
