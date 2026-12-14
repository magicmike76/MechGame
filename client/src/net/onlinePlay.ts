import {
  type GameEvent,
  type MatchEvent,
  type MatchSetup,
  type NetState,
  NO_INPUT,
  type PlayerInput,
  type Plain,
  SIM_DT,
  type Snapshot,
  applyPatch,
  clonePlain,
  restoreState,
} from '@mech/shared';
import type { NetClient } from './connection.ts';

/** Visual corrections fade out over about this long (s). */
const SMOOTH_SECONDS = 0.1;
/** Corrections bigger than this (px) snap instead (respawns, recalls). */
const SNAP_DISTANCE = 80;

/**
 * Playing online, in the browser. The server runs the real match; we run our own copy of it so our
 * pilot moves the instant we press a key (prediction):
 *  - every tick we send our input to the server and step our copy with it (other players and bots
 *    are assumed to keep doing what they last did);
 *  - when a snapshot arrives we load the server's state (which includes our inputs up to the one it
 *    says it has used) and replay the inputs it hasn't used yet on top.
 * Things then usually end up where they already were; where they don't, the picture glides to the
 * corrected spot rather than jumping.
 */
export class OnlinePlay {
  readonly setup: MatchSetup;
  readonly pilotId: number;
  private readonly net: NetClient;
  private state: NetState | null = null;
  private readonly incoming: Snapshot[] = [];
  private readonly pending: { seq: number; input: PlayerInput }[] = [];
  private seq = 0;
  private readonly others = new Map<number, PlayerInput>();
  /** Picture offsets (corrections still fading out), by entity id. */
  private readonly offsets = new Map<number, { x: number; y: number }>();
  private shifted: { e: { x: number; y: number }; dx: number; dy: number }[] = [];
  /** A snapshot has arrived (until then there's nothing to show). */
  ready = false;
  /** Last snapshot arrival (ms), to notice when the server goes quiet. */
  lastSnapAt = 0;

  constructor(net: NetClient, setup: MatchSetup, pilotId: number) {
    this.net = net;
    this.setup = setup;
    this.pilotId = pilotId;
  }

  receive(snap: Snapshot): void {
    this.incoming.push(snap);
    this.lastSnapAt = performance.now();
  }

  /** Inputs not yet confirmed by the server: about the round trip, in ticks. */
  get backlog(): number {
    return this.pending.length;
  }

  /**
   * Loads the snapshots that have arrived (the latest state, with our unconfirmed inputs replayed).
   * Returns what happened on the server since the last call.
   */
  catchUp(): { events: GameEvent[]; matchEvents: MatchEvent[] } {
    const events: GameEvent[] = [];
    const matchEvents: MatchEvent[] = [];
    if (this.incoming.length === 0) return { events, matchEvents };
    let latest: Snapshot | null = null;
    for (const snap of this.incoming.splice(0)) {
      if (snap.full) this.state = clonePlain(snap.full as Plain) as NetState;
      else if (snap.patch && this.state) applyPatch(this.state, snap.patch);
      events.push(...snap.events);
      matchEvents.push(...snap.matchEvents);
      latest = snap;
    }
    if (!this.state || !latest) return { events, matchEvents };
    const { world, match } = this.setup;
    // Where things are drawn now, to glide from there.
    const before = this.positions();
    restoreState(world, match, this.state);
    this.others.clear();
    for (const id in latest.inputs) this.others.set(Number(id), latest.inputs[id]);
    const ack = latest.acks[this.pilotId] ?? 0;
    while (this.pending.length > 0 && this.pending[0].seq <= ack) this.pending.shift();
    if (match.running) for (const p of this.pending) this.simulate(p.input);
    world.drainEvents();
    // Anything that moved because of the correction keeps its old picture position for a moment.
    for (const [id, e] of this.trackedEntities()) {
      const b = before.get(id);
      if (!b) continue;
      const o = this.offsets.get(id) ?? { x: 0, y: 0 };
      const dx = b.x - e.x;
      const dy = b.y - e.y;
      if (Math.hypot(dx, dy) > SNAP_DISTANCE) this.offsets.delete(id);
      else if (Math.abs(dx) + Math.abs(dy) > 0.01) this.offsets.set(id, { x: dx, y: dy });
      else if (o.x === 0 && o.y === 0) this.offsets.delete(id);
    }
    this.ready = true;
    return { events: events.filter((e) => !(e.type === 'shot' && e.ownerId === this.pilotId)), matchEvents };
  }

  /** One tick of our own: send our input to the server and play it straight away. Returns our own shots (to show at once). */
  tick(input: PlayerInput): GameEvent[] {
    this.seq++;
    this.pending.push({ seq: this.seq, input });
    // Don't let an unanswered backlog grow without end (server gone quiet).
    if (this.pending.length > 240) this.pending.shift();
    this.net.send({ type: 'input', seq: this.seq, input });
    this.simulate(input);
    return this.setup.world.drainEvents().filter((e) => e.type === 'shot' && e.ownerId === this.pilotId);
  }

  private simulate(input: PlayerInput): void {
    const inputs = new Map<number, PlayerInput>();
    for (const p of this.setup.world.pilots) inputs.set(p.id, this.others.get(p.id) ?? NO_INPUT);
    inputs.set(this.pilotId, input);
    this.setup.world.step(SIM_DT, inputs);
  }

  /** Before drawing: shift things by their fading corrections. Call endRender() after drawing. */
  beginRender(dt: number): void {
    const fade = Math.exp(-dt / SMOOTH_SECONDS);
    this.shifted = [];
    const entities = this.trackedEntities();
    for (const [id, o] of this.offsets) {
      o.x *= fade;
      o.y *= fade;
      if (Math.abs(o.x) + Math.abs(o.y) < 0.05) {
        this.offsets.delete(id);
        continue;
      }
      const e = entities.get(id);
      if (!e) continue;
      e.x += o.x;
      e.y += o.y;
      this.shifted.push({ e, dx: o.x, dy: o.y });
    }
  }

  endRender(): void {
    for (const s of this.shifted) {
      s.e.x -= s.dx;
      s.e.y -= s.dy;
    }
    this.shifted = [];
  }

  private trackedEntities(): Map<number, { x: number; y: number }> {
    const { world } = this.setup;
    const out = new Map<number, { x: number; y: number }>();
    for (const p of world.pilots) out.set(p.id, p);
    for (const m of world.mechs) out.set(m.id, m);
    for (const c of world.creatures) out.set(c.id, c);
    return out;
  }

  private positions(): Map<number, { x: number; y: number }> {
    const out = new Map<number, { x: number; y: number }>();
    for (const [id, e] of this.trackedEntities()) {
      const o = this.offsets.get(id);
      out.set(id, { x: e.x + (o?.x ?? 0), y: e.y + (o?.y ?? 0) });
    }
    return out;
  }
}
