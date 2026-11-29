/**
 * Эмоции в бою: боец корчит рожу, над ним пузырь с фразой; своя эмоция
 * по сети уходит сопернику (net.sendEmote), у бота — ответная реакция
 * (_botReact). Частота ограничена EMOTE_COOLDOWN на команду.
 *
 * Кто зовёт: ui/hud/service.js (кнопка эмоций), net/session.js (эмоция
 * соперника), Combat (_botReact — реакция бота на попадание). На
 * симуляцию не влияет.
 */
import { CFG, DEPTH } from '../../config.js';
import { voice } from '../../audio/Voice.js';
import { EMOTE_BY_ID, EMOTE_COOLDOWN } from '../../core/emotes.js';
import { font } from '../../ui/theme.js';

export const Emotes = {
  /**
   * Эмоция команды team: боец корчит рожу, над ним пузырь с фразой. Кто
   * говорит — тот, кто сейчас ходит, если это эта команда; иначе первый
   * живой. Своя эмоция по сети уходит и сопернику.
   */
  showEmote(team, id, { send = false } = {}) {
    const e = EMOTE_BY_ID[id];
    if (!e || this.turn?.state === 'over' && !this.gameOverUi) return false;
    const now = performance.now();
    this._emoteAt ??= {};
    if (now - (this._emoteAt[team] ?? 0) < EMOTE_COOLDOWN) return false;
    this._emoteAt[team] = now;
    const active = this.turn?.activeWorm;
    const w = active?.alive && active.team === team ? active : this.worms.find((x) => x.alive && x.team === team);
    if (!w) return false;
    if (send) this.net?.sendEmote(id);
    w.mood = e.pose;
    this.time.delayedCall(1600, () => { if (w.mood === e.pose) w.mood = null; });
    w.squash = -0.8;
    // Эмоция говорит голосом; если голос занят или не загрузился — щелчок
    if (!voice.say(id, { team })) this.fx.sound('select');

    const t = this.add.text(w.x, w.y - CFG.WORM_H - 64, e.text, font(20, 800, '#1a1408'))
      .setOrigin(0.5, 1).setPadding(12, 6, 12, 6).setBackgroundColor('#ffffff')
      .setDepth(DEPTH.FX + 2).setScale(0.3);
    this.rig.world(t);
    this.tweens.add({ targets: t, scale: 1, duration: 220, ease: 'Back.easeOut' });
    this.tweens.add({
      targets: t, alpha: 0, y: t.y - 18, delay: 1500, duration: 350, onComplete: () => t.destroy(),
    });
    // Пузырь едет за бойцом, пока тот двигается
    const follow = () => { if (t.active && w.alive) t.setPosition(w.x, w.y - CFG.WORM_H - 64 - (t.alpha < 1 ? 18 * (1 - t.alpha) : 0)); };
    this.events.on('update', follow);
    t.once('destroy', () => this.events.off('update', follow));
    return true;
  },

  /**
   * Бот тоже корчит рожи: попал по игроку — смеётся, получил — злится или
   * плачет. Не каждый раз, чтобы не надоедало. Только в бою с ботом.
   */
  _botReact(playerHurt) {
    const botTeam = this.match.teams.findIndex((t) => t.control === 'bot');
    if (botTeam < 0 || this.net || Math.random() > 0.4) return;
    const botAttacked = this.turn.currentTeam === botTeam;
    let id = null;
    if (botAttacked && playerHurt) id = 'laugh';
    else if (!botAttacked && !playerHurt) id = Math.random() < 0.5 ? 'angry' : 'cry';
    if (id) this.time.delayedCall(700, () => this.showEmote(botTeam, id));
  },
};
