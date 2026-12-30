# MetaBoard Community Games Guide

Official games and community games share the **exact same module contract** (`GameModule` + `ClientGamePlugin`). That means:
- Developers learn one architecture by looking at existing games.
- Any approved community game can later be promoted to **Official** with minimal changes.
- The main `metaboard` repository stays clean and official-only; community games live in a separate catalog repository.

## 1. Scaffold a New Game

```bash
npm run create-game my-game
```

This creates a ready-to-edit folder matching MetaBoard's official module layout:
- `manifest.json` — id, version, author, license, tags
- `game.ts` — pure headless `GameModule` logic (state, turn tracking, projection, actions, rules)
- `ui.ts` — `ClientGamePlugin` icon, board piece renderer, and click handlers
- `index.ts` — default bundle export `{ module, ui, styles, interactions }`
- `game.test.ts` — unit test starter

## 2. Validate Security & Contract

```bash
npm run validate-game ./my-game
```

Or validate a compiled single-file ESM bundle (also prints its `SHA-256` hash):

```bash
npm run validate-game ./my-game/bundle.mjs
```

The validator checks:
- Static security rules (blocks network access, `eval`, cookies, storage APIs, redirects, Node fs/process APIs)
- `manifest.json` schema
- Runtime `validateGameModule()` contract checks across `minPlayers` and `maxPlayers` (including spectator projection and invalid-action handling)

## 3. Test in Browser (Sandbox)

1. Serve your compiled `.mjs` bundle locally (e.g. `http://localhost:5174/bundle.mjs` with CORS enabled).
2. Open MetaBoard → **Game catalog** → **Developers**.
3. Paste the bundle URL and click **Load into Sandbox**.

Your game is immediately available in Sandbox under the **Community** section.

## 4. Publishing to a Separate Catalog Repo

Use the ready-to-use template in `catalog-template/`:
- `index.json` — static catalog index (`schemaVersion: 1`)
- `.github/workflows/review-submission.yml` — automatic PR validator that checks SHA-256 integrity, security rules, and the runtime contract, then posts a pass/fail summary comment on the PR.

Once hosted, point MetaBoard to it using the `VITE_CATALOG_URL` repository variable (for GitHub Pages builds) or in-app under **Game catalog → Developers**.

## 5. Promoting a Community Game to Official

Because both tiers use identical `GameModule` + `ClientGamePlugin` contracts:
1. Copy `game.ts` into `packages/core/src/games/<id>.ts` and register it in `packages/core/src/games/index.ts`.
2. Copy `ui.ts` into `apps/web/src/games/<id>Ui.ts` and register it in `apps/web/src/games/index.ts`.
3. Add a unit test file in `tests/<id>.test.ts` and run `npm test`.
