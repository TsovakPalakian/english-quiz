# План реализации: выделение названия созвездия в заголовке и скрытие полосы прокрутки списка

> [!WARNING]
> <span style="color: red; font-weight: bold;">WARNING / ВНИМАНИЕ</span>
> Запрещено задевать, модифицировать или ломать функционал, не относящийся к текущей задаче. Выполняемая задача строго и изолированно задевает исключительно заголовок модального окна гида и полосу прокрутки списка созвездий над горизонтом. Любые смежные модули, другие экраны, вычисления и кнопки остаются в неизменном виде.

---

## 1. Утвержденные визуальные макеты

### Скриншот 1: Устранение боковой полосы прокрутки (До и После)
![Скриншот 1: Устранение боковой полосы прокрутки](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-real-sky-scrollbar-comparison.png)
Файл: [task-real-sky-scrollbar-comparison.png](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-real-sky-scrollbar-comparison.png)

### Скриншот 2: Выделение созвездия в заголовке при статусе Visible
![Скриншот 2: Выделение созвездия в заголовке при статусе Visible](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-real-sky-header-visible.png)
Файл: [task-real-sky-header-visible.png](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-real-sky-header-visible.png)

### Скриншот 3: Выделение созвездия в заголовке при статусе Below Horizon
![Скриншот 3: Выделение созвездия в заголовке при статусе Below Horizon](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-real-sky-header-below.png)
Файл: [task-real-sky-header-below.png](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-real-sky-header-below.png)

### Скриншот 4: Список созвездий после прокрутки роликом мыши без полосы прокрутки
![Скриншот 4: Список созвездий после прокрутки роликом мыши без полосы прокрутки](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-real-sky-scrollbar-scrolled.png)
Файл: [task-real-sky-scrollbar-scrolled.png](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-real-sky-scrollbar-scrolled.png)

---

## 2. Поэтапный чеклист реализации

- 🟩 Этап 1: Добавление контейнера `sky-obs-target-name` в шаблон заголовка модального окна с классами `is-visible` и `is-below`
- 🟩 Этап 2: Добавление CSS-стилей для `sky-obs-target-name` и сокрытия полосы прокрутки в `visible-constellations-grid` и `sky-obs-dialog`
- 🟩 Этап 3: Сборка клиентского бандла и генерация продакшен-ассетов
- 🟩 Этап 4: Написание автоматизированных тестов для проверки заголовка и прокрутки роликом
- 🟩 Этап 5: Прогон целевых тестов и очистка временных файлов
