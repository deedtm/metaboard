# Создание игр для MetaBoard

[English](CREATING_GAMES.md) | Русский · [Назад к MetaBoard](../../README.ru.md)

Официальные и пользовательские игры используют **один и тот же формат модуля** (`GameModule` + `ClientGamePlugin`).

- **Основной репозиторий (`deedtm/metaboard`)** хранит только **официальные** игры.
- **Каталог сообщества ([`deedtm/metaboard-catalog`](https://github.com/deedtm/metaboard-catalog))** — отдельный репозиторий-витрина с метаданными, авторами, ссылками на бандлы и зафиксированными контрольными суммами **SHA-256**.
- Авторы хостят собранный `bundle.mjs` у себя (так каталог не раздувается даже при большом числе игр).

## Готовые примеры (3 уровня сложности)

Посмотри рабочие игры под официальным автором `MetaBoard` в [`deedtm/metaboard-catalog`](https://github.com/deedtm/metaboard-catalog):

| Уровень | Игра | Что показывает |
| --- | --- | --- |
| **Простая** | `connect-four` | Минимальная игра на сетке, падение фишек, проверка 4 в ряд, иконка и водяной знак |
| **Средняя** | `corners` | `settingsSchema` + `modeRules`, `flipForSeat1`, цепочки прыжков BFS, свой HUD, `getSummaryBadge`, звуки и вибрация |
| **Сложная** | `memory-duel` | 2–6 игроков, строгое сокрытие карточек в `projectState`, режим с ловушками, доп. ход, счётчик игроков, префиксированные стили и плавные переходы |

> **Скилл для ИИ-агентов в комплекте:** В репозитории лежит [`.agents/skills/metaboard-add-game/SKILL.md`](../../.agents/skills/metaboard-add-game/SKILL.md) — если разрабатывать игру с ИИ-ассистентом прямо внутри склонированного `deedtm/metaboard`, он автоматически следует контракту каталога, правилам безопасности, проверкам и чеклисту PR.

## 1. Склонируй репозиторий и создай заготовку

Начни с клона `deedtm/metaboard` и сборки `@metaboard/core`, чтобы валидатор прогонял полную проверку контракта:

```bash
git clone https://github.com/deedtm/metaboard.git
cd metaboard
npm ci && npm run build:packages
npm run create-game my-game
```

Команда создаёт папку с той же структурой, что и встроенные игры:
- `manifest.json` — id, версия, `author` (`name`, `handle`, `url`), лицензия, теги
- `game.ts` — чистая логика игры (`GameModule`: состояние, ходы, проекция секретов, правила)
- `ui.ts` — интерфейс (`ClientGamePlugin`: иконка, отрисовка, HUD, клики)
- `index.ts` — экспорт по умолчанию `{ module, ui, styles, interactions }`
- `game.test.ts` — шаблон юнит-теста

## 2. Собери один файл `.mjs`

```bash
npx esbuild ./my-game/index.ts --bundle --format=esm --platform=neutral --target=es2022 --outfile=./my-game/bundle.mjs
```

## 3. Проверь безопасность и контракт

```bash
npm run validate-game ./my-game/bundle.mjs
```

Скрипт выведет точный **SHA-256** и проверит:
- Запрещённые вызовы (`fetch`, `WebSocket`, `XMLHttpRequest`, `eval`, `new Function`, cookies, `localStorage`/`sessionStorage`, редиректы, Node API, динамический `import()`)
- Прогон `validateGameModule()` для `minPlayers` и `maxPlayers` (включая проекцию для зрителя и реакцию на невалидный ход)

## 4. Протестируй в браузере (Песочница)

1. Раздай `bundle.mjs` локально с CORS (например, `http://localhost:5174/bundle.mjs`).
2. Открой MetaBoard → **Каталог игр** → **Разработчикам**.
3. Вставь ссылку и нажми **Загрузить в песочницу**.

Игра сразу появится в песочнице в секции **Пользовательские**.

## 5. Отправь в каталог сообщества

1. Опубликуй `bundle.mjs` по HTTPS с разрешённым CORS (например, GitHub Releases или GitHub Pages).
2. Сделай форк [`deedtm/metaboard-catalog`](https://github.com/deedtm/metaboard-catalog).
3. Добавь запись в `index.json` (и обнови `updatedAt` / `totalCount`). Пример:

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
  "sha256": "<64-hex-из-validate-game>",
  "downloads": 0,
  "tier": "community",
  "publishedAt": "2026-12-30T15:00:00.000Z"
}
```

4. Открой Pull Request — автоматика проверит `schemaVersion: 1`, уникальность `id`, `author.name`, `bundleUrl`, точный `sha256`, аудит безопасности и `validateGameModule()`, после чего оставит отчёт в комментариях (`author.handle`, `iconSvg` и `tags` рекомендуются для фильтрации и красивого отображения).

> Значок `"verified": true` ставит только мейнтейнер (для официального автора `MetaBoard` и проверенных разработчиков).

## 6. Перевод игры в официальные

Поскольку оба уровня используют одинаковый контракт:
1. Перенеси `game.ts` в `packages/core/src/games/<id>.ts` и зарегистрируй в `packages/core/src/games/index.ts`.
2. Перенеси `ui.ts` (и при наличии `styles` / `interactions`) в `apps/web/src/games/<id>Ui.ts` и зарегистрируй в `apps/web/src/games/index.ts`.
3. Перенеси `game.test.ts` в `tests/<id>.test.ts`, поправь импорты и запусти `npm test`.
