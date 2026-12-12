import { useEffect, useRef, useState } from 'react';
import { ExternalLink, RotateCcw, Send, ShieldCheck, ShoppingBag } from 'lucide-react';
import type { BotMessagePayload, BotSimulateResponse, CategoryMeta } from '../../shared/types';
import { formatCount, formatRubles, formatShortTime } from '../lib/format';
import { CategoryIcon } from './CategoryIcon';

interface BotSimulatorViewProps {
  botUsername: string | null;
  botMode: string;
  miniAppPubliclyReachable: boolean;
  categories: CategoryMeta[];
  totalCatalogItems: number;
  onOpenMiniApp: (categorySlug?: string) => void;
}

export function BotSimulatorView({
  botUsername,
  botMode,
  miniAppPubliclyReachable,
  categories,
  totalCatalogItems,
  onOpenMiniApp,
}: BotSimulatorViewProps) {
  const [sessionId, setSessionId] = useState<string>(() => `web-${Date.now()}`);
  const [messages, setMessages] = useState<BotMessagePayload[]>([]);
  const [cartCount, setCartCount] = useState<number>(0);
  const [cartTotal, setCartTotal] = useState<number>(0);
  const [inputText, setInputText] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const sendToBot = async (payload: { text?: string; callbackData?: string }, sid = sessionId) => {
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
      setCartCount(data.cartCount);
      setCartTotal(data.cartTotal);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void sendToBot({ text: '/start' }, sessionId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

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
    setCartCount(0);
    setCartTotal(0);
    setSessionId(`web-${Date.now()}`);
  };

  const handleQuickCategory = (catIndex: number) => {
    void sendToBot({ callbackData: `c:${catIndex}:0` });
  };

  return (
    <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-12">
      <section className="mb-6 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4 border-b border-[#E2DFD7] pb-5">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.08em] text-[#D95B16] mb-1.5">
            СтройМаг 41КМ · Telegram-бот + Mini App
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#14181F]">
            Каталог в чате и Mini App внутри Telegram
          </h1>
          <p className="mt-1.5 text-sm text-[#5A6270] max-w-2xl">
            {formatCount(totalCatalogItems)} товаров в {categories.length} профильных категориях доступны как прямо в переписке с ботом, так и в быстром Mini App каталоге.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {botUsername && (
            <a
              href={`https://t.me/${botUsername}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-4 py-2.5 rounded-lg bg-[#D95B16] text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#B84A0E] transition-colors"
            >
              <span>Открыть @{botUsername}</span>
              <ExternalLink className="w-4 h-4" />
            </a>
          )}
          <button
            type="button"
            onClick={() => onOpenMiniApp()}
            className="min-h-[44px] px-4 py-2.5 rounded-lg bg-[#14181F] text-white text-sm font-semibold hover:bg-[#272E3B] cursor-pointer"
          >
            Открыть Mini App
          </button>
          <button
            type="button"
            onClick={handleResetChat}
            className="min-h-[44px] px-4 py-2.5 rounded-lg border border-[#D4D0C7] bg-white text-sm font-semibold text-[#14181F] inline-flex items-center gap-2 hover:border-[#14181F] cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Сбросить диалог</span>
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-6 items-start">
        {/* Interactive Bot Chat Window */}
        <div className="bg-white border border-[#E2DFD7] rounded-xl overflow-hidden flex flex-col h-[680px]">
          <div className="px-4 py-3 bg-[#14181F] text-white flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-[#D95B16] flex items-center justify-center font-bold text-sm shrink-0">
                41
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold truncate">
                  {botUsername ? `@${botUsername}` : 'СтройМаг 41КМ Бот'}
                </div>
                <div className="text-[11px] text-white/70">
                  режим: {botMode} · {categories.length} категорий · {formatCount(totalCatalogItems)} поз.
                </div>
              </div>
            </div>

            {cartCount > 0 && (
              <button
                type="button"
                onClick={() => void sendToBot({ callbackData: 'cart' })}
                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 tabular-nums"
              >
                <ShoppingBag className="w-3.5 h-3.5 text-[#FF8A4C]" />
                <span>
                  {cartCount} шт. · {formatRubles(cartTotal)}
                </span>
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#EAE7DF]">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] sm:max-w-[78%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap border ${
                    msg.sender === 'user'
                      ? 'bg-[#14181F] text-white border-[#14181F]'
                      : 'bg-white text-[#14181F] border-[#D8D4CB]'
                  }`}
                >
                  <div>{msg.text}</div>
                  <div
                    className={`mt-1 text-[10px] text-right font-mono tabular-nums ${
                      msg.sender === 'user' ? 'text-white/60' : 'text-[#7A818D]'
                    }`}
                  >
                    {formatShortTime(msg.timestamp)}
                  </div>
                </div>

                {msg.sender === 'bot' && msg.inlineKeyboard && msg.inlineKeyboard.length > 0 && (
                  <div className="mt-1.5 w-full max-w-[90%] sm:max-w-[78%] space-y-1.5">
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
                                  onOpenMiniApp(u.searchParams.get('cat') || undefined);
                                } catch {
                                  onOpenMiniApp();
                                }
                              }}
                              className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#14181F] hover:bg-[#D95B16] text-white text-xs font-semibold text-center transition-colors cursor-pointer truncate"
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
                              className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-lg bg-white/95 hover:bg-white border border-[#CFCBC0] hover:border-[#14181F] text-[#14181F] text-xs font-semibold text-center transition-colors cursor-pointer truncate disabled:opacity-60"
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

          <div className="border-t border-[#E2DFD7] bg-white p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {[
                '/start',
                '/catalog',
                '/search Ceresit',
                '/search SoundGuard',
                '/cart',
                '/orders',
                '/help',
              ].map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  disabled={busy}
                  onClick={() => void sendToBot({ text: cmd })}
                  className="shrink-0 px-2.5 py-1 rounded-md border border-[#D8D4CB] bg-[#FAF9F6] hover:border-[#14181F] font-mono text-xs text-[#14181F] cursor-pointer"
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
                placeholder="Команда (/catalog) или поиск товара (Knauf, затирка, 1-1-6-2)..."
                className="flex-1 min-h-[44px] px-3.5 rounded-lg border border-[#D8D4CB] bg-[#FAF9F6] text-sm text-[#14181F] focus:outline-none focus:border-[#14181F] focus:bg-white"
              />
              <button
                type="submit"
                disabled={busy || !inputText.trim()}
                aria-label="Отправить сообщение"
                className="min-h-[44px] px-4 rounded-lg bg-[#14181F] text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#D95B16] transition-colors cursor-pointer disabled:opacity-45"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Отправить</span>
              </button>
            </form>
          </div>
        </div>

        {/* Right Column: Live Status & 15 Bot Categories Index */}
        <aside className="space-y-4">
          <div className="bg-white border border-[#E2DFD7] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-[0.06em] text-[#5A6270]">
                Статус бота
              </span>
              <span className="font-mono text-xs text-[#5A6270]">{botMode}</span>
            </div>
            <div className="flex items-center gap-2 text-base font-bold text-[#14181F]">
              <span
                className={`w-2 h-2 rounded-full ${
                  botUsername ? 'bg-emerald-600' : 'bg-amber-600'
                }`}
              />
              <span>
                {botUsername ? `@${botUsername} в сети` : 'Ожидает токен в Secrets'}
              </span>
            </div>
            <div className="pt-2 border-t border-[#ECEAE3] text-xs text-[#394150] space-y-2">
              <div className="flex items-start gap-2">
                <span
                  className={`w-2 h-2 rounded-full mt-1 shrink-0 ${
                    miniAppPubliclyReachable ? 'bg-emerald-600' : 'bg-amber-600'
                  }`}
                />
                <span>
                  {miniAppPubliclyReachable
                    ? 'Mini App открывается напрямую внутри Telegram.'
                    : 'Чтобы Mini App открывался внутри самого Telegram без ошибки 401, нажмите Publish в верхней панели (сейчас превью-адрес закрыт авторизацией Google). В чате бота каталог работает уже сейчас.'}
                </span>
              </div>
              <div className="flex items-start gap-2.5 pt-2 border-t border-[#ECEAE3]">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>
                  Проверка секрета Webhook, защита от флуда, серверный расчёт цен по таблице и валидация телефонов.
                </span>
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#E2DFD7] rounded-xl p-4">
            <div className="flex items-center justify-between px-1 pb-2.5 mb-2 border-b border-[#ECEAE3]">
              <span className="text-xs font-bold uppercase tracking-[0.06em] text-[#5A6270]">
                15 категорий в боте
              </span>
              <span className="font-mono text-xs text-[#14181F] font-semibold tabular-nums">
                {formatCount(totalCatalogItems)} тов.
              </span>
            </div>
            <div className="space-y-1 max-h-[380px] overflow-y-auto pr-1">
              {categories.map((cat, idx) => (
                <button
                  key={cat.slug}
                  type="button"
                  disabled={busy}
                  onClick={() => handleQuickCategory(idx)}
                  className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg hover:bg-[#F2F0EA] flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <CategoryIcon slug={cat.slug} className="w-3.5 h-3.5 text-[#5A6270] shrink-0" />
                    <span className="text-[#14181F] font-medium truncate" title={cat.name}>
                      {cat.name}
                    </span>
                  </span>
                  <span className="font-mono text-[#5A6270] tabular-nums shrink-0">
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
