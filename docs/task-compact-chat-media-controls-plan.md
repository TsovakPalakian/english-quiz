# План реализации: Исправление медиа-элементов в компактном окне чата

<span style="color: red; font-weight: bold;">WARNING</span>: Запрещено задевать, модифицировать или ломать функционал, не относящийся к текущей задаче. Изменения строго и изолированно затронут исключительно компактное окно диалога (`#chatMiniWindow` / мелкий чат). Большой чат (`#messages`) и все остальные разделы приложения остаются полностью нетронутыми.

## 1. Описание проблемы

1. **Отсутствие стрелочки на кнопке запуска аудиозаписи**:
   - В `production/chat/00-core.js` функция `icons()` сканирует только `section` (`#messages`) и элементы с классами `.chat-context,.chat-dialog`.
   - Контейнер `#chatMiniWindow` не входит в это поддерево, поэтому теги `<i data-chat-icon="..."></i>` внутри карточки аудиозаписи (`.chat-mini-audio-play`) не заменялись векторными пиктограммами Lucide.
   - В результате кнопка воспроизведения отображалась сплошным кругом без стрелочки Play.

2. **Черный круг вместо предварительного просмотра круглого видеосообщения**:
   - В `production/chat/90-settings.js` создавался холст `canvas.chat-mini-video-cover`.
   - В `production/chat.css` для `.chat-mini-video-cover` отсутствовало правило `position: absolute; inset: 0`. Из-за нормального потока блочной модели холст выталкивался вниз за пределы круглого контейнера с `overflow: hidden`.
   - При обнаружении кадра добавлялся класс `.has-video-frame`, который скрывал видео (`opacity: 0`), оставляя черный фоновый цвет контейнера.
   - В функции `watchMiniRoundVideos` отсутствовало считывание готового постера из карты `videoPosters`.

3. **Отсутствие кнопки запуска на круглом видеосообщении**:
   - В разметке `production/chat/90-settings.js` присутствовала только верхняя кнопка звука `[data-mini-round-sound]`.
   - Отсутствовала центрированная кнопка запуска `[data-mini-round-play]` и возможность переключения воспроизведения/паузы по клику.

---

## 2. Утвержденные макеты интерфейса

### Скриншот 1 (Тема Sky)
![Скриншот 1](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-media-controls-preview-sky.png)

### Скриншот 2 (Тема Dark)
![Скриншот 2](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-media-controls-preview-dark.png)

### Скриншот 3 (Тема Sand)
![Скриншот 3](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-media-controls-preview-sand.png)

---

## 3. Чек-лист реализации

- 🟩 Создание документа плана и фиксация утвержденных макетов
- 🟩 Добавление изолированных стилей для предварительного просмотра и кнопки запуска в `production/chat.css`
- 🟩 Обновление логики компактного чата в `production/chat/90-settings.js` (поддержка Lucide-иконок для `#chatMiniWindow`, позиционирование холста, постер, кнопка запуска)
- 🟩 Пересборка бандлов через `npm run build:preview` и генерация ассетов `ops/build-learning-production-assets.mjs`
- 🟩 Разработка модульных и визуальных тестов в `test/test-chat-mini-media-controls.mjs` и `test/test-chat-mini-media-controls-visual.mjs`
- 🟩 Финальная валидация тестов, сборки и чистоты рабочей области
