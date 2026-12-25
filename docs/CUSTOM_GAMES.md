# Maydan Custom Games — SDK & AI-Agent Guide

Maydan lets teachers invent their own 2D or 3D game modes by pasting JavaScript into **Dashboard → Custom games → New custom mode**. The studio validates the code in a sandbox, extracts its metadata, saves it, and adds it to the host lobby as a playable arena (`custom:<id>`).

This guide is the same reference that ships inside the app (copyable from the studio and embedded in the **Copy AI prompt** button).

---

## 1. Workflow

1. **Open the studio:** Custom games → New custom mode.
2. **Start from a template** (Star Rush 2D FFA, Zone Control Lite 2D teams, Gem Hunt 3D FFA) or delete the code and paste your own.
3. **Optional — use an AI agent:** open the “Build it with an AI agent” panel, write your idea (or leave blank for a surprise), choose **2D** or **3D**, press **Copy AI prompt**, paste it into your favourite coding AI, and copy the generated code back into the editor.
4. **Validate & preview:** runs `setup` + 45 simulated ticks + all action hooks against a real generated arena and reports the first error with the hook name (e.g. `tick(): TypeError: ...`).
5. **Save custom mode.** It appears in Custom games and in the host game picker. Room hosts can pick format? No — `teams` in metadata decides: `true` = two teams, `false` = free-for-all.

### Global rules

- Code runs in a sandboxed JavaScript context (Node `vm`): **no imports, require, DOM, network, timers (setTimeout/setInterval), async** — only synchronous JS + the `ctx` API.
- Max code length **32,000 characters**, each hook call has a **~90 ms** time budget, and the JSON output is capped.
- Call `defineMode(def)` once at the top level.
- Everything you draw, spawn or change is done through the plain objects and `ctx.*` methods below. Changes to player fields are applied after the hook returns; commands run in the order you issued them.

---

## 2. SDK reference

### `defineMode({ meta, setup, tick, onAttack, onDash, onSuper, onQuestion, onKilled })`

**meta** (all optional except `name`):

| Field | Type | Notes |
| --- | --- | --- |
| `name`, `nameAr`, `description`, `descriptionAr` | string | Shown on cards & HUD. Arabic shown in the Arabic UI. |
| `engine` | `'2d'` \| `'3d'` | 2D top-down (tile = 1 unit) or 3D third-person (tile = 2 m, jumping + jump pads). Default `'2d'`. |
| `theme` | `'neon' \| 'snow' \| 'wild' \| 'vault' \| 'temple' \| 'sky' \| 'volcano' \| 'fortress' \| 'island' \| 'foundry'` | Visual theme for map, sky and decor. |
| `teams` | boolean | `true` = two teams (team 0 & team 1, host can't disable). `false` = free-for-all (everyone `team = -1`). |
| `speed` | number 2..12 | Movement speed (default 4.4 in 2D, 7.0 in 3D). |
| `target` | number 1..1000 | Recommended win score; becomes the host default and `ctx.settings.target`. |
| `duration` | seconds 60..900 | Time limit (`ctx.settings.durationSec`). The server auto-finishes at the limit by score if code doesn't finish earlier. |
| `cols`, `rows` | numbers | Map size in tiles: 2D 16..60 × 14..42, 3D 16..40 × 14..34. A symmetric random arena is generated for you. |
| `density` | 0.02..0.3 | Obstacle density (default 0.13). |
| `accent`, `accent2` | hex colors | Card/HUD accents. |

### `ctx`

| Property | Description |
| --- | --- |
| `ctx.dt`, `ctx.time` | Tick delta in seconds; seconds since round start. |
| `ctx.settings` | `{ teams: boolean, target: number, durationSec: number }`. |
| `ctx.map` | `{ cols, rows, tile, w, h, engine, theme, walls: number[] (0 floor, 1 wall), interactives: [{id,type:'boost'|'jumppad'|'tp'|'heal',x,y,r,dir}] }`. |
| `ctx.players` | Array of player objects (below). |
| `ctx.bolts` | Live bolts `{ id, x, y, z, vx, vy, vz, kind, color, team, owner, damage, radius, ttl, data }`. |
| `ctx.pickups` | Live pickups `{ id, x, y, z, kind, sub, team, ttl }`. |
| `ctx.zones` | Whatever you last assigned. Set `ctx.zones = [...]` to draw discs/rings/arcs on the ground. Starts `[]`. |
| `ctx.hud` | Whatever you last assigned. Shown in the objective card. Recommended: `{ title, lines: [string], scores: [number, number] \| string[] }`. |

### Player object (read/write)

`id`, `name`, `team` (0 | 1 | -1), `isBot`, `connected`, `x`, `y` (ground position), `z` (height, 3D), `vx`, `vy`, `vz` (velocity), `dir` (facing radians, 0 = +x), `hp`, `maxHp` (100), `alive`, `grounded`, `score` (leaderboard + win logic), `qscore` (legacy, always 0 — questions never award points), `super` (0..100 energy), `speedMul` (applies from the next tick, 0.1..3), `eliminated` (eliminated players can't answer questions), `state` (free-form persistent object for cooldowns etc.), `input`:

```js
p.input = {
  mx, my,              // move axes -1..1
  atk, jump, dash, sup, // held buttons
  attackPressed, dashPressed, jumpPressed, superPressed // true only on the first tick after pressing
}
```

### `ctx` methods

| Method | Effect |
| --- | --- |
| `ctx.fx(type, { x, y, z, player, color, value, kind })` | Visual + sound effect. Types: `hit, shove, swing, pop, pickup, coin, bank, super, nova, explode, capture, score, goal, kick, tag, finish, lap, gate, qok, qbad, spawn, tp, bump, heal, shield, rapid, flag_take, flag_drop, flag_return, crown_take, crown_drop, bomb_take, bomb_pass, bomb_spawn, pulse, pulsehit, elim, cool`. |
| `ctx.spawnBolt({ x, y, z, vx, vy, vz, kind, color, team, owner, damage, radius, ttl })` | Spawn a visual projectile. `kind`: 0 snowball, 1 star, 2 lava, 3 shockwave, 4 pulse, 5 generic. The engine moves bolts (straight line, gravity in 3D) and removes them on walls or when `ttl` runs out. **Bolts never damage by themselves** — check collisions in `tick`. |
| `ctx.removeBolt(id)` | Remove a live bolt. |
| `ctx.spawnPickup({ x, y, z, kind, sub, team, ttl })` | Add a pickup visual. Kinds: `crate`, `coin`, `heal`, `shield`, `rapid`, `gem` (`sub:'star'` draws a gold star, `sub:'gem'` a diamond), `custom`. Pickups are collected only when your code removes them + grants the reward. Bots walk toward pickups automatically! |
| `ctx.removePickup(id)` | Remove a pickup. |
| `ctx.knock(id, ix, iy, { stun, slide, pop })` | Add an impulse (world units/s), optional stun seconds, low-friction slide seconds, and vertical pop (3D). |
| `ctx.teleport(id, x, y, z)` | Instant reposition (keeps score). |
| `ctx.damage(id, amount, sourceId)` | Applies shields/hit flash/death. Calls `onKilled` if it kills. `sourceId` optional. |
| `ctx.heal(id, amount)` | Heal a living player (cap 100). |
| `ctx.respawn(id, x, y, z)` | Revive (at own spawn if x/y omitted) with 100 HP and 1.2 s spawn protection. |
| `ctx.finish({ winnerTeam, winnerId })` | End the round now (`winnerTeam` 0/1 in team modes, `winnerId` in FFA). |
| `ctx.log(value)` | Server console (debug only). |
| `ctx.random()` | `Math.random()`. |
| `ctx.dist(ax, ay, bx, by)` | Euclidean distance. |

### Hooks

| Hook | When | Notes |
| --- | --- | --- |
| `setup(ctx)` | Once at round start. | Spawn initial pickups, initialise `p.state`, `ctx.zones`, `ctx.hud`. |
| `tick(ctx, dt)` | 30×/s during play. | The engine has **already moved** every living player this tick (inputs, walls, boost/jump pads, teleporters, heal pads). Do combat, pickups, scoring, HUD, `ctx.finish`. |
| `onAttack(ctx, p)` | Edge-triggered when `p` presses Attack. | Check your own cooldown in `p.state`; call `ctx.fx`, `spawnBolt`, `knock`, `damage`, … |
| `onDash(ctx, p)` | Edge-triggered on Dash. | |
| `onSuper(ctx, p)` | Edge-triggered on Super. | Check `p.super >= 100`, then set `p.super = 0` and apply the effect. |
| `onQuestion(ctx, p, correct)` | After any answer. | The engine already granted **+25 Super energy** on a correct answer (the only reward). No quiz points, heal or speed change are applied. With the host’s Infinite energy option, Super stays pinned at 100 for every living player. |
| `onKilled(ctx, victim, killer)` | After `ctx.damage` kills. | `killer` may be `null`. |

### Engine behaviour you get for free

- **Movement:** every living player moves each tick using their input, collision against walls, boost pads (×1.36), jump pads (2D launch forward / 3D launch up), teleporters and heal pads (+9 hp/s). In 3D, the engine handles jumping & gravity.
- **Input & prediction:** inputs are server-authoritative with client-side prediction using the same movement code — custom modes feel smooth.
- **Bots & disconnected players:** auto-piloted generically — they walk (A* pathfinding) to the nearest pickup (or arena centre), press Attack when an enemy is within 2.1 units, and press Super at 100 meter when an enemy is within 5.5 units.
- **Spawns & teams:** all players spawn automatically; teams auto-balance. Start with only human(s) is fine — the host auto-fills bots (2 per team / 3 total).
- **Questions:** the answer UI and energy reward work out of the box — a correct answer charges Super by +25 and nothing else (no quiz points). If the host turns on **Infinite energy**, questions are optional and every living player’s Super stays at 100.
- **Time limit:** if no one calls `ctx.finish`, the round ends automatically at `ctx.settings.durationSec` by score.
- **Death:** dead players stop moving and stay down until you call `ctx.respawn`. Set `p.eliminated = true` for battle-royale style elimination.

### Recommended tick pattern

```js
tick: function (ctx, dt) {
  ctx.players.forEach(function (p) {
    if (!p.alive) return;
    p.state.cd = Math.max(0, (p.state.cd || 0) - dt);
    if (p.state.respawnAt && ctx.time >= p.state.respawnAt) {
      ctx.respawn(p.id);
      p.state.respawnAt = 0;
    }
    // pickups, hit detection, scoring ...
  });
  // bolts, zones, hud, win check ...
}
```

---

## 3. Complete example — Star Rush (2D FFA)

The full source lives in `shared/customSamples.ts` as `SAMPLE_STAR_RUSH`; the studio loads it when you pick the **Star Rush (2D)** template. Structure:

```js
function spawnStar(ctx) {
  var m = ctx.map;
  for (var t = 0; t < 40; t++) {
    var cx = 1 + Math.floor(Math.random() * (m.cols - 2));
    var cy = 1 + Math.floor(Math.random() * (m.rows - 2));
    if (m.walls[cy * m.cols + cx] !== 0) continue;
    ctx.spawnPickup({ x: (cx + 0.5) * m.tile, y: (cy + 0.5) * m.tile, kind: 'gem', sub: 'star' });
    return;
  }
}

defineMode({
  meta: {
    name: 'Star Rush', nameAr: 'سباق النجوم', engine: '2d', theme: 'vault', teams: false,
    speed: 4.6, target: 15, duration: 240, cols: 38, rows: 26, density: 0.12,
    accent: '#FFC857', accent2: '#4DC3FF',
    description: 'Collect glowing stars around the arena…',
    descriptionAr: 'اجمع النجوم المتوهجة في الساحة…'
  },
  setup: function (ctx) {
    for (var i = 0; i < 10; i++) spawnStar(ctx);
    ctx.players.forEach(function (p) { p.state = { cd: 0, fastT: 0 }; });
    ctx.hud = { title: 'Star Rush', lines: ['First to 15 stars wins'] };
  },
  tick: function (ctx, dt) {
    var target = ctx.settings.target;
    ctx.players.forEach(function (p) {
      if (!p.alive) return;
      p.state.cd = Math.max(0, p.state.cd - dt);
      if (p.state.fastT > 0) { p.state.fastT -= dt; p.speedMul = 1.3; } else { p.speedMul = 1; }
      ctx.pickups.forEach(function (s) {
        if (Math.hypot(s.x - p.x, s.y - p.y) < 0.78) {
          ctx.removePickup(s.id);
          p.score += 1;
          ctx.fx('pickup', { x: s.x, y: s.y, player: p.id, color: '#FFD166' });
          if (p.score >= target) ctx.finish({ winnerId: p.id, reason: 'target' });
        }
      });
    });
    if (ctx.pickups.length < 10) spawnStar(ctx);
    var sorted = ctx.players.slice().sort(function (a, b) { return b.score - a.score; });
    ctx.hud = { title: 'Star Rush', lines: ['First to ' + target + ' stars wins'],
      scores: sorted.slice(0, 3).map(function (p) { return p.name + ': ' + p.score + ' ★'; }) };
  },
  onAttack: function (ctx, p) {
    if (!p.alive || p.state.cd > 0) return;
    p.state.cd = 0.8;
    ctx.fx('swing', { x: p.x, y: p.y, z: p.z, player: p.id });
    ctx.players.forEach(function (q) {
      if (q.id === p.id || !q.alive) return;
      var dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      if (d < 1.95 && d > 0.01) {
        ctx.knock(q.id, dx / d * 7.5, dy / d * 7.5, { slide: 0.42, stun: 0.22 });
        ctx.fx('shove', { x: q.x, y: q.y, player: q.id });
        if (q.score > 0 && Math.random() < 0.35) {
          q.score -= 1;
          ctx.spawnPickup({ x: q.x, y: q.y, kind: 'gem', sub: 'star' });
        }
      }
    });
  },
  onSuper: function (ctx, p) {
    if (!p.alive || p.super < 100) return;
    p.super = 0;
    p.state.fastT = 2.6;
    ctx.fx('super', { x: p.x, y: p.y, player: p.id });
    ctx.fx('nova', { x: p.x, y: p.y, player: p.id, color: '#FFD166' });
    ctx.pickups.forEach(function (s) {
      if (Math.hypot(s.x - p.x, s.y - p.y) < 6.5) {
        ctx.removePickup(s.id);
        p.score += 1;
        ctx.fx('pickup', { x: s.x, y: s.y, player: p.id, color: '#FFD166' });
      }
    });
    ctx.players.forEach(function (q) {
      if (q.id === p.id || !q.alive) return;
      var dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      if (d < 3.6 && d > 0.01) ctx.knock(q.id, dx / d * 9, dy / d * 9, { slide: 0.45, stun: 0.25 });
    });
    if (p.score >= ctx.settings.target) ctx.finish({ winnerId: p.id, reason: 'target' });
  }
});
```

Two more complete templates ship in `shared/customSamples.ts`:
- **Zone Control Lite (2D teams):** three capturable zones drawn via `ctx.zones`, team scoring in `ctx.hud.scores`, tag attacks, pulse super.
- **Gem Hunt 3D:** 3D FFA collecting gems with pop-up knockbacks and a magnet super.

---

## 4. AI-agent prompt

Press **Copy AI prompt** in the studio after typing your idea and choosing 2D/3D. The clipboard receives something like:

```
You are an expert game designer writing a custom game mode for Maydan, a classroom quiz battle platform (think Gimkit).

TASK
Write a complete, self-contained JavaScript custom mode using defineMode(). Output ONLY the code in a single code block — no explanations outside it. The code must work on the first run inside a sandboxed JavaScript context.

GAME IDEA FROM THE TEACHER:
<your idea, or: GAME IDEA: invent a fresh, fun, competitive mode …>

ENGINE: 3D (third-person arena with jumping, jump pads and pop-up knockbacks)   (or 2D …)

REQUIREMENTS
- Call defineMode({...}) once at the top level with a bilingual meta (name, nameAr, description, descriptionAr), sensible engine, theme, teams, speed, target, duration, cols/rows, density, accent colours.
- Implement setup, tick and the relevant hooks (onAttack / onDash / onSuper / onQuestion / onKilled).
- No imports, no require, no DOM, no timers, no async. Only synchronous plain JavaScript + the ctx API below.
- Keep all cooldowns/timers in p.state (a plain object persisted per player), and initialise them in setup for all ctx.players.
- Use ctx.fx for juicy visual + sound feedback, ctx.hud for status lines/scores, ctx.finish for the win condition.
- Use ctx.knock / ctx.damage / ctx.respawn for combat; keep friendly fire off in team modes (compare p.team and skip when equal, remember in FFA every player has team -1).
- Keep loops small (ctx.players is at most 14 players, pickups/bolts < 100).
- Add short comments explaining the rules.

SDK REFERENCE
<the complete reference from section 2>
```

Tips for reliable generations:
- Mention whether you want teams (`teams: true`) or FFA (`teams: false`).
- Ask for simple timer fields in `p.state` and ban `setInterval`/`setTimeout`.
- Ask the agent to use only the listed `ctx.fx` types and `kind` values.
- If the AI uses unsupported APIs, the validator shows the exact error line and hook name — paste that error back into the agent and ask it to fix it.

---

## 5. Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| `defineMode() was never called` | The code threw before calling `defineMode` or never calls it at top level. |
| `tick(): TypeError: Cannot read properties of undefined (reading 'cd')` | `p.state` wasn't initialised in `setup`; initialise `p.state = { cd: 0 }` for every `ctx.players` entry. Also guard for late joiners: use `(p.state.cd || 0)`. |
| `Script execution timed out` | A hook exceeded ~90 ms (likely an infinite loop or huge nested loop). Keep loops small; never loop until a condition on physics. |
| `codeGeneration` / `eval` error | `eval`, `new Function` and WASM compilation are disabled inside the sandbox. |
| Players don't move | In custom modes the engine moves players automatically before `tick` — you don't need to set positions unless teleporting/knocking. If you set `p.speedMul = 0` or `p.alive = false` in `setup`, they stop. |
| Pickups never disappear | Pickups are visuals only; remove them with `ctx.removePickup(id)` inside `tick` when a player is close. |
| Bolts do nothing on hit | Bolts are visuals only; detect hits in `tick` (loop `ctx.bolts`, compare with players) and call `ctx.removeBolt(id)` + `ctx.damage(...)`. |
| Round never ends | Call `ctx.finish(...)` when the win condition is met. The server still auto-finishes at `ctx.settings.durationSec` by score. |
| Code too large | The limit is 32 000 characters. Remove comments or split long data tables. |
| Changes didn't apply to an open room | Rooms compile the mode when created. After saving, return to the host page and open a new lobby (or re-select the game in the lobby). |
