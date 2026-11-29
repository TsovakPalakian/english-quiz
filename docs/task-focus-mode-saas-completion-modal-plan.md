# План реализации модального окна завершения Focus Mode в стиле SaaS

> [!WARNING]
> <span style="color: red; font-weight: bold;">WARNING / ВНИМАНИЕ: СТРОГАЯ ИЗОЛЯЦИЯ СКОУПА</span>
> Выполняемая задача строго и изолированно затрагивает исключительно модальное окно завершения тренировки Focus Mode (`showFocusCompletionModal` / `closeFocusCompletionModal`) и сопутствующие SaaS-стили модального окна (`.focus-completion-overlay`, `.saas-completion-modal`).
> Запрещено модифицировать или нарушать смежный функционал: логику формирования вопросов, расчет адаптивной коррекции, FSRS-карточки, WebSocket и криптографию чата, систему уроков и экзаменов. Общедоступные контракты функций плеера сохраняются в полном объеме.

---

### Утвержденные скриншоты макета (Approved Screenshots)

#### Скриншот 1: Тема Sky — чистое модальное окно завершения в стиле SaaS
![Скриншот 1: Тема Sky](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-focus-completion-modal-screenshot-1-sky.png)
*Скриншот 1. Отображение модального окна результатов в светлой теме оформления Sky.*

#### Скриншот 2: Тема Dark — проверка контрастности в тёмной теме
![Скриншот 2: Тема Dark](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-focus-completion-modal-screenshot-2-dark.png)
*Скриншот 2. Проверка отображения модального окна, карточек метрик и бейджа в теме Dark.*

#### Скриншот 3: Тема Sand — проверка в альтернативной светлой теме
![Скриншот 3: Тема Sand](file:///Users/tsovakpalakian/PycharmProjects/english-quiz/docs/task-focus-completion-modal-screenshot-3-sand.png)
*Скриншот 3. Проверка адаптации цветов и контрастности в альтернативной теме Sand.*

---

## 1. Точная формулировка задачи (Problem Statement)

1. **Текущий дефект**: По окончании вопросов в `focusNextQuestion` вызывается стандартный `alert(...)`, транслирующийся в примитивный текстовый блок оповещения с неформатированным текстом (`Focus Mode Completed! Score: 2 / 2 (100%) Status: Passed (≥ 90%)`), грубой левой рамкой и угловатой кнопкой закрытия.
2. **Изолированное решение**:
   - Реализовать функцию `showFocusCompletionModal(params)` и `closeFocusCompletionModal()`, выводящую диалоговое окно в эстетике SaaS с карточкой, бейджем результата, раздельными карточками для счёта и процента точности, шкалой прогресса и кнопкой «Continue».
   - Добавить семантические стили модального окна с использованием CSS-переменных темы (`--card`, `--ink`, `--mute`, `--line`, `--acc`, `--ok`, `--ok-s`, `--bad`, `--bad-s`) в `site/preview.css`.
   - Заменить вызов `alert(...)` в `focusNextQuestion` на `showFocusCompletionModal(...)`.
   - Написать модульные и визуальные тесты на проверку расчёта порогов и корректности рендеринга окна.

---

## 2. Контрольный список реализации (Implementation Checklist)

- 🟩 **Этап 1**: Создание документации и фиксация макетов в `docs/`
- 🟩 **Этап 2**: Добавление CSS-стилей для `.focus-completion-overlay` и `.saas-completion-modal` в `site/preview.css`
- 🟩 **Этап 3**: Реализация функций `showFocusCompletionModal` и `closeFocusCompletionModal` в `client/52c-focus-player.js` и замена `alert`
- 🟩 **Этап 4**: Сборка производственных ассетов через `npm run build:preview` и `node ops/build-learning-production-assets.mjs`
- 🟩 **Этап 5**: Написание модульных и визуальных тестов (`test/test-focus-completion-modal.mjs` и `test/test-focus-completion-modal-visual.mjs`)
- 🟩 **Этап 6**: Полная проверка прохождения целевых тестов и чистота рабочей директории
