# Mech Arena — Development Roadmap

Each phase ends with something playable in the browser. Phases are built in order, and each one is a checkpoint for review and feedback.

| Phase | Name | Goal / Deliverable |
|---|---|---|
| 0 ✅ | **Project setup** | Repo, TypeScript + Vite + Phaser skeleton, `client/ server/ shared/` folders, runs at `npm run dev` |
| 1 ✅ | **Pilot on a big map** | Pilot walks around a scrolling map larger than the screen, camera follow, minimap, shooting, collisions with trees/rocks/water |
| 1b ✅ | **Map & view rework** | Three-quarter camera view with upright, depth-sorted sprites; trees/rocks/bushes as grouped props of varied sizes; only trunks and rock bases block |
| 2 ✅ | **Mechs & the hangar** | Per-player roster of 5 mechs in the hangar with destroyed-mech cooldowns; walk up + press E to enter at the front canopy; eject; mech movement, weapons, armor, jetpack for Scout/Striker, ground thrusters for Warden/Breaker/Titan, wading through deep water |
| 3 ✅ | **Combat & damage** | Teams and no friendly fire, kill credit and scores, three sparring bots that take mechs and fight, mech wrecks and smoke, pilot ejection, death screen and respawn with spawn protection, safe hangars, kill feed, damage numbers, hit direction indicator, Tab scoreboard |
| 4 ✅ | **Environments** | Jungle, Desert, Swamp map generators with their own ground colours, props and plants; terrain slowdown (sand/mud/water); destructible trees; rounded ground outlines; M/N/`?env=` to switch. Also: Home key to return to the hangar, hangar repair, health pods, front/back/side mech views with team-colour trim |
| 5 ✅ | **AI bots** | A* pathfinding sized to each body; behaviour states (get mech, heal, go home, defend, fight, hunt, retreat, repair, roam) shown on the scoreboard; Easy/Normal/Hard (keys 1/2/3). Also: whole-body hit areas, new pilot art with a jetpack, double-tap home, smaller Breaker/Titan |
| 6 ✅ | **Deathmatch** | Lobby (mode, environment, time, teams, bot difficulty) → 3-2-1 countdown → clock, score and place → Tab scoreboard by team → pause/end → results → play again. Practice mode with no clock. First complete 1-player game |
| 7 ✅ | **Pickups, upgrades & XP** | Weapon crates (railgun, plasma, homing missiles, mines, EMP), upgrade cores (armour, speed, damage, fuel ×3), pilot gear (burst rifle, med kits, sticky bombs), pilot XP levels with a choice of 11 perks; bots use them all |
| 8 ✅ | **Capture the Flag** | CTF mode in the lobby (1v1, 2v2, 1v3, 3v1; first to 1/3/5 captures; timer and sudden death); flag stands in front of each team's hangar; mech-only pick-up, slowed carrier with no jetpack, drop on death or exit, teammate return, 30 s auto-return; flag HUD, edge arrows, minimap flags, Caps/Ret columns; bots split into attackers and defenders, carry, escort, chase carriers and return flags |
| 8b ✅ | **Wildlife** | Creatures that attack everyone: pouncing tigers (jungle), poisonous, venom-spitting scorpions (desert), alligators that lurk under water and grab pilots (swamp). Dens placed per map away from hangars and flags; creatures wander, hunt (pilots on foot first), give up past their leash, never enter hangars, respawn after 60 s; +25 XP a kill; bots fight back; lobby setting off / a few / lots of dens. Also: grid panels for the scoreboard, results, controls and pause menu. In Base Defense they raid the bases (phase 9) |
| 9 ✅ | **Base Defense** | Base Defense mode in the lobby: each team's hangar is its base (a hangar building to destroy at the back of the pad), 10 build pads around the pad and a hangar terminal; credits over time and for kills, damage and pickups; machine-gun, rocket and flak turrets, tesla coils, mine fields, tar pits, EMP plates and walls, each upgradable to level 3 or sold back; hangar armour and a recharging shield; siege damage from 6 minutes so matches end; wildlife raids on the bases; hangar bars, build menu, edge arrows and minimap markers; bots build, attack and defend |
| 10 | **Online multiplayer** | Colyseus server, lobby with room codes & nicknames, flexible team setup, join open slots, bots fill empty slots, prediction/interpolation, saved stats & Top 10 leaderboard |
| 11 | **Polish** | Painted semi-realistic art & animations, sound/music, menus, settings, gamepad support, balance tuning |
| 12 | **Deploy** | Host client + server online so friends can join from other computers |

Note: multiplayer is Phase 10, but the simulation lives in `shared/` from day one and is driven only by player *inputs*. That keeps the later move to a server straightforward.
