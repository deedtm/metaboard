# Локальная разработка

[English](DEVELOPMENT.md) | Русский · [Назад к MetaBoard](../../README.ru.md)

Требуется **Node.js 22+**.

## Структура репозитория

- `packages/core/` — логика игр без UI, связи режима «Хаос», расчёт общего поля и валидатор SDK (`validateGameModule`).
- `packages/proto/` — общие пакеты WebSocket, `LocalSandboxTransport` и `WebSocketTransport`.
- `apps/server/` — Node.js сервер WebSocket + HTTP (`/health`, `/lobbies`, опциональная раздача статики).
- `apps/web/` — веб-клиент / PWA на Vite + TypeScript (темы, RU/EN, UI-плагины игр, список лобби, каталог сообщества, перенос профиля по QR).
- `scripts/` — CLI-инструменты разработчика (`create-game.mjs`, `validate-game.mjs`).
- `tests/` — юнит- и интеграционные тесты на Vitest.

## Основные команды

```bash
npm install

# Проверка типов во всех пакетах
npm run typecheck

# Запуск всех тестов
npm test

# Полная сборка
npm run build

# WebSocket-бэкенд на :8080
npm run dev:server

# В другом терминале — фронтенд Vite на :5173
npm run dev

# Команды SDK для создания и проверки игр (build:packages нужен для проверки контракта)
npm run build:packages
npm run create-game my-game
npm run validate-game ./my-game/bundle.mjs
```

Подробная инструкция по написанию своих игр: **[Создание игр](CREATING_GAMES.ru.md)**.

При раздельном запуске укажи адрес `ws://localhost:8080` в настройках клиента (`⚙️`) либо используй **Песочницу** без бэкенда.
