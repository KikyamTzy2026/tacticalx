# Tactical Strike Online

Browser-based 3D FPS inspired by Counter-Strike: **Red vs Blue Team Deathmatch** with real online multiplayer,
accounts, stats and leaderboards stored in **Neon PostgreSQL**.

| Part | Tech | Hosting |
|---|---|---|
| `client/` | HTML/CSS/JS, **Three.js**, Vite, socket.io-client | **Vercel** (static) |
| `server/` | Node.js, Express, **Socket.IO** (WebSocket), Drizzle ORM, bcrypt, JWT | **Render / Railway** (persistent) |
| database | **Neon** serverless PostgreSQL | Neon |
| `shared/` | weapons, map, movement and raycast code used by *both* client and server | — |

```
shared/        weapons.js  map.js  movement.js  raycast.js     ← single source of truth for game rules
server/
  src/index.js            Express + Socket.IO bootstrap
  src/routes.js           REST: register, login, me, settings, profile, leaderboard, matches
  src/game/room.js        AUTHORITATIVE simulation (movement, hit detection, damage, respawn, match flow)
  src/game/sockets.js     room create/join, teams, loadouts, input, reconnect/kick handling
  src/persist.js          writes finished matches + updates stats in one DB transaction
  src/db/schema.js        Drizzle schema   |   drizzle/0000_init.sql  generated migration
  scripts/migrate.js      applies migrations to DATABASE_URL
  test/                   sim.test.js (unit), persist.test.js (DB), e2e.js (live server + sockets)
client/src/   main.js (menus/lobby)  game.js (3D game)  world.js  models.js  audio.js  net.js  api.js
```

## Features

* **FPS**: first-person camera, WASD, Pointer-Lock mouse look, jump, LMB fire, RMB aim (AWP has a scope), R reload,
  recoil (kick + recovery), movement/air/bloom spread, health, death + respawn with spawn protection, ammo & reserve.
* **Weapons** (each with its own damage, fire rate, recoil, magazine, reload time, spread and synthesised shot sound):
  AK-47, M4A1, AWP, Desert Eagle, Glock-18, Shotgun (8 pellets). Headshot/leg multipliers and range falloff.
  Loadout = one primary + one secondary (`1`/`2`/`Q`/wheel to switch). Change loadout in the lobby or while dead (`Z`/`X`).
* **Multiplayer**: create/join rooms with 5-letter codes, public room list, Red/Blue team selection (auto-balanced),
  Team Deathmatch with kill limit + match timer, scoreboard (`Tab`), kill feed, hit markers, damage indicators,
  mid-match joining, results screen. **No bots – every player is a real connection to the server.**
* **Authoritative server**: the server simulates every player's movement from input commands, validates fire rate / ammo /
  reload, performs hit detection against its own (lag-compensated) positions with wall occlusion, applies damage and
  decides kills. Clients never report positions, damage or kills.
* **Original map "Dockside"**: courtyard with apartments, a market, a two-storey-style warehouse with catwalk, shipping
  containers, crates, barrels, low walls, sniper nests with stairs, windows and doorways, string lights. Pure AABB
  collision shared by client and server.
* **Neon database**: users (bcrypt), profiles, player stats, per-weapon stats, kill/death records, match history,
  team + match records, leaderboards, player settings (sensitivity, FOV, volume, crosshair, loadout, …).

## Controls

`WASD` move · `Mouse` aim · `LMB` fire · `RMB` aim/scope · `R` reload · `Space` jump · `1`/`2`/`Q`/wheel weapon ·
`Tab` scoreboard · `Esc` release mouse (click to resume) · `Z`/`X` change loadout while dead.

---

## 1. Neon database setup

1. Create a free account at <https://neon.tech> and create a **project** (any region close to your server).
2. In the project dashboard click **Connect** and copy the connection string. It looks like
   `postgresql://user:pass@ep-xxxx-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require`.
   (Either the pooled or direct string works.)
3. Put it in `DATABASE_URL` (see below). **It is only ever read by the Node server** – it is never sent to the browser
   and never appears in client code.
4. Create the tables with the migration (safe to run repeatedly):
   ```bash
   npm run migrate
   ```
   This applies `server/drizzle/0000_init.sql` (tables: `users`, `player_stats`, `player_settings`, `weapon_stats`,
   `matches`, `match_teams`, `match_players`, `kills`). After you change `server/src/db/schema.js` run
   `npm --prefix server run db:generate` to create a new migration, then `npm run migrate`.

## 2. Run locally

Requirements: Node.js 18+ (22 recommended).

```bash
npm run install:all                 # installs server/ and client/ dependencies
cp .env.example .env                # then edit DATABASE_URL and JWT_SECRET
openssl rand -hex 32                # paste the output as JWT_SECRET
cp client/.env.example client/.env  # VITE_SERVER_URL=http://localhost:3001
npm run migrate                     # create tables in Neon

npm run dev:server                  # terminal 1 -> http://localhost:3001
npm run dev:client                  # terminal 2 -> http://localhost:5173
```

Open <http://localhost:5173> in **two browser windows (use a normal and a private window, one account each)**, register,
create a room in one, join with the code in the other, pick opposite teams, press **Start match**.

### Environment variables

| Variable | Where | Meaning |
|---|---|---|
| `DATABASE_URL` | server | Neon connection string (secret) |
| `JWT_SECRET` | server | ≥ 24 random chars, signs login tokens (secret) |
| `CLIENT_URL` | server | Allowed browser origin(s) for CORS/WebSocket, comma-separated (e.g. your Vercel URL) |
| `PORT` | server | Listening port (Render/Railway inject it) |
| `VITE_SERVER_URL` | client (build time) | Public URL of the multiplayer server. *Not a secret.* |

The server refuses to start if `DATABASE_URL` or `JWT_SECRET` is missing. No credentials are hard-coded anywhere.

### Tests

```bash
npm test                                    # authoritative-simulation unit tests (no DB needed)
# With a database configured (use a throw-away Neon branch!):
node server/test/persist.test.js            # verifies all match/stat tables are written correctly
npm start &  API_URL=http://localhost:3001 node server/test/e2e.js   # live REST + WebSocket end-to-end test (~25 s)
```

## 3. Deploy the multiplayer server (Render or Railway)

Vercel serverless functions cannot hold WebSocket connections, so the game server must run on a persistent host.

**Render** (a `render.yaml` blueprint is included):
1. Push this repo to GitHub → Render → **New → Blueprint** → pick the repo.
2. Set `DATABASE_URL` (Neon string) and `CLIENT_URL` (your Vercel URL, add it after step 4 below). `JWT_SECRET` is generated.
3. The build command installs dependencies and runs the migration; start command is `node server/src/index.js`.
   Health check: `/api/health`. Note: Render's free plan sleeps when idle – use a paid instance for an always-on server.

**Railway** (a `railway.json` is included):
1. New Project → Deploy from GitHub repo (root directory = repository root).
2. Add variables `DATABASE_URL`, `JWT_SECRET`, `CLIENT_URL`. Railway sets `PORT`.
3. Generate a public domain (Settings → Networking). Build runs the migration, start = `node server/src/index.js`.

Any Node host with persistent processes works the same way: build `npm --prefix server install --omit=dev && npm --prefix server run migrate`, start `node server/src/index.js`.

## 4. Deploy the frontend (Vercel)

1. Vercel → **Add New → Project** → import the repo. Two supported setups:
   * **Root Directory = repository root (blank)** – uses the root `vercel.json`. Most reliable (the client imports `/shared`).
   * **Root Directory = `client`** – uses `client/vercel.json`. Then keep Project Settings → General →
     *"Include source files outside of the Root Directory in the Build Step"* **enabled**, or `/shared` will not be found.
   (Error `client/client/package.json ENOENT` means Root Directory is `client` while the root `vercel.json` was used.)
2. Add the environment variable **`VITE_SERVER_URL`** = your server's public URL, e.g. `https://tactical-strike-server.onrender.com`
   (no trailing slash). Deploy.
3. Copy the Vercel URL into the server's **`CLIENT_URL`** variable and redeploy the server (otherwise the browser's
   CORS/WebSocket origin check will reject the game).

## Security notes

* Passwords: bcrypt (cost 11) server-side only; login/register are rate-limited; generic error for bad credentials.
* Sessions: HS256 JWT (7 days) required for every socket connection and protected REST route; one active connection per account.
* Input: every REST body and socket event is validated/clamped; malformed packets are ignored; per-socket event rate limit;
  movement commands are budgeted to real time (speed-hack protection); fire rate/ammo/reload enforced server-side.
* SQL via Drizzle (parameterised). CORS restricted to `CLIENT_URL`. `helmet` headers.

## Netcode summary

Client sends fixed-step (60 Hz) input commands batched every ~33 ms. The server simulates them with the same shared
movement code, broadcasts 30 Hz snapshots, and acknowledges the last processed command. The client predicts its own
movement and reconciles against acknowledged state; other players are interpolated ~100 ms in the past. Hit detection
rewinds enemy positions by the shooter's measured latency (max 300 ms).

## Known limitations

* One map and one mode (Team Deathmatch). Players do not physically collide with each other (avoids body-blocking/stuck bugs).
* Hitboxes are boxes (head/body/legs); the map is axis-aligned boxes only.
* Free hosting tiers sleep – the first connection can take ~30–60 s to wake the server.
* Match results are saved when a match ends; if the server process restarts mid-match, that match is lost.


## Guest quick-start
New visitors receive a server-generated `PlayerXXXXXX` guest identity and open the
multiplayer room browser directly. The signed session token is stored locally so
the same guest profile can return on that device. Clearing browser storage or using
another device creates a new guest profile. Guest accounts cannot currently be
recovered or linked to a permanent account.


## Vercel single-project deployment
The repository root `vercel.json` defines two services in one Vercel project:
- `client` (Vite) serves `/`.
- `server` (Express) receives `/api/*` and `/socket.io/*`.
The browser uses the same origin for both API and Socket.IO, so `VITE_SERVER_URL`
does not need to be configured for this routing layout. Configure `DATABASE_URL`,
`JWT_SECRET`, and `CLIENT_URL` in the Vercel project environment variables.
