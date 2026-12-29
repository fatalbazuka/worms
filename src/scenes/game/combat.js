/**
 * Бой: выстрел активного бойца, взрыв (земля, предметы, монстры, бойцы,
 * отдача), удар бумерангом, деление ракеты, газ и огонь, мины, батуты,
 * гибель бойца и кто в ней виноват (lastHit → koCause, журнал KO), комбо
 * (выкрик, замедление, бонус).
 *
 * Кто зовёт: releaseCharge/digIn/бот/ui/net (fireActiveWorm — при показе
 * чужого хода через net/protocol.applyCommand); weapons/* и entities/* —
 * explode, addMine, addGas, addSpring, boomerangHit, boomerangCaught, drawBeam; Worm —
 * onWormDied, onWormHurt (BattleStats) → _noteHit; TurnManager —
 * tickHazards; Hud — trySplit; net/session.js — remoteSplit; tools/* —
 * подменяют _impact на экземпляре.
 *
 * ДЕТЕРМИНИЗМ: fireActiveWorm ставит w.facing и отдаёт приказ в сеть
 * (net.begin, captureCommand, onShot, sendShot) ДО weapon.fire, при
 * replaying — мимо canAct; с тактикой у каждого снаряда p.launch. Воронки
 * explode и onWormDied — по целым координатам и в журнале хода (у гибели —
 * {d: номер бойца}, protocol.applyState). Math.random здесь — только
 * голос выстрела.
 *
 * ПОКАЗ ЧУЖОГО ХОДА (replaying, от applyCommand до applyState): взрывы идут
 * настоящей физикой (_replayExplode), но итог — снимок; гибели у зрителя
 * нет (Worm._downInShow, onWormDown), земля — под точкой отката (Terrain.checkpoint).
 *
 * АФФИКС БОЯ (this.battleAffix, entities/BattleAffix.js): onFire запоминает
 * точку выстрела, crater меняет радиус воронки (explode и _replayExplode —
 * одинаково), blastDamage — урон бойцу в _blastWorms. Без аффикса — прежний счёт.
 */
import { CFG, DEPTH, TEAM_NAMES } from '../../config.js';
import { STATE } from '../../core/TurnManager.js';
import { koCause } from '../../core/knockouts.js';
import { Mine } from '../../entities/Mine.js';
import { Spring } from '../../entities/Spring.js';
import { GasCloud, FLOW_NEW } from '../../entities/Gas.js';
import { FirePatch } from '../../entities/Fire.js';
import { WEAPONS, WEAPONS_BY_ID } from '../../weapons/index.js';
import { has } from '../../core/assets.js';
import { captureCommand } from '../../net/protocol.js';
import { trackStep } from '../../net/server.js';
import { haptic } from '../../platform/telegram.js';
import { voice } from '../../audio/Voice.js';
import { COMBO_CAP, COMBO_COINS } from '../../core/daily.js';

/** Звуки порохового выстрела: у ствола — вспышка (fx.muzzle). */
const POWDER = new Set(['shot', 'launch', 'whistle']);

export const Combat = {
  /**
   * Выстрел активного бойца скоростью (vx, vy). Ход сразу переходит
   * дальше (turn.onFired). ДЕТЕРМИНИЗМ: см. шапку файла — приказ уходит
   * в сеть до симуляции.
   */
  fireActiveWorm(vx, vy) {
    const w = this.turn.activeWorm;
    // Показ чужого хода идёт мимо проверки прав: приказ уже состоялся
    // у соперника, наше дело — повторить его на экране.
    const allowed = this.replaying ? this.turn.state === STATE.AIM : this.canAct();
    // Во время отхода от собственного заряда стрелять нельзя: иначе мина
    // превращалась бы в бесплатную добавку к обычному выстрелу. И на лету
    // по тросу тоже: сначала долети.
    if (!allowed || this.turn.retreating || !w || !w.alive || (w.zip && !this.replaying)) return;

    // «Задача дня»: выстрел — попытка в зачёт (game/puzzle.js)
    if (this.match.puzzle && !this.replaying) this._puzzleFired();
    // Выстрел с уроном — потом посмотрим, попал ли (дразнилка на промах)
    if (!this.replaying && (this.turn.weapon?.explosion?.damage ?? 0) > 0) this._turnShot = { team: this.turn.currentTeam, hits: 0 };
    if (!this.replaying) this._blogShot(w);
    // Как стрелял — для трюков: с троса, с батута, откуда
    if (!this.replaying) this._trickShot(w);
    // Свой выстрел — пишем: вдруг выйдет красиво
    if (!this.replaying && !this.isBotTurn() && this.isLocalTeam(this.turn.currentTeam)) this.clip?.start();
    const len = Math.hypot(vx, vy) || 1;
    const nx = vx / len, ny = vy / len;

    // Точка вылета не должна оказаться внутри земли (например, при выстреле
    // вниз себе под ноги) — иначе снаряд «просочится» сквозь ландшафт.
    const ray = this.terrain.raycast(
      w.x, w.centerY,
      w.x + nx * CFG.MUZZLE_OFFSET, w.centerY + ny * CFG.MUZZLE_OFFSET,
    );
    const sx = ray.hit ? ray.freeX : ray.x;
    const sy = ray.hit ? ray.freeY : ray.y;

    w.facing = nx >= 0 ? 1 : -1;
    this.battleAffix?.onFire(w);
    // Приказ уходит наружу до симуляции: сеть должна получить ровно то,
    // что игрок задал, а не то, что из этого вышло локально.
    if (!this.replaying) {
      // Выстрел — это начало хода и для часов дуэли: иначе отход после
      // выстрела (тактика) ждал бы часов, которые ещё стоят
      this.net?.begin?.();
      const cmd = captureCommand(this, vx, vy);
      this.trackRec?.fire();
      this.onShot?.(cmd);
      this.net?.sendShot(cmd);
    }
    // Звук выстрела — свой у ствола (weapon.sound): рёв ракеты, бросок,
    // взмах; '' — у оружия свой звук в fire
    const snd = this.turn.weapon.sound ?? 'shot';
    if (snd) this.fx.sound(snd);
    if (POWDER.has(snd)) this.fx.muzzle(sx, sy, Math.atan2(ny, nx));
    // Иногда стрелок подаёт голос — каждый раз приелось бы за пять ходов.
    // Только украшение: случайность здесь на ход боя не влияет.
    if (Math.random() < 0.3) voice.say('shot', { team: w.team });
    if (!this.replaying && !this.isBotTurn()) {
      haptic('shot');
      trackStep('first_shot', { once: true });
      if (this.slingAim) this._bumpUse('sling');
    }
    const shots = this.turn.weapon.fire(this, sx, sy, vx, vy, w);
    // Тактика: откуда вылетел — ракета взводится не сразу (Projectile.detonate)
    if (this.tactics) for (const p of shots) p.launch = { x: sx, y: sy };
    this.projectiles.push(...shots);
    // След выстрела — только своему игроку на этом устройстве
    if (!this.replaying && !this.isBotTurn() && this.isLocalTeam(this.turn.currentTeam)) {
      this.shotTrace?.onFire(w, vx, vy, shots, this.turn.weapon);
    }
    this.turn.onFired();
    if (!this.replaying && !this.isBotTurn()) this.coach?.onShot();
    this.setCameraManual(false);
    this.followTarget = shots[0] ?? w;
  },

  /**
   * Взрыв: стираем круг из маски, раздаём урон по расстоянию от центра
   * и отбрасываем бойцов вектором от эпицентра. Зовут снаряды, мины,
   * бочки, монстры, события места, тесты.
   *
   * ДЕТЕРМИНИЗМ: воронка — по Math.round(x), Math.round(y) и в оба журнала
   * (explosionLog — ход для снимка, explosionHistory — вся партия); порядок
   * проходов (ящики, заморозка, монстры, предметы, батуты, мины, бойцы) и
   * обход this.worms — как есть. При показе чужого хода (replaying) — свой
   * путь, _replayExplode: та же физика, но мимо журналов и счётчиков.
   */
  explode(x, y, cfg, owner = null) {
    if (this.replaying) { this._replayExplode(x, y, cfg, owner); return; }
    // Воронку режем ровно по целым: у соперника она восстанавливается из
    // журнала, а он целочисленный — на дробных координатах края круга
    // разъезжались бы на пиксель, и земля переставала совпадать.
    const ix = Math.round(x), iy = Math.round(y);
    // Аффикс «Хрупкая земля» — воронка шире (целым радиусом: он в журнале)
    const rad = this.battleAffix ? this.battleAffix.crater(cfg.radius) : cfg.radius;
    // Магнит (pull) землю не трогает: воронки нет — только тяга к точке
    if (cfg.radius > 0) {
      this.explosionLog.push({ x: ix, y: iy, r: rad });
      this.explosionHistory.push({ x: ix, y: iy, r: rad });
      this.terrain.destroyCircle(ix, iy, rad);
      this.fx.explosion(x, y, rad, cfg.fx);
    } else this._pullFx(x, y, cfg.damageRadius);
    this.rig.shake(220, cfg.shake ?? 0.006);

    const mon = this._blastObjects(x, y, cfg, owner);
    const hit = this._blastWorms(x, y, cfg, owner);
    this.net?.noteBoom?.({ x: ix, y: iy, r: cfg.damageRadius, hits: hit.hits, near: Number.isFinite(hit.near) ? Math.round(hit.near) : null });
    // Удар по чудищу ощущается как по бойцу: пауза, наезд, «Бабах!»
    this._impact(x, y, Math.max(hit.ouchDmg, mon), hit.foesHit);
    // Сильно досталось — боец вскрикивает. Царапины молча, иначе «ой» на каждый чих
    if (hit.ouch && hit.ouchDmg >= 25 && !this.gameOverUi) voice.say('hurt', { team: hit.ouch.team });
    // Отдача в руку: задели своего — сильно, чужого — коротко
    if (hit.felt === 2) haptic('hurt');
    else if (hit.felt === 1 || mon > 0) haptic('hit');
    if (hit.felt) this._botReact(hit.felt === 2);
  },

  /**
   * Взрыв в показе чужого хода (replaying) — как настоящий: воронка в миг
   * взрыва, ящики, мины, батуты, бочки (цепочкой), отброс и урон бойцам
   * (_blastObjects, _blastWorms). Авторитетен всё равно снимок в конце хода
   * (net/protocol.applyState), поэтому здесь:
   *   • воронка — под точкой отката земли (Terrain.checkpoint ставит
   *     applyCommand), в журналы хода и партии не пишется: снимок вернёт
   *     землю к точке и вырежет свои воронки;
   *   • гибели нет: смертельный урон и вода — Worm._downInShow (видно
   *     гибель, как у ходившего, а боец жив) — kill приносит снимок;
   *   • счётчики своего игрока (попадания, трюки, «Ни царапины», клип,
   *     кадр для сторис, история хода дуэли) не трогаются: _countHit и
   *     onWormHurt молчат при replaying, noteBoom и _impact не зовутся.
   * На симуляцию ходящего не влияет: у него replaying не поднят.
   */
  _replayExplode(x, y, cfg, owner) {
    const ix = Math.round(x), iy = Math.round(y);
    const rad = this.battleAffix ? this.battleAffix.crater(cfg.radius) : cfg.radius;
    if (cfg.radius > 0) {
      this.terrain.destroyCircle(ix, iy, rad);
      this.fx.explosion(x, y, rad, cfg.fx);
    } else this._pullFx(x, y, cfg.damageRadius);
    this.rig.shake(220, cfg.shake ?? 0.006);
    this._blastObjects(x, y, cfg, owner);
    const hit = this._blastWorms(x, y, cfg, owner);
    // Попадание чувствуется так же, как в своём бою: стоп-кадр, выкрик,
    // вскрик и вибрация — но без кадра для сторис и клипа (это не наш выстрел)
    if (hit.ouchDmg >= 15) {
      this._stop = performance.now() + (hit.ouchDmg >= 45 ? 120 : 70);
      this.rig.punch(hit.ouchDmg >= 45 ? 0.05 : 0.03, 170);
    }
    if (hit.foesHit >= 2) this.fx.callout(x, y - 50, hit.foesHit >= 3 ? 'Тройной!' : 'Дуплет!', hit.foesHit >= 3 ? '#ff8ad4' : '#8ad4ff', hit.foesHit >= 3 ? 40 : 38);
    else if (hit.ouchDmg >= 45) this.fx.callout(x, y - 50, 'Бабах!', '#ffd166', 36);
    if (hit.ouch && hit.ouchDmg >= 25 && !this.gameOverUi) voice.say('hurt', { team: hit.ouch.team });
    if (hit.felt === 2) haptic('hurt');
    else if (hit.felt === 1) haptic('hit');
  },

  /**
   * Взрыв по предметам — в этом порядке: ящики, заморозка бойцов (снежок
   * йети), монстры, эмодзи-предметы, батуты, мины. Магнит (pull) задевает
   * только заморозку и монстров. ДЕТЕРМИНИЗМ: порядок проходов не менять.
   * @returns {number} сколько здоровья бойцы сняли самому задетому чудищу
   */
  _blastObjects(x, y, cfg, owner = null) {
    let mon = 0;
    if (!cfg.pull) {
      for (const c of this.crates) {
        if (c.alive && Math.hypot(c.x - x, c.y - c.h / 2 - y) <= cfg.damageRadius) c.smash();
      }
    }

    // Снежок йети: кого задело — замерзает и пропускает свой следующий ход
    if (cfg.freeze) {
      for (const w of this.worms) {
        if (!w.alive || Math.hypot(w.x - x, w.centerY - y) > cfg.damageRadius) continue;
        if (!w.frozen) this.fx.flare(w.x, w.centerY, 'ice', 1);
        w.frozen = true;
      }
    }

    // Монстрам достаётся так же, как бойцам; Великана не отбрасывает
    for (const m of [...this.monsters]) {
      if (!m.alive) continue;
      const d = Math.max(0, Math.hypot(m.x - x, m.centerY - y) - m.def.w / 4);
      if (d > cfg.damageRadius) continue;
      const dmg = Math.round(cfg.damage * (1 - d / cfg.damageRadius));
      if (!m.def.boss && !m.def.still && cfg.knockback > 0) m.vy = -Math.min(320, cfg.knockback * 0.6);
      // Попал в монстра — это не промах: без дразнилки (turn.js)
      if (dmg > 0 && owner && this._turnShot) this._turnShot.hits++;
      const hp = m.hp;
      m.damage(dmg, { x, y, owner, weapon: this._weaponOf(cfg) });
      if (owner) mon = Math.max(mon, hp - m.hp);
    }

    if (cfg.pull) return mon;
    // Эмодзи-предметы на этажах ломаются, бочки взрываются следом
    this.props?.hit(x, y, cfg.damageRadius * 0.9, true);

    // Батут взрыв ломает
    for (const sp of this.springs) {
      if (sp.alive && Math.hypot(sp.x - x, sp.y - 8 - y) <= cfg.damageRadius * 0.8) sp.destroy();
    }

    // Мина рядом со взрывом детонирует — так получаются цепочки.
    // Подрываем через таймер, а не тут же: рекурсия из explode в explode
    // на длинной цепочке ушла бы в стек.
    for (const m of this.mines) {
      if (!m.alive || Math.hypot(m.x - x, m.y - y) > cfg.damageRadius) continue;
      m.fuse = 0.12;
      m.armed = true;
    }
    return mon;
  },

  /**
   * Взрыв по бойцам: урон по линейному спаду от центра, отброс (магнит —
   * тяга), испуг рядом; команду стрелка святая (cfg.spareOwn) пропускает.
   * Пока идёт проход, _blastBy/_blastCfg говорят _noteHit (Worm.damage →
   * onWormHurt), чей это взрыв и какого оружия.
   * ДЕТЕРМИНИЗМ: обход this.worms по порядку, урон — Math.round.
   * @returns {{felt:number, ouch:object|null, ouchDmg:number, foesHit:number,
   *   hits:Array<[number, number]>, near:number}} felt: 2 — задело своих,
   *   1 — чужих; hits/near — для истории хода дуэли (net.noteBoom)
   */
  _blastWorms(x, y, cfg, owner) {
    // Тактика: невзведённая ракета едва царапает, прямое попадание — сильнее
    // (blastMul ставит Projectile.detonate), отброс всех взрывов слабее
    const mul = this.blastMul ?? 1;
    const knock = (this.tactics ? 0.7 : 1) * Math.min(1, mul);
    // Кто задел — для причины выбывания: снаряд бойца или стихия (null)
    this._blastBy = owner ?? 'env';
    this._blastCfg = cfg;
    let felt = 0;
    let ouch = null, ouchDmg = 0;
    const shooter = owner?.team ?? this.turn.currentTeam;
    let foesHit = 0;
    // Для истории хода дуэли: кого и на сколько задел этот взрыв, а если
    // никого — как далеко был ближайший (разбор «попал, а урона нет»)
    const hits = [];
    let near = Infinity;
    for (const w of this.worms) {
      // down — выбыл в показе чужого хода (у ходившего уже мёртв); вне показа не бывает
      if (!w.alive || w.down) continue;
      // Святая своих не ранит и не толкает (explosion.spareOwn, HolyWeapon)
      if (cfg.spareOwn && w.team === shooter) continue;
      const wx = w.x, wy = w.centerY;
      const d = Math.hypot(wx - x, wy - y);
      if (w.team !== shooter) near = Math.min(near, d);
      // Мимо, но рядом — подпрыгнул от испуга
      if (d > cfg.damageRadius && d < cfg.damageRadius + 130) w.startle();
      if (d > cfg.damageRadius) continue;

      const f = 1 - d / cfg.damageRadius;      // линейный спад от центра
      let dmg = Math.round(cfg.damage * f * mul);
      // Аффикс боя («Сила высоты»): поправка к урону — целым числом
      if (this.battleAffix) dmg = this.battleAffix.blastDamage(dmg, w, owner);

      let nx, ny;
      if (d < 1) { nx = 0; ny = -1; } else { nx = (wx - x) / d; ny = (wy - y) / d; }
      // Магнит тянет и с края круга заметно: иначе в 140 px от точки
      // боец едва шевелился
      const kf = (cfg.pull ? Math.max(0.45, f) : f) * (cfg.pull ? 1 : knock);
      w.applyImpulse(nx * cfg.knockback * kf, ny * cfg.knockback * kf - 70 * kf);

      const hp0 = w.health;
      w.damage(dmg, 'взрыв');
      // «Пати на босса»: друга взрыв не ранит — считаем снятое на деле
      if (this.raid) dmg = Math.max(0, hp0 - w.health);
      if (dmg > 0) {
        hits.push([this.worms.indexOf(w), dmg]);
        felt = Math.max(felt, this.isLocalTeam(w.team) ? 2 : 1);
        this._countHit(w, dmg);
        if (w.team !== shooter && !this.raid) {
          foesHit++;
          if (this._turnShot) this._turnShot.hits++;
        }
      }
      if (dmg > ouchDmg) { ouch = w; ouchDmg = dmg; }
    }
    this._blastBy = undefined;
    this._blastCfg = undefined;
    return { felt, ouch, ouchDmg, foesHit, hits, near };
  },

  /** Магнит: кольца сходятся к точке — видно, куда потянуло. */
  _pullFx(x, y, r) {
    for (let i = 0; i < 3; i++) {
      const ring = this.rig.world(this.add.circle(x, y, r, 0xff5a6e, 0).setStrokeStyle(4, 0xff8a9a, 0.9).setDepth(DEPTH.FX));
      this.tweens.add({
        targets: ring, scale: 0.08, alpha: 0, delay: i * 120, duration: 420, ease: 'Cubic.easeIn',
        onComplete: () => ring.destroy(),
      });
    }
    this.fx.sound('thunk');
  },

  /**
   * Попадание должно чувствоваться: мир на миг замирает (стоп-кадр), по
   * силе удара — выкрик. Двоих-троих разом — «Дуплет!»/«Тройной!» с
   * коротким замедлением и бонусом (_combo); попрыгунчик, задевший врага
   * после отскоков (blastBounces ставит Projectile.detonate), — «Рикошет!».
   */
  _impact(x, y, dmg, foesHit) {
    if (dmg >= 15) {
      this._stop = performance.now() + (dmg >= 45 ? 120 : 70);
      this.rig.punch(dmg >= 45 ? 0.05 : 0.03, 170);
    }
    if (foesHit >= 3) this._combo('Тройной!', '#ff8ad4', x, y - 50, 40);
    else if (foesHit === 2) this._combo('Дуплет!', '#8ad4ff', x, y - 50, 38);
    else if (foesHit && (this.blastBounces ?? 0) >= 2) this._combo('Рикошет!', '#ff6b8a', x, y - 50, 36);
    else if (dmg >= 45) this.fx.callout(x, y - 50, 'Бабах!', '#ffd166', 36);
    if (dmg >= 45 || foesHit >= 2) this.time.delayedCall(120, () => this._grabHighlight(false));
    if (dmg >= 45 || foesHit >= 2) this.clip?.mark(foesHit >= 2 ? 3 : 2);
  },

  /**
   * Красивое попадание (комбо): выкрик над местом — он идёт в запись хода,
   * и зритель увидит его в тот же миг (net/trackRec.js подслушивает
   * fx.callout), — короткое замедление мира и, если выстрел свой
   * (_trickLive: не бот, не показ чужого хода, не хотсит), бонусные монеты
   * в итог боя (battleStats.comboCoins, не больше COMBO_CAP за бой;
   * начисляются вместе с монетами за бой — в пределах дневного лимита боёв,
   * Result.onGameOver). Сам замедлением мир не двигает: только dt своей
   * физики, а итог хода всё равно — снимок.
   */
  _combo(text, color, x, y, size = 36) {
    if (this.replaying || this.fastForward) return;
    this.fx.callout(x, y, text, color, size);
    const until = performance.now() + 420;
    if (!this._slow || this._slow.until < until) this._slow = { until, k: 0.35 };
    if (!this._trickLive()) return;
    const bs = this.battleStats;
    bs.comboCoins = Math.min(COMBO_CAP, (bs.comboCoins ?? 0) + COMBO_COINS);
    bs.combos = (bs.combos ?? 0) + 1;
  },

  /**
   * След мгновенного выстрела: у дробовика и биты снаряда нет, и без
   * линии игрок не понимает, куда вообще пришёлся удар.
   */
  drawBeam(x0, y0, x1, y1, color = 0xffe066, duration = 260) {
    // Луч цепной молнии и куклы вуду — рисованной лентой (fx_chain, fx_voodoo),
    // растянутой от точки до точки. Узнаём по цвету оружия: так формат записи
    // хода (drawBeam подслушивается, net/trackRec.js) не меняется
    const art = color === WEAPONS_BY_ID.chain?.color ? ['fx_chain', 38]
      : color === WEAPONS_BY_ID.voodoo?.color ? ['fx_voodoo', 34] : null;
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (art && len > 4 && has(this, art[0])) {
      const [key, h] = art;
      const src = this.textures.get(key).getSourceImage();
      const img = this.rig.world(this.add.image(x0, y0, key).setOrigin(0, 0.5).setDepth(DEPTH.PROJECTILE)
        .setRotation(Math.atan2(y1 - y0, x1 - x0)).setScale(len / src.width, h / src.height));
      // Молния мерцает, лента вуду — колышется по толщине
      const flick = this.time.addEvent({ delay: 50, loop: true, callback: () => {
        img.setFlipY(Math.random() < 0.5);
        if (key === 'fx_chain') img.setAlpha(0.6 + Math.random() * 0.4);
      } });
      this.tweens.add({
        targets: img, alpha: 0, duration, delay: duration * 0.35, ease: 'Cubic.easeIn',
        onComplete: () => { flick.remove(); img.destroy(); },
      });
      return;
    }
    const g = this.rig.world(this.add.graphics().setDepth(DEPTH.PROJECTILE));
    g.lineStyle(3, color, 0.9).lineBetween(x0, y0, x1, y1);
    g.lineStyle(9, color, 0.25).lineBetween(x0, y0, x1, y1);
    this.tweens.add({
      targets: g, alpha: 0, duration, ease: 'Cubic.easeIn', onComplete: () => g.destroy(),
    });
  },

  /**
   * Бумеранг задел бойца: урон и отброс по ходу полёта. При показе чужого
   * хода — так же, но без трюков и счётчиков (гибель — по снимку, Worm.damage).
   */
  boomerangHit(w, dmg, vx, vy, owner, back = false) {
    this.fx.dust(w.x, w.centerY, 6);
    this.fx.sound('thunk');
    if (this.replaying) {
      w.applyImpulse(Math.sign(vx || 1) * 170, -150);
      w.damage(dmg, 'бумеранг');
      return;
    }
    // Задел врага на обратном пути — трюк «Возвращается!»
    if (back && owner && w.team !== owner.team && this._trickLive()) this._trick.back = true;
    w.applyImpulse(Math.sign(vx || 1) * 170, -150);
    w.damage(dmg, 'бумеранг');
    this._countHit(w, dmg);
    if (owner && w.team !== owner.team) this._impact(w.x, w.centerY, dmg, 1);
  },

  /**
   * Бумеранг вернулся в руки бросившему (ProjectileMotion._boomerangStep):
   * патрон назад его команде. Только у ходившего: зрителю патроны приносит
   * снимок хода (ammo), запись хода — выкрик «Поймал!».
   */
  boomerangCaught(p) {
    const owner = p.owner;
    if (!owner) return;
    this.fx.sound('select');
    if (this.replaying) return;
    const i = WEAPONS.indexOf(p.weapon);
    if (i >= 0) this.turn.addAmmo(i, 1, owner.team);
    this.fx.callout(owner.x, owner.y - 60, 'Поймал!', '#ffd166', 26);
  },

  /** Свой снаряд, который откликается на тап в полёте, или null. */
  _tapProjectile() {
    if (this.replaying || this.isBotTurn() || !this.isLocalTeam(this.turn.currentTeam)) return null;
    return this.projectiles.find((x) => x.alive && (x.weapon.projectile.split || x.weapon.projectile.tapBoom)
      && x.owner === this.turn.activeWorm) ?? null;
  },

  /** Есть ли что тапнуть в полёте (AimController ждёт короткого тапа). */
  canSplit() { return Boolean(this._tapProjectile()); },

  /** Тап в полёте: своя сплит-ракета делится, граната рвётся. @returns {boolean} поймали ли тап */
  trySplit() {
    const p = this._tapProjectile();
    if (!p) return false;
    const t = p.age;
    if (!p.split()) return false;
    haptic('shot');
    this.net?.sendSplit?.({ turn: this.turn.turnNumber, t });
    return true;
  },

  /** Соперник разделил ракету: делим нашу копию в тот же момент полёта. */
  remoteSplit(msg) {
    if (msg.turn !== this.turn.turnNumber) return;
    const p = this.projectiles.find((x) => x.alive && (x.weapon.projectile.split || x.weapon.projectile.tapBoom));
    if (!p) return;
    if (p.age >= msg.t) p.split();
    else p.splitAt = msg.t;
  },

  /** Облако ядовитого газа: оседает и стекает в низину, живёт в сцене несколько ходов. */
  addGas(x, y, cfg, owner = null) {
    const g = new GasCloud(this, Math.round(x), Math.round(y), cfg, owner);
    g.settle(FLOW_NEW);
    this.gas.push(g);
    this.fx.sound('thunk');
  },

  /** Горящее пятно перчика (entities/Fire.js): живёт в сцене несколько ходов. */
  addFire(x, y, cfg, owner = null) {
    this.fire.push(new FirePatch(this, Math.round(x), Math.round(y), cfg, owner));
    this.fx.sound('sizzle');
  },

  /**
   * Огонь у ходящего (GameScene.update, кадр): гаснет без опоры, обжигает
   * стоящих в нём. При показе чужого хода не зовётся — ожоги приходят
   * записью и снимком.
   */
  _burnStep() {
    if (!this.fire.length || this.fastForward || this.waitingPeer || this.turn?.state === STATE.OVER) return;
    // Жжёт только тот, кто ведёт идущий ход: у зрителя в сети (и в дуэли,
    // пока история собирается) ожог пришёл бы второй раз мимо снимка, а
    // гибель необратима
    const net = this.net;
    if (net?.connected && ((net.isDuel && !net.ready) || (net.recTeam ?? net.myTeam) !== this.turn.currentTeam)) return;
    // Кто сдвинулся за кадр в этот ход: огонь жжёт вошедшего, а не стоящего
    // (стоящего — в конце хода, FirePatch.tick). Первый кадр хода — не сдвиг
    const turn = this.turn.turnNumber;
    for (const w of this.worms) {
      const p = w._fireAt;
      w._fireMoved = Boolean(p) && p.turn === turn && (Math.abs(w.x - p.x) > 0.5 || Math.abs(w.y - p.y) > 0.5);
      w._fireAt = { x: w.x, y: w.y, turn };
    }
    for (const f of this.fire) f.step();
    if (this.fire.some((f) => !f.alive)) this.fire = this.fire.filter((f) => f.alive);
  },

  /**
   * Конец хода: огонь жжёт стоящих в нём и стареет на ход, газ травит тех,
   * кто в облаке. Только у того, кто ходил, — при показе чужого хода итог
   * приносит снимок.
   * @returns {boolean} задело ли кого-то (тогда ход ждёт, пока все встанут)
   */
  tickHazards() {
    if (this.replaying) return false;
    // Метки «Маяка» (game/novel.js): дошла до нуля — удар с неба, ход ждёт
    let hit = this._tickMarks?.() ?? 0;
    if (this.fire.length) {
      for (const f of this.fire) hit += f.tick();
      this.fire = this.fire.filter((f) => f.alive);
    }
    if (!this.gas.length) return hit > 0;
    let gassed = 0;
    for (const g of this.gas) gassed += g.tick();
    this.gas = this.gas.filter((g) => g.alive);
    if (gassed) this.fx.sound('hurt');
    return hit + gassed > 0;
  },

  /**
   * Бойца сбили не взрывом (рокировка, пузырь): кто — тому и выбывание,
   * если он потом утонет или разобьётся в этот же ход.
   */
  tagHit(w, owner) {
    if (!w || !owner) return;
    w.lastHit = {
      team: owner.team, weapon: this.turn?.weapon?.name ?? '',
      who: this._whoLabel(owner.team), turn: this.turn?.turnNumber ?? 0,
    };
  },

  /** Поставить мину. Оружие само её не хранит — предмет живёт в сцене. */
  addMine(x, y, weapon, owner, opts = {}) {
    this.mines.push(new Mine(this, x, y, weapon, owner, opts));
  },

  /** Поставить батут (launch — заданный толчок, иначе обычный). */
  addSpring(x, y, owner, launch = null) {
    this.springs.push(new Spring(this, x, y, owner, launch));
  },

  /**
   * Показ чужого хода: боец выбыл (Worm._downInShow — у ходившего в этот миг
   * kill). Видно то же, что у него в onWormDied: выкрик причины, взрыв,
   * воронка, тряска, — но гибель, выбывание и журнал KO придут снимком
   * (applyState → kill → onWormDied без повторной картинки). Воронка — под
   * точкой отката земли, снимок вырежет её сам там, где боец погиб у него.
   */
  onWormDown(worm, cause = '') {
    const ko = koCause({
      cause, hit: worm.lastHit ?? null, turn: this.turn?.turnNumber ?? 0,
      victimTeam: worm.team, tower: Boolean(this.terrain?.tops),
    });
    const y = Math.min(worm.centerY, (CFG.WATER_Y ?? worm.centerY) - 10) - 34;
    this.fx.callout(worm.x, y, ko.text, '#ffe9c2', 22);
    this.fx.explosion(worm.x, worm.centerY, 26);
    this.terrain.destroyCircle(Math.round(worm.x), Math.round(worm.centerY), 22);
    this.rig.shake(160, 0.004);
  },

  /**
   * Боец погиб (Worm.kill; cause — 'утонул', 'взрыв'…): причина в журнал,
   * трюки, замедление и «Решающий!», воронка, конец хода. ДЕТЕРМИНИЗМ:
   * воронка радиуса 22 по целым координатам — снимок (applyState →
   * Worm.kill) повторяет её у соперника.
   */
  onWormDied(worm, cause = '') {
    this._blogWorm(worm, 0, cause === 'утонул' ? 'drown' : 'ko');
    if (this.raid) { this._raidDied(worm, cause); return; }
    // Своя запись хода: у зрителя гибель покажется в этот миг (net/trackRec.js)
    this.trackRec?.died(worm, cause);
    this._noteKo(worm, cause);
    // Трюки: кого добил своим выстрелом и кто из них ушёл в воду; свой
    // выбыл — «Ни царапины» уже не будет (утонувшему урона не наносят)
    if (!this.replaying) {
      if (worm.team === this.myTeamIndex) this._myHurt = true;
      else if (this._trickLive()) {
        this._trick.kills++;
        if (cause === 'утонул') this._trick.drowns++;
      }
      // Комбо: сбит своим выстрелом в воду, двое за выстрел
      const shooter = this.turn.activeWorm;
      if (shooter && worm.team !== shooter.team && this.turn.state !== STATE.AIM) {
        const y = Math.min(worm.centerY, (CFG.WATER_Y ?? worm.centerY) - 10) - 70;
        this._shotKills = (this._shotTurn === this.turn.turnNumber ? this._shotKills : 0) + 1;
        this._shotTurn = this.turn.turnNumber;
        if (this._shotKills === 2) this._combo('Двоих разом!', '#ff8ad4', worm.x, y, 40);
        else if (cause === 'утонул') this._combo('Купание!', '#8ad4ff', worm.x, y, 38);
      }
    }
    // Добивание — главное событие хода: мир замирает на полсекунды. Решающее
    // (команда выбита) — дольше, с наездом камеры и выкриком
    const decisive = this.checkVictory() !== null;
    if (!this.replaying) this._slow = decisive ? { until: performance.now() + 1500, k: 0.2 } : { until: performance.now() + 520, k: 0.28 };
    if (decisive) {
      this.rig.punch(0.14, 900);
      this.fx.callout(worm.x, worm.centerY - 70, 'Решающий!', '#ffd166', 44);
      // Лучший кадр боя — для сторис: чуть позже, чтобы выкрик успел вырасти
      this.time.delayedCall(140, () => this._grabHighlight(true));
      this.clip?.mark(5);
    }
    if (this._myStrike() && worm.team !== this.myTeamIndex) {
      this.battleStats.kills++;
      this.clip?.mark(3);
    }
    if (!this.replaying && worm.team !== this.myTeamIndex) this._taskKill(worm);
    // Выбыл в показе чужого хода — взрыв уже был показан (onWormDown)
    if (!worm.down) this.fx.explosion(worm.x, worm.centerY, 26);
    // Воронка гибели — по целым и в журнал хода (d — номер бойца), по порядку
    // с остальными правками земли: соперник и запись дуэли режут её в тот же
    // миг партии, а не потом по месту из снимка (островок, уехавший после
    // гибели, увозит воронку). Гибель по снимку (protocol.applyState,
    // stateKill) не пишется; 'logged' — воронка уже вырезана по журналу
    const cx = Math.round(worm.x), cy = Math.round(worm.centerY);
    if (this.stateKill !== 'logged') this.terrain.destroyCircle(cx, cy, 22);
    if (!this.stateKill && !this.replaying) {
      const d = this.worms.indexOf(worm);
      this.explosionLog?.push({ x: cx, y: cy, r: 22, d });
      this.explosionHistory?.push({ x: cx, y: cy, r: 22, d });
    }
    if (!worm.down) this.rig.shake(160, 0.004);
    // Ход обрывается, если погиб тот, кто ходит, либо если команда выбита
    // целиком — иначе победа ждала бы истечения 30-секундного таймера.
    if (this.turn.state === STATE.AIM && (this.turn.activeWorm === worm || decisive)) {
      this.turn.endTurn();
    }
  },

  /** Кто задел — словами: свой игрок «ты», бот или человек — «соперник». */
  _whoLabel(team) {
    if (!this._vsOpponent) return TEAM_NAMES[team] ?? '';
    return team === this.myTeamIndex ? 'ты' : 'соперник';
  },

  /**
   * Запомнить, кто задел бойца последним. Падение — следствие удара, автора
   * не меняет. Бита, гиря и бумеранг бьют мимо explode — тогда автор тот,
   * чей ход; монстры, бочки и молнии (взрыв без хозяина) — стихия.
   */
  _noteHit(w, cause) {
    if (cause === 'падение') return;
    const turn = this.turn.turnNumber;
    // Ожог перчика (entities/Fire.js) и газ (Gas.js): виноват тот, кто пустил
    const by0 = this._burnBy ?? this._gasBy;
    if (by0) {
      const o = by0.owner;
      const name = WEAPONS_BY_ID[this._burnBy ? 'pepper' : 'gas']?.name ?? '';
      w.lastHit = o
        ? { team: o.team, weapon: name, who: this._whoLabel(o.team), turn }
        : { team: -1, weapon: 'взрыв', who: null, turn };
      return;
    }
    const by = this._blastBy;
    if (cause === 'кактус' || by === 'env' || (!by && !this.turn.activeWorm)) {
      w.lastHit = { team: -1, weapon: cause === 'кактус' ? 'кактус' : 'взрыв', who: null, turn };
      return;
    }
    const shooter = by?.team !== undefined ? by : this.turn.activeWorm;
    // Мина и ракета живут дольше хода: оружие — по взрыву, а не по руке
    const weapon = this._weaponOf(this._blastCfg);
    w.lastHit = { team: shooter.team, weapon: weapon?.name ?? '', who: this._whoLabel(shooter.team), turn };
  },

  /** Чей это взрыв (мина живёт дольше хода): оружие с таким explosion, иначе — что в руке. */
  _weaponOf(cfg) {
    return (cfg && WEAPONS.find((w) => w.explosion === cfg)) || this.turn.weapon;
  },

  /** Боец выбыл: причина — выкриком у него, строкой в журнал и в итог боя. */
  _noteKo(worm, cause) {
    if (!worm || this.kos.some((k) => k.worm === worm)) return;
    const ko = koCause({
      cause, hit: worm.lastHit ?? null, turn: this.turn?.turnNumber ?? 0,
      victimTeam: worm.team, tower: Boolean(this.terrain?.tops),
    });
    this.kos.push({ worm, team: worm.team, kind: ko.kind, byTeam: ko.byTeam });
    if (this.fastForward) return;    // перемотка истории дуэли — без выкриков
    // Утонувший уже под водой: выкрик — над её кромкой. Выбывший в показе
    // чужого хода свой выкрик уже получил (onWormDown)
    const y = Math.min(worm.centerY, (CFG.WATER_Y ?? worm.centerY) - 10) - 34;
    if (!worm.down) this.fx.callout(worm.x, y, ko.text, '#ffe9c2', 22);
    this.koLog?.add(worm.team, `${TEAM_NAMES[worm.team] ?? ''}: ${ko.text}`);
  },
};
