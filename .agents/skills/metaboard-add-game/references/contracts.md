# MetaBoard Community Catalog & Module Contracts Reference

Quick lookup for building community catalog games inside a cloned `deedtm/metaboard` workspace (plus maintainer reference for promoting a game to official).

## 1. Developer CLI Commands (Run Inside `deedtm/metaboard`)

```bash
# Required once so validate-game runs live validateGameModule() checks
npm ci && npm run build:packages

# Scaffold an isolated folder (./<id>/)
npm run create-game <id>

# Bundle to a single neutral ESM file
npx esbuild ./<id>/index.ts --bundle --format=esm --platform=neutral --target=es2022 --outfile=./<id>/bundle.mjs

# Static security audit + SHA-256 + runtime validateGameModule() smoke tests
npm run validate-game ./<id>/bundle.mjs

# Run your module's unit tests
npx vitest run ./<id>/game.test.ts
```

## 2. Community Bundle & Manifest Contracts

### `index.ts` — `CommunityGameBundle`

Default export loaded by MetaBoard Sandbox and the Community Catalog:

```ts
export default {
  module: MyGameModule,   // GameModule<TState, TPublicState> (required)
  ui: MyGameUiPlugin,     // ClientGamePlugin (required)
  styles: '',             // Optional scoped CSS string (.mb-<id>-* classes)
  interactions: []        // Optional InteractionModule[] for Chaos mode
};
```

### `manifest.json` — `GamePackManifest`

```json
{
  "id": "my-game",
  "version": "0.1.0",
  "author": {
    "name": "Your Name",
    "handle": "your-handle",
    "url": "https://github.com/your-handle"
  },
  "license": "GPL-3.0-or-later",
  "tags": ["grid", "strategy"],
  "tier": "community",
  "minCoreVersion": "0.1.0"
}
```

### `deedtm/metaboard-catalog/index.json` — `CatalogIndex` & `CatalogGameEntry`

- Root object: `{ schemaVersion: 1, catalogName?, updatedAt, totalCount?, games: CatalogGameEntry[] }`.
- Each `CatalogGameEntry`:
  - `id` — matches `/^[a-z0-9][a-z0-9._-]{1,48}$/`, unique across catalog
  - `version` — semver string (e.g. `"1.0.0"`)
  - `name`, `description` — `{ ru: string, en: string }`
  - `author` — `{ name: string, handle?: string, url?: string, verified?: boolean }` (`verified: true` is **maintainer-only**)
  - `tags` — string array (used by catalog filters, e.g. `["beginner", "grid"]`)
  - `minPlayers`, `maxPlayers` — integers in `2..6` (`minPlayers <= maxPlayers`)
  - `surfaceKind` — `'grid' | 'intersections' | 'overlay' | 'custom'`
  - `accentColor` — hex color string
  - `iconSvg?` — inline `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">...</svg>`
  - `bundleUrl` — HTTPS URL with CORS enabled
  - `sha256` — exact 64-hex checksum printed by `npm run validate-game ./<id>/bundle.mjs`
  - `downloads` — integer (start at `0`)
  - `tier` — `'community'` (or `'official'` for maintainer-managed entries)
  - `publishedAt` — ISO-8601 timestamp

## 3. Security Rules Enforced by `scripts/validate-game.mjs`

Static scan blocks all of the following in non-comment lines (and `deedtm/metaboard-catalog` PR CI enforces the same checks plus SHA-256 verification):

- Network: `fetch(`, `WebSocket`, `XMLHttpRequest`
- Dynamic code: `eval(`, `new Function`, dynamic `import(`
- Cookies & storage: `document.cookie`, `localStorage`, `sessionStorage`
- Navigation/popups: `window.open(`, `(window.)location.href|assign|replace`
- Node/env access: `'fs'`/`'node:fs'`, `'child_process'`/`'node:child_process'`, `process.env`

Runtime `validateGameModule()` & `validateInteractionModule()` additionally verify:
- Valid `id`, `name`/`description` (`ru` + `en`), `minPlayers`/`maxPlayers` (`2..6`), `estimatedRounds >= 1`, `surfaceRequirement` bounds, unique `settingsSchema` keys & options, and required methods (`createInitialState`, `projectState`, `getExpectedSeat`, `applyAction`).
- Standalone `resolveBaseSurface([mod.id])` succeeds.
- Across `minPlayers` and `maxPlayers` (when distinct): `createInitialState()` runs, `getExpectedSeat()` is inside `[0, playerCount - 1]`, `projectState()` works for every seat and `'spectator'`, `getBoardItems()` returns an array when defined, and `applyAction()` returns `{ ok: false }` on an unknown probe action without throwing.
- Every item in `bundle.interactions[]` has valid `id`, `name`/`description` (`ru` + `en`), non-empty `sourceGames[]`/`targetGames[]`, and `applyEvent()` returns `{ statesByGame, cues[] }` safely on an unrelated probe event.

### Catalog `iconSvg` Sanitizer Rules (`apps/web/src/ui/catalogModal.ts`)

- Root element must be `<svg>`.
- Blocked tags stripped: `script`, `foreignobject`, `iframe`, `object`, `embed`, `style`, `link`.
- `<use>` tags with external `href` / `xlink:href` (not starting with `#`) are removed.
- Any attribute starting with `on` or whose value starts with `javascript:` or `data:` is removed.

## 4. Core Module Contract (`GameModule<TState, TPublicState>`)

- `createInitialState(ctx)` — receives `{ playerCount, settings, baseSurface, rng, actionSeq }`.
- `projectState(state, viewerSeat)` — strip all secret fields for opponents & `'spectator'`.
- `getExpectedSeat(state)` — seat index (`0 .. playerCount - 1`) allowed to act right now.
- `applyAction(state, seat, action, ctx)` — returns `{ ok: true, state, roundCompleted, outcome?, events, cues }` or `{ ok: false, error }`.
- `getBoardItems?(publicState)` — returns `BoardCellItem[]` with `lastTouchedSeq`, `phantomSlot`, `ownerSeat`, `accentColor`, optional `tooltip` and `variant`.
- `getSummaryBadge?(publicState)` — short localized summary for scoreboard.
- `getTurnEntryCues?(state, activeSeat, { fromSwitch, prevState })` — turn-start banners/sounds/haptics (use edge-trigger checks so threats never spam).
- `flipForSeat1?: boolean` — rotates unified grid, intersections, and animations 180° for seat 1 so each player sees their own side at the bottom.
- `rules` / `modeRules?` / `getRules?(settings, playerCount?)` / `getActiveModeLabel?(settings, playerCount?)` — resolved via `resolveGameRules(...)` so Rules panels show only general + active-mode rules.
- Chaos `ModuleEffectCue.banner`: set `detailTitle`, `detail`, and `detailDurationMs` (`4200`) to display what triggered (use `И1`/`P1` tokens for nickname replacement).

## 5. Client Plugin Contract (`ClientGamePlugin`)

- `renderIcon(size?)` — crisp vector SVG emblem (legible at `20px` and `44px`).
- `watermarkSvg?` — `24×24` monochrome SVG inner markup using `currentColor` for drifting backdrop.
- `renderBoardItem?(item, isActive, isGhost, ctx?)`
- `decorateActiveCell?(cellEl, row, col, ctx)` / `onBoardCellClick?(row, col, ctx)` / `onBoardCellRightClick?(row, col, ctx)`
- `decorateActiveIntersection?(nodeEl, row, col, ctx)` / `onIntersectionClick?(row, col, ctx)`
- `renderOverlay?(ctx)` — for `overlay` games (transparent in `recency`, gentle veil in `phantom`).
- `renderHud?(ctx)` / `renderToolbar?(ctx)` / `renderSidePanel?(ctx)` / `getStatusHint?(ctx)`
- `getTurnDotStyle?(seat)` — `{ bg, border? }` matching real piece/stone color.
- `resetUiState?()` — clear module-local animations, selection, and drag caches between matches/disconnects.

`ClientGameContext` provides: `slot`, `yourSeat`, `isMyTurn`, `isSandbox`, `lang`, `soundEnabled`, `myAvatarId`, `viewMode`, `boardFlipped`, `players`, `sendAction`, `rerender`.

## 6. Verified CSS Theme Tokens (`apps/web/src/styles/main.css`)

- Primary accent: `--accent` (`#df5f43` light / `#ef7b60` dark), `--accent-lip`, `--accent-ink` (`#ffffff` light / `#1a1210` dark).
- Secondary accent: `--accent-2` (`#269486` light / `#3ec2b1` dark), `--accent-2-soft`, `--accent-2-ink`.
- Surfaces & text: `--surface`, `--surface-alt`, `--line`, `--ink`, `--ink-muted`, `--danger`, `--danger-soft`.
- **Warning**: `--accent-soft` does NOT exist — use `color-mix(in srgb, var(--accent) 16%, var(--surface))`.
- Always scope theme overrides with `[data-theme='light']` / `[data-theme='dark']`.

## 7. Common Pitfalls

- **Bundle must be self-contained**: never use relative imports into `apps/web/` or `packages/` internals from `./<id>/`.
- **Prefix all bundle CSS classes**: use `.mb-<id>-*` in `styles` so styles never collide with the host app or other community games.
- **Build `@metaboard/core` first**: without `npm run build:packages`, `npm run validate-game` skips runtime contract checks with a warning.
- **`ctx.rng` is an object, not a function**: call `ctx.rng.next()`, `ctx.rng.int(max)`, `ctx.rng.shuffle(arr)`.
- **No hairline Unicode `→` in bold titles/splashes**: use plain wording or weight-matched inline SVG arrows.
- **No `Игрок 1/2` / `И1/И2` leaks**: derive player names from `ctx.players` (or `И1`/`P1` tokens only inside host-processed banner/chaos copy).
- **`watermarkSvg` must NOT include an outer `<svg>` tag**: `backdrop.ts` wraps it inside `<g transform="...">`; provide only inner `24×24` SVG primitives using `currentColor`.
- **Approved catalog games run everywhere**: the official server auto-loads verified bundles from `index.json` (`serverGameIds` / `catalogEntries` in `RoomSnapshot`), while unreviewed local dev URLs stay Sandbox-only.
- **Avoid OS emojis and `<text>` in icons/glyphs**: use crisp inline vector SVG.
- **Cross-game safety**: guard `!state.outcome`, never remove critical pieces, never leave the non-turn player in check or active player with 0 legal moves, and clear stale auxiliary state (like `enPassantTarget`).
- **Keep community games out of `deedtm/metaboard`**: remove your temporary `./<id>/` folder after bundling/publishing, or move it to your own game repo.
- **Menu popover theme toggle (QA scripts)**: `Правила` is the first `.mb-menu-item`; select theme toggle by `/Тема|Theme/i`, never index `0`.

## 8. Official Built-in Registration Touchpoints (Maintainers Only)

Only when promoting a game into `deedtm/metaboard`:
- Core module: `packages/core/src/games/<id>.ts` → register in `createDefaultGameRegistry()` inside `packages/core/src/games/index.ts`.
- Chaos interactions (optional): `packages/core/src/interactions/<name>.ts` → export in `packages/core/src/interactions/index.ts`, register in `createDefaultInteractionRegistry()`.
- Web UI plugin: `apps/web/src/games/<id>Ui.ts` → register in `apps/web/src/games/index.ts`.
- Styles & cache: `apps/web/src/styles/main.css` + bump `CACHE_NAME` in `apps/web/public/sw.js`.
- Tests: `tests/<id>.test.ts`, `tests/server.test.ts` (`/health`), `tests/interactions.test.ts` (`rules` check).
- Verify: `npm run typecheck && npm test && npm run build`.
