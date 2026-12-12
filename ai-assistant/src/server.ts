import 'dotenv/config';
import express from 'express';
import { getAssistantCatalog } from './catalog.ts';
import { getOpenAIConfig, isOpenAIConfigured } from './openaiAssistant.ts';
import { createAssistantRouter } from './router.ts';

const PORT = Number.parseInt(process.env.PORT || '3100', 10) || 3100;

function startStandaloneAssistantServer() {
  const catalog = getAssistantCatalog();
  const { model } = getOpenAIConfig();
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));
  app.use(createAssistantRouter());

  app.get('/', (_req, res) => {
    const configured = isOpenAIConfigured();
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ИИ-ассистент СтройМаг 41КМ — OpenAI</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #14181f; color: #f6f7f9; margin: 0; padding: 40px 20px; }
    .wrap { max-width: 780px; margin: 0 auto; background: #1e242e; border: 1px solid #2e3644; border-radius: 16px; padding: 28px; }
    h1 { margin: 0 0 10px; font-size: 24px; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; background: ${configured ? '#065f46' : '#92400e'}; color: #fff; margin-bottom: 16px; }
    pre { background: #0f1218; padding: 14px; border-radius: 10px; overflow-x: auto; font-size: 13px; border: 1px solid #2e3644; color: #f7c06a; }
    p { color: #cbd5e1; line-height: 1.6; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="badge">${configured ? 'OpenAI подключён (' + model + ')' : 'Укажите OPENAI_API_KEY в .env'}</div>
    <h1>Автономный ИИ-консультант СтройМаг 41КМ</h1>
    <p>В каталоге загружено <strong>${catalog.products.length}</strong> позиций в <strong>${catalog.categories.length}</strong> категориях. Виджет уже активен в правом нижнем углу этой страницы.</p>
    <p>Код для вставки перед &lt;/body&gt; на сайт <strong>swift-horizon-fe48.htmlkin.ru</strong>:</p>
    <pre>&lt;script src="https://YOUR-SERVER-DOMAIN/assistant/widget.js" data-api-base="https://YOUR-SERVER-DOMAIN" defer&gt;&lt;/script&gt;</pre>
  </div>
  <script src="/assistant/widget.js" defer></script>
</body>
</html>`);
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[Stroymag-AI-Assistant] Running on http://0.0.0.0:${PORT} | items=${catalog.products.length} | openai=${isOpenAIConfigured() ? model : 'unconfigured'}`
    );
  });
}

startStandaloneAssistantServer();
