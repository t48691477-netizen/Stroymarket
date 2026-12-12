import crypto from 'node:crypto';
import type {
  BotConnectionStatus,
  BotInlineButton,
  BotMessagePayload,
  BotSimulateResponse,
  OrderDeliveryMethod,
  OrderSource,
  OrderStatus,
  Product,
  StoreOrder,
} from '../shared/types.ts';
import { getCatalog, TARGET_CATEGORIES } from './catalog.ts';
import { recordSecurityEvent, sanitizePhone, sanitizeText } from './security.ts';
import { createStoreOrder, listOrdersByTelegramUser } from './store.ts';

interface BotSession {
  cart: Map<string, number>;
  checkoutStep: 'none' | 'delivery_method' | 'contact' | 'address';
  deliveryMethod: OrderDeliveryMethod;
  customerName: string;
  phone: string;
  lastSearchQuery: string;
  inStockOnly: boolean;
  lastSeenAt: number;
  simHistory: BotMessagePayload[];
  lastHitTimestamps: number[];
}

const sessions = new Map<string, BotSession>();
const MAX_SESSIONS = 1000;

function getOrCreateSession(sessionKey: string): BotSession {
  const existing = sessions.get(sessionKey);
  if (existing) {
    existing.lastSeenAt = Date.now();
    return existing;
  }

  if (sessions.size >= MAX_SESSIONS) {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [k, v] of sessions.entries()) {
      if (v.lastSeenAt < oldestTime) {
        oldestTime = v.lastSeenAt;
        oldestKey = k;
      }
    }
    if (oldestKey) {
      sessions.delete(oldestKey);
    }
  }

  const created: BotSession = {
    cart: new Map<string, number>(),
    checkoutStep: 'none',
    deliveryMethod: 'pickup',
    customerName: '',
    phone: '',
    lastSearchQuery: '',
    inStockOnly: false,
    lastSeenAt: Date.now(),
    simHistory: [],
    lastHitTimestamps: [],
  };
  sessions.set(sessionKey, created);
  return created;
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

function getMiniAppUrl(categorySlug?: string): string | undefined {
  const base = getAppUrl();
  if (!base) return undefined;
  if (categorySlug) {
    return `${base}/?miniapp=1&cat=${encodeURIComponent(categorySlug)}`;
  }
  return `${base}/?miniapp=1`;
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

  const textPlain = [
    'СтройМаг 41КМ — магазин стройматериалов',
    '',
    `В каталоге ${products.length.toLocaleString('ru-RU')} товаров в ${categories.length} категориях: смеси, тепло- и шумоизоляция, затирки, клеи, профиль и инструмент.`,
    '',
    count > 0
      ? `В корзине: ${count} шт. на сумму ${formatPrice(total)} ₽`
      : 'Смотрите каталог прямо в чате или откройте удобный Mini App каталог.',
  ].join('\n');

  const textHtml = [
    '<b>СтройМаг 41КМ — магазин стройматериалов</b>',
    '',
    `В каталоге <b>${products.length.toLocaleString('ru-RU')}</b> товаров в <b>${categories.length}</b> категориях: сухие смеси, изоляция, затирки, клеи, профиль и инструмент.`,
    '',
    count > 0
      ? `🛒 В корзине: <b>${count} шт.</b> на сумму <b>${formatPrice(total)} ₽</b>`
      : 'Выбирайте товары прямо в чате или откройте интерактивный Mini App каталог.',
  ].join('\n');

  const keyboard: BotInlineButton[][] = [];

  if (miniAppUrl) {
    keyboard.push([{ text: '📱 Открыть Mini App каталог', webAppUrl: miniAppUrl }]);
  }

  keyboard.push([
    { text: `📦 Каталог в чате (${categories.length} категорий)`, callbackData: 'cats:0' },
  ]);
  keyboard.push([
    { text: '🔍 Поиск товара', callbackData: 'search_hint' },
    { text: count > 0 ? `🛒 Корзина (${count})` : '🛒 Корзина', callbackData: 'cart' },
  ]);
  keyboard.push([
    { text: '📋 Мои заказы', callbackData: 'orders' },
    { text: '📍 Доставка и защита', callbackData: 'info' },
  ]);

  return { textHtml, textPlain, keyboard };
}

function buildCategoriesReply(pageIndex: number): BotReply {
  const { categories } = getCatalog();
  const perPage = 5;
  const totalPages = Math.max(Math.ceil(categories.length / perPage), 1);
  const page = Math.min(Math.max(pageIndex, 0), totalPages - 1);
  const slice = categories.slice(page * perPage, page * perPage + perPage);
  const miniAppUrl = getMiniAppUrl();

  const linesPlain = [
    `Каталог в чате (стр. ${page + 1} из ${totalPages}):`,
    '',
    ...slice.map(
      (c, idx) =>
        `${page * perPage + idx + 1}. ${c.name} — ${c.totalCount} тов. (в наличии ${c.inStockCount})`
    ),
  ];

  const linesHtml = [
    `<b>📦 Каталог в чате</b> (стр. ${page + 1} из ${totalPages})`,
    '',
    ...slice.map(
      (c, idx) =>
        `${page * perPage + idx + 1}. ${escapeHtml(c.name)} — <b>${c.totalCount}</b> тов.`
    ),
  ];

  const keyboard: BotInlineButton[][] = slice.map((c) => {
    const catIdx = categories.findIndex((item) => item.slug === c.slug);
    return [{ text: `${c.shortName} (${c.totalCount})`, callbackData: `c:${catIdx}:0` }];
  });

  const navRow: BotInlineButton[] = [];
  if (page > 0) {
    navRow.push({ text: '⬅️ Назад', callbackData: `cats:${page - 1}` });
  }
  navRow.push({ text: `${page + 1}/${totalPages}`, callbackData: 'noop' });
  if (page < totalPages - 1) {
    navRow.push({ text: 'Далее ➡️', callbackData: `cats:${page + 1}` });
  }
  keyboard.push(navRow);

  if (miniAppUrl) {
    keyboard.push([{ text: '📱 Смотреть весь каталог в Mini App', webAppUrl: miniAppUrl }]);
  }

  keyboard.push([
    { text: '🛒 Корзина', callbackData: 'cart' },
    { text: '🏠 Меню', callbackData: 'menu' },
  ]);

  return {
    textHtml: linesHtml.join('\n'),
    textPlain: linesPlain.join('\n'),
    keyboard,
    editMessage: true,
  };
}

function buildCategoryProductsReply(
  session: BotSession,
  catIdx: number,
  pageIndex: number
): BotReply {
  const { categories, products } = getCatalog();
  const cat = categories[catIdx];
  if (!cat) {
    return buildCategoriesReply(0);
  }

  let catProducts = products.filter((p) => p.categorySlug === cat.slug);
  if (session.inStockOnly) {
    catProducts = catProducts.filter((p) => p.status === 'В наличии');
  }

  const perPage = 6;
  const totalPages = Math.max(Math.ceil(catProducts.length / perPage), 1);
  const page = Math.min(Math.max(pageIndex, 0), totalPages - 1);
  const slice = catProducts.slice(page * perPage, page * perPage + perPage);

  const filterLabel = session.inStockOnly ? 'Только в наличии' : 'Все товары';
  const linesPlain: string[] = [
    `${cat.name}`,
    `Фильтр: ${filterLabel} · Найдено: ${catProducts.length} · Стр. ${page + 1}/${totalPages}`,
    '',
  ];
  const linesHtml: string[] = [
    `<b>${escapeHtml(cat.name)}</b>`,
    `${filterLabel} · Позиций: <b>${catProducts.length}</b> · Стр. ${page + 1}/${totalPages}`,
    '',
  ];

  const keyboard: BotInlineButton[][] = [
    [
      {
        text: session.inStockOnly ? '✅ Фильтр: только в наличии' : '🔘 Показать все (перекл. наличие)',
        callbackData: `tf:${catIdx}`,
      },
    ],
  ];

  if (slice.length === 0) {
    linesPlain.push('В этой категории нет позиций по выбранному фильтру.');
    linesHtml.push('В этой категории нет позиций по выбранному фильтру.');
  } else {
    slice.forEach((p, idx) => {
      const num = page * perPage + idx + 1;
      const statusIcon = p.status === 'В наличии' ? '✅' : '🕒';
      linesPlain.push(
        `${num}. ${p.name}\n   ${formatPrice(p.price)} ₽ · ${p.status} · код: ${p.code}`
      );
      linesHtml.push(
        `${num}. ${escapeHtml(p.name)}\n   <b>${formatPrice(p.price)} ₽</b> · ${statusIcon} ${p.status} · <code>${escapeHtml(p.code)}</code>`
      );
      const shortTitle = p.name.length > 26 ? `${p.name.slice(0, 26)}…` : p.name;
      keyboard.push([
        {
          text: `${num}. ${shortTitle} — ${formatPrice(p.price)} ₽`,
          callbackData: `p:${p.id}:${catIdx}:${page}`,
        },
      ]);
    });
  }

  const navRow: BotInlineButton[] = [];
  if (page > 0) {
    navRow.push({ text: '⬅️ Пред.', callbackData: `c:${catIdx}:${page - 1}` });
  }
  navRow.push({ text: `${page + 1}/${totalPages}`, callbackData: 'noop' });
  if (page < totalPages - 1) {
    navRow.push({ text: 'След. ➡️', callbackData: `c:${catIdx}:${page + 1}` });
  }
  keyboard.push(navRow);

  const catMiniAppUrl = getMiniAppUrl(cat.slug);
  if (catMiniAppUrl) {
    keyboard.push([{ text: '📱 Открыть категорию в Mini App', webAppUrl: catMiniAppUrl }]);
  }

  keyboard.push([
    { text: '↩️ Категории', callbackData: `cats:${Math.floor(catIdx / 5)}` },
    { text: '🛒 Корзина', callbackData: 'cart' },
  ]);

  return {
    textHtml: linesHtml.join('\n'),
    textPlain: linesPlain.join('\n'),
    keyboard,
    editMessage: true,
  };
}

function buildSearchReply(query: string, pageIndex: number): BotReply {
  const { products } = getCatalog();
  const cleanQuery = sanitizeText(query, 80);
  const terms = cleanQuery.toLowerCase().split(/\s+/).filter(Boolean);
  const miniAppUrl = getMiniAppUrl();

  if (terms.length === 0) {
    const keyboard: BotInlineButton[][] = [[{ text: '📦 Категории в чате', callbackData: 'cats:0' }]];
    if (miniAppUrl) {
      keyboard.push([{ text: '📱 Открыть Mini App каталог', webAppUrl: miniAppUrl }]);
    }
    return {
      textHtml:
        '<b>🔍 Поиск по каталогу</b>\n\nНапишите в чат название товара, бренд или артикул (например: <code>Ceresit CT 24</code>, <code>Knauf</code>, <code>SoundGuard</code> или <code>1-1-6-2</code>).',
      textPlain:
        'Поиск по каталогу.\nНапишите в чат название товара, бренд или артикул (например: Ceresit CT 24, Knauf, SoundGuard или 1-1-6-2).',
      keyboard,
    };
  }

  const matched = products.filter((p) => {
    const hay = `${p.name} ${p.code} ${p.categoryName}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });

  if (matched.length === 0) {
    return {
      textHtml: `По запросу <b>«${escapeHtml(cleanQuery)}»</b> ничего не найдено.\n\nПопробуйте другое слово (например: <i>клей</i>, <i>затирка</i>, <i>пеноплэкс</i>, <i>валик</i>).`,
      textPlain: `По запросу «${cleanQuery}» ничего не найдено. Попробуйте другое слово (например: клей, затирка, пеноплэкс, валик).`,
      keyboard: [
        [{ text: '📦 Все 15 категорий', callbackData: 'cats:0' }],
        [{ text: '🏠 Главное меню', callbackData: 'menu' }],
      ],
    };
  }

  const perPage = 6;
  const totalPages = Math.max(Math.ceil(matched.length / perPage), 1);
  const page = Math.min(Math.max(pageIndex, 0), totalPages - 1);
  const slice = matched.slice(page * perPage, page * perPage + perPage);

  const linesPlain: string[] = [
    `Результаты поиска: «${cleanQuery}» (${matched.length} поз., стр. ${page + 1}/${totalPages})`,
    '',
  ];
  const linesHtml: string[] = [
    `<b>🔍 Поиск: «${escapeHtml(cleanQuery)}»</b> — найдено <b>${matched.length}</b> (стр. ${page + 1}/${totalPages})`,
    '',
  ];

  const keyboard: BotInlineButton[][] = [];
  slice.forEach((p, idx) => {
    const num = page * perPage + idx + 1;
    const statusIcon = p.status === 'В наличии' ? '✅' : '🕒';
    linesPlain.push(
      `${num}. ${p.name}\n   ${formatPrice(p.price)} ₽ · ${p.status} · ${p.categoryName} · код: ${p.code}`
    );
    linesHtml.push(
      `${num}. ${escapeHtml(p.name)}\n   <b>${formatPrice(p.price)} ₽</b> · ${statusIcon} ${p.status} · <code>${escapeHtml(p.code)}</code>`
    );
    const shortTitle = p.name.length > 26 ? `${p.name.slice(0, 26)}…` : p.name;
    keyboard.push([
      {
        text: `${num}. ${shortTitle} — ${formatPrice(p.price)} ₽`,
        callbackData: `ps:${p.id}:${page}`,
      },
    ]);
  });

  const navRow: BotInlineButton[] = [];
  if (page > 0) {
    navRow.push({ text: '⬅️ Пред.', callbackData: `sr:${page - 1}` });
  }
  navRow.push({ text: `${page + 1}/${totalPages}`, callbackData: 'noop' });
  if (page < totalPages - 1) {
    navRow.push({ text: 'След. ➡️', callbackData: `sr:${page + 1}` });
  }
  if (totalPages > 1) {
    keyboard.push(navRow);
  }
  keyboard.push([
    { text: '📦 Категории', callbackData: 'cats:0' },
    { text: '🛒 Корзина', callbackData: 'cart' },
  ]);

  return {
    textHtml: linesHtml.join('\n'),
    textPlain: linesPlain.join('\n'),
    keyboard,
    editMessage: pageIndex > 0,
  };
}

function buildProductCardReply(
  session: BotSession,
  productId: number,
  backCallback: string
): BotReply {
  const { products } = getCatalog();
  const product = products.find((p) => p.id === productId);
  if (!product) {
    return buildMainMenuReply(session);
  }

  const inCartQty = session.cart.get(product.code) || 0;
  const statusIcon = product.status === 'В наличии' ? '✅' : '🕒';

  const textPlain = [
    product.name,
    '',
    `Категория: ${product.categoryName}`,
    `Артикул: ${product.code}`,
    `Наличие: ${product.status}`,
    `Цена: ${formatPrice(product.price)} ₽`,
    inCartQty > 0 ? `В корзине: ${inCartQty} шт. (${formatPrice(inCartQty * product.price)} ₽)` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const textHtml = [
    `<b>${escapeHtml(product.name)}</b>`,
    '',
    `📂 Категория: ${escapeHtml(product.categoryName)}`,
    `🏷 Артикул: <code>${escapeHtml(product.code)}</code>`,
    `📦 Наличие: ${statusIcon} ${product.status}`,
    `💰 Цена: <b>${formatPrice(product.price)} ₽</b>`,
    inCartQty > 0
      ? `\n🛒 В корзине: <b>${inCartQty} шт.</b> (${formatPrice(inCartQty * product.price)} ₽)`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const keyboard: BotInlineButton[][] = [
    inCartQty > 0
      ? [
          { text: '➖ 1', callbackData: `m:${product.id}:${backCallback}` },
          { text: `${inCartQty} шт.`, callbackData: 'noop' },
          { text: '➕ 1', callbackData: `a:${product.id}:${backCallback}` },
          { text: '➕ 5', callbackData: `a5:${product.id}:${backCallback}` },
        ]
      : [
          {
            text: `➕ В корзину (${formatPrice(product.price)} ₽)`,
            callbackData: `a:${product.id}:${backCallback}`,
          },
        ],
    [
      { text: '🛒 Корзина', callbackData: 'cart' },
      { text: '↩️ К списку', callbackData: backCallback },
    ],
  ];

  return {
    textHtml,
    textPlain,
    keyboard,
    editMessage: true,
  };
}

function buildCartReply(session: BotSession): BotReply {
  const { count, total, items } = getCartTotals(session);
  const miniAppUrl = getMiniAppUrl();

  if (count === 0) {
    const keyboard: BotInlineButton[][] = [
      [{ text: '📦 Каталог в чате', callbackData: 'cats:0' }],
    ];
    if (miniAppUrl) {
      keyboard.push([{ text: '📱 Открыть Mini App каталог', webAppUrl: miniAppUrl }]);
    }
    keyboard.push([{ text: '🏠 Главное меню', callbackData: 'menu' }]);

    return {
      textHtml:
        '<b>🛒 Корзина пуста</b>\n\nВыберите категорию в чате, напишите название товара или откройте Mini App каталог.',
      textPlain:
        'Корзина пуста.\nВыберите категорию в чате, напишите название товара или откройте Mini App каталог.',
      keyboard,
      editMessage: true,
    };
  }

  const linesPlain: string[] = ['Ваша корзина:', ''];
  const linesHtml: string[] = ['<b>🛒 Ваша корзина</b>', ''];

  const keyboard: BotInlineButton[][] = [];
  items.slice(0, 8).forEach(({ product, qty }, idx) => {
    const lineSum = product.price * qty;
    linesPlain.push(
      `${idx + 1}. ${product.name}\n   ${qty} × ${formatPrice(product.price)} ₽ = ${formatPrice(lineSum)} ₽ (код: ${product.code})`
    );
    linesHtml.push(
      `${idx + 1}. ${escapeHtml(product.name)}\n   ${qty} × ${formatPrice(product.price)} ₽ = <b>${formatPrice(lineSum)} ₽</b>`
    );
    const shortTitle = product.name.length > 18 ? `${product.name.slice(0, 18)}…` : product.name;
    keyboard.push([
      { text: '➖', callbackData: `cm:${product.id}` },
      { text: `${shortTitle} (${qty})`, callbackData: `p:${product.id}:0:0` },
      { text: '➕', callbackData: `ca:${product.id}` },
    ]);
  });

  if (items.length > 8) {
    linesPlain.push(`\n...и ещё позиций: ${items.length - 8}`);
    linesHtml.push(`\n<i>...и ещё позиций: ${items.length - 8}</i>`);
  }

  linesPlain.push(`\nИтого: ${count} шт. на сумму ${formatPrice(total)} ₽`);
  linesHtml.push(`\n<b>Итого: ${count} шт. · ${formatPrice(total)} ₽</b>`);

  keyboard.push([{ text: `✅ Оформить заказ (${formatPrice(total)} ₽)`, callbackData: 'co' }]);
  keyboard.push([
    { text: '🗑 Очистить', callbackData: 'cart_clear' },
    { text: '📦 Каталог', callbackData: 'cats:0' },
  ]);

  return {
    textHtml: linesHtml.join('\n'),
    textPlain: linesPlain.join('\n'),
    keyboard,
    editMessage: true,
  };
}

function buildOrdersHistoryReply(telegramUserId?: number): BotReply {
  if (!telegramUserId) {
    return {
      textHtml:
        '<b>📋 Мои заказы</b>\n\nВ Telegram-боте здесь отображаются заказы из чата и Mini App и их текущий статус сборки.',
      textPlain:
        'Мои заказы.\nВ Telegram-боте здесь отображаются заказы из чата и Mini App и их статус.',
      keyboard: [
        [{ text: '📦 Каталог в чате', callbackData: 'cats:0' }],
        [{ text: '🏠 Главное меню', callbackData: 'menu' }],
      ],
      editMessage: true,
    };
  }

  const orders = listOrdersByTelegramUser(telegramUserId).slice(0, 5);
  if (orders.length === 0) {
    return {
      textHtml: '<b>📋 Мои заказы</b>\n\nУ вас пока нет оформленных заказов.',
      textPlain: 'Мои заказы.\nУ вас пока нет оформленных заказов.',
      keyboard: [
        [{ text: '📦 Каталог в чате', callbackData: 'cats:0' }],
        [{ text: '🏠 Главное меню', callbackData: 'menu' }],
      ],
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
    keyboard: [
      [{ text: '📦 Каталог в чате', callbackData: 'cats:0' }],
      [{ text: '🏠 Главное меню', callbackData: 'menu' }],
    ],
    editMessage: true,
  };
}

function buildInfoReply(): BotReply {
  const miniAppUrl = getMiniAppUrl();
  const keyboard: BotInlineButton[][] = [
    [{ text: '📦 Каталог в чате', callbackData: 'cats:0' }],
  ];
  if (miniAppUrl) {
    keyboard.push([{ text: '📱 Открыть Mini App каталог', webAppUrl: miniAppUrl }]);
  }
  keyboard.push([{ text: '🏠 Главное меню', callbackData: 'menu' }]);

  return {
    textHtml: [
      '<b>📍 СтройМаг 41КМ — условия и защита</b>',
      '',
      '• <b>Самовывоз:</b> МКАД 41 км, строительный рынок (ежедневно 08:30–19:30)',
      '• <b>Доставка:</b> Москва и Московская область в день заказа или на следующий день',
      '• <b>Оплата:</b> наличные, карта при получении или безналичный расчёт',
      '',
      '<b>Защита заказов, чата и Mini App:</b>',
      '• Проверка криптографической подписи Telegram Mini App (HMAC-SHA256) и секрета Webhook',
      '• Цены и наличие сверяются строго по серверному прайсу',
      '• Ограничение частоты запросов и проверка контактов',
    ].join('\n'),
    textPlain: [
      'СтройМаг 41КМ — условия и защита',
      '',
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
      session.checkoutStep = 'none';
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
          'После публикации (кнопка <b>Publish</b>) адрес станет публичным, и Mini App заработает автоматически. А весь каталог из 15 категорий (2 161 товар) уже работает прямо здесь в чате:',
        ].join('\n'),
        textPlain:
          'Mini App откроется после публикации (Publish) — сейчас тестовый сервер закрыт авторизацией Google. Весь каталог уже работает прямо в чате.',
        keyboard: [
          [{ text: '📦 Каталог в чате (15 категорий)', callbackData: 'cats:0' }],
          [{ text: '🔍 Поиск товара', callbackData: 'search_hint' }],
          [{ text: '🏠 Главное меню', callbackData: 'menu' }],
        ],
        editMessage: true,
      };
    }

    if (cb === 'orders') {
      return buildOrdersHistoryReply(params.telegramUserId);
    }

    if (cb === 'search_hint') {
      session.checkoutStep = 'none';
      return buildSearchReply('', 0);
    }

    if (cb.startsWith('cats:')) {
      session.checkoutStep = 'none';
      const page = Number.parseInt(cb.slice(5), 10) || 0;
      return buildCategoriesReply(page);
    }

    if (cb.startsWith('tf:')) {
      const catIdx = Number.parseInt(cb.slice(3), 10) || 0;
      session.inStockOnly = !session.inStockOnly;
      const reply = buildCategoryProductsReply(session, catIdx, 0);
      reply.toastText = session.inStockOnly ? 'Показаны только товары в наличии' : 'Показаны все товары';
      return reply;
    }

    if (cb.startsWith('c:')) {
      session.checkoutStep = 'none';
      const [, catIdxStr, pageStr] = cb.split(':');
      const catIdx = Number.parseInt(catIdxStr, 10) || 0;
      const page = Number.parseInt(pageStr, 10) || 0;
      return buildCategoryProductsReply(session, catIdx, page);
    }

    if (cb.startsWith('sr:')) {
      const page = Number.parseInt(cb.slice(3), 10) || 0;
      return buildSearchReply(session.lastSearchQuery, page);
    }

    if (cb.startsWith('p:')) {
      const [, prodIdStr, catIdxStr, pageStr] = cb.split(':');
      const prodId = Number.parseInt(prodIdStr, 10);
      const backCb = `c:${Number.parseInt(catIdxStr, 10) || 0}:${Number.parseInt(pageStr, 10) || 0}`;
      return buildProductCardReply(session, prodId, backCb);
    }

    if (cb === 'ps:' || cb.startsWith('ps:')) {
      const [, prodIdStr, pageStr] = cb.split(':');
      const prodId = Number.parseInt(prodIdStr, 10);
      const backCb = `sr:${Number.parseInt(pageStr, 10) || 0}`;
      return buildProductCardReply(session, prodId, backCb);
    }

    if (cb.startsWith('a5:') || cb.startsWith('a:') || cb.startsWith('m:')) {
      const isAdd5 = cb.startsWith('a5:');
      const isMinus = cb.startsWith('m:');
      const rest = isAdd5 ? cb.slice(3) : cb.slice(2);
      const firstColon = rest.indexOf(':');
      const prodIdStr = firstColon >= 0 ? rest.slice(0, firstColon) : rest;
      const backCb = firstColon >= 0 ? rest.slice(firstColon + 1) : 'cats:0';
      const prodId = Number.parseInt(prodIdStr, 10);
      const { products } = getCatalog();
      const product = products.find((p) => p.id === prodId);

      if (product) {
        const prevQty = session.cart.get(product.code) || 0;
        const delta = isMinus ? -1 : isAdd5 ? 5 : 1;
        const nextQty = Math.min(Math.max(prevQty + delta, 0), 500);
        if (nextQty === 0) {
          session.cart.delete(product.code);
        } else {
          session.cart.set(product.code, nextQty);
        }
        const reply = buildProductCardReply(session, prodId, backCb);
        reply.toastText = isMinus
          ? `Количество: ${nextQty} шт.`
          : `В корзине: ${product.name.slice(0, 24)} (${nextQty} шт.)`;
        return reply;
      }
    }

    if (cb === 'cart') {
      session.checkoutStep = 'none';
      return buildCartReply(session);
    }

    if (cb === 'cart_clear') {
      session.cart.clear();
      return { ...buildCartReply(session), toastText: 'Корзина очищена' };
    }

    if (cb.startsWith('ca:') || cb.startsWith('cm:')) {
      const prodId = Number.parseInt(cb.slice(3), 10);
      const { products } = getCatalog();
      const product = products.find((p) => p.id === prodId);
      if (product) {
        const prev = session.cart.get(product.code) || 0;
        const next = cb.startsWith('ca:') ? Math.min(prev + 1, 500) : Math.max(prev - 1, 0);
        if (next === 0) {
          session.cart.delete(product.code);
        } else {
          session.cart.set(product.code, next);
        }
      }
      return buildCartReply(session);
    }

    if (cb === 'co') {
      const { count } = getCartTotals(session);
      if (count === 0) {
        return buildCartReply(session);
      }
      session.checkoutStep = 'delivery_method';
      return {
        textHtml:
          '<b>🚚 Способ получения заказа</b>\n\nВыберите самовывоз со склада (МКАД 41 км) или доставку по Москве и МО:',
        textPlain:
          'Выберите способ получения заказа: самовывоз (МКАД 41 км) или доставка по Москве и МО.',
        keyboard: [
          [{ text: '🏭 Самовывоз (МКАД 41 км)', callbackData: 'co_p' }],
          [{ text: '🚚 Доставка на объект', callbackData: 'co_d' }],
          [{ text: '↩️ Вернуться в корзину', callbackData: 'cart' }],
        ],
        editMessage: true,
      };
    }

    if (cb === 'co_p' || cb === 'co_d') {
      session.deliveryMethod = cb === 'co_d' ? 'delivery' : 'pickup';
      session.checkoutStep = 'contact';
      return {
        textHtml:
          '<b>👤 Контактные данные</b>\n\nОтправьте одним сообщением ваше <b>имя и телефон</b>.\nНапример: <code>Алексей, +7 926 555-12-34</code>',
        textPlain:
          'Отправьте одним сообщением ваше имя и телефон.\nНапример: Алексей, +7 926 555-12-34',
        keyboard: [[{ text: '❌ Отменить оформление', callbackData: 'cart' }]],
        editMessage: true,
      };
    }
  }

  const rawText = sanitizeText(params.text || '', 300);
  const lower = rawText.toLowerCase();

  if (lower === '/start' || lower === 'меню' || lower === '/menu') {
    session.checkoutStep = 'none';
    return buildMainMenuReply(session);
  }

  if (lower === '/catalog' || lower === 'каталог') {
    session.checkoutStep = 'none';
    const reply = buildCategoriesReply(0);
    reply.editMessage = false;
    return reply;
  }

  if (lower === '/cart' || lower === 'корзина') {
    session.checkoutStep = 'none';
    const reply = buildCartReply(session);
    reply.editMessage = false;
    return reply;
  }

  if (lower === '/orders' || lower === 'заказы') {
    session.checkoutStep = 'none';
    const reply = buildOrdersHistoryReply(params.telegramUserId);
    reply.editMessage = false;
    return reply;
  }

  if (lower === '/help' || lower === 'помощь') {
    const reply = buildInfoReply();
    reply.editMessage = false;
    return reply;
  }

  if (lower === '/search') {
    session.checkoutStep = 'none';
    return buildSearchReply('', 0);
  }

  if (lower.startsWith('/search ')) {
    session.checkoutStep = 'none';
    const q = rawText.slice(8).trim();
    session.lastSearchQuery = q;
    return buildSearchReply(q, 0);
  }

  if (session.checkoutStep === 'contact') {
    const parts = rawText
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    let name = parts[0] || '';
    let phoneRaw = parts[1] || '';

    if (!phoneRaw) {
      const phoneMatch = rawText.match(/(\+?\d[\d\s\-()]{8,20}\d)/);
      if (phoneMatch) {
        phoneRaw = phoneMatch[1];
        name = rawText.replace(phoneMatch[1], '').replace(/[,;]/g, ' ').trim();
      }
    }

    const validPhone = sanitizePhone(phoneRaw);
    if (name.length < 2 || !validPhone) {
      return {
        textHtml:
          '⚠️ Не удалось распознать имя и телефон.\nУкажите имя и номер (от 10 цифр), например: <code>Иван, +7 999 123-45-67</code>',
        textPlain:
          'Укажите имя и номер телефона (от 10 цифр), например: Иван, +7 999 123-45-67',
        keyboard: [[{ text: '❌ Отменить оформление', callbackData: 'cart' }]],
      };
    }

    session.customerName = name;
    session.phone = validPhone;

    if (session.deliveryMethod === 'delivery') {
      session.checkoutStep = 'address';
      return {
        textHtml:
          '<b>📍 Адрес доставки</b>\n\nНапишите адрес доставки (город/улица/дом/ориентир):',
        textPlain: 'Напишите адрес доставки (город/улица/дом/ориентир):',
        keyboard: [[{ text: '❌ Отменить оформление', callbackData: 'cart' }]],
      };
    }

    const items = Array.from(session.cart.entries()).map(([code, quantity]) => ({ code, quantity }));
    const created = createStoreOrder({
      items,
      customerName: session.customerName,
      phone: session.phone,
      deliveryMethod: 'pickup',
      source: params.source,
      telegramUserId: params.telegramUserId,
      telegramUsername: params.telegramUsername,
      telegramVerified: params.source === 'telegram_bot',
    });

    session.checkoutStep = 'none';
    if (!created.ok) {
      return {
        textHtml: `⚠️ ${escapeHtml(created.error)}`,
        textPlain: created.error,
        keyboard: [[{ text: '🛒 Вернуться в корзину', callbackData: 'cart' }]],
      };
    }

    session.cart.clear();
    return {
      orderId: created.order.id,
      textHtml: [
        `<b>✅ Заказ #${escapeHtml(created.order.id)} принят!</b>`,
        '',
        `👤 Получатель: ${escapeHtml(created.order.customerName)}`,
        `📞 Телефон: ${escapeHtml(created.order.phone)}`,
        `🏭 Способ: ${escapeHtml(created.order.address)}`,
        `📦 Позиций: ${created.order.totalUnits} шт. на сумму <b>${formatPrice(created.order.totalAmount)} ₽</b>`,
        '',
        'Менеджер свяжется с вами для подтверждения резерва на складе.',
      ].join('\n'),
      textPlain: [
        `Заказ #${created.order.id} принят!`,
        `Получатель: ${created.order.customerName}`,
        `Телефон: ${created.order.phone}`,
        `Способ: ${created.order.address}`,
        `Позиций: ${created.order.totalUnits} шт. на сумму ${formatPrice(created.order.totalAmount)} ₽`,
      ].join('\n'),
      keyboard: [
        [{ text: '📋 Мои заказы', callbackData: 'orders' }],
        [{ text: '📦 Новый заказ в каталоге', callbackData: 'cats:0' }],
        [{ text: '🏠 Главное меню', callbackData: 'menu' }],
      ],
    };
  }

  if (session.checkoutStep === 'address') {
    const address = sanitizeText(rawText, 200);
    if (address.length < 5) {
      return {
        textHtml: '⚠️ Укажите более подробный адрес доставки (минимум 5 символов).',
        textPlain: 'Укажите более подробный адрес доставки (минимум 5 символов).',
        keyboard: [[{ text: '❌ Отменить оформление', callbackData: 'cart' }]],
      };
    }

    const items = Array.from(session.cart.entries()).map(([code, quantity]) => ({ code, quantity }));
    const created = createStoreOrder({
      items,
      customerName: session.customerName,
      phone: session.phone,
      deliveryMethod: 'delivery',
      address,
      source: params.source,
      telegramUserId: params.telegramUserId,
      telegramUsername: params.telegramUsername,
      telegramVerified: params.source === 'telegram_bot',
    });

    session.checkoutStep = 'none';
    if (!created.ok) {
      return {
        textHtml: `⚠️ ${escapeHtml(created.error)}`,
        textPlain: created.error,
        keyboard: [[{ text: '🛒 Вернуться в корзину', callbackData: 'cart' }]],
      };
    }

    session.cart.clear();
    return {
      orderId: created.order.id,
      textHtml: [
        `<b>✅ Заказ #${escapeHtml(created.order.id)} принят!</b>`,
        '',
        `👤 Получатель: ${escapeHtml(created.order.customerName)}`,
        `📞 Телефон: ${escapeHtml(created.order.phone)}`,
        `🚚 Доставка: ${escapeHtml(created.order.address)}`,
        `📦 Позиций: ${created.order.totalUnits} шт. на сумму <b>${formatPrice(created.order.totalAmount)} ₽</b>`,
        '',
        'Менеджер свяжется с вами для уточнения времени доставки.',
      ].join('\n'),
      textPlain: [
        `Заказ #${created.order.id} принят!`,
        `Получатель: ${created.order.customerName}`,
        `Телефон: ${created.order.phone}`,
        `Доставка: ${created.order.address}`,
        `Позиций: ${created.order.totalUnits} шт. на сумму ${formatPrice(created.order.totalAmount)} ₽`,
      ].join('\n'),
      keyboard: [
        [{ text: '📋 Мои заказы', callbackData: 'orders' }],
        [{ text: '📦 Новый заказ в каталоге', callbackData: 'cats:0' }],
        [{ text: '🏠 Главное меню', callbackData: 'menu' }],
      ],
    };
  }

  session.lastSearchQuery = rawText;
  return buildSearchReply(rawText, 0);
}

export async function simulateBotStep(params: {
  sessionId: string;
  text?: string;
  callbackData?: string;
}): Promise<BotSimulateResponse> {
  const safeSessionId = `sim:${sanitizeText(params.sessionId, 64) || 'default'}`;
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

  const totals = getCartTotals(session);
  return {
    messages: session.simHistory.slice(-24),
    cartCount: totals.count,
    cartTotal: totals.total,
    lastOrderId: reply.orderId,
  };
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

  await callTelegramApi('sendMessage', {
    chat_id: order.telegramUserId,
    text: lines.join('\n'),
    parse_mode: 'HTML',
    reply_markup: toTelegramMarkup([
      [{ text: '📋 Мои заказы', callbackData: 'orders' }],
      [{ text: '📦 Каталог в чате', callbackData: 'cats:0' }],
    ]),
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
      { command: 'start', description: 'Главное меню (чат и Mini App)' },
      { command: 'catalog', description: 'Каталог в чате (15 категорий)' },
      { command: 'search', description: 'Поиск по названию или коду' },
      { command: 'cart', description: 'Корзина и оформление заказа' },
      { command: 'orders', description: 'Мои заказы и статусы' },
      { command: 'help', description: 'Доставка, самовывоз и помощь' },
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
    `Telegram-бот @${runtimeState.botUsername} запущен (чат-каталог + Mini App).`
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
}
