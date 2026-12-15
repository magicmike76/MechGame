# Mike's Mech Madness

Top-down, web-based mech battle game: pilots run into mechs and fight in Deathmatch, Capture the Flag, and Base Defense. Up to 8 players (human or AI).

- Design: [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md)
- Roadmap: [docs/ROADMAP.md](docs/ROADMAP.md)

## Play it on your computer

You need [Node.js](https://nodejs.org) version 22 or newer (the "LTS" download is fine).

```bash
npm install
npm run dev
```

Then open http://localhost:5173 in your browser.

`npm run dev` starts two things: the game page and the multiplayer server (port 2567). Leave that terminal open while you play; Ctrl+C stops both.

### Playing online with friends

In the lobby press **O** (or click **Play online**), type a nickname and **Create a room**. You get a 4-letter room code: friends open the game, choose Play online, type the code and press **Join** (or click the code to copy an invite link and send them that). Everyone picks a seat (teammates share their team's hangar); the host sets up the match and presses **Start match**; bots fill the empty seats. A room holds as many people as the chosen team setup has seats (up to 8). Tick "Save my stats" to get onto the **Top 10** (shown on the Play online screen); matches the host ends early don't count. If your connection drops (or you reload the page) during a match, you get back in automatically; a bot plays for you meanwhile.

To test it alone, open the game in two browser windows (or a normal and a private window) and join your own room from the second.

Friends on the same home network can open `http://<your computer's address>:5173` (it's printed as "Network" when the game starts; your firewall may ask to allow it). Players elsewhere on the internet need the game hosted online: see [Put it online](#put-it-online) below. A built game (`npm run build`) is also served by the game server itself (`npm run server`, http://localhost:2567), so on a host one process serves everything.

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
| V | Sound on / off (anywhere) |
| O (in the pause menu) | Settings |
| B | Enemy bots on/off (Practice only) |
| 1 / 2 / 3 | Bots easy / normal / hard (Practice only) |
| N | New map, random environment (Practice only) |
| M | New map, next environment, jungle → desert → swamp → snow (Practice only) |

### Settings

**Settings** in the lobby (S, or X on a controller), or from the pause menu (O, or B): master, music and effects volume; aim assist (off / low / normal / strong), right-stick reach and rumble for controllers; screen shake, damage numbers, the controls help at the start of a match, and the map seed and FPS in the corner. **Controls** (C in the lobby, or Tab in Settings) lists every action on keyboard & mouse and on a controller. Everything is remembered in the browser.

### Controller

Plug in an Xbox-style controller (USB or Bluetooth) and press any button: it works straight away, no setup. Keyboard and mouse keep working alongside it; whichever you touched last aims.

| Button | Action |
|---|---|
| Left stick / right stick | Move / aim (the aim leans gently onto enemies near where you point) |
| RT / LT | Shoot / secondary weapon |
| A (hold) | Jetpack or thrusters |
| X | Climb into / out of a mech |
| B | Force field / smoke screen (in a mech) |
| LB twice | Back to your hangar |
| D-pad ↑ ↓, then Y | Choose and pick in the build menu or a perk choice |
| D-pad ← → | Zoom |
| View (hold) | Scoreboard |
| Menu | Pause menu (there: A resume, Y end the match, X leave; on the results: A play again, X leave) |

In the lobby: D-pad or left stick to change the settings, A to start, Y for Play online (where A makes a room or starts the match and B goes back; typing a nickname or room code still needs a keyboard). The controller rumbles when you're hit, near explosions and when firing heavy weapons.
| G | Force field or smoke screen (in a mech, if it has one) |
| 1 / 2 / 3 | Choose a perk when you level up |
| 1 – 8 | Base Defense: build, upgrade (1) or sell (2) at one of your build pads; hangar upgrades at your hangar terminal |
| H | Show/hide help |

The game opens on the **lobby**: pick Deathmatch, Capture the Flag, Base Defense or Practice, the environment (or random), the time limit, the teams (free-for-all for 3 or 4, 1v1, 2v2, 1v3, 3v1, 2v1v1, 3v3, 4v4, 2v2v2, 2v2v2v2) how good the bots are and how much wildlife there is, then press **Start** (arrow keys + Enter, or the mouse). After a 3-2-1 countdown the clock starts: destroy a mech with a pilot inside for a **kill** and **100 points**; when your mech is destroyed with you inside, that's a **death**. Taking down a pilot on foot scores nothing. Highest team score when time runs out wins; a tie goes to sudden death. On the results screen, Enter plays again on a new map and L goes back to the lobby.

**Wildlife:** each environment has its own creatures that attack everyone: tigers in the jungle (they pounce), scorpions in the desert (poison and venom spit) alligators in the swamp (they lurk under the water and grab pilots) wolves in the snow (packs of three that hunt together). They live in dens away from the hangars, go for pilots on foot first and never come into a hangar. Shoot them for XP. The lobby's Wildlife setting picks off, a few dens or lots of dens.

**Capture the Flag:** each team has a flag on a stand in front of its hangar. Drive a mech onto the enemy flag to grab it (pilots on foot can't carry it), then bring it to your own stand while your flag is at home to score. The carrier is slowed and can't use the jetpack; if the carrier's mech is destroyed or they climb out, the flag drops. Touch your own dropped flag to send it home (it also goes home by itself after 30 s). First team to 3 captures (or 1 or 5, set in the lobby) wins.

**Base Defense:** each team's hangar is its base: a hangar building stands at the back of the pad, behind the parked mechs, and you win by destroying the enemy's (there's no clock). You earn credits over time and for destroying mechs, damage to the enemy hangar and pickups. Stand on one of the 10 pads around your hangar (on foot or in a mech) and press 1–7 to build a machine-gun, rocket or flak turret, a tesla coil, a mine field, a tar pit or an EMP plate; on a built pad, 1 upgrades it (up to level 3) and 2 sells it. The terminal on the hangar pad sells hangar armour (1) and a recharging shield (2). From 5 minutes on, hangars take more and more damage, so a match always ends. With wildlife on, packs of creatures raid the bases now and then.

**Hangars:** each team has one hangar, shared by its pilots, so there are only as many hangars as teams. A hangar holds the five mech types; a team of 3 or 4 gets a big hangar on a deeper pad with two of each (10 mechs). In Capture the Flag and Base Defense there are always two teams, so two flags or two bases.

Walk up to one of the mechs parked in your hangar and press **E** to climb in. The computer opponents take mechs from their own hangars and come after you. Your hangar is a safe zone while you're on foot, and your home base always repairs your mech and heals you, even while moving or fighting. Health pods around the map heal you: green = half, gold = full.

**Pickups:** olive crates give your mech a special right-click weapon (railgun, plasma cannon, homing missiles, mine layer, EMP), floating crystals upgrade it (armour, speed, damage, fuel, up to 3 levels each, lost if the mech is destroyed), and gear on small skids helps it too: an overdrive core (fires 20% faster), repair kits (repair 35% automatically when badly damaged) and a force field or smoke screen (2 charges, used with G). Pilots on foot pick nothing up. Damage, kills and pickups earn **XP**; each level lets you pick one of three perks with 1 / 2 / 3.

Each map is generated from a **seed** and an **environment** (jungle, desert, swamp or snow), shown in the top-left corner and in the address bar (`?seed=12345&env=desert&bots=easy&play=1`). Open the same address to replay the same map with your last lobby settings, skipping the lobby (`&mode=practice`, `&mode=ctf&teams=ctf2v2&caps=3`, `&mode=base&teams=ctf2v2`, `&teams=2v2` and `&wildlife=off|few|many` also work). Open the plain address to get the lobby.

**City** (not playable yet, hidden from the lobby): a street grid of roads, buildings, parks and car parks. Buildings stop bullets and crumble into rubble under heavy fire (rockets and shells do far more than bullets); parked cars explode when destroyed and can set each other off.

## Put it online

The game server also serves the game, so one service runs everything; the `Dockerfile` builds it. Players then just open its web address, play single player there, or choose Play online.

**On Render** (no command line needed; `render.yaml` sets it up):

1. Sign in at [render.com](https://render.com) with your GitHub account.
2. **New → Blueprint**, pick this repository, and confirm. Render builds it (a few minutes) and gives it an address like `https://mech-arena-xxxx.onrender.com`.
3. Send that address to friends. Every push to `main` redeploys it automatically.

The free plan sleeps after 15 minutes without players (the first visit after that takes about a minute to wake it) and forgets the Top 10 whenever it restarts. To keep it awake and keep the Top 10, switch the service to the Starter plan and add a 1 GB disk mounted at `/data` (both are in `render.yaml`, commented out).

**Anywhere else that runs a Docker container** (Railway, Fly.io, your own server): build the `Dockerfile`, let the host set `PORT` (or use 2567), and mount a volume at `/data` to keep saved stats. Optional settings: `MAX_ROOMS` (default 40 rooms at once), `STATS_FILE`.

```bash
docker build -t mech-arena .
docker run -p 2567:2567 -v mech-data:/data mech-arena
```

## Project layout

```
shared/   Game rules with no graphics: map generators, movement & collision, simulation,
          and the multiplayer snapshot format. Runs in the browser and on the server.
client/   The browser game (Phaser 3): rendering, input, HUD, minimap, effects, online lobby.
server/   The multiplayer server (Node.js + WebSockets): rooms, the authoritative match, Top 10.
docs/     Design document and roadmap.
```

## Other commands

```bash
npm test            # run the automated tests for the game rules
npm run typecheck   # check the TypeScript code for errors
npm run build       # build a production version into client/dist
npm run dev:client  # only the game page (single player works; online needs the server)
npm run server      # only the multiplayer server on port 2567 (PORT=… to change; saved stats go to server/data)
```
