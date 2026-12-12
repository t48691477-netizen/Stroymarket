import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, RotateCcw, Send, ShieldCheck, ShoppingBag } from 'lucide-react';
import type { BotMessagePayload, BotSimulateResponse, CategoryMeta } from '../../shared/types';
import { formatCount, formatRubles, formatShortTime } from '../lib/format';
import { CategoryIcon } from './CategoryIcon';

interface BotSimulatorViewProps {
  sessionId: string;
  onResetSession: () => void;
  botUsername: string | null;
  botMode: string;
  miniAppPubliclyReachable: boolean;
  categories: CategoryMeta[];
  totalCatalogItems: number;
  cartCount: number;
  cartTotal: number;
  onOpenMiniApp: (categorySlug?: string, openCart?: boolean) => void;
  onOpenCart: () => void;
  onCartSynced: () => void;
}

export function BotSimulatorView({
  sessionId,
  onResetSession,
  botUsername,
  botMode,
  miniAppPubliclyReachable,
  categories,
  totalCatalogItems,
  cartCount: sharedCartCount,
  cartTotal: sharedCartTotal,
  onOpenMiniApp,
  onOpenCart,
  onCartSynced,
}: BotSimulatorViewProps) {
  const [messages, setMessages] = useState<BotMessagePayload[]>([]);
  const [botCartCount, setBotCartCount] = useState<number>(sharedCartCount);
  const [botCartTotal, setBotCartTotal] = useState<number>(sharedCartTotal);
  const [inputText, setInputText] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const onCartSyncedRef = useRef(onCartSynced);
  onCartSyncedRef.current = onCartSynced;

  const sendToBot = useCallback(
    async (payload: { text?: string; callbackData?: string }, sid = sessionId) => {
      setBusy(true);
      try {
        const res = await fetch('/api/bot/simulate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionId: sid,
            ...payload,
          }),
        });
        if (!res.ok) {
          setBusy(false);
          return;
        }
        const data = (await res.json()) as BotSimulateResponse;
        setMessages(data.messages);
        setBotCartCount(data.cartCount);
        setBotCartTotal(data.cartTotal);
        onCartSyncedRef.current();
      } finally {
        setBusy(false);
      }
    },
    [sessionId]
  );

  useEffect(() => {
    let active = true;
    const loadOrStart = async () => {
      try {
        const res = await fetch('/api/bot/history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId }),
        });
        if (res.ok && active) {
          const data = (await res.json()) as BotSimulateResponse;
          if (Array.isArray(data.messages) && data.messages.length > 0) {
            setMessages(data.messages);
            setBotCartCount(data.cartCount);
            setBotCartTotal(data.cartTotal);
            return;
          }
        }
      } catch {
        // fallback to /start below
      }
      if (active) {
        await sendToBot({ text: '/start' }, sessionId);
      }
    };
    void loadOrStart();
    return () => {
      active = false;
    };
  }, [sessionId, sendToBot]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSubmitText = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed || busy) return;
    setInputText('');
    await sendToBot({ text: trimmed });
  };

  const handleResetChat = () => {
    setMessages([]);
    setBotCartCount(0);
    setBotCartTotal(0);
    onResetSession();
  };

  const handleQuickCategory = (categorySlug: string) => {
    onOpenMiniApp(categorySlug);
  };

  const displayCartCount = sharedCartCount || botCartCount;
  const displayCartTotal = sharedCartCount > 0 ? sharedCartTotal : botCartTotal;

  return (
    <div className="max-w-[1380px] mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-6 pb-24 md:pb-12">
      <section className="mb-5 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 border-b border-[#E5E7EB] pb-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-[0.08em] text-[#CE3804] mb-1">
            ТД СтройМаг 41КМ · Telegram-бот и Mini App
          </div>
          <h1 className="text-xl sm:text-2xl lg:text-3xl font-extrabold tracking-tight text-[#1D222B]">
            Запуск Mini App и заказы в Telegram
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#4B5563] max-w-2xl">
            Каталог из {formatCount(totalCatalogItems)} товаров ({categories.length} категорий) и корзина работают в Mini App. В чате бота — запуск Mini App, статусы заказов и контакты.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {botUsername && (
            <a
              href={`https://t.me/${botUsername}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[42px] px-4 py-2 rounded-lg bg-[#CE3804] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 hover:bg-[#B23003] transition-colors"
            >
              <span>Открыть @{botUsername}</span>
              <ExternalLink className="w-4 h-4" />
            </a>
          )}
          <button
            type="button"
            onClick={() => onOpenMiniApp()}
            className="min-h-[42px] px-4 py-2 rounded-lg bg-[#EBD142] text-[#1D222B] text-xs sm:text-sm font-bold hover:bg-[#DFC32E] cursor-pointer"
          >
            Открыть Mini App
          </button>
          <button
            type="button"
            onClick={handleResetChat}
            className="min-h-[42px] px-3.5 py-2 rounded-lg border border-[#D1D5DB] bg-white text-xs sm:text-sm font-semibold text-[#1D222B] inline-flex items-center gap-2 hover:border-[#CE3804] cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Сбросить</span>
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_310px] lg:grid-cols-[minmax(0,1fr)_360px] gap-5 items-start">
        {/* Interactive Bot Chat Window */}
        <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden flex flex-col h-[560px] sm:h-[640px] lg:h-[670px] shadow-xs">
          <div className="px-4 py-3 bg-[#CE3804] text-white flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-[#EBD142] text-[#1D222B] flex items-center justify-center font-extrabold text-sm shrink-0">
                41
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold truncate">
                  {botUsername ? `@${botUsername}` : 'СтройМаг 41КМ Бот'}
                </div>
                <div className="text-[11px] text-white/85">
                  режим: {botMode} · {categories.length} категорий · {formatCount(totalCatalogItems)} поз.
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenCart}
              className="px-3 py-1.5 rounded-lg bg-[#EBD142] hover:bg-[#DFC32E] text-[#1D222B] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 tabular-nums"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>
                {displayCartCount > 0
                  ? `${displayCartCount} шт. · ${formatRubles(displayCartTotal)}`
                  : 'Корзина'}
              </span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3.5 bg-[#F3F4F6]">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[92%] sm:max-w-[82%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap border ${
                    msg.sender === 'user'
                      ? 'bg-[#1D222B] text-white border-[#1D222B]'
                      : 'bg-white text-[#1D222B] border-[#E5E7EB]'
                  }`}
                >
                  <div>{msg.text}</div>
                  <div
                    className={`mt-1 text-[10px] text-right font-mono tabular-nums ${
                      msg.sender === 'user' ? 'text-white/60' : 'text-[#6B7280]'
                    }`}
                  >
                    {formatShortTime(msg.timestamp)}
                  </div>
                </div>

                {msg.sender === 'bot' && msg.inlineKeyboard && msg.inlineKeyboard.length > 0 && (
                  <div className="mt-1.5 w-full max-w-[92%] sm:max-w-[82%] space-y-1.5">
                    {msg.inlineKeyboard.map((row, rowIdx) => (
                      <div key={rowIdx} className="flex gap-1.5">
                        {row.map((btn, btnIdx) =>
                          btn.webAppUrl ? (
                            <button
                              key={btnIdx}
                              type="button"
                              onClick={() => {
                                try {
                                  const u = new URL(btn.webAppUrl!);
                                  if (u.protocol === 'https:') {
                                    onOpenMiniApp(
                                      u.searchParams.get('cat') || undefined,
                                      u.searchParams.get('view') === 'cart'
                                    );
                                    return;
                                  }
                                } catch {
                                  // fallback below
                                }
                                onOpenMiniApp();
                              }}
                              className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#EBD142] hover:bg-[#DFC32E] text-[#1D222B] text-xs font-bold text-center transition-colors cursor-pointer truncate"
                            >
                              {btn.text}
                            </button>
                          ) : (
                            <button
                              key={btnIdx}
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                if (btn.callbackData && btn.callbackData !== 'noop') {
                                  void sendToBot({ callbackData: btn.callbackData });
                                }
                              }}
                              className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white hover:bg-[#FFFBEB] border border-[#D1D5DB] hover:border-[#EBD142] text-[#1D222B] text-xs font-semibold text-center transition-colors cursor-pointer truncate disabled:opacity-60"
                            >
                              {btn.text}
                            </button>
                          )
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            <div ref={scrollEndRef} />
          </div>

          <div className="border-t border-[#E5E7EB] bg-white p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {['/start', '/orders', '/help'].map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  disabled={busy}
                  onClick={() => void sendToBot({ text: cmd })}
                  className="shrink-0 px-2.5 py-1 rounded-md border border-[#D1D5DB] bg-[#F9FAFB] hover:border-[#CE3804] font-mono text-xs text-[#1D222B] cursor-pointer"
                >
                  {cmd}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmitText} className="flex gap-2">
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Команда (/start, /orders, /help) или вопрос боту..."
                className="flex-1 min-h-[42px] px-3.5 rounded-lg border border-[#D1D5DB] bg-[#F9FAFB] text-sm text-[#1D222B] focus:outline-none focus:border-[#CE3804] focus:bg-white"
              />
              <button
                type="submit"
                disabled={busy || !inputText.trim()}
                aria-label="Отправить сообщение"
                className="min-h-[42px] px-4 rounded-lg bg-[#EBD142] hover:bg-[#DFC32E] text-[#1D222B] text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-45"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Отправить</span>
              </button>
            </form>
          </div>
        </div>

        {/* Right Column: Live Status & 15 Bot Categories Index */}
        <aside className="space-y-4">
          <div className="bg-white border border-[#E5E7EB] rounded-xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-[0.06em] text-[#6B7280]">
                Статус бота
              </span>
              <span className="font-mono text-xs text-[#6B7280]">{botMode}</span>
            </div>
            <div className="flex items-center gap-2 text-base font-bold text-[#1D222B]">
              <span
                className={`w-2 h-2 rounded-full ${
                  botUsername ? 'bg-emerald-600' : 'bg-amber-600'
                }`}
              />
              <span>
                {botUsername ? `@${botUsername} в сети` : 'Ожидает токен в Secrets'}
              </span>
            </div>
            <div className="pt-2 border-t border-[#F3F4F6] text-xs text-[#374151] space-y-2">
              <div className="flex items-start gap-2">
                <span
                  className={`w-2 h-2 rounded-full mt-1 shrink-0 ${
                    miniAppPubliclyReachable ? 'bg-emerald-600' : 'bg-amber-600'
                  }`}
                />
                <span>
                  {miniAppPubliclyReachable
                    ? 'Mini App открывается напрямую внутри Telegram.'
                    : 'Чтобы Mini App открывался внутри самого Telegram без ошибки 401, нажмите Publish в верхней панели (сейчас превью-адрес закрыт авторизацией Google).'}
                </span>
              </div>
              <div className="flex items-start gap-2.5 pt-2 border-t border-[#F3F4F6]">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>
                  Проверка секрета Webhook, защита от флуда, серверный расчёт цен по таблице и валидация телефонов.
                </span>
              </div>
            </div>
          </div>

          <div className="bg-white border-2 border-[#EBD142] rounded-xl p-3.5 sm:p-4">
            <div className="flex items-center justify-between px-1 pb-2.5 mb-2 border-b border-[#F3F4F6]">
              <span className="text-xs font-bold uppercase tracking-[0.06em] text-[#CE3804]">
                15 категорий Mini App
              </span>
              <span className="font-mono text-xs text-[#1D222B] font-bold tabular-nums">
                {formatCount(totalCatalogItems)} тов.
              </span>
            </div>
            <div className="space-y-0.5 max-h-[380px] overflow-y-auto pr-1">
              {categories.map((cat) => (
                <button
                  key={cat.slug}
                  type="button"
                  onClick={() => handleQuickCategory(cat.slug)}
                  className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg hover:bg-[#FEF9C3]/60 flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <CategoryIcon slug={cat.slug} className="w-3.5 h-3.5 text-[#CE3804] shrink-0" />
                    <span className="text-[#1D222B] font-medium truncate" title={cat.name}>
                      {cat.name}
                    </span>
                  </span>
                  <span className="font-mono text-[#6B7280] tabular-nums shrink-0">
                    {cat.totalCount}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
