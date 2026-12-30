/**
 * Дуэль по переписке на стороне сцены: сессия DuelSession (net/duel.js),
 * кнопки «Пересмотреть ход» и «Пропустить повтор», плашка «Ход
 * отправлен» с «что дальше» (другая дуэль, где твой ход, задачи дня или
 * бой с ботом — _duelNextStep), строка статуса «⚔️ Имя · чей ход», строка рейтинга итога.
 * «Пати на босса» по переписке (net/raids.js) живёт здесь же: те же кнопки и
 * плашки, свои только слова (net.isRaid), «бой не засчитан» (onRaidVoid) и
 * «Ещё раз» тем же составом (_raidAgain).
 * Не путать с net/duel.js — там сама дуэль: история ходов, перемотка,
 * отправка хода, свёртки turnHash.
 *
 * Кто зовёт: Net._setupNet — _setupDuel; net/duel.js — onDuelSent,
 * onDuelUpdate, onDuelDiverge; Net._updateNetStatus — _duelStatus;
 * экран итога — _duelRatingText, _duelGroupText (вызов из группы: место в
 * таблице чата), rewatchDuel; тесты (duel, tgapp) — rewatchBtn, skipBtn,
 * rewatchDuel.
 *
 * Сессия дуэли живёт одну сцену: GameScene._shutdown её закрывает, а
 * перезапуск сцены (пересмотр, новый ход соперника) собирает заново из
 * registry 'duel'.
 */
import { CFG, DEPTH } from '../../config.js';
import { DAY_MS, turnTimeLabel } from '../../net/duelTime.js';
import { syncMe, fetchDuels, fetchDuel, fetchRaids, fetchRaid, createRaid } from '../../net/server.js';
import { DuelSession, duelMatch } from '../../net/duel.js';
import { RaidSession, raidMailMatch } from '../../net/raids.js';
import { shareRaid } from '../../net/invite.js';
import { RAID_BOSSES } from '../../core/raid.js';
import { PUZZLES } from '../../campaign/puzzleSet.js';
import { puzzleDay } from '../../platform/puzzles.js';
import { dayKey } from '../../core/daily.js';
import { font, UI } from '../../ui/theme.js';
import { leftText } from '../menu/format.js';
import { TURN_TIPS } from './tactics.js';

export const DuelUi = {
  /**
   * Места кнопок повтора: «Пропустить» — на месте карточки ствола (в показе
   * её нет), «Пересмотреть» — над ней, если она стоит посередине. Зовёт и
   * Hud после пересборки: раньше после поворота кнопки оставались на старом
   * месте, часто за краем экрана.
   */
  _placeDuelButtons(hud = this.hud) {
    if (!this.skipBtn?.active) return;
    const x = CFG.VIEW_W / 2, h = hud?.hand;
    const over = h && h.x < x && h.x + h.w > x;
    this.skipBtn.setPosition(over ? h.x + h.w / 2 : x, CFG.VIEW_H - 66);
    this.rewatchBtn.setPosition(x - (over ? 20 : 0), over ? h.y - 34 : CFG.VIEW_H - 40);
  },

  /**
   * Дуэль по переписке (net/duel.js): сессия притворяется сетевой, и сцена
   * ведёт себя как в онлайне — только соперник не в сети, а в истории.
   */
  _setupDuel(duel) {
    this.net = this.match.raidId != null ? new RaidSession(duel) : new DuelSession(duel);
    this.myTeam = this.net.myTeam;
    this.net.attach(this);
    this._netStatus(`⚔️ ${this.net.opponent.name} · восстанавливаю ходы…`);
    // «Пересмотреть ход» — внизу посередине, между стиком и рычагом
    this.rewatchBtn = this.rig.ui(this.add.text(0, 0, '↺ Пересмотреть ход', font(20, 800, '#1a1408'))
      .setOrigin(0.5).setPadding(16, 12, 16, 12).setBackgroundColor('#ffd166')
      .setScrollFactor(0).setDepth(DEPTH.HUD + 14).setVisible(false));
    this._tapButton(this.rewatchBtn, () => this.rewatchDuel());
    // «Пропустить повтор» — там же, пока идёт показ хода соперника
    this.skipBtn = this.rig.ui(this.add.text(0, 0, '▶▶ Пропустить повтор', font(24, 800, '#1a1408'))
      .setOrigin(0.5).setPadding(20, 22, 20, 22).setBackgroundColor('#ffd166')
      .setScrollFactor(0).setDepth(DEPTH.HUD + 14).setVisible(false));
    this._tapButton(this.skipBtn, () => { this.haptic('tap'); this.net?.skipShow?.(); });
    this._placeDuelButtons();
    // Часы своего хода идут с первого действия игрока. Тап по самим кнопкам
    // повтора — не действие: иначе «Пересмотреть» гасла бы под пальцем.
    // «Понятно» в подсказках первого боя — тоже: пока читают, часы стоят
    const begin = (pointer, over) => {
      if (Array.isArray(over) && (over.includes(this.rewatchBtn) || over.includes(this.skipBtn)
        || (this.coach && (over.includes(this.coach.okZone) || over.includes(this.coach.skip))))) return;
      this.net?.begin?.();
    };
    this.input.on('pointerdown', begin);
    this.input.keyboard?.on('keydown', begin);
    this.events.once('shutdown', () => {
      this.input.off('pointerdown', begin);
      this.input.keyboard?.off('keydown', begin);
    });
  },

  /**
   * Пересмотреть последний ход дуэли: партия собирается заново из истории,
   * и последний ход — чей бы он ни был — показывается в обычном темпе.
   * Начатый свой ход не теряется: кнопки нет, пока что-то сделано.
   */
  rewatchDuel() {
    if (!this.net?.isDuel || !this.net.canRewatch) return;
    this.haptic('tap');
    this.registry.set('duel', { ...this.net.duel, replayLast: true });
    this.scene.restart();
  },

  /** Строка итога дуэли: окончена и что с рейтингом. */
  _duelRatingText() {
    const d = this.net?.duel?.delta;
    if (this.net?.duel?.status === 'cancelled') return 'дуэль отменена · без рейтинга';
    if (d == null) return this.net?.duel?.status === 'finished' ? 'дуэль окончена · без рейтинга' : 'дуэль окончена · рейтинг посчитаю после отправки хода';
    return `дуэль окончена · рейтинг ${d > 0 ? `+${d}` : d}`;
  },

  /**
   * Строка итога дуэли из группы (duel.group — server/groups.mjs): место в
   * недельной таблице чата. '' — дуэль не из группы.
   */
  _duelGroupText() {
    const g = this.net?.duel?.group;
    if (!g) return '';
    if (!g.rank) return g.title ? `в таблице чата «${g.title}» побед за неделю пока нет` : 'в таблице чата побед за неделю пока нет';
    return g.title ? `в таблице чата «${g.title}» ты ${g.rank}-й` : `в таблице чата ты ${g.rank}-й`;
  },

  /**
   * Свой ход ушёл на сервер (ok) или нет — показать, что дальше. После
   * конца дуэли — только обновить строку рейтинга (её сдвиг считает сервер)
   * и место в таблице чата.
   */
  onDuelSent(ok, error = '') {
    if (this.gameOverUi) {
      if (!ok) this.fx.banner(error || 'ход не отправлен', '#ff9a9a', 2600);
      else {
        if (this._duelSub?.active) this._duelSub.setText(this._duelRatingText());
        if (this._duelGroup?.active) this._duelGroup.setText(this._duelGroupText());
        syncMe(true);
      }
      return;
    }
    // «Твой ход!», не успевший показаться, после «Ход отправлен» только путает
    this.tips?.cancel(TURN_TIPS);
    if (this.net.isRaid) { this._raidSent(ok, error); return; }
    if (ok) this.tips?.show('duel_sent', '📨 Ход отправлен! Бот напишет в Telegram, когда друг сходит. Дуэлей может идти несколько сразу');
    this._duelPanel(ok ? 'Ход отправлен' : 'Ход не отправлен',
      ok ? `${this.net.opponent.name} получит сообщение в Telegram · на ход у него — ${turnTimeLabel(this.net.duel.turnMs ?? DAY_MS)}`
        : (error || 'попробуй позже'), ok ? '#8ef0a0' : '#ff9a9a', ok);
    if (ok) this._duelNextStep();
  },

  /** Свой ход против босса ушёл: кого ждём. Место по ссылке свободно — позвать на него. */
  _raidSent(ok, error) {
    const { code, turnMs, boss, status } = this.net.duel;
    if (!ok) { this._duelPanel(status === 'void' ? 'Бой не засчитан' : 'Ход не отправлен', error || 'попробуй позже', '#ff9a9a'); return; }
    const next = this.net.waitsFor;
    this._duelPanel('Ход отправлен', next ? `Теперь ходит ${next.name} — бот уже написал · на ход ${turnTimeLabel(turnMs)}. Не успеет — бой не засчитается`
      : 'Следующий ход — того, кто займёт место по ссылке. Позови друга', '#8ef0a0', true);
    if (!code) { this._duelNextStep(); return; }
    this.duelUi.push(this._overButton(0, '🔗 Позвать друга', () => {
      if (!shareRaid(code, RAID_BOSSES[boss].title)) this.fx.banner('ссылка скопирована', '#ffd166', 2200);
    }, 'raid-share', -96, { w: 520, variant: 'primary' }));
  },

  /** Бой не засчитан (net/raids.js _ended): кто-то не сходил вовремя или вышел. Наград нет ни у кого. */
  onRaidVoid({ reason, fault, me, seats }) {
    const who = seats[fault];
    this._duelPanel('Бой не засчитан', reason === 'quit' ? `${who?.name ?? 'друг'} — выход из боя`
      : fault === me ? 'твой ход не сделан вовремя'
        : who ? `${who.name} не успел сходить` : 'место по ссылке никто не занял', '#ff9a9a');
  },

  /** «Ещё раз» с итога: новый бой тем же составом и с тем же боссом, бот позовёт всех сам. */
  async _raidAgain() {
    if (this._duelOpening) return;
    this._duelOpening = true;
    const { boss, seats, me, turnMs } = this.net.duel;
    try {
      const raid = await createRaid({ boss, friends: seats.filter((s, i) => s && i !== me).map((s) => s.id), turnMs });
      this._openMail(raid, raidMailMatch(raid));
    } catch (e) {
      this._duelOpening = false;
      this.fx.banner(e.message || 'не вышло — попробуй ещё раз', '#ff9a9a', 2600);
    }
  },

  /**
   * «Ход отправлен» — не тупик: где ещё ждут твоего хода — «Твой ход против
   * {имя}» (сразу в ту дуэль или бой с боссом); иначе «Пока ждёшь — головоломки», а если они
   * на сегодня решены — бой с ботом. Список дуэлей — с сервера, кнопка
   * появляется, когда он пришёл.
   */
  async _duelNextStep() {
    const here = this.net?.duel?.id, raid = Boolean(this.net?.isRaid);
    const [r, x] = await Promise.all([fetchDuels(), fetchRaids()]);
    const panel = this.duelUi;
    // Пока ждали ответа, плашку сменили или сцену закрыли
    if (!panel?.length || panel !== this.duelUi || !this.sys.isActive()) return;
    const other = r?.items?.find((d) => d.myTurn && (raid || d.id !== here)) ?? null;
    const boss = x?.items?.find((d) => d.myTurn && (!raid || d.id !== here)) ?? null;
    let label, go;
    if (other) {
      label = `Твой ход против ${other.opponent?.name ?? 'соперника'}`;
      go = () => this._openOtherDuel(other.id);
    } else if (boss) {
      label = `Твой ход: ${RAID_BOSSES[boss.boss]?.title ?? 'босс'}`;
      go = () => this._openOtherDuel(boss.id, true);
    } else {
      const solved = PUZZLES.length === 0 || puzzleDay(dayKey()).filter((e) => e.s).length >= 3;
      label = solved ? 'Пока ждёшь — бой с ботом' : 'Пока ждёшь — головоломки';
      go = () => this.toMenu(solved ? 'bot' : 'puzzles');
    }
    panel.push(this._overButton(0, label, go, 'duel-next', -96, { w: 520, variant: 'primary' }));
  },

  /** Открыть другую дуэль (raid — бой с боссом) прямо отсюда: история с сервера, сцена — заново. */
  async _openOtherDuel(id, raid = false) {
    if (this._duelOpening) return;
    this._duelOpening = true;
    try {
      const d = await (raid ? fetchRaid(id) : fetchDuel(id));
      this._openMail(d, raid ? raidMailMatch(d) : duelMatch(d));
    } catch (e) {
      this._duelOpening = false;
      this.fx.banner(e.message || 'дуэль не открылась', '#ff9a9a', 2200);
    }
  },

  /** Бой по переписке с сервера — в сцену. Как «Реванш» с итога: сессию прежнего закроет перезапуск. */
  _openMail(data, match) {
    this.registry.set('duel', data);
    this.registry.set('match', match);
    this.registry.set('seed', match.seed ?? null);
    this.registry.set('forceBiome', match.biome ?? null);
    this.scene.restart();
  },

  /** Соперник сходил, пока мы смотрели дуэль: собираем партию заново и показываем его ход. */
  onDuelUpdate(duel) {
    this.registry.set('duel', duel);
    // Место по ссылке могли занять: имя и скин друга — в описании партии
    if (this.net?.isRaid) this.registry.set('match', raidMailMatch(duel));
    this.scene.restart();
  },

  /** Свёртка хода не сошлась с сервером: играем дальше по его истории. */
  onDuelDiverge() {
    this.fx.banner('ход восстановлен не точно · играем по истории сервера', '#ffd166', 1800);
  },

  /**
   * Плашка посреди экрана с выходом: в список дуэлей или в меню (и
   * пересмотреть ход). При повороте экрана переезжает
   * в новую середину (result.js _moveResult).
   */
  _duelPanel(title, sub, color = '#ffd166', roomForNext = false) {
    for (const o of this.duelUi ?? []) o.destroy();
    const ui = [];
    // roomForNext — над кнопками место под «что дальше» (_duelNextStep)
    const up = roomForNext ? 92 : 0;
    ui.push(this.rig.ui(this.add.rectangle(0, 0, CFG.VIEW_W, CFG.VIEW_H, 0x070b14, 0.5)
      .setOrigin(0, 0).setScrollFactor(0).setDepth(DEPTH.HUD + 10)));
    ui.push(this._hudText(CFG.VIEW_W / 2, CFG.VIEW_H / 2 - 28 - up, title, font(42, 800, color)));
    ui.push(this._hudText(CFG.VIEW_W / 2, CFG.VIEW_H / 2 + 22 - up, sub, font(18, 700, UI.textDim)).setAlign('center')
      .setWordWrapWidth(Math.min(CFG.VIEW_W - 60, 640)));
    // Под «что дальше» главная — она; «Мои дуэли» тогда спокойной
    ui.push(this._overButton(-140, this.net.isRaid ? 'К боссам' : 'Мои дуэли', () => this.toMenu(this.net.isRaid ? 'raid' : 'duels'), 'duels', 0, roomForNext ? { variant: 'normal' } : {}));
    ui.push(this._overButton(140, 'В меню', () => this.toMenu('root'), 'menu'));
    if (this.net.duel.turns?.length) ui.push(this._overButton(0, '↺ Пересмотреть ход', () => this.rewatchDuel(), 'rewatch', 96));
    this.duelUi = ui;
    this.rewatchBtn?.setVisible(false);
  },

  /**
   * Строка над полем в дуэли: с кем, чей ход и сколько у него времени.
   * Свой ход: на короткий срок (меньше суток) — сколько осталось до конца
   * срока дуэли, на сутки и дольше — что часы боя пойдут с первого касания.
   */
  _duelStatus() {
    const n = this.net;
    if (n.isRaid) return this._raidStatus(n);
    // Имя без предлога: «партия с Атаман» не склоняется
    const who = `⚔️ ${n.opponent.name}`;
    if (n.phase === 'replay' || n.phase === 'botplay') {
      // Идёт показ записанного хода — сколько ещё смотреть (оценка net/duel.js
      // _show: паузы записи и полёт). Полёт затянулся дольше оценки — без
      // числа: «ещё 1 с», висящее десять секунд, врёт
      if (n.showing && n.showEnd && !n.skip) {
        const left = Math.ceil((n.showEnd - Date.now()) / 1000);
        return [left > 0 ? `${who} · повтор · ещё ${left} с` : `${who} · повтор · почти всё`, '#ffd166'];
      }
      return [`${who} · повтор хода соперника`, '#ffd166'];
    }
    const deadline = n.duel.deadline ?? null;
    if (n.phase === 'play') {
      if (deadline && (n.duel.turnMs ?? DAY_MS) < DAY_MS) {
        return [`${who} · твой ход · осталось ${leftText(deadline)}`, '#8ef0a0'];
      }
      return [`${who} · твой ход${n.started ? '' : ' · часы пойдут, когда начнёшь'}`, '#8ef0a0'];
    }
    if (n.phase === 'over') return [`${who} · ${n.duel.status === 'cancelled' ? 'дуэль отменена' : 'дуэль окончена'}`, '#ffd166'];
    // Вверх: только что начатый ход — «24 ч», как в сообщении бота; меньше часа — минутами
    return [`${who} · ход соперника${deadline ? ` · у него ${leftText(deadline)}` : ''}`, '#ffd166'];
  },

  /** То же в бою с боссом: босс, кто ходит и сколько осталось. */
  _raidStatus(n) {
    const who = `👹 ${n.opponent.name}`, { deadline, status, turnMs } = n.duel;
    if (n.phase === 'over') return [`${who} · ${status === 'void' ? 'бой не засчитан' : 'бой окончен'}`, '#ffd166'];
    if (n.phase === 'replay') {
      const left = n.showing && n.showEnd && !n.skip ? Math.ceil((n.showEnd - Date.now()) / 1000) : 0;
      return [`${who} · повтор: ${n.nameOf(this.turn.currentTeam)}${left > 0 ? ` · ещё ${left} с` : ''}`, '#ffd166'];
    }
    const left = deadline ? ` · осталось ${leftText(deadline)}` : '';
    if (n.phase === 'play') return [`${who} · твой ход${turnMs < DAY_MS ? left : n.started ? '' : ' · часы пойдут, когда начнёшь'}`, '#8ef0a0'];
    if (n.phase === 'wait' && !n.waitsFor) return [`${who} · ждём друга по ссылке${left}`, '#ffd166'];
    return [`${who} · ход: ${n.waitsFor?.name ?? '…'}${left}`, '#ffd166'];
  },
};
