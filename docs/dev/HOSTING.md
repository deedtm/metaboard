# Hosting & Deployment

English | [Русский](HOSTING.ru.md) · [Back to MetaBoard](../../README.md)

MetaBoard supports two deployment topologies from the exact same codebase.

## Option 1: GitHub Pages (Frontend) + Self-Hosted WebSocket Backend

Best when you want free static hosting for the web app and a lightweight server only for real-time rooms.

### 1. Start the WebSocket backend

With Docker Compose:

```bash
git clone https://github.com/<your-user>/metaboard.git
cd metaboard
BIND_ADDR=127.0.0.1 SERVE_STATIC=false PORT=8080 docker compose up -d --build
```

Without Docker (Node.js 22+):

```bash
npm ci
npm run build:packages
npm run build --workspace=@metaboard/server
HOST=0.0.0.0 PORT=8080 SERVE_STATIC=false node apps/server/dist/index.js
```

### 2. Enable HTTPS / WSS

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

### 3. Enable GitHub Pages

1. Open your repository on GitHub → **Settings → Pages**.
2. Set **Source** to **GitHub Actions**.
3. Go to **Settings → Secrets and variables → Actions → Variables** and create:
   - `VITE_DEFAULT_SERVER_URL`: `wss://metaboard.example.com`
   - *(Optional)* `VITE_CATALOG_URL`: `https://deedtm.github.io/metaboard-catalog/index.json`
4. Push to `main` (or trigger **Actions → Deploy to GitHub Pages → Run workflow**).

## Option 2: All-in-One Single Server (Frontend + Backend)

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

Put Caddy or Nginx in front with TLS for PWA installation and `wss://`.

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Interface the Node.js server binds to |
| `PORT` | `8080` | HTTP / WebSocket listening port |
| `SERVE_STATIC` | `true` | `true` serves `apps/web/dist`; `false` runs WebSocket + HTTP API only |
| `BIND_ADDR` | `0.0.0.0` | Docker host bind address (use `127.0.0.1` behind Nginx/Caddy) |
| `VITE_DEFAULT_SERVER_URL` | *(empty)* | Build-time default `wss://...` URL baked into the web bundle |
| `VITE_CATALOG_URL` | `https://deedtm.github.io/metaboard-catalog/index.json` | Build-time URL to a community catalog `index.json` or search API |

## HTTP Endpoints

- `GET /health` — returns `{ ok: true, rooms, games, interactions, version }` (`games` and `interactions` are arrays of registered IDs).
- `GET /lobbies` — returns `{ lobbies: [...] }` containing open public rooms currently in the lobby phase (CORS enabled).
