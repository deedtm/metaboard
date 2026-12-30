# Creating Games for MetaBoard

English | [Русский](CREATING_GAMES.ru.md) · [Back to MetaBoard](../../README.md)

Official built-in games and community catalog games share the **exact same module contract** (`GameModule` + `ClientGamePlugin`).

- **Main repository (`deedtm/metaboard`)** holds only **official** games.
- **Community catalog ([`deedtm/metaboard-catalog`](https://github.com/deedtm/metaboard-catalog))** is a separate showcase repository storing approved game metadata, author info, bundle URLs, and pinned **SHA-256** checksums.
- Authors host their compiled `bundle.mjs` in their own repo (recommended at scale), so the catalog stays tiny even with thousands of games.

## Reference Examples (3 Complexity Levels)

Learn by reading real, playable games authored by `MetaBoard` in [`deedtm/metaboard-catalog`](https://github.com/deedtm/metaboard-catalog):

| Level | Game | Demonstrates |
| --- | --- | --- |
| **Beginner** | `connect-four` | Adaptive grid, full `1+1` round pacing, gravity drop & animation, win pulse, turn-entry threat cue, sound/haptic feedback, custom HUD |
| **Intermediate** | `corners` | `settingsSchema` + `modeRules`, `flipForSeat1`, BFS jump chains, goal-corner shading, custom HUD, cues, and **Chaos link** (`corners-surge` → Minesweeper / Reversi) |
| **Advanced** | `memory-duel` | 2–6 players, strict secret hiding in `projectState`, traps mode, full-round pacing, inline SVG card glyphs (zero emojis), streaks, and **2 Chaos links** (`memory-insight` → official games & `memory-echo-shift` → Connect Four / Corners) |

> **AI agent skill included:** This repository bundles [`.agents/skills/metaboard-add-game/SKILL.md`](../../.agents/skills/metaboard-add-game/SKILL.md) so AI coding assistants working inside a cloned `deedtm/metaboard` workspace automatically follow the catalog game contract, security rules, validation steps, and PR checklist.

## 1. Clone & Scaffold a New Game

Start by cloning `deedtm/metaboard` and building `@metaboard/core` so validation tools run full contract checks:

```bash
git clone https://github.com/deedtm/metaboard.git
cd metaboard
npm ci && npm run build:packages
npm run create-game my-game
```

Generates a folder matching official MetaBoard modules:
- `manifest.json` — id, version, `author` (`name`, `handle`, `url`), license, tags
- `game.ts` — pure headless `GameModule` logic (state, turns, secret projection, rules, actions)
- `ui.ts` — `ClientGamePlugin` icon, board rendering, HUD, and click handlers
- `index.ts` — default bundle export `{ module, ui, styles, interactions }`
- `game.test.ts` — starter unit test

## 2. Bundle to Single-File ESM

```bash
npx esbuild ./my-game/index.ts --bundle --format=esm --platform=neutral --target=es2022 --outfile=./my-game/bundle.mjs
```

## 3. Validate Security & Contract

```bash
npm run validate-game ./my-game/bundle.mjs
```

The validator prints the exact **SHA-256** checksum and verifies:
- Static security rules (blocks `fetch`, `WebSocket`, `XMLHttpRequest`, `eval`, `new Function`, cookies, storage APIs, redirects, Node fs/process APIs, dynamic `import()`)
- Runtime `validateGameModule()` smoke tests across `minPlayers` and `maxPlayers` (including spectator projection and invalid-action handling)
- Runtime `validateInteractionModule()` checks for every Chaos Mode link exported in `bundle.interactions`

## Quality & Pacing Guidelines

- **Recommended turn pacing (optional):** MetaBoard recommends finishing a full round (every seated player takes one turn before switching games, tracked via `turnsInRound`) so matches feel fair and readable. It is a recommendation rather than a strict requirement when a game's mechanics naturally call for another cadence.
- **Official-grade polish:** Include `switchCue`, action sounds (soft filtered WebAudio), `getTurnEntryCues` for important turn-start states, `getTurnDotStyle`, smooth CSS animations respecting `prefers-reduced-motion`, real nicknames from `ctx.players`, and zero OS emojis.
- **Icons & watermarks:** `iconSvg` must use pure inline SVG shapes (no `<text>`, `<script>`, `<style>`, or emojis). `watermarkSvg` must contain **only inner SVG primitives** for a `24×24` viewBox (no outer `<svg>` wrapper), using `currentColor`.
- **Chaos Mode interactions:** Community bundles may export `interactions: InteractionModule[]` alongside `module` and `ui`. Chaos links can target **both official games and other catalog games**. Always guard `!target.outcome`, never remove a critical piece or a player's last life, never leave a game with 0 legal moves, and include `banner.detailTitle`, `banner.detail`, and `detailDurationMs: 4200`.

## 4. Test Live in Browser Sandbox

1. Serve `bundle.mjs` locally with CORS enabled (e.g., `http://localhost:5174/bundle.mjs`).
2. Open MetaBoard → **Game catalog** → **Developers**.
3. Paste the URL and click **Load into Sandbox**.

Your local dev bundle immediately appears in Sandbox under **Community**. Once approved and published to `deedtm/metaboard-catalog`, games are available **everywhere — both in Online Lobbies and in Sandbox** (the official server verifies SHA-256 and security rules automatically, and joining guests auto-load the game).

## 5. Publish to the Community Catalog

1. Host `bundle.mjs` over HTTPS with CORS enabled (e.g., GitHub Releases or GitHub Pages).
2. Fork [`deedtm/metaboard-catalog`](https://github.com/deedtm/metaboard-catalog).
3. Add an entry to `index.json` (and bump `updatedAt` / `totalCount`). Example:

```json
{
  "id": "my-game",
  "version": "1.0.0",
  "name": { "ru": "Моя игра", "en": "My Game" },
  "description": { "ru": "Короткое описание", "en": "Short description" },
  "author": { "name": "Your Name", "handle": "your-handle", "url": "https://github.com/your-handle" },
  "tags": ["beginner", "grid"],
  "minPlayers": 2,
  "maxPlayers": 2,
  "surfaceKind": "grid",
  "accentColor": "#3b97d3",
  "iconSvg": "<svg viewBox=\"0 0 40 40\" xmlns=\"http://www.w3.org/2000/svg\">...</svg>",
  "bundleUrl": "https://you.github.io/my-game/bundle.mjs",
  "sha256": "<64-hex-from-validate-game>",
  "downloads": 0,
  "tier": "community",
  "publishedAt": "2026-12-30T15:00:00.000Z"
}
```

4. Open a Pull Request. Automated CI checks `schemaVersion: 1`, unique `id`, `author.name`, `bundleUrl`, exact `sha256`, static security rules, and `validateGameModule()`, then posts a pass/fail summary comment directly on your PR (`author.handle`, `iconSvg`, and `tags` are recommended for catalog filtering and display).

> **Verified author badge:** only maintainers may set `"verified": true` (reserved for the official `MetaBoard` author and trusted creators).

## 6. Promoting a Community Game to Official

Because both tiers use identical contracts:
1. Copy `game.ts` into `packages/core/src/games/<id>.ts` and register it in `packages/core/src/games/index.ts`.
2. Copy `ui.ts` (and any `styles` / `interactions`) into `apps/web/src/games/<id>Ui.ts` and register it in `apps/web/src/games/index.ts`.
3. Move `game.test.ts` into `tests/<id>.test.ts`, update its imports, and run `npm test`.
