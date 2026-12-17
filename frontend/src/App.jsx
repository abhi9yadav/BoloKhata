import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Home,
  Mic,
  Package,
  ReceiptText,
  Settings,
  Wallet,
  X,
} from 'lucide-react';
import { SystemStatusCard } from './components/SystemStatusCard';
import { UI_LABELS } from './i18n/labels';
import { HomePage } from './pages/HomePage';
import { InventoryPage } from './pages/InventoryPage';
import { KhataPage } from './pages/KhataPage';
import { OrdersPage } from './pages/OrdersPage';
import { ReportsPage } from './pages/ReportsPage';
import { fetchHealthStatus } from './services/healthApi';

const NAV_ITEMS = [
  { id: 'home', icon: Home },
  { id: 'orders', icon: ReceiptText },
  { id: 'inventory', icon: Package },
  { id: 'khata', icon: Wallet },
  { id: 'reports', icon: BarChart3 },
];

export function App() {
  const [activeTab, setActiveTab] = useState('home');
  const [lang, setLang] = useState('en');
  const [manualDraft, setManualDraft] = useState(null);
  const [showHealthModal, setShowHealthModal] = useState(false);

  const [health, setHealth] = useState(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState('');

  const t = UI_LABELS[lang] || UI_LABELS.en;

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    setHealthError('');
    try {
      const payload = await fetchHealthStatus();
      setHealth(payload);
    } catch (err) {
      const message =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Could not connect to backend health endpoint.';
      setHealthError(message);
      setHealth(null);
    } finally {
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHealth();
  }, [loadHealth]);

  const backendHealthy = Boolean(health?.success && health?.data?.status === 'ok');

  function handleOpenManualOrder(draft) {
    setManualDraft(draft);
    setActiveTab('orders');
  }

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-stone-900 md:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:shrink-0 md:flex-col md:border-r md:border-stone-200 md:bg-white md:p-5">
        <div className="flex items-center gap-3 pb-6">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-700 text-white">
            <Mic className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-stone-900">BoloKhata</h1>
            <p className="text-xs text-stone-500">{t.tagline}</p>
          </div>
        </div>

        <nav aria-label="Desktop navigation" className="flex-1 space-y-1.5">
          {NAV_ITEMS.map(({ id, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                  active
                    ? 'bg-emerald-700 text-white'
                    : 'text-stone-700 hover:bg-stone-100 hover:text-stone-900'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{t.nav[id]}</span>
              </button>
            );
          })}
        </nav>

        <div className="space-y-3 border-t border-stone-100 pt-4">
          <div className="flex items-center justify-between rounded-xl border border-stone-200 p-1">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                lang === 'en' ? 'bg-emerald-700 text-white' : 'text-stone-600'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setLang('hi')}
              className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                lang === 'hi' ? 'bg-emerald-700 text-white' : 'text-stone-600'
              }`}
            >
              हिंदी
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowHealthModal(true)}
            className="flex min-h-11 w-full items-center justify-between rounded-xl border border-stone-200 px-3.5 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
          >
            <span className="inline-flex items-center gap-2">
              <Settings className="h-4 w-4 text-stone-500" />
              {t.systemHealth}
            </span>
            <span
              aria-hidden="true"
              className={`h-2.5 w-2.5 rounded-full ${
                healthLoading ? 'bg-stone-400' : backendHealthy ? 'bg-emerald-600' : 'bg-red-600'
              }`}
            />
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Header */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-stone-200 bg-white px-4 py-3 md:hidden">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white">
              <Mic className="h-4 w-4" />
            </div>
            <div>
              <span className="block text-base font-bold leading-tight text-stone-900">
                BoloKhata
              </span>
              <span className="block text-[11px] text-stone-500">{t.tagline}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'en' ? 'hi' : 'en'))}
              aria-label="Toggle language"
              className="min-h-9 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-800"
            >
              {lang === 'en' ? 'हिंदी' : 'EN'}
            </button>

            <button
              type="button"
              onClick={() => setShowHealthModal(true)}
              aria-label={t.systemHealth}
              className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-600"
            >
              <Settings className="h-4 w-4" />
              <span
                aria-hidden="true"
                className={`absolute top-1.5 right-1.5 h-2 w-2 rounded-full ${
                  healthLoading ? 'bg-stone-400' : backendHealthy ? 'bg-emerald-600' : 'bg-red-600'
                }`}
              />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-4xl flex-1 px-4 pt-5 pb-24 sm:px-6 md:py-8">
          {activeTab === 'home' && (
            <HomePage
              lang={lang}
              onNavigate={setActiveTab}
              onOpenManualOrder={handleOpenManualOrder}
            />
          )}
          {activeTab === 'orders' && (
            <OrdersPage
              lang={lang}
              initialDraft={manualDraft}
              onConsumeDraft={() => setManualDraft(null)}
              onGoToVoice={() => setActiveTab('home')}
            />
          )}
          {activeTab === 'inventory' && <InventoryPage lang={lang} />}
          {activeTab === 'khata' && <KhataPage lang={lang} onNavigate={setActiveTab} />}
          {activeTab === 'reports' && <ReportsPage lang={lang} onNavigate={setActiveTab} />}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile bottom navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-stone-200 bg-white md:hidden"
      >
        {NAV_ITEMS.map(({ id, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex min-h-15 flex-col items-center justify-center gap-0.5 px-1 py-2 text-[11px] font-medium transition ${
                active ? 'text-emerald-700' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="truncate">{t.nav[id]}</span>
            </button>
          );
        })}
      </nav>

      {/* System Health Modal */}
      {showHealthModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t.systemHealth}
        >
          <div className="w-full max-w-lg space-y-3 rounded-2xl bg-[#FAF8F4] p-4 shadow-xl">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-base font-semibold text-stone-900">{t.systemHealth}</h2>
              <button
                type="button"
                onClick={() => setShowHealthModal(false)}
                aria-label={t.close}
                className="rounded-lg p-1.5 text-stone-600 hover:bg-stone-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <SystemStatusCard
              health={health}
              loading={healthLoading}
              error={healthError}
              onRefresh={loadHealth}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
