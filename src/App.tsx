import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  ExternalLink,
  Layers,
  Phone,
  Search,
  Send,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  X,
} from 'lucide-react';
import type { CartItem, CategoryMeta, Product, ServerCartResponse } from '../shared/types';
import { formatRubles } from './lib/format';
import {
  getInitialMiniAppCategory,
  getInitialMiniAppView,
  getTelegramWebApp,
  isLaunchedAsMiniApp,
} from './lib/telegram';
import { AdminConsoleView } from './components/AdminConsoleView';
import { AssistantEmbedView } from './components/AssistantEmbedView';
import { BotSimulatorView } from './components/BotSimulatorView';
import { StroymagLogoMark } from './components/CategoryArtwork';
import { MiniAppCartSheet } from './components/MiniAppCartSheet';
import { MiniAppCatalog } from './components/MiniAppCatalog';

type ActiveTab = 'miniapp' | 'bot' | 'assistant' | 'admin';

const SIM_SID_KEY = 'stroymag_sim_sid';
const CART_CACHE_KEY = 'stroymag_cart_v1';
const UI_STATE_KEY = 'stroymag_ui_state_v1';

function getOrCreateSimSessionId(): string {
  try {
    const localVal = window.localStorage.getItem(SIM_SID_KEY);
    if (localVal && /^[a-zA-Z0-9_-]{4,64}$/.test(localVal)) {
      return localVal;
    }
    const legacyVal = window.sessionStorage.getItem(SIM_SID_KEY);
    if (legacyVal && /^[a-zA-Z0-9_-]{4,64}$/.test(legacyVal)) {
      window.localStorage.setItem(SIM_SID_KEY, legacyVal);
      return legacyVal;
    }
    const created = `web-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    window.localStorage.setItem(SIM_SID_KEY, created);
    return created;
  } catch {
    return `web-${Date.now()}`;
  }
}

function loadCachedCart(): CartItem[] {
  try {
    const raw = window.localStorage.getItem(CART_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (i): i is CartItem =>
        Boolean(i) &&
        typeof i.quantity === 'number' &&
        i.quantity > 0 &&
        Boolean(i.product) &&
        typeof i.product.code === 'string' &&
        typeof i.product.price === 'number'
    );
  } catch {
    return [];
  }
}

function saveCachedCart(items: CartItem[]): void {
  try {
    window.localStorage.setItem(CART_CACHE_KEY, JSON.stringify(items));
  } catch {
    // ignore quota errors
  }
}

function loadSavedUiState(): { tab: ActiveTab; category: string; search: string } {
  const urlCat = getInitialMiniAppCategory();
  try {
    const raw = window.localStorage.getItem(UI_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        tab?: string;
        category?: string;
        search?: string;
      };
      const tab: ActiveTab =
        parsed.tab === 'bot' || parsed.tab === 'assistant' || parsed.tab === 'admin'
          ? parsed.tab
          : 'miniapp';
      const category =
        urlCat !== 'all'
          ? urlCat
          : typeof parsed.category === 'string' && parsed.category
          ? parsed.category
          : 'all';
      const search = typeof parsed.search === 'string' ? parsed.search : '';
      return { tab, category, search };
    }
  } catch {
    // fallback to defaults
  }
  return { tab: 'miniapp', category: urlCat, search: '' };
}

export default function App() {
  const [standaloneMiniApp] = useState<boolean>(() => isLaunchedAsMiniApp());
  const [initialUi] = useState(() => loadSavedUiState());
  const [selectedCategory, setSelectedCategory] = useState<string>(initialUi.category);
  const [activeTab, setActiveTab] = useState<ActiveTab>(initialUi.tab);
  const [searchQuery, setSearchQuery] = useState<string>(initialUi.search);
  const [categories, setCategories] = useState<CategoryMeta[]>([]);
  const [totalCatalogItems, setTotalCatalogItems] = useState<number>(2161);
  const [botUsername, setBotUsername] = useState<string | null>(null);
  const [botMode, setBotMode] = useState<string>('polling');
  const [miniAppPublic, setMiniAppPublic] = useState<boolean>(false);
  const [adminToken, setAdminToken] = useState<string | null>(null);

  const [simSessionId, setSimSessionId] = useState<string>(() => getOrCreateSimSessionId());
  const [cart, setCart] = useState<CartItem[]>(() =>
    isLaunchedAsMiniApp() ? [] : loadCachedCart()
  );
  const [cartOpen, setCartOpen] = useState<boolean>(() => getInitialMiniAppView() === 'cart');

  const restoredLocalRef = useRef<boolean>(false);
  const clearedExplicitlyRef = useRef<boolean>(false);

  useEffect(() => {
    if (!standaloneMiniApp) {
      saveCachedCart(cart);
    }
  }, [cart, standaloneMiniApp]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        UI_STATE_KEY,
        JSON.stringify({
          tab: activeTab,
          category: selectedCategory,
          search: searchQuery,
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [activeTab, selectedCategory, searchQuery]);

  const refreshCartFromServer = useCallback(
    async (sid = simSessionId) => {
      try {
        const tgInitData = getTelegramWebApp()?.initData || '';
        const res = await fetch('/api/cart/read', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(tgInitData ? { telegramInitData: tgInitData } : { sessionId: sid }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as ServerCartResponse;
        if (!Array.isArray(data.items)) return;

        if (data.items.length > 0) {
          restoredLocalRef.current = true;
          setCart(data.items);
          return;
        }

        // If anonymous browser had a saved guest cart and server session was empty (e.g. fresh server),
        // restore cached guest items onto the server automatically without login.
        if (!tgInitData && !restoredLocalRef.current && !clearedExplicitlyRef.current) {
          restoredLocalRef.current = true;
          const cached = loadCachedCart();
          if (cached.length > 0) {
            let latest: ServerCartResponse | null = null;
            for (const entry of cached) {
              const syncRes = await fetch('/api/cart/item', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  sessionId: sid,
                  code: entry.product.code,
                  quantity: entry.quantity,
                  via: entry.addedVia === 'chat' ? 'chat' : 'miniapp',
                }),
              });
              if (syncRes.ok) {
                latest = (await syncRes.json()) as ServerCartResponse;
              }
            }
            if (latest && Array.isArray(latest.items)) {
              setCart(latest.items);
            }
            return;
          }
        }

        restoredLocalRef.current = true;
        setCart([]);
      } catch {
        // Ignore transient offline errors
      }
    },
    [simSessionId]
  );

  useEffect(() => {
    const webApp = getTelegramWebApp();
    webApp?.ready?.();
    webApp?.expand?.();

    void refreshCartFromServer();

    fetch('/api/categories')
      .then((res) => res.json())
      .then((json: { categories?: CategoryMeta[]; totalItems?: number }) => {
        if (Array.isArray(json.categories)) {
          setCategories(json.categories);
        }
        if (typeof json.totalItems === 'number') {
          setTotalCatalogItems(json.totalItems);
        }
      })
      .catch(() => {});

    fetch('/api/health')
      .then((res) => res.json())
      .then(
        (json: {
          botUsername?: string | null;
          botMode?: string;
          miniAppPubliclyReachable?: boolean;
        }) => {
          setBotUsername(json.botUsername || null);
          if (json.botMode) setBotMode(json.botMode);
          if (typeof json.miniAppPubliclyReachable === 'boolean') {
            setMiniAppPublic(json.miniAppPubliclyReachable);
          }
        }
      )
      .catch(() => {});
  }, [refreshCartFromServer]);

  const cartQuantities = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of cart) {
      map[item.product.code] = item.quantity;
    }
    return map;
  }, [cart]);

  const cartCount = useMemo(
    () => cart.reduce((acc, item) => acc + item.quantity, 0),
    [cart]
  );

  const cartTotal = useMemo(
    () => cart.reduce((acc, item) => acc + item.product.price * item.quantity, 0),
    [cart]
  );

  const syncCartItemOnServer = async (code: string, delta: number) => {
    try {
      const tgInitData = getTelegramWebApp()?.initData || '';
      const res = await fetch('/api/cart/item', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(tgInitData ? { telegramInitData: tgInitData } : { sessionId: simSessionId }),
          code,
          delta,
          via: 'miniapp',
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as ServerCartResponse;
      if (Array.isArray(data.items)) {
        setCart(data.items);
      }
    } catch {
      // Keep optimistic state if offline
    }
  };

  const handleAddToCart = (product: Product) => {
    clearedExplicitlyRef.current = false;
    setCart((prev) => {
      const existing = prev.find((i) => i.product.code === product.code);
      if (existing) {
        return prev.map((i) =>
          i.product.code === product.code
            ? {
                ...i,
                quantity: Math.min(i.quantity + 1, 500),
                addedVia: i.addedVia === 'chat' ? 'both' : i.addedVia || 'miniapp',
              }
            : i
        );
      }
      return [...prev, { product, quantity: 1, addedVia: 'miniapp' }];
    });
    void syncCartItemOnServer(product.code, 1);
  };

  const handleUpdateQty = (code: string, delta: number) => {
    clearedExplicitlyRef.current = false;
    setCart((prev) =>
      prev
        .map((i) =>
          i.product.code === code
            ? {
                ...i,
                quantity: Math.min(Math.max(i.quantity + delta, 0), 500),
                addedVia: i.addedVia === 'chat' ? 'both' : i.addedVia || 'miniapp',
              }
            : i
        )
        .filter((i) => i.quantity > 0)
    );
    void syncCartItemOnServer(code, delta);
  };

  const handleClearCart = () => {
    clearedExplicitlyRef.current = true;
    setCart([]);
    saveCachedCart([]);
    const tgInitData = getTelegramWebApp()?.initData || '';
    void fetch('/api/cart/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        tgInitData ? { telegramInitData: tgInitData } : { sessionId: simSessionId }
      ),
    }).catch(() => {});
  };

  const handleResetSimSession = () => {
    clearedExplicitlyRef.current = true;
    const next = `web-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      window.localStorage.setItem(SIM_SID_KEY, next);
    } catch {
      // ignore storage failure
    }
    setCart([]);
    saveCachedCart([]);
    setSimSessionId(next);
  };

  const handleOpenMiniApp = (categorySlug?: string, openCart?: boolean) => {
    setSelectedCategory(categorySlug || 'all');
    setActiveTab('miniapp');
    if (openCart) {
      void refreshCartFromServer();
      setCartOpen(true);
    }
  };

  const handleOpenCart = () => {
    void refreshCartFromServer();
    setCartOpen(true);
  };

  const handleHeaderSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveTab('miniapp');
  };

  if (standaloneMiniApp) {
    return (
      <div className="min-h-screen bg-white text-[#1D222B]">
        <MiniAppCatalog
          categories={categories}
          totalCatalogItems={totalCatalogItems}
          selectedCategory={selectedCategory}
          onSelectCategory={setSelectedCategory}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          cartQuantities={cartQuantities}
          cartCount={cartCount}
          cartTotal={cartTotal}
          onOpenCart={handleOpenCart}
          onAddToCart={handleAddToCart}
          onUpdateQty={handleUpdateQty}
          standaloneMiniApp
        />

        {cartCount > 0 && (
          <div className="fixed bottom-0 left-0 right-0 z-40 px-4 py-3 bg-gradient-to-t from-white via-white to-transparent">
            <div className="max-w-lg mx-auto">
              <button
                type="button"
                onClick={handleOpenCart}
                className="w-full min-h-[48px] px-5 rounded-xl bg-[#EBD142] hover:bg-[#DFC32E] text-[#1D222B] text-sm font-bold flex items-center justify-between shadow-lg shadow-black/15 cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <ShoppingCart className="w-4 h-4" />
                  <span>Корзина ({cartCount} шт.)</span>
                </span>
                <span className="font-mono tabular-nums">{formatRubles(cartTotal)}</span>
              </button>
            </div>
          </div>
        )}

        <MiniAppCartSheet
          open={cartOpen}
          items={cart}
          sessionId={simSessionId}
          onClose={() => setCartOpen(false)}
          onUpdateQty={handleUpdateQty}
          onClearCart={handleClearCart}
          onOpenMiniAppCatalog={() => setActiveTab('miniapp')}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#1D222B]">
      {/* Terracotta Top Strip (Desktop & Tablet) + Compact Sticky Mobile Top Bar */}
      <header className="sticky top-0 z-30 shadow-xs">
        <div className="bg-[#CE3804] text-white">
          <div className="max-w-[1380px] mx-auto px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-4 min-h-[52px]">
            {/* Left: Mode Navigation on Desktop/Tablet, Brand on Mobile */}
            <div className="flex items-center gap-2 sm:gap-5 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('all');
                  setActiveTab('miniapp');
                }}
                className="md:hidden font-extrabold text-sm tracking-tight text-white truncate cursor-pointer"
              >
                ТД СтройМаг 41КМ
              </button>

              <nav aria-label="Основная навигация" className="hidden md:flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('miniapp')}
                  className={`min-h-[38px] px-3.5 rounded-md text-xs lg:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    activeTab === 'miniapp'
                      ? 'bg-black/20 text-white'
                      : 'text-white/90 hover:bg-white/10'
                  }`}
                >
                  Каталог Mini App
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('bot')}
                  className={`min-h-[38px] px-3.5 rounded-md text-xs lg:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    activeTab === 'bot'
                      ? 'bg-black/20 text-white'
                      : 'text-white/90 hover:bg-white/10'
                  }`}
                >
                  TG-бот
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('assistant')}
                  className={`min-h-[38px] px-3.5 rounded-md text-xs lg:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    activeTab === 'assistant'
                      ? 'bg-black/20 text-white'
                      : 'text-white/90 hover:bg-white/10'
                  }`}
                >
                  ИИ-ассистент
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('admin')}
                  className={`min-h-[38px] px-3.5 rounded-md text-xs lg:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    activeTab === 'admin'
                      ? 'bg-black/20 text-white'
                      : 'text-white/90 hover:bg-white/10'
                  }`}
                >
                  Заказы и защита
                </button>
              </nav>

              <span className="hidden xl:inline text-xs text-white/85 truncate">
                г. Москва, Калужское шоссе, рынок «Славянский мир» · Пн–Вс 08:30–19:30
              </span>
            </div>

            {/* Right: Signature Mustard Yellow Cart CTA (Mini App Cart) */}
            <button
              type="button"
              onClick={handleOpenCart}
              className="min-h-[42px] sm:min-h-[46px] px-3.5 sm:px-5 bg-[#EBD142] hover:bg-[#DFC32E] text-[#1D222B] text-xs sm:text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer md:rounded-none rounded-lg my-1 md:my-0"
            >
              <ShoppingCart className="w-4 h-4 shrink-0" />
              <span>
                {cartCount > 0
                  ? `${cartCount} шт. · ${formatRubles(cartTotal)}`
                  : 'корзина пуста'}
              </span>
            </button>
          </div>
        </div>

        {/* White Brand & Search Bar Row */}
        <div className="bg-white border-b border-[#E5E7EB]">
          <div className="max-w-[1380px] mx-auto px-3 sm:px-6 lg:px-8 py-2.5 flex flex-wrap md:flex-nowrap items-center justify-between gap-3 lg:gap-6">
            {/* Brand Emblem */}
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('all');
                setSearchQuery('');
                setActiveTab('miniapp');
              }}
              className="hidden md:flex items-center gap-2.5 text-left shrink-0 cursor-pointer"
            >
              <StroymagLogoMark className="w-11 h-9 shrink-0" />
              <div>
                <div className="text-xs font-extrabold uppercase tracking-tight text-[#CE3804] leading-none">
                  ТД СтройМаг 41КМ МКАД
                </div>
                <div className="text-[11px] font-semibold text-[#1D222B] mt-1">
                  Стройматериалы и TG-бот
                </div>
              </div>
            </button>

            {/* Search Bar with Yellow Button (Desktop, Tablet & Mobile) */}
            <form onSubmit={handleHeaderSearch} className="flex-1 min-w-0 flex items-center max-w-xl">
              <div className="relative flex-1">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (activeTab !== 'miniapp') setActiveTab('miniapp');
                  }}
                  placeholder="Поиск по каталогу (Ceresit, SoundGuard, код)..."
                  className="w-full min-h-[40px] pl-3.5 pr-8 rounded-l-lg border border-r-0 border-[#D1D5DB] bg-[#F3F4F6] text-sm text-[#1D222B] placeholder:text-[#6B7280] focus:outline-none focus:border-[#CE3804] focus:bg-white"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Очистить поиск"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-[#6B7280] hover:text-[#1D222B] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                aria-label="Найти товары"
                className="min-h-[40px] px-3.5 rounded-r-lg bg-[#EBD142] hover:bg-[#DFC32E] text-[#1D222B] flex items-center justify-center border border-[#EBD142] cursor-pointer shrink-0"
              >
                <Search className="w-4 h-4" />
              </button>
            </form>

            {/* Right: Store Phone Numbers (Tablets & PC) + Telegram Bot Link */}
            <div className="hidden md:flex items-center gap-3.5 lg:gap-4 shrink-0">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-full border-2 border-[#EBD142] bg-[#FFFDF4] flex items-center justify-center shrink-0">
                  <Phone className="w-4 h-4 text-[#EBD142]" />
                </span>
                <div className="text-xs leading-tight font-mono tabular-nums space-y-0.5">
                  <div>
                    <a
                      href="tel:+79163669442"
                      className="font-bold text-[#1D222B] hover:text-[#CE3804] transition-colors"
                    >
                      +7(916)366-94-42
                    </a>
                  </div>
                  <div>
                    <a
                      href="tel:+79035415993"
                      className="font-bold text-[#1D222B] hover:text-[#CE3804] transition-colors"
                    >
                      +7(903)541-59-93
                    </a>
                  </div>
                </div>
              </div>

              {botUsername && (
                <a
                  href={`https://t.me/${botUsername}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hidden lg:inline-flex min-h-[40px] px-3.5 rounded-lg bg-[#229ED9] hover:bg-[#1B8CC2] text-white text-xs font-bold items-center gap-2 transition-colors"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>@{botUsername}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 bg-white">
        {activeTab === 'miniapp' && (
          <MiniAppCatalog
            categories={categories}
            totalCatalogItems={totalCatalogItems}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            cartQuantities={cartQuantities}
            cartCount={cartCount}
            cartTotal={cartTotal}
            onOpenCart={handleOpenCart}
            onAddToCart={handleAddToCart}
            onUpdateQty={handleUpdateQty}
          />
        )}
        {activeTab === 'bot' && (
          <BotSimulatorView
            sessionId={simSessionId}
            onResetSession={handleResetSimSession}
            botUsername={botUsername}
            botMode={botMode}
            miniAppPubliclyReachable={miniAppPublic}
            categories={categories}
            totalCatalogItems={totalCatalogItems}
            cartCount={cartCount}
            cartTotal={cartTotal}
            onOpenMiniApp={handleOpenMiniApp}
            onOpenCart={handleOpenCart}
            onCartSynced={refreshCartFromServer}
          />
        )}
        {activeTab === 'assistant' && <AssistantEmbedView />}
        {activeTab === 'admin' && (
          <AdminConsoleView
            adminToken={adminToken}
            onSetAdminToken={setAdminToken}
          />
        )}
      </main>

      {/* Sticky Mobile Bottom Cart CTA (when items in cart on Mini App tab) */}
      {activeTab === 'miniapp' && cartCount > 0 && (
        <div className="md:hidden fixed bottom-16 left-0 right-0 z-30 px-3 py-2 bg-gradient-to-t from-white via-white to-transparent">
          <button
            type="button"
            onClick={handleOpenCart}
            className="w-full min-h-[44px] px-4 rounded-xl bg-[#EBD142] text-[#1D222B] text-xs font-bold flex items-center justify-between shadow-md cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingCart className="w-4 h-4" />
              <span>Оформить ({cartCount} шт.)</span>
            </span>
            <span className="font-mono tabular-nums">{formatRubles(cartTotal)}</span>
          </button>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Мобильная навигация"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white border-t border-[#E5E7EB] grid grid-cols-4"
      >
        <button
          type="button"
          onClick={() => setActiveTab('miniapp')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-bold cursor-pointer ${
            activeTab === 'miniapp' ? 'text-[#CE3804]' : 'text-[#6B7280]'
          }`}
        >
          <Layers className="w-5 h-5" />
          <span>Каталог</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('bot')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-bold cursor-pointer ${
            activeTab === 'bot' ? 'text-[#CE3804]' : 'text-[#6B7280]'
          }`}
        >
          <Bot className="w-5 h-5" />
          <span>TG-бот</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('assistant')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-bold cursor-pointer ${
            activeTab === 'assistant' ? 'text-[#CE3804]' : 'text-[#6B7280]'
          }`}
        >
          <Sparkles className="w-5 h-5" />
          <span>ИИ-чат</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('admin')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-bold cursor-pointer ${
            activeTab === 'admin' ? 'text-[#CE3804]' : 'text-[#6B7280]'
          }`}
        >
          <ShieldCheck className="w-5 h-5" />
          <span>Защита</span>
        </button>
      </nav>

      <MiniAppCartSheet
        open={cartOpen}
        items={cart}
        sessionId={simSessionId}
        onClose={() => setCartOpen(false)}
        onUpdateQty={handleUpdateQty}
        onClearCart={handleClearCart}
        onOpenMiniAppCatalog={() => setActiveTab('miniapp')}
      />
    </div>
  );
}
