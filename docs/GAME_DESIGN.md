# Mike's Mech Madness — Game Design Document (Draft v0.2)

Title: **Mike's Mech Madness**. It's a top-down, web-based battle game. Small pilots run around a large map, climb into mechs, and fight in three modes for up to eight players, human or AI.

Items marked **[DECIDE]** are still open. Decisions made by the project owner are listed in Section 10.

---

## 1. Core Concept & Scale

| Thing | Real-world scale | On-screen size (proposal) |
|---|---|---|
| Pilot (person) | 5–6 ft | ~12 px |
| Scout mech | ~20 ft | ~44 px |
| Titan mech | ~50 ft | ~110 px |
| Map tile | ~8 ft | 16 px |

- 1 px ≈ 0.5 ft. Pilots look tiny next to mechs, which sells the scale.
- **Camera: three-quarter view.** The ground is seen from above, but pilots, mechs, trees and rocks are drawn standing upright, so their sides and height show. Things lower on the screen are drawn in front of things higher up. Trees and large rocks turn see-through while a pilot or mech is behind them. Bullets fly at gun height and are drawn raised above the ground.
- The camera follows the local player and **zooms out when piloting a mech** (more ground to see at speed) and **zooms in when on foot**.
- Maps are larger than the screen (proposal: 200×200 tiles = 3200×3200 px). A minimap sits in the corner.

## 2. The Pilot (On-Foot Layer)

- WASD to move (as fast as the Scout), mouse to aim, left click to shoot a small sidearm.
- **Pilot jetpack**: hold Space on foot to rise and hop over water, mud and bushes (about 2 s of fuel, refills on the ground).
- The pilot is drawn from the front, back and side like the mechs, in a flight suit with the team colour on the chest and shoulders.
- Sidearm: fast fire, low damage. It kills pilots in 2–3 hits and does ~1% chip damage to mechs.
- **Mech Bay / Hangar**: each team has one hangar, shared by all its pilots (so there are only as many hangars as teams, up to 4). It has a row of 5 parked mechs, one of each type; a team of 3 or 4 pilots gets a **big hangar**, a deeper pad with a second row (10 mechs, two of each). Teammates start side by side in front of the bays. Walk up to one, press **E**, and the pilot climbs in (short animation). This is the mech-selection screen, done inside the world instead of in a menu.
- **Eject**: press E inside a mech to hop out. An empty mech stays on the field and **any pilot (friend or enemy) can climb in and take it**.
- **Mech roster & cooldowns**: the team shares its hangar's mechs; each pilot drives one at a time, and bots leave a mech to a teammate on foot who is closer to it. No AI drones: unused mechs just sit in the hangar as options. When a player's mech is **destroyed**, that mech type goes on a **cooldown for that player** and can't be picked again until it's ready. The hangar shows a countdown over it. The player can take any other ready mech in the meantime. **The cooldown is the same for every mech type** (10 s, one setting that can be tuned in playtesting). Ejecting voluntarily or having the mech stolen doesn't trigger a cooldown.
- **Mech destroyed**: the pilot is thrown out at full health and can run back to the hangar for another mech. Pilots on foot score nothing, so bots leave them alone unless they're in the way (within 150 px) or about to climb into a mech.
- **Pilot killed**: respawns at the team hangar after 5 s, with 2 s of spawn protection.
- **Hangars are safe**: a pilot on foot on their own hangar pad can't be hurt, and empty mechs parked on their home pad can't be damaged. This stops spawn camping.
- **No friendly fire**: teammates' shots pass through each other.
- **Return home**: double-tap **R** (or **Home**) on foot to jump straight back to your own hangar. Useful when your mech is destroyed far from base.
- **Hangar repair**: a mech anywhere in its owner's home base (the hangar pad and 5 tiles around it, marked on the ground with a dashed "repair area" outline that glows while repairing) repairs 12% of its armour per second, always: moving, flying or under fire. Pilots on foot there heal 25% a second.
- **Health pods** are scattered around the map. Touching one heals a hurt pilot or mech: green pods (75%) restore half health, gold pods (25%) restore full health. A used pod reappears at a new random spot 12–30 s later. Players at full health don't use them up.

## 3. The Five Mechs

| # | Class | Height | Speed | Armor | Primary | Secondary | Special |
|---|---|---|---|---|---|---|---|
| 1 | **Scout** | 20 ft | ★★★★★ | ★ | Twin machine guns | Rocket pods (limited ammo) | **Jetpack**: hover over water/obstacles, short burst |
| 2 | **Striker** | 28 ft | ★★★★ | ★★ | Heavy machine gun | Light missiles | **Jetpack** (shorter) |
| 3 | **Warden** | 35 ft | ★★★ | ★★★ | Rotary machine gun | Shotgun burst | Ground thrusters; shield bubble (later) |
| 4 | **Breaker** | 42 ft | ★★ | ★★★★ | Heavy rotary gun (hits harder, sprays more) | Grenade launcher | Ground thrusters; stomp (later) |
| 5 | **Titan** | 50 ft | ★ | ★★★★★ | Rocket launcher (salvo) | Cannon | Ground thrusters; crushes trees, immune to mud slow |

- Small mechs are fast and fragile; big mechs are slow tanks.
- **Current numbers** (in `shared/src/mechs/defs.ts`, tuned in playtesting and in bot-vs-bot simulations, see §7f):

| Mech | Height | Armour | Speed (px/s) | Primary (LMB) | Secondary (RMB) | Special |
|---|---|---|---|---|---|---|
| Scout | 20 ft | 300 | 165 | Twin machine guns (7 dmg) | Rocket pods (27 dmg): 8 rounds, reload one every 0.9 s | Jetpack (3 s fuel) |
| Striker | 28 ft | 500 | 135 | Heavy machine gun (14 dmg) | Light missiles (2-rocket salvo every 1.5 s) | Jetpack (2 s fuel) |
| Warden | 35 ft | 720 | 116 | Rotary machine gun (accurate, long range) | Shotgun burst (8 pellets, 300 px) | Thrusters ×1.7 (2.5 s fuel), flattens bushes |
| Breaker | 34 ft | 820 | 103 | Heavy rotary gun (13 dmg, shorter range, more spread) | Grenade launcher (lobbed) | Thrusters ×1.75 (2.2 s), pushes trees over |
| Titan | 40 ft | 1050 | 82 | Rocket salvo (4 × 42 dmg) | Heavy cannon (85 dmg) | Thrusters ×1.8 (2 s), crushes trees, ignores mud |

- **Hit area = the whole body**: shots hit a pilot or mech anywhere on its drawn figure, from the feet to the top, not just at the feet. Shots are tested where they are drawn (lifted by their flight height), so a body is equally easy to hit from above or below on the screen, and a blast counts the same whichever side it came from.
- Breaker and Titan were scaled down 20% from their first size.
- Rockets and grenades come down where you aim; bullets and shells fly on until they hit something.
- **Deep water**: every mech can wade through it at half speed (the legs disappear under the surface). Jetpack mechs can also fly over it. Pilots on foot swim slowly.
- **Ground thrusters** (Warden, Breaker, Titan): hold Space while moving for a burst of speed. The feet stay on the ground; it drains a fuel bar that refills after a short rest, like the jetpack. Thrusting heavies smash trees even faster.
- **Art**: each mech has its own paint scheme (Scout gunmetal and brass, Striker white and yellow, Warden blue and gold, Breaker red, Titan dark steel on tank-track feet). Every mech is drawn from the front (facing down), the back (facing up) and the side. Parked mechs face the camera. Pilots climb in and out at the front, where the canopy opens.
- **Team colour**: once a pilot is inside, the mech's trim stripes and lights turn the pilot's colour (blue, red, yellow or green) and it gets a glowing outline in that colour, so you can tell whose mech is whose. Empty mechs have grey trim.
- The Warden's shield and the Breaker's stomp (Section 3 specials) are planned for a later step. Speed, turn rate, hitbox size, and armor all scale with height.
- **Jetpack**: hold Space to rise. While airborne the mech ignores terrain slowdown and water, and only anti-air weapons (missiles, flak) hit it at full damage; other weapons do reduced damage (proposal, tune in playtesting). It drains a fuel bar. **A mech carrying a flag cannot fly.**
- Mechs have two weapon slots (primary/secondary) plus a special ability.

## 4. Weapon Pickups & Leveling

Pickups lie around the map (about 14 on a full-size map, away from the hangars). A taken pickup comes back somewhere else 18–40 s later, as a new random item of the same kind. Each has a coloured ring on the ground, a name tag when you're close, and a dot on the minimap.

- **Weapon crates** (mechs only; olive crates with a hazard stripe). The weapon replaces the mech's right-click weapon until its shots run out, then the stock secondary comes back:

| Weapon | Shots | What it does |
|---|---|---|
| Railgun | 6 | Hypersonic slug, 120 damage, very long range |
| Plasma cannon | 8 | Slow glowing ball, 85 damage with a big blast; burns trees |
| Homing missiles | 6 salvos of 3 | Steer into enemy mechs ahead of them |
| Mine layer | 6 | Drops a mine behind the mech; arms after 1 s, blows up when an enemy steps close (lasts 45 s) |
| EMP launcher | 4 | Blast knocks out enemy mechs' weapons and thrusters for 4 s and slows them |

- **Upgrade cores** (mechs only; floating crystals): Armour +15%, Speed +7%, Damage +12%, Fuel +30% (tank and refuel) per level, up to level 3 each.
- **Repair**: the health pods (Phase 4) heal pilots and repair mechs.
- **Mech gear** (mechs only; pilots on foot pick nothing up; lost with the mech): **Overdrive core** (weapons fire 20% faster), **Repair kit** (carry up to 2; repairs 35% of max health automatically at 30% or less), and one of two defences used with **G** (controller B), 2 charges a pickup (a pickup of the other kind replaces them, 1 s between uses):
  - **Force field**: a bubble that soaks up damage worth 40% of the mech's max health for 4 s, then gives out.
  - **Smoke screen**: a thick cloud (radius 95) where the mech stands, for 8 s. Nothing inside can be targeted: bots, turrets and homing missiles lose track, and controller aim assist can't lock on. Human players see only grey smoke.
- Bots detour for pickups they can use, fire crate weapons, lay mines when chased, raise force fields under heavy fire close up and drop smoke to cover a retreat or a flag run.

**Decided: both systems.**
- **Mech upgrades** (from pickups) stay on that mech until it is destroyed, then they are lost.
- **Pilot XP & perks**: kills, captures, and objectives earn XP during a match. Each pilot level unlocks a perk choice (e.g. faster hangar entry, +10% mech armor, faster jetpack refuel, better sidearm). Assumption: XP and perks belong to the *pilot* and last for the whole match, even when the mech is destroyed. They reset at the start of the next match.

**Built (Phase 7):**
- XP: 0.04 per point of damage to piloted mechs, +50 for destroying a piloted mech (pilots on foot give nothing), +10 per pickup. Levels at 150 / 350 / 600 / 900 / 1300 / 1800 / 2400 XP (max level 8). Roughly level 3–4 after 5 minutes, 5–6 after 10.
- Each level up offers 3 random perks you don't have yet; press **1 / 2 / 3** to pick (offers wait if you're busy). Bots pick straight away.
- Perks: Quick entry (board 2× faster), Reinforced plating (mech takes 12% less damage), Jet tuning (refuel 60% faster), Rapid cycling (mech weapons reload and cool down 15% faster), Heavy frame (+10% max health on any mech you drive), Quick respawn (2.5 s), Gunner (+10% mech weapon damage), Servo tuning (mechs 8% faster), Scavenger (+50% crate shots, +1 defence charge), Mechanic (hangar repairs 2× faster), Quick return (destroyed mechs back 5 s sooner).
- Crate weapons, cores and gear are lost when the mech is destroyed; XP and perks last the whole match.

## 5. Game Modes

All modes allow killing mechs and pilots, with respawning. Up to 8 players. Any empty seat can be filled by AI.

### 5.1 Deathmatch (timed)
- Team setups: free-for-all (4 or 3), 1v1, 2v2, 1v3, 3v1, 2v1v1, 3v3, 4v4, 2v2v2, 2v2v2v2. One hangar per team: teammates share, extra hangars only for extra teams.
- Destroy a mech **with a pilot inside**: a kill and +100 points (empty parked mechs score nothing). Your mech destroyed with you inside: a death (no point penalty). Pilots taken down on foot don't count as kills or deaths and give no points, XP or credits. Team score is the sum of its members' scores.
- Timer: default 10 minutes, configurable 5/10/15/20. Highest score wins and ties go to sudden death (the next point scored wins; after 3 minutes still tied, it's a draw).
- **Match flow (built, single player):** lobby (mode, environment or random, time limit, team setup, bot difficulty; remembered between visits) → 3-2-1 countdown → match with clock, score, place and "+100" pop-ups → results screen (victory/defeat/draw, team standings, per-pilot score, kills, deaths, damage) → play again on a new map or back to the lobby. Esc pauses, with options to end the match early (results shown) or leave.
- Team setups offered (you are always the first seat): see above. Bots are named after their team colour; the lobby lists each team on one line.
- **Practice** mode: no clock and no winner; N/M/B and 1/2/3 work for testing maps and bots.

### 5.2 Capture the Flag (timed)
- 2 teams (1v1, 2v2, 1v3, 3v1, 3v3, 4v4). Each team has one hangar with a flag, so always two flags.
- Touch the enemy flag to pick it up. Bring it to your own flag (which must be at home) to score.
- The carrier is slowed (and **cannot use a jetpack**). If the carrier dies, the flag drops. A teammate touching a dropped flag returns it home. An untouched dropped flag auto-returns after 30 s.
- **Only mechs can carry a flag.** Pilots on foot cannot pick it up.
- Win by first to N captures (default 3) or most captures when the timer ends (default 15 min).
- **Built (single player):** pick Capture the Flag in the lobby, then the teams (1v1, 2v2, 1v3, 3v1, 3v3, 4v4), captures to win (1/3/5) and the time limit. Each team's flag stand sits about 16 tiles out from that team's hangar, toward the middle of the map. Pick-up and return are by touch (mechs flying high on a jetpack can't grab a flag). A carrier moves at 90% speed. A tie when time runs out goes to sudden death (next capture wins; a draw after 3 minutes). One bot per team guards the flag and the rest attack, taking a route out along a flank (towards a corner with no hangar) so the two teams' attackers don't all meet in the middle. The guard joins the attack while nobody threatens their flag. XP: +20 for taking a flag, +30 for returning one, +150 for a capture.
- The HUD shows the team score, "first to N" and where both flags are; arrows at the screen edge point to flags that are away from home (and to your own stand while you carry). The scoreboard and results show captures (Caps) and returns (Ret).
- Bots get a role: on your team the first bot defends and you are expected to attack; on the other team the first bot attacks. Attackers push to the enemy flag (fighting only what blocks them), escort a teammate who carries, and carry the flag home; defenders guard the stand and fight anything that comes near; everyone chases whoever carries their flag and returns a dropped one.

### 5.3 Base Defense (no timer)
- 2 teams, each with a **base hangar** (originally a separate Base Core structure; changed so the hangar itself is the target). Destroy the enemy hangar to win.
- **Resources (credits)**: earned over time and from kills and pickups.
- **Build points** around the base, where a player (on foot, at a build terminal) can buy:
  - **Turrets**: machine-gun turret, rocket turret, flak turret (anti-jetpack), tesla coil.
  - **Traps**: mine fields, tar pits (slow), spike walls, EMP plates (disable mech weapons for a few seconds).
  - **Walls / gates**.
  - **Core upgrades**: armor, regen shield.
- Each item can be upgraded through levels 1→3.
- **No timer and no overtime.** A match ends only when a base hangar is destroyed or the host ends the game from the menu. Ending early shows the current stats but declares no winner.

**Built (single player):**
- Lobby mode **Base Defense** with the two-team layouts (1v1, 2v2, 1v3, 3v1, 3v3, 4v4); no time limit. Always two bases.
- Each team's hangar is its base (a big hangar's build pads sit around its deeper pad). A **hangar building** (5000 HP, a long hall about 280 px wide) stands along the back edge of the pad, the edge away from the middle of the map, with the mech bays in front of it (bases at the bottom of the map are turned round: bays and building at the bottom of the pad). **10 build pads** ring the pad just outside its edge (4 across the front, 1 on each side, 4 behind), so turrets and traps can cover it from every side. The **hangar terminal** stands on the open half of the pad. The ground around is cleared and dried. In Base Defense shots fly past the empty mechs parked in the bays (they can't be hurt anyway), so they don't shield the building, and raiding wildlife may step onto the pad it's raiding.
- **Credits:** 300 to start, +2 a second, +100 a mech destroyed, +20 a creature, +60 an enemy structure destroyed, +15 a pickup, and 0.1 per point of damage to the enemy hangar.
- Stand on one of your pads (on foot **or in a mech** on the ground) and press **1–7** to build: machine-gun turret (150), rocket turret (250), flak turret (180, goes for things flying on a jetpack; with nothing flying it shoots ground targets for 40% damage), tesla coil (300, lightning that jumps to 2 more targets and knocks mechs out briefly), mine field (120, re-lays its mines), tar pit (100, slows enemies), EMP plate (160, knocks out a mech that steps on it, then recharges). On a built pad, **1** upgrades (to level 3: more HP and +30% damage a level, wider tar, more mines, longer EMP) and **2** sells it (half of what was spent, less if damaged). At the terminal, **1** buys hangar armour (−10% damage a level) and **2** a recharging hangar shield (400 / 800 / 1200).
- Turrets pick the nearest enemy in range and in line of sight (trees and rocks block), turn toward it and fire; their kills count for whoever built them. Friendly bullets pass through your own structures; a pilot's sidearm barely scratches them.
- **Siege:** so a match can't stall forever, from 5 minutes on hangars take more damage: +50% for each minute after that (it was 6 minutes and +35%; bigger teams made matches stall). (Not a timer: nothing ends the match except a hangar falling, or the host.)
- **Wildlife raids:** with wildlife on, every 75 s (first after 90 s) a pack of 2 (4 with lots of dens) leaves its dens and marches on one of the base hangars (the bases take turns), attacking defenders and anything built in its way.
- **HUD:** both hangars' health and shields under the clock, the siege multiplier, credits by the level line, a build menu while you stand on a pad or the terminal (with the turret's range shown), "your hangar is under attack" warnings and an edge arrow to it, an arrow to the enemy hangar, base hangars and structures on the minimap; the scoreboard and results show hangar damage (the score) and things built.
- **Bots:** they spend their credits at their own pads (turrets first, then a mix, then upgrades and hangar upgrades), on foot or from their mech. Attackers knock down turrets in their way and go for the hangar (preferring it once in range); attackers alternate between the two flanks on the way in; defenders guard the front of their pad and shoot raiders; once the siege starts, defenders join the attack unless their hangar is under fire.
- Not built: spike walls, gates. **Walls** were built (three blocks on a pad that stopped enemies, not your own side) but are taken out of the build menu for now: on fixed pads they didn't block much. To be revisited (e.g. walls placed freely around the hangar); their rules and art are still in the code.

### 5.4 Wildlife (built)
Non-mech creatures native to each environment that **attack everyone**, whatever their team, to add more than mech-vs-mech shooting:
- **Jungle: tigers.** Fast pouncers that stalk from the undergrowth and go for pilots on foot.
- **Desert: scorpions.** Armoured, come up out of the sand in groups, poison sting that slows.
- **Swamp: alligators.** Lurk under water/mud, ambush anything wading through, drag pilots under.
- **Snow: wolves.** Always a pack of three from a den among the pines. When one goes for something, or gets shot, the whole pack comes. Quick, with a short lunge; each bite is light, three at once are not.
- **City: rats.** Packs of five or six that pour out of storm drains in the alleys between buildings. Very fast but tiny and weak (22 HP, a nip of 3): a nuisance in numbers, not a threat. Worth about a third of the usual XP, and they don't fill up the kill feed.

**Built:**
- Lobby setting **Wildlife: Off / A few dens / Lots of dens** (default a few; about 4 or 7 dens on a normal map, 2–4 creatures each). Each map gets the creature of its environment.
- **Dens** are placed when the match starts (same seed, same dens): tiger lairs among tree groves, scorpion burrows on open sand, alligator pools at the water's edge (the nest is drawn on the nearest bank). They keep well clear of hangars, flags and each other.
- **Behaviour:** creatures wander near the den and heal there; they hunt the nearest prey they can see, pilots on foot first (a pilot hidden in a bush is only noticed up close), mechs if nothing softer is around (alligators go for anything wading through their water). They chase only so far from the den, then go home. They never set foot on a hangar pad and ignore anyone standing on one. Shooting one makes it come for you.
- **Tiger** (100 HP, fast): leaps at prey from a few metres. **Scorpion** (140 HP, armoured, slower): pincer attack that poisons (a poisoned pilot walks at 55% for 3 s) and spits venom from range. **Alligator** (180 HP): slow on land, quick in water, lies submerged with only its back showing, and its bite holds a pilot in place for a second.
- They do far less to mechs (a light chip) than to pilots: a pilot who fights back beats a small pack, a big pack is deadly. Kills give **+25 XP** (rats about a third; no score). They come back to the den 60 s after being killed, once nobody is standing next to it.
- Bots shoot creatures that come for them or get close.

In **Base Defense** packs raid the bases now and then (see 5.3). Still to come: maybe a pickup dropped now and then.

## 6. Environments / Maps

All environments share the same structure: a tile-based **ground layer** (affects speed) plus freely placed **props** (trees, rocks, bushes) with individual sizes.

- **Props come in many sizes** (saplings to big jungle trees, pebbles to large boulders) and are **grouped like in nature**: tree groves with the largest trees in the middle and bushes around the edge, rock outcrops with one big rock and smaller ones piled around it, bush thickets, plus a few loose trees and stones.
- **Trees can be shot down.** Health grows with size (a small tree takes ~2 pistol hits, a big one ~8; mech weapons much fewer). A destroyed tree topples away from the shooter and leaves a stump that doesn't block. **Rocks can never be destroyed.**
- **Ground with depth:** hill shading from the terrain's elevation, curved natural boundaries, earth banks dropping into water, shoreline foam, water darkening with depth, animated ripples, and upright grass tufts, reeds, ferns and flowers.
- **Only the trunk or rock base blocks movement and bullets.** Canopies don't block, so the map stays open (about 1% of the jungle is blocked). Bushes and pebbles slow pilots but never block.
- Each environment is a small settings table (`JUNGLE`, `DESERT`, `SWAMP`, `SNOW` in `shared/src/map/biomes.ts`): how the ground is laid out, rivers and pools, and how many groves, outcrops and thickets it gets. The city has its own generator (`shared/src/map/city.ts`).

| Terrain | Effect |
|---|---|
| Grass/dirt | Normal speed |
| Sand (dunes) and deep snow | −35% speed for mechs, −20% for pilots |
| Ice (frozen lakes, snow) | Normal speed (+5% pilots), but slippery: you slide on, turn and stop slowly |
| Shallow water | −25% mechs, −30% pilots |
| Deep water | −50% mechs (they wade, jetpacks fly over), pilots swim at −55% |
| Mud | −40% mechs (Titan immune), −40% pilots |
| Hangar floor | +5% mechs, +10% pilots |
| City roads, pavements, park lawns | Normal speed |

**Jungle** ✅: tree groves (incl. palms), mossy rock outcrops, bush thickets, rivers, lakes and mud. Plenty of cover without being a maze.
**Desert** ✅: mostly open, sun-baked cracked earth with long dunes of soft sand (slow), big red sandstone outcrops, saguaro cacti, dead trees and dry scrub, and a few small oases with palms, reeds and a green ring. Long sight lines favour rockets. (Ruins later.)
**Snow** ✅: open snowfields, drifts of deep snow (slow, like sand), wind-scoured frozen ground, stands of snow-laden pines, snow-capped rocks and frosted shrubs. Lakes and rivers are **frozen solid**: you can walk and drive across them, but ice is **slippery**: pilots and mechs keep sliding, and turn and stop slowly. Light snow falls (never thick enough to hide anything). Wolf packs.
**City** (built but hidden from the lobby and random picks until it plays well): a street grid. Five-tile avenues (asphalt with centre lines, zebra crossings and kerbs) cut the map into blocks; each block is buildings (split into lots by alleys), a park (lawn, trees, hedges, sometimes a pond), a car park or a plaza with a fountain and planters. Cars are parked along the kerbs, concrete barriers sit in the roads, rats live in the alleys. No hills or warped edges: everything is square.
- **Buildings** are solid boxes, 2 to 6 storeys tall (brick walk-ups with shops, concrete offices, sandstone apartments, glass towers). They block movement and bullets. Bullets barely chip them (20%); blasts hit them harder (150%). As they weaken they show cracks and smashed windows, then shell holes, soot and a broken roofline; at zero they **collapse** into a cloud of dust and leave a heap of rubble you can walk over (opening a new route). Standing behind one makes it see-through.
- **Cars** (90 HP) block movement and bullets and **explode when destroyed** (55 damage, 64 px), hurting anyone nearby and setting off the cars next to them; the kill goes to whoever destroyed the car. A mech can also crush them by walking into them. They leave a burnt-out wreck.
- Paths between the hangars are always open (blocking props are moved if needed). Bots fight about a third less than in the jungle because buildings give so much cover.
**Swamp** ✅: water everywhere: pools, sluggish channels and murky lakes, wide mud flats, moss-hung cypress trees and stilt-rooted mangroves standing in the shallows, dark mossy rocks, lily pads, reeds and mushrooms. Slow going for everyone. (Fog later.)

Ground boundaries are rounded: the ground type at any point is a weighted vote of the four nearest tiles plus a gentle noise warp, so ponds and dunes get natural outlines instead of square steps. Gameplay uses exactly the same lookup as the picture.

Pick an environment with **M** (next environment) or **N** (new map, random environment), or with `?env=desert` in the address.

Map creation options:
- Hand-made maps (designed in the free **Tiled** editor), or
- Procedurally generated from a seed per environment, or
- Both: hand-made base layouts with procedural decoration.
**Decided: fully procedural.** Every match generates a fresh layout for the chosen environment, with new obstacle, barrier, water/mud/sand, and pickup positions, so no two games play the same. Generation is seeded: in multiplayer the server picks the seed and all clients build the same map. The generator guarantees fairness rules (all bases/hangars reachable, roughly mirrored resources for teams, no spawn blocked).

## 7. Players, AI & Multiplayer

- 4 player slots. In single player, the human takes slot 1 and AI fills the other 3.
- **AI bots** ✅ (`shared/src/ai/`): they produce the same inputs a human does, so they follow the same rules.
  - **Behaviours** (shown in the Tab scoreboard): on foot they *get a mech* (own hangar first, each bot has a favourite type), *grab a health pod* when hurt, *head home* (double-tap) when stranded, or *guard the hangar* when every mech is on cooldown. In a mech they *fight* (hold a good range, circle, shoot, dodge), *hunt* enemies they can't see yet, *retreat* to a pod or their hangar when badly hurt, *repair* on their pad, or *roam* (picking up pods).
  - **Pathfinding**: A* on the tile grid, using how much room each spot has (a Titan needs a wider gap than a pilot) and how slow its ground is, so bots walk round groves, outcrops and lakes. Routes update when trees are cut down.
  - **Difficulty** (keys **1 / 2 / 3**, or `?bots=easy|normal|hard`):

| | Easy (default) | Normal | Hard |
|---|---|---|---|
| Aim | shaky | steadier | sharp |
| Leads moving targets | no | half | fully |
| Reaction to a new target | 1.3 s | 0.8 s | 0.45 s |
| Notices enemies at / hunts up to | 650 / 900 px | 760 / 1500 px | 860 / 2600 px |
| Retreats to heal at | 25% armour | 35% | 40% |
| Dodges when hit | no | no | yes |
| Uses secondary weapon | sometimes | often | almost always |

  - Later: capture-the-flag and base-defence roles, teamwork.
- **Online multiplayer**:
  - A host creates a **lobby**, which gets a room code. Others join from another computer with the code and pick an open slot. The host can fill empty slots with bots.
  - **Authoritative server** (Node.js + WebSockets) runs the game simulation. Browsers send inputs and receive state, so cheating is hard and the game stays in sync.
  - Client-side prediction + interpolation keeps movement smooth.
  - Single player runs the *same* simulation code locally in the browser. One code path serves both.
  - **Built:** Play online (O in the lobby) → nickname (+ "save my stats") → **create a room** (4-letter code, also an invite link `?room=CODE`) or **join** with a code. In the room everyone picks a seat (labelled with its team's hangar); the host sets the mode, environment, time, teams, bots and wildlife and starts; bots fill empty seats (up to 8 people; a room is full when every seat of the chosen team setup is taken). The server (`server/`, Node.js + `ws`) builds the match from the settings, seed and slots exactly as every browser does, runs it at 60 Hz with the bots, and sends a snapshot 20 times a second: only what changed since the last one (about 22–25 KB/s per player with 4 in a match, 38–40 KB/s with 8, compressed; the server uses about 5% of one CPU core for an 8-player match), plus the events in between. Browsers send their input every tick. **Prediction:** each browser plays its own inputs at once on its own copy; on each snapshot it loads the server's state and replays the inputs the server hasn't used yet; others are assumed to keep doing what they last did, and corrections glide in over 0.1 s instead of jumping. The match never pauses online: Esc opens a menu; the host can end the match and, on the results screen, take everyone back to the room. Dropped connections (or a reload) rejoin automatically within 2 minutes; meanwhile a bot plays for you. The server checks every input and setting it gets. Leaving mid-match hands your pilot to a bot (and the host role to someone else).
  - **Stats & Top 10:** at the end of a competitive match the server adds each player's result (if they ticked "save my stats") to a JSON file per nickname: matches, wins, kills, deaths, mechs destroyed, captures, hangars destroyed, score. The Top 10 (most wins, then kills) is on the Play online screen.

## 7b. Sound & Music

- **Built:** all sound is made in the browser with the Web Audio API (`client/src/audio/`): no audio files to download or license. Each effect is a small synthesizer recipe (noise, oscillators, filters, envelopes), built once in the background after the first click (all ~65 in about half a second, usually while still in the lobby). Frequent sounds come in 2–4 variants plus a little random pitch, so repeats don't sound mechanical.
- **Effects:** gunfire by weapon (pilot rifle, light and heavy machine guns, shotgun, cannon, rockets, grenades, railgun, plasma, EMP, mines, turrets, flak), force field hum and hits, smoke screen hiss, explosions by size, impacts by surface (metal, rock ricochet, wood, dirt, water), mech footsteps by weight, pilot footsteps, jetpack and thruster loops, boarding, power-up, recall, pickups, healing, level-up, hit and kill confirmations, CTF horns, creature growls and attacks, building, selling, tesla, hangar alarm, raid horn, countdown, victory and defeat.
- **On the map:** sounds get quieter with distance from the middle of the screen and pan left/right; your own sounds play at full volume. Limits per sound and overall (48 at once) keep big fights clean, and a compressor keeps them loud without clipping.
- **Ambience** per environment (jungle insects and birds, desert wind, swamp frogs, cold snow wind, city traffic with a far-off siren); a deep rumble when a building collapses; rat squeaks.
- **Music,** composed as it plays: a calm theme in the menus, a driving one (108 BPM, D minor) in matches with drums, bass, pads, arpeggio and a lead line; the arrangement changes every 8 bars. It stops at the final whistle for the victory/defeat fanfare.
- **Settings:** music and effects volume in the lobby (saved in the browser); **V** mutes everything anywhere.

## 7c. Controller

- **Built:** Xbox-style controllers through the browser's standard Gamepad API (`client/src/input/gamepad.ts`), no setup: left stick moves (analog speed), right stick aims (a full push reaches near the edge of the view at any zoom; let go and the aim stays). RT/LT fire, A jetpack/thrusters, X board, B force field / smoke screen, LB twice home, D-pad ↑ ↓ + Y for the build and perk menus (the chosen line is highlighted), D-pad ← → zoom, View scoreboard, Menu pause. Keyboard/mouse work at the same time; whichever was used last aims (a drawn crosshair replaces the mouse cursor while the controller aims).
- **Aim assist** (controller only): the aim leans onto the best enemy within about 10° of where the stick points (wider up close), at its distance, so grenades land on it.
- **Rumble** when hit, near explosions, losing your mech and firing heavy weapons (where the browser supports it).
- Lobby, pause menu, results and the online screen work with the controller; typing a nickname or code still needs a keyboard.

## 7d. Menus & Settings

- **Built:** a Settings screen over the lobby (S / controller X) or a match (pause menu O / controller B; online the match keeps going underneath): **Sound** master, music, effects; **Controller** aim assist off/low/normal/strong (how wide it looks and how hard it pulls), right-stick reach short/normal/far, rumble; **Screen** shake, damage numbers, controls help at match start, map seed & FPS. Reset to defaults. A **Controls** page lists every action for keyboard & mouse and controller. Saved in the browser (`client/src/prefs.ts`; volumes with the sound engine). Mouse, keyboard and controller all work in it.
- Lobby: Play online, Settings and Controls buttons under Start.
- **Top 10:** online matches the host ends early aren't saved (the results say so), so a win can't be banked by ending a match while ahead.

## 7e. Effects & Animation

- **Explosions** play in stages: a white-hot flash, a fireball cooling from yellow to deep red, a shockwave ring along the ground, sparks and debris thrown in arcs, flames burning down into soot, then grey smoke and drifting embers. A scorch mark stays on the ground.
- **Guns**: every shot has a muzzle flash (hot core, flame cone, sparks). Bullets and cannon shells leave glowing tracers. Rockets trail exhaust flame and a smoke plume. Ricochets throw sparks.
- **Mechs** flash white when hit (at most every 0.2 s, so steady fire doesn't strobe), then glow red briefly. Weapons kick back when fired: the arm in side view, the whole body in front and back views. Walk cycles have 8 frames.
- **Mech look**: every plate is painted with bevels, seams and rivets, stencils, a metal sheen, shading low on each part, grime streaks and fine scratches, then lit from the upper left with a dark edge lower right. Mechs show their damage: below 70% health the paint is chipped at the edges and scratched; below 35% they are dented, scorched and rusty, with cracked glass. The worn looks are painted in the background after the match starts (the clean look shows until they are ready).
- **Mech movement**: mechs stomp: each footfall drops the body with a jolt and kicks up dust (snow, sand or grit by biome); heavier classes jolt more. The body rolls from side to side as it walks and leans into the direction of travel. Vents puff steam now and then, more after firing, and constantly below 35% health. Guns and cannons eject spent casings.
- **Screen shake** happens only when your own mech is destroyed (and can be turned off in Settings).
- **A destroyed mech** blows up, then has 2–3 more blasts as its ammo cooks off. The wreck burns for a few seconds and smokes until it fades.
- **Screen**: each biome has a light colour grade (warm desert, muted swamp, lush jungle, cold snow, slightly muted city) and a soft vignette. Damage shows as soft red edges, brightest toward where the hit came from.

## 7f. Balance

Tuned with headless bot-vs-bot simulations (hard bots, all three environments): hundreds of 10-minute matches per mode, plus thousands of 1-on-1 mech duels, measuring damage dealt vs taken, kills, survival time and wins by slot and team.

- **Fairness fix:** shots and blasts used to be tested against the ground position, which let shots fired *down* the screen reach a body a whole mech-height early. The top-left player (slot 0, the human in single player) won ~40% of 4-player free-for-alls instead of 25%. Now ~25% each.
- **Mechs:** Striker tougher (500 armour) with a stronger gun and faster missiles; Warden 720 armour with a shotgun that's worth using; the Breaker got its own heavier, shorter-ranged rotary gun so it no longer simply outclasses the Warden; Titan trimmed (1050 armour, rockets 42, cannon 85); Scout's damage trimmed (it was the most efficient mech).
- **Capture the Flag:** bots almost never scored (0.1 captures a match, most matches stuck in endless sudden death). Bot defenders now join the attack when it's safe, carriers move at 90%, flags stand a bit further out, and sudden death has a 3-minute limit.
- **Flak turret** also fires at ground targets (40% damage) when nothing flies, instead of sitting idle.
- **Second fairness fix (hovering mechs):** a mech hovering on a jetpack was easier to hit from above than from below (in Scout mirror duels the upper side won ~90%). Shots now fly in 3D: aiming at a body on the screen sends the shot to that body's own ground spot at the height you pointed to, and a hit needs the shot to pass over its footprint (an oval, a little deeper up and down the map than across) between its feet and head. Upper vs lower side is now even (top spawns won 106 vs 94 in 200 free-for-alls); fights last ~10% longer. A test checks a hovering mech takes the same damage from above and below. Still being watched: in those matches the two left-hand spawns won a little more often (119 vs 81), not yet confirmed as a real bias.

## 8. Technology (Recommendation)

| Layer | Choice | Why |
|---|---|---|
| Language | **TypeScript** | Shared types between client & server, fewer bugs |
| Rendering/game client | **Phaser 3** | Mature 2D engine: tilemaps, cameras, sprites, input, audio |
| Build tool | **Vite** | Fast dev server, simple builds |
| Multiplayer server | **Node.js + WebSockets (`ws`)**, our own rooms and delta snapshots | Planned as Colyseus; changed when building it: its state sync wasn't needed (we send our own snapshots of the shared simulation) and its new major version changed the API, so a plain WebSocket server is simpler |
| Shared game logic | `shared/` package (pure TS, no rendering) | Same simulation in single player & server |
| Art (start) | Generated vector shapes / placeholder sprites | Replace with real sprite art later |
| Hosting | One Docker container: the game server also serves the built game (same address for page and WebSocket). Render blueprint included; any Docker host works | Free/cheap tiers to start; one service is simpler than separate client and server hosting |

Alternatives considered: PixiJS (rendering only, more DIY), Godot (exports to web but not a pure web stack), raw Canvas (too much reinvention).

## 9. Project Structure (proposal)

```
mech-arena/
  client/        Phaser game: scenes, rendering, input, UI, audio (synthesized)
  server/        WebSocket server: rooms, lobby, authoritative sim
  shared/        Game rules: entities, mechs, weapons, physics, modes, AI, map gen
  assets/        Sprites, tiles, sounds
  docs/          Design docs
```

## 10. Decisions Log

| # | Topic | Decision |
|---|---|---|
| 1 | Abandoned mechs | Any pilot can take an empty mech |
| 2 | Deathmatch teams | Up to 8 players: FFA, 2v2, 3v1, 2v1v1, 3v3, 4v4, 2v2v2, 2v2v2v2; one shared hangar per team |
| 3 | Flag carrying | Mechs only, no pilots on foot. Carrier cannot jetpack |
| 4 | Base Defense end | No timer or overtime. Ends on a base hangar destroyed or host ends game |
| 5 | Progression | Mech upgrades until mech destroyed, plus pilot XP/levels/perks per match |
| 6 | Art style | Painted, semi-realistic sprites |
| 7 | Controls | Keyboard + mouse first. Input layer built so gamepad support can be added |
| 8 | Identity | Nickname + room code. Stats history per nickname, optional save, Top 10 leaderboard |
| 9 | Maps | Procedurally generated, different every match, per environment |
| 10 | Extra mechs | Each player has a roster of all 5 mechs but controls one. No drones. A destroyed mech goes on a per-player cooldown (same length for all types) before it can be picked again |

### Notes on decisions
- **Art**: development starts with placeholder shapes so gameplay can be built and tested immediately. Painted semi-realistic sprites (mechs, pilots, terrain, effects) replace them in Phase 11. Every sprite is drawn top-down and loaded through one asset manifest, so swapping art doesn't touch game code.
- **Controls**: all input goes through an action map (move, aim, fire, secondary, special, enter/exit, jetpack). Gamepad becomes another source for the same actions.
- **Leaderboard**: nicknames aren't accounts, so anyone can type any name. The server stores match results per nickname (kills, deaths, wins, captures, bases destroyed) if the player ticks "save my stats". The Top 10 board is shown on the main menu. A simple PIN per nickname can be added later if impersonation becomes a problem.

## 11. Still Open
- Exact numbers (damage, speed, XP curve, perk list) are tuned during playtesting.
