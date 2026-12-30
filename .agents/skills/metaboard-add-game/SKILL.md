---
name: metaboard-add-game
description: >-
  Creates and verifies a new modular game (and optional Chaos cross-game interactions)
  for MetaBoard (/home/muwa/claude/metaboard) strictly following its two-level modularity,
  Jackbox x Balatro arcade UX, privacy, and sequential dual-review standards.
  Use when the user asks to add, implement, or design a new game module for MetaBoard
  (e.g., "добавь <игру> для metaboard", "add <game> to metaboard").
---

# MetaBoard — Add Game Module

Build the requested game as a drop-in two-part module (`packages/core/src/games/<id>.ts` + `apps/web/src/games/<id>Ui.ts`) plus optional independent Chaos links (`packages/core/src/interactions/<name>.ts`). Never hardcode game or interaction IDs inside the engine, server, transport, lobby, match view, or rules panel.

Read [contracts.md](./references/contracts.md) before writing code for exact interface fields, verified CSS tokens, and known pitfalls.

## Criteria Checklist (All 8 Mandatory)

1. **Game Passport & Localization**
   - Unique lowercase `id`, localized `name` and `description` (`ru` + `en`).
   - `rules`: 2 concise general bullets (`ru` + `en`) applicable to ALL modes; put mode/setting-specific rules in `modeRules` (or `getRules(settings, playerCount)` when rules depend on playerCount or setting combinations) and optional `getActiveModeLabel(settings, playerCount)` — never leak inactive modes into the Rules panel.
   - `minPlayers` / `maxPlayers` (currently `2`), realistic `estimatedRounds` (used by Pace Sync to build Best-of-K series for fast games).
   - `flipForSeat1`: set `true` for directional 2P games where seat 1 starts at row 0 (e.g. Chess, Checkers) so each player always sees their side at the bottom.
   - `accentColor` harmonious with the existing limited Light/Dark palette.

2. **Surface Compatibility (Never Assume `8×8`)**
   - Declare exact `surfaceRequirement`:
     - `grid`: `minRows`, `maxRows`, `minCols`, `maxCols`, `preferredRows`, `preferredCols`, optional `gridStyle: 'checkered' | 'plain'`.
     - `intersections`: exact `rows`, `cols` (e.g., Go `9×9` over `8×8` cells).
     - `overlay`: `overlayType: 'cardTable' | 'custom'` (compatible with any board; own table in standalone).
     - `custom`: `customId` + localized `label` (blocks incompatible pooling automatically).

3. **Internal Modes & Settings**
   - Define all game variants/modes inside `settingsSchema` (`select` / `toggle` / `number` with `defaultValue`, bounds, and options).
   - Every option MUST have a short 1-line `description` (`ru` + `en`) — lobby Settings displays it dynamically on change.
   - Both server and `LocalSandboxTransport` sanitize settings through `gameRegistry.resolveSettings(...)`.

4. **Standalone Autonomy & Equal Rounds**
   - Must play cleanly as a 1-game pool (no dependency on any other game).
   - Enforce equal turn pace per round: full `1+1` turn exchange (`turnsInRound: 0 | 1`) or one completed bout before setting `roundCompleted: true`.
   - Unambiguous `getExpectedSeat(state)`, explicit win/draw `GameOutcome` with short localized `reasonText`.
   - Zero soft-locks: handle forced chains/multi-jumps cleanly and never leave an active player with 0 legal moves without setting an outcome.

5. **Privacy, Real Nicknames & Deterministic RNG**
   - Strip all secret data (hands, deck, unrevealed mines, hidden pieces) inside `projectState(state, viewerSeat)` for opponents and `'spectator'`.
   - Never add artificial privacy curtains where not needed (e.g., Durak shows cards immediately).
   - Never display hardcoded `Игрок 1/2`, `И1/И2`, or `P1/P2` — pass tokens through `replacePlayerTokens(..., ctx.players, ctx.lang, ctx.isSandbox)` and always use real Markov nicknames.
   - Use `ctx.rng` (`next()`, `int(max)`, `shuffle(items)`) exclusively — never `Math.random()`.

6. **Visuals, Board Layers, Animations & Responsiveness**
   - `renderIcon(size)`: clean custom SVG emblem (zero OS emojis!), legible both at `44px` (lobby tile) and `20px` (mobile 5-game top bar).
   - `watermarkSvg`: single-tone `24×24` SVG markup using `currentColor` for the uniform gap-free diagonal drifting background.
   - **Detailed piece graphics**: do NOT draw crude hand-coded SVG silhouettes for intricate pieces (like chess pieces). Source clean open-license vector sets from the web and show preview options to the user before finalizing; clean geometric shapes are fine for simple tokens (stones, checkers, dots).
   - Shared board modes:
     - **Recency Overlay (`recency`)**: items stack strictly by `lastTouchedSeq`, active game wins priority; overlay games stay **transparent** (do not darken the board).
     - **Phantom Overview (`phantom`)**: inactive items render translucent in `phantomSlot`, non-interactive; overlay games apply only a gentle soft veil.
   - Module-owned minimal HUD (`renderHud`, `renderToolbar`, `getTurnDotStyle` matching the real piece/stone color).
   - Smooth interactions: click + pointer drag-and-drop (`apps/web/src/ui/drag.ts`) where natural, crisp move/capture/reject animations, strictly post-attempt rejection feedback (no spoilers/hints when rules forbid them).
   - Responsiveness: strictly square mobile board (`390×844`), all non-card/intersection hit targets `>= 36px`, zero horizontal scroll, zero header overlap, full Light & Dark theme support via existing CSS variables.

7. **Arcade Cues (Banners, Sound & Haptics)**
   - High-impact moments use tilted mid-screen `splash` banners (`style: 'splash'`, short uppercase text, no hairline Unicode arrows like `→`).
   - Emit state-threat cues (check, mandatory capture, atari, etc.) strictly at **turn entry** via `getTurnEntryCues(state, activeSeat, context)` with edge-trigger spam guard — never at the end of the opponent's turn before switching away.
   - Define `switchCue` and action cues using soft filtered WebAudio `SoundRecipe` and restrained `HapticCue` (`switch` / `threat` / `impact` only).
   - Respect the 1s pre-switch viewing pause and 2s match-end viewing pause (`main.ts` handles both automatically when `roundCompleted` / `outcome` are set correctly).

8. **Chaos Mode Events & Optional Cross-Game Links**
   - Emit standardized `GameEvent`s (`gameId`, `type`, `seat`, `row`, `col`, `payload`) for key actions without referencing any other game.
   - When adding cross-game links, create independent `InteractionModule` files in `packages/core/src/interactions/` and register them in `createDefaultInteractionRegistry()`:
     - Never mutate finished target games (engine filters them out; guard `!state.outcome` too).
     - Never remove critical pieces (kings, last checker, last life, active `mustContinueFrom`).
     - Never leave the non-turn player in check or a target game with `0` legal moves; clear stale auxiliary state (such as `enPassantTarget`).
     - Use clean plain-language titles (avoid hairline Unicode `→`), 1-line descriptions, splash banner + sound + haptic, plus `banner.detailTitle` & `banner.detail` (`detailDurationMs: 4200`) explaining specifically what changed (target game, piece/cell/life, coordinate, `И1`/`P1` tokens for real nicknames).

## Step-by-Step Implementation

1. **Confirm design & assets**: if the game needs intricate piece artwork, search for open-license SVG sets and show options before coding. Confirm surface compatibility and internal modes.
2. **Core module**: create `/home/muwa/claude/metaboard/packages/core/src/games/<id>.ts` implementing `GameModule<TState, TPublicState>` (pure, immutable updates, no DOM imports).
3. **Register core module**: export and register it in `/home/muwa/claude/metaboard/packages/core/src/games/index.ts` (`createDefaultGameRegistry()`).
4. **Optional Chaos links**: add independent file(s) in `/home/muwa/claude/metaboard/packages/core/src/interactions/`, export from `interactions/index.ts`, register in `createDefaultInteractionRegistry()`.
5. **Client UI plugin**: create `/home/muwa/claude/metaboard/apps/web/src/games/<id>Ui.ts` implementing `ClientGamePlugin`, register in `/home/muwa/claude/metaboard/apps/web/src/games/index.ts`.
6. **Styling & cache**: add theme-safe styles in `/home/muwa/claude/metaboard/apps/web/src/styles/main.css` (respecting `prefers-reduced-motion: reduce`), bump `CACHE_NAME` in `/home/muwa/claude/metaboard/apps/web/public/sw.js`.
7. **Tests & docs**:
   - Create `/home/muwa/claude/metaboard/tests/<id>.test.ts` covering rules, legal moves, edge cases, `1+1` round completion, `projectState` secret stripping, `getTurnEntryCues` timing, and `rules` localization.
   - Add the new `id` to `/home/muwa/claude/metaboard/tests/server.test.ts` (`/health` assertion).
   - Update `/home/muwa/claude/metaboard/README.md`.

## Mandatory Verification Pipeline

1. **Build & automated tests**:
   ```bash
   npm --prefix /home/muwa/claude/metaboard run typecheck && npm --prefix /home/muwa/claude/metaboard test && npm --prefix /home/muwa/claude/metaboard run build
   ```
   Must exit `0` with 0 errors and all tests green.
2. **Headless Chromium CDP visual & interactive QA**:
   - Capture screenshots across **Light & Dark themes**, **Desktop (`1440×900`) & Mobile (`390×844`)**: standalone game, mixed pool (`recency` & `phantom`), Lobby tile & Settings mode descriptions, Rules panel (`Игры` & `Хаос` tabs), turn-entry splash banner, and any new Chaos interaction.
   - Assert: `0` console/page errors, `0` OS emojis, `0` overflow/clipping, `0` header overlap, `poolStripNoScroll: true`, square mobile board (`|w - h| <= 2`), real Markov nicknames only, exact `-light`/`-dark` theme match, hit targets `>= 36px`.
   - Visually inspect the captured PNGs before invoking reviewers.
3. **Strict sequential reviews (NEVER run in parallel)**:
   1. `qa-tester` → fix all valid findings → confirm `VERDICT: PASS`.
   2. `ui-reviewer-a` → fix/rebuild/re-capture → confirm `VERDICT: SATISFIED`.
   3. Fresh `ui-reviewer-b` (new instance) on the exact same final build & PNGs → if `NEEDS_FIXES`, fix/rebuild/re-capture and repeat step 2 → step 3 sequentially until both return `VERDICT: SATISFIED`.
