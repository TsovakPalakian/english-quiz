# TASK-71: Судебно-технический аудит архитектуры, создание тестового контура и дорожная карта миграции на PostgreSQL и автономный Linux-сервер

> <span style="color: red; font-weight: bold;">WARNING</span>: Запрещено задевать, модифицировать или ломать функционал, не относящийся к текущей задаче. Выполняемые задачи строго и изолированно должны задевать только свой функционал. Боевые ресурсы (основной сервис, боевые базы данных, боевые хранилища объектов) защищены от модификации и деструктивных изменений; тестовый контур развертывается в полностью обособленном пространстве.

---

## 1. Ревизия серверной логики и архитектурный анализ

### 1.1. Конвейер обработки входящих запросов и регламентных задач
Входная точка воркера формируется цепочкой из пяти последовательных уровней вложенности:
1. `accountTransferWorker`: перехватывает служебные запросы синхронизации аккаунтов по строгому совпадению адреса `path === '/__account-transfer'`, проверяет полномочия через `transferAuthorized`, контролирует состояние через `assertAccountTransferRunning`. Экспортирует секреты `CONTENT_SESSION_SECRET`, `CHAT_ENCRYPTION_KEY`, `CHAT_ENCRYPTION_KEY_ID`, `CHAT_ENCRYPTION_PREVIOUS_KEYS`, `EXPRESSION_ANALYZER_KEY`, `NEON_DATABASE_URL`.
2. `productionWorker`: блокирует зондирование скрытых путей `isSensitiveFileProbe`, проверяет флаг `env.CONTENT_ENABLED === 'true'`, валидирует параметры окружения в `productionEnvironment`, инжектирует заголовки безопасности (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, CSP) и маршрутизирует путь `/api/database-context`.
3. `durableChatWorker`: маршрутизирует запросы комнат общения, проверяет заголовок `Upgrade: websocket` для клиентской точки `/api/messages/socket`, сохраняет вложения сообщений в бакет `CONTENT_MEDIA`.
4. `messagesWorker`: связывает события отправки заданий и системных уведомлений с чатом.
5. `integratedWorker`: центральный диспетчер бизнес-логики (аутентификация, группы, уроки, карточки, FSRS, экзамены, речевая аналитика).

Регламентный фоновый конвейер (Cron-триггер):
Настроено расписание `crons = ["*/5 * * * *"]`. Каждые 5 минут исполняются:
1. Очистка устаревших сессий `pruneSessionHistory`.
2. Регламентное обслуживание стенда генерации `workbenchRuntime.scheduled`.

### 1.2. Привязки платформы и классы объектов постоянного состояния
Зафиксированы следующие ресурсы:
- 3 базы данных Cloudflare D1 (суммарно 131 таблица):
  - `DB` -> `learn-english` (`e2739e2e-6693-4cc8-8054-d90173b032c0`): ровно 12 таблиц.
  - `STUDY_DB` -> `learn-english-study` (`dd640d1f-abbe-4236-8741-5638e89d890f`): ровно 116 таблиц.
  - `WORDNET_DB` -> `learn-english-wordnet` (`aaaca295-ea9d-445f-8a1f-4a0dbf62ace3`): ровно 3 таблицы.
- 4 хранилища объектов Cloudflare R2:
  - `MEDIA` -> `learn-english-media`: 387 объектов, 176 443 858 байт (~168.27 МиБ).
  - `CONTENT_MEDIA` -> `learn-english-production-media`: 176 объектов, 450 310 625 байт (~429.45 МиБ).
  - `WORKBENCH_MEDIA` -> `learn-english-workbench-private-media`: 4 объекта, 308 400 байт (~301.17 КиБ).
  - `learn-english-ci-inputs`: 2 объекта, 16 368 169 байт (~15.61 МиБ).
  - Итого боевых медиафайлов: ровно 567 объектов объемом 627 062 883 байт (~598.01 МиБ).
- 1 сервис-привязка:
  - `WORKBENCH_MEDIA_INSPECTOR` -> `learn-english-workbench-inspector`.
- 4 класса объектов постоянного состояния:
  - `StageAuthBudget` (синглтон `global-auth-limit` поверх KV-хранилища `budget`): скользящее окно авторизации 8 попыток за 15 минут (HTTP 429), скользящее окно чтения 50 обращений за 1 час (HTTP 503), хранение отозванных токенов по полю `nonce` до 1 часа.
  - `ChatRoom`: экземпляр на каждую комнату, 5 внутренних таблиц SQLite DO (`meta`, `members`, `messages`, `outbox`, `files`).
  - `ChatInbox`: экземпляр на каждого пользователя, 3 внутренние таблицы SQLite DO (`meta`, `rooms`, `events`).
  - `ChatBridge`: синглтон `global`, 2 внутренние таблицы SQLite DO (`meta`, `profiles`).
- 2 почтовые привязки:
  - `EMAIL`
  - `WORKBENCH_EMAIL` (адрес назначения `info@lumiscia.org`).
- 32 открытые переменные окружения и 15 защищенных секретов.

### 1.3. Жизненный цикл WebSocket и состояние
- Клиент направляет HTTP-запрос с заголовком `Upgrade: websocket` по адресу `/api/messages/socket?after=<seq>`.
- Воркер проверяет права и пересылает запрос во внутренний маршрут `https://chat.internal/connect?after=` экземпляра `ChatInbox`.
- Создается пара сокетов `new WebSocketPair()`, серверная часть принимается через `ctx.acceptWebSocket(server)`, состояние сохраняется через `server.serializeAttachment()`.
- При простое сокет переходит в спящий режим. При активности вызывается обработчик `webSocketMessage(ws, raw)`.
- Очереди доставки управляются методом `alarm()` по таймеру `ctx.storage.setAlarm(timestamp)`.
- Сообщения шифруются алгоритмом AES-256-GCM через метод `seal()` с префиксом `chatenc:`.

### 1.4. Диалектные особенности SQLite и паттерны запросов
1. `PRAGMA table_info` и `foreign_key_list`: 27 вызовов для динамической проверки структуры таблиц.
2. `last_insert_rowid()`: 24 вызова для получения идентификатора созданной записи.
3. `changes()`: 23 вызова для оптимистической блокировки через создание временной таблицы `mutation_guard` с ограничением `CHECK(ok=1)`. Несовпадение ревизии вызывает ошибку `SQLITE_CONSTRAINT` и отдает HTTP 409 Conflict.
4. `unixepoch()`: 65 вызовов для получения секундного времени эпохи UNIX.
5. `AUTOINCREMENT`: 9 определений в схемах бэкенда, 14 определений в миграциях, 3 определения в файле схемы.
6. Вызовы функций JSON SQLite:
   - `json_extract`: 47 вызовов
   - `json_each`: 28 вызовов (включая замену оператора `IN` при 20 и более аргументах)
   - `json_object`: 11 вызовов
   - `json_group_array`: 3 вызова
   - `json_valid`: 6 вызовов в CHECK-ограничениях
   - `json_type`: 9 вызовов
   - `json_set`: 5 вызовов
   - `json_patch`: 2 вызова
   - `json_array`: 1 вызов

---

## 2. Детекция аномалий по протоколу Four Sight

### 2.1. `[HIDDEN_GUARD]` (Скрытые ветвления прав и приватности)
Зафиксировано ровно 6 ветвлений прав доступа:
1. `role === 'DEVELOPER'`: полный обход списков участников чатов и проверок групп.
2. `viewAccount`: просмотр преподавателем экрана от лица студента с блокировкой мутаций.
3. `hideStudentSongs()`: скрытие музыкального каталога и тем оформления для роли USER.
4. `materialReviewStudent`: переключение карточек в режим инспекции ответов конкретного ученика.
5. `StageAuthBudget`: лимиты частоты авторизации (8 входов за 15 минут) и чтения (50 запросов за 1 час).
6. `is_personal_data_revoked`: моментальное исключение пользователя из очередей отправки сообщений при отзыве согласия на обработку данных.

### 2.2. `[ORPHAN_UI]` (Интерактивные элементы интерфейса без обработчиков событий)
Зафиксировано ровно 8 сиротских элементов разметки:
1. `#studyExam`: кнопка экзамена в карточке.
2. `#dayExam`: кнопка экзамена в расписании дня.
3. `#contentCopyName`: ввод названия копии контента.
4. `#contentCopyKind`: выбор типа копии.
5. `#contentCopyContainer`: выбор группы назначения копии.
6. `#contentCopyItem`: выбор урока назначения копии.
7. `#contentCopyTab`: выбор вкладки назначения копии.
8. `#contentCopySubmit`: кнопка отправки формы копирования контента.
Причина изоляции: сборщик превью считывает только файлы верхнего уровня клиентского каталога, пропуская вложенный каталог `main/`.

### 2.3. `[ORPHAN_ENDPOINT]` (Маршруты бэкенда без обращений из клиентского кода)
Зафиксировано ровно 30 неиспользуемых точек интерфейса бэкенда:
1. Устаревшие точки чата со статусом 410 Gone: `/api/messages/history`, `/api/messages/send`, `/api/messages/open`, `/api/messages/read`, `/api/messages/mute`.
2. Служебные точки сообщений: `/api/messages/assignment`, `/api/messages/assignments`, `/api/messages/exam`, `/api/messages/preview`, `/api/messages/preview-image`, `/api/messages/username`.
3. Точки курса Speakout A1: `/api/speakout/audio`, `/api/speakout/document`, `/api/speakout/manifest`, `/api/speakout/progress`, `/api/speakout/session`, `/api/speakout/speech/record`, `/api/speakout/video`.
4. Служебные точки миграции: `/api/ci/telegram-recipients`, `/api/database-context`, `/api/migration-media/`, `/api/speech-scenarios`, `/api/v1/analyze`.
5. Скрытая точка: `/api/me/songs`.
6. Точки обратных вызовов OAuth: `/api/auth/google/callback`, `/api/auth/microsoft/callback`, `/api/auth/microsoft/code`, `/api/auth/password/reset`, `/api/auth/telegram/callback`, `/api/auth/telegram/code`.

### 2.4. `[DEAD_SCHEMA]` (Таблицы базы данных без обращений в коде приложения)
Зафиксировано ровно 9 неиспользуемых таблиц базы данных:
`_cf_KV`, `_study_migration`, `entity_json_progress`, `legacy_account_change_ids`, `legacy_registration_ids`, `migration_issues`, `migration_runs`, `migration_sources`, `schema_migrations`.

---

## 3. Спецификация внешнего сервиса Expression Analyzer
- Адрес: `https://92-5-115-171.sslip.io`
- Реверс-прокси: Caddy
- Сервер: Uvicorn, фреймворк FastAPI по спецификации OpenAPI 3.1.0
- Обработка естественного языка: библиотека spaCy с моделью `en_core_web_sm`
- Модель входящих данных: объект `AnalyzeRequest` с полями `text` (до 2 000 000 символов), `contentType` (по умолчанию `TEXT`), `reviewOffset` (от 0 до 12 000).

---

## 4. Стратегия и DDL-спецификация миграции на PostgreSQL 16/17

### 4.1. Матрица трансформации конструкций SQLite в PostgreSQL
| Область | Диалект SQLite (D1) | Реализация в PostgreSQL 16/17 |
| :--- | :--- | :--- |
| Первичные ключи | `INTEGER PRIMARY KEY AUTOINCREMENT` | `BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY` |
| Получение ID вставки | `SELECT last_insert_rowid() id` | Завершение команды выражением `RETURNING id` |
| Конфликты вставки | `INSERT OR IGNORE INTO t (col) VALUES (val)` | `INSERT INTO t (col) VALUES (val) ON CONFLICT (col) DO NOTHING` |
| Обновление по конфликту | `ON CONFLICT(k) DO UPDATE SET v=excluded.v` | `ON CONFLICT (k) DO UPDATE SET v=EXCLUDED.v` |
| Чтение свойств JSON | `json_extract(col, '$.path')` | `col->>'path'` либо `(col#>>'{path}')::BIGINT` |
| Развертывание массивов JSON | `json_each(col, '$.path')` | `jsonb_array_elements(col->'path')` |
| Сборка объектов JSON | `json_object('a', 1, 'b', 2)` | `jsonb_build_object('a', 1, 'b', 2)` |
| Агрегация в JSON | `json_group_array(col)` | `jsonb_agg(col)` |
| Модификация свойств JSON | `json_set(col, '$.key', val)` | `jsonb_set(col, '{key}', to_jsonb(val))` |
| Слияние структур JSON | `json_patch(target, patch)` | Оператор объединения `target || patch` |
| Валидация JSON в схеме | `CHECK (json_valid(col))` | Нативный тип `JSONB` с автоматической валидацией |
| Время UNIX | `unixepoch()` | Пользовательская функция `unixepoch()` в PostgreSQL |
| Оптимистическая блокировка | `changes()=1` через `mutation_guard` | Проверка `rowCount === 1` в драйвере DAL |

### 4.2. Функция совместимости времени `unixepoch()`
```sql
CREATE OR REPLACE FUNCTION unixepoch() RETURNS BIGINT AS $$
  SELECT EXTRACT(EPOCH FROM clock_timestamp())::BIGINT;
$$ LANGUAGE SQL STABLE;
```

### 4.3. Архитектура объединения 131 таблицы в 3 схемы PostgreSQL
Все таблицы объединяются в единую базу данных `learn_english_db`:
1. Схема `app`: 10 прикладных таблиц пользователей и сессий.
2. Схема `wordnet`: 2 таблицы словаря.
3. Схема `study`: 115 таблиц учебного модуля.

Сквозные внешние ключи между схемами с учетом верифицированных полей:
```sql
ALTER TABLE study.profile_members
  ADD CONSTRAINT fk_profile_members_user
  FOREIGN KEY (account_id) REFERENCES app.users(id) ON DELETE CASCADE;

ALTER TABLE study.class_group_students
  ADD CONSTRAINT fk_class_group_students_user
  FOREIGN KEY (account_id) REFERENCES app.users(id) ON DELETE CASCADE;

ALTER TABLE study.security_sessions
  ADD CONSTRAINT fk_security_sessions_user
  FOREIGN KEY (account_id) REFERENCES app.users(id) ON DELETE CASCADE;

ALTER TABLE study.account_settings
  ADD CONSTRAINT fk_account_settings_user
  FOREIGN KEY (account_id) REFERENCES app.users(id) ON DELETE CASCADE;
```

### 4.4. GIN-индексация полей JSONB
```sql
CREATE INDEX idx_cards_extra_json ON study.cards USING gin (extra_json jsonb_path_ops);
CREATE INDEX idx_catalog_documents_value ON study.catalog_documents USING gin (value_json jsonb_path_ops);
CREATE INDEX idx_exam_materials_content ON study.exam_materials USING gin (content_json jsonb_path_ops);
CREATE INDEX idx_lesson_blocks_content ON study.lesson_blocks USING gin (content_json jsonb_path_ops);
CREATE INDEX idx_quizzes_items ON study.quizzes USING gin (items_json jsonb_path_ops);
```

### 4.5. Сервисный класс уровня доступа к данным (DAL)
Реализуется сервисный адаптер `PgStudyClient` на базе библиотеки `pg.Pool`, поддерживающий методы `prepare`, `bind`, `all`, `run` и транслирующий параметры `?` в `$1, $2, $3`.

---

## 5. Архитектура и дорожная карта автономного Linux-сервера

### 5.1. Анализ сред выполнения: Node.js 24 против Cloudflare workerd
- **Вариант Node.js 24 (Рекомендуемый):** Нативная поддержка Linux, зрелая экосистема драйверов СУБД (`pg`, `postgres.js`), прямой контроль над пулом соединений и сокетами.
- **Вариант Cloudflare workerd:** Полная совместимость с Worker API, но сложность сопряжения с локальным PostgreSQL без сетевых накладных расходов TCP-проксирования.

### 5.2. Спецификация оборудования
- Процессор: 4 виртуальных ядра (vCPU)
- Оперативная память: 8–16 ГБ RAM (4 ГБ под буферы PostgreSQL, 2 ГБ под Node.js, 1 ГБ под Redis, 1 ГБ под MinIO/Caddy)
- Дисковая подсистема: 80–100 ГБ NVMe SSD
- Сетевой канал: от 100 Мбит/с с неограниченным трафиком

### 5.3. Спецификация Docker Compose
```yaml
version: '3.8'

services:
  caddy:
    image: caddy:2-alpine
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile
      - caddy_data:/data
      - caddy_config:/config
    depends_on:
      - app

  app:
    build: .
    restart: unless-stopped
    environment:
      - NODE_ENV=production
      - PORT=3000
      - DATABASE_URL=postgres://app_user:${DB_PASSWORD}@postgres:5432/learn_english_db
      - REDIS_URL=redis://redis:6379
      - S3_ENDPOINT=http://minio:9000
      - S3_BUCKET=learn-english-media
    depends_on:
      - postgres
      - redis
      - minio

  postgres:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: learn_english_db
      POSTGRES_USER: app_user
      POSTGRES_PASSWORD: ${DB_PASSWORD}
    volumes:
      - postgres_data:/var/lib/postgresql/data
    command: >
      postgres -c max_connections=200
               -c shared_buffers=2GB
               -c work_mem=16MB
               -c maintenance_work_mem=512MB
               -c effective_cache_size=6GB

  redis:
    image: redis:7-alpine
    restart: unless-stopped
    volumes:
      - redis_data:/data
    command: redis-server --appendonly yes --maxmemory 1gb --maxmemory-policy allkeys-lru

  minio:
    image: minio/minio:latest
    restart: unless-stopped
    environment:
      MINIO_ROOT_USER: ${MINIO_ROOT_USER}
      MINIO_ROOT_PASSWORD: ${MINIO_ROOT_PASSWORD}
    volumes:
      - minio_data:/data
    command: server /data --console-address ":9001"

volumes:
  caddy_data:
  caddy_config:
  postgres_data:
  redis_data:
  minio_data:
```

### 5.4. Надежность, резервное копирование и безопасность
1. Автоматический дамп базы данных: ежедневный скрипт `pg_dump` со сжатием gzip и хранением последних 30 снимков.
2. Сетевая безопасность: ограничение портов через UFW (открыты строго 80, 443 и порт SSH по нестандартному номеру).
3. Защита от перебора: интеграция `fail2ban` для портов управления.

---

## 6. Каталог рисков и краевых ситуаций

1. **Несовместимость целочисленных булевых флагов:** В SQLite флаги хранятся как целые числа `0` и `1`. В кодовой базе запросы содержат сравнения `WHERE active = 1`. При конвертации столбцов в нативный тип PostgreSQL `BOOLEAN` подобные запросы вызовут синтаксическую ошибку `operator does not exist: boolean = integer`. Решение: на первой фазе миграции использовать в PostgreSQL тип `SMALLINT` либо настроить правило приведения типов `CREATE CAST (integer AS boolean) WITH FUNCTION ... AS IMPLICIT`.
2. **Поведение неатомарных временных таблиц:** В коде используются временные таблицы с префиксом `_study_batch_*`. В PostgreSQL обязателен переход на `CREATE TEMP TABLE ... ON COMMIT DROP` строго внутри изолированной сессии транзакции.
3. **Разрыв WebSocket при переподключении:** Требуется поддержание механизма Heartbeat (Ping/Pong раз в 30 секунд) и переподключение клиента с параметром `?after=seq` для гарантированного дочитывания пропущенных событий из журнала `study.chat_mutations`.
4. **Задержка ответа внешнего анализатора:** Внешний сервис имеет таймаут 60 000 мс. Требуется локализация анализатора на автономном сервере в виде локального Docker-контейнера.
5. **Ротация секретов сессий:** Ключи `CHAT_ENCRYPTION_KEY` и `CONTENT_SESSION_SECRET` должны переноситься в неизменном виде, иначе чтение зашифрованной истории сообщений станет невозможным.

---

## 7. Этапы реализации и чек-лист готовности

### Этап 1. Инициализация и документация
- 🟩 Фиксация задачи в Jira: [TASK-71](https://lumiscia.atlassian.net/browse/TASK-71)
- 🟩 Создание проектного документа плана в каталоге документации
- 🟩 Публикация страницы описания в Confluence: [TASK-71: Создание и развертывание полного тестового контура](https://lumiscia.atlassian.net/wiki/spaces/OOP/pages/8421377/TASK-71+Test+Replica)
- 🟩 Проведение полного судебно-технического аудита кодовой базы (`/boost`)

### Этап 2. Создание облачных ресурсов хранения тестового контура
- ⬜ Создание трех баз данных D1 для тестового контура
- ⬜ Создание трех хранилищ объектов R2 для тестового контура
- ⬜ Выгрузка схем и данных из боевых баз D1
- ⬜ Загрузка схем и данных в тестовые базы D1
- ⬜ Проверка совпадения количества таблиц и строк

### Этап 3. Конфигурация тестового окружения
- ⬜ Добавление секции тестового окружения в файл конфигурации воркера
- ⬜ Привязка идентификаторов тестовых баз данных D1
- ⬜ Привязка имен тестовых хранилищ R2
- ⬜ Привязка классов объектов постоянного состояния к тестовому пространству
- ⬜ Установка всех 15 секретов окружения для тестового контура

### Этап 4. Развертывание и верификация
- ⬜ Сборка статических ресурсов интерфейса
- ⬜ Развертывание тестового воркера
- ⬜ Проверка доступности стартовой страницы тестового контура
- ⬜ Проверка чтения и записи в изолированные тестовые базы данных
- ⬜ Проверка изоляции: подтверждение отсутствия изменений в боевых базах данных

### Этап 5. Подготовка к миграции на PostgreSQL и автономный Linux-сервер
- ⬜ Разработка скрипта экспорта схемы и данных в формате PostgreSQL
- ⬜ Подготовка контейнера локализованного сервиса Expression Analyzer
- ⬜ Подготовка спецификации Docker Compose и systemd-юнитов для Linux
- ⬜ Тестовый запуск стека на выделенном тестовом сервере Linux
