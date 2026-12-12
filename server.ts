import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAssistantRouter } from './ai-assistant/src/router.ts';
import { getCatalog, queryProducts } from './server/catalog.ts';
import {
  claimFirstRunAdminPasscode,
  createRateLimiter,
  extractBearerToken,
  getAdminAuthStatus,
  getSecurityAuditLog,
  issueAdminSessionToken,
  recordSecurityEvent,
  requireAdminMiddleware,
  securityHeadersMiddleware,
  verifyAdminPasscode,
  verifyAdminSessionToken,
  verifyTelegramInitData,
  verifyWebhookSecretToken,
} from './server/security.ts';
import { createStoreOrder, listOrders, updateOrderStatus } from './server/store.ts';
import {
  clearSessionCart,
  enablePollingMode,
  enableWebhookMode,
  getBotConnectionStatus,
  getSessionCartSnapshot,
  getSimulatorHistory,
  getWebhookSecret,
  mutateSessionCartItem,
  normalizeSimSessionKey,
  notifyTelegramMiniAppOrder,
  processTelegramUpdate,
  simulateBotStep,
  startTelegramBotTransport,
  stopTelegramBotTransport,
} from './server/telegramBot.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function bootstrapServer() {
  const catalog = getCatalog();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware);
  app.use(express.json({ limit: '128kb' }));

  const generalApiLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 180,
    label: 'api',
  });
  const authLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 12,
    label: 'auth',
  });
  const orderLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 20,
    label: 'orders',
  });
  const simulatorLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 60,
    label: 'simulator',
  });

  app.use('/api', generalApiLimiter);
  app.use(createAssistantRouter());

  // ========================================================================
  // Telegram Bot & Mini App Catalog Routes
  // ========================================================================
  app.get('/api/health', (_req, res) => {
    const botStatus = getBotConnectionStatus();
    res.json({
      ok: true,
      catalogItems: catalog.products.length,
      categories: catalog.categories.length,
      botUsername: botStatus.botUsername || null,
      botMode: botStatus.mode,
      miniAppPubliclyReachable: botStatus.miniAppPubliclyReachable,
    });
  });

  app.get('/api/categories', (_req, res) => {
    res.json({
      categories: catalog.categories,
      totalItems: catalog.products.length,
    });
  });

  app.get('/api/products', (req, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const availability =
      req.query.availability === 'in_stock' || req.query.availability === 'on_order'
        ? req.query.availability
        : 'all';
    const sort =
      req.query.sort === 'price_asc' ||
      req.query.sort === 'price_desc' ||
      req.query.sort === 'name_asc'
        ? req.query.sort
        : 'default';
    const page = Number.parseInt(String(req.query.page || '1'), 10) || 1;
    const pageSize = Number.parseInt(String(req.query.pageSize || '24'), 10) || 24;

    const result = queryProducts({
      category,
      search,
      availability,
      sort,
      page,
      pageSize,
    });
    res.json(result);
  });

  // ========================================================================
  // Unified Cart Synchronization (Mini App <-> Bot Chat)
  // ========================================================================
  const resolveCartSessionKey = (
    body: Record<string, unknown> | undefined
  ): { ok: true; sessionKey: string } | { ok: false; status: number; error: string } => {
    const initData = typeof body?.telegramInitData === 'string' ? body.telegramInitData : '';
    if (initData) {
      const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
      const verified = verifyTelegramInitData(initData, botToken);
      if (!verified.valid || !verified.user?.id) {
        return {
          ok: false,
          status: 401,
          error: 'Ошибка проверки подписи Telegram Mini App.',
        };
      }
      return { ok: true, sessionKey: `tg:${verified.user.id}` };
    }

    const simId = typeof body?.sessionId === 'string' ? body.sessionId : 'default';
    return { ok: true, sessionKey: normalizeSimSessionKey(simId) };
  };

  app.post('/api/cart/read', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const resolved = resolveCartSessionKey(body);
    if (!resolved.ok) {
      res.status(resolved.status).json({ error: resolved.error });
      return;
    }
    res.json(getSessionCartSnapshot(resolved.sessionKey));
  });

  app.post('/api/cart/item', (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Некорректные данные корзины.' });
      return;
    }
    const resolved = resolveCartSessionKey(body);
    if (!resolved.ok) {
      res.status(resolved.status).json({ error: resolved.error });
      return;
    }

    const code = typeof body.code === 'string' ? body.code : '';
    const delta = typeof body.delta === 'number' ? body.delta : undefined;
    const quantity = typeof body.quantity === 'number' ? body.quantity : undefined;
    const via = body.via === 'chat' ? 'chat' : 'miniapp';

    const result = mutateSessionCartItem(resolved.sessionKey, code, { delta, quantity }, via);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result.cart);
  });

  app.post('/api/cart/clear', (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const resolved = resolveCartSessionKey(body);
    if (!resolved.ok) {
      res.status(resolved.status).json({ error: resolved.error });
      return;
    }
    res.json(clearSessionCart(resolved.sessionKey));
  });

  // Mini App Order Endpoint (with cryptographic HMAC-SHA256 initData verification)
  app.post('/api/orders', orderLimiter, async (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Некорректное тело запроса.' });
      return;
    }

    let source: 'telegram_webapp' | 'miniapp_preview' = 'miniapp_preview';
    let telegramUserId: number | undefined;
    let telegramUsername: string | undefined;
    let telegramVerified = false;

    const initData = typeof body.telegramInitData === 'string' ? body.telegramInitData : '';
    if (initData) {
      const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
      const verified = verifyTelegramInitData(initData, botToken);
      if (!verified.valid) {
        recordSecurityEvent(
          'telegram',
          'warning',
          `Отклонён заказ Mini App: не прошла проверка подписи initData (${verified.reason}).`
        );
        res.status(401).json({
          error: 'Ошибка проверки подписи Telegram Mini App. Перезапустите Mini App в боте.',
        });
        return;
      }
      source = 'telegram_webapp';
      telegramVerified = true;
      telegramUserId = verified.user?.id;
      telegramUsername = verified.user?.username;
    }

    const result = createStoreOrder({
      items: Array.isArray(body.items) ? (body.items as Array<{ code: string; quantity: number }>) : [],
      customerName: typeof body.customerName === 'string' ? body.customerName : '',
      phone: typeof body.phone === 'string' ? body.phone : '',
      deliveryMethod: body.deliveryMethod === 'delivery' ? 'delivery' : 'pickup',
      address: typeof body.address === 'string' ? body.address : '',
      comment: typeof body.comment === 'string' ? body.comment : '',
      source,
      telegramUserId,
      telegramUsername,
      telegramVerified,
    });

    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    // Clear the synced session cart (both Telegram chat & simulator session)
    if (telegramVerified && telegramUserId) {
      clearSessionCart(`tg:${telegramUserId}`);
      void notifyTelegramMiniAppOrder(result.order);
    } else if (typeof body.sessionId === 'string' && body.sessionId) {
      clearSessionCart(normalizeSimSessionKey(body.sessionId));
    }

    res.status(201).json({ order: result.order });
  });

  // ========================================================================
  // Interactive Bot Simulator & Telegram Webhook Endpoint
  // ========================================================================
  app.post('/api/bot/history', simulatorLimiter, (req, res) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId : 'default';
    res.json(getSimulatorHistory(sessionId));
  });

  app.post('/api/bot/simulate', simulatorLimiter, async (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Некорректные параметры симулятора.' });
      return;
    }

    const sessionId = typeof body.sessionId === 'string' ? body.sessionId : 'default';
    const text = typeof body.text === 'string' ? body.text : undefined;
    const callbackData = typeof body.callbackData === 'string' ? body.callbackData : undefined;

    if (!text && !callbackData) {
      res.status(400).json({ error: 'Укажите команду или кнопку.' });
      return;
    }

    const response = await simulateBotStep({ sessionId, text, callbackData });
    res.json(response);
  });

  app.post('/api/telegram/webhook', async (req, res) => {
    const expectedSecret = getWebhookSecret();
    const headerSecret = req.headers['x-telegram-bot-api-secret-token'];
    const headerStr = typeof headerSecret === 'string' ? headerSecret : undefined;

    if (!expectedSecret || !verifyWebhookSecretToken(headerStr, expectedSecret)) {
      recordSecurityEvent(
        'telegram',
        'warning',
        'Заблокирован запрос на Webhook с неверным или отсутствующим секретным заголовком.'
      );
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    res.status(200).json({ ok: true });
    try {
      await processTelegramUpdate(req.body);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      recordSecurityEvent('telegram', 'warning', `Ошибка обработки Webhook: ${msg}`);
    }
  });

  // ========================================================================
  // Protected Admin Authentication & Bot Console
  // ========================================================================
  app.get('/api/admin/status', (req, res) => {
    const token = extractBearerToken(req);
    const authenticated = verifyAdminSessionToken(token);
    res.json(getAdminAuthStatus(authenticated));
  });

  app.post('/api/admin/claim', authLimiter, (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const claimed = claimFirstRunAdminPasscode(passcode);
    if (!claimed.ok) {
      res.status(400).json({ error: claimed.error });
      return;
    }
    const session = issueAdminSessionToken();
    res.status(201).json({
      token: session.token,
      expiresAt: session.expiresAt,
      status: getAdminAuthStatus(true),
    });
  });

  app.post('/api/admin/login', authLimiter, (req, res) => {
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    if (!verifyAdminPasscode(passcode)) {
      recordSecurityEvent('auth', 'warning', 'Неудачная попытка входа в панель администратора.');
      res.status(401).json({ error: 'Неверный пароль администратора.' });
      return;
    }
    const session = issueAdminSessionToken();
    recordSecurityEvent('auth', 'info', 'Успешный вход администратора.');
    res.json({
      token: session.token,
      expiresAt: session.expiresAt,
      status: getAdminAuthStatus(true),
    });
  });

  app.get('/api/admin/dashboard', requireAdminMiddleware, (_req, res) => {
    res.json({
      bot: getBotConnectionStatus(),
      orders: listOrders(),
      audit: getSecurityAuditLog(),
    });
  });

  app.patch('/api/admin/orders/:id', requireAdminMiddleware, (req, res) => {
    const status = typeof req.body?.status === 'string' ? req.body.status : '';
    const updated = updateOrderStatus(req.params.id, status);
    if (!updated.ok) {
      res.status(400).json({ error: updated.error });
      return;
    }
    res.json({ order: updated.order });
  });

  app.post('/api/admin/bot/mode', requireAdminMiddleware, async (req, res) => {
    const mode = req.body?.mode;
    if (mode === 'webhook') {
      const result = await enableWebhookMode();
      res.status(result.ok ? 200 : 400).json({ ...result, bot: getBotConnectionStatus() });
      return;
    }
    if (mode === 'polling') {
      const result = await enablePollingMode();
      res.status(result.ok ? 200 : 400).json({ ...result, bot: getBotConnectionStatus() });
      return;
    }
    res.status(400).json({ error: 'Недопустимый режим бота.' });
  });

  // ========================================================================
  // Vite Dev Middleware or Production Static Serving
  // ========================================================================
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Stroymag41KM-Bot] Server listening on http://0.0.0.0:${PORT}`);
    void startTelegramBotTransport();
  });

  const shutdown = () => {
    stopTelegramBotTransport();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrapServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
