| № | Серьёзность | Где | Что нарушено | Пункт требования | Решение |
| --- | --- | --- | --- | --- | --- |
| 1 | high | `src/app/import-preview.ts:6-38`, `src/app/index.ts:54-59` | Общие типы предпросмотра (`PermissionField`, `PermissionChange`, `NamedChange`, `UserChange`, `ImportPreview`, `ImportState`) объявлены в слое приложения, хотя используются компонентом `ImportPreviewPanel`. Новые общие типы должны быть объявлены в `src/domain` и реэкспортированы через `src/app/index.ts`. | Архитектура, раздел «Где живут общие типы» | |

Итог: high: 1, medium: 0, low: 0.
