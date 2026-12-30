# MetaBoard Module Contracts & Pitfalls Reference

Quick lookup for adding a game module to `/home/muwa/claude/metaboard`.

## Registration Touchpoints

- Core module: `packages/core/src/games/<id>.ts` → register in `createDefaultGameRegistry()` inside `packages/core/src/games/index.ts`.
- Core types: `packages/core/src/types.ts` (`GameModule`, `ClientGameContext` peer, `SurfaceRequirement`, `BoardCellItem`, `GameEvent`, `ModuleEffectCue`, `InteractionModule`).
- Chaos interactions (optional): `packages/core/src/interactions/<name>.ts` → export in `packages/core/src/interactions/index.ts`, register in `createDefaultInteractionRegistry()` inside `packages/core/src/games/index.ts`.
- Web UI plugin: `apps/web/src/games/<id>Ui.ts` → register in `apps/web/src/games/index.ts`.
- Drag helper: `apps/web/src/ui/drag.ts` (`attachPointerDrag`, `shouldSuppressPostDragClick`).
- Localization helper: `apps/web/src/i18n.ts` (`UI`, `t`, `formatPlayerName`, `replacePlayerTokens`).
- Icons helper: `apps/web/src/ui/icons.ts` (`createIcon`).
- Styles: `apps/web/src/styles/main.css`.
- Service worker cache bump: `apps/web/public/sw.js` (`CACHE_NAME`).
- Tests: `tests/<id>.test.ts`, `tests/server.test.ts` (`/health` games/interactions), `tests/interactions.test.ts` (checks all games define `rules`).
- Docs: `README.md`.

## Key Core Methods (`GameModule<TState, TPublicState>`)

- `createInitialState(ctx)` — receives `{ playerCount, settings, baseSurface, rng, actionSeq }`.
- `projectState(state, viewerSeat)` — strip all secret fields for opponent & `'spectator'`.
- `getExpectedSeat(state)` — seat index (`0` or `1`) allowed to act right now.
- `applyAction(state, seat, action, ctx)` — returns `{ ok: true, state, roundCompleted, outcome?, events, cues }` or `{ ok: false, error }`.
- `getBoardItems?(publicState)` — returns `BoardCellItem[]` with `lastTouchedSeq`, `phantomSlot`, `ownerSeat`, `accentColor`, optional `tooltip` and `variant`.
- `getSummaryBadge?(publicState)` — short localized summary for scoreboard.
- `getTurnEntryCues?(state, activeSeat, { fromSwitch, prevState })` — turn-start banners/sounds/haptics (use edge-trigger check so threats never spam).
- `flipForSeat1?: boolean` — rotates unified grid, Go intersections, Battleship minimap, and slide animations 180° for seat 1 so each player sees their own side at the bottom.
- `rules` / `modeRules?` / `getRules?(settings, playerCount?)` / `getActiveModeLabel?(settings, playerCount?)` — resolved via `resolveGameRules(mod, rawSettings, registry, playerCount)` so Rules panels show only general + active-mode rules.
- Chaos `ModuleEffectCue.banner`: set `detailTitle`, `detail`, and `detailDurationMs` (`4200`) to show a persistent floating `.mb-chaos-toast` describing specifically what triggered (use `И1`/`P1` tokens for nickname replacement).

## Key Client Methods (`ClientGamePlugin`)

- `renderIcon(size?)` — crisp vector SVG emblem (must scale down to `20px` and up to `44px`).
- `watermarkSvg?` — `24×24` monochrome SVG inner markup using `currentColor` for drifting backdrop.
- `renderBoardItem?(item, isActive, isGhost, ctx?)`
- `decorateActiveCell?(cellEl, row, col, ctx)` / `onBoardCellClick?(row, col, ctx)` / `onBoardCellRightClick?(row, col, ctx)`
- `decorateActiveIntersection?(nodeEl, row, col, ctx)` / `onIntersectionClick?(row, col, ctx)`
- `renderOverlay?(ctx)` — for `overlay` games (transparent in `recency`, gentle veil in `phantom`).
- `renderHud?(ctx)` / `renderToolbar?(ctx)` / `getStatusHint?(ctx)`
- `getTurnDotStyle?(seat)` — `{ bg, border? }` matching real piece/stone color.
- `resetUiState?()` — reset module-local animations, selection, and drag caches between sub-matches/disconnects.

`ClientGameContext` includes `slot`, `yourSeat`, `isMyTurn`, `isSandbox`, `lang`, `soundEnabled`, `myAvatarId`, `viewMode`, `players`, `sendAction`, `rerender`.

## Verified CSS Theme Tokens (`apps/web/src/styles/main.css`)

- Primary accent: `--accent` (`#df5f43` light / `#ef7b60` dark), `--accent-lip`, `--accent-ink` (`#ffffff` light / `#1a1210` dark).
- Secondary accent: `--accent-2` (`#269486` light / `#3ec2b1` dark), `--accent-2-soft`, `--accent-2-ink`.
- Surfaces & text: `--surface`, `--surface-alt`, `--line`, `--ink`, `--ink-muted`, `--danger`, `--danger-soft`.
- **Warning**: `--accent-soft` does NOT exist! Use `color-mix(in srgb, var(--accent) 16%, var(--surface))` instead.
- Always scope theme overrides with `[data-theme='light']` / `[data-theme='dark']` — never detach the selector when editing rules.

## Pitfalls Learned in Stages 0–3

- **`ctx.rng` is an object, not a function**: call `ctx.rng.next()`, `ctx.rng.int(max)`, `ctx.rng.shuffle(arr)`.
- **Registry helper name**: `createDefaultGameRegistry()` (not `createDefaultRegistry`).
- **Server packet name**: `update_config` sends `{ type: 'update_config', config: { ... } }` (not `patch`).
- **Menu popover theme toggle**: `Правила` is the first `.mb-menu-item`; automated QA scripts must select the item matching `/Тема|Theme/i`, never index `0`.
- **No duplicate desktop Rules buttons**: hide any in-view rules trigger at `@media (min-width: 1180px)` where the right-edge dock pill lives.
- **No hairline Unicode `→` in bold titles/splashes**: use plain wording (`Дамка в коня`, `Камни в карты`) or weight-matched inline SVG arrows.
- **No `Игрок 1/2` / `И1/И2` leaks**: run table/status/tooltip/banner copy through `replacePlayerTokens(..., players, lang, isSandbox)`.
- **Desktop side panel vs modals**: keep `.mb-rules-edge-btn` at `z-index: 55` (above Settings backdrop `50`), `.mb-rules-layer` non-blocking (`pointer-events: none` on `>= 1180px`), and preserve manually toggled `<details>` states in `syncRulesHost`.
- **Light/Dark Go & Minesweeper**: keep unopened Minesweeper cells unmistakably raised/beveled on both plain and checkered boards; keep checkered Go grid hairlines subtle without dropping `[data-theme]` prefixes.
- **Cross-game safety**: never mutate finished games, never remove critical pieces, never leave the non-turn player in check or active player with 0 legal moves, and always clear stale auxiliary state (like `enPassantTarget`).
