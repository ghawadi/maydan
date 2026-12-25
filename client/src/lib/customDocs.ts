// SDK reference & AI agent prompt for the Custom Game Studio.
// Keep this text in sync with server/custom.ts (harness + adapter).

export const SDK_REFERENCE = `# Maydan Custom Mode SDK (JavaScript)

Your code runs in a sandboxed JavaScript context. Call defineMode(def) once at the top level.
No imports, no require, no DOM, no network, no timers (setTimeout/setInterval), no async. Only synchronous JavaScript + the ctx API below.
Limits: code <= 32,000 chars, each call <= ~90 ms.

## defineMode({ meta, setup, tick, onAttack, onDash, onSuper, onQuestion, onKilled })

meta (all optional except name):
  name, nameAr, description, descriptionAr   strings
  engine        '2d' (top-down, tile = 1 unit) | '3d' (third-person, tile = 2 m, jumping & jump pads)
  theme         'neon' | 'snow' | 'wild' | 'vault' | 'temple' | 'sky' | 'volcano' | 'fortress' | 'island' | 'foundry'
  teams         true = two teams (team 0 & team 1, host cannot disable). false = free-for-all (everyone team -1)
  speed         movement speed, 2..12 (2D default 4.4, 3D default 7.0)
  target        recommended score to win (used as host default; stored in ctx.settings.target)
  duration      time limit seconds 60..900 (ctx.settings.durationSec). Server auto-finishes at the limit by score.
  cols, rows    map size in tiles: 2D 16..60 x 14..42, 3D 16..40 x 14..34 (a symmetric random arena is generated for you)
  density       obstacle density 0.02..0.3 (default 0.13)
  accent, accent2  hex colours for cards/HUD

## ctx (passed to every hook)

  ctx.dt, ctx.time              seconds (tick delta, seconds since round start)
  ctx.settings                  { teams: bool, target: number, durationSec: number }
  ctx.map                       { cols, rows, tile, w, h, engine, theme, walls:[0|1] (flat array, 1 = wall), interactives:[{id,type:'boost'|'jumppad'|'tp'|'heal',x,y,r,dir}] }
  ctx.players                   array of player objects (see below)
  ctx.bolts                     array of live bolts { id, x, y, z, vx, vy, vz, kind, color, team, owner, damage, radius, ttl, data }
  ctx.pickups                   array of live pickups { id, x, y, z, kind, sub, team, ttl }
  ctx.zones                     WHATEVER YOU LAST ASSIGNED (start []). Set ctx.zones = [...] to draw discs on the ground.
  ctx.hud                       WHATEVER YOU LAST ASSIGNED (start {}). Shown on the in-game HUD + overview.
                                Recommended shape: { title, lines: [string], scores: [number, number] | string[] }

Player object (read/write the fields listed; writes are applied after the hook returns):
  id, name, team (0 | 1 | -1), isBot, connected
  x, y                          ground position (world units)
  z                             height above ground (3D; 0 = ground)
  vx, vy, vz                    velocity (read/write)
  dir                           facing angle in radians (0 = +x / east)
  hp, maxHp                     health 0..100 (set hp <= 0 to knock out; damage() is preferred)
  alive                         boolean
  grounded                      boolean (3D)
  score                         number -> leaderboard + win logic
  qscore                        legacy field, always 0 (questions never award points)
  super                         0..100 energy meter (players earn +25 per correct answer; the only reward for answering)
  speedMul                      movement multiplier applied from NEXT tick (0.1..3; 1 = normal)
  eliminated                    boolean; eliminated players cannot answer questions
  state                         free-form plain object persisted per player (use for cooldowns etc.)
  input                         { mx, my (-1..1), atk, jump, dash, sup (held), attackPressed, dashPressed, jumpPressed, superPressed (edge-triggered flags) }
  Pressed flags are true only on the first tick after the button went down.

## ctx methods

  ctx.fx(type, { x, y, z, player, color, value, kind })   visual/sound effect (types: 'hit','shove','swing','pop','pickup','coin','bank','super','nova','explode','capture','score','goal','kick','tag','finish','lap','gate','qok','qbad','spawn','tp','bump','heal','shield','rapid','flag_take','flag_drop','flag_return','crown_take','crown_drop','bomb_take','bomb_pass','bomb_spawn','pulse','pulsehit','elim','cool', ...)
  ctx.spawnBolt({ x, y, z, vx, vy, vz, kind, color, team, owner, damage, radius, ttl })
        kind: 0 snowball, 1 star, 2 lava, 3 shockwave, 4 pulse, 5 generic. The engine moves bolts each tick
        (straight line; gravity in 3D) and removes them on walls or when ttl expires. Bolts do NOT damage automatically.
  ctx.removeBolt(id)
  ctx.spawnPickup({ x, y, z, kind, sub, team, ttl })
        kind: 'crate' | 'coin' | 'heal' | 'shield' | 'rapid' | 'gem' (sub 'star' = star shape, 'gem' = diamond) | 'custom'
        Pickups are only visuals until YOUR tick code removes them with ctx.removePickup(id) and applies the effect.
  ctx.removePickup(id)
  ctx.knock(id, ix, iy, { stun, slide, pop })   add impulse (world units/s), optional stun seconds, slide seconds, vertical pop (3D)
  ctx.teleport(id, x, y, z)                     instant move (keeps score)
  ctx.damage(id, amount, sourceId)              damage/shield/hit-flash/death handling. Calls onKilled when it kills. sourceId may be omitted.
  ctx.heal(id, amount)                          heal a living player (max 100)
  ctx.respawn(id, x, y, z)                      revive at x,y (or own spawn if omitted), restores hp=100 & 1.2s spawn protection
  ctx.finish({ winnerTeam, winnerId })          end the round now. Use winnerTeam (0|1) in team modes or winnerId in FFA.
  ctx.log(value)                                server console (only in debug runs)
  ctx.random()                                  Math.random()
  ctx.dist(ax, ay, bx, by)                      Euclidean distance

## Engine behaviour (free for you)

  * Every tick, BEFORE your tick() is called, the engine moves each living player using their input, collisions, boost pads,
    jump pads (2D launches forward; 3D launches up), teleporters and heal pads (standing on heal pads regenerates 9 hp/s).
  * super meter (energy): +25 per correct answer (engine) is the ONLY reward for answering — no points, no heal, no speed change. If the host enabled the Infinite energy room option, every alive player's super is pinned to 100 instead.
  * Bots (and disconnected players) are auto-piloted: they walk to the nearest pickup (or the arena centre) and press Attack
    when an enemy is within 2.1 units, and press Super at 100 meter when an enemy is within 5.5. Hosts can start with bots only.
  * Players spawn automatically at the start and are placed on a valid arena. Dead players stay dead until you call ctx.respawn.
  * The round ends automatically at ctx.settings.durationSec by score if you do not call ctx.finish yourself.

## Recommended tick pattern

  tick: function (ctx, dt) {
    ctx.players.forEach(function (p) {
      if (!p.alive) return;
      p.state.cd = Math.max(0, (p.state.cd || 0) - dt);
      if (p.state.respawnAt && ctx.time >= p.state.respawnAt) { ctx.respawn(p.id); p.state.respawnAt = 0; }
      // ... your rules ...
    });
    // ... bolts, pickups, zones, hud, win checks ...
  }

## Hooks

  setup(ctx)            once when the round starts (spawn items, initialise p.state, ctx.zones, ctx.hud)
  tick(ctx, dt)         30 times per second. The engine has already moved players.
  onAttack(ctx, p)      fired when p pressed Attack (edge). Check cooldown in p.state and call ctx.fx / ctx.knock / ctx.damage / spawnBolt yourself.
  onDash(ctx, p)        fired when p pressed Dash.
  onSuper(ctx, p)       fired when p pressed Super. Check p.super >= 100, then set p.super = 0.
  onQuestion(ctx, p, correct)   after a correct/wrong answer (engine already applied +25 super on correct; nothing else)
  onKilled(ctx, victim, killer) called when a ctx.damage call killed victim (killer may be null)
`;

export function buildAiPrompt(idea?: string, engine?: '2d' | '3d'): string {
  return `You are an expert game designer writing a custom game mode for Maydan, a classroom quiz battle platform (think Gimkit).

TASK
Write a complete, self-contained JavaScript custom mode using defineMode(). Output ONLY the code in a single code block — no explanations outside it. The code must work on the first run inside a sandboxed JavaScript context.

${idea ? `GAME IDEA FROM THE TEACHER:\n${idea}\n` : 'GAME IDEA: invent a fresh, fun, competitive mode that is easy to understand in 5 seconds and rewards movement skill + answering questions.\n'}
${engine ? `ENGINE: ${engine === '3d' ? '3D (third-person arena with jumping, jump pads and pop-up knockbacks)' : '2D (top-down arena)'}\n` : ''}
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
${SDK_REFERENCE}
`;
}
