import express from 'express';
import { getAssistantCatalog, searchAssistantCatalog } from './catalog.ts';
import {
  getOpenAIConfig,
  isOpenAIConfigured,
  runOpenAIAssistantChat,
} from './openaiAssistant.ts';
import {
  assistantCorsMiddleware,
  createAssistantRateLimiter,
  getAllowedOrigins,
  sanitizeHistory,
  sanitizePlainText,
} from './security.ts';
import type { AssistantHealthResponse } from './types.ts';
import { buildEmbeddableWidgetScript } from './widgetScript.ts';

export function createAssistantRouter() {
  const router = express.Router();
  const chatLimiter = createAssistantRateLimiter(25);

  router.use('/api/assistant', assistantCorsMiddleware);
  router.use('/assistant/widget.js', assistantCorsMiddleware);

  router.get('/api/assistant/health', (_req, res) => {
    const catalog = getAssistantCatalog();
    const { model } = getOpenAIConfig();
    const payload: AssistantHealthResponse = {
      ok: true,
      configured: isOpenAIConfigured(),
      model,
      catalogItems: catalog.products.length,
      categoriesCount: catalog.categories.length,
      allowedOriginsConfigured: getAllowedOrigins().length > 0,
    };
    res.json(payload);
  });

  // Read-only catalog search helper endpoint for diagnostics/integrations
  router.get('/api/assistant/search', (req, res) => {
    const q = typeof req.query.q === 'string' ? sanitizePlainText(req.query.q, 120) : '';
    const limit = Number.parseInt(String(req.query.limit || '6'), 10) || 6;
    const result = searchAssistantCatalog({ query: q, limit });
    res.json(result);
  });

  router.post('/api/assistant/chat', chatLimiter, async (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Некорректное тело запроса.' });
      return;
    }

    const message = sanitizePlainText(body.message, 1000);
    if (!message) {
      res.status(400).json({ error: 'Введите вопрос для консультанта.' });
      return;
    }

    const history = sanitizeHistory(body.history);
    const result = await runOpenAIAssistantChat({ message, history });

    if (!result.ok) {
      res.status(result.status).json({
        error: result.error,
        code: result.code,
      });
      return;
    }

    res.json(result.data);
  });

  router.get('/assistant/widget.js', (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(buildEmbeddableWidgetScript());
  });

  return router;
}
