import {
  calculateMaterialsEstimate,
  getAssistantCatalog,
  searchAssistantCatalog,
} from './catalog.ts';
import { sanitizeSafeErrorMessage } from './security.ts';
import type { AssistantChatResponse, ChatTurn, RecommendedProductCard } from './types.ts';

interface OpenAIConfig {
  apiKey: string;
  model: string;
  baseUrl: string;
}

export function getOpenAIConfig(): OpenAIConfig {
  const apiKey = (process.env.OPENAI_API_KEY || '').trim();
  const model = (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim() || 'gpt-4o-mini';
  const rawBase = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').trim();
  const baseUrl = rawBase.startsWith('https://') || rawBase.startsWith('http://')
    ? rawBase.replace(/\/+$/, '')
    : 'https://api.openai.com/v1';

  return { apiKey, model, baseUrl };
}

export function isOpenAIConfigured(): boolean {
  const { apiKey } = getOpenAIConfig();
  return Boolean(apiKey) && apiKey !== 'MY_OPENAI_API_KEY';
}

const SYSTEM_PROMPT = `Ты — профессиональный консультант интернет-магазина строительных материалов «СтройМаг 41КМ» (Москва, Калужское шоссе, рынок «Славянский мир», 41 км МКАД).
Твоя задача — помогать покупателям подбирать строительные материалы, сравнивать характеристики, считать примерный расход на площадь и сообщать точные цены и артикулы из каталога магазина.

Строгие правила:
1. НИКОГДА не выдумывай цены, артикулы или наличие. Перед рекомендацией конкретных товаров ВСЕГДА вызывай инструмент search_catalog или calculate_materials.
2. Если клиент спрашивает «сколько нужно мешков / плит / банок на N м²», вызывай calculate_materials и поясняй допущения (толщину слоя, запас 10%).
3. Отвечай по делу, дружелюбно, на русском языке, короткими понятными абзацами и списками без лишней воды.
4. Для оформления заказа или уточнения крупного опта/доставки предлагай позвонить менеджеру по номерам: +7(916)366-94-42 или +7(903)541-59-93 (или написать на zakaz@stroymag41km.ru).
5. Не выдумывай скидки или несуществующие акции.`;

const OPENAI_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'search_catalog',
      description:
        'Поиск реальных строительных материалов в прайс-листе СтройМаг 41КМ по названию, бренду, категории или артикулу. Возвращает точные цены, коды и наличие.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Поисковый запрос (например: "Ceresit CM 11", "Пеноплэкс 50", "SoundGuard", "валик малярный")',
          },
          category: {
            type: 'string',
            description: 'Необязательный фильтр по части названия категории (например: "Клеи для плитки", "Шумоизоляция")',
          },
          in_stock_only: {
            type: 'boolean',
            description: 'Если true, возвращать только позиции со статусом "В наличии"',
          },
          max_price: {
            type: 'number',
            description: 'Максимальная цена в рублях (необязательно)',
          },
          limit: {
            type: 'integer',
            description: 'Сколько товаров вернуть (от 1 до 10)',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'calculate_materials',
      description:
        'Рассчитывает примерный расход стройматериалов на указанную площадь (с запасом 10%) и подбирает подходящие товары из каталога.',
      parameters: {
        type: 'object',
        properties: {
          material_type: {
            type: 'string',
            enum: [
              'tile_adhesive',
              'plaster',
              'floor_screed',
              'putty',
              'waterproofing',
              'xps_insulation',
              'sound_insulation',
              'grout',
            ],
            description: 'Тип материала для расчёта',
          },
          area_m2: {
            type: 'number',
            description: 'Площадь работ в квадратных метрах (м²)',
          },
          layer_mm: {
            type: 'number',
            description: 'Толщина слоя или плиты в миллиметрах (необязательно)',
          },
        },
        required: ['material_type', 'area_m2'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_store_info',
      description: 'Возвращает актуальные контакты, адрес склада, режим работы и условия доставки СтройМаг 41КМ.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
] as const;

interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
}

interface OpenAIChatCompletionPayload {
  choices?: Array<{
    message?: OpenAIMessage;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  error?: {
    message?: string;
  };
}

function executeToolCall(
  name: string,
  rawArgs: string,
  collectedCards: Map<string, RecommendedProductCard>
): string {
  let args: Record<string, unknown> = {};
  try {
    args = JSON.parse(rawArgs || '{}') as Record<string, unknown>;
  } catch {
    args = {};
  }

  if (name === 'search_catalog') {
    const query = typeof args.query === 'string' ? args.query : '';
    const category = typeof args.category === 'string' ? args.category : undefined;
    const inStockOnly = Boolean(args.in_stock_only);
    const maxPrice = typeof args.max_price === 'number' ? args.max_price : undefined;
    const limit = typeof args.limit === 'number' ? args.limit : 6;

    const result = searchAssistantCatalog({ query, category, inStockOnly, maxPrice, limit });
    for (const item of result.items.slice(0, 6)) {
      collectedCards.set(item.code, {
        code: item.code,
        name: item.name,
        price: item.price,
        status: item.status,
        category: item.category,
      });
    }

    return JSON.stringify({
      totalMatched: result.totalMatched,
      items: result.items.map((p) => ({
        code: p.code,
        name: p.name,
        priceRub: p.price,
        status: p.status,
        category: p.category,
      })),
    });
  }

  if (name === 'calculate_materials') {
    const allowedTypes = [
      'tile_adhesive',
      'plaster',
      'floor_screed',
      'putty',
      'waterproofing',
      'xps_insulation',
      'sound_insulation',
      'grout',
    ] as const;
    const rawType = typeof args.material_type === 'string' ? args.material_type : 'tile_adhesive';
    const materialType = (allowedTypes as readonly string[]).includes(rawType)
      ? (rawType as (typeof allowedTypes)[number])
      : 'tile_adhesive';
    const areaM2 = typeof args.area_m2 === 'number' ? args.area_m2 : 10;
    const layerMm = typeof args.layer_mm === 'number' ? args.layer_mm : undefined;

    const estimate = calculateMaterialsEstimate({ materialType, areaM2, layerMm });
    for (const item of estimate.suggestedProducts.slice(0, 4)) {
      collectedCards.set(item.code, {
        code: item.code,
        name: item.name,
        price: item.price,
        status: item.status,
        category: item.category,
      });
    }

    return JSON.stringify({
      materialType: estimate.materialType,
      areaM2: estimate.areaM2,
      layerMm: estimate.layerMm,
      estimatedConsumption: estimate.estimatedConsumptionLabel,
      recommendedUnits: estimate.recommendedUnits,
      unitLabel: estimate.unitLabel,
      reservePercent: estimate.reservePercent,
      note: estimate.note,
      matchingProducts: estimate.suggestedProducts.map((p) => ({
        code: p.code,
        name: p.name,
        priceRub: p.price,
        status: p.status,
      })),
    });
  }

  if (name === 'get_store_info') {
    const catalog = getAssistantCatalog();
    return JSON.stringify({
      storeName: 'ТД «СтройМаг 41КМ»',
      address: 'г. Москва, Калужское шоссе, строительный рынок «Славянский мир» (41 км МКАД)',
      hours: 'Ежедневно 08:00–20:00 (выдача 08:30–19:30)',
      phones: ['+7(916)366-94-42', '+7(903)541-59-93'],
      email: 'zakaz@stroymag41km.ru',
      delivery: 'Самовывоз со склада или доставка по Москве и МО в день заказа / на следующий день',
      catalogSize: catalog.products.length,
    });
  }

  return JSON.stringify({ error: 'Unknown tool' });
}

export async function runOpenAIAssistantChat(params: {
  message: string;
  history: ChatTurn[];
}): Promise<
  | { ok: true; data: AssistantChatResponse }
  | { ok: false; status: number; code: string; error: string }
> {
  if (!isOpenAIConfigured()) {
    return {
      ok: false,
      status: 503,
      code: 'OPENAI_KEY_MISSING',
      error:
        'Ключ OpenAI API (OPENAI_API_KEY) ещё не задан в переменных окружения сервера. Добавьте его в .env / Secrets, чтобы активировать ChatGPT-консультанта.',
    };
  }

  const { apiKey, model, baseUrl } = getOpenAIConfig();

  const messages: OpenAIMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...params.history.map((turn) => ({ role: turn.role, content: turn.content })),
    { role: 'user', content: params.message },
  ];

  const collectedCards = new Map<string, RecommendedProductCard>();
  let totalUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

  for (let step = 0; step < 4; step++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);

    let res: globalThis.Response;
    try {
      res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          tools: OPENAI_TOOLS,
          tool_choice: 'auto',
          temperature: 0.35,
          max_tokens: 900,
        }),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timeout);
      return {
        ok: false,
        status: 502,
        code: 'OPENAI_NETWORK_ERROR',
        error: `Не удалось подключиться к OpenAI API: ${sanitizeSafeErrorMessage(err)}`,
      };
    }
    clearTimeout(timeout);

    let payload: OpenAIChatCompletionPayload;
    try {
      payload = (await res.json()) as OpenAIChatCompletionPayload;
    } catch {
      return {
        ok: false,
        status: 502,
        code: 'OPENAI_BAD_RESPONSE',
        error: 'Получен некорректный ответ от OpenAI API.',
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        status: res.status === 401 ? 502 : res.status,
        code: 'OPENAI_API_ERROR',
        error: sanitizeSafeErrorMessage(
          new Error(payload.error?.message || `Ошибка OpenAI API (${res.status})`)
        ),
      };
    }

    if (payload.usage) {
      totalUsage = {
        promptTokens: totalUsage.promptTokens + (payload.usage.prompt_tokens || 0),
        completionTokens: totalUsage.completionTokens + (payload.usage.completion_tokens || 0),
        totalTokens: totalUsage.totalTokens + (payload.usage.total_tokens || 0),
      };
    }

    const assistantMsg = payload.choices?.[0]?.message;
    if (!assistantMsg) {
      return {
        ok: false,
        status: 502,
        code: 'OPENAI_EMPTY',
        error: 'OpenAI не вернул ответ.',
      };
    }

    if (Array.isArray(assistantMsg.tool_calls) && assistantMsg.tool_calls.length > 0) {
      messages.push({
        role: 'assistant',
        content: assistantMsg.content ?? null,
        tool_calls: assistantMsg.tool_calls,
      });

      for (const call of assistantMsg.tool_calls) {
        const toolResult = executeToolCall(
          call.function.name,
          call.function.arguments,
          collectedCards
        );
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: toolResult,
        });
      }
      continue;
    }

    const replyText = (assistantMsg.content || '').trim();
    return {
      ok: true,
      data: {
        reply: replyText || 'Готово, уточните ваш вопрос по материалам.',
        products: Array.from(collectedCards.values()).slice(0, 6),
        model,
        usage: totalUsage.totalTokens > 0 ? totalUsage : undefined,
      },
    };
  }

  return {
    ok: false,
    status: 502,
    code: 'OPENAI_TOOL_LOOP',
    error: 'Превышен лимит шагов подбора товаров. Уточните запрос.',
  };
}
