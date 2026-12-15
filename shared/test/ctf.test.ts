import { describe, expect, it } from 'vitest';
import {
  BotBrain,
  FLAG,
  HANGAR_PAD,
  MECHS,
  Match,
  NO_INPUT,
  type Mech,
  type Pilot,
  type PlayerInput,
  SIM_DT,
  TEAM_SETUPS,
  World,
  flagBases,
  teamSetupsFor,
} from '../src/index.ts';
import { emptyMap } from './helpers.ts';

function openMap(size = 100) {
  const map = emptyMap(size, size, 7);
  const a = Math.round(size * 0.15);
  const b = Math.round(size * 0.85);
  // Same corner order as the real generator: 0 top-left, 1 bottom-right, 2 top-right, 3 bottom-left.
  map.spawns = [{ tx: a, ty: a }, { tx: b, ty: b }, { tx: b, ty: a }, { tx: a, ty: b }];
  return map;
}

const input = (over: Partial<PlayerInput> = {}): PlayerInput => ({ ...NO_INPUT, aimDistance: 200, ...over });
const run = (world: World, inputs: Map<number, PlayerInput>, seconds: number) => {
  for (let t = 0; t < seconds; t += SIM_DT) world.step(SIM_DT, inputs);
};

/** Two teams (slots 0 and 1), with flags. */
function ctfWorld() {
  const world = new World(openMap());
  const teams = [0, 1];
  const pilots = teams.map((team, slot) => world.addPilot(slot, `P${slot}`, { team }));
  world.addFlags(flagBases(teams));
  return { world, pilots };
}

/** Put a pilot in a fresh mech at (x, y). */
function drive(world: World, pilot: Pilot, classId: keyof typeof MECHS, x: number, y: number): Mech {
  const mech = world.addMech(classId, pilot.slot, 0);
  Object.assign(mech, { x, y, pilotId: pilot.id });
  Object.assign(pilot, { x, y, mechId: mech.id });
  return mech;
}

const kill = (world: World, mech: Mech) =>
  (world as unknown as { damage: (e: Mech, a: number, x: number, y: number, s: unknown) => void }).damage(mech, 99999, mech.x, mech.y, { pilotId: null, weapon: 'test' });

describe('flags', () => {
  it('stand in front of each base, off the hangar pad and toward the middle', () => {
    const { world } = ctfWorld();
    expect(world.flags).toHaveLength(2);
    for (const [i, flag] of world.flags.entries()) {
      const s = world.spawnPoint(i);
      const ts = world.map.tileSize;
      expect(world.onHangarPad(i, flag.homeX, flag.homeY)).toBe(false);
      expect(Math.hypot(flag.homeX - s.x, flag.homeY - s.y)).toBeLessThan((FLAG.standTiles + 3) * ts);
      expect(flag.state).toBe('home');
      expect(HANGAR_PAD.halfHeight).toBeLessThan(FLAG.standTiles);
    }
    // Flag 0 (top-left base) points down-right, toward the middle.
    expect(world.flags[0].homeX).toBeGreaterThan(world.spawnPoint(0).x);
    expect(world.flags[0].homeY).toBeGreaterThan(world.spawnPoint(0).y);
  });

  it('only mechs can pick up the enemy flag; pilots on foot and own-team mechs cannot', () => {
    const { world, pilots } = ctfWorld();
    const enemyFlag = world.flagOf(1)!;
    // Pilot 0 on foot walks onto the enemy flag: nothing.
    Object.assign(pilots[0], { x: enemyFlag.x, y: enemyFlag.y });
    world.step(SIM_DT, new Map());
    expect(enemyFlag.state).toBe('home');
    // Pilot 1 in a mech on its own flag: nothing.
    drive(world, pilots[1], 'striker', enemyFlag.x, enemyFlag.y);
    world.step(SIM_DT, new Map());
    expect(enemyFlag.state).toBe('home');
    // Pilot 0 in a mech on the enemy flag: taken.
    Object.assign(pilots[1], { mechId: null });
    world.mechs.at(-1)!.pilotId = null;
    const mech = drive(world, pilots[0], 'scout', enemyFlag.x, enemyFlag.y);
    world.step(SIM_DT, new Map());
    expect(enemyFlag.state).toBe('carried');
    expect(enemyFlag.carrierId).toBe(mech.id);
    expect(world.drainEvents().some((e) => e.type === 'flagTaken' && e.team === 1 && e.pilotId === pilots[0].id)).toBe(true);
  });

  it('the carrier is slower and cannot use a jetpack', () => {
    const { world, pilots } = ctfWorld();
    const f = world.flagOf(1)!;
    const mech = drive(world, pilots[0], 'scout', f.x, f.y);
    world.step(SIM_DT, new Map());
    expect(f.state).toBe('carried');
    const x0 = mech.x;
    run(world, new Map([[pilots[0].id, input({ moveX: -1, jet: true })]]), 1.5);
    expect(mech.altitude).toBe(0);
    const speed = (x0 - mech.x) / 1.5;
    expect(speed).toBeLessThan(MECHS.scout.speed * FLAG.carrierSpeed * 1.01);
    expect(f.x).toBe(mech.x);
  });

  it('bringing the enemy flag to your own flag at home scores a capture', () => {
    const { world, pilots } = ctfWorld();
    const theirs = world.flagOf(1)!;
    const own = world.flagOf(0)!;
    const mech = drive(world, pilots[0], 'scout', theirs.x, theirs.y);
    world.step(SIM_DT, new Map());
    expect(theirs.state).toBe('carried');
    // Teleport next to home while home flag is away: no capture.
    own.state = 'dropped';
    own.returnTimer = 99;
    own.x = 50;
    own.y = 50;
    Object.assign(mech, { x: own.homeX, y: own.homeY });
    world.step(SIM_DT, new Map());
    expect(world.statsFor(pilots[0].id).captures).toBe(0);
    // Own flag back home: capture.
    Object.assign(own, { state: 'home', x: own.homeX, y: own.homeY });
    world.step(SIM_DT, new Map());
    expect(world.statsFor(pilots[0].id).captures).toBe(1);
    expect(theirs.state).toBe('home');
    expect(theirs.x).toBe(theirs.homeX);
    expect(world.drainEvents().some((e) => e.type === 'flagCaptured')).toBe(true);
  });

  it('a destroyed carrier drops the flag; a teammate touching it sends it home', () => {
    const { world, pilots } = ctfWorld();
    const f = world.flagOf(1)!;
    const mech = drive(world, pilots[0], 'scout', f.x, f.y);
    world.step(SIM_DT, new Map());
    Object.assign(mech, { x: 800, y: 800 });
    world.step(SIM_DT, new Map());
    kill(world, mech);
    world.step(SIM_DT, new Map());
    expect(f.state).toBe('dropped');
    expect(f.x).toBeCloseTo(800, 0);
    // Team 1's pilot walks onto it on foot.
    Object.assign(pilots[1], { x: f.x, y: f.y });
    world.step(SIM_DT, new Map());
    expect(f.state).toBe('home');
    expect(world.statsFor(pilots[1].id).flagReturns).toBe(1);
  });

  it('climbing out drops the flag, and a dropped flag goes home by itself after 30 s', () => {
    const { world, pilots } = ctfWorld();
    const f = world.flagOf(1)!;
    const mech = drive(world, pilots[0], 'scout', f.x, f.y);
    world.step(SIM_DT, new Map());
    Object.assign(mech, { x: 800, y: 800 });
    world.step(SIM_DT, new Map([[pilots[0].id, input({ interact: true })]]));
    world.step(SIM_DT, new Map());
    expect(f.state).toBe('dropped');
    run(world, new Map(), FLAG.returnSeconds - 1);
    expect(f.state).toBe('dropped');
    run(world, new Map(), 1.5);
    expect(f.state).toBe('home');
  });
});

describe('capture the flag match', () => {
  it('team setups for CTF have exactly two teams, with bases in opposite corners', () => {
    for (const id of teamSetupsFor('ctf')) {
      const teams = TEAM_SETUPS[id].teams;
      expect(new Set(teams).size).toBe(2);
      expect(flagBases(teams)).toEqual([
        { team: 0, slot: 0 },
        { team: 1, slot: 1 },
      ]);
    }
    expect(teamSetupsFor('deathmatch')).toContain('ffa');
    expect(teamSetupsFor('ctf')).not.toContain('ffa');
  });

  it('scores captures and ends at the capture limit', () => {
    const { world, pilots } = ctfWorld();
    const match = new Match(world, { mode: 'ctf', minutes: 10, captureLimit: 2, countdown: 0 });
    world.statsFor(pilots[1].id).kills = 50; // kills don't count in CTF
    world.statsFor(pilots[0].id).captures = 1;
    match.update(1);
    expect(match.phase).toBe('playing');
    expect(match.scoreOf(pilots[0].id)).toBe(1);
    expect(match.standings()[0].team).toBe(0);
    world.statsFor(pilots[0].id).captures = 2;
    match.update(1);
    expect(match.phase).toBe('over');
    expect(match.endReason).toBe('captures');
    expect(match.winner()).toBe(0);
  });

  it('a tie when time runs out goes to sudden death', () => {
    const { world, pilots } = ctfWorld();
    const match = new Match(world, { mode: 'ctf', minutes: 1, countdown: 0 });
    world.statsFor(pilots[0].id).captures = 1;
    world.statsFor(pilots[1].id).captures = 1;
    for (let t = 0; t < 61; t += 0.5) match.update(0.5);
    expect(match.phase).toBe('suddenDeath');
    world.statsFor(pilots[1].id).captures = 2;
    match.update(0.1);
    expect(match.winner()).toBe(1);
  });
});

describe('CTF bots', () => {
  it('an attacking bot takes a mech, grabs the enemy flag and brings it home', () => {
    const world = new World(openMap());
    const bot = world.addPilot(0, 'Bot', { team: 0, bot: true });
    const idle = world.addPilot(1, 'Idle', { team: 1 });
    world.addHangarRoster(0);
    world.addFlags(flagBases([0, 1]));
    const brain = new BotBrain(bot.id, 3, 'normal');
    brain.ctfRole = 'attack';
    // The idle enemy stays out of the way in its hangar.
    const states = new Set<string>();
    for (let t = 0; t < 240 && world.statsFor(bot.id).captures === 0; t += SIM_DT) {
      world.step(SIM_DT, new Map([[bot.id, brain.think(world, SIM_DT)], [idle.id, NO_INPUT]]));
      states.add(brain.state);
    }
    expect(world.statsFor(bot.id).captures).toBe(1);
    expect(states).toContain('attackFlag');
    expect(states).toContain('carryFlag');
  });

  it('a defending bot chases down whoever has its flag', () => {
    const world = new World(openMap());
    const thief = world.addPilot(0, 'Thief', { team: 0 });
    const bot = world.addPilot(1, 'Bot', { team: 1, bot: true });
    world.addFlags(flagBases([0, 1]));
    const theirs = world.flagOf(1)!;
    const thiefMech = drive(world, thief, 'titan', theirs.x, theirs.y);
    drive(world, bot, 'striker', theirs.x + 400, theirs.y);
    world.step(SIM_DT, new Map());
    expect(theirs.state).toBe('carried');
    const brain = new BotBrain(bot.id, 5, 'hard');
    brain.ctfRole = 'defend';
    for (let t = 0; t < 60 && thiefMech.alive; t += SIM_DT) {
      world.step(SIM_DT, new Map([[bot.id, brain.think(world, SIM_DT)], [thief.id, input({ moveX: -0.5, moveY: -0.5 })]]));
    }
    expect(brain.state === 'chaseCarrier' || brain.state === 'returnFlag' || !thiefMech.alive).toBe(true);
    expect(thiefMech.hp).toBeLessThan(thiefMech.maxHp);
  });
});
