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
| R R (double-tap, or Home twice) | Jump straight back to your hangar (on foot) |
| B | Enemy bots on/off |
| 1 / 2 / 3 | Bots easy / normal / hard |
| Mouse wheel | Zoom in/out |
| N | New map, random environment |
| M | New map, next environment (jungle → desert → swamp) |
| H | Show/hide help |

Walk up to one of the five mechs parked in your hangar and press **E** to climb in. Three computer opponents (Red, Yellow and Green) take mechs from their own hangars and come after you. Your hangar is a safe zone while you're on foot, and it repairs your mech. Health pods around the map heal you: green = half, gold = full.

Each map is generated from a **seed** and an **environment** (jungle, desert or swamp), shown in the top-left corner and in the address bar (`?seed=12345&env=desert&bots=easy`). Open the same address to replay the same map.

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
