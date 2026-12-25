/**
 * Кто есть кто в партии: моя команда, свои и чужие команды, бот или
 * человек, бой против соперника или хотсит, скины и украшения команд.
 *
 * Кто зовёт: почти всё — TurnManager (isLocalTeam, isBotTurn, teamAlive,
 * haptic), сущности (skinFor, cosmeticsFor — Worm), net/*, ui/*, бот,
 * тесты (botFor, isBotTurn).
 *
 * «Моя команда» — пять источников (см. шапку GameScene.js): здесь
 * myTeamIndex (главный), _myTeamHint() (до появления сессии), поле myTeam
 * (команда в сети, переживает рестарт сцены).
 *
 * «Лобби» (net/party.js, match.partySeats): скины и украшения — по
 * местам из описания партии; бот есть у каждой команды, но играет только
 * там, где эту команду ведёт это устройство (net.drives) и она не своя:
 * пустые места и места ушедших — у старшего.
 */
import { STATE } from '../../core/TurnManager.js';
import { SKIN_BY_ID, rivalSkin } from '../../core/skins.js';
import { DEFAULTS as DEFAULT_COS } from '../../core/cosmetics.js';
import { equippedSkin } from '../../platform/skins.js';
import { myCosmetics } from '../../platform/cosmetics.js';
import { haptic as tgHaptic } from '../../platform/telegram.js';
import { Bot } from '../../ai/Bot.js';
import { styleFor } from '../../ai/styles.js';

export const Teams = {
  /**
   * Команда, за которую играет этот человек: своя в сети, иначе первая
   * не-бот команда; -1 — людей в партии нет.
   */
  get myTeamIndex() {
    if (this.net?.connected && this.net.myTeam !== null) return this.net.myTeam;
    return this.match.teams.findIndex((t) => t.control !== 'bot');
  },

  /**
   * Бой против кого-то — бота, человека по сети или монстров; false —
   * только когда двое и больше людей на одном телефоне (хотсит). Бой с
   * боссом «Подъёма» — одна команда людей без ботов, но это не хотсит.
   */
  get _vsOpponent() {
    if (this.net?.connected || this.bots?.some(Boolean)) return true;
    return this.match.teams.filter((t) => t.control !== 'bot').length < 2;
  },

  /** Своя ли команда для этого устройства: в сети — моя, иначе — не бот. */
  isLocalTeam(team) {
    if (this.net?.connected && this.net.myTeam !== null) return team === this.net.myTeam;
    return this.match.teams[team]?.control !== 'bot';
  },

  /**
   * Своя команда, пока сессии ещё нет (бойцы одеваются раньше неё). В сети
   * myTeam переживает перезапуск сцены, поэтому верим ему только там; в
   * дуэли по переписке команда известна из самой дуэли.
   */
  _myTeamHint() {
    if (this.match.partySeats) return this.match.partyTeam ?? -1;
    const duel = this.match.mode === 'duel' ? this.registry.get('duel') : null;
    if (duel) return duel.me;
    const net = this.registry.get('net');
    return (net && this.myTeam != null)
      ? this.myTeam
      : Math.max(0, this.match.teams.findIndex((t) => t.control !== 'bot'));
  },

  /** Соперник-человек: по сети или по переписке (скин, украшения). */
  _peerHint() {
    const duel = this.match.mode === 'duel' ? this.registry.get('duel') : null;
    if (duel) return duel.opponent;
    return this.registry.get('net')?.opponent ?? null;
  },

  /**
   * Лист бойца для команды. Свои бойцы — в надетом скине; соперник по
   * сети — в своём (он присылает его при знакомстве); бот и сосед по
   * телефону — в каком-нибудь другом, одном на всю партию.
   */
  skinFor(team) {
    const mine = equippedSkin();
    if (team === this._myTeamHint()) return mine.sheet;
    const theirs = this.match.partySeats ? this.match.partySeats[team]?.skin : this._peerHint()?.skin;
    const id = SKIN_BY_ID[theirs] ? theirs : rivalSkin(this.seed, team, mine.id);
    return SKIN_BY_ID[id].sheet;
  },

  /** Украшения команды: свои — надетые, соперник по сети — присланные, остальные — обычные. */
  cosmeticsFor(team) {
    if (team === this._myTeamHint() && this.match.teams[team]?.control !== 'bot') return myCosmetics();
    if (this.match.partySeats) return this.match.partySeats[team]?.cos ?? DEFAULT_COS;
    return this._peerHint()?.cos ?? DEFAULT_COS;
  },

  /** Есть ли в команде живые бойцы (TurnManager, checkVictory). */
  teamAlive(team) {
    return this.worms.some((w) => w.team === team && w.alive);
  },

  /** Боты партии: bots[team] — Bot для команды бота, null — для людей. */
  _setupBots() {
    // Босс по переписке: места — людей, за них не ходит никто
    if (this.match.raidId != null) { this.bots = this.match.teams.map(() => null); return; }
    // Лобби 3–4: бот у каждой команды — человека, ушедшего из боя, ведёт он
    if (this.match.partySeats) {
      this.bots = this.match.teams.map((t) => new Bot(this, t.level ?? 'fighter'));
      return;
    }
    // Обычный бой: у каждого соперника свой характер, от зерна боя (ai/styles.js).
    // Кампании и испытания — ровный бот: их сложность измерена
    const free = this.match.mode === 'quick';
    this.bots = this.match.teams.map((t, i) => (t.control === 'bot'
      ? new Bot(this, t.level, t.style ?? (free ? styleFor(`${this.seed}:${i}`) : null)) : null));
  },

  /** Первой ходит команда человека; если людей нет — просто первая. */
  _firstTeam() {
    const human = this.match.teams.findIndex((t) => t.control !== 'bot');
    return human >= 0 ? human : 0;
  },

  /** Bot этой команды или null (человек). */
  botFor(team) {
    const net = this.net;
    if (net?.isParty) return net.connected && net.drives(team) && team !== net.myTeam ? this.bots?.[team] ?? null : null;
    return this.bots?.[team] ?? null;
  },

  /** Сейчас целится бот: игроку кнопки и клавиши в это время молчат. */
  isBotTurn() {
    return !!this.botFor(this.turn.currentTeam) && this.turn.state === STATE.AIM;
  },

  /** Вибрация — через сцену, чтобы модулям без импорта Telegram было чем звать. */
  haptic(kind) { tgHaptic(kind); },

  /** Отдача за урон бойцу w: своему — сильно, чужому — коротко; залп не сливается в гул. */
  hapticHurt(w) {
    const now = performance.now();
    if (this.fastForward || now - (this._hapAt ?? 0) < 120) return;
    this._hapAt = now;
    tgHaptic(this.isLocalTeam(w.team) ? 'hurt' : 'hit');
  },
};
