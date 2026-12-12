import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Lock,
  RefreshCw,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import type {
  AdminAuthStatus,
  BotConnectionStatus,
  OrderStatus,
  SecurityEvent,
  StoreOrder,
} from '../../shared/types';
import { formatDateTime, formatRubles } from '../lib/format';

interface AdminConsoleViewProps {
  adminToken: string | null;
  onSetAdminToken: (token: string | null) => void;
}

interface DashboardPayload {
  bot: BotConnectionStatus;
  orders: StoreOrder[];
  audit: SecurityEvent[];
}

const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  new: 'Новый',
  confirmed: 'Подтверждён',
  assembling: 'Сборка на складе',
  completed: 'Выполнен',
  cancelled: 'Отменён',
};

const SOURCE_LABELS: Record<StoreOrder['source'], string> = {
  telegram_bot: 'TG-бот (чат)',
  telegram_webapp: 'Mini App',
  miniapp_preview: 'Mini App (тест)',
  simulator: 'Тренажёр чата',
};

export function AdminConsoleView({
  adminToken,
  onSetAdminToken,
}: AdminConsoleViewProps) {
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [passcode, setPasscode] = useState<string>('');
  const [authError, setAuthError] = useState<string>('');
  const [authSubmitting, setAuthSubmitting] = useState<boolean>(false);

  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [loadingDash, setLoadingDash] = useState<boolean>(false);
  const [modeMessage, setModeMessage] = useState<string>('');

  const fetchAuthStatus = useCallback(async () => {
    const res = await fetch('/api/admin/status', {
      headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : undefined,
    });
    if (res.ok) {
      const json = (await res.json()) as AdminAuthStatus;
      setAuthStatus(json);
      if (!json.authenticated && adminToken) {
        onSetAdminToken(null);
      }
    }
  }, [adminToken, onSetAdminToken]);

  const fetchDashboard = useCallback(async () => {
    if (!adminToken) return;
    setLoadingDash(true);
    try {
      const res = await fetch('/api/admin/dashboard', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        setLoadingDash(false);
        return;
      }
      if (res.ok) {
        const json = (await res.json()) as DashboardPayload;
        setDashboard(json);
      }
    } finally {
      setLoadingDash(false);
    }
  }, [adminToken, onSetAdminToken]);

  useEffect(() => {
    void fetchAuthStatus();
  }, [fetchAuthStatus]);

  useEffect(() => {
    if (adminToken) {
      void fetchDashboard();
    }
  }, [adminToken, fetchDashboard]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authStatus) return;
    setAuthError('');
    setAuthSubmitting(true);

    const endpoint = authStatus.configured ? '/api/admin/login' : '/api/admin/claim';
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const json = (await res.json()) as {
        token?: string;
        status?: AdminAuthStatus;
        error?: string;
      };
      if (!res.ok || !json.token) {
        setAuthError(json.error || 'Ошибка авторизации.');
        setAuthSubmitting(false);
        return;
      }
      setPasscode('');
      onSetAdminToken(json.token);
      if (json.status) {
        setAuthStatus(json.status);
      }
    } catch {
      setAuthError('Ошибка соединения с сервером.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleOrderStatusChange = async (orderId: string, status: OrderStatus) => {
    if (!adminToken) return;
    const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      void fetchDashboard();
    }
  };

  const handleSwitchBotMode = async (mode: 'polling' | 'webhook') => {
    if (!adminToken) return;
    setModeMessage('');
    const res = await fetch('/api/admin/bot/mode', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ mode }),
    });
    const json = (await res.json()) as { message?: string; error?: string };
    setModeMessage(json.message || json.error || '');
    void fetchDashboard();
  };

  const handleExportCsv = () => {
    if (!dashboard || dashboard.orders.length === 0) return;
    const sanitizeCsvCell = (raw: string) => {
      const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const header = ['Номер', 'Дата', 'Статус', 'Источник', 'Клиент', 'Телефон', 'Адрес', 'Позиций', 'Сумма'];
    const rows = dashboard.orders.map((o) => [
      o.id,
      o.createdAt,
      ORDER_STATUS_LABELS[o.status],
      SOURCE_LABELS[o.source],
      o.customerName,
      o.phone,
      o.address,
      String(o.totalUnits),
      String(o.totalAmount),
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => sanitizeCsvCell(cell)).join(';'))
      .join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stroymag41km-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!authStatus) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16">
        <div className="bg-white border border-[#E5E7EB] rounded-xl p-8 text-center text-sm text-[#6B7280]">
          Проверка статуса защиты...
        </div>
      </div>
    );
  }

  if (!adminToken) {
    return (
      <div className="max-w-[1040px] mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
          {/* Auth Form */}
          <div className="bg-white border border-[#E5E7EB] rounded-xl p-5 sm:p-8 shadow-xs">
            <div className="w-11 h-11 rounded-xl bg-[#CE3804] text-white flex items-center justify-center mb-4">
              <Lock className="w-5 h-5" />
            </div>
            <h1 className="text-xl font-extrabold text-[#1D222B]">
              {authStatus.configured
                ? 'Вход в консоль управления'
                : 'Первичная настройка защиты администратора'}
            </h1>
            <p className="mt-1.5 text-sm text-[#4B5563]">
              {authStatus.configured
                ? 'Введите пароль администратора для просмотра заказов, управления режимом бота и журнала безопасности.'
                : 'Задайте пароль администратора (минимум 8 символов). Пароль сохраняется на сервере в виде криптографического хеша.'}
            </p>

            <form onSubmit={handleAuthSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#1D222B] mb-1.5">
                  {authStatus.configured ? 'Пароль администратора' : 'Новый пароль администратора'}
                </label>
                <input
                  type="password"
                  required
                  minLength={authStatus.configured ? 1 : 8}
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-[#D1D5DB] bg-[#F9FAFB] text-sm focus:outline-none focus:border-[#CE3804] focus:bg-white"
                />
              </div>

              {authError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-800">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full min-h-[46px] rounded-lg bg-[#EBD142] hover:bg-[#DFC32E] text-[#1D222B] text-sm font-bold transition-colors cursor-pointer disabled:opacity-60"
              >
                {authSubmitting
                  ? 'Проверка...'
                  : authStatus.configured
                  ? 'Войти в консоль'
                  : 'Установить пароль и войти'}
              </button>
            </form>
          </div>

          {/* Security Architecture Summary */}
          <div className="bg-white border-2 border-[#EBD142] rounded-xl p-5 sm:p-8 space-y-4">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-emerald-700" />
              <h2 className="text-base font-bold text-[#1D222B]">Реализованные меры защиты</h2>
            </div>

            <ul className="space-y-3 text-sm text-[#374151]">
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#1D222B]">Изоляция токена бота:</strong> ключ Telegram Bot API используется исключительно на сервере и не передаётся в браузер.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#1D222B]">Проверка подписи Telegram:</strong> заказы из Mini App проверяются по HMAC-SHA256, а Webhook защищён секретным заголовком.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#1D222B]">Серверный расчёт цен:</strong> итоговая сумма заказа всегда пересчитывается по серверному каталогу, подмена цены невозможна.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#1D222B]">Защита от перебора и спама:</strong> ограничение частоты запросов на авторизацию, оформление заказов и команды бота.
                </span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1380px] mx-auto px-3 sm:px-6 lg:px-8 py-5 sm:py-6 pb-24 md:pb-12 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E7EB] pb-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-[0.08em] text-[#CE3804] mb-1">
            Защищённая панель управления
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-[#1D222B]">
            Заказы, состояние бота и безопасность
          </h1>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void fetchDashboard()}
            className="min-h-[42px] px-3.5 rounded-lg border border-[#D1D5DB] bg-white text-xs font-semibold text-[#1D222B] inline-flex items-center gap-1.5 hover:border-[#CE3804] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingDash ? 'animate-spin' : ''}`} />
            <span>Обновить</span>
          </button>
          <button
            type="button"
            onClick={() => onSetAdminToken(null)}
            className="min-h-[42px] px-3.5 rounded-lg bg-[#1D222B] text-white text-xs font-semibold hover:bg-[#374151] cursor-pointer"
          >
            Выйти
          </button>
        </div>
      </div>

      {dashboard && (
        <>
          {/* Top Metric Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#E5E7EB] rounded-xl p-4">
              <div className="text-xs font-semibold text-[#6B7280]">Telegram-бот</div>
              <div className="mt-1 text-lg font-bold text-[#1D222B]">
                {dashboard.bot.botUsername ? `@${dashboard.bot.botUsername}` : 'Ожидание токена'}
              </div>
              <div className="mt-1 text-xs text-[#6B7280] font-mono">
                Режим: {dashboard.bot.mode}
              </div>
            </div>

            <div className="bg-white border border-[#E5E7EB] rounded-xl p-4">
              <div className="text-xs font-semibold text-[#6B7280]">Всего заказов</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#1D222B]">
                {dashboard.orders.length}
              </div>
              <div className="mt-1 text-xs text-[#6B7280]">
                Из бота, Mini App и витрины
              </div>
            </div>

            <div className="bg-white border border-[#E5E7EB] rounded-xl p-4">
              <div className="text-xs font-semibold text-[#6B7280]">Каталог в памяти</div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#1D222B]">
                {dashboard.bot.totalCatalogItems.toLocaleString('ru-RU')} поз.
              </div>
              <div className="mt-1 text-xs text-[#6B7280]">
                {dashboard.bot.totalCategories} профильных категорий
              </div>
            </div>

            <div className="bg-white border border-[#E5E7EB] rounded-xl p-4">
              <div className="text-xs font-semibold text-[#6B7280]">Режим транспорта</div>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleSwitchBotMode('polling')}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-bold cursor-pointer ${
                    dashboard.bot.mode === 'polling'
                      ? 'bg-[#CE3804] text-white'
                      : 'border border-[#D1D5DB] text-[#1D222B]'
                  }`}
                >
                  Long-Polling
                </button>
                <button
                  type="button"
                  onClick={() => void handleSwitchBotMode('webhook')}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-bold cursor-pointer ${
                    dashboard.bot.mode === 'webhook'
                      ? 'bg-[#CE3804] text-white'
                      : 'border border-[#D1D5DB] text-[#1D222B]'
                  }`}
                >
                  Webhook
                </button>
              </div>
              {modeMessage && (
                <div className="mt-1.5 text-[11px] text-[#6B7280]">{modeMessage}</div>
              )}
            </div>
          </div>

          {/* Orders Table */}
          <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#1D222B]">Поступившие заказы</h2>
                <p className="text-xs text-[#6B7280]">
                  Все позиции проверяются по серверному прайсу СтройМаг 41КМ
                </p>
              </div>
              {dashboard.orders.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="min-h-[38px] px-3 rounded-lg bg-[#EBD142] hover:bg-[#DFC32E] text-xs font-bold text-[#1D222B] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Экспорт CSV</span>
                </button>
              )}
            </div>

            {dashboard.orders.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#6B7280]">
                Заказов пока нет. Оформите тестовый заказ в каталоге или через TG-бота.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] bg-[#F9FAFB] text-[11px] font-bold uppercase tracking-[0.06em] text-[#6B7280]">
                      <th className="py-3 px-4">Заказ</th>
                      <th className="py-3 px-4">Клиент и получение</th>
                      <th className="py-3 px-4">Источник</th>
                      <th className="py-3 px-4 text-right">Сумма</th>
                      <th className="py-3 px-4">Статус</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F4F6]">
                    {dashboard.orders.map((order) => (
                      <tr key={order.id} className="hover:bg-[#FFFBEB]/40">
                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          <div className="font-mono font-semibold text-[#1D222B]">#{order.id}</div>
                          <div className="text-xs text-[#6B7280] font-mono">
                            {formatDateTime(order.createdAt)}
                          </div>
                        </td>
                        <td className="py-3 px-4 align-top">
                          <div className="font-semibold text-[#1D222B]">
                            {order.customerName} · <span className="font-mono">{order.phone}</span>
                          </div>
                          <div className="text-xs text-[#6B7280] mt-0.5">{order.address}</div>
                          <div className="text-xs text-[#374151] mt-1">
                            {order.items
                              .slice(0, 2)
                              .map((i) => `${i.name} (${i.quantity} шт.)`)
                              .join(', ')}
                            {order.items.length > 2 ? ` и ещё ${order.items.length - 2}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 align-top whitespace-nowrap text-xs text-[#374151]">
                          {SOURCE_LABELS[order.source]}
                          {order.telegramUsername && (
                            <div className="font-mono text-[#6B7280]">@{order.telegramUsername}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 align-top text-right font-mono font-bold tabular-nums whitespace-nowrap text-[#1D222B]">
                          <div>{formatRubles(order.totalAmount)}</div>
                          <div className="text-xs font-normal text-[#6B7280]">
                            {order.totalUnits} шт.
                          </div>
                        </td>
                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          <select
                            aria-label={`Статус заказа ${order.id}`}
                            value={order.status}
                            onChange={(e) =>
                              void handleOrderStatusChange(order.id, e.target.value as OrderStatus)
                            }
                            className="min-h-[36px] px-2.5 rounded-lg border border-[#D1D5DB] bg-white text-xs font-semibold text-[#1D222B] cursor-pointer"
                          >
                            {Object.entries(ORDER_STATUS_LABELS).map(([val, label]) => (
                              <option key={val} value={val}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Security Event Audit */}
          <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b border-[#E5E7EB] flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#CE3804]" />
              <h2 className="text-base font-bold text-[#1D222B]">Журнал событий и защиты</h2>
            </div>
            {dashboard.audit.length === 0 ? (
              <div className="p-6 text-sm text-[#6B7280]">Событий пока нет.</div>
            ) : (
              <div className="divide-y divide-[#F3F4F6]">
                {dashboard.audit.slice(0, 20).map((ev) => (
                  <div
                    key={ev.id}
                    className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          ev.severity === 'warning' ? 'bg-amber-600' : 'bg-emerald-600'
                        }`}
                      />
                      <span className="text-[#1D222B] font-medium truncate">{ev.message}</span>
                    </div>
                    <span className="font-mono text-[#6B7280] shrink-0 tabular-nums">
                      {formatDateTime(ev.timestamp)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
