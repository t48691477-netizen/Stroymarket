export type AvailabilityStatus = 'В наличии' | 'Под заказ';

export type CategorySlug =
  | 'stroitelno-otdelochnyi-instrument'
  | 'zatirki-i-rasshivki'
  | 'teploizolyatsiya'
  | 'malyarnyi-instrument'
  | 'krepezhnyi-instrument'
  | 'sadovyi-instrument'
  | 'profil-mayaki-ugolki'
  | 'klei-dlya-plitki'
  | 'shtukaturnye-sukhie-smesi'
  | 'gidroizolyatsiya'
  | 'shumoizolyatsiya-soundguard'
  | 'shumoizolyatsiya-tehnosonus'
  | 'sukhie-smesi-dlya-ustroystva-polov'
  | 'shpatlevki'
  | 'ekstrudirovannyi-penopolistirol';

export interface CategoryMeta {
  slug: CategorySlug;
  name: string;
  shortName: string;
  rawCategory: string;
  group: 'Инструмент' | 'Смеси и отделка' | 'Изоляция и профиль';
  totalCount: number;
  inStockCount: number;
  minPrice: number;
  maxPrice: number;
}

export interface Product {
  id: number;
  code: string;
  name: string;
  price: number;
  status: AvailabilityStatus;
  categorySlug: CategorySlug;
  categoryName: string;
  rawCategory: string;
  brandHint: string;
  packHint: string;
}

export interface ProductsResponse {
  items: Product[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export type CartItemSource = 'miniapp' | 'chat' | 'both';

export interface CartItem {
  product: Product;
  quantity: number;
  addedVia?: CartItemSource;
}

export interface ServerCartResponse {
  items: CartItem[];
  totalUnits: number;
  totalAmount: number;
}

export type OrderSource = 'telegram_bot' | 'telegram_webapp' | 'miniapp_preview' | 'simulator';

export type OrderDeliveryMethod = 'pickup' | 'delivery';

export type OrderStatus = 'new' | 'confirmed' | 'assembling' | 'completed' | 'cancelled';

export interface OrderLineItem {
  code: string;
  name: string;
  categoryName: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface StoreOrder {
  id: string;
  createdAt: string;
  status: OrderStatus;
  source: OrderSource;
  deliveryMethod: OrderDeliveryMethod;
  customerName: string;
  phone: string;
  address: string;
  comment: string;
  telegramUserId?: number;
  telegramUsername?: string;
  telegramVerified: boolean;
  items: OrderLineItem[];
  totalAmount: number;
  totalUnits: number;
}

export interface BotInlineButton {
  text: string;
  callbackData?: string;
  webAppUrl?: string;
}

export interface BotMessagePayload {
  id: string;
  sender: 'bot' | 'user';
  text: string;
  timestamp: string;
  inlineKeyboard?: BotInlineButton[][];
}

export interface BotSimulateResponse {
  messages: BotMessagePayload[];
  cartCount: number;
  cartTotal: number;
  lastOrderId?: string;
}

export interface AdminAuthStatus {
  configured: boolean;
  envManaged: boolean;
  authenticated: boolean;
}

export interface SecurityEvent {
  id: string;
  timestamp: string;
  type: 'auth' | 'telegram' | 'order' | 'rate_limit' | 'validation';
  severity: 'info' | 'warning';
  message: string;
}

export interface BotConnectionStatus {
  tokenConfigured: boolean;
  webhookSecretConfigured: boolean;
  botUsername: string;
  mode: 'webhook' | 'polling' | 'unconfigured';
  pollingActive: boolean;
  webhookUrl: string | null;
  lastTelegramSyncAt: string | null;
  lastError: string | null;
  miniAppPubliclyReachable: boolean;
  totalCatalogItems: number;
  totalCategories: number;
}
