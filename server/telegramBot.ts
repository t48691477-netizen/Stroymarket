import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  BotConnectionStatus,
  BotInlineButton,
  BotMessagePayload,
  BotSimulateResponse,
  CartItem,
  CartItemSource,
  OrderDeliveryMethod,
  OrderSource,
  OrderStatus,
  Product,
  ServerCartResponse,
  StoreOrder,
} from '../shared/types.ts';
import { getCatalog, TARGET_CATEGORIES } from './catalog.ts';
import { isValidSkuCode, recordSecurityEvent, sanitizeText } from './security.ts';
import { listOrdersByTelegramUser } from './store.ts';

interface BotSession {
  cart: Map<string, number>;
  cartSources: Map<string, CartItemSource>;
  deliveryMethod: OrderDeliveryMethod;
  customerName: string;
  phone: string;
  lastSeenAt: number;
  simHistory: BotMessagePayload[];
  lastHitTimestamps: number[];
}

const tgSessions = new Map<string, BotSession>();
const simSessions = new Map<string, BotSession>();
const MAX_SESSIONS = 1000;

const DATA_DIR = path.resolve(process.cwd(), '.data');
const SESSIONS_FILE = path.resolve(DATA_DIR, 'sessions.json');
let sessionsLoaded = false;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

interface SerializedSession {
  cart: Array<[string, number]>;
  cartSources: Array<[string, CartItemSource]>;
  deliveryMethod: OrderDeliveryMethod;
  customerName: string;
  phone: string;
  lastSeenAt: number;
  simHistory: BotMessagePayload[];
}

function serializePool(pool: Map<string, BotSession>): Record<string, SerializedSession> {
  const out: Record<string, SerializedSession> = {};
  for (const [k, s] of pool.entries()) {
    out[k] = {
      cart: Array.from(s.cart.entries()),
      cartSources: Array.from(s.cartSources.entries()),
      deliveryMethod: s.deliveryMethod,
      customerName: s.customerName,
      phone: s.phone,
      lastSeenAt: s.lastSeenAt,
      simHistory: s.simHistory.slice(-24),
    };
  }
  return out;
}

function hydratePool(
  raw: Record<string, Partial<SerializedSession>> | undefined,
  target: Map<string, BotSession>
): void {
  if (!raw || typeof raw !== 'object') return;
  for (const [key, item] of Object.entries(raw)) {
    if (!item || typeof item !== 'object') continue;
    const cart = new Map<string, number>();
    if (Array.isArray(item.cart)) {
      for (const entry of item.cart) {
        if (
          Array.isArray(entry) &&
          typeof entry[0] === 'string' &&
          typeof entry[1] === 'number' &&
          entry[1] > 0
        ) {
          cart.set(entry[0], Math.min(Math.trunc(entry[1]), 500));
        }
      }
    }
    const cartSources = new Map<string, CartItemSource>();
    if (Array.isArray(item.cartSources)) {
      for (const entry of item.cartSources) {
        if (
          Array.isArray(entry) &&
          typeof entry[0] === 'string' &&
          (entry[1] === 'miniapp' || entry[1] === 'chat' || entry[1] === 'both')
        ) {
          cartSources.set(entry[0], entry[1]);
        }
      }
    }
    target.set(key, {
      cart,
      cartSources,
      deliveryMethod: item.deliveryMethod === 'delivery' ? 'delivery' : 'pickup',
      customerName: typeof item.customerName === 'string' ? item.customerName : '',
      phone: typeof item.phone === 'string' ? item.phone : '',
      lastSeenAt: typeof item.lastSeenAt === 'number' ? item.lastSeenAt : Date.now(),
      simHistory: Array.isArray(item.simHistory) ? item.simHistory.slice(-24) : [],
      lastHitTimestamps: [],
    });
  }
}

function ensureSessionsLoaded(): void {
  if (sessionsLoaded) return;
  sessionsLoaded = true;
  try {
    if (!fs.existsSync(SESSIONS_FILE)) return;
    const parsed = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8')) as {
      tg?: Record<string, Partial<SerializedSession>>;
      sim?: Record<string, Partial<SerializedSession>>;
    };
    hydratePool(parsed.tg, tgSessions);
    hydratePool(parsed.sim, simSessions);
  } catch {
    // Start cleanly if file does not exist or is malformed
  }
}

function persistSessionsNow(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    const payload = JSON.stringify({
      tg: serializePool(tgSessions),
      sim: serializePool(simSessions),
    });
    const tmpFile = `${SESSIONS_FILE}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmpFile, payload, { mode: 0o600 });
    fs.renameSync(tmpFile, SESSIONS_FILE);
  } catch {
    // Ignore transient disk write errors
  }
}

function schedulePersistSessions(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistSessionsNow();
  }, 100);
  persistTimer.unref();
}

function getOrCreateSession(sessionKey: string): BotSession {
  ensureSessionsLoaded();
  const isSim = sessionKey.startsWith('sim:');
  const pool = isSim ? simSessions : tgSessions;
  const existing = pool.get(sessionKey);
  if (existing) {
    existing.lastSeenAt = Date.now();
    return existing;
  }

  if (pool.size >= MAX_SESSIONS) {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [k, v] of pool.entries()) {
      if (v.lastSeenAt < oldestTime) {
        oldestTime = v.lastSeenAt;
        oldestKey = k;
      }
    }
    if (oldestKey) {
      pool.delete(oldestKey);
    }
  }

  const created: BotSession = {
    cart: new Map<string, number>(),
    cartSources: new Map<string, CartItemSource>(),
    deliveryMethod: 'pickup',
    customerName: '',
    phone: '',
    lastSeenAt: Date.now(),
    simHistory: [],
    lastHitTimestamps: [],
  };
  pool.set(sessionKey, created);
  return created;
}

function setCartItemQuantity(
  session: BotSession,
  code: string,
  nextQty: number,
  via: 'miniapp' | 'chat'
): void {
  const clamped = Math.min(Math.max(Math.trunc(nextQty), 0), 500);
  if (clamped <= 0) {
    session.cart.delete(code);
    session.cartSources.delete(code);
    schedulePersistSessions();
    return;
  }
  session.cart.set(code, clamped);
  const prevSource = session.cartSources.get(code);
  if (!prevSource) {
    session.cartSources.set(code, via);
  } else if (prevSource !== via && prevSource !== 'both') {
    session.cartSources.set(code, 'both');
  }
  schedulePersistSessions();
}

function checkSessionFlood(session: BotSession): boolean {
  const now = Date.now();
  session.lastHitTimestamps = session.lastHitTimestamps.filter((t) => now - t < 10_000);
  if (session.lastHitTimestamps.length >= 25) {
    return false;
  }
  session.lastHitTimestamps.push(now);
  return true;
}

function formatPrice(value: number): string {
  return new Intl.NumberFormat('ru-RU', {
    maximumFractionDigits: 2,
  }).format(value);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const ORDER_STATUS_RU: Record<OrderStatus, string> = {
  new: '🆕 Новый',
  confirmed: '✅ Подтверждён',
  assembling: '📦 Собирается',
  completed: '🏁 Выполнен',
  cancelled: '❌ Отменён',
};

function getCartTotals(session: BotSession): {
  count: number;
  total: number;
  items: Array<{ product: Product; qty: number }>;
} {
  const { byCode } = getCatalog();
  let count = 0;
  let total = 0;
  const items: Array<{ product: Product; qty: number }> = [];

  for (const [code, qty] of session.cart.entries()) {
    const product = byCode.get(code);
    if (!product || qty <= 0) continue;
    count += qty;
    total += product.price * qty;
    items.push({ product, qty });
  }

  return {
    count,
    total: Math.round(total * 100) / 100,
    items,
  };
}

function getAppUrl(): string | undefined {
  const customMini = (process.env.MINIAPP_URL || '').trim();
  if (customMini && customMini.startsWith('https://')) {
    return customMini.replace(/\/+$/, '');
  }
  const raw = (process.env.APP_URL || '').trim();
  if (!raw || raw === 'MY_APP_URL') return undefined;
  if (raw.startsWith('https://')) {
    return raw.replace(/\/+$/, '');
  }
  return undefined;
}

function getMiniAppUrl(categorySlug?: string, view?: 'cart'): string | undefined {
  const base = getAppUrl();
  if (!base) return undefined;
  const params = new URLSearchParams({ miniapp: '1' });
  if (categorySlug) {
    params.set('cat', categorySlug);
  }
  if (view === 'cart') {
    params.set('view', 'cart');
  }
  return `${base}/?${params.toString()}`;
}

interface BotReply {
  textHtml: string;
  textPlain: string;
  keyboard: BotInlineButton[][];
  editMessage?: boolean;
  toastText?: string;
  orderId?: string;
}

function buildMainMenuReply(session: BotSession): BotReply {
  const { products, categories } = getCatalog();
  const { count, total } = getCartTotals(session);
  const miniAppUrl = getMiniAppUrl();
  const miniAppCartUrl = getMiniAppUrl(undefined, 'cart');

  const textPlain = [
    'СтройМаг 41КМ — магазин стройматериалов',
    '',
    `В каталоге Mini App ${products.length.toLocaleString('ru-RU')} товаров в ${categories.length} категориях: смеси, тепло- и шумоизоляция, затирки, клеи, профиль и инструмент.`,
    '',
    count > 0
      ? `В корзине Mini App: ${count} шт. на сумму ${formatPrice(total)} ₽`
      : 'Каталог и корзина работают в интерактивном Mini App без регистрации.',
  ].join('\n');

  const textHtml = [
    '<b>СтройМаг 41КМ — магазин стройматериалов</b>',
    '',
    `В каталоге Mini App <b>${products.length.toLocaleString('ru-RU')}</b> товаров в <b>${categories.length}</b> категориях: сухие смеси, изоляция, затирки, клеи, профиль и инструмент.`,
    '',
    count > 0
      ? `🛒 В корзине Mini App: <b>${count} шт.</b> на сумму <b>${formatPrice(total)} ₽</b>`
      : 'Каталог и корзина доступны в Mini App — открывайте кнопкой ниже.',
  ].join('\n');

  const keyboard: BotInlineButton[][] = [];

  if (miniAppUrl) {
    keyboard.push([{ text: '📱 Открыть каталог в Mini App', webAppUrl: miniAppUrl }]);
  }
  if (miniAppCartUrl) {
    keyboard.push([
      {
        text: count > 0 ? `🛒 Корзина Mini App (${count} · ${formatPrice(total)} ₽)` : '🛒 Корзина Mini App',
        webAppUrl: miniAppCartUrl,
      },
    ]);
  }

  keyboard.push([
    { text: '📋 Мои заказы', callbackData: 'orders' },
    { text: '📍 Контакты и доставка', callbackData: 'info' },
  ]);

  return { textHtml, textPlain, keyboard };
}

function buildMiniAppRedirectReply(session: BotSession): BotReply {
  const { count, total } = getCartTotals(session);
  const miniAppUrl = getMiniAppUrl();
  const miniAppCartUrl = getMiniAppUrl(undefined, 'cart');

  const textPlain = [
    'Каталог и корзина доступны только в Mini App.',
    '',
    count > 0
      ? `В вашей корзине Mini App сохранено ${count} шт. на сумму ${formatPrice(total)} ₽.`
      : 'Откройте Mini App кнопкой ниже, чтобы выбрать товары и оформить заказ без регистрации.',
  ].join('\n');

  const textHtml = [
    '<b>📱 Каталог и корзина работают только в Mini App</b>',
    '',
    count > 0
      ? `🛒 В вашей корзине Mini App сохранено <b>${count} шт.</b> на сумму <b>${formatPrice(total)} ₽</b>.`
      : 'Откройте интерактивный Mini App кнопкой ниже — каталог, поиск и корзина находятся там.',
  ].join('\n');

  const keyboard: BotInlineButton[][] = [];
  if (miniAppUrl) {
    keyboard.push([{ text: '📱 Открыть каталог в Mini App', webAppUrl: miniAppUrl }]);
  }
  if (miniAppCartUrl) {
    keyboard.push([
      {
        text: count > 0 ? `🛒 Корзина Mini App (${count})` : '🛒 Корзина Mini App',
        webAppUrl: miniAppCartUrl,
      },
    ]);
  }
  keyboard.push([
    { text: '📋 Мои заказы', callbackData: 'orders' },
    { text: '🏠 Главное меню', callbackData: 'menu' },
  ]);

  return { textHtml, textPlain, keyboard };
}

function buildOrdersHistoryReply(telegramUserId?: number): BotReply {
  const miniAppUrl = getMiniAppUrl();
  const buildKeyboard = (): BotInlineButton[][] => {
    const kb: BotInlineButton[][] = [];
    if (miniAppUrl) {
      kb.push([{ text: '📱 Открыть каталог в Mini App', webAppUrl: miniAppUrl }]);
    }
    kb.push([{ text: '🏠 Главное меню', callbackData: 'menu' }]);
    return kb;
  };

  if (!telegramUserId) {
    return {
      textHtml:
        '<b>📋 Мои заказы</b>\n\nВ Telegram-боте здесь отображаются заказы, оформленные в Mini App, и их текущий статус сборки.',
      textPlain:
        'Мои заказы.\nВ Telegram-боте здесь отображаются заказы из Mini App и их статус.',
      keyboard: buildKeyboard(),
      editMessage: true,
    };
  }

  const orders = listOrdersByTelegramUser(telegramUserId).slice(0, 5);
  if (orders.length === 0) {
    return {
      textHtml: '<b>📋 Мои заказы</b>\n\nУ вас пока нет оформленных заказов.',
      textPlain: 'Мои заказы.\nУ вас пока нет оформленных заказов.',
      keyboard: buildKeyboard(),
      editMessage: true,
    };
  }

  const linesPlain: string[] = ['Ваши последние заказы:', ''];
  const linesHtml: string[] = ['<b>📋 Ваши последние заказы</b>', ''];

  for (const order of orders) {
    linesPlain.push(
      `#${order.id} · ${ORDER_STATUS_RU[order.status]}\n${order.totalUnits} шт. · ${formatPrice(order.totalAmount)} ₽ · ${order.address}`
    );
    linesHtml.push(
      `<b>#${escapeHtml(order.id)}</b> · ${ORDER_STATUS_RU[order.status]}\n${order.totalUnits} шт. · <b>${formatPrice(order.totalAmount)} ₽</b>\n${escapeHtml(order.address)}`
    );
    linesPlain.push('');
    linesHtml.push('');
  }

  return {
    textHtml: linesHtml.join('\n').trim(),
    textPlain: linesPlain.join('\n').trim(),
    keyboard: buildKeyboard(),
    editMessage: true,
  };
}

function buildInfoReply(): BotReply {
  const miniAppUrl = getMiniAppUrl();
  const miniAppCartUrl = getMiniAppUrl(undefined, 'cart');
  const keyboard: BotInlineButton[][] = [];
  if (miniAppUrl) {
    keyboard.push([{ text: '📱 Открыть каталог в Mini App', webAppUrl: miniAppUrl }]);
  }
  if (miniAppCartUrl) {
    keyboard.push([{ text: '🛒 Корзина Mini App', webAppUrl: miniAppCartUrl }]);
  }
  keyboard.push([{ text: '🏠 Главное меню', callbackData: 'menu' }]);

  return {
    textHtml: [
      '<b>📍 СтройМаг 41КМ — контакты, условия и защита</b>',
      '',
      '• <b>Телефоны:</b> +7(916)366-94-42 · +7(903)541-59-93',
      '• <b>Самовывоз:</b> МКАД 41 км, строительный рынок (ежедневно 08:30–19:30)',
      '• <b>Доставка:</b> Москва и Московская область в день заказа или на следующий день',
      '• <b>Оплата:</b> наличные, карта при получении или безналичный расчёт',
      '',
      '<b>Защита заказов и Mini App:</b>',
      '• Проверка криптографической подписи Telegram Mini App (HMAC-SHA256) и секрета Webhook',
      '• Цены и наличие сверяются строго по серверному прайсу',
      '• Ограничение частоты запросов и проверка контактов',
    ].join('\n'),
    textPlain: [
      'СтройМаг 41КМ — контакты, условия и защита',
      '',
      '• Телефоны: +7(916)366-94-42 · +7(903)541-59-93',
      '• Самовывоз: МКАД 41 км, строительный рынок (08:30–19:30)',
      '• Доставка: Москва и МО в день заказа или на следующий день',
      '• Оплата: наличные, карта при получении, безналичный расчёт',
      '',
      'Защита: проверка подписи Mini App, серверный расчёт цен и защита от спама.',
    ].join('\n'),
    keyboard,
    editMessage: true,
  };
}

async function handleBotInteraction(params: {
  sessionKey: string;
  source: OrderSource;
  text?: string;
  callbackData?: string;
  telegramUserId?: number;
  telegramUsername?: string;
}): Promise<BotReply> {
  const session = getOrCreateSession(params.sessionKey);

  if (!checkSessionFlood(session)) {
    recordSecurityEvent(
      'rate_limit',
      'warning',
      `Ограничена частота сообщений от пользователя бота (${params.sessionKey}).`
    );
    return {
      textHtml: '⏳ Слишком частые запросы. Подождите несколько секунд и повторите действие.',
      textPlain: 'Слишком частые запросы. Подождите несколько секунд и повторите действие.',
      keyboard: [[{ text: '🏠 Главное меню', callbackData: 'menu' }]],
    };
  }

  if (params.callbackData) {
    const cb = params.callbackData.slice(0, 64);

    if (cb === 'noop') {
      return { ...buildMainMenuReply(session), toastText: 'СтройМаг 41КМ' };
    }

    if (cb === 'menu') {
      return { ...buildMainMenuReply(session), editMessage: true };
    }

    if (cb === 'info') {
      return buildInfoReply();
    }

    if (cb === 'miniapp_wait') {
      return {
        textHtml: [
          '<b>📱 Mini App откроется после публикации (Publish)</b>',
          '',
          'Сейчас приложение запущено на закрытом тестовом адресе AI Studio (авторизация Google блокирует открытие внутри Telegram ошибкой 401).',
          '',
          'После публикации (кнопка <b>Publish</b>) адрес станет публичным, и каталог с корзиной в Mini App заработают автоматически.',
        ].join('\n'),
        textPlain:
          'Mini App откроется после публикации (Publish) — сейчас тестовый сервер закрыт авторизацией Google.',
        keyboard: [
          [{ text: '📋 Мои заказы', callbackData: 'orders' }],
          [{ text: '📍 Контакты и доставка', callbackData: 'info' }],
          [{ text: '🏠 Главное меню', callbackData: 'menu' }],
        ],
        editMessage: true,
      };
    }

    if (cb === 'orders') {
      return buildOrdersHistoryReply(params.telegramUserId);
    }

    return buildMiniAppRedirectReply(session);
  }

  const rawText = sanitizeText(params.text || '', 300);
  const lower = rawText.toLowerCase();

  if (lower === '/start' || lower === 'меню' || lower === '/menu') {
    return buildMainMenuReply(session);
  }

  if (lower === '/orders' || lower === 'заказы') {
    const reply = buildOrdersHistoryReply(params.telegramUserId);
    reply.editMessage = false;
    return reply;
  }

  if (lower === '/help' || lower === 'помощь' || lower === 'контакты') {
    const reply = buildInfoReply();
    reply.editMessage = false;
    return reply;
  }

  return buildMiniAppRedirectReply(session);
}

export async function simulateBotStep(params: {
  sessionId: string;
  text?: string;
  callbackData?: string;
}): Promise<BotSimulateResponse> {
  const rawId = sanitizeText(params.sessionId, 64).replace(/[^a-zA-Z0-9_-]/g, '');
  const safeSessionId = `sim:${rawId || 'default'}`;
  const session = getOrCreateSession(safeSessionId);

  if (params.text) {
    session.simHistory.push({
      id: crypto.randomUUID(),
      sender: 'user',
      text: sanitizeText(params.text, 300),
      timestamp: new Date().toISOString(),
    });
  }

  const reply = await handleBotInteraction({
    sessionKey: safeSessionId,
    source: 'simulator',
    text: params.text,
    callbackData: params.callbackData,
  });

  if (reply.editMessage && session.simHistory.length > 0) {
    for (let i = session.simHistory.length - 1; i >= 0; i -= 1) {
      if (session.simHistory[i].sender === 'bot') {
        session.simHistory[i] = {
          ...session.simHistory[i],
          text: reply.textPlain,
          inlineKeyboard: reply.keyboard,
          timestamp: new Date().toISOString(),
        };
        const totals = getCartTotals(session);
        return {
          messages: session.simHistory.slice(-24),
          cartCount: totals.count,
          cartTotal: totals.total,
          lastOrderId: reply.orderId,
        };
      }
    }
  }

  session.simHistory.push({
    id: crypto.randomUUID(),
    sender: 'bot',
    text: reply.textPlain,
    inlineKeyboard: reply.keyboard,
    timestamp: new Date().toISOString(),
  });

  if (session.simHistory.length > 30) {
    session.simHistory = session.simHistory.slice(-30);
  }

  persistSessionsNow();
  const totals = getCartTotals(session);
  return {
    messages: session.simHistory.slice(-24),
    cartCount: totals.count,
    cartTotal: totals.total,
    lastOrderId: reply.orderId,
  };
}

export function getSimulatorHistory(sessionId: string): BotSimulateResponse {
  const safeSessionId = normalizeSimSessionKey(sessionId);
  const session = getOrCreateSession(safeSessionId);
  const totals = getCartTotals(session);
  return {
    messages: session.simHistory.slice(-24),
    cartCount: totals.count,
    cartTotal: totals.total,
  };
}

export function normalizeSimSessionKey(sessionId: string): string {
  const rawId = sanitizeText(sessionId, 64).replace(/[^a-zA-Z0-9_-]/g, '');
  return `sim:${rawId || 'default'}`;
}

export function getSessionCartSnapshot(sessionKey: string): ServerCartResponse {
  const session = getOrCreateSession(sessionKey);
  const { items, count, total } = getCartTotals(session);
  const mapped: CartItem[] = items.map(({ product, qty }) => ({
    product,
    quantity: qty,
    addedVia: session.cartSources.get(product.code) || 'miniapp',
  }));
  return {
    items: mapped,
    totalUnits: count,
    totalAmount: total,
  };
}

export function mutateSessionCartItem(
  sessionKey: string,
  code: string,
  update: { delta?: number; quantity?: number },
  via: 'miniapp' | 'chat' = 'miniapp'
): { ok: true; cart: ServerCartResponse } | { ok: false; error: string } {
  if (!isValidSkuCode(code)) {
    return { ok: false, error: 'Некорректный артикул товара.' };
  }
  const { byCode } = getCatalog();
  if (!byCode.has(code)) {
    return { ok: false, error: 'Товар с таким артикулом не найден в каталоге.' };
  }

  const session = getOrCreateSession(sessionKey);
  const prevQty = session.cart.get(code) || 0;
  let nextQty = prevQty;
  if (typeof update.quantity === 'number' && Number.isFinite(update.quantity)) {
    nextQty = Math.trunc(update.quantity);
  } else if (typeof update.delta === 'number' && Number.isFinite(update.delta)) {
    nextQty = prevQty + Math.trunc(update.delta);
  }
  setCartItemQuantity(session, code, nextQty, via);
  persistSessionsNow();
  return { ok: true, cart: getSessionCartSnapshot(sessionKey) };
}

export function clearSessionCart(sessionKey: string): ServerCartResponse {
  const session = getOrCreateSession(sessionKey);
  session.cart.clear();
  session.cartSources.clear();
  persistSessionsNow();
  return getSessionCartSnapshot(sessionKey);
}

// ============================================================================
// Live Telegram Bot API Transport (Webhook + Long-Polling + Order Receipt)
// ============================================================================

interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from?: { id: number; username?: string; first_name?: string };
    chat: { id: number; type: string };
    text?: string;
  };
  callback_query?: {
    id: string;
    from: { id: number; username?: string; first_name?: string };
    message?: { message_id: number; chat: { id: number } };
    data?: string;
  };
}

const runtimeState = {
  botUsername: (process.env.TELEGRAM_BOT_USERNAME || '').replace(/^@/, ''),
  pollingActive: false,
  mode: 'unconfigured' as BotConnectionStatus['mode'],
  webhookUrl: null as string | null,
  lastTelegramSyncAt: null as string | null,
  lastError: null as string | null,
  miniAppPubliclyReachable: false,
};

let pollingOffset = 0;
let stopPollingRequested = false;

function getBotToken(): string {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token || token === 'MY_TELEGRAM_BOT_TOKEN') {
    return '';
  }
  if (!/^\d{6,15}:[A-Za-z0-9_-]{20,64}$/.test(token)) {
    return '';
  }
  return token;
}

export function getWebhookSecret(): string {
  return (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
}

async function callTelegramApi<T>(
  method: string,
  payload?: Record<string, unknown>
): Promise<{ ok: boolean; result?: T; description?: string }> {
  const token = getBotToken();
  if (!token) {
    return { ok: false, description: 'TELEGRAM_BOT_TOKEN не задан' };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 35_000);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload ? JSON.stringify(payload) : undefined,
      signal: controller.signal,
    });
    const data = (await res.json()) as { ok: boolean; result?: T; description?: string };
    return data;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network error';
    return { ok: false, description: message };
  } finally {
    clearTimeout(timeout);
  }
}

function toTelegramMarkup(keyboard: BotInlineButton[][]) {
  return {
    inline_keyboard: keyboard.map((row) =>
      row.map((btn) => {
        if (btn.webAppUrl) {
          if (runtimeState.miniAppPubliclyReachable) {
            return { text: btn.text, web_app: { url: btn.webAppUrl } };
          }
          return {
            text: '📱 Mini App (после Publish)',
            callback_data: 'miniapp_wait',
          };
        }
        return { text: btn.text, callback_data: btn.callbackData || 'noop' };
      })
    ),
  };
}

export async function notifyTelegramMiniAppOrder(order: StoreOrder): Promise<void> {
  if (!order.telegramUserId || !getBotToken()) {
    return;
  }

  const lines = [
    `<b>✅ Заказ #${escapeHtml(order.id)} из Mini App принят!</b>`,
    '',
    `👤 Получатель: ${escapeHtml(order.customerName)}`,
    `📞 Телефон: ${escapeHtml(order.phone)}`,
    `📍 Получение: ${escapeHtml(order.address)}`,
    `📦 Позиций: ${order.totalUnits} шт. на сумму <b>${formatPrice(order.totalAmount)} ₽</b>`,
    '',
    ...order.items
      .slice(0, 8)
      .map(
        (item, idx) =>
          `${idx + 1}. ${escapeHtml(item.name)} — ${item.quantity} × ${formatPrice(item.unitPrice)} ₽`
      ),
  ];

  if (order.items.length > 8) {
    lines.push(`<i>...и ещё позиций: ${order.items.length - 8}</i>`);
  }

  const miniAppUrl = getMiniAppUrl();
  const receiptKeyboard: BotInlineButton[][] = [
    [{ text: '📋 Мои заказы', callbackData: 'orders' }],
  ];
  if (miniAppUrl) {
    receiptKeyboard.push([{ text: '📱 Открыть каталог в Mini App', webAppUrl: miniAppUrl }]);
  }

  await callTelegramApi('sendMessage', {
    chat_id: order.telegramUserId,
    text: lines.join('\n'),
    parse_mode: 'HTML',
    reply_markup: toTelegramMarkup(receiptKeyboard),
  });
}

export async function processTelegramUpdate(update: TelegramUpdate): Promise<void> {
  if (!update || typeof update !== 'object') return;

  if (update.callback_query) {
    const cq = update.callback_query;
    const chatId = cq.message?.chat.id;
    const msgId = cq.message?.message_id;
    if (!chatId) return;

    const reply = await handleBotInteraction({
      sessionKey: `tg:${chatId}`,
      source: 'telegram_bot',
      callbackData: cq.data || 'menu',
      telegramUserId: cq.from.id,
      telegramUsername: cq.from.username,
    });

    await callTelegramApi('answerCallbackQuery', {
      callback_query_id: cq.id,
      text: reply.toastText,
    });

    if (reply.editMessage && msgId) {
      const edited = await callTelegramApi('editMessageText', {
        chat_id: chatId,
        message_id: msgId,
        text: reply.textHtml,
        parse_mode: 'HTML',
        reply_markup: toTelegramMarkup(reply.keyboard),
      });
      if (!edited.ok && !edited.description?.includes('message is not modified')) {
        await callTelegramApi('sendMessage', {
          chat_id: chatId,
          text: reply.textHtml,
          parse_mode: 'HTML',
          reply_markup: toTelegramMarkup(reply.keyboard),
        });
      }
    } else {
      await callTelegramApi('sendMessage', {
        chat_id: chatId,
        text: reply.textHtml,
        parse_mode: 'HTML',
        reply_markup: toTelegramMarkup(reply.keyboard),
      });
    }
    runtimeState.lastTelegramSyncAt = new Date().toISOString();
    return;
  }

  if (update.message?.text) {
    const chatId = update.message.chat.id;
    const reply = await handleBotInteraction({
      sessionKey: `tg:${chatId}`,
      source: 'telegram_bot',
      text: update.message.text,
      telegramUserId: update.message.from?.id,
      telegramUsername: update.message.from?.username,
    });

    await callTelegramApi('sendMessage', {
      chat_id: chatId,
      text: reply.textHtml,
      parse_mode: 'HTML',
      reply_markup: toTelegramMarkup(reply.keyboard),
    });
    runtimeState.lastTelegramSyncAt = new Date().toISOString();
  }
}

async function checkPublicMiniAppReachability(): Promise<void> {
  const base = getAppUrl();
  if (!base) {
    runtimeState.miniAppPubliclyReachable = false;
    return;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`${base}/api/health`, {
      redirect: 'manual',
      signal: controller.signal,
    });
    clearTimeout(timer);
    runtimeState.miniAppPubliclyReachable = res.status === 200;
  } catch {
    runtimeState.miniAppPubliclyReachable = false;
  }
}

async function configureBotCommandsAndMenu(): Promise<void> {
  await callTelegramApi('setMyCommands', {
    commands: [
      { command: 'start', description: 'Главное меню и запуск Mini App' },
      { command: 'orders', description: 'Мои заказы и статусы' },
      { command: 'help', description: 'Контакты, доставка и самовывоз' },
    ],
  });

  const miniAppUrl = getMiniAppUrl();
  if (miniAppUrl && runtimeState.miniAppPubliclyReachable) {
    await callTelegramApi('setChatMenuButton', {
      menu_button: {
        type: 'web_app',
        text: 'Каталог',
        web_app: { url: miniAppUrl },
      },
    });
  } else {
    await callTelegramApi('setChatMenuButton', {
      menu_button: {
        type: 'commands',
      },
    });
  }
}

async function runPollingLoop(): Promise<void> {
  runtimeState.pollingActive = true;
  while (!stopPollingRequested && getBotToken()) {
    const res = await callTelegramApi<TelegramUpdate[]>('getUpdates', {
      offset: pollingOffset,
      timeout: 25,
      allowed_updates: ['message', 'callback_query'],
    });

    if (res.ok && Array.isArray(res.result)) {
      runtimeState.lastError = null;
      runtimeState.lastTelegramSyncAt = new Date().toISOString();
      for (const update of res.result) {
        if (typeof update.update_id === 'number' && update.update_id >= pollingOffset) {
          pollingOffset = update.update_id + 1;
        }
        try {
          await processTelegramUpdate(update);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Update error';
          runtimeState.lastError = msg;
        }
      }
    } else if (!res.ok) {
      runtimeState.lastError = res.description || 'Polling error';
      await new Promise((r) => setTimeout(r, 4000));
    }
  }
  runtimeState.pollingActive = false;
}

export async function startTelegramBotTransport(): Promise<void> {
  const token = getBotToken();
  if (!token) {
    runtimeState.mode = 'unconfigured';
    return;
  }

  const me = await callTelegramApi<{ username?: string; first_name?: string }>('getMe');
  if (!me.ok || !me.result) {
    runtimeState.lastError = me.description || 'Не удалось проверить токен Telegram бота';
    runtimeState.mode = 'unconfigured';
    recordSecurityEvent('telegram', 'warning', `Ошибка подключения к Telegram API: ${runtimeState.lastError}`);
    return;
  }

  runtimeState.botUsername = me.result.username || runtimeState.botUsername;
  runtimeState.lastTelegramSyncAt = new Date().toISOString();
  runtimeState.lastError = null;

  await checkPublicMiniAppReachability();
  await configureBotCommandsAndMenu();

  const useWebhook = process.env.TELEGRAM_USE_WEBHOOK === 'true';
  const appUrl = getAppUrl();
  const webhookSecret = getWebhookSecret();

  if (useWebhook && appUrl && webhookSecret) {
    const targetUrl = `${appUrl}/api/telegram/webhook`;
    const setRes = await callTelegramApi('setWebhook', {
      url: targetUrl,
      secret_token: webhookSecret,
      allowed_updates: ['message', 'callback_query'],
    });
    if (setRes.ok) {
      runtimeState.mode = 'webhook';
      runtimeState.webhookUrl = targetUrl;
      recordSecurityEvent('telegram', 'info', `Telegram Webhook активен (@${runtimeState.botUsername}).`);
      return;
    }
  }

  await callTelegramApi('deleteWebhook', { drop_pending_updates: false });
  runtimeState.mode = 'polling';
  runtimeState.webhookUrl = null;
  stopPollingRequested = false;
  recordSecurityEvent(
    'telegram',
    'info',
    `Telegram-бот @${runtimeState.botUsername} запущен (запуск Mini App и заказы).`
  );
  void runPollingLoop();
}

export async function enableWebhookMode(): Promise<{ ok: boolean; message: string }> {
  const token = getBotToken();
  if (!token) {
    return { ok: false, message: 'TELEGRAM_BOT_TOKEN не настроен в секретах сервера.' };
  }
  const appUrl = getAppUrl();
  if (!appUrl) {
    return { ok: false, message: 'APP_URL должен быть публичным HTTPS-адресом для Webhook.' };
  }
  const secret = getWebhookSecret();
  if (!secret) {
    return { ok: false, message: 'TELEGRAM_WEBHOOK_SECRET должен быть задан для защиты Webhook.' };
  }

  stopPollingRequested = true;
  const targetUrl = `${appUrl}/api/telegram/webhook`;
  const res = await callTelegramApi('setWebhook', {
    url: targetUrl,
    secret_token: secret,
    allowed_updates: ['message', 'callback_query'],
  });
  if (!res.ok) {
    return { ok: false, message: res.description || 'Ошибка при установке Webhook.' };
  }
  runtimeState.mode = 'webhook';
  runtimeState.webhookUrl = targetUrl;
  runtimeState.lastError = null;
  recordSecurityEvent('telegram', 'info', `Активирован Webhook с проверкой секретного заголовка.`);
  return { ok: true, message: `Webhook установлен на ${targetUrl}` };
}

export async function enablePollingMode(): Promise<{ ok: boolean; message: string }> {
  const token = getBotToken();
  if (!token) {
    return { ok: false, message: 'TELEGRAM_BOT_TOKEN не настроен в секретах сервера.' };
  }
  await callTelegramApi('deleteWebhook', { drop_pending_updates: false });
  runtimeState.mode = 'polling';
  runtimeState.webhookUrl = null;
  runtimeState.lastError = null;
  if (!runtimeState.pollingActive) {
    stopPollingRequested = false;
    void runPollingLoop();
  }
  return { ok: true, message: 'Бот переключён на режим Long-Polling.' };
}

export function getBotConnectionStatus(): BotConnectionStatus {
  const { products } = getCatalog();
  return {
    tokenConfigured: Boolean(getBotToken()),
    webhookSecretConfigured: Boolean(getWebhookSecret()),
    botUsername: runtimeState.botUsername,
    mode: runtimeState.mode,
    pollingActive: runtimeState.pollingActive,
    webhookUrl: runtimeState.webhookUrl,
    lastTelegramSyncAt: runtimeState.lastTelegramSyncAt,
    lastError: runtimeState.lastError,
    miniAppPubliclyReachable: runtimeState.miniAppPubliclyReachable,
    totalCatalogItems: products.length,
    totalCategories: TARGET_CATEGORIES.length,
  };
}

export function stopTelegramBotTransport(): void {
  stopPollingRequested = true;
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  persistSessionsNow();
}
