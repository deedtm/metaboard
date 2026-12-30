# MetaBoard

English | [Русский](README.ru.md)

> **Play online:** **[deedtm.github.io/metaboard](https://deedtm.github.io/metaboard/)**

An arcade web mashup of classic board and card games played on a single shared board. Each round switches to a game from your lobby pool while keeping every game's state live. Win the most games in the pool to win the match.

Play it as a single self-hosted server (frontend + WebSocket backend together) or split the static frontend onto **GitHub Pages** and connect it to a self-hosted WebSocket server. An offline **Sandbox** mode is built in so you can test or play locally without any server.

## Games (2–6 players)

- **Checkers** (`russian` / `english` — mandatory captures, multi-jump chains, flying or 1-step kings, pointer drag-and-drop)
- **Chess** (`standard` / `chess960` / `kingOfTheHill` — castling, en passant, promotion, check/checkmate, drag-and-drop)
- **Go 9×9** (`standard` territory scoring with configurable komi / `atari5` first to 5 captures — ko rule, passes, captures on intersections)
- **Minesweeper** (2–6P, `classic` / `lives3` / `mineHunt`, configurable mine count — safe first click, free flags, server-side mine hiding)
- **Durak** (2–6P, `podkidnoy` throw-in / `perevodnoy` transfer, `36` / `52` card deck, configurable bout limit, drag-and-drop cards, server-side hand hiding)
- **Reversi** (`classic` / `corners2` / `anti` — automatic pass on no moves, flip animations)
- **Battleship** (2–6P, `duel` / `arena` Hunt, optional manual fleet placement with drag & click-rotate, optional bonus shot on hit, server-side fleet hiding)

## Chaos Mode (Optional Cross-Game Links)

Enable individual cross-game links right in the lobby Match Settings. Each link shows a live floating toast explaining **specifically** what just happened (affected game, piece/cell/life, coordinate, and player nickname — without leaking hidden cards or ships):

- **Mine Shockwave**: hitting a mine blasts the nearest non-king piece in Chess or Checkers.
- **King's Blessing**: promoting in Checkers upgrades your furthest Chess pawn into a Knight.
- **Take Penalty**: taking cards in Durak costs a Chess pawn, checker, or 1 life in Minesweeper.
- **Stone Tribute**: capturing stones in Go forces your opponent to draw +1 card in Durak.
- **Combat Recon**: capturing in Chess flags a mine or safely reveals up to 2 cells in Minesweeper.
- **Torpedo Salvo**: sinking a ship flips the nearest enemy disc in Reversi or blasts a non-king piece in Chess or Checkers.
- **Reversi Radar**: flipping 3+ discs reveals safe water in Battleship or a safe cell in Minesweeper.

## Highlights

- **Strict two-level modularity**: each game module owns its rules, mode settings, descriptions, sounds, haptics, banners, and UI plugin.
- **Mode-specific Rules panel**: both the lobby Rules pane and the in-match **Match rules** drawer show only general rules plus rules for the currently selected modes and options.
- **Shared board display modes**: **Overlay** (most recent move on each cell wins) and **Phantom** (translucent background layers with adjustable opacity in Client Settings).
- **Dynamic base surface**: compatible board geometry is automatically computed from the selected pool.
- **Optional Pace Sync**: turns fast games into Best-of-K series so every game contributes fairly to the final score.
- **Light & Dark themes**, English & Russian UI, Markov-chain random nicknames, PWA support, and **local match config persistence** per device.

---

## Hosting & Deployment

MetaBoard supports two deployment topologies from the exact same codebase.

### Option 1: GitHub Pages (Frontend) + Self-Hosted WebSocket Backend

Best when you want free static hosting for the web app and a lightweight server only for real-time rooms.

#### 1. Deploy the WebSocket backend on your server

```bash
git clone https://github.com/<your-user>/metaboard.git
cd metaboard
SERVE_STATIC=false PORT=8080 docker compose up -d --build
```

Without Docker (Node.js 22+):

```bash
npm ci
npm run build:packages
npm run build --workspace=@metaboard/server
HOST=0.0.0.0 PORT=8080 SERVE_STATIC=false node apps/server/dist/index.js
```

#### 2. Add HTTPS / WSS in front of the server

GitHub Pages runs over HTTPS, so browsers require `wss://` (TLS WebSockets) for your backend.

**Caddy (easiest, automatic HTTPS):**

```caddyfile
metaboard.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

**Nginx + Certbot:**

```nginx
server {
    listen 80;
    server_name metaboard.example.com;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 3600s;
    }
}
```

Then issue a certificate with `certbot --nginx -d metaboard.example.com`.

#### 3. Enable GitHub Pages

1. Open your repository on GitHub → **Settings → Pages**.
2. Set **Source** to **GitHub Actions**.
3. *(Optional, recommended)* Go to **Settings → Secrets and variables → Actions → Variables** and create:
   - Name: `VITE_DEFAULT_SERVER_URL`
   - Value: `wss://metaboard.example.com`
   *(If omitted, users can still enter any server URL inside the client Settings gear modal, or play offline in Sandbox mode.)*
4. Push to `main` (or trigger **Actions → Deploy to GitHub Pages → Run workflow**).

### Option 2: All-in-One Single Server (Frontend + Backend)

Serve both the built web client and WebSocket server from a single container or process.

**Docker Compose:**

```bash
git clone https://github.com/<your-user>/metaboard.git
cd metaboard
docker compose up -d --build
# Open http://<your-server>:8080
```

**Docker:**

```bash
docker build -t metaboard .
docker run -d -p 8080:8080 --name metaboard --restart unless-stopped metaboard
```

**Node.js 22+:**

```bash
npm ci
npm run build
npm start
# Open http://localhost:8080
```

Put Caddy or Nginx in front with TLS as shown above to enable full PWA installation and `wss://` over your domain.

### Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Interface the Node.js server binds to |
| `PORT` | `8080` | HTTP / WebSocket listening port |
| `SERVE_STATIC` | `true` | `true` serves `apps/web/dist`; `false` runs WebSocket + `/health` only |
| `VITE_DEFAULT_SERVER_URL` | *(empty)* | Build-time default `wss://...` URL baked into the web bundle |

### Health Check

```bash
curl https://metaboard.example.com/health
```

Returns JSON with `ok: true`, active `rooms` count, registered `games`, `interactions`, and `version`.

---

## Local Development

Requires **Node.js 22+**.

```bash
npm install
npm run typecheck
npm test

# Start the WebSocket backend on :8080
npm run dev:server

# In another terminal, start the Vite dev server on :5173
npm run dev
```

When running the dev server separately, set the server address to `ws://localhost:8080` in the client Settings modal (gear icon), or use **Sandbox** mode without starting the backend.

## More Games

- **[SyncChess](https://deedtm.github.io/syncchess/)** ([repo](https://github.com/deedtm/syncchess)) — simultaneous-turn chess PWA where both players lock moves at the same time.

## License

MetaBoard is released under the [GNU General Public License v3.0 or later](LICENSE) (`GPL-3.0-or-later`).
