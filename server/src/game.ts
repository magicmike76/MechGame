import {
  BotBrain,
  type GameEvent,
  type MatchEvent,
  type MatchSetup,
  type MatchStart,
  type NetState,
  NO_INPUT,
  type PlayerInput,
  SIM_DT,
  type Snapshot,
  captureState,
  createMatch,
  diff,
  heldInput,
  keepPresses,
} from '../../shared/src/index.ts';

/** How many inputs a browser may get ahead of the server before the oldest are merged away. */
const MAX_QUEUED_INPUTS = 8;

interface Human {
  playerId: string;
  /** Inputs waiting to be used, oldest first. */
  queue: { seq: number; input: PlayerInput }[];
  /** The last input number used (sent back so the browser knows what it can forget). */
  ack: number;
  connected: boolean;
  /** Plays for them while they're disconnected. */
  standIn: BotBrain | null;
}

/**
 * One match on the server: the authoritative simulation. Bots think here; people's inputs are
 * queued as they arrive and used one per tick. Every few ticks a snapshot goes out: what changed
 * since the previous one, plus the events in between.
 */
export class ServerGame {
  readonly start: MatchStart;
  readonly setup: MatchSetup;
  tick = 0;
  private readonly humans = new Map<number, Human>();
  private readonly lastInputs = new Map<number, PlayerInput>();
  private events: GameEvent[] = [];
  private matchEvents: MatchEvent[] = [];
  /** The state as of the last snapshot sent (deltas are taken from it). */
  private sent: NetState | null = null;

  constructor(start: MatchStart) {
    this.start = start;
    this.setup = createMatch(start.settings, start.environment, start.seed, start.slots);
    start.slots.forEach((slot, i) => {
      const pilot = this.setup.world.pilots.find((p) => p.slot === i);
      if (pilot && slot.playerId) this.humans.set(pilot.id, { playerId: slot.playerId, queue: [], ack: 0, connected: true, standIn: null });
    });
  }

  get world() {
    return this.setup.world;
  }

  get match() {
    return this.setup.match;
  }

  pilotOf(playerId: string): number | null {
    for (const [pilotId, h] of this.humans) if (h.playerId === playerId) return pilotId;
    return null;
  }

  /** People in this match (by player id), with their pilot. */
  people(): { playerId: string; pilotId: number }[] {
    return [...this.humans].map(([pilotId, h]) => ({ playerId: h.playerId, pilotId }));
  }

  input(playerId: string, seq: number, input: PlayerInput): void {
    const pilotId = this.pilotOf(playerId);
    if (pilotId === null) return;
    const h = this.humans.get(pilotId)!;
    if (seq <= h.ack || (h.queue.length > 0 && seq <= h.queue[h.queue.length - 1].seq)) return;
    h.queue.push({ seq, input });
    // Too far ahead (a burst after a hiccup): fold the oldest into the next so no key press is lost.
    while (h.queue.length > MAX_QUEUED_INPUTS) {
      const old = h.queue.shift()!;
      h.queue[0] = { seq: h.queue[0].seq, input: keepPresses(h.queue[0].input, old.input) };
      h.ack = old.seq;
    }
  }

  setConnected(playerId: string, connected: boolean): void {
    const pilotId = this.pilotOf(playerId);
    if (pilotId === null) return;
    const h = this.humans.get(pilotId)!;
    h.connected = connected;
    h.queue = [];
    if (!connected && !h.standIn) {
      h.standIn = new BotBrain(pilotId, this.start.seed * 31 + 97 + pilotId, this.start.settings.difficulty);
    }
    if (connected) h.standIn = null;
  }

  /** One simulation tick. */
  step(): void {
    const { world, match, brains } = this.setup;
    match.update(SIM_DT);
    if (match.running) {
      const inputs = new Map<number, PlayerInput>();
      for (const brain of brains) if (brain) inputs.set(brain.pilotId, brain.think(world, SIM_DT));
      for (const [pilotId, h] of this.humans) {
        let input: PlayerInput;
        if (!h.connected && h.standIn) input = h.standIn.think(world, SIM_DT);
        else {
          const next = h.queue.shift();
          if (next) {
            h.ack = next.seq;
            input = next.input;
          } else input = heldInput(this.lastInputs.get(pilotId) ?? NO_INPUT); // nothing new yet: keep doing the same
        }
        inputs.set(pilotId, input);
      }
      world.step(SIM_DT, inputs);
      for (const [id, input] of inputs) this.lastInputs.set(id, input);
    }
    this.events.push(...world.drainEvents());
    this.matchEvents.push(...match.drainEvents());
    this.tick++;
  }

  /** The snapshot for everyone (a delta), and the whole state for anyone who needs to start from scratch. */
  snapshot(): { delta: Snapshot; full: Snapshot } {
    const state = captureState(this.world, this.match);
    const inputs: Record<string, PlayerInput> = {};
    for (const [id, input] of this.lastInputs) inputs[id] = heldInput(input);
    const acks: Record<string, number> = {};
    for (const [id, h] of this.humans) acks[id] = h.ack;
    const common = { tick: this.tick, events: this.events, matchEvents: this.matchEvents, inputs, acks };
    const delta: Snapshot = this.sent ? { ...common, patch: diff(this.sent, state) } : { ...common, full: state };
    const full: Snapshot = { ...common, full: state };
    this.sent = state;
    this.events = [];
    this.matchEvents = [];
    return { delta, full };
  }

  /** The state as last sent: what someone joining now should start from, before the next delta. */
  lastSent(): Snapshot | null {
    if (!this.sent) return null;
    const acks: Record<string, number> = {};
    for (const [id, h] of this.humans) acks[id] = h.ack;
    return { tick: this.tick, full: this.sent, events: [], matchEvents: [], inputs: {}, acks };
  }
}
