import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Layers,
  Minus,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { CartItem, OrderDeliveryMethod, StoreOrder } from '../../shared/types';
import { formatRubles } from '../lib/format';
import { getTelegramWebApp } from '../lib/telegram';
import { CartVisualGraphic } from './CategoryArtwork';

interface MiniAppCartSheetProps {
  open: boolean;
  items: CartItem[];
  sessionId?: string;
  onClose: () => void;
  onUpdateQty: (code: string, delta: number) => void;
  onClearCart: () => void;
  onOpenMiniAppCatalog?: () => void;
}

const CHECKOUT_PREFS_KEY = 'stroymag_checkout_prefs_v1';

export function MiniAppCartSheet({
  open,
  items,
  sessionId,
  onClose,
  onUpdateQty,
  onClearCart,
  onOpenMiniAppCatalog,
}: MiniAppCartSheetProps) {
  const tgWebApp = getTelegramWebApp();
  const tgUser = tgWebApp?.initDataUnsafe?.user;
  const tgInitData = tgWebApp?.initData || '';

  const [savedPrefs] = useState(() => {
    try {
      const raw = window.localStorage.getItem(CHECKOUT_PREFS_KEY);
      if (raw) {
        return JSON.parse(raw) as {
          deliveryMethod?: OrderDeliveryMethod;
          customerName?: string;
          phone?: string;
          address?: string;
        };
      }
    } catch {
      // ignore storage errors
    }
    return {};
  });

  const [deliveryMethod, setDeliveryMethod] = useState<OrderDeliveryMethod>(
    savedPrefs.deliveryMethod === 'delivery' ? 'delivery' : 'pickup'
  );
  const [customerName, setCustomerName] = useState<string>(
    savedPrefs.customerName || tgUser?.first_name || ''
  );
  const [phone, setPhone] = useState<string>(savedPrefs.phone || '');
  const [address, setAddress] = useState<string>(savedPrefs.address || '');
  const [comment, setComment] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [confirmedOrder, setConfirmedOrder] = useState<StoreOrder | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        CHECKOUT_PREFS_KEY,
        JSON.stringify({ deliveryMethod, customerName, phone, address })
      );
    } catch {
      // ignore storage errors
    }
  }, [deliveryMethod, customerName, phone, address]);

  if (!open) return null;

  const totalUnits = items.reduce((acc, item) => acc + item.quantity, 0);
  const totalAmount = items.reduce((acc, item) => acc + item.product.price * item.quantity, 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: items.map((i) => ({ code: i.product.code, quantity: i.quantity })),
          customerName,
          phone,
          deliveryMethod,
          address,
          comment,
          telegramInitData: tgInitData || undefined,
          sessionId: !tgInitData ? sessionId : undefined,
        }),
      });
      const json = (await res.json()) as { order?: StoreOrder; error?: string };
      if (!res.ok || !json.order) {
        setError(json.error || 'Не удалось оформить заказ.');
        setSubmitting(false);
        return;
      }

      setConfirmedOrder(json.order);
      onClearCart();
      setSubmitting(false);
    } catch {
      setError('Ошибка соединения с сервером.');
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs">
      <div
        className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col border border-[#E5E7EB] shadow-xl"
        role="dialog"
        aria-label="Корзина Mini App"
      >
        <div className="sm:hidden w-10 h-1.5 bg-[#D1D5DB] rounded-full mx-auto mt-3" />

        <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex items-center justify-between">
          <div>
            <h2 className="text-base font-extrabold text-[#1D222B]">
              {confirmedOrder ? 'Заказ подтверждён' : `Корзина Mini App (${totalUnits} шт.)`}
            </h2>
            <p className="text-[11px] text-[#6B7280]">
              {tgInitData
                ? 'Сохраняется автоматически · чек придёт в чат @stroymag_shop_bot'
                : 'Сохраняется автоматически без регистрации'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Закрыть корзину"
            onClick={() => {
              setConfirmedOrder(null);
              onClose();
            }}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-[#6B7280] hover:bg-[#F3F4F6] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Interactive Visual Cart Card ("Картинка корзины") with Mini App entry */}
          {!confirmedOrder && (
            <div className="border-2 border-[#EBD142] rounded-2xl bg-[#FFFDF4] p-3.5 sm:p-4 space-y-3">
              <div className="flex items-center gap-3.5">
                <div className="bg-white border border-[#E5E7EB] rounded-xl p-2 shrink-0">
                  <CartVisualGraphic
                    count={totalUnits}
                    className="w-16 h-14 sm:w-20 sm:h-16"
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#CE3804]">
                    Корзина Mini App
                  </div>
                  <div className="text-base sm:text-lg font-extrabold text-[#1D222B] font-mono tabular-nums mt-0.5">
                    {totalUnits > 0
                      ? `${totalUnits} шт. · ${formatRubles(totalAmount)}`
                      : 'Корзина пока пуста'}
                  </div>
                  <div className="mt-1 text-[11px] text-[#4B5563]">
                    Сохраняется автоматически без регистрации
                  </div>
                </div>
              </div>

              {onOpenMiniAppCatalog && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenMiniAppCatalog();
                    }}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-[#EBD142] hover:bg-[#DFC32E] text-[#1D222B] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Layers className="w-4 h-4 shrink-0" />
                    <span>Открыть каталог Mini App</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {confirmedOrder ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-[#1D222B]">
                    Заказ #{confirmedOrder.id} принят
                  </div>
                  <p className="text-xs text-[#374151] mt-1">
                    {confirmedOrder.telegramVerified
                      ? 'Чек с составом заказа отправлен вам в чат Telegram-бота.'
                      : `Менеджер свяжется по номеру ${confirmedOrder.phone} для подтверждения.`}
                  </p>
                </div>
              </div>

              <div className="border border-[#E5E7EB] rounded-xl p-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Получатель</span>
                  <span className="font-semibold text-[#1D222B]">{confirmedOrder.customerName}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-[#6B7280] shrink-0">Получение</span>
                  <span className="font-medium text-right text-[#1D222B]">
                    {confirmedOrder.address}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#F3F4F6]">
                  <span className="font-semibold text-[#1D222B]">
                    Итого ({confirmedOrder.totalUnits} шт.)
                  </span>
                  <span className="font-mono font-bold tabular-nums">
                    {formatRubles(confirmedOrder.totalAmount)}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setConfirmedOrder(null);
                  onClose();
                  if (tgInitData) {
                    tgWebApp?.close?.();
                  }
                }}
                className="w-full min-h-[48px] rounded-xl bg-[#CE3804] text-white text-sm font-bold cursor-pointer"
              >
                {tgInitData ? 'Вернуться в чат бота' : 'Вернуться в каталог'}
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="py-6 text-center">
              <p className="text-sm font-semibold text-[#1D222B]">
                Добавьте товары из каталога Mini App
              </p>
              <p className="mt-1 text-xs text-[#6B7280]">
                Все выбранные позиции сразу отобразятся здесь и сохранятся даже после перезагрузки.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="divide-y divide-[#F3F4F6] border border-[#E5E7EB] rounded-xl">
                {items.map(({ product, quantity }) => (
                  <div key={product.code} className="p-3.5 flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px]">
                        <span className="font-mono text-[#6B7280]">код: {product.code}</span>
                      </div>
                      <div className="text-sm font-semibold text-[#1D222B] leading-snug mt-1">
                        {product.name}
                      </div>
                      <div className="text-xs text-[#6B7280] mt-1 font-mono tabular-nums">
                        {formatRubles(product.price)} × {quantity} ={' '}
                        <span className="font-bold text-[#1D222B]">
                          {formatRubles(product.price * quantity)}
                        </span>
                      </div>
                    </div>

                    <div className="inline-flex items-center border-2 border-[#EBD142] bg-[#FFFBEB] rounded-lg shrink-0">
                      <button
                        type="button"
                        aria-label="Уменьшить"
                        onClick={() => onUpdateQty(product.code, -1)}
                        className="w-9 h-9 flex items-center justify-center hover:bg-[#FEF08A] cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-2 font-mono text-xs font-bold tabular-nums">
                        {quantity}
                      </span>
                      <button
                        type="button"
                        aria-label="Увеличить"
                        onClick={() => onUpdateQty(product.code, 1)}
                        className="w-9 h-9 flex items-center justify-center hover:bg-[#FEF08A] cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={onClearCart}
                  className="inline-flex items-center gap-1.5 text-[#6B7280] hover:text-red-700 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Очистить</span>
                </button>
                <span className="font-semibold text-[#1D222B] tabular-nums">
                  Итого: <span className="font-mono text-base">{formatRubles(totalAmount)}</span>
                </span>
              </div>

              <form id="miniapp-checkout" onSubmit={handleSubmit} className="space-y-3 pt-3 border-t border-[#E5E7EB]">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDeliveryMethod('pickup')}
                    className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                      deliveryMethod === 'pickup'
                        ? 'border-[#CE3804] bg-[#CE3804] text-white'
                        : 'border-[#D1D5DB] bg-[#F9FAFB] text-[#1D222B]'
                    }`}
                  >
                    Самовывоз (41 км)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeliveryMethod('delivery')}
                    className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                      deliveryMethod === 'delivery'
                        ? 'border-[#CE3804] bg-[#CE3804] text-white'
                        : 'border-[#D1D5DB] bg-[#F9FAFB] text-[#1D222B]'
                    }`}
                  >
                    Доставка
                  </button>
                </div>

                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Ваше имя *"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] text-sm focus:outline-none focus:border-[#CE3804] focus:bg-white"
                />

                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Телефон * (+7 999 123-45-67)"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] text-sm font-mono focus:outline-none focus:border-[#CE3804] focus:bg-white"
                />

                {deliveryMethod === 'delivery' && (
                  <input
                    type="text"
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Адрес доставки *"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] text-sm focus:outline-none focus:border-[#CE3804] focus:bg-white"
                  />
                )}

                <input
                  type="text"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Комментарий к заказу (необязательно)"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] text-sm focus:outline-none focus:border-[#CE3804] focus:bg-white"
                />

                {error && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-800">
                    {error}
                  </div>
                )}
              </form>
            </div>
          )}
        </div>

        {items.length > 0 && !confirmedOrder && (
          <div className="p-4 border-t border-[#E5E7EB] bg-[#F9FAFB]">
            <div className="flex items-center gap-2 text-[11px] text-[#6B7280] mb-2">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span>Сумма рассчитывается на сервере по актуальному прайсу.</span>
            </div>
            <button
              type="submit"
              form="miniapp-checkout"
              disabled={submitting}
              className="w-full min-h-[48px] rounded-xl bg-[#EBD142] hover:bg-[#DFC32E] text-[#1D222B] text-sm font-bold cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Отправка заказа...' : `Оформить заказ · ${formatRubles(totalAmount)}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
