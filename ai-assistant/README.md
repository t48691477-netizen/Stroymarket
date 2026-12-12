# ИИ-ассистент консультант для СтройМаг 41КМ (OpenAI / ChatGPT)

Полностью автономный модуль консультации по каталогу стройматериалов (**4 486 позиций, 143 категории**) со встроенным расчётом расхода материалов и готовым встраиваемым JS-виджетом для сайта `swift-horizon-fe48.htmlkin.ru` и его будущих версий.

## Что внутри папки `ai-assistant/`

- `src/server.ts` — автономный Express-сервер (порт `3100` по умолчанию)
- `src/router.ts` — Express-роутер (`/api/assistant/health`, `/api/assistant/chat`, `/assistant/widget.js`)
- `src/openaiAssistant.ts` — интеграция с OpenAI Chat Completions API (Tool Calling: поиск по прайсу, расчёт расхода, контакты)
- `src/catalog.ts` — парсер и быстрый поиск по базе товаров `data/stroymag41km_all_positions.txt`
- `src/widgetScript.ts` — встраиваемый Shadow-DOM виджет без внешних зависимостей (оформление под `#14181f` и `#e8890c`)
- `src/security.ts` — CORS allowlist, защита от флуда (rate limit), валидация запросов и очистка вывода

## Запуск на отдельном сервере (или в отдельной ветке репозитория)

1. Скопируйте папку `ai-assistant/` в отдельную ветку вашего репозитория.
2. Создайте файл `.env` на основе `.env.example` и укажите ваш ключ OpenAI:
   ```env
   PORT=3100
   OPENAI_API_KEY="sk-..."
   OPENAI_MODEL="gpt-4o-mini"
   OPENAI_BASE_URL="https://api.openai.com/v1"
   ALLOWED_ORIGINS="https://swift-horizon-fe48.htmlkin.ru,https://ваш-домен.ru"
   ```
3. Установите зависимости и запустите сервер:
   ```bash
   npm install
   npm start
   ```
   Или через Docker:
   ```bash
   docker build -t stroymag-assistant .
   docker run -d -p 3100:3100 --env-file .env stroymag-assistant
   ```

## Встраивание на сайт (`swift-horizon-fe48.htmlkin.ru` и любые будущие страницы)

Добавьте перед закрывающим тегом `</body>` одну строку:

```html
<script
  src="https://ваш-сервер-ассистента.ru/assistant/widget.js"
  data-api-base="https://ваш-сервер-ассистента.ru"
  data-title="Консультант СтройМаг 41КМ"
  data-phone="+7(916)366-94-42"
  defer
></script>
```

Если атрибут `data-api-base` не указан, виджет автоматически использует домен, с которого загружен `widget.js`.
