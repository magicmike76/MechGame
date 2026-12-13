# Mech Arena — Game Design Document (Draft v0.1)

Working title: **Mech Arena**. It's a top-down, web-based battle game. Small pilots run around a large map, climb into mechs, and fight in three modes for up to four players, human or AI.

Items marked **[DECIDE]** are open questions for the project owner.

---

## 1. Core Concept & Scale

| Thing | Real-world scale | On-screen size (proposal) |
|---|---|---|
| Pilot (person) | 5–6 ft | ~12 px |
| Scout mech | ~20 ft | ~44 px |
| Titan mech | ~50 ft | ~110 px |
| Map tile | ~8 ft | 16 px |

- 1 px ≈ 0.5 ft. Pilots look tiny next to mechs, which sells the scale.
- The camera follows the local player and **zooms out when piloting a mech** (more ground to see at speed) and **zooms in when on foot**.
- Maps are larger than the screen (proposal: 200×200 tiles = 3200×3200 px). A minimap sits in the corner.

## 2. The Pilot (On-Foot Layer)

- WASD to move, mouse to aim, left click to shoot a small sidearm.
- Sidearm: fast fire, low damage. It kills pilots in 2–3 hits and does ~1% chip damage to mechs.
- **Mech Bay / Hangar**: each team's spawn has a row of 5 parked mechs. Walk up to one, press **E**, and the pilot climbs in (short animation). This is the mech-selection screen, done inside the world instead of in a menu.
- **Eject**: press E inside a mech to hop out. Proposal: an empty mech stays on the field and anyone can steal it **[DECIDE]**.
- **Mech destroyed**: the pilot is ejected with low health. They can run back to the hangar or get picked off. This makes on-foot combat matter.
- **Pilot killed**: respawns at the team hangar after a delay (proposal: 5 s).

## 3. The Five Mechs

| # | Class | Height | Speed | Armor | Primary | Secondary | Special |
|---|---|---|---|---|---|---|---|
| 1 | **Scout** | 20 ft | ★★★★★ | ★ | Twin machine guns | — | **Jetpack**: hover over water/obstacles, short burst |
| 2 | **Striker** | 28 ft | ★★★★ | ★★ | Heavy machine gun | Light missiles | **Jetpack** (shorter) |
| 3 | **Warden** | 35 ft | ★★★ | ★★★ | Autocannon | Shotgun burst | Shield bubble (blocks frontal fire) |
| 4 | **Breaker** | 42 ft | ★★ | ★★★★ | Flamethrower / laser | Grenade launcher | Stomp (knockback + damages pilots nearby) |
| 5 | **Titan** | 50 ft | ★ | ★★★★★ | Rocket launcher (salvo) | Cannon | Can crush shrubs/small trees, immune to mud slow |

- Small mechs are fast and fragile; big mechs are slow tanks. Speed, turn rate, hitbox size, and armor all scale with height.
- **Jetpack**: hold Space to rise. While airborne the mech ignores terrain slowdown and water, and only flying-capable weapons can hit it at full damage **[DECIDE]**. It drains a fuel bar.
- Mechs have two weapon slots (primary/secondary) plus a special ability.

## 4. Weapon Pickups & Leveling

Weapon crates and upgrade cores spawn around the map on timers.

- **Weapon crates**: swap a weapon slot (e.g. railgun, plasma cannon, mine layer, homing missiles, EMP).
- **Upgrade cores**: +armor, +speed, +damage, +jetpack fuel. Stack up to a level cap.
- **Repair kits**: restore mech HP.
- **Pilot pickups**: a better sidearm, a med kit, a sticky bomb that hurts mechs (so on-foot play has a way to fight back).

Option A (simple): upgrades last until the mech is destroyed.
Option B (deeper): an XP/level system per match. Kills and objectives give XP and levels unlock perks.
**[DECIDE]** Recommendation: start with A, add B later.

## 5. Game Modes

All modes allow killing mechs and pilots, with respawning. Up to 4 players. Any empty slot can be filled by AI.

### 5.1 Deathmatch (timed)
- Free-for-all (or 2v2 **[DECIDE]**).
- Destroy a mech: +100 points. Kill a pilot: +25. Death: no penalty (or −25 **[DECIDE]**).
- Timer: default 10 minutes, configurable 5/10/15/20. Highest score wins and ties go to sudden death.

### 5.2 Capture the Flag (timed)
- 2 teams (2v2, 1v1, or 1v3 with AI). Each team has a base with a flag.
- Touch the enemy flag to pick it up. Bring it to your own flag (which must be at home) to score.
- The carrier is slowed (and can't use a jetpack **[DECIDE]**). If the carrier dies, the flag drops. A teammate touching a dropped flag returns it home. An untouched dropped flag auto-returns after 30 s.
- Question: can a pilot on foot carry the flag? **[DECIDE]** (It makes stealthy on-foot runs a cool tactic.)
- Win by first to N captures (default 3) or most captures when the timer ends (default 15 min).

### 5.3 Base Defense (no timer)
- 2 teams, each with a **Base Core** structure. Destroy the enemy core to win.
- **Resources (credits)**: earned over time and from kills and pickups.
- **Build points** around the base, where a player (on foot, at a build terminal) can buy:
  - **Turrets**: machine-gun turret, rocket turret, flak turret (anti-jetpack), tesla coil.
  - **Traps**: mine fields, tar pits (slow), spike walls, EMP plates (disable mech weapons for a few seconds).
  - **Walls / gates**.
  - **Core upgrades**: armor, regen shield.
- Each item can be upgraded through levels 1→3.
- With no timer, matches could run long. Option: after 20 min, "overtime" starts and the core's shield weakens **[DECIDE]**.

## 6. Environments / Maps

All environments share the same tile system: a terrain layer (affects speed), obstacles (block movement and bullets), and decoration.

| Terrain | Effect |
|---|---|
| Grass/dirt | Normal speed |
| Sand (deep) | −40% speed for mechs, −20% for pilots |
| Shallow water | −30% mechs; pilots swim slowly |
| Deep water | Impassable for walking mechs (jetpack OK), pilots swim |
| Mud | −50% mechs (Titan immune?) |
| Road/rock floor | +10% speed |

**Jungle**: dense trees (block shots, small ones destructible), rocks, rivers, and lakes. Lots of cover and short sight lines.
**Desert**: mostly open, with dunes of deep sand, mesas/rock formations, and a few ruins. Long sight lines favor rockets.
**Swamp**: wet everywhere (a mild slow on all ground), big mud pools, shrubs (destructible, block vision), and murky water. Possibly fog that reduces visibility.

Map creation options:
- Hand-made maps (designed in the free **Tiled** editor), or
- Procedurally generated from a seed per environment, or
- Both: hand-made base layouts with procedural decoration.
**[DECIDE]** Recommendation: procedural first (fast to get variety), hand-made later for competitive maps.

## 7. Players, AI & Multiplayer

- 4 player slots. In single player, the human takes slot 1 and AI fills the other 3.
- **AI bots**: a state machine (Go-to-hangar → Pick mech → Seek pickups / Hunt / Capture flag / Defend / Retreat when damaged) plus A* pathfinding on the tile grid. Difficulty levels: Easy / Normal / Hard.
- **Online multiplayer**:
  - A host creates a **lobby**, which gets a room code. Others join from another computer with the code and pick an open slot. The host can fill empty slots with bots.
  - **Authoritative server** (Node.js + WebSockets) runs the game simulation. Browsers send inputs and receive state, so cheating is hard and the game stays in sync.
  - Client-side prediction + interpolation keeps movement smooth.
  - Single player runs the *same* simulation code locally in the browser. One code path serves both.

## 8. Technology (Recommendation)

| Layer | Choice | Why |
|---|---|---|
| Language | **TypeScript** | Shared types between client & server, fewer bugs |
| Rendering/game client | **Phaser 3** | Mature 2D engine: tilemaps, cameras, sprites, input, audio |
| Build tool | **Vite** | Fast dev server, simple builds |
| Multiplayer server | **Node.js + Colyseus** (WebSocket rooms, state sync) | Purpose-built for room-based browser games |
| Shared game logic | `shared/` package (pure TS, no rendering) | Same simulation in single player & server |
| Art (start) | Generated vector shapes / placeholder sprites | Replace with real sprite art later |
| Hosting | Client: GitHub Pages/Netlify. Server: Render/Fly.io/Railway | Free/cheap tiers to start |

Alternatives considered: PixiJS (rendering only, more DIY), Godot (exports to web but not a pure web stack), raw Canvas (too much reinvention).

## 9. Project Structure (proposal)

```
mech-arena/
  client/        Phaser game: scenes, rendering, input, UI, audio
  server/        Colyseus server: rooms, lobby, authoritative sim
  shared/        Game rules: entities, mechs, weapons, physics, modes, AI, map gen
  assets/        Sprites, tiles, sounds
  docs/          Design docs
```

## 10. Open Questions Summary

1. Can a mech be stolen after its pilot ejects?
2. Deathmatch: free-for-all only, or teams too?
3. Can pilots on foot carry the CTF flag? Can a flag carrier use a jetpack?
4. Base Defense: overtime mechanic to prevent endless games?
5. Leveling: simple pickup upgrades (A) or match XP/perks (B)?
6. Art style: clean vector/neon, pixel art, or semi-realistic painted sprites?
7. Controls: keyboard + mouse only, or also gamepad?
8. Accounts/login: just a nickname + room code, or real accounts with saved stats?
9. Map creation: procedural, hand-made, or both?
10. Is one mech per player at a time okay, or can a team have more mechs than players (e.g. AI-driven drones)?
