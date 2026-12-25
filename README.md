# Maydan · ميدان

**Turn any quiz into a living arena.** Maydan is a bilingual (Arabic / English) classroom quiz-battle platform in the spirit of Gimkit: teachers bring questions (typed, imported from Excel, or from the built-in packs) and students battle in real-time competitive **2D and 3D action games** — with live movement, abilities, objectives, bots, a walkable lobby, and a teacher “director” view that can watch and switch between any player.

- **Live site:** https://maydan.ghawadi.com
- **Demo classroom:** `demo@maydan.app` / `maydan123` (or press **“Explore with the demo classroom”** on the login page)
- **Stack:** React 19 + Vite + Canvas 2D + Three.js · Node.js + Express + Socket.IO · sandboxed JS custom modes · JSON file store (single container, persistent volume)

---

## Highlights

| Requirement | How Maydan delivers it |
| --- | --- |
| Arabic & English | Complete UI in both languages with RTL layout, Arabic game names, Arabic sample packs, Arabic question banks and Arabic fonts (Rubik). One-tap language switch everywhere. |
| Mobile-first 2D **and** 3D | Touch-first layout (virtual joystick, large action buttons, safe-area insets), responsive HUD, 8 two-dimensional modes and 3 three-dimensional modes (Three.js), plus 3D custom modes. In both LTR and RTL the joystick stays on the physical left and the action buttons on the physical right. |
| At least 10 native competitive games | **11 native modes** — team and free-for-all — including five Maydan originals you will not find in Gimkit: Vault Heist, Fuse Frenzy, Crown Keepers, Skyball and Sky Sprint. |
| Infinite energy option (every game) | Each game has a host toggle — **Infinite energy** — on the Host page and in the lobby panel. When on, every living player’s Super stays full, the Answer button disappears, and no questions are needed: pure arena play. With it off, answering questions is the only way to charge Super — and the only reward for answering (no quiz points). |
| Lobby where players preview and walk the real map | Players spawn into the actual map for the selected game and can walk, jump, dash and answer questions while the host sets up. |
| Host settings that actually drive the game | Before opening the lobby the host picks the question bank, arena, format (teams / FFA), **infinite energy**, target score, time limit, **number of bots (0–12)** and **bot difficulty** (Rookie / Pro / Legend). Everything is sent to the room on creation; the lobby panel can still tweak format, infinite energy, target, time limit, quiz and bots live. If the host chose **Join as a player too**, the lobby shows a **Cancel playing — spectate** button to undo it. |
| Scan-to-join QR | In the host lobby the top-corner room-code chip becomes a scannable QR invite (join URL + room code + copy-link button) — it is not inside the lobby panel, so the player list always stays visible. Students on `/join` tap **Scan QR code** and point their phone camera at it — no typing the 5-letter code. |
| Admin adds bots | Three bot difficulties (Rookie / Pro / Legend). Bots play all native & custom modes, collect objectives, fight, and answer questions. Empty slots are auto-filled with bots at start. |
| Real playable games | Every mode has real movement, collision, abilities (attack, dash, jump, super), projectiles, interactive map objects and win conditions. Server-authoritative physics with continuous client-side prediction + reconciliation for instant control. |
| Admin sees what players see & switches views | Director mode: the host renders the exact follow-camera POV of the selected player and switches between players with chips, prev/next arrows, or an overview orbit camera. |
| Animated heroes consistent in 2D & 3D | Ten fully rigged procedural heroes sharing one palette, accessory set and `computePose()` animation rig across the Canvas painter and Three.js meshes. Every hero is male-coded with a **featureless face in the same tone as the skin** (no eyes, mouth, mask or visor) and wears one of seven headgear styles (cap, hood, combat helmet, crest, antenna, gold wreath, keffiyeh wrap). Walk cycles are driven by distance so the stride matches speed in 2D and 3D. |
| Light & dark themes | One-tap theme toggle in the top bars (landing, auth, app shell, host, join) persists the choice. The game room and landing hero showcase stay dark so HUD contrast is never compromised. |
| New Maydan logo | A four-point gradient spark tile with a coral spark dot and wordmark, used in the UI, favicon and PWA/apple-touch icons. |
| Big complex maps, random interactive placements | Symmetric, connected, seeded arenas (up to 54×36 tiles) with trees/crystals/pillars, boost pads, jump pads, teleporters and heal pads shuffled every round. Special maps for the floating island, stadium and neon circuit. |
| Admin-created games from code | **Custom Game Studio**: paste JavaScript (`defineMode(...)`) — validated in a sandbox, saved, and immediately playable as a 2D or 3D arena. Includes templates, an SDK reference, and a one-click copyable AI-agent prompt. |
| No music, only sound effects | All audio is procedural Web Audio SFX synthesized in the browser (zero audio files). No background music. |
| Excel import | Import `.xlsx` / `.csv` question banks with automatic column detection, preview, language choice, append-to-existing, and an Excel template download. |
| More Gimkit-inspired features | Super energy charged **only** by correct answers (no quiz points anywhere), live leaderboards, arena MVP, podium, game history, map preview, team shuffle/balance, host can play too (and cancel from the lobby), kick players, infinite-energy option, rematch on a new map, auto-pilot for disconnected players. |

---

## The 11 native games

| # | Game | محلي | Engine | Format | Origin | Objective |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **Snowbrawl** | معركة الثلج | 2D | Teams / FFA | Arena classic | Snowball fights; 200 HP with 34-damage snowballs (6 hits to melt), crates grant rapid fire, and respawns pick random spawn points away from enemies. First to the KO target. |
| 2 | **Knockback** | الاندفاع | 2D | Teams / FFA | Arena classic | Shove and dash opponents off a floating sky island that **shrinks slowly in timed waves** (18 s grace, 10 s shrink ×0.80, 12 s pause, to a 3.2-tile minimum). Anyone caught outside falls; first to the ring-out target. |
| 3 | **Tag: Domination** | اللحاق: السيطرة | 2D | Teams | Arena classic | Tag rivals to stall them and capture 3 zones; own zones generate points. |
| 4 | **Capture the Flag** | استعادة الراية | 2D | Teams | Arena classic | Steal the enemy flag while yours is home; first to 3 captures. |
| 5 | **Battle Royale** | المعركة الملكية | 2D | FFA | Arena classic | Loot heal/shield/rapid pickups and outlast everyone as a shrinking storm closes in. |
| 6 | **Floor is Lava** | الأرض حمم | 2D | FFA | Arena classic | Safe ground shrinks every few seconds; blast rivals into the lava; last survivor wins. |
| 7 | **Vault Heist** | سرقة الخزنة | 2D | Teams | **Maydan original** | Collect coins (carrying slows and glows), shove rivals to spill their loot, bank it in your vault. First to 120. |
| 8 | **Fuse Frenzy** | جنون الفتيل | 2D | FFA | **Maydan original** | One lit bomb. Tag rivals to pass it before it explodes; clear the blast radius; last survivor wins. |
| 9 | **Crown Keepers** | حُمَاة التاج | 3D | Teams / FFA | **Maydan original** | A 3D arena clash for a golden crown; hold it to score, shove rivals with pop-ups, use jump pads & dash. |
| 10 | **Skyball** | كرة السماء | 3D | Teams | **Maydan original** | 3D stadium football with a giant bouncy ball. Bump, dash and kick it into the enemy goal. |
| 11 | **Sky Sprint** | سباق السماء | 3D | FFA race | **Maydan original** | A neon floating circuit in the clouds. Hit 8 gates, 3 laps, turbo pads, pulse rivals and overdrive. |

Every mode supports a **Super** meter (charged by answering questions correctly — the only reward for answering), a dedicated super ability, custom map interactives, and bots. Every game also has an **Infinite energy** host option that keeps Super permanently full and hides the Answer button, so classes can play an entire match without questions.

---

## Quick start

Requirements: **Node.js 20.19+ / 22.12+** and npm.

```bash
npm install
npm run dev            # server on :3000 + Vite client on http://127.0.0.1:5173 (proxies /api & /socket.io)
```

Production:

```bash
npm run build          # builds the client to dist/client and bundles the server to dist/server/index.mjs
npm start              # serves API + WebSocket + SPA on http://0.0.0.0:3000
```

Environment variables (see `.env.example`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP/WebSocket port. |
| `DATA_DIR` | `./data` (image: `/app/data`) | JSON data store (users, sessions, quizzes, custom modes, history). Falls back to a temp dir if not writable. |
| `COOKIE_SECURE` | auto (on in production) | Set `false` to test a production build over plain HTTP. |
| `MAYDAN_DEBUG_CUSTOM` | unset | Log `ctx.log()` output from custom modes. |

The first boot seeds the demo teacher `demo@maydan.app` / `maydan123` with three sample question banks (World Geography EN, Science Sprint EN, معلومات عامة AR).

### Docker

```bash
docker build -t maydan .
docker run -p 3000:3000 -v maydan_data:/app/data maydan
```

The image is multi-stage (`node:22-bookworm-slim`), runs as the non-root `node` user, exposes `3000`, mounts a persistent volume at `/app/data`, and ships a `HEALTHCHECK` against `/api/health`.

### Coolify

Maydan is designed to deploy as a single Coolify application:

1. Create a project (production uses the project **Maydan**).
2. Add an application from the public Git repository `Ghawadi/maydan`, branch `main`, **Dockerfile** build pack, exposed port `3000`, domain `https://maydan.ghawadi.com`, health check path `/api/health`.
3. Add a persistent volume mounted at `/app/data`.
4. Deploy. Coolify’s proxy handles HTTPS; session cookies are `Secure`, `HttpOnly`, `SameSite=Lax`.

---

## Using Maydan

### Teacher flow

1. **Create an account** (or use the demo classroom).
2. **Question banks** → create, edit in the compact row editor, **Import Excel / CSV**, duplicate a pack, or press **Host quiz** on any bank/list item to jump straight into hosting with it preselected.
3. **Custom games** (optional) → pick a template or let an AI agent write a mode, validate it, save it.
4. **Host a game** → choose a question bank + one of 11 arenas (+ your custom modes), set format (teams / FFA), **Infinite energy** (on/off), target score, time limit, **bots in lobby (0–12)** and **bot difficulty** → **Open lobby**.
5. **Lobby** → the top corner shows a **QR invite** (room code, join URL, copy link) in place of the room-code chip. Players spawn into the real game map and can walk around. Add Rookie / Pro / Legend bots, shuffle teams, toggle format or Infinite energy, switch game or question bank, **Join as a player too** — and **Cancel playing — spectate** to step back out before starting.
6. **Start game** → 3-2-1 countdown → play. The host is in **Director mode**: see the selected player’s exact POV, switch players with the top bar, jump to the overview camera, add bots mid-game, end the game.
7. **Results** → podium, MVP and scores. **Play again** (new map), **Back to lobby**, or leave.

### Student flow (no account needed)

1. Open `/join` (or scan the lobby QR code with the built-in camera scanner), enter the room code if needed, choose a display name and one of ten heroes → **Enter the lobby**.
2. Warm up on the real map. When the match starts: move, attack, dash, jump (3D), use your charged **Super**, and press **?** / `Q` to answer questions — correct answers charge your Super energy (that is all questions give you). If your teacher turned on **Infinite energy**, the Super is always full and the Answer button is replaced by an ∞ chip.
3. Refresh without losing your spot (keyed reconnection); a 60-second disconnect in game hands control to an auto-pilot bot until you return.

### Controls

| Action | Keyboard / mouse | Touch |
| --- | --- | --- |
| Move | `WASD` / arrow keys | Left virtual joystick (dynamic) |
| Attack / throw / kick / tag | `J`, `F`, left mouse button | Pink **Attack** button |
| Dash | `K` / `Shift` (2D also `Space`) | **Dash** button |
| Jump (3D only) | `Space` | **Jump** button |
| Super (when meter is full) | `E` / `L` | **Super** button (ring fills with meter) |
| Answer a question | `Q` | **?** button |
| Menu / pause | `Esc` | Menu button |

The game keeps running while the question sheet is open — answering is a deliberate risk/reward choice (your hero stands still).

### Question economy (energy, not points)

Answering questions is the **energy system** — just like Gimkit, questions never award points, grades or accuracy stats.

- **Correct answer:** **+25 Super** (max 100) — the only reward. Super is the energy that powers the mode’s special ability. Mode hooks may add their own bonus (`onQuestion(ctx, p, correct)`).
- **Wrong answer:** no energy and a 1.5 s cooldown before trying again.
- **Bots** answer questions on their own to charge their Super (skipped when Infinite energy is on).
- **Infinite energy option:** a host toggle on the Host page and in the lobby panel. It keeps every living player’s Super at 100 (with a 0.9 s cast lock), hides the Answer button and skips bot questions — the whole match is playable without answering anything.

---

## Question bank import (Excel / CSV)

Columns (header row optional, auto-detected in English and Arabic):

| Question | Correct Answer | Wrong Answer 1 | Wrong Answer 2 | Wrong Answer 3 |
| --- | --- | --- | --- | --- |
| What is the capital of Japan? | Tokyo | Osaka | Kyoto | Seoul |

- Accepts `.xlsx`, `.csv` (comma / semicolon / tab separated, UTF-8).
- Header aliases such as `Question`, `Prompt`, `Correct Answer`, `Answer`, `Wrong`, `Option 1..4`, `سؤال`, `الإجابة الصحيحة`, `إجابة خاطئة`, `خيار` are recognized.
- Missing headers → positional columns (Question, Correct, Wrong 1..3).
- Up to 400 questions per import; preview of the first rows before importing; import into a new bank or append to an existing one.
- **Download Excel template** button inside the import dialog.

---

## Custom games (code)

Admins can add their own 2D or 3D modes from the **Custom games** page. A mode is a single JavaScript call:

```js
defineMode({
  meta: { name: 'Star Rush', nameAr: 'سباق النجوم', engine: '2d', theme: 'vault', teams: false, target: 15 },
  setup(ctx) { for (let i = 0; i < 10; i++) spawnStar(ctx); ctx.players.forEach((p) => (p.state = { cd: 0 })); },
  tick(ctx, dt) { /* pickups, scoring, ctx.finish(...) */ },
  onAttack(ctx, p) { /* shove rivals */ },
  onSuper(ctx, p) { if (p.super < 100) return; p.super = 0; /* ... */ },
});
```

- Runs in a separate `node:vm` realm with code generation disabled and a strict per-call timeout (~90 ms); only JSON strings cross the boundary. No Node APIs, network, DOM or timers.
- The studio validates by running `setup` + 45 simulated test ticks + hook calls, reports errors, and extracts metadata.
- The host generates a symmetric arena automatically (teams or FFA spawns, random pads), auto-pilots bots, handles movement/collision/jump pads, draws players/bolts/pickups/zones/HUD, and auto-finishes at the time limit.
- **AI agent workflow**: the editor includes a “Build it with an AI agent” panel — describe your idea, choose 2D/3D, copy the prompt (which embeds the complete SDK reference), paste the generated code, validate & save.
- Three ready templates ship with the app: **Star Rush** (2D FFA), **Zone Control Lite** (2D teams), **Gem Hunt 3D** (3D FFA).
- Full reference: [`docs/CUSTOM_GAMES.md`](docs/CUSTOM_GAMES.md) and the live SDK panel in the studio.

---

## Architecture at a glance

```
┌──────────────────────────── Browser (React 19 + Vite) ───────────────────────────┐
│ Landing · Auth · Dashboard · Question banks · Custom studio · Host · Join · Room │
│                                                                                  │
│  RoomClient (client/src/game/roomClient.ts)                                      │
│   • continuous prediction every animation frame (shared stepContinuous)          │
│   • 30 Hz sampled inputs → socket.io «input»; pending frames replayed on ack     │
│   • 65 ms snapshot interpolation buffer (players, bolts)                         │
│   • FX queue → Web Audio SFX + renderer particles                                │
│   • renderers: Renderer2D (Canvas)  |  Renderer3D (Three.js)                     │
│   • shared character rig: computePose() → character2d.ts / character3d.ts        │
└───────────────────────────────────────┬──────────────────────────────────────────┘
                                        │ HTTP /api  +  WebSocket /socket.io
┌───────────────────────────────────────▼──────────────────────────────────────────┐
│                         Node.js server (server/index.ts)                         │
│  Express API (auth, quizzes, Excel import, custom games, rooms, history, stats)  │
│  Socket.IO gateway (host:*, player:join, input, question:answer, leave)          │
│  RoomManager → Room (30 Hz drift-corrected scheduler): lobby / countdown / play  │
│    • mapgen.ts  seeded symmetric arenas + special island/stadium/race layouts    │
│    • modes/*   11 native mode implementations (authoritative simulation)         │
│    • custom.ts CustomModeInstance + CustomSandbox (vm, JSON boundary, timeout)   │
│    • helpers.ts A* pathfinding bots, combat, entities, question rewards          │
│    • shared/motion.ts identical movement step used by server & client predictor  │
│  Store (db.ts): JSON file in DATA_DIR (users, sessions, quizzes, custom, history)│
└──────────────────────────────────────────────────────────────────────────────────┘
```

### Repository layout

```
shared/                 code shared by server and client
  types.ts              snapshot, map, meta, quiz & room types
  games.ts              catalog of the 11 native games
  themes.ts             10 visual themes (2D + 3D palettes & decor)
  characters.ts         ten featureless male-hero skins (skin-tone faces), seven hat kinds, shared computePose() rig
  motion.ts             deterministic movement & tile collision (prediction-safe)
  customSamples.ts      three complete example custom modes
  rng.ts                seeded RNG helpers
server/
  index.ts              Express + Socket.IO bootstrap, static SPA, JSON errors
  api.ts                REST endpoints (auth, quizzes/import, custom, rooms + host settings…)
  socket.ts             Socket.IO event wiring & authorization
  rooms.ts              Room state machine, drift-corrected loop, snapshots, RoomManager
  db.ts                 persistent JSON store, scrypt passwords, sessions
  seed.ts               demo teacher + sample question banks
  mapgen.ts             procedural arena generators
  custom.ts             custom-game sandbox + runtime adapter + validator
  state.ts              ServerPlayer, bolts, pickups, compact views
  modes/                helpers + 11 native modes + registry
client/src/
  game/                 RoomClient runtime, 2D painter, 2D renderer, 3D rig, 3D renderer
  pages/                Landing, Auth, AppShell, Dashboard, Quizzes, QuizEditor, History,
                        CustomGames, CustomEditor, Host, Join, Room (lobby + HUD + results)
  components/           UI kit, Qr (QR canvas + camera scanner) + Excel import modal
  lib/                  i18n (EN/AR), theme (dark/light), auth, api, sfx synth, custom SDK docs
scripts/                build-server.mjs, sim-test.ts, e2e-test.mjs, e2e-modes.mjs
docs/CUSTOM_GAMES.md    SDK reference + AI prompt guide
DESIGN.md · STYLE.md    game design + technical design, and the visual style guide
```

### Real-time model

- **Ticks:** simulation at **30 Hz** with a drift-corrected `setTimeout` scheduler (no setInterval drift); full snapshots broadcast every tick. Compact keys, rounded coordinates.
- **Inputs:** clients continuously predict locally every animation frame with `stepMotion()`/`stepContinuous`, sample inputs at 30 Hz and send `{seq, mx, my, atk, jump, dash, sup}`. Server applies the latest frame per tick; edge flags are derived server-side.
- **Prediction:** the local player uses the *same* movement math as the server (pads included, void blocking in preview). On each authoritative snapshot, unacknowledged inputs are replayed from the server state at a fixed 1/30 s step; visual error decays smoothly.
- **Interpolation:** remote players & bolts render ~65 ms behind the newest snapshot using a buffered pair; status/HP/score come from the latest snapshot.
- **3D camera & animation:** a high three-quarter chase camera clears walls and tall decor; character walk cycles advance by distance moved so stride matches velocity in both renderers.
- **Bots:** server-driven through the input pipeline. They use A* pathfinding with string-pulling and stuck-recovery strafing, plus mode-specific goal logic. Disconnected players are auto-piloted after disconnect and reclaimed on reconnect.
- **Rooms:** 5-letter codes; host auth via session cookie; players keyed by a client-generated key stored in `localStorage`. `POST /api/rooms` accepts host `settings` (`teams`, `target`, `durationSec`, `infiniteEnergy`, `bots`, `botLevel`) and applies them before creating the room. A host who joined as a player can cancel in the lobby (`host:leaveAsPlayer`) and return to spectator mode. Lobby preview runs the real engine movement; the host can switch games live (regenerating the map). Rooms without sockets expire after 75 s; lobby disconnect is cleaned up after 60 s.
- **Spectating:** every snapshot includes all players, bolts, pickups, zones and mode state, so the host client can render any player’s POV or the overview camera without any server round-trip.

---

## Scripts & testing

| Command | What it does |
| --- | --- |
| `npm run dev` | Server (tsx watch) + Vite dev server. |
| `npm run build` / `npm start` | Production client + bundled server. |
| `npm run typecheck` | Strict TypeScript check of shared, server, client and scripts. |
| `npm run test:sim` | Headless socket simulation (`scripts/sim-test.ts`): logs in as demo, creates rooms and plays **every native mode + all custom samples** with bots, real inputs, movement/ack assertions, question answering, end-of-game results. Run against a running server (`TEST_BASE`, default `http://127.0.0.1:3000`). |
| `node scripts/e2e-test.mjs` | Playwright-driven browser journey (host + mobile + desktop players): landing, demo login, Excel import, custom studio, lobby preview, Snowbrawl match, question modal, touch controls, director camera switching, results, game switch to 3D Crown Keepers. Requires `playwright-core` (dev dependency) and a local Edge/Chromium. |
| `node scripts/e2e-modes.mjs` | Visual QA: opens all 11 native modes + a custom mode with bots and captures follow/overview/results screenshots into `.tmp-shots/`. |

During development the suite was run against the built production server: all 14 simulation games (11 native + 3 custom), the host-options check (settings, infinite energy, cancel playing) and all browser flows passed with zero page errors.

---

## Security notes

- Passwords hashed with `scrypt` + per-user salt; sessions are random 256-bit tokens in `HttpOnly; SameSite=Lax` cookies (`Secure` in production).
- Teacher-only APIs and host socket actions verify room ownership.
- Custom mode code is untrusted input from the teacher’s own account: executed in a separate `vm` context with string code generation disabled, JSON-only boundary, result-size cap and per-call timeout. It cannot access Node.js, the filesystem, sockets or the network through the provided API. As with any in-process sandbox, only grant teacher accounts to trusted staff.
- Names and text inputs are sanitized and length-limited; all data is served same-origin; JSON body limit 1.5 MB.
- No secrets are committed; configure everything through environment variables.

## Known limitations / roadmap

- **Storage:** the JSON file store is ideal for a single classroom instance; for multi-instance scale swap `server/db.ts` for PostgreSQL.
- **Rendering:** 3D runs on WebGL (verified on software rendering in headless Edge); low-end devices benefit from the capped pixel ratio.
- **Legacy `.xls`:** the importer reads `.xlsx` and `.csv`; re-save old `.xls` files as `.xlsx` first.
- **Custom modes** run in-process; a dedicated worker per mode would isolate CPU-heavy community modes further.
- Ideas next: assignments, upgrade shops per mode, more themes & skins, question images, team chat/emotes.

## License

[MIT](LICENSE) © Ghawadi
