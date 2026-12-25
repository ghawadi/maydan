# Maydan — Game & Technical Design

This document explains **how Maydan plays** and **how it is built**. For brand & UI rules see [`STYLE.md`](STYLE.md); for the custom-mode SDK see [`docs/CUSTOM_GAMES.md`](docs/CUSTOM_GAMES.md).

---

## 1. Product goals

| Goal | Design consequence |
| --- | --- |
| Make review lessons feel like play | Questions are interleaved with real-time action; correct answers charge a team-swinging Super and heal/boost the hero. |
| Instant to understand, deep enough to replay | One movement stick + three actions. Each mode has one sentence of rules and a visible scoreboard. |
| Fair on phones and classroom laptops | Server-authoritative physics with identical 30 Hz simulation; client prediction and interpolation; touch controls sized for thumbs; HUD respects safe areas. |
| Bilingual by construction | Every string lives in an EN/AR dictionary; layout mirrors with CSS logical properties and `dir="rtl"`; canvas/3D name labels use the same font stack. |
| Teacher stays in control | Lobby with live map preview, bots, team tools, live quiz/game switching, Director spectating, pause/end controls, results & history. |
| Extensible by teachers | Custom modes are plain JavaScript against a small, well-documented `ctx` API, validated & sandboxed server-side. |

### Personas

- **Teacher (host)** — creates question banks, hosts from a laptop, wants students engaged and wants to see what each student sees. Needs minimal setup time: code + link → playing in under a minute.
- **Student (player)** — joins from a phone with a 5-letter code and a name, picks a hero, plays. No account, no download.

### Session flow

```
quiz + game selected
        │
        ▼
┌──────────────┐   host:start   ┌───────────┐  3.6 s  ┌─────────┐  target / time / survival  ┌────────┐
│    lobby     │ ─────────────► │ countdown │ ──────► │ playing │ ─────────────────────────► │ ended  │
│ real map POV │                │  inputs   │         │ 30 Hz   │                            │ results│
│ players walk │ ◄───────────── │  locked   │         │ loop    │ ◄──── host:rematch ─────── │ podium │
└──────────────┘ host:backToLobby└───────────┘         └─────────┘   (fresh map)              └────────┘
```

- **Lobby:** the selected game’s map is generated immediately. Players spawn and use the real movement engine (inputs locked to movement; combat disabled; void tiles block movement in preview). The host sees the full map (overview) and can switch to any player’s POV. Bots stand idle until start.
- **Countdown (3.6 s):** players are placed at team/FFA spawns, initial entities are spawned, controls lock, the objective card + a large 3-2-1 overlay shows mode rules.
- **Playing:** 30 Hz simulation & snapshots. Hosts default to following the first connected human (or themselves if they joined as a player).
- **Ended:** results are computed, a `GameRecord` is saved, podium & stats are shown. Host can **Play again** (fresh random map) or **Back to lobby** (same room, fresh lobby map). Players wait or leave.

---

## 2. Core systems

### 2.1 Movement (`shared/motion.ts`)

One deterministic `stepMotion()` runs on the server and in the client predictor.

- **2D:** top-down circle (radius 0.33 units, tile = 1 unit) on the world plane. Acceleration 66 u/s², deceleration 58 u/s²; velocity is approached asymptotically to the input target → crisp but not twitchy.
- **3D:** same plane physics in metres (tile = 2 m, radius 0.5 m, ground speed 7.0–7.4 m/s), plus gravity 25 m/s² and jump velocity 8.8 m/s. Air control: 26 accel / 14 decel.
- **Knockback / slide:** modes add impulses (`knock()`), set `slideT` to switch to low-friction sliding (15 u/s²) and optionally stun (`stunT`) which zeroes input speed.
- **Collision:** circle approximated by its AABB against the tile grid; axis-separated movement gives natural wall sliding. Out-of-bounds counts as solid. Tile `2` = void: non-solid in play (Knockback falls off the island), solid in lobby preview.
- **Pads** (inside `stepMotion`, so they are predicted too): `boost` multiplies top speed ×1.36; `jumppad` launches (2D: 19 u/s along pad direction; 3D: vertical `8.8×1.3` + 7 m/s horizontal). A per-actor `padT` cooldown avoids repeated triggers.
- **Server-only interactives:** teleporters (1.7 s cooldown) and heal pads (+9 HP/s) are applied after movement.

### 2.2 Question economy — energy only (no points)

Questions are pull-based during play: a prominent **? Answer** button (pulsing every ~3.8 s) or `Q` opens a non-pausing sheet. The mode keeps simulating; the player’s input is zeroed while the sheet is open.

**Answering questions never awards points, grades or accuracy stats.** Like Gimkit, the answer is the *energy* that fuels abilities for the arena; the only score comes from playing the mode (KOs, captures, zones, coins, goals…).

| Outcome | Effect |
| --- | --- |
| Correct | **+25 Super** (max 100) — the only reward. Mode hook may add its own effect (native modes add none). |
| Wrong | Nothing — just a 1.5 s cooldown before the next answer. |

- Filling the Super meter makes the HUD star glow and unlocks the mode’s Super; there are no heal/boost/slow effects attached to answers and `qscore` stays 0 (legacy field kept for stored history compatibility).
- **Infinite energy (host option):** when `settings.infiniteEnergy` is true, `tickPlaying()` pins every living player’s `sup` to 100 before `mode.tick(dt)`, `simulateBotQuestions` is skipped, the client hides the Answer button (replaced by an ∞ chip) and blocks opening the sheet. `trySuper()` enforces a universal 0.9 s cast lock (`supLockT`) so infinite energy cannot spam casts in the same frame. The option is set from the Host page (`POST /api/rooms` → `settings.infiniteEnergy`) and toggled live in the lobby panel.
- Question selection is tracked client-side (no repeat within 10 recent questions) from the room’s shuffled, answer-stripped question list. The server validates answers against the original bank; the client never receives the answer key.
- Bots answer every 4.2–8.8 s with 42 % / 62 % / 82 % accuracy by difficulty to charge their own Super. Eliminated players cannot answer.
- End-of-game awards: **Game MVP** (top mode score) only.

### 2.3 Super meter & abilities

- Super meter 0–100; +25 per correct answer. Consumption and effect are mode-specific (`trySuper()` checks readiness, resets the meter, applies a 0.9 s `supLockT` cast lock, sets the cast animation and a brief glow). With **Infinite energy** enabled the meter is refilled to 100 every tick for living players.
- Universal status bits in snapshots: `BOOST, SHIELD, SLOW, INVULN, STUN, RAPID, SUPER, CARRY, SLIDE`. Drives visuals, HUD chips and prediction.

### 2.4 Bots (`server/modes/helpers.ts`)

- Bots are regular `ServerPlayer` objects driven through the same input pipeline (`mx,my,atk,jump,dash,sup`) and rendered identically.
- **Navigation:** A* on the tile grid (8-directional, corner-cut prevention, binary heap, string-pulled with padded line-of-sight). Bots detect being stuck over 0.5 s and briefly strafe; path cache refreshes every 0.35–0.55 s or when the target cell changes.
- **Difficulty:** Rookie / Pro / Legend change question accuracy (0.42 / 0.62 / 0.82). Hosts choose the difficulty when adding a bot.
- **Auto-pilot:** a disconnected human’s hero is driven by the mode’s bot AI until reconnect (or 60 s lobby cleanup).
- **Roster:** on start, teams modes guarantee ≥2 players per team and FFA ≥3 players total by adding Pro bots. The host may add more (up to 14 total entities).
- Mode AIs are deterministic rule-based: pick goals (nearest enemy/zone/flag/coin/crown/ball), keep preferred range, use cooldowns, kite lava/void edges, and flee with the crown. They are intentionally beatable: humans have prediction-smooth control, tactical item use and smarter positioning.

### 2.5 Networking & prediction

- **Transport:** Socket.IO (WebSocket preferred, polling fallback), same-origin, cookie session for hosts, key-based identity for players.
- **Tick loop:** one self-correcting `setTimeout` chain per room (30 Hz target). It compensates for drift so long matches do not slow down, and skips catch-up bursts when the event loop stalls. At the top of each playing tick: decay timers, apply latest human inputs, reset bot input frames. If the room has **Infinite energy** enabled, every living player's Super is pinned to 100. Then `mode.tick(dt)`: bot AI → movement → interactives → mode rules → win checks. After tick: compute effective speed multiplier `sp` and status bits `st`, then broadcast a snapshot.
- **Snapshot:**
  `{tick, t, players[{id,n,sk,b,con,team,x,y,z,vx,vy,vz,dir,hp,mhp,alive,score,qs,sup,st,anim,sp,ack,g,ex?}], bolts, pickups, zones, mode, fx[]}`
  `fx` carries transient events (`hit`, `splat`, `shoot`, `capture`, `goal`, `super`, `crate`, `bank`, `crown_take`, `bomb_pass`, `shrink`, …) used for both synthesized sound and particle bursts. Positions are resolved on the client from player ids when omitted.
- **Prediction:** the client predicts the local hero **continuously on every animation frame** using `stepMotion`/`stepContinuous` with variable `dt` so motion is smooth on 120 Hz displays, while input samples are still emitted at 30 Hz (`seq++`). Each snapshot includes the player’s `ack`; unacknowledged samples are replayed from the authoritative state at a fixed 1/30 s step. The positional error is kept as a decaying visual offset (snapped if > 2.4 units), so corrections are invisible.
- **Interpolation:** remote entities are rendered ~65 ms in the past between the two snapshots bracketing that time (with mild extrapolation up to 0.2 segment when packets stall). Local-player prediction is bypassed while dead, in countdown, or when spectating someone else.
- **Audio:** per-event volume is attenuated by distance from the camera focus (global events are full volume). UI sounds and question feedback play locally. Per-sound-name throttling prevents bursts.
- **Reconnection:** socket reconnect rejoins with the host cookie or player key, reattaches the same entity, updates the meta, and resumes. A host keeps control as long as their account matches `hostId`.
- **Host-as-player:** the host socket can own a player entity (`hostPlayerId`). When the host spectates someone else, their own input stream becomes zero so the hero idles. In the lobby, `host:leaveAsPlayer` removes the host's entity, clears `hostPlayerId` and `socket.data.pid`, emits `room:you {pid:null}` (client returns to the map overview) and the host becomes a pure spectator again.

### 2.6 Director mode (host spectating)

- Every client receives all entities, so a host can render any player’s POV locally.
- `resolveFocus()` decides the focus: player role → own pid; host → overview, explicit `selId`, or auto (own pid if joined as a player, else first connected human, else first bot).
- The host bar lists **Overview** + every player with avatar/live badge; arrows cycle; emphasis scrolls the active chip into view. The follow camera, focus HUD card and nameplate highlight all use the selected target.
- In 3D, switching targets snaps the smoothed camera if the target is far away, otherwise it eases across.

### 2.7 Maps (`server/mapgen.ts`)

- Seed per map generation (`code:counter:random`); every lobby/game change produces a fresh layout. Full map sent once via room meta (`mapVersion` bumps).
- **Arena builder:** border walls → obstacle clusters (blocks, bars, L-shapes, pillars) stamped with symmetry (`rot`, `mirrorX`, `both`, or none for FFA chaos) while skipping reserved zones (center clearing, team bases, zones, corridors) → force-clear circles → flood fill from the center and convert unreachable pockets to walls (guaranteed connected play area).
- **Spawns:** teams get mirrored arcs near opposite edges (up to 8 per side); FFA gets a ring of up to 16 spread spawn points. Spawn picking avoids occupied points and faces the arena center.
- **Interactives:** boost, jumppad, teleport-pair and heal pads placed on floor cells away from spawns, the center and each other; jump pads point toward the arena center. Pairs are placed far apart (> 8 tiles).
- **Sizes:** 2D arenas 40×27 (Snow, Fuse), 42×28 (Tag), 42×27 (CTF), 54×36 (Battle Royale), 40×27 (Lava), 43×27 (Heist). 3D: Crown 21×21 tiles of 2 m (42 m square), Skyball 36×22 (72×44 m), Sky Sprint 30×24 tiles.
- **Special generators:**
  - *Knockback:* circular sky island (radius ≈ 12 tiles) made of void tiles outside the disc; four symmetric void holes; no outer walls; spawn arcs left/right; tiered jump/boost/heal pads. Bots treat void as blocked in A*. During play the island is a shrinking circle (see mode rules): anyone outside the safe radius falls, and respawns pick a random point well inside the new radius.
  - *Skyball:* central pitch corridor and both goal mouths kept free; light rot-symmetric cover clusters top/bottom; goals at x = 3 m and w − 3 m with 8.8 m mouths; team spawns near their own goal.
  - *Sky Sprint:* rounded-rectangle loop centreline (≈ 180 m); floor carved 2.05 tiles around it, everything else indistinguishable walls for collision; 8 checkpoints (index 0 = start/finish), start grid of 10 behind the line, 5 boost pads, neon rails generated by the renderer from floor/wall edges.
- **Custom modes:** generic arena sized from metadata (teams symmetric or FFA ring) with automatic pads.

### 2.8 Native mode designs (rules, numbers & bots)

Common: 100 HP baseline unless noted; snapshots at 30 Hz; time limit default 240–300 s; host can tune target & duration in the lobby (defaults per game).

#### Snowbrawl — 2D, Teams/FFA
- Speed 4.3, **200 max HP**. Attack throws a snowball (speed 13.6, TTL 1.0 s, **34 dmg**, radius 0.24) with auto-aim at the nearest visible enemy (≤ 11 units) else facing. Cooldown 0.52 s (0.2 s with rapid fire).
- **6 hits** melt a full-health hero → 2.4 s respawn at a random spawn point chosen away from living enemies (so spawns never feel camped). Crates (4 on map, respawn every 12 s) grant 6.5 s rapid fire. Super: 3 s rapid + a 9-snowball fan (30 dmg bolts).
- Score: KOs (teams share a score; FFA individual). First to target (25) or leader at time-up.
- Bots: keep 3.4–6.2 units from the nearest enemy, strafe, shoot when line-of-sight < 10, grab crates when no enemy, super at < 7.

#### Knockback — 2D, Teams/FFA
- Speed 4.7, dash 6.6 impulse (1.15 s CD). Shove (0.82 s CD) hits the nearest enemy within 1.62 units (cone or close range) with a 9.4 impulse, 0.22 s stun, 0.52 s slide and records the attacker for 3.5 s.
- **Shrinking island:** the safe circle starts at the map’s full island radius. Cycle: wait 18 s → shrink slowly over 10 s (multiplying radius by 0.80, floor 3.2 tiles) → wait 12 s → repeat. During shrink the boundary ring is highlighted, a `shrink` FX fires, and the HUD shows the phase/countdown. A hero whose feet are outside the current safe radius plummets and is credited as a ring-out; snapshot `mode.island = {x, y, r, nextR, timer, phase}` drives the 2D sky/cloud dissolve overlay and boundary rings. Bots stay clamped inside the safe radius.
- Falling or shrinking out = KO with credit to the last hitter within 3.5 s; 2.4 s respawn at a random safe spot away from enemies. Super: 3.35-radius nova, up to 20 impulse (can ring out rivals during a shrink).
- Target 20 ring-outs (FFA 15). Bots approach, shove, avoid the shrinking rim, dash in when on the inner 60 %.

#### Tag: Domination — 2D, Teams
- Speed 4.5. Three zones (center + rot-symmetric pair, radius ≈ 2.3). Standing alone in an enemy/neutral zone captures it in 2.1 s (progress pauses/contests when both teams are present). Owned, uncontested zones earn 1 point/s each.
- Tag (0.95 s CD): nearest enemy ≤ 1.65 → 1.0 s stun, 1.45 s immunity, small shove. Frenzy Super: 2.7 s of 2.35 range + 0.32 s CD + speed boost.
- First to target (60) or leader at 4:00. Bots value uncaptured zones, contest, tag in range and super in crowds.

#### Capture the Flag — 2D, Teams
- Speed 4.7 (×0.92 while carrying). Bases at opposite ends. Touch an enemy flag to carry it; tag carriers/enemies (0.95 s CD, 1.15 s stun + 1.85 s immunity, drops flag). Dropped flags return after 12 s or when touched by their owner. A carrier scores by touching their own base **while their own flag is home** → +1, flags reset. First to 3.
- Bots dynamically pick: carry home → defend chased carrier → return dropped flag → fetch enemy flag → escort.
- Super: speed boost + 2.7-radius tag pulse.

#### Battle Royale — 2D, FFA
- Speed 4.5. 16 spawns, 12 pickups on map (heal +35, shield 9 s halving damage, rapid 6 s). Star bolts: 17 dmg, 0.5 s CD (0.22 rapid), plus 5-bolt super with shield/rapid.
- Storm: starts covering the map (r ≈ 0.97 × half diagonal), phases alternate wait (14–15 s) → shrink (11–12 s) to 62 % radius around a drifting center, minimum 3.2. Outside: 7.5 HP/s. 100 HP base. Last alive wins; kills are tie-break score. Bot AI heads to safe points, loots, duels and uses the super.

#### Floor is Lava — 2D, FFA
- Speed 4.5, 100 HP. 5.5 s grace then the safe rectangle (centered, shrinks 15 % every 8.5 s to a 5×5 core) burns for 36 HP/s; inside regenerates 6 HP/s when not recently hit.
- Lava bolts: 13 dmg + 5.6 push, 0.85 s CD. Super: 3.15-radius shockwave pushing enemies 12. Heal (+32) and shield (8 s) pickups. Eliminations permanent; last alive wins.
- Bots hug the safe inset, retreat toward the center when outside, shoot visible enemies, shove with super when close.

#### Vault Heist — 2D, Teams (Maydan original)
- Speed 4.3; each carried coin slows 2.2 % (max 10 → −22 %) and lights up a coin chip above the nameplate. Up to 26 coins on the map (spawn every 0.8 s while below cap, away from vaults) + 3 coin crates that also heal +15 and drop 3 coins.
- Touch a coin to collect. Stand in your team’s vault circle to bank everything. Shove (0.9 s CD): push 6.6 + stun 0.3 s + drops 45 % of the victim’s carried coins. Deaths drop 50 % and respawn after 3.2 s. Correct answers give only Super energy (no bonus coins).
- Super “Magnet”: 3.6 s pulling coins within 5.8 units, collecting within reach. First team to target (120) wins. Bots bank at 5+ coins (or near the vault), otherwise chase coins and shove nearby rivals.

#### Fuse Frenzy — 2D, FFA (Maydan original)
- Speed 4.6 (holder ×1.05). One bomb spawns at the map center with a 13 s fuse (drops to 7.5 s over rounds). Touching a free bomb makes you the holder.
- Holder attack (0.32 s CD): tag an enemy within 1.78 units to pass the bomb (receiver gets a 1.15 s escape boost). Non-holders shove (0.88 s CD) for 7.4 impulse, 0.42 s stun. Explosion radius 2.3 knocks everyone inside out of the round (holder explosion credit goes to the holder for tie-break score). Bomb respawns after 1.9 s at the safest sampled floor point.
- Super: holder adds +2.9 s to the fuse (capped at max + 2.2 s); others get a speed boost + 2.85-radius shove nova. Bots holding the bomb chase; others flee from holders, wander, or shove a stunned holder. Last survivor wins.

#### Crown Keepers — 3D, Teams/FFA (Maydan original)
- Speed 7.0, jump + jump pads (vertical launch + forward push). Crown floats at the center pedestal; touching it (≤ 1.45 m) makes you holder and earns 1 point per second.
- Shove (0.95 s CD): 2.55 m cone, 9.4 m/s horizontal + 3.7 m/s vertical pop, 0.32 s stun, drops the crown. Dash (1.9 s CD): 8.2 m/s burst. Super: 4.5 m nova (up to 11.8 m/s + pop) that also dislodges the crown.
- First team to 60 (FFA 40) or leader at time-up. Bots: runner grabs free crowns, holder samples 20 flee points away from enemies and dashes away, chasers pursue and shove, super near the holder.

#### Skyball — 3D, Teams (Maydan original)
- Speed 7.2, dash 8.6 (1.75 s CD), jump. Ball radius 1.05 m, bounces off walls (×0.8) and floor (×0.52 vertical), ground friction 1.65 m/s², capped 26 m/s, gravity 25 m/s².
- Running into the ball pushes it with `relative speed × 1.14 + 0.85` (dash multipliers 1.38 + 1.6); kick (0.68 s CD) within 3.55 m and in front adds ~15.4 m/s with a 3.3 m/s loft (stationary taps aim at the ball). Super: if the ball is within 6.8 m, blast it at 21.5 m/s toward the opponent goal with loft.
- Goal mouths at x = 3 m and w − 3 m, 8.8 m wide, under 3.4 m; crossing the line scores; kickoff resets players & ball with a 1.7 s freeze. First to 5 (host tunable) or leader at time-up.
- Bots compute the point behind the ball on the goal line, loop around when caught ahead, kick when facing the goal, dash on long approaches and super within 6 m.

#### Sky Sprint — 3D, FFA race (Maydan original)
- Speed 7.4, dash 9.2 (2.0 s CD), pulse (1.45 s CD): 4.0 m cone slowing rivals 35 % for 1.35 s. Super: 3.1 s overdrive (×1.42 speed, golden ring, glow, trail).
- 8 gates must be passed in order; crossing gate 0 after gate 7 completes a lap. 3 laps. First finisher triggers a 9 s countdown; the race also ends when everyone finishes or the time limit hits (ranked by progress = lap×1000 + gates×100 + distance to next gate).
- Cycling pads are placed on the centerline; bots follow the centerline with 6–10-sample look-ahead, lane offsets to reduce clumping, straightness-gated dash/overdrive and pulse when a rival is right ahead.

#### Custom modes
See [`docs/CUSTOM_GAMES.md`](docs/CUSTOM_GAMES.md).

---

## 3. Lobby, teams & bots

- **Pre-game settings:** `POST /api/rooms` accepts `{quizId, gameId, settings:{teams?, target?, durationSec?, infiniteEnergy?, bots?, botLevel?}}`. The room applies `hostSetSettings()` (format, target, duration, infinite energy) and pre-creates `bots` bots (0–12, level 0–2) via `hostAddBot()` before the lobby opens. The host page exposes all of these: question bank, arena, format, infinite energy, target score, time limit, bots count and difficulty. The lobby panel can toggle format, infinite energy, target, duration and quiz live.
- **Host as player (cancelable):** **Join as a player too** creates a host-owned entity and switches the host to its POV. Before starting, the lobby shows **Cancel playing — spectate** (`host:leaveAsPlayer`) which removes the entity and returns the host to the map overview.
- **Team assignment:** auto-balanced alternation by join order; hosts can toggle a player’s team, shuffle all, or switch optional games between teams and FFA (all `team = -1`). Game switches reset teams to the new game’s format.
- **Playable roster:** start auto-adds bots to reach 2 per team (team modes) or 3 total (FFA). Bot difficulty defaults to the level chosen at room creation (Pro = level 1).
- **Late joining:** allowed in lobby, countdown and play. During play the new player gets a fresh spawn, full HP and 1.5 s spawn protection; team chosen from the smaller side. Mode hooks initialize racer/coins/etc.
- **Kicking:** host can remove any non-host player/bot; kicked players get a notice and return to the join screen.
- **Leaving:** players in the lobby are removed immediately; during a game they enter auto-pilot and can rejoin with the same key.
- **Question bank switch:** host can change the quiz in the lobby; all clients receive the new stripped question list immediately.

---

## 4. Characters: consistency across 2D & 3D

- **Skins** (ten male heroes selectable at join): Omar, Zaid, Salem, Fahad, Rashid, Sultan, Tariq, Yousef, Majed, Nawaf. Each defines `primary` (top), `secondary` (pants / shoe trim), `accent` (hat/trim), `skin` (face, hands and neck), `hair` and one of seven headgear kinds: `cap`, `hood`, `helmet`, `crest`, `antenna`, `wreath`, `wrap` (keffiyeh + agal cords). **Faces are intentionally featureless** — a plain head in the same tone as the skin with soft top-light shading and no eyes, mouth, mask or visor; hair and headgear sit on top. `getSkin()` falls back to `omar`, and saved legacy ids are refreshed via `needsSkinRefresh()`.
- **Shared rig inputs:** `computePose({phase, move, anim, animT, grounded, vz, stunned, time})` returns `{legA, legB, armA, armB, lean, bob, squash, air, reach}`.
  - Walk cycle phase accumulates with distance travelled; leg swing ±0.78 rad, arms counter-swing, bob & forward lean scale with movement.
  - Attack: main arm snaps forward (up to ~2.3 rad) within 0.28 s; dash: streamlined lean with arms back; hit: recoil; super: both arms thrown up; airborne: tucked legs + raised arms; stunned: wobble pose.
- **2D painter (`character2d.ts`):** draws at feet coordinates in world units: shadow, team ring, grounded arcs, back/front limbs, gradient torso with team scarf + trailing ribbon, featureless skin-toned head (hair cap/fringe + hat per skin), attack reach glow, hit flash silhouette, shield bubble, invulnerability dashes, orbiting stun stars, slow crystals. The same `paintAvatar()` renders UI avatars (join picker, lobby, podium) so branding is consistent everywhere.
- **3D rig (`character3d.ts`):** primitive meshes (capsule limbs, plain sphere head in the skin material, hair volume, torus scarf/belt, hat geometry per kind) arranged in the same proportions and colours. Feet at origin → model height ≈ 2.05 m. The same pose values map to limb rotations (`rotation.x = -angle`), torso lean, bob and squash. Extras: emissive hit flash, shield/invuln bubble, orbiting stun stars, team ring that recolors during super/boost, cached canvas-sprite name label.
- **3D chase camera:** high three-quarter camera (≈ 6.8 above, 6.6 behind the focused hero) with exponential smoothing and velocity lookahead; clears 2.4-unit walls and tall decor so the animated limbs stay visible even next to pillars.
- **Readability rules:** team identity is always doubled (ring color + scarf/badge + HUD color) so color-blind players can rely on name chips; status is encoded by distinct shapes (bubble, stars, crystals) not only color.

---

## 5. Data model (JSON store)

```ts
UserRecord    { id, name, email, salt, passHash, createdAt }
Session       { token, userId, expiresAt, createdAt }
Quiz          { id, ownerId, title, subject, language, questions[Question], createdAt, updatedAt }
Question      { id, prompt, answer, wrong[] }
CustomGame    { id, ownerId, name, engine, description, code, createdAt, updatedAt, summary }
GameRecord    { id, ownerId, roomCode, gameId, gameName, quizTitle, startedAt, endedAt, durationSec,
                winnerName, reason, players: ResultRow[] }
ResultRow     { id, name, skin, isBot, team, score, qscore (legacy 0), correct, wrong, rank, winner }
```

- Written atomically (temp file + rename) with 250 ms debounce and a flush on SIGTERM/SIGINT. Sessions expire after 30 days and are pruned.
- History keeps the last 4 000 finished matches; dashboard aggregates quizzes, questions, custom modes, games hosted and play time.

### REST surface (summary)

| Method & path | Purpose |
| --- | --- |
| `GET /api/health` | Health check (Coolify). |
| `POST /api/auth/register · login · demo · logout`, `GET /api/auth/me` | Teacher auth (demo creates/logs into the demo classroom). |
| `GET/POST /api/quizzes`, `GET/PUT/DELETE /api/quizzes/:id`, `POST /api/quizzes/:id/duplicate` | Question bank CRUD. |
| `POST /api/quizzes/import` | Normalized Excel/CSV rows → new or appended bank. |
| `GET/POST /api/custom-games`, `GET/DELETE /api/custom-games/:id`, `POST /api/custom-games/validate` | Custom mode management & sandbox validation. |
| `GET /api/stats`, `GET /api/history` | Dashboard aggregates & game history. |
| `POST /api/rooms`, `GET /api/rooms/:code` | Create a room (host; accepts `settings {teams,target,durationSec,bots,botLevel}`) / public room info for the join page. |

### Socket events (summary)

- Client → server: `host:join`, `player:join`, `input`, `question:answer`, `host:setGame | setSettings | setQuiz | addBot | kick | shuffleTeams | setTeam | start | end | backToLobby | rematch | joinAsPlayer`, `leave`.
- Server → client: `room:meta`, `room:questions`, `room:you`, `snap`, `question:result`, `room:removed`, `room:closed`, `room:replaced`.

---

## 6. Custom mode sandbox

1. **Harness + user code** are compiled once as a single `vm.Script` in a fresh context (`codeGeneration: {strings: false, wasm: false}`).
2. Each host→sandbox call sets a JSON string argument on the context and executes a precompiled `__run(__args)` under a **90 ms timeout**; the sandbox returns a JSON string with commands, mutated players/zones/hud.
3. The adapter applies player field writes (position, velocity, hp, score, super, speedMul, alive, eliminated, state), executes commands in order (`fx`, `spawnBolt`, `removeBolt`, `spawnPickup`, `removePickup`, `knock`, `teleport`, `damage`, `heal`, `respawn`, `finish`, `log`), syncs zones & HUD and checks for a requested finish. Output strings over 500 KB are rejected.
4. **Engine guarantees:** players are moved before `tick`; bots and auto-piloted humans are steered generically toward pickups/centre and press Attack/Super in range; questions give standard rewards; the round auto-finishes at the time limit by score.
5. **Validation** builds a real generated arena, three synthetic players, calls `setup`, injects 45 ticks and all action hooks, and returns a precise error message + extracted `meta`.
6. **Metadata → GameMeta:** `teams: true → 'only'`, `false → 'none'`; theme clamped to the 10 shared themes; engine, speed, target, duration, map size and density clamped to safe ranges; custom modes appear in the host game picker as `custom:<id>`.

---

## 7. Error handling, resilience & limits

- A thrown error inside a mode tick is caught per room and logged; the loop keeps running for other rooms.
- Malformed JSON bodies → `400 {error:'bad_json'}`; oversized bodies → `413`.
- Custom mode errors are rate-limited in logs and never crash the room.
- Room lifecycle: created on `POST /api/rooms`; loop only ticks when at least one socket is attached; destroyed 75 s after the last socket leaves; hard cap 8 h.
- Limits: 14 entities per room, 400 questions per bank, 32 000 chars custom code, 1.5 MB JSON bodies, 80 KB socket messages.

---

## 8. Testing strategy

- **TypeScript strict** across shared/server/client/scripts.
- **`scripts/sim-test.ts`** (headless Socket.IO clients):
  - Demo login, room creation for every native game + saved custom samples.
  - Asserts map integrity, lobby snapshots, countdown → playing transitions, snapshot rate, acknowledged inputs, actual player displacement, FX emission and result generation.
  - Answers a question correctly and asserts that Super is charged (+25) while quiz points stay 0, then submits a wrong answer. A dedicated options check verifies host settings (format/target/duration/bots/level/infiniteEnergy), cancels the host player slot via `host:leaveAsPlayer`, and confirms Super stays at 100 in an infinite-energy game.
- **`scripts/e2e-test.mjs`** (Playwright + Edge): full teacher & two-student journey across 2D Snowbrawl and 3D Crown Keepers, including CSV import, custom validation/save, touch joystick, keyboard actions, question modal, pause menu, results and game switching; fails on any console/page error.
- **`scripts/e2e-modes.mjs`**: boots all 11 native modes + a custom mode with bots and captures follow/overview/results screenshots for visual QA.
- **QR, themes & RTL checks:** the join page’s camera scanner uses `jsqr` against `getUserMedia`; the lobby QR uses `qrcode` rendered onto a canvas. Visual QA covers both dark and light themes on landing, dashboard, quiz list/editor, host and join, plus LTR/RTL mobile gameplay verifying physical joystick-left / actions-right layout.

---

## 9. Future work

- Swap the JSON store for PostgreSQL and move custom modes into worker threads (or isolates) per room.
- Replay recording (snapshots are already compact) for post-game review.
- Per-mode upgrade shops using arena score, more maps/themes, question images and audio read-aloud for accessibility.
- Tournament/assignment scheduling, team chat & emote wheel, spectate links for parents.
