import { useEffect, useState } from 'react';
import { Bot, ExternalLink, Layers, ShieldCheck, Smartphone } from 'lucide-react';
import type { CategoryMeta } from '../shared/types';
import {
  getInitialMiniAppCategory,
  getTelegramWebApp,
  isLaunchedAsMiniApp,
} from './lib/telegram';
import { AdminConsoleView } from './components/AdminConsoleView';
import { BotSimulatorView } from './components/BotSimulatorView';
import { MiniAppCatalog } from './components/MiniAppCatalog';

type ActiveTab = 'bot' | 'miniapp' | 'admin';

export default function App() {
  const [standaloneMiniApp] = useState<boolean>(() => isLaunchedAsMiniApp());
  const [miniAppCategory, setMiniAppCategory] = useState<string>(() =>
    getInitialMiniAppCategory()
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>(() =>
    isLaunchedAsMiniApp() ? 'miniapp' : 'bot'
  );
  const [categories, setCategories] = useState<CategoryMeta[]>([]);
  const [totalCatalogItems, setTotalCatalogItems] = useState<number>(2161);
  const [botUsername, setBotUsername] = useState<string | null>(null);
  const [botMode, setBotMode] = useState<string>('polling');
  const [miniAppPublic, setMiniAppPublic] = useState<boolean>(false);
  const [adminToken, setAdminToken] = useState<string | null>(null);

  useEffect(() => {
    const webApp = getTelegramWebApp();
    webApp?.ready?.();
    webApp?.expand?.();

    fetch('/api/categories')
      .then((res) => res.json())
      .then((json: { categories?: CategoryMeta[]; totalItems?: number }) => {
        if (Array.isArray(json.categories)) {
          setCategories(json.categories);
        }
        if (typeof json.totalItems === 'number') {
          setTotalCatalogItems(json.totalItems);
        }
      })
      .catch(() => {});

    fetch('/api/health')
      .then((res) => res.json())
      .then((json: { botUsername?: string | null; botMode?: string; miniAppPubliclyReachable?: boolean }) => {
        setBotUsername(json.botUsername || null);
        if (json.botMode) setBotMode(json.botMode);
        if (typeof json.miniAppPubliclyReachable === 'boolean') {
          setMiniAppPublic(json.miniAppPubliclyReachable);
        }
      })
      .catch(() => {});
  }, []);

  const handleOpenMiniApp = (categorySlug?: string) => {
    setMiniAppCategory(categorySlug || 'all');
    setActiveTab('miniapp');
  };

  // When opened inside Telegram as a Mini App (?miniapp=1 or Telegram.WebApp.initData),
  // render the clean standalone Mini App catalog without admin/simulator chrome.
  if (standaloneMiniApp) {
    return (
      <div className="min-h-screen bg-[#F7F6F2] text-[#14181F]">
        <MiniAppCatalog
          categories={categories}
          totalCatalogItems={totalCatalogItems}
          initialCategory={miniAppCategory}
          standaloneMiniApp
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F6F2] text-[#14181F]">
      {/* 3-Zone Top Header */}
      <header className="sticky top-0 z-30 h-14 md:h-16 bg-white/95 backdrop-blur-md border-b border-[#E2DFD7]">
        <div className="max-w-[1380px] mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Mark */}
          <button
            type="button"
            onClick={() => setActiveTab('bot')}
            className="flex items-center gap-2.5 text-left cursor-pointer shrink-0"
          >
            <span className="w-8 h-8 rounded-lg bg-[#D95B16] text-white font-extrabold text-xs flex items-center justify-center tracking-tight">
              41
            </span>
            <span className="font-extrabold text-base tracking-tight text-[#14181F]">
              СтройМаг 41КМ
            </span>
          </button>

          {/* Zone 2: Desktop Navigation */}
          <nav aria-label="Основная навигация" className="hidden md:flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('bot')}
              className={`min-h-[40px] px-4 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'bot'
                  ? 'bg-[#14181F] text-white'
                  : 'text-[#5A6270] hover:text-[#14181F] hover:bg-[#F2F0EA]'
              }`}
            >
              TG-бот в чате
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('miniapp')}
              className={`min-h-[40px] px-4 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'miniapp'
                  ? 'bg-[#14181F] text-white'
                  : 'text-[#5A6270] hover:text-[#14181F] hover:bg-[#F2F0EA]'
              }`}
            >
              Mini App каталог
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              className={`min-h-[40px] px-4 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'admin'
                  ? 'bg-[#14181F] text-white'
                  : 'text-[#5A6270] hover:text-[#14181F] hover:bg-[#F2F0EA]'
              }`}
            >
              Заказы и защита
            </button>
          </nav>

          {/* Zone 3: Single Primary Action CTA */}
          {botUsername ? (
            <a
              href={`https://t.me/${botUsername}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] px-3.5 sm:px-4 rounded-lg bg-[#14181F] hover:bg-[#D95B16] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
            >
              <span>@{botUsername}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setActiveTab('miniapp')}
              className="min-h-[40px] px-3.5 sm:px-4 rounded-lg bg-[#14181F] hover:bg-[#D95B16] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Smartphone className="w-4 h-4" />
              <span>Открыть Mini App</span>
            </button>
          )}
        </div>
      </header>

      {/* Active Workspace View */}
      <main className="flex-1">
        {activeTab === 'bot' && (
          <BotSimulatorView
            botUsername={botUsername}
            botMode={botMode}
            miniAppPubliclyReachable={miniAppPublic}
            categories={categories}
            totalCatalogItems={totalCatalogItems}
            onOpenMiniApp={handleOpenMiniApp}
          />
        )}
        {activeTab === 'miniapp' && (
          <MiniAppCatalog
            categories={categories}
            totalCatalogItems={totalCatalogItems}
            initialCategory={miniAppCategory}
          />
        )}
        {activeTab === 'admin' && (
          <AdminConsoleView
            adminToken={adminToken}
            onSetAdminToken={setAdminToken}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Мобильная навигация"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 backdrop-blur-md border-t border-[#E2DFD7] grid grid-cols-3"
      >
        <button
          type="button"
          onClick={() => setActiveTab('bot')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
            activeTab === 'bot' ? 'text-[#D95B16]' : 'text-[#5A6270]'
          }`}
        >
          <Bot className="w-5 h-5" />
          <span>Чат-бот</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('miniapp')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
            activeTab === 'miniapp' ? 'text-[#D95B16]' : 'text-[#5A6270]'
          }`}
        >
          <Layers className="w-5 h-5" />
          <span>Mini App</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('admin')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
            activeTab === 'admin' ? 'text-[#D95B16]' : 'text-[#5A6270]'
          }`}
        >
          <ShieldCheck className="w-5 h-5" />
          <span>Защита</span>
        </button>
      </nav>
    </div>
  );
}
