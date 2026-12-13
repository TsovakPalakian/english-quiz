# План реализации: отдельный журнал несанкционированных запросов (`security_events`) и вкладка `Security`

> [!WARNING]
> **Ограничение области изменений:** строго запрещено изменять, ломать или удалять функциональность, не относящуюся к текущей задаче. Существующие правила фильтрации и записи в `bug_reports` (`src/bug-log.mjs`, `bugWatch`, `saveBug`), а также ответы `isSensitiveFileProbe` (`404 Not found.`) и `integratedWorker` (`403`, `401`, `501`) для клиентов должны оставаться без регрессий.

## Утверждённые макеты интерфейса

### Скриншот 1 — Вкладка `Security` в теме `sky` (`data-theme="sky"`)
![Скриншот 1 — Вкладка Security в теме sky](file:///Users/tsovakpalakian/.gemini/antigravity/brain/b0f45bb1-694c-4141-91ca-8f9b3ae4960c/security-tab-sky.png)

### Скриншот 2 — Проверка в тёмной теме `dark` (`data-theme="dark"`)
![Скриншот 2 — Проверка в тёмной теме dark](file:///Users/tsovakpalakian/.gemini/antigravity/brain/b0f45bb1-694c-4141-91ca-8f9b3ae4960c/security-tab-dark.png)

### Скриншот 3 — Проверка в светлой теме `sand` (`data-theme="sand"`)
![Скриншот 3 — Проверка в светлой теме sand](file:///Users/tsovakpalakian/.gemini/antigravity/brain/b0f45bb1-694c-4141-91ca-8f9b3ae4960c/security-tab-sand.png)

## Этапы реализации и чек-лист

1. 🟩 Оформить документ плана и чек-лист в `docs/security-events-log-plan.md`.
2. 🟩 Создать модуль `src/security-log.mjs` с таблицами `security_events` и `security_event_history`, классификацией (`probe`, `origin_block`, `role_denied`, `auth_denied`, `unknown_route`), агрегацией по сигнатуре, маскированием секретных заголовков и методами `recordSecurityEvent`, `listSecurityEvents`, `resolveSecurityEvent`.
3. 🟩 Подключить фиксацию событий в `src/learning-integrated-worker.mjs` и `src/learning-production-worker.mjs` (через `ctx.waitUntil` без задержки ответа) и добавить маршруты `GET /api/security-events` и `POST /api/security-events/resolve` строго для роли `DEVELOPER`.
4. 🟩 Добавить вкладку `Security` в `site/preview.html`, стили с использованием переменных темы (`--bg`, `--card`, `--ink`, `--mute`, `--line`, `--acc`) в `site/preview.css` и клиентскую логику в `client/24-bugs.js` в соответствии с утверждёнными скриншотами.
5. 🟩 Написать модульные тесты (`test/test-security-log.mjs`) и визуальный тест (`test/test-security-tab-visual.mjs`) в темах `sky`, `dark` и `sand`.
6. 🟩 Выполнить сборку (`npm run build:preview`) и прогнать целевые тесты (`node --test`).
