/** Проверка механик мастерской и сохранения старых пулов. Без браузера. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { WEAPONS, WEAPONS_BY_ID as W } from '../src/weapons/index.js';
import { arsenalOf, battleLoadout, STANDARD_WEAPON_COUNT } from '../src/core/loadout.js';
import { IMAGES } from '../src/core/assets.js';
import { EN } from '../src/i18n/en.js';
import { CFG } from '../src/config.js';
import { Worm } from '../src/entities/Worm.js';
import { Spring } from '../src/entities/Spring.js';
import { Projectile } from '../src/entities/Projectile.js';
import { ProjectileMotion } from '../src/entities/ProjectileMotion.js';
import { Tactics } from '../src/scenes/game/tactics.js';

const P = (id) => W['work_' + id];
const noop = () => {};
const call = (t, name, fn) => { fn(); console.log(t, name); };
const makeWorm = (x, team, guard = false) => ({
  x, y: 350, centerY: 330, team, health: 80, alive: true, guard, iced: true, frozen: true, impulses: [],
  damage(n) { this.health -= n; }, heal(n) { this.health = Math.min(100, this.health + n); },
  containsPoint(px, py) { return Math.abs(x - px) <= 12 && Math.abs(py - this.centerY) <= 15; },
  applyImpulse(...v) { this.impulses.push(v); },
});
const shot = (w, s, a) => w.fire(s, a.x, a.centerY, 700, 0, a);
const fx = { dust: noop, flare: noop, sound: noop, damageNumber: noop, pickup: noop, healGlow: noop };
const scene = (worms = []) => ({
  match: {mode:'range'}, worms, fx, turn: { currentTeam: 0 }, time: { now: 0 },
  terrain: {
    width: 1400, height: 1200, solidAt: () => false, surfaceYAt: () => 500,
    raycast: () => ({hit: false}),
  },
  drawBeam: noop, tagHit: noop, textures: {exists: () => false}, rig: {world: noop},
});
const priorWater = CFG.WATER_Y;
CFG.WATER_Y = 900;
try {
  const extra = WEAPONS.slice(STANDARD_WEAPON_COUNT, 51);
  assert.equal(extra.length, 10);
  for (const w of WEAPONS) for (const k of [w.name, w.hint, w.tapHint].filter(Boolean)) assert(Object.hasOwn(EN, k), k);
  for (const w of extra) {
    assert.equal(w.startAmmo, 0); assert(w.crateAmmo > 0);
    assert(existsSync(IMAGES[w.iconKey]) && existsSync(IMAGES[w.shotKey]), w.id);
  }
  for (const v of [1,2,3]) for (const seed of [1,42,123456,0xffffffff]) {
    const a=arsenalOf({arsenal:v});
    assert.deepEqual(battleLoadout(seed,WEAPONS,a.pvp,a.count),battleLoadout(seed,WEAPONS.slice(0,41),a.pvp,a.count));
  }
  const a=makeWorm(180,0), b=makeWorm(240,1), ally=makeWorm(230,0);
  const s=scene([a,b,ally]);
  // Включённые правила — ещё 3; у правил 4 в пуле есть стволы мастерской
  assert.equal(arsenalOf({}).count, arsenalOf({}).v < 4 ? 41 : 51);
  const pool = new Set(); for (let sd = 1; sd < 300; sd++) for (const id of battleLoadout(sd, WEAPONS, 12, arsenalOf({arsenal: 4}).count)) pool.add(id);
  for (const w of extra) assert(pool.has(w.id), w.id);
  // Удары — настоящий scene.explode; здесь считаем вызовы и своё действие
  const booms = [];
  s.explode=(x,y,cfg,owner)=>booms.push([x,y,cfg,owner]);
  const last=()=>booms.at(-1)[2];
  call('41','Три семечка',()=>{const spots=[]; s.buildEarth=(...p)=>spots.push(p);P('seedpod').onDetonate(s,{owner:a},250,300);assert.deepEqual(spots,[[204,318,16],[250,300,16],[296,318,16]]);assert(last().damage>40&&last().spareOwn);});
  call('42','Штамп',()=>{const s=scene();const cuts=[], blasts=[];s.terrain.destroyCircle=(...p)=>cuts.push(p);s.explode=(...p)=>blasts.push(p);shot(P('stamp'),s,a,b);assert.equal(cuts.length,2);assert.equal(blasts.length,1);assert.equal(blasts[0][2].damage,48);});
  call('43','Ветродуй',()=>{P('airbell').onDetonate(s,{owner:a},200,330);assert(b.impulses.at(-1)[0]>0);assert.equal(ally.impulses.length,0); s.terrain.raycast=()=>({hit:true});const n=b.impulses.length; P('airbell').onDetonate(s,{owner:a},200,330);assert.equal(b.impulses.length,n);s.terrain.raycast=()=>({hit:false});});
  call('44','Прыгучее семя',()=>{let springs=[];s.addSpring=(...args)=>springs.push(args);P('bounceseed').onDetonate(s,{owner:a,vx:-20},250,460); assert.equal(springs.length,1);assert.deepEqual(springs[0][3],{vx:-310,vy:-560});});
  call('45','Холодная пена',()=>{const effect=(x)=>({x,y:350,alive:true,destroy(){this.alive=false}});s.fire=[effect(190),effect(480)];s.gas=[effect(190)];b.iced=false;P('coldfoam').onDetonate(s,{owner:a},180,350);assert.deepEqual([...s.fire,...s.gas].map(x=>x.alive),[false,true,false]);assert(!b.iced);P('coldfoam').onDetonate(s,{owner:a},b.x,b.centerY);assert(b.iced);});
  call('46','Газировка',()=>{P('fizzlift').onDetonate(s,{owner:a},200,330);assert.equal(b.impulses.at(-1)[0],0);assert(b.impulses.at(-1)[1]<0);});
  call('47','Камертон',()=>{s.worms=[a,b];b.guard=true;shot(P('tuningfork'),s,a,b);assert.equal(last().damage,56);assert.equal(b.guard,false);shot(P('tuningfork'),s,a,b);assert.equal(last().damage,38);s.worms=[a,b,ally];});
  call('48','Попкорн',()=>{let shells=P('popcorn').onDetonate({...s,add:{circle:()=>({setDepth(){return this},setAlpha(){return this},setStrokeStyle(){return this}})}},{owner:a},190,350);assert.deepEqual(shells.map(p=>p.vx),[-230,-115,0,115,230]);assert(shells.every(p=>p.fuseLeft>0));});
  call('49','Грелка',()=>{ally.health=50;ally.iced=true;const n=booms.length;P('firstaid').onDetonate(s,{owner:a},210,330);assert.equal(ally.health,85);assert(!ally.iced&&booms.length===n+1);s.raid={};P('firstaid').onDetonate(s,{owner:a},210,330);assert.equal(booms.length,n+1);s.raid=null;});
  call('50','Калейдоскоп',()=>{const n=booms.length;const s2=scene([a,b]);s2.explode=(...p)=>booms.push(p);shot(P('prism'),s2,a,b);assert.equal(booms.length,n+1);assert.equal(last().damage,51);});
  call('old','Вуду и щит',()=>{const g=scene();const a=makeWorm(100,0), b=makeWorm(170,1,true);g.worms=[a,b];for(const w of [a,b])Object.assign(w,{scene:g,_fateDamage:Worm.prototype._fateDamage??((n)=>n),damage:Worm.prototype.damage,heal:Worm.prototype.heal});a.health=21;b.health=100;shot(W.voodoo,g,a,b);assert.deepEqual([a.health,b.health],[61,60]);g.match.mode='duel';a.health=21;b.health=100;shot(W.voodoo,g,a,b);assert.deepEqual([a.health,b.health],[61,60]);});
  call('old','Батут расходует одно применение',()=>{const scene={match:{mode:'range'},fx,time:{delayedCall:noop},worms:[0,1].map(()=>({alive:true,x:80,y:100,grounded:true,launch(){this.launched=true;}}))};const s=Object.assign(Object.create(Spring.prototype),{alive:true,x:80,y:100,uses:1,launch:{vx:0,vy:-450},scene,cool:new Map(),terrain:{solidInRow:()=>true},view:{setPosition:noop}});s.update(1/60);s.update(1/60);assert.equal(s.uses,0);assert.equal(scene.worms.filter(w=>w.launched).length,1);});
  call('old','Пузырь от монстра лопается',()=>{let flared=false;W.bubble.onDetonate({fx:{flare(){flared=true;}}},{hitWorm:{alive:true}},100,100);assert(flared);});
  call('old','Попрыгунчик не ждёт 12 секунд',()=>{const p=W.banana.projectile;let fired=false;ProjectileMotion._bounce.call({terrain:{normalAt:()=>({x:0,y:-1})},scene:{match:{mode:'range'},fx,rules:{bounce:0.5}},vx:0,vy:80,detonate(){fired=true;}},{x:0,y:0,freeX:0,freeY:-1},p);assert(fired);});
  call('old','Динамит ждёт фитиля рядом с другим бойцом',()=>{
    const s=scene([a,b]);s.projectiles=[];let boom=0;s.explode=()=>boom++;
    s.add={circle:()=>({setDepth(){return this},setAlpha(){return this},setStrokeStyle(){return this},setPosition(){return this},setRotation(){return this},destroy(){}})};
    s.wind=0;s.terrain.solidInRow=()=>false;
    const pr=Object.assign(Object.create(Projectile.prototype),{scene:s,terrain:s.terrain,x:240,y:330,vx:0,vy:0,weapon:W.dynamite,alive:true,owner:a,age:0.016,trailPts:[],_wormOnSegment:()=>({x:240,y:330,w:b}),_pushTrail:noop,detonate(){boom++;}});
    pr._substep(0.016);assert.equal(boom,0);s.match.mode='duel';pr._substep(0.016);assert.equal(boom,0);
  });
  call('old','Авиаудар на широкой карте учитывает ветер',()=>{
    const s=scene();s.wind=300;
    const w=W.airstrike,p=w.missileWeapon.projectile;
    const plan=w.plan(s,a,700,0);
    for(const m of plan.missiles){const g=CFG.GRAVITY*p.gravityScale;const t=(-420+Math.sqrt(420**2+2*g*(plan.t.y-m.y)))/g;assert(Math.abs(m.x+m.vx*t+s.wind*p.windScale*t*t/2-m.landX)<0.001);}
  });
  call('old','Окоп снижает урон и сбрасывается на ходе защиты',()=>{
    const s=scene();const a=Object.assign(makeWorm(100,0),{scene:s,_fateDamage:Worm.prototype._fateDamage??((n)=>n),damage:Worm.prototype.damage});s.worms=[a];
    W.guard.fire(s,0,0,0,0,a);assert(a.guard);
    a.damage(20,'взрыв');assert.equal(a.health,70);
    Tactics.clearGuard.call(s,1);assert(a.guard);Tactics.clearGuard.call(s,0);assert(!a.guard);
    a.damage(20,'взрыв');assert.equal(a.health,50);
  });
  call('old','Окоп не спускает курок дробовика',()=>{const i=WEAPONS.indexOf(W.shotgun);const scene={turn:{activeWorm:{facing:1},weaponIndex:i,ammoOf:()=>1,setWeaponIndex:noop},canAct:()=>true,fireActiveWorm:()=>assert.fail('unexpected shotgun fire')};assert.equal(Tactics.digIn.call(scene),false);});
} finally { CFG.WATER_Y = priorWater; }
