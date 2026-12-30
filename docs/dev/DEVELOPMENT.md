# Local Development

English | [Русский](DEVELOPMENT.ru.md) · [Back to MetaBoard](../../README.md)

Requires **Node.js 22+**.

## Repository Layout

- `packages/core/` — headless game modules, cross-game Chaos interactions, surface resolver, and unified SDK validator (`validateGameModule`).
- `packages/proto/` — shared WebSocket packet contracts, `LocalSandboxTransport`, and `WebSocketTransport`.
- `apps/server/` — unified Node.js WebSocket + HTTP server (`/health`, `/lobbies`, optional static serving).
- `apps/web/` — Vite + TypeScript arcade web client / PWA (themes, i18n, game UI plugins, lobby browser, community catalog, QR profile transfer).
- `scripts/` — developer CLI (`create-game.mjs`, `validate-game.mjs`).
- `tests/` — Vitest unit and integration test suites.

## Common Commands

```bash
npm install

# Type-check all workspaces
npm run typecheck

# Run all tests
npm test

# Build everything
npm run build

# Start WebSocket backend on :8080
npm run dev:server

# In another terminal, start Vite dev server on :5173
npm run dev

# Developer game SDK commands (run build:packages first for runtime contract checks)
npm run build:packages
npm run create-game my-game
npm run validate-game ./my-game/bundle.mjs
```

For full module authoring instructions, see **[Creating Games](CREATING_GAMES.md)**.

When running frontend and backend separately, open **Settings (`⚙️`)** in MetaBoard and set the server address to `ws://localhost:8080`, or use **Sandbox** without a backend.
