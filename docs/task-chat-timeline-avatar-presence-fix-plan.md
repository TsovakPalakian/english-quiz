# План комплексного исправления отображения чата

> [!WARNING]
> <span style="color: red; font-weight: bold;">WARNING / ВНИМАНИЕ: СТРОГАЯ ИЗОЛЯЦИЯ СКОУПА</span>
> Выполняемая задача строго и изолированно затрагивает исключительно 3 согласованных элемента:
> 1. Скрытие индикатора сети на аватарах сообщений в ленте (`.msg-sender-avatar`).
> 2. Отображение актуального статуса сети («Online» / время визита) в подзаголовке шапки личного чата вместо статичного текста.
> 3. Нейтральное состояние кнопки поиска в шапке (подсветка активна только при открытой строке поиска).
> Запрещено модифицировать или задевать смежный функционал: логику WebSocket-соединения, криптографию, отправку сообщений, систему биллинга, карточки FSRS, уроки и экзамены. Индикаторы онлайна в списке комнат (`.msg-room`), заголовке диалога (`#msgRoomAvatar`) и боковой панели (`.chat-rail`) сохраняются без изменений.

---

### Утвержденные скриншоты макета (Approved Screenshots)

#### Пункт 1 (Утвержден): Аватары реплик в ленте без индикаторов сети
* **Скриншот 1 (Sky)**: [task-chat-timeline-avatar-presence-screenshot-1-sky.png](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-chat-timeline-avatar-presence-screenshot-1-sky.png)
* **Скриншот 2 (Zoom)**: [task-chat-timeline-avatar-presence-zoom-sky.png](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-chat-timeline-avatar-presence-zoom-sky.png)
*Статус*: 🟩 Утверждено пользователем (`одо`).

#### Пункт 2 (Утвержден): Шапка диалога — статус «Online» в подзаголовке
* **Скриншот 3 (Sky)**: [task-chat-header-subtitle-screenshot-1-sky.png](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-chat-header-subtitle-screenshot-1-sky.png)
* **Скриншот 4 (Zoom)**: [task-chat-header-subtitle-zoom-sky.png](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-chat-header-subtitle-zoom-sky.png)
*Статус*: 🟩 Утверждено пользователем (`одо`).

#### Пункт 3 (Утвержден): Шаблон и стиль кнопки поиска в шапке (нейтральное состояние по умолчанию)
* **Скриншот 5 (Sky)**: [task-chat-search-toggle-screenshot-1-sky.png](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-chat-search-toggle-screenshot-1-sky.png)
* **Скриншот 6 (Zoom)**: [task-chat-search-toggle-zoom-sky.png](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-chat-search-toggle-zoom-sky.png)
*Статус*: 🟩 Утверждено пользователем (`одо`).

---

## 1. Контрольный список реализации

- 🟩 **Пункт 1**: Шаблон отображения аватаров сообщений в ленте (скрытие зеленых точек на репликах) — реализовано и проверено.
- 🟩 **Пункт 2**: Функция отображения статуса присутствия в подзаголовке шапки личного чата («Online» вместо «Private conversation») — реализовано и проверено.
- 🟩 **Пункт 3**: Шаблон и стиль кнопки поиска в шапке диалога (нейтральное состояние по умолчанию) — реализовано и проверено.
- 🟩 **Этап реализации**: Точечное применение CSS и JS правок выполнено строго в соответствии с утвержденными макетами.
- 🟩 **Этап верификации**: Сборка производственных ассетов через `npm run build:preview` и `node ops/build-learning-production-assets.mjs` завершилась с кодом 0; целевые тесты успешно пройдены (0 ошибок).
