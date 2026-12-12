import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  OrderDeliveryMethod,
  OrderLineItem,
  OrderSource,
  OrderStatus,
  StoreOrder,
} from '../shared/types.ts';
import { getCatalog } from './catalog.ts';
import {
  isValidSkuCode,
  recordSecurityEvent,
  sanitizePhone,
  sanitizeText,
} from './security.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const ORDERS_FILE = path.resolve(DATA_DIR, 'orders.json');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

let ordersCache: StoreOrder[] | null = null;

function loadOrders(): StoreOrder[] {
  if (ordersCache) {
    return ordersCache;
  }
  try {
    if (fs.existsSync(ORDERS_FILE)) {
      const raw = fs.readFileSync(ORDERS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        ordersCache = parsed as StoreOrder[];
        return ordersCache;
      }
    }
  } catch {
    // Fall back cleanly if file does not exist or is malformed
  }
  ordersCache = [];
  return ordersCache;
}

function persistOrders(orders: StoreOrder[]): void {
  ensureDataDir();
  const tmpFile = `${ORDERS_FILE}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(orders.slice(0, 500), null, 2), { mode: 0o600 });
  fs.renameSync(tmpFile, ORDERS_FILE);
}

export function listOrders(): StoreOrder[] {
  return [...loadOrders()];
}

export function listOrdersByTelegramUser(telegramUserId: number): StoreOrder[] {
  return loadOrders().filter((o) => o.telegramUserId === telegramUserId);
}

export interface CreateOrderInput {
  items: Array<{ code: string; quantity: number }>;
  customerName: string;
  phone: string;
  deliveryMethod: OrderDeliveryMethod;
  address?: string;
  comment?: string;
  source: OrderSource;
  telegramUserId?: number;
  telegramUsername?: string;
  telegramVerified?: boolean;
}

export function createStoreOrder(
  input: CreateOrderInput
): { ok: true; order: StoreOrder } | { ok: false; error: string } {
  const customerName = sanitizeText(input.customerName, 80);
  if (customerName.length < 2) {
    return { ok: false, error: 'Укажите имя получателя (минимум 2 символа).' };
  }

  const phone = sanitizePhone(input.phone);
  if (!phone) {
    return { ok: false, error: 'Укажите корректный номер телефона (минимум 10 цифр).' };
  }

  const deliveryMethod: OrderDeliveryMethod =
    input.deliveryMethod === 'delivery' ? 'delivery' : 'pickup';
  const address = sanitizeText(input.address || '', 200);
  if (deliveryMethod === 'delivery' && address.length < 5) {
    return { ok: false, error: 'Укажите адрес доставки (улица, дом/объект).' };
  }

  if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 50) {
    return { ok: false, error: 'Корзина пуста или превышает лимит позиций (50).' };
  }

  const { byCode } = getCatalog();
  const merged = new Map<string, number>();

  for (const row of input.items) {
    if (!row || !isValidSkuCode(row.code)) {
      return { ok: false, error: 'Некорректный артикул товара в заказе.' };
    }
    const qty = Number(row.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 500) {
      return { ok: false, error: `Некорректное количество для артикула ${row.code} (допустимо 1–500).` };
    }
    merged.set(row.code, (merged.get(row.code) || 0) + qty);
  }

  const lineItems: OrderLineItem[] = [];
  let totalAmount = 0;
  let totalUnits = 0;

  for (const [code, quantity] of merged.entries()) {
    const product = byCode.get(code);
    if (!product) {
      return { ok: false, error: `Товар с кодом ${code} не найден в каталоге.` };
    }
    const lineTotal = Math.round(product.price * quantity * 100) / 100;
    lineItems.push({
      code: product.code,
      name: product.name,
      categoryName: product.categoryName,
      unitPrice: product.price,
      quantity,
      lineTotal,
    });
    totalAmount += lineTotal;
    totalUnits += quantity;
  }

  totalAmount = Math.round(totalAmount * 100) / 100;
  const orderId = `SM-${Date.now().toString().slice(-6)}-${crypto.randomInt(100, 999)}`;

  const order: StoreOrder = {
    id: orderId,
    createdAt: new Date().toISOString(),
    status: 'new',
    source: input.source,
    deliveryMethod,
    customerName,
    phone,
    address: deliveryMethod === 'pickup' ? 'Самовывоз: СтройМаг 41КМ (МКАД 41 км)' : address,
    comment: sanitizeText(input.comment || '', 300),
    telegramUserId: input.telegramUserId,
    telegramUsername: input.telegramUsername ? sanitizeText(input.telegramUsername, 40) : undefined,
    telegramVerified: Boolean(input.telegramVerified),
    items: lineItems,
    totalAmount,
    totalUnits,
  };

  const orders = loadOrders();
  orders.unshift(order);
  persistOrders(orders);

  recordSecurityEvent(
    'order',
    'info',
    `Создан заказ ${order.id} (${order.totalUnits} шт., ${order.totalAmount} ₽, источник: ${order.source}).`
  );

  return { ok: true, order };
}

const VALID_STATUSES: readonly OrderStatus[] = [
  'new',
  'confirmed',
  'assembling',
  'completed',
  'cancelled',
];

export function updateOrderStatus(
  orderId: string,
  status: string
): { ok: true; order: StoreOrder } | { ok: false; error: string } {
  if (!/^SM-\d{4,8}-\d{3}$/.test(orderId)) {
    return { ok: false, error: 'Некорректный идентификатор заказа.' };
  }
  if (!VALID_STATUSES.includes(status as OrderStatus)) {
    return { ok: false, error: 'Недопустимый статус заказа.' };
  }
  const orders = loadOrders();
  const target = orders.find((o) => o.id === orderId);
  if (!target) {
    return { ok: false, error: 'Заказ не найден.' };
  }
  target.status = status as OrderStatus;
  persistOrders(orders);
  recordSecurityEvent('order', 'info', `Статус заказа ${orderId} изменён на «${status}».`);
  return { ok: true, order: target };
}
