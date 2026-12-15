import { describe, expect, it } from 'vitest';
import {
  BotBrain,
  CREATURES,
  type Creature,
  type GameEvent,
  MECHS,
  NO_INPUT,
  type Pilot,
  type PlayerInput,
  SIM_DT,
  Terrain,
  World,
  XP,
  generateMap,
} from '../src/index.ts';
import { emptyMap } from './helpers.ts';

function openMap(size = 120, environment: 'jungle' | 'desert' | 'swamp' | 'snow' = 'jungle') {
  const map = emptyMap(size, size, 11);
  map.environment = environment;
  const a = Math.round(size * 0.15);
  const b = Math.round(size * 0.85);
  map.spawns = [{ tx: a, ty: a }, { tx: b, ty: b }, { tx: b, ty: a }, { tx: a, ty: b }];
  return map;
}

const run = (world: World, inputs: Map<number, PlayerInput>, seconds: number, onEvents?: (e: GameEvent[]) => void) => {
  for (let t = 0; t < seconds; t += SIM_DT) {
    world.step(SIM_DT, inputs);
    const events = world.drainEvents();
    onEvents?.(events);
  }
};

const hurt = (world: World, entity: Creature, amount: number, pilotId: number | null) =>
  (world as unknown as { damage: (e: unknown, a: number, x: number, y: number, s: unknown) => void }).damage(entity, amount, entity.x, entity.y, { pilotId, weapon: 'test' });

/** A world with one den; returns its first creature and a pilot standing far away (off its pad). */
function wildWorld(environment: 'jungle' | 'desert' | 'swamp' | 'snow' = 'jungle') {
  const map = openMap(120, environment);
  if (environment === 'swamp') {
    // A pond in the middle for the alligators.
    for (let y = 45; y < 75; y++) for (let x = 45; x < 75; x++) map.terrain[y * map.width + x] = Terrain.DeepWater;
  }
  const world = new World(map);
  const pilot = world.addPilot(0, 'P');
  world.addWildlife('few');
  const c = world.creatures[0];
  const den = world.dens[0];
  // Park the pilot well away from the den and the other creatures.
  Object.assign(pilot, { x: den.x + 1200 > map.width * 16 ? den.x - 1200 : den.x + 1200, y: den.y });
  return { world, pilot, c, den };
}

const near = (pilot: Pilot, x: number, y: number) => Object.assign(pilot, { x, y, spawnShield: 0 });

const nearDen = (world: World, pilot: Pilot, den: { x: number; y: number }, dist: number) => {
  const p = around(world, den, dist);
  near(pilot, p.x, p.y);
};

/** A point `dist` px from the den, in whichever direction stays on the map and off the hangar pads. */
function around(world: World, den: { x: number; y: number }, dist: number): { x: number; y: number } {
  const size = world.map.width * world.map.tileSize;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const x = den.x + Math.cos(a) * dist;
    const y = den.y + Math.sin(a) * dist;
    if (x > 40 && y > 40 && x < size - 40 && y < size - 40 && !world.nearAnyPad(x, y, 60)) return { x, y };
  }
  throw new Error('no spot');
}

describe('wildlife dens', () => {
  it('places the right species for each environment, away from the hangars', () => {
    for (const [env, species, seed] of [['jungle', 'tiger', 5], ['desert', 'scorpion', 6], ['swamp', 'alligator', 7], ['snow', 'wolf', 8], ['city', 'rat', 9]] as const) {
      const map = generateMap(env, seed);
      const world = new World(map);
      world.addWildlife('few');
      expect(world.dens.length).toBeGreaterThanOrEqual(3);
      expect(world.creatures.length).toBe(world.dens.length * CREATURES[species].pack.few);
      for (const den of world.dens) {
        expect(den.species).toBe(species);
        for (let slot = 0; slot < map.spawns.length; slot++) {
          const s = world.spawnPoint(slot);
          expect(Math.hypot(s.x - den.x, s.y - den.y)).toBeGreaterThan(400);
        }
      }
      const many = new World(generateMap(env, seed));
      many.addWildlife('many');
      expect(many.creatures.length).toBeGreaterThan(world.creatures.length);
    }
  });

  it('has none when wildlife is off', () => {
    const world = new World(openMap());
    world.addWildlife('off');
    expect(world.dens).toHaveLength(0);
    expect(world.creatures).toHaveLength(0);
  });
});

describe('creatures', () => {
  it('city rats nest against buildings, run fast and bite softly', () => {
    const map = generateMap('city', 9);
    const world = new World(map);
    world.addWildlife('few');
    expect(world.creatures.every((c) => c.species === 'rat')).toBe(true);
    expect(CREATURES.rat.speed).toBeGreaterThan(CREATURES.tiger.speed);
    expect(CREATURES.rat.damage).toBeLessThan(CREATURES.wolf.damage);
    for (const den of world.dens) {
      const wall = map.props.some((p) => p.kind === 3 && Math.hypot(p.x - den.x, p.y - den.y) < (p.box ? Math.hypot(p.box.hw, p.box.hd) + 40 : 0));
      expect(wall).toBe(true);
    }
  });

  it('wolves hunt as a pack of three: hurt one and the whole pack comes for you', () => {
    const { world, pilot, c } = wildWorld('snow');
    const pack = world.creatures.filter((o) => o.denId === c.denId);
    expect(pack).toHaveLength(3);
    nearDen(world, pilot, world.dens[0], 300);
    hurt(world, c, 5, pilot.id);
    for (const w of pack) {
      expect(w.state).toBe('hunt');
      expect(w.targetId).toBe(pilot.id);
    }
  });

  it('attack a pilot on foot who comes close', () => {
    const { world, pilot, den } = wildWorld();
    nearDen(world, pilot, den, 150);
    let bites = 0;
    run(world, new Map(), 4, (ev) => (bites += ev.filter((e) => e.type === 'creatureAttack').length));
    expect(bites).toBeGreaterThan(0);
    expect(pilot.hp < pilot.maxHp || !pilot.alive).toBe(true);
  });

  it('only chip at mechs', () => {
    const { world, pilot, c, den } = wildWorld();
    const mech = world.addMech('warden', 0, 0);
    Object.assign(mech, { x: den.x + 60, y: den.y, pilotId: pilot.id });
    Object.assign(pilot, { x: mech.x, y: mech.y, mechId: mech.id });
    for (const o of world.creatures) if (o !== c) o.alive = false, (o.respawnTimer = 999);
    run(world, new Map(), 3);
    expect(mech.hp).toBeLessThan(MECHS.warden.maxHp);
    expect(mech.hp).toBeGreaterThan(MECHS.warden.maxHp - 3 * (CREATURES.tiger.damage / CREATURES.tiger.interval) * CREATURES.tiger.mechScale - 20);
  });

  it('never step onto a hangar pad, and leave pilots on it alone', () => {
    const { world, pilot } = wildWorld();
    const s = world.spawnPoint(0);
    const ts = world.map.tileSize;
    near(pilot, s.x + 6 * ts, s.y);
    for (const c of world.creatures) Object.assign(c, { x: s.x + 15 * ts, y: s.y + 2 * ts });
    run(world, new Map(), 5);
    expect(pilot.hp).toBe(pilot.maxHp);
    for (const c of world.creatures) expect(world.nearAnyPad(c.x, c.y)).toBe(false);
  });

  it('give up the chase far from the den and go home', () => {
    const { world, pilot, c, den } = wildWorld();
    nearDen(world, pilot, den, 200);
    run(world, new Map(), 0.5);
    expect(c.state).toBe('hunt');
    nearDen(world, pilot, den, CREATURES.tiger.leash * 1.5);
    run(world, new Map(), 0.2);
    expect(c.state).toBe('return');
    run(world, new Map(), 12);
    expect(c.state).toBe('idle');
    expect(Math.hypot(c.x - den.x, c.y - den.y)).toBeLessThan(140);
  });

  it('give XP when killed and come back to the den later', () => {
    const { world, pilot, c, den } = wildWorld();
    const killed: GameEvent[] = [];
    hurt(world, c, 9999, pilot.id);
    run(world, new Map(), 0.1, (ev) => killed.push(...ev.filter((e) => e.type === 'creatureKilled')));
    expect(c.alive).toBe(false);
    expect(pilot.xp).toBe(XP.creatureKilled);
    run(world, new Map(), CREATURES.tiger.respawnSeconds + 1);
    expect(c.alive).toBe(true);
    expect(c.hp).toBe(c.maxHp);
    expect(Math.hypot(c.x - den.x, c.y - den.y)).toBeLessThan(160);
  });

  it('turn on whoever shoots them', () => {
    const { world, pilot, c, den } = wildWorld();
    nearDen(world, pilot, den, 500);
    hurt(world, c, 10, pilot.id);
    expect(c.state).toBe('hunt');
    expect(c.targetId).toBe(pilot.id);
  });

  it('are hit by bullets', () => {
    const { world, pilot, c, den } = wildWorld();
    for (const o of world.creatures) o.alive = o === c, (o.respawnTimer = 999);
    Object.assign(c, { x: den.x, y: den.y });
    near(pilot, den.x - 200, den.y);
    const hp = c.hp;
    const aim = { ...NO_INPUT, fire: true, aimAngle: 0, aimDistance: 200 };
    run(world, new Map([[pilot.id, aim]]), 0.6);
    expect(c.hp).toBeLessThan(hp);
  });

  it('scorpions poison pilots, which slows them', () => {
    const { world, pilot, den } = wildWorld('desert');
    nearDen(world, pilot, den, 60);
    let poisoned = false;
    run(world, new Map(), 3, () => (poisoned ||= pilot.poisoned > 0));
    expect(poisoned).toBe(true);
    // Walking speed while poisoned, against normal.
    const slowWorld = new World(openMap());
    const a = slowWorld.addPilot(0, 'A');
    const b = slowWorld.addPilot(1, 'B');
    near(a, 900, 700);
    near(b, 900, 900);
    a.poisoned = 5;
    const go = { ...NO_INPUT, moveX: 1, aimDistance: 100 };
    run(slowWorld, new Map([[a.id, go], [b.id, go]]), 1);
    expect(a.x - 900).toBeLessThan((b.x - 900) * 0.7);
  });

  it('alligators hold a pilot in place', () => {
    const { world, pilot, c, den } = wildWorld('swamp');
    expect(world.map.terrain[Math.floor(den.y / 16) * world.map.width + Math.floor(den.x / 16)]).toBe(Terrain.DeepWater);
    near(pilot, c.x + 40, c.y);
    let grabbed = false;
    run(world, new Map(), 3, () => (grabbed ||= pilot.held > 0));
    expect(grabbed).toBe(true);
  });

  it('are shot at by bots they go for', () => {
    const { world, pilot, c, den } = wildWorld();
    pilot.bot = true;
    // Den just outside the bot's hangar, so it doesn't jump home.
    const home = world.spawnPoint(0);
    Object.assign(den, { x: home.x + 420, y: home.y + 300 });
    Object.assign(c, { x: den.x, y: den.y });
    near(pilot, den.x - 250, den.y);
    for (const o of world.creatures) if (o !== c) o.alive = false, (o.respawnTimer = 999);
    const brain = new BotBrain(pilot.id, 3, 'hard');
    let hit = false;
    for (let t = 0; t < 4; t += SIM_DT) {
      world.step(SIM_DT, new Map([[pilot.id, brain.think(world, SIM_DT)]]));
      hit ||= world.drainEvents().some((e) => e.type === 'hit' && e.targetId === c.id);
    }
    expect(hit).toBe(true);
  });
});
