import { useState } from 'react';
import { CheckCircle2, Minus, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import type { CartItem, OrderDeliveryMethod, StoreOrder } from '../../shared/types';
import { formatRubles } from '../lib/format';
import { getTelegramWebApp } from '../lib/telegram';

interface MiniAppCartSheetProps {
  open: boolean;
  items: CartItem[];
  onClose: () => void;
  onUpdateQty: (code: string, delta: number) => void;
  onClearCart: () => void;
}

export function MiniAppCartSheet({
  open,
  items,
  onClose,
  onUpdateQty,
  onClearCart,
}: MiniAppCartSheetProps) {
  const tgWebApp = getTelegramWebApp();
  const tgUser = tgWebApp?.initDataUnsafe?.user;
  const tgInitData = tgWebApp?.initData || '';

  const [deliveryMethod, setDeliveryMethod] = useState<OrderDeliveryMethod>('pickup');
  const [customerName, setCustomerName] = useState<string>(tgUser?.first_name || '');
  const [phone, setPhone] = useState<string>('');
  const [address, setAddress] = useState<string>('');
  const [comment, setComment] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [confirmedOrder, setConfirmedOrder] = useState<StoreOrder | null>(null);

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
        className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col border border-[#E2DFD7]"
        role="dialog"
        aria-label="Корзина Mini App"
      >
        <div className="sm:hidden w-10 h-1.5 bg-[#D4D0C7] rounded-full mx-auto mt-3" />

        <div className="px-5 py-3.5 border-b border-[#E2DFD7] flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#14181F]">
              {confirmedOrder ? 'Заказ подтверждён' : `Корзина Mini App (${totalUnits})`}
            </h2>
            <p className="text-[11px] text-[#5A6270]">
              {tgInitData
                ? 'Подтверждено подписью Telegram · чек придёт в чат'
                : 'Проверка цен и наличия выполняется на сервере'}
            </p>
          </div>
          <button
            type="button"
            aria-label="Закрыть корзину"
            onClick={() => {
              setConfirmedOrder(null);
              onClose();
            }}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-[#5A6270] hover:bg-[#F2F0EA] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {confirmedOrder ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-[#14181F]">
                    Заказ #{confirmedOrder.id} принят
                  </div>
                  <p className="text-xs text-[#394150] mt-1">
                    {confirmedOrder.telegramVerified
                      ? 'Чек с составом заказа отправлен вам в чат Telegram-бота.'
                      : `Менеджер свяжется по номеру ${confirmedOrder.phone} для подтверждения.`}
                  </p>
                </div>
              </div>

              <div className="border border-[#E2DFD7] rounded-xl p-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-[#5A6270]">Получатель</span>
                  <span className="font-semibold text-[#14181F]">{confirmedOrder.customerName}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-[#5A6270] shrink-0">Получение</span>
                  <span className="font-medium text-right text-[#14181F]">
                    {confirmedOrder.address}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#ECEAE3]">
                  <span className="font-semibold text-[#14181F]">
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
                className="w-full min-h-[48px] rounded-xl bg-[#14181F] text-white text-sm font-semibold cursor-pointer"
              >
                {tgInitData ? 'Вернуться в чат бота' : 'Вернуться в каталог'}
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm font-semibold text-[#14181F]">Корзина пуста</p>
              <p className="mt-1 text-xs text-[#5A6270]">
                Добавьте нужные позиции из каталога Mini App.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="divide-y divide-[#ECEAE3] border border-[#E2DFD7] rounded-xl">
                {items.map(({ product, quantity }) => (
                  <div key={product.code} className="p-3.5 flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-mono text-[#5A6270]">код: {product.code}</div>
                      <div className="text-sm font-semibold text-[#14181F] leading-snug mt-0.5">
                        {product.name}
                      </div>
                      <div className="text-xs text-[#5A6270] mt-1 font-mono tabular-nums">
                        {formatRubles(product.price)} × {quantity} ={' '}
                        <span className="font-bold text-[#14181F]">
                          {formatRubles(product.price * quantity)}
                        </span>
                      </div>
                    </div>

                    <div className="inline-flex items-center border border-[#D8D4CB] rounded-lg shrink-0">
                      <button
                        type="button"
                        aria-label="Уменьшить"
                        onClick={() => onUpdateQty(product.code, -1)}
                        className="w-10 h-10 flex items-center justify-center hover:bg-[#F2F0EA] cursor-pointer"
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
                        className="w-10 h-10 flex items-center justify-center hover:bg-[#F2F0EA] cursor-pointer"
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
                  className="inline-flex items-center gap-1.5 text-[#5A6270] hover:text-red-700 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Очистить</span>
                </button>
                <span className="font-semibold text-[#14181F] tabular-nums">
                  Итого: <span className="font-mono text-base">{formatRubles(totalAmount)}</span>
                </span>
              </div>

              <form id="miniapp-checkout" onSubmit={handleSubmit} className="space-y-3 pt-3 border-t border-[#E2DFD7]">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDeliveryMethod('pickup')}
                    className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                      deliveryMethod === 'pickup'
                        ? 'border-[#14181F] bg-[#14181F] text-white'
                        : 'border-[#D8D4CB] bg-[#FAF9F6] text-[#14181F]'
                    }`}
                  >
                    Самовывоз (41 км)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeliveryMethod('delivery')}
                    className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold cursor-pointer ${
                      deliveryMethod === 'delivery'
                        ? 'border-[#14181F] bg-[#14181F] text-white'
                        : 'border-[#D8D4CB] bg-[#FAF9F6] text-[#14181F]'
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
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D8D4CB] bg-[#FAF9F6] text-sm focus:outline-none focus:border-[#14181F] focus:bg-white"
                />

                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Телефон * (+7 999 123-45-67)"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D8D4CB] bg-[#FAF9F6] text-sm font-mono focus:outline-none focus:border-[#14181F] focus:bg-white"
                />

                {deliveryMethod === 'delivery' && (
                  <input
                    type="text"
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Адрес доставки *"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D8D4CB] bg-[#FAF9F6] text-sm focus:outline-none focus:border-[#14181F] focus:bg-white"
                  />
                )}

                <input
                  type="text"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Комментарий к заказу (необязательно)"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#D8D4CB] bg-[#FAF9F6] text-sm focus:outline-none focus:border-[#14181F] focus:bg-white"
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
          <div className="p-4 border-t border-[#E2DFD7] bg-[#FAF9F6]">
            <div className="flex items-center gap-2 text-[11px] text-[#5A6270] mb-2">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span>Сумма рассчитывается на сервере по актуальному прайсу.</span>
            </div>
            <button
              type="submit"
              form="miniapp-checkout"
              disabled={submitting}
              className="w-full min-h-[48px] rounded-xl bg-[#D95B16] text-white text-sm font-bold hover:bg-[#B84A0E] cursor-pointer disabled:opacity-60"
            >
              {submitting ? 'Отправка заказа...' : `Оформить заказ · ${formatRubles(totalAmount)}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
