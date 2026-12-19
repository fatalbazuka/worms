/**
 * Ящики: сброс в начале хода (и «Оружейный дождь» каждый шестой ход),
 * что в оружейном ящике, подбор бойцом.
 *
 * Кто зовёт: TurnManager.begin — maybeDropCrate; GameScene.update —
 * _collectCrates; тесты — maybeDropCrate, _crateWeapon.
 *
 * ДЕТЕРМИНИЗМ: всё из turnRng (subRng(seed, номер хода)), у обоих в сети
 * одно: в drop() сначала _crateWeapon (редкость, потом оружие, с правил
 * арсенала 2 — «двойной ли» и второе), потом turnRng.pick(spots). Число и
 * порядок вызовов turnRng для правил арсенала 1 не менять: так доигрываются
 * старые дуэли.
 */
import { CFG } from '../../config.js';
import { Crate } from '../../entities/Crate.js';
import { WEAPONS, WEAPON_RARITY } from '../../weapons/index.js';
import { localWeaponRules } from '../../core/localWeaponRules.js';
import { arsenalOf } from '../../core/loadout.js';

export const Crates = {
  /**
   * Сброс ящика в начале хода (TurnManager.begin, до rollWind).
   * ДЕТЕРМИНИЗМ: места — от земли и декора (оба от зерна), выбор — turnRng.
   */
  maybeDropCrate() {
    const chance = this.rules.crateChance ?? CFG.CRATE_CHANCE;
    if (chance <= 0) return;
    const spots = [];
    const edge = Math.min(200, CFG.WORLD_W * 0.12);
    // Не на впечатанный декор: с кроны дерева или крыши камня ящик не взять.
    // Декор строится от зерна, поэтому точки совпадают у обоих в сети
    const props = this.props?.stamped ?? [];
    for (let x = edge; x < CFG.WORLD_W - edge; x += 24) {
      if (this.terrain.isSpawnable(x)
        && !props.some((q) => Math.abs(q.x - x) < q.size / 2 + CFG.CRATE_W / 2)) spots.push(x);
    }
    if (!spots.length) return;
    const drop = (kind) => {
      if (kind === 'weapon' && localWeaponRules(this) && Array.isArray(this.rules.only)
        && !WEAPONS.some((w, i) => i < arsenalOf(this.rules).count && w.startAmmo !== null
          && this.rules.only.includes(w.id) && (this.tactics || w.id !== 'guard'))) kind = 'health';
      const pick = kind === 'weapon' ? this._crateWeapon() : null;
      const crate = new Crate(this, this.turnRng.pick(spots), kind, pick?.index ?? null, pick?.rarity ?? null, pick?.extra ?? null);
      this.crates.push(crate);
      if (pick?.rarity === 'legendary') this.fx.banner('Легендарный ящик!', '#ffd166', 1600);
    };

    // Оружейный дождь: каждый шестой ход — три оружейных ящика разом
    if (this.turn.turnNumber > 0 && this.turn.turnNumber % 6 === 0) {
      this.fx.banner('Оружейный дождь!', '#8cc8ff', 1600);
      for (let i = 0; i < 3 && this.crates.length < CFG.CRATE_MAX + 3; i++) drop('weapon');
      return;
    }
    if (this.crates.length >= CFG.CRATE_MAX) return;
    if (this.turnRng() > chance) return;
    drop(this.turnRng() < CFG.CRATE_HEALTH_CHANCE ? 'health' : 'weapon');
  },

  /**
   * Что в оружейном ящике: сначала редкость по шансам, потом оружие этой
   * редкости — из первых count стволов реестра (правила арсенала,
   * core/loadout.js arsenalOf). С правил арсенала 2 четверть ящиков —
   * двойные: второе оружие (обычное или редкое, не то же) — extra.
   * ДЕТЕРМИНИЗМ: два вызова turnRng (или randomCrateWeapon); с правил 2 —
   * ещё один на «двойной ли» и, если да, один на второе оружие.
   * @returns {{index:number, rarity:string, extra?:number}}
   */
  _crateWeapon() {
    const rng = this.turnRng;
    const ars = arsenalOf(this.rules);
    const allowed = (w, i) => i < ars.count && w.startAmmo !== null
      && (!this.rules.only || this.rules.only.includes(w.id))
      && (!localWeaponRules(this) || this.tactics || w.id !== 'guard');
    const pool = (rar) => WEAPONS.map((w, i) => ({ w, i }))
      .filter(({ w, i }) => allowed(w, i) && w.rarity === rar);
    // Шансы редкостей: свои у правил арсенала 2 (обычное и так есть на
    // старте — в ящиках чаще редкое), иначе — WEAPON_RARITY
    const odds = ars.odds ?? Object.fromEntries(Object.entries(WEAPON_RARITY).map(([k, v]) => [k, v.odds]));
    let r = rng() * Object.values(odds).reduce((a, x) => a + x, 0);
    let rarity = 'common';
    for (const [k, v] of Object.entries(odds)) {
      r -= v;
      if (r < 0) { rarity = k; break; }
    }
    let list = pool(rarity);
    if (!list.length) { list = pool('common'); rarity = 'common'; }
    if (!list.length && localWeaponRules(this)) {
      list = WEAPONS.map((w, i) => ({ w, i })).filter(({ w, i }) => allowed(w, i));
      if (list.length) {
        const item = list[rng.int(0, list.length - 1)];
        return { index: item.i, rarity: item.w.rarity };
      }
    }
    if (!list.length) return { index: this.turn.randomCrateWeapon(rng), rarity: 'common' };
    const pick = { index: list[rng.int(0, list.length - 1)].i, rarity };
    if (ars.double > 0 && rng() < ars.double) {
      const more = WEAPONS.map((w, i) => ({ w, i }))
        .filter(({ w, i }) => allowed(w, i) && i !== pick.index && (w.rarity === 'common' || w.rarity === 'rare'));
      if (more.length) pick.extra = more[rng.int(0, more.length - 1)].i;
    }
    return pick;
  },

  /** Боец, наступивший на ящик, забирает его. */
  _collectCrates() {
    for (const c of this.crates) {
      if (!c.alive) continue;
      for (const w of this.worms) {
        if (!w.alive || !c.overlapsWorm(w)) continue;
        this._takeCrate(c, w);
        break;
      }
    }
  },

  /** Ящик взят: здоровье или патроны (ящик без начинки — оружие от turnRng). */
  _takeCrate(crate, worm) {
    crate.destroy();
    // Отброшен на ящик в показе чужого хода — не в счёт: итог (патроны,
    // здоровье, ящики) всё равно приносит снимок
    if (worm.team === this.myTeamIndex && !this.replaying) this.battleStats.crates++;
    if (crate.kind === 'health') {
      worm.heal(CFG.CRATE_HEALTH);
      this.fx.pickup(crate.x, crate.y, `+${CFG.CRATE_HEALTH} здоровья`, '#7de07d');
      this.fx.healGlow?.(worm.x, worm.centerY);   // только вид: плюсы вокруг бойца
    } else {
      const i = crate.weaponIndex ?? this.turn.randomCrateWeapon(this.turnRng);
      const w = WEAPONS[i];
      this.turn.addAmmo(i, w.crateAmmo, worm.team);
      const rar = WEAPON_RARITY[w.rarity] ?? WEAPON_RARITY.common;
      this.fx.pickup(crate.x, crate.y, `${w.name} +${w.crateAmmo}`, rar.text);
      // Двойной ящик: второе оружие — строкой ниже
      const x2 = crate.extraIndex != null ? WEAPONS[crate.extraIndex] : null;
      if (x2) {
        this.turn.addAmmo(crate.extraIndex, x2.crateAmmo, worm.team);
        this.fx.pickup(crate.x, crate.y + 22, `${x2.name} +${x2.crateAmmo}`, (WEAPON_RARITY[x2.rarity] ?? WEAPON_RARITY.common).text);
      }
      if (w.rarity === 'legendary' || w.rarity === 'epic') {
        this.fx.callout(crate.x, crate.y - 40, w.rarity === 'legendary' ? 'Легенда!' : 'Эпик!', rar.text, 34);
      }
    }
  },
};
