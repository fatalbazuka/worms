/**
 * Конец боя: onGameOver (запись результата: рейтинг Эло, кампания,
 * «Подъём», «История» (game/story.js), испытания, дуэль, турнир; награды и экран итога), кнопки
 * итога («Дальше», «Заново», «Позвать», «В меню») и выход в меню (toMenu).
 *
 * «Лобби» (net/party.js): победитель — последняя живая команда, по
 * имени игрока; без рейтинга (код комнаты на «Z»), на сервер ничего;
 * кнопки «Ещё раз» (создатель — сразу новая партия) / «В комнату» и «В меню».
 *
 * Кто зовёт: core/TurnManager.js — scene.onGameOver(winner). Тексты наград собирает Rewards (rewards.js), карточки
 * сторис — Share (share.js). Русские строки — ключи перевода (i18n/en.js).
 */
import { CFG, DEPTH, TEAM_COLORS, TEAM_NAMES } from '../../config.js';
import { music } from '../../audio/Music.js';
import { voice } from '../../audio/Voice.js';
import { ASCENT, ASCENT_BY_ID } from '../../campaign/ascent.js';
import { CHALLENGES } from '../../campaign/challenges.js';
import { loadProgress, markDone } from '../../campaign/missions.js';
import { COMBO_CAP, FIRST_CLEAR_COINS, TASK_BY_ID } from '../../core/daily.js';
import { battleXp } from '../../core/levels.js';
import { ascentMatch, challengeMatch, rangeMatch, rookieMatch, towerMatch, tutorialMatch } from '../../core/match.js';
import { BOT_LEVELS } from '../../ai/Bot.js';
import { tr } from '../../i18n/index.js';
import { inviteToChess } from '../../net/invite.js';
import { fireworks } from '../../ui/holiday.js';
import { dropLive, finishLive } from '../../net/liveReport.js';
import { turnTimeLabel } from '../../net/duelTime.js';
import { isCasualRoom, isTournamentRoom } from '../../net/rooms.js';
import { createDuel, loggedIn, track, trackStep } from '../../net/server.js';
import { claimChapterBoxes, markAscentDone } from '../../platform/ascent.js';
import { claimStoryChapterBoxes, markStory, storyDone } from '../../platform/storyProgress.js';
import { grantCoins } from '../../platform/daily.js';
import { isDesktop } from '../../platform/device.js';
import { leagueOf, nextLeague, toNextLeague } from '../../platform/league.js';
import { gainXp } from '../../platform/levels.js';
import { markWon, onboardStage } from '../../platform/onboard.js';
import { eloDelta, player, recordResult, START_RATING } from '../../platform/player.js';
import { grantBoxes, syncCampaignBoxes, grantChapterSkins, grantStorySkins } from '../../platform/skins.js';
import { SKIN_BY_ID } from '../../core/skins.js';
import { canStory } from '../../platform/story.js';
import { backToChat, forgetStartRoom, haptic, inTelegram, openedFromGroup, refLink, shareLink } from '../../platform/telegram.js';
import { copyText } from '../../net/transport.js';
import { ensureButton, font, UI } from '../../ui/theme.js';

/** Боты по силе — для «Против «Бойца»» после победы и «Полегче» после поражения. */
const BOT_LADDER = ['rookie', 'fighter', 'sniper'];

/** Совет одной строкой после поражения от бота (по номеру хода — разные). */
const BOT_TIPS = [
  'совет: смотри на ветер вверху — он сносит снаряд',
  'совет: заберись тросом повыше — сверху бить легче',
  'совет: не достаёшь врага — окопайся 🛡, урон вдвое меньше',
];

/** Ширина карточки итога и главной кнопки; насколько заголовок выше прежнего места. */
const RES_W = 664, MAIN_W = 420, RES_UP = 48;

export const Result = {
  onGameOver(winner) {
    if (this.gameOverUi) return;
    this.tips?.destroy();
    // «☺» и «⋯» не висят поверх итога (рестарт собирает HUD с ними заново)
    this.hud.hideServiceButtons();
    // Открытая памятка закрывала бы заголовок и кнопки итога
    this.hud.setHelp(false);
    // «Задача дня» — свой итог: без опыта, заданий и рейтинга (game/puzzle.js)
    if (this.match.mode === 'puzzle') { this._puzzleOver(winner); return; }
    // «Полигон» — тоже свой: только «Ещё раз» и «В меню», без наград
    if (this.match.mode === 'range') { this._rangeOver(); return; }
    if (this.match.mode === 'siege') { this._siegeOver(); return; }
    if (this.raid) { this._raidOver(winner === this.myTeamIndex); return; }
    if (this.net?.isDuel && !this.fastForward) {
      this.time.delayedCall(1800, () => this.tips?.show('duel_rating',
        '🏆 За победы в дуэлях растёт рейтинг: лига и место в топе — в разделе «Рейтинг»'));
    }
    // Выжившие радуются или плачут — у кого есть чем
    for (const w of this.worms) if (w.alive) w.mood = w.team === winner ? 'worm_win' : 'worm_cry';

    // Где есть бот или сеть, «победа красных» ничего не говорит: важно,
    // выиграл ли ты. В хотсите наоборот — команды равноправны.
    const solo = this._vsOpponent;
    const mine = this.myTeamIndex;
    let text;
    if (winner < 0) text = 'Ничья';
    // Лобби 3–4: победителя — по имени игрока (или честно: бот — лобби так и пишет)
    else if (this.match.partySeats) {
      const seat = this.match.partySeats[winner];
      text = winner === mine ? 'Победа!'
        : seat ? `Победа: ${seat.name}!` : `Победа: ${TEAM_NAMES[winner]} (бот)!`;
    }
    // Вечеринка: команд много, и людей может быть несколько — победителя
    // называем по цвету (и честно говорим, если это бот)
    else if (this.match.party) text = `Победа: ${TEAM_NAMES[winner]}${this.match.teams[winner]?.control === 'bot' ? ' (бот)' : ''}!`;
    else if (solo) text = winner === mine ? 'Победа!' : 'Поражение';
    else text = `Победа: ${TEAM_NAMES[winner]}!`;
    // Против соперника цвет — итог (победа или нет), а не команда: синее
    // «Поражение» читалось как чужая победа. В хотсите — цвет победителя
    const won = winner >= 0 && winner === mine;
    const color = winner < 0 ? 0xffffff : solo && !this.match.party ? (won ? 0xffd23f : 0xff9a9a) : TEAM_COLORS[winner];

    let box = 0;
    let chapterSkin = '';
    let storySkin = '';
    // Первое прохождение — монеты сверх обычных за бой (и опыт: 1 — бой, 2 — босс)
    let firstCoins = 0;
    let firstClear = 0;
    if (this.match.mode === 'campaign' && winner === mine) {
      if (!loadProgress().has(this.match.missionId)) { firstCoins = FIRST_CLEAR_COINS.mission; firstClear = 1; }
      markDone(this.match.missionId);
      // За первую, каждую вторую и последнюю миссию — коробка со скином
      box = syncCampaignBoxes();
    }
    if (this.match.mode === 'ascent' && winner === mine) {
      if (markAscentDone(this.match.ascentId)) {
        const boss = ASCENT_BY_ID[this.match.ascentId]?.boss;
        firstCoins = boss ? FIRST_CLEAR_COINS.boss : FIRST_CLEAR_COINS.ascent;
        firstClear = boss ? 2 : 1;
      }
      box = syncCampaignBoxes();
      // Глава пройдена целиком — ещё коробка, один раз
      const chapters = claimChapterBoxes();
      if (chapters.length) { grantBoxes(chapters.length); box += chapters.length; }
      // и свой скин главы — сразу надет (platform/skins.js)
      chapterSkin = grantChapterSkins().map((id) => SKIN_BY_ID[id]?.name).filter(Boolean).join(', ');
    }
    // «История» (game/story.js): пройдено, звёзды (монеты за новые), коробка за главу
    let story = null;
    if (this.match.mode === 'story') {
      story = this._storyScore(winner >= 0 && winner === mine);
      const res = markStory(this.match.storyId, story.stars);
      if (story.stars > 0) {
        const fresh = grantStorySkins(storyDone());
        storySkin = fresh.map((id) => SKIN_BY_ID[id]).find((s) => s?.storyMission === this.match.storyId)?.name ?? '';
      }
      story.coins = res.coins;
      story.gained = res.gained;
      if (res.first) {
        firstCoins = this.storyDef?.boss ? FIRST_CLEAR_COINS.boss : FIRST_CLEAR_COINS.mission;
        firstClear = this.storyDef?.boss ? 2 : 1;
      }
      grantCoins(res.coins);
      const chapters = winner === mine ? claimStoryChapterBoxes() : [];
      if (chapters.length) { grantBoxes(chapters.length); box += chapters.length; }
    }
    grantCoins(firstCoins);
    // Партия доиграна: запись сессии больше не нужна
    this.net?.forget();
    // Итог живого боя — сначала на устройство: связь могла пропасть на
    // последнем ходу (net/liveReport.js дошлёт). Ничья рейтинг не двигает
    if (this.net && !this.net.isDuel && this.room) {
      if (winner >= 0) finishLive(this.room, this.seed, winner === mine);
      else dropLive(this.room, this.seed);
    }
    // Повод для праздника: своя победа, в хотсите — любая (победил кто-то из
    // своих), в «Вечеринке» на одном экране — любого из людей, а смотрят
    // одних ботов — тоже любая. В «Лобби» по сети (partySeats) — только своя
    const party = this.match.party && !this.match.partySeats;
    const good = winner >= 0 && (winner === mine || !solo || (party && (mine < 0 || this.isLocalTeam(winner))));
    this.fx.sound(good ? 'victory' : 'defeat');
    // Тема боя уходит, следом — короткая заставка. В хотсите победил
    // кто-то из своих, это праздник; ничья и проигрыш — грустное «ва-ва»
    music.sting(good ? 'victory' : 'defeat');
    // Первая настоящая победа (не испытание): дальше «Играть» — с «Бойцом»
    if (solo && winner >= 0 && winner === mine && this.match.mode !== 'challenge') {
      markWon();
      trackStep('first_win', { once: true });
    }
    // Итог — голосом, поверх всего: в хотсите кричит победитель, иначе — ты
    if (good && (!solo || party)) voice.say('win', { team: winner, force: true });
    else if (winner >= 0) voice.say(winner === mine ? 'win' : 'lose', { team: mine, force: true });
    if (good) {
      this.fx.confetti();
      fireworks(this, this.fx, CFG.VIEW_W, CFG.VIEW_H, DEPTH.HUD + 10);
    }
    haptic(good ? 'win' : 'lose');
    // Иконку на экран Домой сами не предлагаем: только кнопкой в меню и
    // в профиле, когда игрок захотел

    // Рейтинг двигается только в сетевом бою: против бота и в хотсите
    // очков не бывает, иначе их можно было бы «нафармить» о самого себя.
    let ratingLine = '';
    let leagueLine = '';
    // Бой без рейтинга: рейтинг не трогаем ни здесь, ни на сервере
    const casual = isCasualRoom(this.room);
    const tourney = isTournamentRoom(this.room);
    // Шахматная партия — на рейтинг (его считает сервер, строка ниже из
    // _duelRatingText), монеты, опыт и задания как за бой с человеком.
    // Открыть доигранную партию можно не раз — награда одна
    const duel = Boolean(this.net?.isDuel);
    const reward = !duel || this.net.claimReward();
    if (duel) {
      ratingLine = 'дуэль · на рейтинг';
    } else if (this.net?.connected && winner >= 0 && casual) {
      ratingLine = 'бой без рейтинга';
    } else if (this.net?.connected && winner >= 0 && tourney) {
      ratingLine = 'турнирный матч';
    } else if (this.net?.connected && winner >= 0 && this.net.opponent) {
      const me = player();
      const before = leagueOf(me.rating);
      // Ниже 1000 рейтинг не опускается: у пола проигрыш меньше (вплоть до 0)
      const delta = Math.max(eloDelta(me.rating, this.net.opponent.rating, winner === mine), START_RATING - me.rating);
      const after = recordResult(winner === mine, delta);
      ratingLine = `рейтинг ${after.rating} (${delta >= 0 ? '+' : ''}${delta})`;

      // Смена лиги — главное событие боя, ради него и играют: её показываем
      // отдельной строкой, а не оставляем считать в уме по числу рейтинга.
      const now = leagueOf(after.rating);
      if (now.id !== before.id) {
        leagueLine = delta > 0
          ? `Новая лига: ${now.name}`
          : `Лига потеряна: теперь ${now.name}`;
      } else {
        const left = toNextLeague(after.rating);
        leagueLine = left === null
          ? `${now.name} — выше некуда`
          : `${now.name} · до «${nextLeague(after.rating).name}» ещё ${left}`;
      }
    }

    const shade = this.rig.ui(this.add.rectangle(0, 0, CFG.VIEW_W, CFG.VIEW_H, 0x070b14, 0.55)
      .setOrigin(0, 0).setScrollFactor(0).setDepth(DEPTH.HUD + 10));
    const title = this.add.text(CFG.VIEW_W / 2, CFG.VIEW_H / 2 - 76, text,
      font(56, 900, `#${color.toString(16).padStart(6, '0')}`))
      .setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.HUD + 11);
    this.rig.ui(title);
    if (title.width > RES_W - 40) title.setScale((RES_W - 40) / title.width);
    // В сети рестарт врозь развалил бы синхронность, поэтому там оба
    // возвращаются в лобби; в кампании — к списку миссий.
    const backToMenu = this.match.mode !== 'quick';
    const extra = [];
    if (ratingLine) {
      const ratingText = this.rig.ui(this.add.text(CFG.VIEW_W / 2, CFG.VIEW_H / 2 - 2, ratingLine,
        font(24, 800, UI.accent)).setOrigin(0.5).setScrollFactor(0)
        .setDepth(DEPTH.HUD + 11));
      const leagueText = this.rig.ui(this.add.text(CFG.VIEW_W / 2, CFG.VIEW_H / 2 + 28, leagueLine,
        font(19, 800, leagueOf(player().rating).text)).setOrigin(0.5).setScrollFactor(0)
        .setDepth(DEPTH.HUD + 11));
      extra.push(ratingText, leagueText);
      if (!casual && !duel) this._reportToServer(winner === mine, ratingText, leagueText, tourney);
    }
    const sub = this.add.text(CFG.VIEW_W / 2, CFG.VIEW_H / 2 + (ratingLine ? 54 : 50),
      // На ПК — «клик»: «тап» там читается как опечатка
      `${isDesktop() ? 'клик' : 'тап'}${backToMenu ? ' — в меню' : ' или R — новая карта'}`,
      font(20, 700, UI.textDim))
      .setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.HUD + 11);
    this.rig.ui(sub);

    this.gameOverUi = [shade, title, sub, ...extra];
    // Плашки (в портрете они по центру) не ложатся на заголовок итога
    this.fx.raiseBanners();
    this.koLog?.clear();
    // За что победа или поражение — одной строкой под заголовком
    if (!(party && good && winner !== mine)) this._koResult(winner, CFG.VIEW_H / 2 - 32);
    // Цифры своего боя: вместо одного «бой занял ходов: 7»
    const tiles = solo && !ratingLine && !this.net && !this.match.tutorial;
    if (tiles) this._statTiles(CFG.VIEW_H / 2 + 8);

    // Испытание: звёзды и монеты за новые звёзды — строкой над заголовком
    const mark = this.gameOverUi.length;
    const newStars = this.match.mode === 'challenge' ? this._challengeResult(winner >= 0 && winner === mine)
      : this.match.mode === 'ascent' ? this._ascentResult(winner >= 0 && winner === mine)
        : story ? story.gained : 0;
    if (story) this._storyStars(story.stars, story.coins);
    // Башня дня: итог — в таблицу дня, за первую победу дня монеты
    if (this.match.mode === 'daily') this._dailyResult(winner >= 0 && winner === mine);
    // Звёзды и карточка дня считают своё место от прежнего, низкого заголовка
    // (как экраны «Осады» и «Задач») — поднимаем их вместе с ним
    const above = this.gameOverUi.slice(mark);
    for (const o of above) o.y -= RES_UP;

    // Бой — в статистику: настоящий режим, итог, сколько ходов. Только
    // значения из server/analytics.mjs MODES (иначе сервер запишет 'quick'):
    // Лобби 3–4 — 'party', Подъём и Башня дня — свои
    if (reward) track('battle', {
      mode: this.match.fallback ? 'fallback' : duel ? 'duel' : this.net?.isParty || this.match.partySeats ? 'party'
        : this.net?.connected ? 'online'
          : ['campaign', 'challenge', 'ascent', 'daily', 'story', 'roulette'].includes(this.match.mode) ? this.match.mode : solo ? 'quick' : 'hotseat',
      won: winner >= 0 && winner === mine, turns: this.turn.turnNumber,
    });

    // Монеты за бой и выполненные этим боем задания — над заголовком
    const daily = reward ? this._recordDaily(winner >= 0 && winner === mine) : null;
    // Комбо своих выстрелов (combat._combo) — монетами сверх боя, но только
    // когда бой и так оплачен: в пределах дневного лимита боёв (core/daily.js
    // BATTLE_COIN_LIMIT) и не больше COMBO_CAP за бой. Хотсит и показ чужого
    // хода комбо не копят — накрутить нечем
    const combo = daily?.coins > 0 ? Math.min(COMBO_CAP, this.battleStats.comboCoins ?? 0) : 0;
    if (combo) grantCoins(combo);
    const earned = (daily?.coins ?? 0) + firstCoins + combo;
    if (earned || daily?.done.length) {
      const parts = [];
      if (earned) parts.push(`+${earned} монет${firstCoins ? ' (первое прохождение)' : ''}`);
      if (combo) parts.push(`комбо +${combo}`);
      if (daily?.done.length) {
        parts.push(daily.done.length === 1
          // Название задания — перевести до toLowerCase: ключ en.js — с заглавной
          ? `задание выполнено: ${tr(TASK_BY_ID[daily.done[0]].text).toLowerCase()}`
          : `выполнено заданий: ${daily.done.length}`);
      }
      const line = this.rig.ui(this.add.text(CFG.VIEW_W / 2, CFG.VIEW_H / 2 - 96 - RES_UP, parts.join(' · '),
        font(22, 800, '#ffe27a')).setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.HUD + 11)
        .setStroke('#10131a', 5).setScale(0.4));
      this.tweens.add({ targets: line, scale: Math.min(1, (RES_W - 40) / line.width), duration: 380, delay: 250, ease: 'Back.easeOut' });
      this.gameOverUi.push(line);
    }
    this._resultCard(above.length ? (this.match.mode === 'daily' ? 276 : 300) : earned || daily?.done.length ? 176 : 122,
      winner < 0 ? 0x8b95a8 : good ? 0xffc247 : 0xff7b7b);

    // Опыт — за любой доигранный бой, и за проигрыш тоже: полоса уровня
    // внизу экрана итога, подарок за новый уровень — сразу
    this.xpGain = reward ? gainXp(battleXp({
      won: winner >= 0 && winner === mine, hotseat: !solo, online: Boolean(this.net?.connected),
      damage: this.battleStats.damage, firstClear, stars: newStars,
    }).total) : null;
    this._xpResult(this.xpGain);
    // Достижения: итог боя и вехи по прогрессу — после опыта, звёзд и глав:
    // они уже записаны. Открытое за бой — списком на экране итога, без плашек
    this.achToasts.clear();
    this._achBattleEnd(winner);
    this._achResult();

    // Дуэль: реванш — новая дуэль с тем же соперником и тем же сроком хода
    // (на кнопке: «Реванш · 10 мин»), или к списку дуэлей
    if (duel) {
      for (const o of this.duelUi ?? []) o.destroy();
      this.duelUi = null;
      // Дуэли — на рейтинг: сдвиг считает сервер, когда примет последний ход
      this._duelSub = sub;
      sub.setText(this._duelRatingText());
      const foe = this.net.opponent;
      const turnMs = this.net.duel?.turnMs;
      this.gameOverUi.push(this._mainButton(`Реванш · ${turnTimeLabel(turnMs)}`, () => {
        sub.setText('создаю дуэль…');
        createDuel({ opponent: foe.id, turnMs }).then((d) => {
          // С ним уже идёт другая дуэль — она в списке
          if (d.existing) { this.toMenu('duels'); return; }
          this.registry.set('duel', { ...d, turns: [] });
          this.registry.set('seed', d.seed);
          this.scene.restart();
        }).catch((e) => sub.setText(e.message));
      }, 'rematch'));
      this.gameOverUi.push(this._sideButton('Мои дуэли', () => this.toMenu('duels'), 'duels'));
      // Вызов из группы: место в таблице чата (сервер досчитает после
      // последнего хода — onDuelSent) и «В чат», если пришли оттуда
      const group = this.net.duel?.group;
      const toChat = Boolean(group) && inTelegram() && (openedFromGroup() || Boolean(group.link));
      if (group) {
        this._duelGroup = this.rig.ui(this.add.text(CFG.VIEW_W / 2, CFG.VIEW_H / 2 + 28, this._duelGroupText(),
          font(19, 800, '#8ef0a0')).setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.HUD + 11));
        this.gameOverUi.push(this._duelGroup);
      }
      if (toChat) this.gameOverUi.push(this._overButton(-170, '💬 В чат', () => backToChat(group.link), 'chat', 96, { w: 320, variant: 'normal' }));
      // Чем кончилось — посмотреть ещё раз
      if (this.net?.isDuel && (this.net.duel.turns ?? []).length) {
        this.gameOverUi.push(this._overButton(toChat ? 170 : 0, '↺ Пересмотреть ход', () => this.rewatchDuel(), 'rewatch', 96, { w: 320 }));
      }
      return;
    }

    // Лобби 3–4: следующую партию начинает создатель — сразу отсюда или из
    // комнаты ожидания; остальные ждут его там же или здесь
    if (this.net?.isParty) {
      const host = this.net.host;
      sub.setText(host ? 'новая партия — тем же составом' : 'новую партию начинает создатель комнаты');
      this.gameOverUi.push(this._mainButton(host ? 'Ещё раз' : 'В комнату', () => {
        if (!host || !this.net.wantRematch()) this.backToParty();
      }, 'party-again'));
      this.gameOverUi.push(this._sideButton('В меню', () => this.toMenu(), 'menu'));
      return;
    }

    // В сетевом бою тапом никуда не уходим: там есть выбор — реванш или
    // меню, — и случайное касание не должно решать за игрока.
    if (this.net?.connected) {
      this._rematchSub = sub;
      if (this.net.peerLeft) {
        sub.setText('соперник ушёл — реванша не будет');
        this.gameOverUi.push(this._mainButton('В меню', () => this.toMenu(), 'menu'));
        return;
      }
      sub.setText('реванш начнётся, когда согласятся оба');
      this._rematchBtn = this._mainButton('Реванш', () => {
        this.net.wantRematch();
        if (!this.net.peerLeft) sub.setText('ждём соперника…');
      }, 'rematch');
      this.gameOverUi.push(this._rematchBtn);
      this.gameOverUi.push(this._sideButton('В меню', () => this.toMenu(), 'menu'));
      return;
    }

    // Две кнопки вместо «тап куда угодно»: случайное касание после взрыва
    // раньше тут же уносило с экрана итога
    const titleScale = title.scale;
    title.setScale(0.3);
    this.tweens.add({ targets: title, scale: titleScale, duration: 420, ease: 'Back.easeOut' });
    const lostToBot = winner >= 0 && winner !== mine && Boolean(this._botLadder());
    sub.setText(storySkin ? (box ? `Получены скин «${storySkin}» и коробка!` : `Получен скин «${storySkin}»!`) : chapterSkin
      ? `Глава пройдена — скин «${chapterSkin}» твой и уже надет!`
      : box
        ? 'Получена коробка со скином! Открой её в меню'
        // Проиграл — одна строка совета
        : lostToBot ? BOT_TIPS[this.turn.turnNumber % BOT_TIPS.length]
          : tiles ? '' : `бой занял ходов: ${this.turn.turnNumber}`);
    if (sub.width > RES_W - 40) sub.setScale((RES_W - 40) / sub.width);
    if (box || chapterSkin || storySkin) sub.setColor(UI.accent);
    this.time.delayedCall(500, () => {
      if (!this.gameOverUi) return;
      const next = this._nextAction(winner >= 0 && winner === mine);
      this.gameOverUi.push(next
        ? this._mainButton(next.label, () => this._startNext(next.match), 'next')
        : this._mainButton(this.match.mode === 'daily' ? 'Ещё попытка' : 'Ещё раз', () => this.scene.restart(), 'again'));
      this.gameOverUi.push(this._sideButton('В меню', () => this.toMenu(), 'menu'));
      // Позвать друга — прямо отсюда: после боя хочется, а до вкладки
      // «Задания» никто не доходит. По ссылке — обоим по коробке
      const link = refLink();
      // Второй ряд — всё необязательное: до трёх одинаковых спокойных кнопок
      const more = (label, onTap, key) => this.gameOverUi.push(this._moreButton(label, onTap, key));
      // Победа — в сторис: самая заметная реклама, ссылка ведёт по рефералке
      const story = won && canStory() && solo;
      if (story) {
        more('В сторис', () => this._shareStory(sub), 'story');
      }
      // Проиграл боту — «Полегче»: тот же бой с ботом послабее
      const easier = lostToBot ? this._botStep(-1) : null;
      if (easier) {
        more(easier.label, () => this._startNext(easier.match), 'easier');
      }
      // Клип лучшего выстрела: дописывается чуть позже экрана итога
      this.clip?.finish();
      this.time.delayedCall(1300, () => {
        if (!this.gameOverUi || !this.clip?.best) return;
        more('🎬 Клип', () => this._clipMenu(sub), 'clip');
      });
      if (link && this.match.mode === 'daily') {
        // Башня дня одна на всех: делимся местом — друг идёт её побить
        more('Поделиться', () => {
          trackStep('invite');
          this._shareLink(link, this._dailyShareText());
        }, 'share');
      } else if (link && solo) {
        more('⚔️ Позвать друга', () => {
          // Приглашение — всегда на шахматную партию; без входа — ссылка в игру
          if (loggedIn()) {
            inviteToChess().then((r) => { if (r && !r.shared) this.fx.banner('ссылка на дуэль скопирована', '#ffd166', 1800); })
              .catch((e) => this.fx.banner(e.message, '#ff9a9a', 2200));
            return;
          }
          trackStep('invite');
          this._shareLink(link, won
            ? 'Только что победил в «Башне» 💥 Залетай — по этой ссылке нам обоим по коробке со скином!'
            : 'Залетай в бой! По этой ссылке нам обоим дадут коробку со скином 🎁');
        }, 'invite');
      }
    });
  },

  /** Поделиться ссылкой: в Telegram — выбором чата, на сайте — в буфер обмена. */
  _shareLink(link, text) {
    if (shareLink(link, text)) return;
    copyText(link);
    this.fx.banner('ссылка скопирована', '#ffd166', 1800);
  },

  /**
   * Куда вести после боя, кроме «ещё раз»: из обучения — в первый
   * настоящий бой с «Новичком», из пройденного испытания — в следующее,
   * после победы над «Новичком» — против «Бойца».
   */
  _nextAction(won) {
    if (!won) return null;
    // Мишень добита раньше третьего урока (тренер на телефоне) — к следующему уроку
    if (this.match.tutorial && this.coachLessons && (this.match.lesson ?? 1) < 3) {
      return { label: `Урок ${(this.match.lesson ?? 1) + 1} из 3`, match: tutorialMatch((this.match.lesson ?? 1) + 1) };
    }
    // Куда ведёт кнопка — на ней же: первый бой, башня, бот «Новичок»
    if (this.match.tutorial) return { label: 'В бой с «Новичком»', match: rookieMatch() };
    if (this._botLadder()?.level === 'rookie') return this._botStep(1);
    if (this.match.mode === 'challenge') {
      const i = CHALLENGES.findIndex((c) => c.id === this.match.challengeId);
      const c = CHALLENGES[i + 1];
      if (c) return { label: 'Дальше', match: challengeMatch(c.id) };
    }
    if (this.match.mode === 'ascent') {
      const i = ASCENT.findIndex((m) => m.id === this.match.ascentId);
      const m = ASCENT[i + 1];
      if (m) return { label: 'Дальше', match: ascentMatch(m.id) };
    }
    if (this.match.mode === 'story') return this._storyNext();
    return null;
  },

  /**
   * Бой один на один с ботом из «лестницы» (BOT_LADDER) в обычной башне —
   * {level, i}; иначе null (сеть, хотсит, кампании, испытания, мишени).
   */
  _botLadder() {
    if (this.match.mode !== 'quick' || this.net || this.match.fallback || this.match.party) return null;
    const bots = this.match.teams.filter((t) => t.control === 'bot');
    if (bots.length !== 1 || this.match.teams.length !== 2) return null;
    const i = BOT_LADDER.indexOf(bots[0].level);
    return i < 0 ? null : { level: bots[0].level, i };
  },

  /**
   * Тот же бой с ботом на ступень сильнее (dir 1) или слабее (-1):
   * {label, match} или null, если ступени нет. «Новичок» у новичка —
   * бережный rookieMatch, как в меню (_quickBot).
   */
  _botStep(dir) {
    const cur = this._botLadder();
    const level = cur ? BOT_LADDER[cur.i + dir] : null;
    if (!level) return null;
    const match = level === 'rookie' && onboardStage() === 'rookie' ? rookieMatch() : towerMatch(level);
    return { label: dir > 0 ? `Против «${BOT_LEVELS[level].name}»` : 'Полегче', match };
  },

  /** Итог «Полигона»: мишени выбиты — заново или в меню. Без монет, опыта и заданий. */
  _rangeOver() {
    const W = CFG.VIEW_W, H = CFG.VIEW_H, cx = W / 2;
    const ui = (o, d = 11) => { this.rig.ui(o.setScrollFactor(0).setDepth(DEPTH.HUD + d)); this.gameOverUi.push(o); return o; };
    this.gameOverUi = [];
    this.fx.raiseBanners();
    this.koLog?.clear();
    ui(this.add.rectangle(0, 0, W, H, 0x070b14, 0.55).setOrigin(0, 0), 10);
    const alive = this.worms.some((w) => w.alive && w.team === this.myTeamIndex);
    ui(this.add.text(cx, H / 2 - 40, alive ? 'Мишени выбиты' : 'Сам себя подбил', font(46, 900, alive ? '#8ef0a0' : '#ff9a9a')).setOrigin(0.5));
    ui(this.add.text(cx, H / 2 + 10, 'полигон · без наград', font(22, 800, UI.text)).setOrigin(0.5));
    if (alive) this.fx.confetti();
    this.time.delayedCall(350, () => {
      if (!this.gameOverUi) return;
      this._overButton(-140, 'Ещё раз', () => this._startNext(rangeMatch({ balance: this.match.rangeBalance, shape: this.match.shape })), 'again');
      this._overButton(140, 'В меню', () => this.toMenu(), 'menu');
    });
  },

  _startNext(match) {
    this.net?.forget();
    this.registry.set('match', match);
    this.registry.set('seed', match.seed ?? null);
    this.registry.set('forceBiome', match.biome ?? null);
    this.scene.restart();
  },

  /**
   * Надпись плашки поверх боя (ожидание соперника, дуэль): по центру точки,
   * в слое интерфейса — без зума и тряски, над затемнением (DEPTH.HUD + 11).
   */
  _hudText(x, y, text, style) {
    return this.rig.ui(this.add.text(x, y, text, style)
      .setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.HUD + 11));
  },

  /**
   * Кнопка на затемнении итога. opts.w, h — шире и выше обычной (длинная
   * надпись ужимается, но не обрезается), opts.size — кегль, opts.variant —
   * свой цвет ('primary'…).
   */
  _overButton(dx, label, onTap, key = null, dy = 0, { w = 250, h = 76, size = 26, variant: forced = null } = {}) {
    const x = CFG.VIEW_W / 2 + dx, y = CFG.VIEW_H / 2 + 118 + dy;
    // Центры кнопок и их действия наружу — тестам, чтобы не считать раскладку у себя
    if (key) {
      (this.overButtons ??= {})[key] = { x, y };
      (this.overHandlers ??= {})[key] = onTap;
    }
    // Главная кнопка — красная, вторая — спокойная: у каждой своя текстура
    const variant = forced ?? (dx < 0 ? 'primary' : 'normal');
    ensureButton(this, `ui-over-${w}x${h}-${variant}`, w, h, variant);
    const img = this.rig.ui(this.add.image(x, y, `ui-over-${w}x${h}-${variant}`)
      .setScrollFactor(0).setDepth(DEPTH.HUD + 12));
    this._tapButton(img, onTap);
    const text = this.rig.ui(this.add.text(x, y, label, font(size, 800))
      .setOrigin(0.5).setScrollFactor(0).setDepth(DEPTH.HUD + 13));
    if (text.width > w - 24) text.setScale((w - 24) / text.width);
    this.gameOverUi?.push(img, text);
    if (key) this.overButtons[key].img = img;
    img.label = text;
    // Кнопку убрали — и надпись с ней (плашка дуэли живёт без gameOverUi)
    img.once('destroy', () => text.destroy());
    return img;
  },

  /**
   * Главное действие итога («Дальше», «Ещё раз», «Реванш») — одно, крупное и
   * красное; рядом — спокойный выход. Раньше обе кнопки были одного размера,
   * а рядом ниже висели ещё три таких же, и «что нажать» приходилось искать.
   */
  _mainButton(label, onTap, key) {
    return this._overButton(-(RES_W - MAIN_W) / 2, label, onTap, key, 4, { w: MAIN_W, h: 88, size: 32, variant: 'primary' });
  },

  /** Второе действие справа от главного («В меню», «Мои дуэли»). */
  _sideButton(label, onTap, key) {
    const w = RES_W - MAIN_W - 16;
    return this._overButton((RES_W - w) / 2, label, onTap, key, 4, { w, h: 88, size: 25, variant: 'normal' });
  },

  /**
   * Необязательное (сторис, друг, клип, «Полегче») — вторым рядом, до трёх.
   * Ряд держится по центру: «Клип» приходит позже, и соседи подвигаются.
   */
  _moreButton(label, onTap, key) {
    const w = (RES_W - 32) / 3 | 0;
    const img = this._overButton(0, label, onTap, key, 98, { w, h: 72, size: 22, variant: 'normal' });
    if (this._moreRow?.ui !== this.gameOverUi) this._moreRow = { ui: this.gameOverUi, list: [] };
    const row = this._moreRow.list;
    row.push({ img, key });
    row.forEach((b, i) => {
      const x = CFG.VIEW_W / 2 + (i - (row.length - 1) / 2) * (w + 16);
      b.img.setX(x);
      b.img.label.setX(x);
      if (this.overButtons?.[b.key]) this.overButtons[b.key].x = x;
    });
    return img;
  },

  /** Подложка итога: от top над серединой до кнопок; кант — цвет исхода. */
  _resultCard(top, line) {
    const cx = CFG.VIEW_W / 2, cy = CFG.VIEW_H / 2;
    const g = this.rig.ui(this.add.graphics().setScrollFactor(0).setDepth(DEPTH.HUD + 10));
    g.fillStyle(0x10131a, 0.9).fillRoundedRect(cx - RES_W / 2, cy - top, RES_W, top + 74, 26);
    g.lineStyle(3, line, 0.75).strokeRoundedRect(cx - RES_W / 2, cy - top, RES_W, top + 74, 26);
    this.gameOverUi.push(g);
  },

  /** Три плитки своего боя: урон, попадания, ходы. */
  _statTiles(y) {
    const st = this.battleStats, w = 196, h = 46, gap = 12, cx = CFG.VIEW_W / 2;
    const ui = (o) => { this.rig.ui(o.setScrollFactor(0).setDepth(DEPTH.HUD + 11)); this.gameOverUi.push(o); return o; };
    [['урон', Math.round(st.damage)], ['попаданий', st.hits], ['ходов', this.myTurns]].forEach(([label, value], i) => {
      const x = cx + (i - 1) * (w + gap);
      const g = ui(this.add.graphics());
      g.fillStyle(0xffffff, 0.08).fillRoundedRect(x - w / 2, y - h / 2, w, h, 14);
      const a = ui(this.add.text(0, y + 1, label, font(20, 700, UI.textDim)).setOrigin(0, 0.5));
      const b = ui(this.add.text(0, y, String(value), font(28, 900, '#ffe27a')).setOrigin(0, 0.5));
      const left = x - (a.width + 8 + b.width) / 2;
      a.setX(left);
      b.setX(left + a.width + 8);
    });
  },

  /**
   * Повернули телефон на экране итога (или на плашке дуэли): всё переезжает
   * вместе с серединой экрана, затемнение — во весь новый экран. Своё место
   * у полосы опыта (stick 'xp', прижата к низу — rewards.js _xpResult) и у
   * списка достижений (stick 'ach'). Раньше кнопки оставались за краем, и
   * выйти из боя было нечем.
   */
  _moveResult() {
    const [w0, h0] = this._viewSize ?? [CFG.VIEW_W, CFG.VIEW_H];
    const W = CFG.VIEW_W, H = CFG.VIEW_H;
    this._viewSize = [W, H];
    const all = new Set([...(this.gameOverUi ?? []), ...(this.duelUi ?? [])]);
    if (!all.size) return;
    // Надпись кнопки плашки дуэли в списках не лежит — она при своей кнопке
    for (const o of [...all]) if (o.label) all.add(o.label);
    const dx = (W - w0) / 2, dy = (H - h0) / 2;
    const ach = this._achMove?.();
    for (const o of all) {
      if (!o.active) continue;
      if (o.type === 'Rectangle' && o.width >= w0) o.setSize(W, o.stick || o.height < h0 ? o.height : H);
      else if (o.stick === 'ach') { o.x += ach.dx; o.y += ach.dy; o.setVisible(ach.fits); continue; }
      else o.x += dx;
      if (o.stick === 'xp') o.y = this._xpY(o, h0, H, h0 > w0, H > W);
      else if (o.y || o.type !== 'Rectangle') o.y += dy;
      if (o.type === 'Text' && !o.stick && o.displayWidth > W - 24) o.setScale(o.scaleX * (W - 24) / o.displayWidth);
    }
    for (const b of Object.values(this.overButtons ?? {})) {
      const o = b.img ?? b.text;
      if (o?.active) { b.x = o.x; b.y = o.y; }
    }
  },

  /**
   * Кнопка поверх поля, которая слушается только настоящего тапа: палец и
   * опустили, и подняли на ней. Раньше хватало отпускания: рычаг прицела
   * тянут вниз, отпускают над кнопкой — и вместо выстрела она нажималась.
   */
  _tapButton(obj, onTap) {
    obj.setInteractive({ useHandCursor: true });
    let downTime = null;
    obj.on('pointerdown', (pointer) => { downTime = pointer.downTime; });
    obj.on('pointerup', (pointer) => {
      const mine = downTime !== null && pointer.downTime === downTime;
      downTime = null;
      if (mine && pointer.getDistance() < 24) onTap();
    });
    return obj;
  },

  /** Выход в меню: сетевую сессию рвём, иначе она переживёт партию. */
  toMenu(returnTo = null) {
    // Вышли сами — возвращаться в эту партию не предложим
    this.net?.forget();
    this.net?.destroy();
    this.registry.set('net', null);
    // Из «Лобби» ушли совсем: остальным — bye, их место ведёт бот
    if (this.net?.isParty) this.registry.set('party', null);
    this.registry.set('seed', null);
    // Из боя по переписке — к списку дуэлей или боссам (или куда попросили)
    if (this.byMail) {
      this.registry.set('duel', null);
      this.registry.set('returnTo', returnTo ?? (this.match.mode === 'raid' ? 'raid' : 'duels'));
    }
    forgetStartRoom();
    // «Что дальше» ведёт в свой раздел меню — это важнее списка режима
    const goal = ['tasks', 'skins', 'road', 'achievements'].includes(returnTo) && !this.byMail;
    if (goal) this.registry.set('returnTo', returnTo);
    else if (this.byMail) { /* уже решено выше */ }
    // Из испытания — обратно к списку испытаний
    else if (this.match.mode === 'challenge' && !this.match.tutorial) this.registry.set('returnTo', 'challenges');
    else if (this.match.mode === 'ascent') this.registry.set('returnTo', 'ascent');
    else if (this.match.mode === 'story') this.registry.set('returnTo', 'story');
    else if (this.match.mode === 'siege') this.registry.set('returnTo', 'siege');
    else if (this.match.mode === 'raid') this.registry.set('returnTo', 'raid');
    else if (this.match.mode === 'daily') this.registry.set('returnTo', 'daily');
    else if (this.match.mode === 'puzzle') this.registry.set('returnTo', 'puzzles');
    if (new URLSearchParams(location.search).has('room')) {
      const url = new URL(location.href);
      url.searchParams.delete('room');
      history.replaceState(null, '', url);
    }
    this.scene.start('Menu');
  },
};
