import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AssistantProduct } from './types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MODULE_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(MODULE_ROOT, 'data');

interface AssistantCatalogStore {
  products: AssistantProduct[];
  byCode: Map<string, AssistantProduct>;
  categories: Array<{ name: string; count: number; inStock: number; minPrice: number }>;
}

let cachedStore: AssistantCatalogStore | null = null;

function resolveCatalogPath(): string {
  const envFilename = path.basename((process.env.CATALOG_FILENAME || '').trim() || 'stroymag41km_all_positions.txt');
  const candidate = path.resolve(DATA_DIR, envFilename);
  if (!candidate.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid catalog file path');
  }
  if (fs.existsSync(candidate)) {
    return candidate;
  }

  const fallback = path.resolve(DATA_DIR, 'stroymag41km_all_positions.txt');
  if (!fallback.startsWith(DATA_DIR + path.sep) || !fs.existsSync(fallback)) {
    throw new Error('Catalog file not found inside data directory');
  }
  return fallback;
}

export function getAssistantCatalog(): AssistantCatalogStore {
  if (cachedStore) return cachedStore;

  const filePath = resolveCatalogPath();
  const raw = fs.readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/);

  const lineRegex =
    /^(\d+)\.\s+(.+?)\s+—\s+([\d.]+)\s+руб\.\s+\(([^,]+),\s+код:\s+([^,]+),\s+кат\.:\s+(.+)\)\s*$/;

  const products: AssistantProduct[] = [];
  const byCode = new Map<string, AssistantProduct>();
  const catStats = new Map<string, { count: number; inStock: number; minPrice: number }>();

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(lineRegex);
    if (!m) continue;

    const id = Number.parseInt(m[1], 10);
    const name = m[2].trim();
    const price = Number.parseFloat(m[3]);
    const statusRaw = m[4].trim();
    const code = m[5].trim();
    const category = m[6].trim();
    const status: 'В наличии' | 'Под заказ' = statusRaw === 'В наличии' ? 'В наличии' : 'Под заказ';

    const product: AssistantProduct = {
      id,
      code,
      name,
      price: Number.isFinite(price) ? price : 0,
      status,
      category,
    };

    products.push(product);
    byCode.set(code, product);

    const existing = catStats.get(category) || { count: 0, inStock: 0, minPrice: Infinity };
    existing.count += 1;
    if (status === 'В наличии') existing.inStock += 1;
    if (product.price > 0 && product.price < existing.minPrice) existing.minPrice = product.price;
    catStats.set(category, existing);
  }

  const categories = Array.from(catStats.entries())
    .map(([name, st]) => ({
      name,
      count: st.count,
      inStock: st.inStock,
      minPrice: st.minPrice === Infinity ? 0 : st.minPrice,
    }))
    .sort((a, b) => b.count - a.count);

  cachedStore = { products, byCode, categories };
  return cachedStore;
}

const SYNONYM_GROUPS: readonly string[][] = [
  ['пеноплекс', 'пеноплэкс', 'xps', 'эппс', 'экструдированный', 'пенополистирол'],
  ['кнауф', 'knauf'],
  ['церезит', 'ceresit'],
  ['литокол', 'litokol'],
  ['мапей', 'mapei'],
  ['саундгард', 'soundguard'],
  ['техносонус', 'technosonus'],
  ['технониколь', 'tn'],
  ['роквул', 'rockwool'],
  ['гипсокартон', 'гкл', 'гвл'],
  ['плиточный', 'плитки', 'плитка'],
  ['наливной', 'полов', 'стяжка', 'пескобетон'],
  ['шумоизоляция', 'звукоизоляция'],
  ['утеплитель', 'теплоизоляция', 'минвата', 'базальтовая'],
  ['штукатурка', 'штукатурная', 'штукатурные'],
  ['шпаклевка', 'шпатлевка', 'шпаклёвка', 'шпатлёвка'],
  ['гидроизоляция', 'мастика', 'обмазочная'],
];

function expandTermVariants(term: string): string[] {
  const normalized = term.toLowerCase().replace(/ё/g, 'е');
  const variants = new Set<string>([normalized]);
  for (const group of SYNONYM_GROUPS) {
    if (group.some((item) => item === normalized || normalized.includes(item) || item.includes(normalized))) {
      for (const item of group) {
        variants.add(item.replace(/ё/g, 'е'));
      }
    }
  }
  return Array.from(variants);
}

export interface CatalogSearchParams {
  query: string;
  category?: string;
  inStockOnly?: boolean;
  maxPrice?: number;
  limit?: number;
}

export function searchAssistantCatalog(params: CatalogSearchParams): {
  items: AssistantProduct[];
  totalMatched: number;
} {
  const { products } = getAssistantCatalog();
  const cleanQuery = (params.query || '').trim().toLowerCase().replace(/ё/g, 'е');
  const categoryFilter = (params.category || '').trim().toLowerCase().replace(/ё/g, 'е');
  const maxPrice = typeof params.maxPrice === 'number' && params.maxPrice > 0 ? params.maxPrice : undefined;
  const limit = Math.min(Math.max(params.limit ?? 8, 1), 15);

  const terms = cleanQuery
    .split(/[\s,;:/]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 || /^\d+$/.test(t));

  const expandedGroups = terms.map((t) => expandTermVariants(t));

  const scored: Array<{ product: AssistantProduct; score: number }> = [];

  for (const p of products) {
    if (params.inStockOnly && p.status !== 'В наличии') continue;
    if (maxPrice !== undefined && p.price > maxPrice) continue;
    if (categoryFilter && !p.category.toLowerCase().replace(/ё/g, 'е').includes(categoryFilter)) {
      continue;
    }

    const nameNorm = p.name.toLowerCase().replace(/ё/g, 'е');
    const catNorm = p.category.toLowerCase().replace(/ё/g, 'е');
    const codeNorm = p.code.toLowerCase();
    const hay = `${nameNorm} ${catNorm} ${codeNorm}`;

    if (expandedGroups.length === 0) {
      scored.push({ product: p, score: p.status === 'В наличии' ? 2 : 1 });
      continue;
    }

    let matchedTerms = 0;
    let score = 0;
    for (let i = 0; i < expandedGroups.length; i++) {
      const variants = expandedGroups[i];
      const exactTerm = terms[i];
      const escaped = exactTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const wordRe = new RegExp(`(^|[^a-zа-я0-9])${escaped}([^a-zа-я0-9]|$)`, 'i');

      if (codeNorm === exactTerm) {
        matchedTerms += 1;
        score += 120;
      } else if (wordRe.test(nameNorm)) {
        matchedTerms += 1;
        score += 45;
      } else if (nameNorm.includes(exactTerm)) {
        matchedTerms += 1;
        score += 12;
      } else if (variants.some((v) => hay.includes(v))) {
        matchedTerms += 1;
        score += 6;
      }
    }

    if (matchedTerms === 0) continue;
    if (matchedTerms === expandedGroups.length) {
      score += 500;
    }
    if (p.status === 'В наличии') {
      score += 5;
    }

    scored.push({ product: p, score: matchedTerms * 1000 + score });
  }

  scored.sort((a, b) => b.score - a.score || a.product.price - b.product.price);

  return {
    items: scored.slice(0, limit).map((entry) => entry.product),
    totalMatched: scored.length,
  };
}

export interface MaterialEstimateResult {
  materialType: string;
  areaM2: number;
  layerMm: number;
  estimatedConsumptionLabel: string;
  recommendedUnits: number;
  unitLabel: string;
  reservePercent: number;
  note: string;
  suggestedProducts: AssistantProduct[];
}

export function calculateMaterialsEstimate(input: {
  materialType: 'tile_adhesive' | 'plaster' | 'floor_screed' | 'putty' | 'waterproofing' | 'xps_insulation' | 'sound_insulation' | 'grout';
  areaM2: number;
  layerMm?: number;
}): MaterialEstimateResult {
  const area = Math.min(Math.max(Number(input.areaM2) || 10, 0.5), 10000);
  const reserve = 10;
  const factor = 1 + reserve / 100;

  switch (input.materialType) {
    case 'tile_adhesive': {
      const layer = Math.min(Math.max(input.layerMm || 5, 2), 20);
      // Average 1.4 kg per m2 per 1 mm layer, 25 kg bags
      const kgNeeded = area * layer * 1.4 * factor;
      const bags = Math.ceil(kgNeeded / 25);
      const { items } = searchAssistantCatalog({ query: 'клей для плитки 25 кг', inStockOnly: true, limit: 4 });
      return {
        materialType: 'Плиточный клей (мешки 25 кг)',
        areaM2: area,
        layerMm: layer,
        estimatedConsumptionLabel: `${Math.ceil(kgNeeded)} кг (≈ ${(1.4 * layer).toFixed(1)} кг/м²)`,
        recommendedUnits: bags,
        unitLabel: 'меш. по 25 кг',
        reservePercent: reserve,
        note: 'Расчёт с запасом 10% под гребёнку среднего зуба (слой ~5 мм).',
        suggestedProducts: items,
      };
    }
    case 'plaster': {
      const layer = Math.min(Math.max(input.layerMm || 15, 5), 60);
      // Average ~1.0 kg per m2 per 1 mm for gypsum / ~1.5 kg for cement -> use 1.1 kg average, 30 kg bags
      const kgNeeded = area * layer * 1.1 * factor;
      const bags = Math.ceil(kgNeeded / 30);
      const { items } = searchAssistantCatalog({ query: 'штукатурка 30 кг', inStockOnly: true, limit: 4 });
      return {
        materialType: 'Штукатурка (мешки 30 кг)',
        areaM2: area,
        layerMm: layer,
        estimatedConsumptionLabel: `${Math.ceil(kgNeeded)} кг (≈ ${(1.1 * layer).toFixed(1)} кг/м²)`,
        recommendedUnits: bags,
        unitLabel: 'меш. по 30 кг',
        reservePercent: reserve,
        note: 'Ориентир для гипсовой штукатурки (~1.1 кг/м² на 1 мм); для цементной закладывайте на 35% больше.',
        suggestedProducts: items,
      };
    }
    case 'floor_screed': {
      const layer = Math.min(Math.max(input.layerMm || 20, 3), 100);
      // Average ~1.8 kg per m2 per 1 mm, 25 kg bags
      const kgNeeded = area * layer * 1.8 * factor;
      const bags = Math.ceil(kgNeeded / 25);
      const { items } = searchAssistantCatalog({ query: 'наливной пол 25 кг', inStockOnly: true, limit: 4 });
      return {
        materialType: 'Смесь для пола / ровнитель (мешки 25 кг)',
        areaM2: area,
        layerMm: layer,
        estimatedConsumptionLabel: `${Math.ceil(kgNeeded)} кг (≈ ${(1.8 * layer).toFixed(1)} кг/м²)`,
        recommendedUnits: bags,
        unitLabel: 'меш. по 25 кг',
        reservePercent: reserve,
        note: 'Средний расход самонивелира/пескобетона 1.7–2.0 кг/м² на 1 мм слоя (запас 10%).',
        suggestedProducts: items,
      };
    }
    case 'putty': {
      const layer = Math.min(Math.max(input.layerMm || 2, 1), 10);
      const kgNeeded = area * layer * 1.1 * factor;
      const bags = Math.ceil(kgNeeded / 20);
      const { items } = searchAssistantCatalog({ query: 'шпатлевка 20 кг', inStockOnly: true, limit: 4 });
      return {
        materialType: 'Шпатлёвка (мешки 20 кг)',
        areaM2: area,
        layerMm: layer,
        estimatedConsumptionLabel: `${Math.ceil(kgNeeded)} кг (≈ ${(1.1 * layer).toFixed(1)} кг/м²)`,
        recommendedUnits: bags,
        unitLabel: 'меш. по 20 кг',
        reservePercent: reserve,
        note: 'Расход при финишном шпатлевании ~1.0–1.2 кг/м² на 1 мм (запас 10%).',
        suggestedProducts: items,
      };
    }
    case 'waterproofing': {
      const layer = Math.min(Math.max(input.layerMm || 2, 1), 5);
      const kgNeeded = area * 2.5 * factor; // 2 coats ~2.5 kg/m2
      const buckets = Math.ceil(kgNeeded / 15);
      const { items } = searchAssistantCatalog({ query: 'гидроизоляция', inStockOnly: true, limit: 4 });
      return {
        materialType: 'Обмазочная гидроизоляция (2 слоя)',
        areaM2: area,
        layerMm: layer,
        estimatedConsumptionLabel: `${Math.ceil(kgNeeded)} кг (≈ 2.5 кг/м² в 2 слоя)`,
        recommendedUnits: buckets,
        unitLabel: 'ведёр/мешков (~15 кг)',
        reservePercent: reserve,
        note: 'Рекомендуется нанесение в 2 перекрёстных слоя с заходом на стены 15–20 см и герметизацией углов лентой.',
        suggestedProducts: items,
      };
    }
    case 'xps_insulation': {
      const layer = Math.min(Math.max(input.layerMm || 50, 20), 150);
      // Standard XPS sheet 1185x585mm = 0.693 m2
      const sheets = Math.ceil((area * factor) / 0.693);
      const { items } = searchAssistantCatalog({ query: `пеноплэкс ${layer}`, inStockOnly: true, limit: 4 });
      return {
        materialType: 'Экструдированный пенополистирол (XPS)',
        areaM2: area,
        layerMm: layer,
        estimatedConsumptionLabel: `${sheets} плит (~0.69 м² в листе)`,
        recommendedUnits: sheets,
        unitLabel: 'плит (уточняйте кратность упаковки)',
        reservePercent: reserve,
        note: 'Расчёт для стандартного листа 1185×585 мм с запасом 10% на подрезку.',
        suggestedProducts: items,
      };
    }
    case 'sound_insulation': {
      const layer = Math.min(Math.max(input.layerMm || 20, 5), 100);
      // Standard acoustic panel ~1200x800mm = 0.96 m2
      const panels = Math.ceil((area * factor) / 0.96);
      const { items } = searchAssistantCatalog({ query: 'SoundGuard', inStockOnly: true, limit: 4 });
      return {
        materialType: 'Звукоизоляционные панели / маты',
        areaM2: area,
        layerMm: layer,
        estimatedConsumptionLabel: `${panels} панелей (~0.96 м² в листе)`,
        recommendedUnits: panels,
        unitLabel: 'панелей',
        reservePercent: reserve,
        note: 'Не забудьте демпферную ленту по периметру и акустический герметик на стыки.',
        suggestedProducts: items,
      };
    }
    case 'grout': {
      const layer = Math.min(Math.max(input.layerMm || 3, 1), 10);
      const kgNeeded = area * 0.45 * factor;
      const packs = Math.ceil(kgNeeded / 2);
      const { items } = searchAssistantCatalog({ query: 'затирка 2 кг', inStockOnly: true, limit: 4 });
      return {
        materialType: 'Затирка для плиточных швов (2 кг)',
        areaM2: area,
        layerMm: layer,
        estimatedConsumptionLabel: `${kgNeeded.toFixed(1)} кг (≈ 0.4–0.5 кг/м² для средней плитки)`,
        recommendedUnits: packs,
        unitLabel: 'упак. по 2 кг',
        reservePercent: reserve,
        note: 'Для мозаики расход выше (~0.8–1.2 кг/м²), для крупного керамогранита ниже (~0.25–0.35 кг/м²).',
        suggestedProducts: items,
      };
    }
  }
}
