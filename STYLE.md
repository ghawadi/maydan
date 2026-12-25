# Maydan — Style Guide

The visual identity of Maydan (“ميدان”, Arabic for *arena / square*): a midnight-blue control room lit by neon mint, sky blue, coral and amber. It should feel like a premium game lobby that a teacher can trust — playful and kinetic on the surface, calm and legible underneath.

This guide covers brand, UI tokens, components, motion, RTL, game visuals, characters, HUD layout and sound.

---

## 1. Voice & tone

| | English | العربية |
| --- | --- | --- |
| Personality | Energetic coach, short sentences, verbs first. Never childish. | مشجّع وحيوي، جمل قصيرة تبدأ بفعل، بلا مبالغة طفولية. |
| CTAs | “Host a game free”, “Open lobby”, “Start game”, “Play again (new map)” | «استضف لعبة مجاناً»، «افتح الردهة»، «ابدأ اللعبة»، «العب مجدداً (خريطة جديدة)» |
| Feedback | “Validated! Your mode runs cleanly.” · “Nice try — jump back in for the next round!” | «تم التحقق! طورك يعمل بسلاسة.» · «محاولة جيدة — عد للجولة القادمة!» |
| Errors | Specific and recoverable: “Room not found. Double-check the code.” | «الغرفة غير موجودة. تحقق من الرمز.» |

Rules:
- Speak to the teacher as a capable designer (“Invent a mode in code”), to students as heroes (“Get ready”, “GO!”).
- No lorem ipsum, no internal jargon, no “Gimkit” in product copy (only in docs as inspiration).
- Arabic is written as native Arabic (not translated dialect); game names have hand-written Arabic equivalents.
- Technical labels stay short: English display font is Space Grotesk; Arabic headings use Rubik (weight 700–800) with `letter-spacing: 0`.

---

## 2. Brand assets

- **Wordmark:** `Maydan` in Space Grotesk 700 with a small coral four-point spark at the top-right of the final “n” (`.logo-word` + `.logo-spark`). Arabic wordmark: `ميدان` next to the mark.
- **Mark:** a 36 px rounded-square tile (`rx 12` on a 40 grid) filled with a violet → sky → mint diagonal gradient (`#7C5CFF → #4DC3FF → #2BE3A4`), carrying a midnight four-point spark (with a small light inner spark) and a coral spark dot (`#FF5D73`) at the top-right. It reads as a star/energy burst — the new Maydan mark introduced to replace the old “M” tile. Used in nav bars, auth, join, host and loading cards.
- **App icons:** `public/favicon.svg`, `public/icons/icon-192.png`, `icon-512.png`, `apple-touch-icon.png` — the gradient spark tile, generated to match the SVG mark.
- **Tagline:** EN “Turn any quiz into a living arena.” · AR «حوّل أي اختبار إلى ميدان حيّ.»
- **Eyebrow pattern:** uppercase pill, 0.74 rem, 700, tracking 0.09 em, mint text on mint 10 % fill.

Clear space: at least the height of the mark’s rounded corner around the logo. Do not rotate the mark or place it on saturated photography.

### Light & dark themes

- Theme state lives in `client/src/lib/theme.tsx` (`ThemeProvider` / `useTheme`); `ThemeToggle` (sun / moon icon button, `.icon-btn.theme-toggle`) appears in the landing nav, auth corner, app top bar, host header and join nav. The choice is stored in `localStorage['maydan_theme']` and written to `html[data-theme='light'|'dark']` (plus `meta[name=theme-color]`).
- **Dark** is the default midnight palette described below. **Light** overrides the same tokens under `html[data-theme='light']` (background `#F1F4FB`, white surfaces, ink text `#0C1336`, darkened semantic accents) and re-skins page cards, nav, sidebar, inputs, pills, tables, modals and toasts.
- The **game room** (`.room`) and the landing **hero showcase** (`.hero-stage`) re-pin the dark tokens in light mode so the canvas, HUD glass and dark 3D/2D scenes always keep the contrast they were designed for.

---

## 3. Color system

Defined as CSS custom properties in `client/src/styles.css`.

### Core palette

| Token | Hex | Role |
| --- | --- | --- |
| `--bg` | `#070A18` | App background (ink navy). |
| `--bg-2` | `#0A0F24` | Secondary background / gradients. |
| `--surface` | `#10162F` | Cards, sheets. |
| `--surface-2` | `#151C3B` | Nested panels, hover fills. |
| `--surface-3` | `#1C2550` | Active segmented controls. |
| `--text` | `#F4F6FF` | Primary text. |
| `--muted` | `#9AA3C7` | Secondary text, labels. |
| `--muted-2` | `#7580A8` | Hints, tertiary. |
| `--line` | `rgba(255,255,255,.08)` | Hairlines & card borders. |
| `--line-2` | `rgba(255,255,255,.15)` | Input borders, emphasized dividers. |

### Accents (semantic, never decorative-only)

| Token | Hex | Meaning |
| --- | --- | --- |
| `--mint` | `#2BE3A4` | Primary action, success, Team 0 **Falcons** (الصقور), focus. |
| `--sky` | `#4DC3FF` | Info, 2D engine badge, links, boost pads. |
| `--coral` | `#FF5D73` | Team 1 **Wolves** (الذئاب), errors, danger, wrong answers. |
| `--amber` | `#FFC857` | Rewards, super energy meter, coins, MVP. |
| `--violet` | `#8B7CFF` | Teleporters, custom accents. |
| `--pink` | `#FF4FD8` | 3D engine badge, Tag neon accent, race rails. |
| `--orange` | `#FF7A3D` | Lava, bomb, Heist/CTF highlights. |

Gradient signature: `linear-gradient(120deg, #2BE3A4, #4DC3FF)` for primary buttons, headline highlight text, countdown numbers and progress. Team gradient pairs: mint→#7FF0CE, coral→#FF9EAA.

### Usage ratios

- 70 % deep navy surfaces, 20 % white-on-navy text/lines, 10 % accent color.
- One dominant accent per card/section (e.g., game card uses its own `--accent` glow & border tint).
- Never place mint text on coral; never use pure black or pure white fills.

---

## 4. Typography

| Role | Font | Notes |
| --- | --- | --- |
| Display / headings / scores | `Space Grotesk Variable` | Latin only; falls back to Rubik for Arabic glyphs. Weight 700–800 in UI (900 not loaded). Letter-spacing −0.02 to −0.035 em on big English headlines. |
| Body & UI | `Rubik Variable` | Full Arabic + Latin coverage. Weights 400–800. |
| Code editor / SDK | System monospace stack (`Cascadia Code`, `JetBrains Mono`, Consolas) | 13 px editor, 11.5–12 px reference blocks. |

Both fonts are self-hosted through `@fontsource-variable` packages (no external font requests).

### Scale

| Use | Size / line-height |
| --- | --- |
| Landing hero | `clamp(2.5rem, 5.6vw, 4.35rem)`, 1.04 |
| Hero (Arabic) | same size, 1.25 line-height, weight 800 |
| Page title | `clamp(1.55rem, 3vw, 2.05rem)` |
| Section title | `clamp(1.85rem, 3.4vw, 2.7rem)` |
| Card title | 1.05–1.32 rem, 700 |
| Body | 1 rem / 1.5 (descriptions 0.9–1.05 rem, muted `#B4BDDC`) |
| Labels / eyebrows | 0.72–0.82 rem, 600–800, sometimes uppercase + 0.07–0.09 em |
| Micro chips / hints | 0.62–0.76 rem |

Arabic typography: `html[lang="ar"]` resets letter-spacing on headings and eyebrows, bumps display weight to 800, and body text keeps 1.5–1.65 line-height for diacritics comfort.

---

## 5. Shape, space & elevation

- **Radii:** inputs/buttons-sm 10–13 px · buttons 13–16 px (large 16) · cards 18–22 px · modal & results 24–28 px · pills 999 px.
- **Spacing scale:** 4, 6, 8, 10, 12, 14, 16, 18, 22, 24, 28, 32, 42, 60, 86 px. Section rhythm: 86 px desktop / 60 px mobile. Cards use 16–24 px padding.
- **Borders:** 1 px `--line` default; accent-tinted borders for selected/unique states; 3–4 px accent stripe on top/start edge for summary, validation and custom cards.
- **Shadows:** ambient dark `0 10–30px 30–90px rgba(0,0,0,.22–.6)`; glow only for primary CTAs, ready super and selected states.
- **Glass:** in-game overlays use `rgba(10,14,32,.72)` + `backdrop-filter: blur(14px)` + 1 px white 10 % border. Content cards on pages use opaque gradients so text contrast stays high.

---

## 6. Components

### Buttons
- `.btn` base: 42 px min height, 13 px radius, 700 weight, inline icon slot + label.
- **Primary:** mint→sky gradient, dark ink label (`#04121B`), mint glow shadow. One per view.
- **Outline:** 3–7 % white fill + 15–28 % white border — secondary actions.
- **Ghost:** text-only muted → white on hover; `danger` variant turns coral for deletes/kicks.
- **Danger-ghost:** coral tint used for destructive actions in menus.
- Sizes: `xs` 28 px, `sm` 34 px, default 42 px, `lg` 52 px. Pressed state: 1 px down + 0.99 scale.

### Pills & badges
- Neutral pill: 7 % white fill, 0.72 rem, 700, 3×9 px.
- Tones: mint, sky, amber, coral, violet, `unique` (amber→orange gradient for Maydan originals), `engine.2d` sky, `engine.3d` pink, `tiny` 0.62 rem.
- Use pills for metadata (engine, format, unique, languages, counts) — never as buttons.

### Inputs & fields
- Dark well `rgba(6,9,22,.55)`, 1 px `--line-2`, 12 px radius, 12×14 px padding, 1 rem text.
- Focus: mint border + 3 px mint 15 % ring. Labels sit above in 0.82 rem muted 600.
- Select has a custom caret; numeric “steppers” use a pill segmented control (`num-step`) with − value + and no native spinners.

### Cards
- Gradient navy panel, 1 px hairline, 18–22 px radius. Hover lift −3/−4 px with accent-tinted border on interactive cards (games, quizzes, quick actions, custom modes).
- **Game card:** icon tile 52 px tinted to the game accent, engine & format pills top-right, title, 2-line description, origin pill + tagline, radial accent glow in the top-end corner. Unique modes get a warmer amber surface.
- **Stat card:** muted label, 1.9 rem display number, color-coded square glyph top-end.

### Segmented controls
- Pill container on dark well; active segment uses `--surface-3` with small shadow. Used for format (Teams / FFA), engine (2D/3D), host view (Overview / Play view).

### Modals
- Backdrop `rgba(3,5,14,.74)` + 6 px blur; card 24 px radius, gradient navy, 180 ms fade/scale-in; header with title and round close button; body scrolls inside.
- Sheets (lobby panel on phones, question sheet) anchor to the bottom edge with top-only radius and safe-area padding.

### Toasts
- Fixed bottom-center, dark surface with subtle border; success borders mint, error borders coral; auto-dismiss 3 s; max 4 stacked.

### Loaders & empty states
- Spinner: 270° arc stroke, 0.9 s linear rotation.
- Empty states: 82 px rounded gradient glyph, 1.15 rem bold headline, 1–2 actions. Never a bare “No data”.

### Tables
- Compact 9×12 px cells, 0.72 rem uppercase tracked headers on 3 % white, hairline rows, winner rows tinted amber 6 %, “my row” tinted sky 7 %, correct answers in mint.

### QR invite & scanner
- **Host lobby invite (`.invite-chip`):** sits in the top corner in place of the room-code chip (top-left in LTR, top-right in RTL) — **never inside the lobby panel**, so the panel’s player list (`.lp-players`, given `min-height` + `flex-shrink: 0`) stays visible on every screen size. It holds a white rounded QR tile (104 px canvas QR from `qrcode`; 84 px on phones), a mint “Scan to join” label, the click-to-copy 5-letter room code, the `host/join/CODE` URL in monospace (`dir="ltr"`) and a **Copy join link** outline button with a mint “copied” state. The host hint sits directly beneath it in `.lobby-top-left`; the host keeps the plain `.code-chip` for non-lobby phases.
- **Join scanner (`.scan-box`):** camera preview `4/3` video with four mint corner brackets; opened from the **Scan QR code** button in the Room code field header via a modal. Uses `getUserMedia({ facingMode: 'environment' })` and `jsqr` scanning throttled to ~7 fps; recognizes `/join/CODE`, `?code=CODE` or a bare 5-character code; friendly coral error strip when the camera is unavailable or the code is not a Maydan room.

### Quiz editor (compact layout)
- Sticky glass top bar (`.qz-top`) with a back link, borderless inline title with save-state pill, meta chips for subject/language/count and a `Ctrl+S` tip; actions (Import, Save, primary **Host quiz**) sit beside it.
- Questions list (`.qz-list`) renders full-width rows: a narrow rail (number badge, ↑/↓ reorder buttons, ✕ delete), an auto-growing prompt textarea (`.qz-prompt`), and a 2×2 answer grid (`.qz-answers`) with mint correct slot and coral wrong slots. A dashed **+ Add question** row closes the list; **+3** adds three blanks at once. Completed rows get a mint start border and number badge.
- Mobile (≤ 720 px): the top bar un-sticks, action buttons stretch, answers collapse to one column and the tip hides.

---

## 7. Motion

| Pattern | Spec | Where |
| --- | --- | --- |
| Hover lift | `translateY(-3–4px)`, 180–200 ms | Cards, quick actions, game cards |
| Button press | `translateY(1px) scale(.99)`, 120 ms | All buttons |
| Modal enter | opacity 0→1 + translateY(10px) scale(.98→1), 180 ms | Modals, question sheet, pause |
| Float | translateY ±10–12 px alternate, 3–4.6 s ease-in-out | Landing hero stage, CTA avatars |
| Blob drift | 16 s alternate scale/translate | Landing background |
| Soft pulse | opacity .72 ↔ 1, 1.6 s | Objective timers, contested zones |
| Answer pulse | ring glow bump every 3.8 s (82–92 % keyframe) | In-game “? Answer” button |
| Super glow | shadow & brightness pulse, 1.2 s | Super button / meter at 100 % (always on with Infinite energy) |
| Countdown pop | scale 1→1.08→1, 0.9 s | Big 3-2-1 numerals |
| Toast | translateY(10px) + fade, 220 ms | Notifications |

Rules: motion explains state (ready, captured, hit) or adds personality to showcase surfaces; it never delays input. The in-game HUD stays still except pulses for timers/ready states. `prefers-reduced-motion: reduce` collapses all animations/transitions to 0.01 ms.

---

## 8. Layout & responsive

- **Breakpoints:** 1100 px (studio & host split collapse), 980 px (host summary stacks), 960 px (dashboard sidebar becomes drawer + top bar), 860 px (hero single column, lobby panel becomes bottom sheet), 720 px (tables/forms tighten, ans-grid 1 col), 520–480 px (hero stats 2 cols, question answer button collapses to icon, action buttons shrink).
- **Page container:** 1240 px max (landing 1200), 22–28 px horizontal padding desktop / 14 px mobile.
- **Landing:** 56/44 hero split; game gallery `auto-fill minmax(290px, 1fr)`; features `auto-fit minmax(252px, 1fr)`; 4-step row → 2 cols (≤1000) → 1 col (≤600).
- **App shell:** 262 px sidebar; page header right-aligned actions; content stacks use 20 px gaps.
- **In-game:** fixed `100dvh` stage under all overlays; overlays use `env(safe-area-inset-*)`; landscape phones scale HUD clusters to ~85 %.

### RTL rules
- Toggle `document.documentElement.dir` between `ltr` and `rtl`; never mirror the whole layout with transforms.
- Use logical properties for page layout: `inset-inline-start/end`, `margin-inline`, `padding-inline`, `border-inline-start`.
- **Gameplay controls are physical, not mirrored.** In both LTR and RTL the virtual joystick is on the physical left (`.joy-zone { left: 6px; right: auto }`), the action cluster on the physical right (`.actions { right: 8px; left: auto; direction: ltr }`), the objective/focus cards on the top physical left (`.hud-top-left`) and answer/sound/menu on the top physical right (`.hud-top-right`). Arabic players keep the familiar left-thumb movement / right-thumb actions layout.
- When a rule mixes logical and physical `left/right` declarations, LightningCSS generates `:lang(ar…)` fallback rules that can override the physical values. Never write `inset-inline-*` alongside explicit `left`/`right` in the same physical rule; pick one system per rule.
- Directional glyphs (arrows →, ←) are neutralized in RTL (`scaleX(-1)` on `.btn-arrow`, `.quick-arrow`; inline `dir="ltr"` wrappers around icons inside RTL buttons when needed).
- Centering transforms that use `translateX(-50%)` are paired with `translateX(50%)` in RTL (`.key-hint`, `.watch-tag`, `.host-bar`, `.down-banner`, `.kickoff-tag`, `.stage-score`, `.res-hint`).
- Room code, keyboard hint keys, the code editor and action button labels keep `dir="ltr"` inside RTL gameplay.
- Arabic strings are longer in some labels: components use ellipsis + flexible wrapping; test at 360 px width.

---

## 9. In-game visual language

### Themes (`shared/themes.ts`)

Ten shared themes drive both renderers (floor palette, pattern, wall side/top/edge colors, wall height, accents, decor, sky gradient, fog):

| Theme | Used by | Floor | Walls / Decor | Mood |
| --- | --- | --- | --- | --- |
| `snow` | Snowbrawl | pale icy checker + snow drifts, sparkles | ice-blue blocks, snow-capped pines | crisp winter daylight |
| `island` | Knockback | green grass + flowers; void = sunset sky & drifting clouds | lilac stone pillars, rock clusters | floating sky island |
| `neon` | Tag | deep blue grid + glowing intersections | dark slabs with cyan edges, floating pink/cyan diamonds (+ pink diamonds on walls) | esports grid |
| `fortress` | Capture the Flag | warm sandstone + brick joints | tan carved blocks, pillar decor with red orbs | desert fort |
| `wild` | Battle Royale | rich green grass, tufts | mossy block tops, leafy trees | overgrown jungle |
| `volcano` | Floor is Lava | charcoal basalt with ember cracks | dark basalt, glowing orange cracks, obsidian shards | volcanic night |
| `vault` | Vault Heist | navy tiles with studs | gold-trimmed dark slabs, gold crystal clusters | bank vault |
| `foundry` | Fuse Frenzy | teal industrial plates | slate blocks with orange edges, crystal clusters | dynamite factory |
| `temple` | Crown Keepers (3D) | lavender tiles | plum blocks with pale caps, pillars topped with golden orbs | cloud temple |
| `sky` | Skyball (3D) | striped stadium turf with white markings & team-colored goal arcs | white/yellow low barriers, nets, posts | open-air stadium |
| `race` | Sky Sprint (3D) | instanced navy tiles with cyan/magenta neon rails, no wall boxes, floating in starry void | glowing checkpoint gates, checker start line, boost chevrons | neon sky circuit |

### 2D renderer (`renderer2d.ts`)
- Top-down "2.5D" blocks: offset dark shadow, wall side, gradient top, thin edge highlight, theme micro-details. Decor sits on wall tops (trees sway, holo-diamonds bob).
- Pads: boost = cyan chevrons flowing along the pad; jump = arrow pulsing in launch direction; teleport = rotating violet dash ring + star; heal = green pulsing plus.
- World overlays: Battle Royale storm (purple outside disc, white ring, dashed next circle, lightning dashes), Floor is Lava (animated orange gradient outside the safe rect with ember blobs and a glowing gold border) and Knockback’s shrinking sky island (sunset sky/cloud-sea gradient outside `mode.island.r`, glowing white boundary ring, dashed `nextR` marker, `shrink` FX ring + shake) are drawn **above** entities so hazards feel tangible; nameplates stay crisp above overlays.
- Camera: smooth spring toward velocity look-ahead; zoom fits ~10.6 units on portrait phones (≈ 37 px/unit) and ~22.5 units on desktop; overview fits the map with 2.6 units padding; camera shape keeps the hero from hugging map edges. Shake decays quadratically and only near the camera.
- Nameplates (screen-space, 12 px Rubik 700): dark pill, team-colored dot + border, gold highlight for local player, BOT tag, gold star when super is full, 42 px HP bar underneath, gold coin chip for Vault Heist carriers. Focused target gets a dashed rotating ground ring in-world.
- Floating feedback text (damage numbers, +1, +12, GOAL!, CAPTURED!, CROWN!) use 800 weight, dark outline, rise-and-fade.

### 3D renderer (`renderer3d.ts`)
- Lighting: hemisphere (white sky / indigo ground) + warm directional key + cool fill; no expensive dynamic shadows — soft blob shadows under characters and the ball. Sky is a gradient shader dome matching the theme; distance fog blends the arena into the horizon.
- Geometry: instanced wall blocks + lighter top caps with per-instance lightness variation; floor from a procedural 4×4-tile canvas texture repeated; decor instanced per theme (trees with snow/leaf cones, gold/violet crystal octahedra, rocks, pillars with glowing orbs, neon diamonds/bars).
- Interaction props are readable silhouettes: boost pads (disc + ring + two chevrons), jump pads (pulsing arrow Cone), teleporters (violet disc + rotating torus), heal pads (green disc + plus); pickups bob/spin with additive glow sprites; bolts are bright spheres with glow halos by colour/kind.
- Named 3D set-pieces: Crown Keepers gold crown with jewels & glow; Skyball giant textured ball with blob shadow, rolling by velocity, 3.5 m goal frames, net planes, colored goal arcs and stadium lines; Sky Sprint cyan/magenta rails, pillars + beam gates per checkpoint with pulsing cap orbs, checker start strip, chevron arrows and floating track tiles.
- Camera: high three-quarter chase camera at roughly `(0, +6.8, +6.6)` from the focused hero with a positional lookahead from velocity, looking slightly ahead; FOV 58° (66° on narrow screens), exponentially smoothed with critical snap on respawn/spectator switch; overview orbits the map at 0.12 rad/s. The steep angle clears 2.4-unit walls and tall pillar/tree decor so heroes and their walk cycles stay readable.

### Character rendering checklist
- Feet always sit on the blob shadow; ground ring stays at ground level during jumps.
- Hit flash = warm white/red silhouette (2D) or emissive pulse (3D) for ~0.22 s.
- Super/boost recolors the ground ring to amber/accent and adds an aura; shield = cyan bubble; invulnerability = white shimmer/dashes; stun = three orbiting gold stars; slow = cyan ice crystals (2D).
- Carry states: flag = pole + waving team cloth; crown = crown hover above the holder (with additive glow); bomb = dark sphere with sparking fuse + circular fuse arc that turns red when urgent; coins = gold chip in the nameplate.

---

## 10. HUD layout

```
┌────────────────────────────────────────────────────────────────────────────┐
│ [Objective card]                                   [? Answer] [🔊] [☰]     │
│ [Focus hero card]          [ DIRECTOR  ◀ ◀ Overview  Player chips ▶ ▶ ]    │
│                                                                            │
│                           game canvas / 3D scene                           │
│                                                                            │
│ [Joystick]  (keyboard hint pill on desktop)        [♦][⇈][Attack]          │
│                                                     [Jump/Dash][Super]     │
└────────────────────────────────────────────────────────────────────────────┘
```

- **Top-left:** objective card (scores, alive count, raid timers, zone pips, goal bars, Knockback “Island shrinks in Ns” / “The island is shrinking!” note) above the focus hero card (42 px avatar, name + team dot + “You” chip + score, HP bar, Super bar, status chips — and an amber “∞ Infinite energy” chip when the host enabled infinite energy). No quiz points are shown. Maximum 43 vw on phones to protect the play field.
- **Top-right:** Answer button (amber `?` tile + label; pulses; label hides < 480 px), sound toggle, menu. All ≥ 38 px. With **Infinite energy** the Answer button is replaced by `.energy-chip` — an amber ∞ tile + “Infinite energy” label (label hides on phones). Both top clusters keep their physical corners (left cluster left, buttons right) in RTL too.
- **Top-center (host):** Director bar: overview chip + player chips (26 px avatar, name, “You”, dead marker) + prev/next arrows; scrolls horizontally with the active chip auto-centered; compact mode hides the label on phones.
- **Bottom-left:** virtual joystick zone 158 px (base 116 px, knob 52 px, mint→sky gradient) with dynamic pointer capture; hidden on fine-pointer devices unless a touch is detected.
- **Bottom-right:** action cluster — Attack 78 px pink gradient primary; Dash 58 px sky-tinted, Jump 48 px neutral (3D only), Super 58 px with conic meter ring and amber ready glow; desktop version is slightly smaller & translucent with key hints above each button.
- **Overlays:** countdown card (huge gradient number, mode name, objective, control hint); kickoff tag for Skyball; pulsing “Watching {name}” pill for the host; respawn/eliminated banner in coral; low-HP red radial vignette; subtle corner vignette.
- **Question sheet:** centered card (26 px radius) with mint “QUESTION” eyebrow, large prompt, four options with A–D key caps, right/wrong states, feedback strip (mint “Correct! Super charged.” / coral “Not quite” + correct answer), footer with Close + Next (cooldown countdown), and the note that the match keeps running.
- **Results:** glass overlay with eyebrow (game · quiz), “Match results”, MVP chip, winner banner (team colors or solo hero avatar with crown badge; “It’s a draw!” fallback), 3-place podium (2-1-3 order, first raised, gold base; team label under the score in team modes), full table (rank, player + avatars + team chip, score), and host actions (Play again / Back to lobby / Leave).

Touch targets are at least 44 px; all interactive HUD nodes stop pointer propagation so canvas mouse-attack never fires through them. Text on overlays is 0.72 rem or larger, with strong contrast on dark glass.

---

## 11. Sound design (SFX only — no music)

- All audio is synthesized at runtime with the Web Audio API (`client/src/lib/sfx.ts`): oscillators (sine/triangle/square/saw), one cached 1 s white-noise buffer shaped by band/low/high-pass filters, and exponential gain envelopes. No audio files are downloaded.
- Master gain 0.55, per-sound-name 28 ms throttle, distance attenuation for world events, one-tap mute (persisted) in top bars and pause menu. Audio context unlocks on the first gesture.
- **Palette by meaning:**
  - UI — soft triangle clicks (680→920 Hz), back (480→320 Hz), toggle blips.
  - Round flow — countdown square beeps (520 Hz), “GO” chord (880 + 1320 Hz), victory triangle arpeggio (C-E-G-C-E), soft descending defeat tones, super-ready triple chime.
  - Movement — airy band-pass swish for dash, light sine pops for jumps/jump pads, short teleport glide.
  - Combat — punchy noise+square “hit” thud, snow “splat” low-pass burst, shove thump, triangle “tag” ping, snowball/bolt “throw”/“shoot” chirps, pulse laser zaps, nova & explosion sub-bass booms (no clipping: layered sines 110→42 Hz and filtered noise).
  - Pickups & economy — bright coin dyads (1320/1760 Hz), cascading bank arpeggio (E-G-B-E), crate crack + chime, heal sine glide, shield triangle shimmer, rapid-fire triple blip.
  - Objectives — 4–6 note fanfares for capture, goal, crown take, finish; descending two-note drop for flag loss; fuse ticks and a rising alarm for bombs; storm/lava low rumbles; question correct/incorrect motifs.
- Loudness hierarchy: global events (goal, capture, explosion) full volume; personal pickups & hits near full; distant skirmishes fade to 12–40 %.
- No looping ambience or background music is ever played.

---

## 12. Accessibility & QA checklist

- [ ] Contrast ≥ 4.5:1 for body text on navy surfaces (muted text is never smaller than 12 px).
- [ ] Status uses shape + color + text chips, not color alone.
- [ ] All interactive elements keyboard reachable; visible `:focus-visible` mint ring; modals close on `Esc` and backdrop click.
- [ ] Touch targets ≥ 38 px (primary game buttons ≥ 54 px); safe areas respected on notched phones.
- [ ] `prefers-reduced-motion` respected; no flashing above 3 Hz (answer pulse is gentle, storm dashes drift slowly).
- [ ] Arabic: RTL screenshots for landing, dashboard, lobby, HUD, question sheet, results; logical properties verified; numbers/latin strings render LTR inside RTL; gameplay controls keep joystick left / actions right physically.
- [ ] Light & dark themes verified on landing, auth, dashboard, quizzes, quiz editor, host, join; game room & hero stage stay dark in light mode.
- [ ] Lobby QR invite sits in the top corner (replacing the room-code chip), renders a scannable code, never sits inside the lobby panel, and `.lp-players` stays visible from 360 px phones to desktop; join-page scanner modal opens and handles camera-unavailable gracefully.
- [ ] Infinite energy toggle works from Host page and lobby: HUD shows the ∞ chip (no Answer button), Super stays full, and the Lobby host can cancel playing as a player.
- [ ] Character faces are featureless skin-toned heads (no eyes/mouth/mask/visor) in 2D HUD, avatars and 3D.
- [ ] Screen sizes QA: 360×740, 390×844, 768×1024, 1280×800, 1440×900, and landscape 844×390.
- [ ] No console errors during the full E2E journey; audio only after user gesture.
