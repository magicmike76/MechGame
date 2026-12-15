import { type GameEvent, type Match, type MatchEvent, type MechClassId, type Pilot, PropKind, type World } from '@mech/shared';
import { audio } from './engine.ts';
import type { SoundName } from './sounds.ts';

/** How heavy each mech sounds (its weapons and its footsteps). */
const MECH_WEIGHT: Record<MechClassId, 'light' | 'medium' | 'heavy'> = {
  scout: 'light',
  striker: 'medium',
  warden: 'medium',
  breaker: 'heavy',
  titan: 'heavy',
};
const STEP: Record<'light' | 'medium' | 'heavy', SoundName> = { light: 'stepLight', medium: 'stepMedium', heavy: 'stepHeavy' };

/**
 * Turns what happens in a match into sound: a GameScene hands it every event, and calls frame()
 * once a frame for footsteps, jetpacks and thrusters (which aren't events).
 */
export class GameAudio {
  /** Bullets fired this frame by each pilot in a mech: several at once is the shotgun. */
  private bulletsByOwner = new Map<number, { x: number; y: number; n: number }>();
  /** Last foot-down count of each mech, and time since each pilot's last step. */
  private readonly mechSteps = new Map<number, number>();
  private readonly pilotSteps = new Map<number, number>();
  private readonly lastAt = new Map<string, number>();
  private countdownShown = -1;

  constructor(
    private readonly world: World,
    private readonly match: Match,
    private readonly me: () => Pilot,
    private readonly propKind: (id: number) => number | undefined,
  ) {}

  /** Not more often than every `seconds` (per key). */
  private every(key: string, seconds: number): boolean {
    const now = performance.now() / 1000;
    if (now - (this.lastAt.get(key) ?? -Infinity) < seconds) return false;
    this.lastAt.set(key, now);
    return true;
  }

  /** Is this id the player or the player's mech? */
  private isMe(id: number | null): boolean {
    const p = this.me();
    return id !== null && (id === p.id || (p.mechId !== null && id === p.mechId));
  }

  event(e: GameEvent): void {
    const w = this.world;
    const at = (x: number, y: number, volume = 1) => ({ x, y, volume });
    switch (e.type) {
      case 'shot': {
        if (e.kind === 'bullet') {
          const pilot = w.pilotById(e.ownerId);
          if (pilot && pilot.mechId !== null) {
            const b = this.bulletsByOwner.get(e.ownerId) ?? { x: e.x, y: e.y, n: 0 };
            b.n++;
            this.bulletsByOwner.set(e.ownerId, b);
            return;
          }
          if (pilot) return void audio.play('rifle', at(e.x, e.y, 0.8));
          const st = w.structureById(e.ownerId);
          if (st) return void audio.play(st.kind === 'flakTurret' ? 'flak' : 'turretMg', at(e.x, e.y));
          return void audio.play('mgHeavy', at(e.x, e.y));
        }
        const sound: Partial<Record<typeof e.kind, SoundName>> = {
          shell: 'cannon',
          rocket: 'rocketLaunch',
          grenade: 'grenadeLaunch',
          rail: 'rail',
          plasma: 'plasma',
          emp: 'empShot',
          mine: 'mineDrop',
          venom: 'venom',
          flame: 'flame',
        };
        const name = sound[e.kind];
        if (name) audio.play(name, at(e.x, e.y));
        return;
      }
      case 'impact': {
        const by: Record<typeof e.surface, SoundName> = { mech: 'metalHit', rock: 'ricochet', tree: 'woodHit', water: 'splash', ground: 'dirtHit', edge: 'dirtHit' };
        audio.play(by[e.surface], at(e.x, e.y));
        return;
      }
      case 'hit':
        if (this.isMe(e.targetId)) {
          if (this.every('hurt', 0.18)) audio.play('hurt', { volume: Math.min(1, 0.5 + e.damage / 60) });
        } else if (e.attackerId === this.me().id && this.every('hitMarker', 0.07)) audio.play('hitMarker');
        return;
      case 'explosion':
        audio.play(e.radius < 30 ? 'explosionSmall' : e.radius < 60 ? 'explosionMedium' : 'explosionBig', at(e.x, e.y));
        return;
      case 'mechDestroyed':
        audio.play('explosionBig', at(e.x, e.y));
        if (e.killerId === this.me().id) audio.play('killConfirm', { delay: 0.15 });
        return;
      case 'destroyed':
        audio.play('explosionMedium', at(e.x, e.y, 0.8));
        return;
      case 'killed':
        if (e.killerId === this.me().id && e.victimId !== this.me().id) audio.play('killConfirm');
        return;
      case 'propDestroyed': {
        const kind = this.propKind(e.propId);
        // Bush, rock, building, car (whose blast plays its own explosion), tree.
        if (kind === PropKind.Car) return;
        const name = kind === PropKind.Bush ? 'rustle' : kind === PropKind.Rock ? 'explosionSmall' : kind === PropKind.Building ? 'collapse' : 'treeFall';
        audio.play(name, at(e.x, e.y, kind === PropKind.Rock ? 0.5 : 1));
        return;
      }
      case 'boarded':
      case 'exited': {
        const m = w.mechById(e.mechId);
        if (m) audio.play('board', at(m.x, m.y, this.isMe(e.pilotId) ? 1 : 0.7));
        return;
      }
      case 'mechReady': {
        const m = w.mechById(e.mechId);
        if (m && m.homeSlot === this.me().slot) audio.play('powerUp');
        return;
      }
      case 'recalled': {
        const p = w.pilotById(e.pilotId);
        if (p) audio.play('recall', at(p.x, p.y));
        return;
      }
      case 'podTaken':
        audio.play('heal', this.isMe(e.targetId) ? {} : at(e.x, e.y, 0.5));
        return;
      case 'pickupTaken':
        audio.play('pickup', e.takerId === this.me().id ? {} : at(e.x, e.y, 0.5));
        return;
      case 'repairKitUsed':
        if (this.isMe(e.mechId)) audio.play('heal');
        return;
      case 'forceField': {
        const m = w.mechById(e.mechId);
        if (m && e.up) audio.play('forceField', at(m.x, m.y, this.isMe(e.mechId) ? 1.2 : 0.9));
        return;
      }
      case 'shieldHit':
        audio.play('shieldHit', at(e.x, e.y));
        return;
      case 'smoke':
        audio.play('smokePop', at(e.x, e.y));
        return;
      case 'emp': {
        const m = w.mechById(e.mechId);
        if (m) audio.play('empHit', at(m.x, m.y));
        return;
      }
      case 'specialEmpty':
        if (this.isMe(e.mechId)) audio.play('empty');
        return;
      case 'levelUp':
        if (e.pilotId === this.me().id) audio.play('levelUp');
        return;
      case 'perkChosen':
        if (e.pilotId === this.me().id) audio.play('confirm');
        return;
      case 'flagTaken':
        audio.play('flagTaken', { volume: e.team === this.me().team ? 1 : 0.7 });
        return;
      case 'flagDropped':
        audio.play('flagDropped', { volume: 0.7 });
        return;
      case 'flagReturned':
        audio.play('flagReturned', { volume: e.team === this.me().team ? 1 : 0.6 });
        return;
      case 'flagCaptured':
        audio.play('flagCaptured');
        return;
      case 'creatureAttack':
        if (this.every(`creature${e.creatureId}`, 1.2)) audio.play(e.species, at(e.x, e.y));
        return;
      case 'creatureKilled':
        audio.play('creatureDeath', at(e.x, e.y));
        return;
      case 'structureBuilt':
      case 'structureUpgraded':
        audio.play('build', at(e.x, e.y, e.pilotId === this.me().id ? 1.2 : 1));
        return;
      case 'structureSold':
        audio.play('sell', at(e.x, e.y));
        return;
      case 'structureDestroyed':
        audio.play(e.kind === 'core' ? 'explosionBig' : 'explosionMedium', at(e.x, e.y, e.kind === 'core' ? 1 : 0.9));
        return;
      case 'coreUpgraded':
        if (e.team === this.me().team) audio.play('powerUp', { volume: 0.7 });
        return;
      case 'coreHit':
        if (e.team === this.me().team && this.every('alarm', 5)) audio.play('alarm');
        return;
      case 'tesla': {
        const p = e.points[0];
        if (p) audio.play('tesla', at(p.x, p.y));
        return;
      }
      case 'buildFailed':
        if (e.pilotId === this.me().id) audio.play('buildFail');
        return;
      case 'raid':
        audio.play('raid', { volume: e.team === this.me().team ? 1 : 0.5 });
        return;
      default:
        return;
    }
  }

  matchEvent(e: MatchEvent): void {
    if (e.type !== 'phase') return;
    if (e.phase === 'playing') audio.play('go');
    else if (e.phase === 'suddenDeath') audio.play('alarm');
    else if (e.phase === 'over') {
      const winner = this.match.winner();
      if (!this.match.competitive) return;
      audio.play(winner !== null && winner === this.me().team ? 'victory' : 'defeat', { delay: 0.3 });
    }
  }

  /** Once a frame: where the camera is, footsteps, jetpacks and thrusters, and the countdown beeps. */
  frame(view: { centerX: number; centerY: number; width: number }, dt: number): void {
    audio.setListener(view.centerX, view.centerY, view.width / 2);

    // Machine guns and shotguns fired by mechs since the last frame.
    for (const [ownerId, b] of this.bulletsByOwner) {
      const mech = this.world.mechById(this.world.pilotById(ownerId)?.mechId ?? null);
      const weight = mech ? MECH_WEIGHT[mech.classId] : 'medium';
      audio.play(b.n >= 4 ? 'shotgun' : weight === 'light' ? 'mgLight' : 'mgHeavy', { x: b.x, y: b.y, volume: this.isMe(ownerId) ? 1 : 0.85 });
    }
    this.bulletsByOwner.clear();

    for (const m of this.world.mechs) {
      if (!m.alive) continue;
      const onGround = m.altitude < 2;
      const steps = Math.floor(m.stride / (m.def.radius * 0.9) / 2);
      const last = this.mechSteps.get(m.id);
      this.mechSteps.set(m.id, steps);
      if (m.moving && onGround && last !== undefined && steps !== last) audio.play(STEP[MECH_WEIGHT[m.classId]], { x: m.x, y: m.y, volume: m.pilotId === this.me().id ? 1 : 0.8 });
      if (m.boosting || (!onGround && m.pilotId !== null)) audio.keepLoop(`thrust${m.id}`, 'thrustLoop', { x: m.x, y: m.y, rate: m.def.radius > 30 ? 0.85 : 1.05 });
    }
    for (const p of this.world.pilots) {
      if (!p.alive || p.mechId !== null) continue;
      if (p.jetting) audio.keepLoop(`jet${p.id}`, 'jetLoop', { x: p.x, y: p.y });
      if (p.moving && p.altitude < 2) {
        const t = (this.pilotSteps.get(p.id) ?? 0) + dt;
        if (t >= 0.28) {
          audio.play('pilotStep', { x: p.x, y: p.y });
          this.pilotSteps.set(p.id, 0);
        } else this.pilotSteps.set(p.id, t);
      }
    }
    audio.endFrame();

    if (this.match.phase === 'countdown') {
      const n = Math.ceil(this.match.countdownLeft);
      if (n !== this.countdownShown && n >= 1 && n <= 3) audio.play('countdown');
      this.countdownShown = n;
    } else this.countdownShown = -1;
  }

  /** Leaving the match: silence the loops. */
  stop(): void {
    audio.stopLoops();
  }
}
