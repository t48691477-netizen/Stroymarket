import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  FolderGit2,
  KeyRound,
  Search,
  Send,
  Sparkles,
} from 'lucide-react';
import type {
  AssistantChatResponse,
  AssistantHealthResponse,
  AssistantProduct,
  ChatTurn,
  RecommendedProductCard,
} from '../../ai-assistant/src/types';
import { formatCount, formatRubles } from '../lib/format';

interface UiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  products?: RecommendedProductCard[];
  error?: boolean;
}

const QUICK_QUESTIONS = [
  'Подбери плиточный клей для керамогранита на 25 м²',
  'Сколько стоит Пеноплэкс 50 мм и есть ли в наличии?',
  'Что нужно для шумоизоляции стены SoundGuard?',
  'Посчитай штукатурку на 40 м² слоем 15 мм',
];

export function AssistantEmbedView() {
  const [health, setHealth] = useState<AssistantHealthResponse | null>(null);
  const [messages, setMessages] = useState<UiMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Здравствуйте! Я автономный ИИ-консультант СтройМаг 41КМ на базе OpenAI (ChatGPT). Могу подобрать материалы из прайса, подсказать наличие и рассчитать расход на вашу площадь.',
    },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const [previewQuery, setPreviewQuery] = useState('Ceresit');
  const [previewItems, setPreviewItems] = useState<AssistantProduct[]>([]);
  const [previewTotal, setPreviewTotal] = useState(0);

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-server.example.com';

  const embedSnippet = `<script
  src="${origin}/assistant/widget.js"
  data-api-base="${origin}"
  data-title="ИИ-консультант СтройМаг 41КМ"
  data-phone="+7(916)366-94-42"
  defer
></script>`;

  useEffect(() => {
    fetch('/api/assistant/health')
      .then((res) => res.json())
      .then((data: AssistantHealthResponse) => setHealth(data))
      .catch(() => {});

    fetch('/api/assistant/search?q=Ceresit&limit=4')
      .then((res) => res.json())
      .then((data: { items?: AssistantProduct[]; totalMatched?: number }) => {
        if (Array.isArray(data.items)) setPreviewItems(data.items);
        if (typeof data.totalMatched === 'number') setPreviewTotal(data.totalMatched);
      })
      .catch(() => {});
  }, []);

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(embedSnippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleAskAssistant = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || busy) return;

    const history: ChatTurn[] = messages
      .filter((m) => m.id !== 'welcome' && !m.error)
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.text }));

    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: trimmed },
    ]);
    setInput('');
    setBusy(true);

    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: trimmed, history }),
      });
      const json = (await res.json()) as Partial<AssistantChatResponse> & { error?: string };

      if (!res.ok || !json.reply) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'assistant',
            text: json.error || 'Не удалось получить ответ от OpenAI API.',
            error: true,
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: json.reply!,
          products: Array.isArray(json.products) ? json.products : [],
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: 'Ошибка соединения с сервером ИИ-ассистента.',
          error: true,
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleSearchCatalogTool = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch(
        `/api/assistant/search?q=${encodeURIComponent(previewQuery.trim())}&limit=5`
      );
      const data = (await res.json()) as { items?: AssistantProduct[]; totalMatched?: number };
      if (Array.isArray(data.items)) setPreviewItems(data.items);
      if (typeof data.totalMatched === 'number') setPreviewTotal(data.totalMatched);
    } catch {
      // ignore search error
    }
  };

  return (
    <div className="max-w-[1380px] mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-6 pb-24 md:pb-12">
      <section className="mb-5 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 border-b border-[#E5E7EB] pb-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-[0.08em] text-[#CE3804] mb-1">
            Автономный модуль · ai-assistant/ · OpenAI API
          </div>
          <h1 className="text-xl sm:text-2xl lg:text-3xl font-extrabold tracking-tight text-[#1D222B]">
            ИИ-консультант для встраивания на сайт
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#4B5563] max-w-2xl">
            Независимый сервис в папке <span className="font-mono font-semibold">ai-assistant/</span> для переноса в отдельную ветку и запуска с вашим <span className="font-mono font-semibold">OPENAI_API_KEY</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <div
            className={`px-3 py-2 rounded-lg border font-semibold inline-flex items-center gap-2 ${
              health?.configured
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <KeyRound className="w-4 h-4 shrink-0" />
            <span>
              {health?.configured
                ? `OpenAI подключён (${health.model})`
                : 'Ожидает OPENAI_API_KEY в Secrets / .env'}
            </span>
          </div>
          <div className="px-3 py-2 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] font-mono text-[#1D222B]">
            {health ? `${formatCount(health.catalogItems)} поз. · ${health.categoriesCount} кат.` : 'Загрузка базы...'}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px] gap-5 items-start">
        {/* Interactive Assistant Preview in swift-horizon-fe48.htmlkin.ru dark+amber style */}
        <div className="bg-white border border-[#E5E7EB] rounded-2xl overflow-hidden flex flex-col h-[600px] shadow-xs">
          <div className="px-4 py-3.5 bg-[#14181f] text-white border-b-2 border-[#e8890c] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-[#e8890c] text-white flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold truncate">
                  ИИ-консультант СтройМаг 41КМ (ChatGPT)
                </div>
                <div className="text-[11px] text-[#b9c2cd]">
                  стиль виджета для swift-horizon-fe48.htmlkin.ru · Shadow DOM
                </div>
              </div>
            </div>
            <span className="font-mono text-[11px] text-[#f7c06a] shrink-0">
              {health?.model || 'gpt-4o-mini'}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#f6f7f9]">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] sm:max-w-[82%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap border ${
                    msg.error
                      ? 'bg-red-50 text-red-900 border-red-200'
                      : msg.role === 'user'
                      ? 'bg-[#14181f] text-white border-[#14181f]'
                      : 'bg-white text-[#14181f] border-[#e5e7eb]'
                  }`}
                >
                  {msg.text}
                </div>

                {msg.products && msg.products.length > 0 && (
                  <div className="mt-2 w-full max-w-[90%] sm:max-w-[82%] grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {msg.products.map((p) => (
                      <div
                        key={p.code}
                        className="rounded-xl border border-[#f4cc8c] bg-[#fdf3e3] px-3 py-2 text-xs"
                      >
                        <div className="font-bold text-[#14181f] line-clamp-2">{p.name}</div>
                        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[#4b5563]">
                          <span className="font-mono">код: {p.code}</span>
                          <span className="font-extrabold text-[#c96f00] tabular-nums">
                            {formatRubles(p.price)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="border-t border-[#E5E7EB] bg-white p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {QUICK_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleAskAssistant(q)}
                  className="shrink-0 px-3 py-1 rounded-full border border-[#D1D5DB] bg-[#F9FAFB] hover:border-[#e8890c] hover:bg-[#fdf3e3] text-xs font-medium text-[#14181f] cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleAskAssistant(input);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Спросите про товар, аналог или расчёт на площадь..."
                className="flex-1 min-h-[42px] px-3.5 rounded-lg border border-[#D1D5DB] bg-[#F9FAFB] text-sm text-[#1D222B] focus:outline-none focus:border-[#e8890c] focus:bg-white"
              />
              <button
                type="submit"
                disabled={busy || !input.trim()}
                className="min-h-[42px] px-4 rounded-lg bg-[#e8890c] hover:bg-[#d27a07] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>{busy ? 'Думаю...' : 'Спросить'}</span>
              </button>
            </form>
          </div>
        </div>

        {/* Right column: Embed snippet, standalone module files, & catalog grounding check */}
        <aside className="space-y-4">
          <div className="bg-white border border-[#E5E7EB] rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-[0.06em] text-[#CE3804]">
                Встраивание на сайт (1 тег)
              </span>
              <button
                type="button"
                onClick={handleCopySnippet}
                className="px-2.5 py-1 rounded-md border border-[#D1D5DB] hover:border-[#CE3804] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Скопировано' : 'Копировать'}</span>
              </button>
            </div>
            <p className="text-xs text-[#4B5563] leading-relaxed">
              Вставьте этот код перед закрывающим <code className="font-mono">&lt;/body&gt;</code> на{' '}
              <span className="font-semibold">swift-horizon-fe48.htmlkin.ru</span> или в будущую версию сайта (указав домен вашего сервера):
            </p>
            <pre className="p-3 rounded-xl bg-[#14181f] text-[#f7c06a] text-[11px] font-mono overflow-x-auto leading-relaxed">
              {embedSnippet}
            </pre>
          </div>

          <div className="bg-white border border-[#E5E7EB] rounded-2xl p-4 sm:p-5 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.06em] text-[#1D222B]">
              <FolderGit2 className="w-4 h-4 text-[#CE3804]" />
              <span>Автономная папка для отдельной ветки</span>
            </div>
            <ul className="text-xs text-[#374151] space-y-1 font-mono">
              <li>ai-assistant/package.json</li>
              <li>ai-assistant/.env.example (OPENAI_API_KEY)</li>
              <li>ai-assistant/Dockerfile</li>
              <li>ai-assistant/src/server.ts</li>
              <li>ai-assistant/src/openaiAssistant.ts</li>
              <li>ai-assistant/src/catalog.ts</li>
              <li>ai-assistant/src/widgetScript.ts</li>
              <li>ai-assistant/data/stroymag41km_all_positions.txt</li>
            </ul>
            <p className="text-[11px] text-[#6B7280] pt-1">
              Запуск на отдельном сервере: <code className="font-mono">cd ai-assistant && npm install && npm start</code> (порт 3100).
            </p>
          </div>

          <div className="bg-white border border-[#E5E7EB] rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="text-xs font-bold uppercase tracking-[0.06em] text-[#1D222B]">
              Проверка поиска базы для OpenAI ({formatCount(previewTotal)} найдено)
            </div>
            <form onSubmit={handleSearchCatalogTool} className="flex gap-2">
              <input
                type="text"
                value={previewQuery}
                onChange={(e) => setPreviewQuery(e.target.value)}
                placeholder="Например: Пеноплэкс, Кнауф, SoundGuard..."
                className="flex-1 min-h-[38px] px-3 rounded-lg border border-[#D1D5DB] bg-[#F9FAFB] text-xs focus:outline-none focus:border-[#CE3804]"
              />
              <button
                type="submit"
                aria-label="Проверить поиск"
                className="min-h-[38px] px-3 rounded-lg bg-[#EBD142] text-[#1D222B] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Найти</span>
              </button>
            </form>
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {previewItems.map((item) => (
                <div
                  key={item.code}
                  className="p-2 rounded-lg border border-[#F3F4F6] bg-[#F9FAFB] text-xs flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#1D222B] truncate">{item.name}</div>
                    <div className="text-[11px] text-[#6B7280] font-mono">
                      {item.code} · {item.status}
                    </div>
                  </div>
                  <span className="font-mono font-bold text-[#CE3804] shrink-0 tabular-nums">
                    {formatRubles(item.price)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
