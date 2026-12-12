import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  X,
} from 'lucide-react';
import type { CartItem, CategoryMeta, Product, ProductsResponse } from '../../shared/types';
import { formatCount, formatRubles } from '../lib/format';
import { getTelegramWebApp } from '../lib/telegram';
import { CategoryIcon } from './CategoryIcon';
import { MiniAppCartSheet } from './MiniAppCartSheet';

interface MiniAppCatalogProps {
  categories: CategoryMeta[];
  totalCatalogItems: number;
  initialCategory?: string;
  standaloneMiniApp?: boolean;
}

export function MiniAppCatalog({
  categories,
  totalCatalogItems,
  initialCategory = 'all',
  standaloneMiniApp = false,
}: MiniAppCatalogProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategory);
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [availability, setAvailability] = useState<'all' | 'in_stock' | 'on_order'>('all');
  const [sort, setSort] = useState<'default' | 'price_asc' | 'price_desc'>('default');
  const [page, setPage] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [data, setData] = useState<ProductsResponse>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 24,
    totalPages: 1,
  });

  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState<boolean>(false);

  const tgWebApp = getTelegramWebApp();
  const tgUser = tgWebApp?.initDataUnsafe?.user;

  useEffect(() => {
    setSelectedCategory(initialCategory || 'all');
    setPage(1);
  }, [initialCategory]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 220);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);

    const params = new URLSearchParams({
      category: selectedCategory,
      search: debouncedSearch,
      availability,
      sort,
      page: String(page),
      pageSize: '24',
    });

    fetch(`/api/products?${params.toString()}`, { signal: controller.signal })
      .then((res) => res.json())
      .then((json: ProductsResponse) => {
        if (!active) return;
        setData(json);
        setLoading(false);
      })
      .catch((err) => {
        if (!active || err?.name === 'AbortError') return;
        setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedCategory, debouncedSearch, availability, sort, page]);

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

  const handleAddToCart = (product: Product) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.product.code === product.code);
      if (existing) {
        return prev.map((i) =>
          i.product.code === product.code
            ? { ...i, quantity: Math.min(i.quantity + 1, 500) }
            : i
        );
      }
      return [...prev, { product, quantity: 1 }];
    });
  };

  const handleUpdateQty = (code: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) =>
          i.product.code === code
            ? { ...i, quantity: Math.min(Math.max(i.quantity + delta, 0), 500) }
            : i
        )
        .filter((i) => i.quantity > 0)
    );
  };

  const activeCategoryMeta = categories.find((c) => c.slug === selectedCategory);

  return (
    <div className="max-w-[1380px] mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 pb-28">
      {/* Mini App Header Banner (compact in standalone Telegram Mini App) */}
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#D95B16]">
            {standaloneMiniApp ? 'Telegram Mini App · СтройМаг 41КМ' : 'Режим Mini App каталога'}
          </div>
          <h1 className="text-lg sm:text-2xl font-extrabold text-[#14181F]">
            {activeCategoryMeta ? activeCategoryMeta.name : 'Каталог 15 категорий'}
          </h1>
        </div>
        {tgUser?.first_name && (
          <div className="text-xs font-medium text-[#5A6270] shrink-0">
            {tgUser.first_name}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] gap-5 items-start">
        {/* Category Rail (horizontal chips on mobile, sidebar on desktop) */}
        <aside className="lg:sticky lg:top-20">
          <div className="bg-white border border-[#E2DFD7] rounded-2xl p-2.5 sm:p-3">
            <div className="hidden lg:flex items-center justify-between px-2 py-1 mb-2">
              <span className="text-xs font-bold uppercase tracking-[0.06em] text-[#5A6270]">
                Категории
              </span>
              <span className="font-mono text-xs text-[#5A6270] tabular-nums">
                {formatCount(totalCatalogItems)}
              </span>
            </div>

            <div className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible pb-1 lg:pb-0">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('all');
                  setPage(1);
                }}
                className={`shrink-0 lg:w-full min-h-[44px] flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-left text-xs sm:text-sm transition-colors cursor-pointer ${
                  selectedCategory === 'all'
                    ? 'bg-[#14181F] text-white font-semibold'
                    : 'text-[#14181F] hover:bg-[#F2F0EA]'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <CategoryIcon slug="all" className="w-4 h-4 shrink-0" />
                  <span className="truncate">Все ({formatCount(totalCatalogItems)})</span>
                </span>
              </button>

              {categories.map((cat) => {
                const active = selectedCategory === cat.slug;
                return (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={() => {
                      setSelectedCategory(cat.slug);
                      setPage(1);
                    }}
                    className={`shrink-0 lg:w-full min-h-[44px] flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-left text-xs sm:text-sm transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#14181F] text-white font-semibold'
                        : 'text-[#14181F] hover:bg-[#F2F0EA]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <CategoryIcon
                        slug={cat.slug}
                        className={`w-4 h-4 shrink-0 ${active ? 'text-[#FF8A4C]' : 'text-[#5A6270]'}`}
                      />
                      <span className="truncate">{cat.shortName}</span>
                    </span>
                    <span
                      className={`font-mono text-xs tabular-nums shrink-0 ${
                        active ? 'text-white/80' : 'text-[#5A6270]'
                      }`}
                    >
                      {cat.totalCount}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Search + Products */}
        <div className="min-w-0">
          <div className="bg-white border border-[#E2DFD7] rounded-2xl p-3 mb-4 space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-[#5A6270] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Поиск: Ceresit, Knauf, SoundGuard, код товара..."
                className="w-full min-h-[44px] pl-10 pr-9 rounded-xl border border-[#D8D4CB] bg-[#FAF9F6] text-sm text-[#14181F] focus:outline-none focus:border-[#14181F] focus:bg-white"
              />
              {searchInput && (
                <button
                  type="button"
                  aria-label="Очистить поиск"
                  onClick={() => setSearchInput('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-[#5A6270] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-xl border border-[#D8D4CB] bg-[#FAF9F6] p-0.5">
                {(
                  [
                    ['all', 'Все'],
                    ['in_stock', 'В наличии'],
                    ['on_order', 'Под заказ'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      setAvailability(val);
                      setPage(1);
                    }}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                      availability === val
                        ? 'bg-[#14181F] text-white'
                        : 'text-[#5A6270] hover:text-[#14181F]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-[#5A6270] tabular-nums">
                  {formatCount(data.total)} поз.
                </span>
                <div className="relative">
                  <ArrowUpDown className="w-3.5 h-3.5 text-[#5A6270] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    aria-label="Сортировка"
                    value={sort}
                    onChange={(e) => {
                      setSort(e.target.value as typeof sort);
                      setPage(1);
                    }}
                    className="min-h-[38px] pl-8 pr-2.5 rounded-xl border border-[#D8D4CB] bg-[#FAF9F6] text-xs font-semibold text-[#14181F] cursor-pointer"
                  >
                    <option value="default">По умолчанию</option>
                    <option value="price_asc">Дешевле</option>
                    <option value="price_desc">Дороже</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="bg-white border border-[#E2DFD7] rounded-2xl p-4 h-[230px] animate-pulse flex flex-col justify-between"
                >
                  <div className="h-16 bg-[#EFECE4] rounded-xl" />
                  <div className="space-y-2">
                    <div className="h-3 w-1/3 bg-[#EFECE4] rounded" />
                    <div className="h-4 w-full bg-[#EFECE4] rounded" />
                  </div>
                  <div className="h-10 bg-[#EFECE4] rounded-xl" />
                </div>
              ))}
            </div>
          ) : data.items.length === 0 ? (
            <div className="bg-white border border-[#E2DFD7] rounded-2xl p-8 text-center">
              <p className="text-sm font-semibold text-[#14181F]">Ничего не найдено</p>
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setAvailability('all');
                  setSelectedCategory('all');
                  setPage(1);
                }}
                className="mt-3 min-h-[44px] px-4 rounded-xl bg-[#14181F] text-white text-xs font-semibold cursor-pointer"
              >
                Сбросить фильтры
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {data.items.map((item) => {
                const qty = cartQuantities[item.code] || 0;
                return (
                  <article
                    key={item.id}
                    className="bg-white border border-[#E2DFD7] rounded-2xl p-4 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2.5">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#5A6270]">
                          <CategoryIcon slug={item.categorySlug} className="w-3.5 h-3.5" />
                          <span className="truncate max-w-[160px]">{item.brandHint || 'СтройМаг 41КМ'}</span>
                        </span>
                        <span className="font-mono text-[11px] text-[#5A6270] tabular-nums">
                          {item.code}
                        </span>
                      </div>

                      <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#5A6270] truncate mb-1">
                        {item.categoryName}
                      </div>
                      <h3 className="text-sm font-semibold text-[#14181F] leading-snug line-clamp-2 min-h-[2.5rem]">
                        {item.name}
                      </h3>
                    </div>

                    <div className="mt-3.5 pt-3 border-t border-[#ECEAE3] flex items-end justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 text-[11px] text-[#5A6270]">
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              item.status === 'В наличии' ? 'bg-emerald-600' : 'bg-amber-600'
                            }`}
                          />
                          <span>{item.status}</span>
                        </div>
                        <div className="text-base font-bold font-mono tabular-nums text-[#14181F]">
                          {formatRubles(item.price)}
                        </div>
                      </div>

                      {qty > 0 ? (
                        <div className="inline-flex items-center h-[42px] rounded-xl border border-[#14181F] bg-[#FAF9F6]">
                          <button
                            type="button"
                            aria-label="Уменьшить"
                            onClick={() => handleUpdateQty(item.code, -1)}
                            className="w-10 h-full flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-2 font-mono text-xs font-bold tabular-nums inline-flex items-center gap-1">
                            <Check className="w-3 h-3 text-emerald-700" />
                            {qty}
                          </span>
                          <button
                            type="button"
                            aria-label="Увеличить"
                            onClick={() => handleUpdateQty(item.code, 1)}
                            className="w-10 h-full flex items-center justify-center cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleAddToCart(item)}
                          className="min-h-[42px] px-3.5 rounded-xl bg-[#14181F] hover:bg-[#D95B16] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                        >
                          <ShoppingBag className="w-3.5 h-3.5" />
                          <span>В корзину</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {data.totalPages > 1 && (
            <div className="mt-5 flex items-center justify-between gap-3 bg-white border border-[#E2DFD7] rounded-2xl px-4 py-2.5">
              <span className="text-xs text-[#5A6270] tabular-nums">
                Стр. <strong className="text-[#14181F]">{data.page}</strong> / {data.totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={data.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="min-h-[40px] px-3 rounded-xl border border-[#D8D4CB] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Назад</span>
                </button>
                <button
                  type="button"
                  disabled={data.page >= data.totalPages}
                  onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                  className="min-h-[40px] px-3 rounded-xl border border-[#D8D4CB] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                >
                  <span>Далее</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Sticky Bottom Mini App Cart Bar */}
      {cartCount > 0 && (
        <div
          className={`fixed left-0 right-0 z-40 px-4 py-3 bg-gradient-to-t from-[#F7F6F2] via-[#F7F6F2] to-transparent ${
            standaloneMiniApp ? 'bottom-0' : 'bottom-16 md:bottom-0'
          }`}
        >
          <div className="max-w-lg mx-auto">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="w-full min-h-[48px] px-5 rounded-xl bg-[#D95B16] hover:bg-[#B84A0E] text-white text-sm font-bold flex items-center justify-between shadow-lg shadow-black/15 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <ShoppingBag className="w-4 h-4" />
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
        onClose={() => setCartOpen(false)}
        onUpdateQty={handleUpdateQty}
        onClearCart={() => setCart([])}
      />
    </div>
  );
}
