# Хостинг и запуск сервера

[English](HOSTING.md) | Русский · [Назад к MetaBoard](../../README.ru.md)

MetaBoard поддерживает два варианта запуска из одной и той же кодовой базы.

## Вариант 1: GitHub Pages (фронтенд) + свой WebSocket-сервер

Подходит для бесплатного хостинга сайта на GitHub Pages и лёгкого игрового бэкенда на VPS.

### 1. Запуск WebSocket-сервера

Через Docker Compose:

```bash
git clone https://github.com/<your-user>/metaboard.git
cd metaboard
BIND_ADDR=127.0.0.1 SERVE_STATIC=false PORT=8080 docker compose up -d --build
```

Без Docker (Node.js 22+):

```bash
npm ci
npm run build:packages
npm run build --workspace=@metaboard/server
HOST=0.0.0.0 PORT=8080 SERVE_STATIC=false node apps/server/dist/index.js
```

### 2. Настройка HTTPS / WSS

Поскольку GitHub Pages открывается по HTTPS, браузеру обязательно нужен `wss://`.

**Caddy (автоматический HTTPS):**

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

Затем выпусти сертификат: `certbot --nginx -d metaboard.example.com`.

### 3. Включение GitHub Pages

1. Открой репозиторий → **Settings → Pages**.
2. В разделе **Source** выбери **GitHub Actions**.
3. В **Settings → Secrets and variables → Actions → Variables** создай:
   - `VITE_DEFAULT_SERVER_URL`: `wss://metaboard.example.com`
   - *(необязательно)* `VITE_CATALOG_URL`: `https://deedtm.github.io/metaboard-catalog/index.json`
4. Сделай push в `main` (или запусти **Actions → Deploy to GitHub Pages → Run workflow**).

## Вариант 2: Всё на одном сервере (фронтенд + бэкенд)

**Docker Compose:**

```bash
git clone https://github.com/<your-user>/metaboard.git
cd metaboard
docker compose up -d --build
# Откройте http://<ваш-сервер>:8080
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
# Откройте http://localhost:8080
```

Для PWA и `wss://` поставь перед контейнером Caddy или Nginx с TLS.

## Переменные окружения

| Переменная | По умолчанию | Назначение |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Интерфейс прослушивания Node.js |
| `PORT` | `8080` | Порт HTTP / WebSocket |
| `SERVE_STATIC` | `true` | `true` — раздавать `apps/web/dist`; `false` — только WebSocket и HTTP API |
| `BIND_ADDR` | `0.0.0.0` | Адрес привязки порта Docker (`127.0.0.1` за Nginx/Caddy) |
| `VITE_DEFAULT_SERVER_URL` | *(пусто)* | Адрес `wss://...`, вшиваемый в веб-сборку |
| `VITE_CATALOG_URL` | `https://deedtm.github.io/metaboard-catalog/index.json` | Ссылка на `index.json` или API каталога игр |

## HTTP-эндпоинты

- `GET /health` — возвращает `{ ok: true, rooms, games, interactions, version }` (`games` и `interactions` — массивы ID).
- `GET /lobbies` — возвращает `{ lobbies: [...] }` со списком открытых лобби (с CORS).
