import fs from 'node:fs';
import path from 'node:path';
import type { AvailabilityStatus, CategoryMeta, CategorySlug, Product } from '../shared/types.ts';

interface CategoryDefinition {
  slug: CategorySlug;
  name: string;
  shortName: string;
  rawCategory: string;
  group: 'Инструмент' | 'Смеси и отделка' | 'Изоляция и профиль';
}

export const TARGET_CATEGORIES: readonly CategoryDefinition[] = [
  {
    slug: 'stroitelno-otdelochnyi-instrument',
    name: 'Строительно-отделочный инструмент',
    shortName: 'Отделочный инструмент',
    rawCategory: 'Строительно-отделочный инструмент',
    group: 'Инструмент',
  },
  {
    slug: 'zatirki-i-rasshivki',
    name: 'Затирки и расшивки',
    shortName: 'Затирки и расшивки',
    rawCategory: 'Затирки и расшивки',
    group: 'Смеси и отделка',
  },
  {
    slug: 'teploizolyatsiya',
    name: 'Теплоизоляция',
    shortName: 'Теплоизоляция',
    rawCategory: 'Теплоизоляция',
    group: 'Изоляция и профиль',
  },
  {
    slug: 'malyarnyi-instrument',
    name: 'Малярный инструмент',
    shortName: 'Малярный инструмент',
    rawCategory: 'Малярный инструмент',
    group: 'Инструмент',
  },
  {
    slug: 'krepezhnyi-instrument',
    name: 'Крепежный инструмент',
    shortName: 'Крепежный инструмент',
    rawCategory: 'Крепежный инструмент',
    group: 'Инструмент',
  },
  {
    slug: 'sadovyi-instrument',
    name: 'Садовый инструмент',
    shortName: 'Садовый инструмент',
    rawCategory: 'Садовый инструмент',
    group: 'Инструмент',
  },
  {
    slug: 'profil-mayaki-ugolki',
    name: 'Профиль, маяки, уголки',
    shortName: 'Профиль, маяки, уголки',
    rawCategory: 'Профиль, маяки, уголки',
    group: 'Изоляция и профиль',
  },
  {
    slug: 'klei-dlya-plitki',
    name: 'Клеи для плитки',
    shortName: 'Клеи для плитки',
    rawCategory: 'Клеи для плитки',
    group: 'Смеси и отделка',
  },
  {
    slug: 'shtukaturnye-sukhie-smesi',
    name: 'Штукатурные сухие смеси',
    shortName: 'Штукатурные смеси',
    rawCategory: 'Штукатурные сухие смеси',
    group: 'Смеси и отделка',
  },
  {
    slug: 'gidroizolyatsiya',
    name: 'Гидроизоляция',
    shortName: 'Гидроизоляция',
    rawCategory: 'Гидроизоляция',
    group: 'Изоляция и профиль',
  },
  {
    slug: 'shumoizolyatsiya-soundguard',
    name: 'Шумоизоляция SoundGuard',
    shortName: 'SoundGuard',
    rawCategory: 'SoundGuard (Саундгард)',
    group: 'Изоляция и профиль',
  },
  {
    slug: 'shumoizolyatsiya-tehnosonus',
    name: 'Шумоизоляция ТехноСонус',
    shortName: 'ТехноСонус',
    rawCategory: 'ТехноСонус (TechnoSonus)',
    group: 'Изоляция и профиль',
  },
  {
    slug: 'sukhie-smesi-dlya-ustroystva-polov',
    name: 'Сухие смеси для устройства полов',
    shortName: 'Смеси для полов',
    rawCategory: 'Сухие смеси для устройства полов',
    group: 'Смеси и отделка',
  },
  {
    slug: 'shpatlevki',
    name: 'Шпатлевки',
    shortName: 'Шпатлевки',
    rawCategory: 'Шпатлевки',
    group: 'Смеси и отделка',
  },
  {
    slug: 'ekstrudirovannyi-penopolistirol',
    name: 'Экструдированный пенополистирол (XPS, ЭППС, Пенопласт)',
    shortName: 'XPS / ЭППС / Пенопласт',
    rawCategory: 'Экструдированный пенополистирол, XPS, ЭППС, Пенопласт',
    group: 'Изоляция и профиль',
  },
];

const RAW_TO_DEF = new Map<string, CategoryDefinition>(
  TARGET_CATEGORIES.map((def) => [def.rawCategory, def])
);

const SLUG_TO_DEF = new Map<CategorySlug, CategoryDefinition>(
  TARGET_CATEGORIES.map((def) => [def.slug, def])
);

const CATALOG_BASE_DIR = path.resolve(process.cwd(), 'public', 'assets', 'aistudio');
const CATALOG_FILENAME = 'stroymag41km_all_positions_7f682f49.txt';

function extractPackHint(name: string): string {
  const match = name.match(
    /(\d+(?:[.,]\d+)?\s*(?:кг|г|л|мл|мм|см|м2|м²|м|шт|уп)\b(?:\s*х\s*\d+(?:[.,]\d+)?(?:\s*х\s*\d+(?:[.,]\d+)?)?\s*мм)?)/i
  );
  return match ? match[1].trim() : '';
}

function extractBrandHint(name: string): string {
  const knownBrands = [
    'Ceresit',
    'Knauf',
    'Кнауф',
    'Litokol',
    'Mapei',
    'Weber',
    'Vetonit',
    'SoundGuard',
    'ТехноСонус',
    'TechnoSonus',
    'Пеноплэкс',
    'Технониколь',
    'Rockwool',
    'Ursa',
    'K-Flex',
    'Зубр',
    'Matrix',
    'Stayer',
    'Kraftool',
    'Biber',
    'Fit',
    'Gross',
    'Bergauf',
    'Старатели',
    'Волма',
    'Основит',
    'Юнис',
    'БИРСС',
    'Anza',
    'Hardy',
    'Tikkurila',
    'Fiskars',
    'Palisad',
    'Raco',
    'Gardena',
    'DexteR',
    'Dexter',
    'Bostik',
    'Soudal',
    'Kiilto',
    'Kerakoll',
  ];
  const lower = name.toLowerCase();
  for (const brand of knownBrands) {
    if (lower.includes(brand.toLowerCase())) {
      return brand;
    }
  }
  return '';
}

interface CatalogStore {
  products: Product[];
  byCode: Map<string, Product>;
  categories: CategoryMeta[];
  totalLinesParsed: number;
}

let cachedCatalog: CatalogStore | null = null;

export function getCatalog(): CatalogStore {
  if (cachedCatalog) {
    return cachedCatalog;
  }

  const resolvedPath = path.resolve(CATALOG_BASE_DIR, CATALOG_FILENAME);
  if (!resolvedPath.startsWith(CATALOG_BASE_DIR + path.sep)) {
    throw new Error('Invalid catalog file path');
  }

  const raw = fs.readFileSync(resolvedPath, 'utf8');
  const lines = raw.split(/\r?\n/);

  const products: Product[] = [];
  const byCode = new Map<string, Product>();
  const stats = new Map<
    CategorySlug,
    { total: number; inStock: number; minPrice: number; maxPrice: number }
  >();

  for (const def of TARGET_CATEGORIES) {
    stats.set(def.slug, {
      total: 0,
      inStock: 0,
      minPrice: Infinity,
      maxPrice: 0,
    });
  }

  let totalLinesParsed = 0;
  const lineRegex =
    /^(\d+)\.\s+(.+?)\s+—\s+([\d.]+)\s+руб\.\s+\(([^,]+),\s+код:\s+([^,]+),\s+кат\.:\s+(.+)\)\s*$/;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const m = line.match(lineRegex);
    if (!m) continue;
    totalLinesParsed += 1;

    const id = Number.parseInt(m[1], 10);
    const name = m[2].trim();
    const price = Number.parseFloat(m[3]);
    const statusRaw = m[4].trim();
    const code = m[5].trim();
    const rawCat = m[6].trim();

    const def = RAW_TO_DEF.get(rawCat);
    if (!def) continue;

    const status: AvailabilityStatus = statusRaw === 'В наличии' ? 'В наличии' : 'Под заказ';
    const product: Product = {
      id,
      code,
      name,
      price: Number.isFinite(price) ? price : 0,
      status,
      categorySlug: def.slug,
      categoryName: def.name,
      rawCategory: rawCat,
      brandHint: extractBrandHint(name),
      packHint: extractPackHint(name),
    };

    products.push(product);
    byCode.set(code, product);

    const catStat = stats.get(def.slug)!;
    catStat.total += 1;
    if (status === 'В наличии') {
      catStat.inStock += 1;
    }
    if (product.price > 0 && product.price < catStat.minPrice) {
      catStat.minPrice = product.price;
    }
    if (product.price > catStat.maxPrice) {
      catStat.maxPrice = product.price;
    }
  }

  const categories: CategoryMeta[] = TARGET_CATEGORIES.map((def) => {
    const s = stats.get(def.slug)!;
    return {
      slug: def.slug,
      name: def.name,
      shortName: def.shortName,
      rawCategory: def.rawCategory,
      group: def.group,
      totalCount: s.total,
      inStockCount: s.inStock,
      minPrice: s.minPrice === Infinity ? 0 : s.minPrice,
      maxPrice: s.maxPrice,
    };
  });

  cachedCatalog = {
    products,
    byCode,
    categories,
    totalLinesParsed,
  };

  return cachedCatalog;
}

export function getCategoryBySlug(slug: string): CategoryDefinition | undefined {
  return SLUG_TO_DEF.get(slug as CategorySlug);
}

export interface ProductQueryOptions {
  category?: string;
  search?: string;
  availability?: 'all' | 'in_stock' | 'on_order';
  sort?: 'default' | 'price_asc' | 'price_desc' | 'name_asc';
  page?: number;
  pageSize?: number;
}

export function queryProducts(opts: ProductQueryOptions) {
  const { products } = getCatalog();
  const category = opts.category?.trim() || 'all';
  const search = opts.search?.trim().toLowerCase() || '';
  const availability = opts.availability || 'all';
  const sort = opts.sort || 'default';
  const pageSize = Math.min(Math.max(opts.pageSize ?? 24, 1), 60);
  const pageReq = Math.max(opts.page ?? 1, 1);

  const searchTerms = search
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  let filtered = products.filter((item) => {
    if (category !== 'all' && item.categorySlug !== category) {
      return false;
    }
    if (availability === 'in_stock' && item.status !== 'В наличии') {
      return false;
    }
    if (availability === 'on_order' && item.status !== 'Под заказ') {
      return false;
    }
    if (searchTerms.length > 0) {
      const haystack = `${item.name} ${item.code} ${item.categoryName}`.toLowerCase();
      for (const term of searchTerms) {
        if (!haystack.includes(term)) {
          return false;
        }
      }
    }
    return true;
  });

  if (sort === 'price_asc') {
    filtered = [...filtered].sort((a, b) => a.price - b.price);
  } else if (sort === 'price_desc') {
    filtered = [...filtered].sort((a, b) => b.price - a.price);
  } else if (sort === 'name_asc') {
    filtered = [...filtered].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  }

  const total = filtered.length;
  const totalPages = Math.max(Math.ceil(total / pageSize), 1);
  const page = Math.min(pageReq, totalPages);
  const start = (page - 1) * pageSize;
  const items = filtered.slice(start, start + pageSize);

  return {
    items,
    total,
    page,
    pageSize,
    totalPages,
  };
}
