import { useEffect, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  LayoutGrid,
  List,
  Minus,
  Phone,
  Plus,
  Search,
  ShoppingCart,
  X,
} from 'lucide-react';
import type { CategoryMeta, CategorySlug, Product, ProductsResponse } from '../../shared/types';
import { formatCount, formatRubles } from '../lib/format';
import { getTelegramWebApp } from '../lib/telegram';
import { GroupArtwork } from './CategoryArtwork';
import { CategoryIcon } from './CategoryIcon';

interface MiniAppCatalogProps {
  categories: CategoryMeta[];
  totalCatalogItems: number;
  selectedCategory: string;
  onSelectCategory: (slug: string) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  cartQuantities: Record<string, number>;
  cartCount?: number;
  cartTotal?: number;
  onOpenCart?: () => void;
  onAddToCart: (product: Product) => void;
  onUpdateQty: (code: string, delta: number) => void;
  standaloneMiniApp?: boolean;
}

interface GroupBlock {
  key: 'mixes' | 'insulation' | 'tools';
  title: string;
  slugs: CategorySlug[];
}

const SHOWCASE_GROUPS: readonly GroupBlock[] = [
  {
    key: 'mixes',
    title: 'Сухие строительные смеси',
    slugs: [
      'zatirki-i-rasshivki',
      'klei-dlya-plitki',
      'shtukaturnye-sukhie-smesi',
      'sukhie-smesi-dlya-ustroystva-polov',
      'shpatlevki',
    ],
  },
  {
    key: 'insulation',
    title: 'Изоляция, профиль и защита',
    slugs: [
      'teploizolyatsiya',
      'profil-mayaki-ugolki',
      'gidroizolyatsiya',
      'shumoizolyatsiya-soundguard',
      'shumoizolyatsiya-tehnosonus',
      'ekstrudirovannyi-penopolistirol',
    ],
  },
  {
    key: 'tools',
    title: 'Строительный и садовый инструмент',
    slugs: [
      'stroitelno-otdelochnyi-instrument',
      'malyarnyi-instrument',
      'krepezhnyi-instrument',
      'sadovyi-instrument',
    ],
  },
];

export function MiniAppCatalog({
  categories,
  totalCatalogItems,
  selectedCategory,
  onSelectCategory,
  searchQuery,
  onSearchChange,
  cartQuantities,
  cartCount = 0,
  cartTotal = 0,
  onOpenCart,
  onAddToCart,
  onUpdateQty,
  standaloneMiniApp = false,
}: MiniAppCatalogProps) {
  const CATALOG_PREFS_KEY = 'stroymag_catalog_prefs_v1';
  const [initialPrefs] = useState(() => {
    try {
      const raw = window.localStorage.getItem(CATALOG_PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          availability?: string;
          sort?: string;
          viewMode?: string;
        };
        return {
          availability:
            parsed.availability === 'in_stock' || parsed.availability === 'on_order'
              ? (parsed.availability as 'in_stock' | 'on_order')
              : ('all' as const),
          sort:
            parsed.sort === 'price_asc' || parsed.sort === 'price_desc'
              ? (parsed.sort as 'price_asc' | 'price_desc')
              : ('default' as const),
          viewMode: parsed.viewMode === 'table' ? ('table' as const) : ('grid' as const),
        };
      }
    } catch {
      // ignore storage errors
    }
    return {
      availability: 'all' as const,
      sort: 'default' as const,
      viewMode: 'grid' as const,
    };
  });

  const [debouncedSearch, setDebouncedSearch] = useState<string>(searchQuery);
  const [availability, setAvailability] = useState<'all' | 'in_stock' | 'on_order'>(
    initialPrefs.availability
  );
  const [sort, setSort] = useState<'default' | 'price_asc' | 'price_desc'>(initialPrefs.sort);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>(initialPrefs.viewMode);
  const [mobileCatsOpen, setMobileCatsOpen] = useState<boolean>(false);
  const [page, setPage] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [data, setData] = useState<ProductsResponse>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 24,
    totalPages: 1,
  });

  const tgWebApp = getTelegramWebApp();
  const tgUser = tgWebApp?.initDataUnsafe?.user;

  useEffect(() => {
    try {
      window.localStorage.setItem(
        CATALOG_PREFS_KEY,
        JSON.stringify({ availability, sort, viewMode })
      );
    } catch {
      // ignore storage errors
    }
  }, [availability, sort, viewMode]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setPage(1);
    }, 200);
    return () => clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => {
    setPage(1);
  }, [selectedCategory]);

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
      pageSize: viewMode === 'table' ? '30' : '24',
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
  }, [selectedCategory, debouncedSearch, availability, sort, page, viewMode]);

  const activeCategoryMeta = categories.find((c) => c.slug === selectedCategory);
  const showShowcase = selectedCategory === 'all' && !debouncedSearch;

  return (
    <div className="max-w-[1380px] mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 pb-28 md:pb-12">
      {/* Standalone Mini App compact header inside Telegram */}
      {standaloneMiniApp && (
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-[#E5E7EB] pb-3">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#CE3804]">
              ТД СтройМаг 41КМ · Mini App{tgUser?.first_name ? ` · ${tgUser.first_name}` : ''}
            </div>
            <h1 className="text-lg font-extrabold text-[#1D222B] truncate">
              {activeCategoryMeta ? activeCategoryMeta.name : 'Каталог стройматериалов'}
            </h1>
          </div>
          {onOpenCart && (
            <button
              type="button"
              onClick={onOpenCart}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#EBD142] hover:bg-[#DFC32E] text-[#1D222B] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <ShoppingCart className="w-4 h-4 shrink-0" />
              <span className="font-mono tabular-nums">
                {cartCount > 0 ? `${cartCount} шт. · ${formatRubles(cartTotal)}` : 'Корзина'}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Terracotta-bordered Notice Banner (matches stroymag41km.ru) */}
      <div className="mb-5 border border-[#CE3804] rounded-lg bg-white px-4 py-2.5 text-center text-xs sm:text-sm font-medium text-[#1D222B]">
        Оптово-розничный каталог ТД «СтройМаг 41КМ» · {categories.length} категорий ·{' '}
        <span className="font-mono font-bold tabular-nums">{formatCount(totalCatalogItems)}</span>{' '}
        товаров с актуальным наличием
      </div>

      {/* Mobile Categories Drawer Toggle (<768px) */}
      <div className="md:hidden mb-4 space-y-2.5">
        {standaloneMiniApp && (
          <div className="relative">
            <Search className="w-4 h-4 text-[#5A6270] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Поиск по каталогу или коду..."
              className="w-full min-h-[44px] pl-10 pr-9 rounded-lg border border-[#D1D5DB] bg-[#F8F9FA] text-sm text-[#1D222B] focus:outline-none focus:border-[#CE3804] focus:bg-white"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Очистить поиск"
                onClick={() => onSearchChange('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-[#5A6270]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setMobileCatsOpen((o) => !o)}
          className="w-full min-h-[46px] px-4 rounded-xl border-2 border-[#EBD142] bg-white flex items-center justify-between text-sm font-bold text-[#1D222B] cursor-pointer"
        >
          <span className="truncate">
            {activeCategoryMeta
              ? `${activeCategoryMeta.shortName} (${activeCategoryMeta.totalCount})`
              : `Все 15 категорий (${formatCount(totalCatalogItems)})`}
          </span>
          {mobileCatsOpen ? (
            <ChevronUp className="w-4 h-4 text-[#CE3804] shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#CE3804] shrink-0" />
          )}
        </button>

        {mobileCatsOpen && (
          <div className="border-2 border-[#EBD142] rounded-xl bg-white p-2 space-y-1 max-h-[340px] overflow-y-auto">
            <button
              type="button"
              onClick={() => {
                onSelectCategory('all');
                setMobileCatsOpen(false);
              }}
              className={`w-full min-h-[44px] px-3 rounded-lg flex items-center justify-between text-sm font-semibold text-left cursor-pointer ${
                selectedCategory === 'all'
                  ? 'bg-[#CE3804] text-white'
                  : 'text-[#1D222B] hover:bg-[#FEF9C3]/50'
              }`}
            >
              <span>Все 15 категорий</span>
              <span className="font-mono text-xs tabular-nums">{formatCount(totalCatalogItems)}</span>
            </button>
            {categories.map((cat) => {
              const active = selectedCategory === cat.slug;
              return (
                <button
                  key={cat.slug}
                  type="button"
                  onClick={() => {
                    onSelectCategory(cat.slug);
                    setMobileCatsOpen(false);
                  }}
                  className={`w-full min-h-[44px] px-3 rounded-lg flex items-center justify-between gap-2 text-sm text-left cursor-pointer ${
                    active
                      ? 'bg-[#CE3804] text-white font-semibold'
                      : 'text-[#1D222B] hover:bg-[#FEF9C3]/50'
                  }`}
                >
                  <span className="truncate">{cat.name}</span>
                  <span className="font-mono text-xs tabular-nums shrink-0">{cat.totalCount}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Main 2-Column Layout: Tablet (md: 232px) & PC (lg: 276px) */}
      <div className="grid grid-cols-1 md:grid-cols-[232px_minmax(0,1fr)] lg:grid-cols-[276px_minmax(0,1fr)] gap-5 lg:gap-6 items-start">
        {/* Left Yellow-Bordered Category Sidebar (matches stroymag41km.ru) */}
        <aside className="hidden md:block md:sticky md:top-20">
          <div className="border-2 border-[#EBD142] rounded-xl bg-white p-2.5 shadow-xs">
            <button
              type="button"
              onClick={() => onSelectCategory('all')}
              className={`w-full min-h-[42px] px-3 py-2 rounded-lg flex items-center justify-between gap-2 text-left text-sm font-bold transition-colors cursor-pointer mb-1 ${
                selectedCategory === 'all'
                  ? 'bg-[#CE3804] text-white'
                  : 'text-[#1D222B] hover:bg-[#FEF9C3]/60'
              }`}
            >
              <span>Весь каталог</span>
              <span className="font-mono text-xs tabular-nums">
                {formatCount(totalCatalogItems)}
              </span>
            </button>

            <div className="divide-y divide-[#F3F4F6]">
              {categories.map((cat) => {
                const active = selectedCategory === cat.slug;
                return (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={() => onSelectCategory(cat.slug)}
                    className={`w-full min-h-[40px] px-2.5 py-2 flex items-center justify-between gap-2 text-left text-[13px] leading-snug transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#FEF3C7] text-[#CE3804] font-bold rounded-lg'
                        : 'text-[#1D222B] hover:text-[#CE3804] hover:bg-[#F9FAFB]'
                    }`}
                  >
                    <span className="truncate font-medium" title={cat.name}>
                      {cat.name}
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      <span className="font-mono text-[11px] text-[#6B7280] tabular-nums">
                        {cat.totalCount}
                      </span>
                      <ChevronRight
                        className={`w-3.5 h-3.5 ${active ? 'text-[#CE3804]' : 'text-[#D97706]'}`}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Right Content Area */}
        <div className="min-w-0 space-y-5">
          {/* Showcase Group Cards (shown on catalog home view, matching stroymag41km.ru) */}
          {showShowcase && categories.length > 0 && (
            <section aria-label="Разделы каталога" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {SHOWCASE_GROUPS.map((group) => {
                const groupCats = group.slugs
                  .map((slug) => categories.find((c) => c.slug === slug))
                  .filter((c): c is CategoryMeta => Boolean(c));
                const groupTotal = groupCats.reduce((sum, c) => sum + c.totalCount, 0);

                return (
                  <div
                    key={group.key}
                    className="bg-white border border-[#E5E7EB] rounded-xl p-4 sm:p-5 flex flex-col justify-between shadow-xs hover:border-[#EBD142] transition-colors"
                  >
                    <div>
                      <div className="bg-[#F9FAFB] rounded-lg p-3 mb-3.5 flex items-center justify-center">
                        <GroupArtwork group={group.key} />
                      </div>

                      <div className="flex items-baseline justify-between gap-2 border-b border-[#CE3804] pb-1.5 mb-3">
                        <h2 className="text-base font-bold text-[#CE3804] leading-snug">
                          {group.title}
                        </h2>
                        <span className="font-mono text-xs text-[#6B7280] tabular-nums shrink-0">
                          {groupTotal}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-x-3.5 gap-y-1.5 text-[13px]">
                        {groupCats.map((cat) => (
                          <button
                            key={cat.slug}
                            type="button"
                            onClick={() => onSelectCategory(cat.slug)}
                            className="text-left text-[#1D222B] hover:text-[#CE3804] hover:underline transition-colors cursor-pointer"
                          >
                            {cat.shortName}{' '}
                            <span className="font-mono text-[11px] text-[#6B7280] tabular-nums">
                              ({cat.totalCount})
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {/* Filter & Sort Controls Bar */}
          <div className="bg-[#F9FAFB] border border-[#E5E7EB] rounded-xl p-3 sm:p-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-bold text-[#1D222B]">
                  {activeCategoryMeta ? activeCategoryMeta.name : 'Позиции каталога'}
                </span>
                <span className="text-[#9CA3AF]">·</span>
                <span className="text-xs text-[#4B5563] font-mono tabular-nums">
                  {formatCount(data.total)} тов.
                </span>
                {(selectedCategory !== 'all' || debouncedSearch) && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectCategory('all');
                      onSearchChange('');
                    }}
                    className="text-xs font-semibold text-[#CE3804] hover:underline ml-1 cursor-pointer"
                  >
                    Сбросить
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-[#D1D5DB] bg-white p-0.5">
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
                      className={`min-h-[36px] px-2.5 sm:px-3 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                        availability === val
                          ? 'bg-[#CE3804] text-white'
                          : 'text-[#4B5563] hover:text-[#1D222B]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="relative">
                  <ArrowUpDown className="w-3.5 h-3.5 text-[#6B7280] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    aria-label="Сортировка"
                    value={sort}
                    onChange={(e) => {
                      setSort(e.target.value as typeof sort);
                      setPage(1);
                    }}
                    className="min-h-[38px] pl-8 pr-3 rounded-lg border border-[#D1D5DB] bg-white text-xs font-semibold text-[#1D222B] cursor-pointer"
                  >
                    <option value="default">По умолчанию</option>
                    <option value="price_asc">Сначала дешевле</option>
                    <option value="price_desc">Сначала дороже</option>
                  </select>
                </div>

                <div className="hidden sm:inline-flex rounded-lg border border-[#D1D5DB] bg-white p-0.5">
                  <button
                    type="button"
                    aria-label="Плитка"
                    onClick={() => setViewMode('grid')}
                    className={`w-9 h-9 flex items-center justify-center rounded-md cursor-pointer ${
                      viewMode === 'grid'
                        ? 'bg-[#1D222B] text-white'
                        : 'text-[#6B7280] hover:text-[#1D222B]'
                    }`}
                  >
                    <LayoutGrid className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Список-таблица"
                    onClick={() => setViewMode('table')}
                    className={`w-9 h-9 flex items-center justify-center rounded-md cursor-pointer ${
                      viewMode === 'table'
                        ? 'bg-[#1D222B] text-white'
                        : 'text-[#6B7280] hover:text-[#1D222B]'
                    }`}
                  >
                    <List className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Product Grid / Table / Empty / Loading */}
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="bg-white border border-[#E5E7EB] rounded-xl p-4 h-[230px] animate-pulse flex flex-col justify-between"
                >
                  <div className="h-14 bg-[#F3F4F6] rounded-lg" />
                  <div className="space-y-2">
                    <div className="h-3 w-1/3 bg-[#F3F4F6] rounded" />
                    <div className="h-4 w-full bg-[#F3F4F6] rounded" />
                  </div>
                  <div className="h-10 bg-[#F3F4F6] rounded-lg" />
                </div>
              ))}
            </div>
          ) : data.items.length === 0 ? (
            <div className="bg-white border border-[#E5E7EB] rounded-xl p-10 text-center">
              <p className="text-base font-bold text-[#1D222B]">Товары по запросу не найдены</p>
              <p className="mt-1 text-sm text-[#6B7280]">
                Попробуйте изменить ключевое слово или сбросить фильтры.
              </p>
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  setAvailability('all');
                  onSelectCategory('all');
                  setPage(1);
                }}
                className="mt-4 min-h-[44px] px-5 rounded-lg bg-[#EBD142] text-[#1D222B] text-sm font-bold hover:bg-[#DFC32E] cursor-pointer"
              >
                Показать весь каталог
              </button>
            </div>
          ) : viewMode === 'table' ? (
            <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] bg-[#F9FAFB] text-[11px] font-bold uppercase tracking-[0.06em] text-[#6B7280]">
                      <th className="py-3 px-4">Код</th>
                      <th className="py-3 px-4">Наименование</th>
                      <th className="py-3 px-4">Наличие</th>
                      <th className="py-3 px-4 text-right">Цена</th>
                      <th className="py-3 px-4 text-right">Корзина</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F4F6] text-sm">
                    {data.items.map((item) => {
                      const qty = cartQuantities[item.code] || 0;
                      return (
                        <tr key={item.id} className="hover:bg-[#FFFBEB]/40 transition-colors">
                          <td className="py-3 px-4 font-mono text-xs text-[#6B7280] whitespace-nowrap">
                            {item.code}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-[#1D222B] leading-snug">
                              {item.name}
                            </div>
                            <div className="text-xs text-[#6B7280] mt-0.5">{item.categoryName}</div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1D222B]">
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  item.status === 'В наличии' ? 'bg-emerald-600' : 'bg-amber-600'
                                }`}
                              />
                              {item.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold tabular-nums text-[#1D222B] whitespace-nowrap">
                            {formatRubles(item.price)}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {qty > 0 ? (
                              <div className="inline-flex items-center border border-[#1D222B] rounded-lg bg-white overflow-hidden">
                                <button
                                  type="button"
                                  aria-label="Уменьшить"
                                  onClick={() => onUpdateQty(item.code, -1)}
                                  className="w-8 h-8 flex items-center justify-center hover:bg-[#FEF3C7] cursor-pointer"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <span className="px-2.5 font-mono text-xs font-bold tabular-nums">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  aria-label="Увеличить"
                                  onClick={() => onUpdateQty(item.code, 1)}
                                  className="w-8 h-8 flex items-center justify-center hover:bg-[#FEF3C7] cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onAddToCart(item)}
                                className="px-3 py-1.5 rounded-lg bg-[#EBD142] hover:bg-[#DFC32E] text-[#1D222B] text-xs font-bold transition-colors cursor-pointer"
                              >
                                В корзину
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {data.items.map((item) => {
                const qty = cartQuantities[item.code] || 0;
                return (
                  <article
                    key={item.id}
                    className="bg-white border border-[#E5E7EB] rounded-xl p-4 flex flex-col justify-between transition-all hover:border-[#EBD142] hover:shadow-sm"
                  >
                    <div>
                      <div className="h-16 rounded-lg bg-[#F9FAFB] border border-[#F3F4F6] px-3 py-2 flex items-center justify-between gap-2 mb-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-8 h-8 rounded-md bg-white border border-[#E5E7EB] flex items-center justify-center text-[#CE3804] shrink-0">
                            <CategoryIcon slug={item.categorySlug} className="w-4 h-4" />
                          </span>
                          <span className="text-xs font-semibold text-[#4B5563] truncate">
                            {item.brandHint || 'СтройМаг 41КМ'}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-[#6B7280] tabular-nums shrink-0">
                          {item.code}
                        </span>
                      </div>

                      <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#CE3804] truncate mb-1">
                        {item.categoryName}
                      </div>
                      <h3 className="text-[14px] sm:text-[15px] font-semibold text-[#1D222B] leading-snug line-clamp-2 min-h-[2.65rem]">
                        {item.name}
                      </h3>
                    </div>

                    <div className="mt-4 pt-3 border-t border-[#F3F4F6] flex items-end justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 text-xs text-[#4B5563] mb-0.5">
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              item.status === 'В наличии' ? 'bg-emerald-600' : 'bg-amber-600'
                            }`}
                          />
                          <span>{item.status}</span>
                        </div>
                        <div className="text-lg font-extrabold font-mono tabular-nums text-[#1D222B]">
                          {formatRubles(item.price)}
                        </div>
                      </div>

                      {qty > 0 ? (
                        <div className="inline-flex items-center h-[42px] rounded-lg border-2 border-[#EBD142] bg-[#FFFBEB]">
                          <button
                            type="button"
                            aria-label="Уменьшить"
                            onClick={() => onUpdateQty(item.code, -1)}
                            className="w-10 h-full flex items-center justify-center text-[#1D222B] hover:bg-[#FEF08A] rounded-l-md cursor-pointer"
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
                            onClick={() => onUpdateQty(item.code, 1)}
                            className="w-10 h-full flex items-center justify-center text-[#1D222B] hover:bg-[#FEF08A] rounded-r-md cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onAddToCart(item)}
                          className="min-h-[42px] px-3.5 rounded-lg bg-[#EBD142] hover:bg-[#DFC32E] text-[#1D222B] text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          <span>В корзину</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Pagination */}
          {data.totalPages > 1 && (
            <div className="mt-5 flex items-center justify-between gap-3 bg-white border border-[#E5E7EB] rounded-xl px-4 py-3">
              <span className="text-xs text-[#4B5563] tabular-nums">
                Страница <strong className="text-[#1D222B]">{data.page}</strong> из{' '}
                <strong className="text-[#1D222B]">{data.totalPages}</strong>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={data.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="min-h-[40px] px-3 rounded-lg border border-[#D1D5DB] bg-white text-xs font-semibold text-[#1D222B] inline-flex items-center gap-1 disabled:opacity-40 hover:border-[#CE3804] cursor-pointer disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Назад</span>
                </button>
                <button
                  type="button"
                  disabled={data.page >= data.totalPages}
                  onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                  className="min-h-[40px] px-3 rounded-lg border border-[#D1D5DB] bg-white text-xs font-semibold text-[#1D222B] inline-flex items-center gap-1 disabled:opacity-40 hover:border-[#CE3804] cursor-pointer disabled:cursor-not-allowed"
                >
                  <span>Далее</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Store Contacts Strip (visible on all screens including mobile & standalone Mini App) */}
          <div className="bg-[#F9FAFB] border border-[#E5E7EB] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-[#4B5563]">
              <Phone className="w-4 h-4 text-[#CE3804] shrink-0" />
              <span>ТД «СтройМаг 41КМ» · Пн–Вс 08:30–19:30</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono font-bold">
              <a
                href="tel:+79163669442"
                className="text-[#1D222B] hover:text-[#CE3804] transition-colors"
              >
                +7(916)366-94-42
              </a>
              <span className="text-[#D1D5DB]">·</span>
              <a
                href="tel:+79035415993"
                className="text-[#1D222B] hover:text-[#CE3804] transition-colors"
              >
                +7(903)541-59-93
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
