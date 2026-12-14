# Mech Arena

Top-down, web-based mech battle game: pilots run into mechs and fight in Deathmatch, Capture the Flag, and Base Defense. Up to 4 players (human or AI).

- Design: [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md)
- Roadmap: [docs/ROADMAP.md](docs/ROADMAP.md)

## Play it on your computer

You need [Node.js](https://nodejs.org) version 20 or newer (the "LTS" download is fine).

```bash
npm install
npm run dev
```

Then open http://localhost:5173 in your browser.

### Controls (current build)

| Key | Action |
|---|---|
| WASD / Arrow keys | Move |
| Mouse | Aim |
| Left click | Shoot (main weapon) |
| Right click | Mech secondary weapon |
| E | Climb into / out of a mech |
| Space (hold) | Pilot jetpack on foot; in a mech: jetpack (Scout, Striker) or ground thrusters (Warden, Breaker, Titan) |
| Tab (hold) | Scoreboard |
| Esc / P | Pause: resume, Q end the match, L back to the lobby |
| R R (double-tap, or Home twice) | Jump straight back to your hangar (on foot) |
| Mouse wheel | Zoom in/out |
| B | Enemy bots on/off (Practice only) |
| 1 / 2 / 3 | Bots easy / normal / hard (Practice only) |
| N | New map, random environment (Practice only) |
| M | New map, next environment, jungle → desert → swamp (Practice only) |
| G | Throw a sticky bomb (on foot, if you have one) |
| 1 / 2 / 3 | Choose a perk when you level up |
| H | Show/hide help |

The game opens on the **lobby**: pick Deathmatch, Capture the Flag or Practice, the environment (or random), the time limit, the teams (free-for-all, 2v2, 1v3, 3v1, 2v1v1) how good the bots are and how much wildlife there is, then press **Start** (arrow keys + Enter, or the mouse). After a 3-2-1 countdown the clock starts: destroy a mech with a pilot inside for **100 points**, take down a pilot for **25**. Highest team score when time runs out wins; a tie goes to sudden death. On the results screen, Enter plays again on a new map and L goes back to the lobby.

**Wildlife:** each environment has its own creatures that attack everyone: tigers in the jungle (they pounce), scorpions in the desert (poison and venom spit) and alligators in the swamp (they lurk under the water and grab pilots). They live in dens away from the hangars, go for pilots on foot first and never come into a hangar. Shoot them for XP. The lobby's Wildlife setting picks off, a few dens or lots of dens.

**Capture the Flag:** each team has a flag on a stand in front of its hangar. Drive a mech onto the enemy flag to grab it (pilots on foot can't carry it), then bring it to your own stand while your flag is at home to score. The carrier is slowed and can't use the jetpack; if the carrier's mech is destroyed or they climb out, the flag drops. Touch your own dropped flag to send it home (it also goes home by itself after 30 s). First team to 3 captures (or 1 or 5, set in the lobby) wins.

Walk up to one of the five mechs parked in your hangar and press **E** to climb in. The computer opponents take mechs from their own hangars and come after you. Your hangar is a safe zone while you're on foot, and it repairs your mech. Health pods around the map heal you: green = half, gold = full.

**Pickups:** olive crates give your mech a special right-click weapon (railgun, plasma cannon, homing missiles, mine layer, EMP), floating crystals upgrade it (armour, speed, damage, fuel, up to 3 levels each, lost if the mech is destroyed), and small items help you on foot (burst rifle, med kits, sticky bombs). Damage, kills and pickups earn **XP**; each level lets you pick one of three perks with 1 / 2 / 3.

Each map is generated from a **seed** and an **environment** (jungle, desert or swamp), shown in the top-left corner and in the address bar (`?seed=12345&env=desert&bots=easy&play=1`). Open the same address to replay the same map with your last lobby settings, skipping the lobby (`&mode=practice`, `&mode=ctf&teams=ctf2v2&caps=3`, `&teams=2v2` and `&wildlife=off|few|many` also work). Open the plain address to get the lobby.

## Project layout

```
shared/   Game rules with no graphics: map generators, movement & collision, simulation.
          The same code will run on the multiplayer server later.
client/   The browser game (Phaser 3): rendering, input, HUD, minimap, effects.
docs/     Design document and roadmap.
```

## Other commands

```bash
npm test            # run the automated tests for the game rules
npm run typecheck   # check the TypeScript code for errors
npm run build       # build a production version into client/dist
```
