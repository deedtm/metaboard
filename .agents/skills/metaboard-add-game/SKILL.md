---
name: metaboard-add-game
description: >-
  Creates, validates, and prepares a new modular game for the MetaBoard Community Catalog
  (deedtm/metaboard-catalog) from inside a cloned deedtm/metaboard workspace, using the exact
  same GameModule + ClientGamePlugin contract as official built-in games (with an optional
  maintainer section for promoting a game to official). Use when the user asks to add,
  create, or design a game for MetaBoard or its community catalog
  (e.g., "добавь <игру> для metaboard", "создай игру для каталога metaboard", "add <game> to metaboard").
---

# MetaBoard — Create Community Catalog Game

Build games as self-contained, single-file ESM bundles matching the **unified MetaBoard contract** (`GameModule` + `ClientGamePlugin` + optional `styles` and `interactions`). Never hardcode game or interaction IDs inside the engine, server, transport, lobby, match view, or rules panel.

Read [contracts.md](./references/contracts.md) before writing code for exact `manifest.json`, `index.json`, `CommunityGameBundle`, `GameModule`, `ClientGamePlugin`, security rules, CSS theme tokens, and known pitfalls.

## Two-Repository Model (Default: Community Catalog)

- **Main repository (`deedtm/metaboard`)** stores only **official** built-in games, the SDK (`validateGameModule`), and developer CLI tools (`create-game`, `validate-game`). Developers clone it to build, validate, and test games in an isolated workspace folder (`./<id>/`).
- **Community catalog (`deedtm/metaboard-catalog`)** stores approved game metadata (`index.json`), author attribution, HTTPS bundle URLs, and pinned **SHA-256** checksums.
- **Do not commit community game folders into `deedtm/metaboard`.** Develop inside `./<id>/`, bundle to `./<id>/bundle.mjs`, host `bundle.mjs` over HTTPS with CORS (recommended in your own repo/Pages/Releases), and open a PR to `deedtm/metaboard-catalog`.
- **Official promotion (maintainers only)** uses the exact same module code with minimal registration changes — see the secondary section at the end.

## Criteria Checklist (All 8 Mandatory)

1. **Game Passport, Author & Localization**
   - Unique lowercase `id` matching `/^[a-z0-9][a-z0-9._-]{1,48}$/`.
   - `manifest.json` includes `id`, `version`, `license`, `tags`, `tier: "community"`, `minCoreVersion`, and `author: { name, handle, url }` (never set `verified: true` — reserved for maintainers).
   - Localized `name` and `description` (`ru` + `en`).
   - `rules`: concise general bullets (`ru` + `en`) true in ALL modes; put mode- or setting-specific rules in `modeRules` (or `getRules(settings, playerCount)`) and optional `getActiveModeLabel(settings, playerCount)` so inactive modes never leak into the Rules panel.
   - `minPlayers` / `maxPlayers` integers within `2..6`, realistic `estimatedRounds` (used by Pace Sync for Best-of-K series).
   - `flipForSeat1`: set `true` for directional 2P games where seat 1 starts at row 0 (so each player always sees their side at the bottom).
   - `accentColor` harmonious with the limited Light/Dark palette.

2. **Surface Compatibility (Never Assume `8×8`)**
   - Declare exact `surfaceRequirement` and adapt state/rendering dynamically to `ctx.baseSurface`:
     - `grid`: `minRows`, `maxRows`, `minCols`, `maxCols`, `preferredRows`, `preferredCols`, optional `gridStyle: 'checkered' | 'plain'`.
     - `intersections`: exact `rows`, `cols` (e.g., Go `9×9` over `8×8` cells).
     - `overlay`: `overlayType: 'cardTable' | 'custom'` (compatible with any board; own table in standalone).
     - `custom`: `customId` + localized `label` (automatically blocks incompatible pooling).

3. **Internal Modes & Settings**
   - Put all variants/modes in `settingsSchema` (`select` / `toggle` / `number` with `defaultValue`, bounds, and `options`).
   - Give every option a short 1-line `description` (`ru` + `en`) — lobby Settings displays it dynamically when changed.

4. **Standalone Autonomy, Equal Rounds & Zero Soft-Locks**
   - Works cleanly as a 1-game pool and in mixed pools across every player count from `minPlayers` to `maxPlayers`.
   - Enforce equal turn pace per round **as the official recommendation** (full turn cycle via `turnsInRound` before setting `roundCompleted: true`); if a game's core mechanic genuinely benefits from a different cadence, explain why.
   - Unambiguous `getExpectedSeat(state)` inside `[0, playerCount - 1]`, explicit `GameOutcome` with short localized `reasonText`, and `{ ok: false, error }` for invalid/unknown actions.
   - Zero soft-locks: handle forced chains/multi-jumps cleanly and never leave an active player with 0 legal moves without ending the game.

5. **Privacy, Security Sandbox, Real Nicknames & Deterministic RNG**
   - Strip all secret fields (hands, deck, hidden tiles/mines, face-down cards) in `projectState(state, viewerSeat)` for opponents AND `'spectator'`.
   - Keep the bundle strictly self-contained (zero relative imports into `apps/web/` or `packages/` internals).
   - Zero forbidden APIs checked by `scripts/validate-game.mjs`: no `fetch`, `WebSocket`, `XMLHttpRequest`, `eval`, `new Function`, `document.cookie`, `localStorage`, `sessionStorage`, `window.open`, `location.*`, `fs`, `child_process`, `process.env`, or dynamic `import()`.
   - Never hardcode `Игрок 1/2`, `И1/И2`, or `P1/P2` — use `ctx.players` for real nicknames.
   - Use `ctx.rng` (`next()`, `int(max)`, `shuffle(items)`) exclusively — never `Math.random()`.

6. **Visuals, Scoped Styles, Board Layers & Responsiveness**
   - `renderIcon(size)`: crisp pure-vector SVG emblem (zero OS emojis, zero `<text>` tags), legible at both `44px` (lobby tile) and `20px` (mobile pool bar).
   - Sanitizer-safe `iconSvg` string for catalog `index.json` (plain `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">...</svg>` — no `<script>`, `<style>`, `<foreignObject>`, `<text>`, external `<use href>`, `on*`, `javascript:`, or `data:`).
   - `watermarkSvg`: **inner SVG primitives ONLY** (NO outer `<svg>` wrapper — `backdrop.ts` embeds it inside `<g>`) for a `24×24` single-tone drifting diagonal background using `currentColor`.
   - **Detailed piece graphics**: avoid crude hand-coded SVG silhouettes for intricate pieces; use open-license vectors or crisp geometric shapes for simple tokens.
   - Export all custom CSS in the bundle's `styles` string using a game-specific `.mb-<id>-*` class prefix, verified MetaBoard CSS tokens, `[data-theme='light']` / `[data-theme='dark']` overrides, and `prefers-reduced-motion: reduce`.
   - Shared board layers:
     - **Recency Overlay (`recency`)**: items stack by `lastTouchedSeq`, active game wins priority; overlay games stay transparent.
     - **Phantom Overview (`phantom`)**: inactive items render translucent in `phantomSlot`, non-interactive; overlay games apply only a gentle soft veil.
   - Own minimal HUD (`renderHud`, `renderToolbar`, `getTurnDotStyle`), square mobile board (`390×844`), hit targets `>= 36px`, zero horizontal scroll, zero header overlap, post-attempt rejection feedback where spoilers are forbidden.

7. **Arcade Cues (Banners, Sound & Haptics)**
   - Use tilted mid-screen `splash` banners (`style: 'splash'`, short uppercase text, no hairline Unicode arrows like `→`).
   - Emit state-threat cues (check, mandatory capture, traps, etc.) strictly at **turn entry** via `getTurnEntryCues(state, activeSeat, context)` with an edge-trigger guard — never at the end of the opponent's turn.
   - Provide soft filtered WebAudio `SoundRecipe` and restrained `HapticCue` (`switch` / `threat` / `impact`).

8. **Chaos Events & Optional Interactions**
   - Emit standardized `GameEvent`s (`gameId`, `type`, `seat`, `row`, `col`, `payload`) without referencing other games inside `game.ts`.
   - Any optional `interactions` exported in the bundle (`InteractionModule[]`) can target **both official games and other community catalog games**. `npm run validate-game` automatically verifies them via `validateInteractionModule()`. Obey all cross-game safety invariants: guard `!state.outcome`, never remove critical pieces/last life/active chain state, never create instant wins or leave 0 legal moves, clear stale auxiliary state, and set `banner.detailTitle` + `banner.detail` + `detailDurationMs: 4200`.

## Step-by-Step Catalog Workflow (Default)

1. **Prepare cloned `deedtm/metaboard` workspace**:
   ```bash
   npm ci && npm run build:packages
   ```
   (Required so `npm run validate-game` executes runtime `validateGameModule()` checks instead of warning and skipping them.)

2. **Review reference examples** (optional, hosted in `deedtm/metaboard-catalog` under official author `MetaBoard`):
   - **Beginner:** `connect-four` — adaptive grid, full `1+1` round pacing, gravity drop animation, threat cue, sounds, icon & watermark.
   - **Intermediate:** `corners` — `settingsSchema` + `modeRules`, `flipForSeat1`, full `1+1` round pacing, BFS jump chains, custom HUD, cues, and Chaos link (`corners-surge` → Minesweeper / Reversi).
   - **Advanced:** `memory-duel` — 2–6 players, strict secret hiding in `projectState`, traps mode, full-round pacing, pure SVG card glyphs, streaks, and 2 Chaos links (`memory-insight` → official games & `memory-echo-shift` → Connect Four / Corners).

3. **Scaffold an isolated game folder**:
   ```bash
   npm run create-game <id>
   ```
   Generates `./<id>/` containing `manifest.json`, `game.ts`, `ui.ts`, `index.ts`, `game.test.ts`, and `README.md`.

4. **Implement the game**:
   - Fill `manifest.json` (`author.name`, `author.handle`, `author.url`, `tags`, `license`).
   - Write pure, immutable `GameModule` logic in `./<id>/game.ts` (zero DOM imports).
   - Write `ClientGamePlugin` UI in `./<id>/ui.ts` using MetaBoard CSS variables and `.mb-<id>-*` classes.
   - Export `export default { module, ui, styles, interactions }` from `./<id>/index.ts` (no relative imports outside `./<id>/`).
   - Add thorough unit tests in `./<id>/game.test.ts` (rules, edge cases, `projectState` privacy for opponents & `'spectator'`, round completion, `getTurnEntryCues`, localization, `minPlayers` & `maxPlayers`).

5. **Bundle to single-file ESM**:
   ```bash
   npx esbuild ./<id>/index.ts --bundle --format=esm --platform=neutral --target=es2022 --outfile=./<id>/bundle.mjs
   ```

6. **Validate security, contract & unit tests**:
   ```bash
   npm run validate-game ./<id>/bundle.mjs
   npx vitest run ./<id>/game.test.ts
   ```
   Must exit `0` with `0` errors and `0` warnings. Record the exact 64-hex **SHA-256** printed by `validate-game`.

7. **Test live in Browser Sandbox**:
   - Serve `./<id>/bundle.mjs` locally with CORS enabled (e.g., `http://localhost:5174/bundle.mjs`).
   - Open MetaBoard → **Game catalog** → **Developers** → paste URL → **Load into Sandbox**.
   - Verify in **Light & Dark themes**, **Desktop (`1440×900`) & Mobile (`390×844`)**: standalone game, mixed pool (`recency` & `phantom`), Lobby tile & Settings mode descriptions, Rules panel, and turn-entry splash banners (`0` console/page errors, `0` OS emojis, `0` overflow/overlap, square mobile board, hit targets `>= 36px`, real nicknames only).
   - If subagent reviewers are available in the session, run them **strictly sequentially** (never in parallel):
     1. `qa-tester` → fix valid findings → `VERDICT: PASS`.
     2. `ui-reviewer-a` → fix/re-bundle/re-capture → `VERDICT: SATISFIED`.
     3. Fresh `ui-reviewer-b` on the exact same final bundle & PNGs → repeat step 2 → step 3 until both return `VERDICT: SATISFIED`.

8. **Publish to `deedtm/metaboard-catalog`**:
   - Host `bundle.mjs` over HTTPS with CORS enabled (GitHub Pages or GitHub Releases in your own repo).
   - Fork `deedtm/metaboard-catalog`, add the `CatalogGameEntry` to `index.json` (with exact `sha256`, `author.name`, `author.handle`, `bundleUrl`, `iconSvg`, `tags`; never set `verified: true`), bump `updatedAt` and `totalCount`, and open a Pull Request.
   - Wait for the automated PR review workflow to post a green summary table.
   - Remove the temporary `./<id>/` folder from your local `deedtm/metaboard` working copy when finished (or move it to your own repository).

## Secondary Workflow: Official Built-in Game (Maintainers Only)

Use this **only** when promoting an approved game into `deedtm/metaboard` as an official built-in game:

1. Copy `game.ts` → `packages/core/src/games/<id>.ts` and register in `createDefaultGameRegistry()` inside `packages/core/src/games/index.ts`.
2. Copy `ui.ts` → `apps/web/src/games/<id>Ui.ts` and register in `apps/web/src/games/index.ts`.
3. Move any bundle `styles` into `apps/web/src/styles/main.css` (respecting Light/Dark themes and `prefers-reduced-motion: reduce`) and bump `CACHE_NAME` in `apps/web/public/sw.js`.
4. Register any Chaos `interactions` in `packages/core/src/interactions/` and `createDefaultInteractionRegistry()`.
5. Move `game.test.ts` → `tests/<id>.test.ts`, update imports, and add the `id` to `tests/server.test.ts` (`/health` assertion).
6. Run `npm run typecheck && npm test && npm run build` and verify zero errors before committing.
