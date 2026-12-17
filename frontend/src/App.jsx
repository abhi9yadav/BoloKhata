import { useCallback, useEffect, useState } from 'react';
import { Activity, Mic, Package, ShoppingCart } from 'lucide-react';
import { SystemStatusCard } from './components/SystemStatusCard';
import { InventoryPage } from './pages/InventoryPage';
import { OrdersPage } from './pages/OrdersPage';
import { fetchHealthStatus } from './services/healthApi';

export function App() {
  const [activeTab, setActiveTab] = useState('orders');
  const [health, setHealth] = useState(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState('');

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

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-4 py-8 sm:px-6">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 pb-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-600 text-white shadow-sm">
            <Mic className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-stone-900">BoloKhata</h1>
            <p className="text-sm text-stone-600">
              Voice-First Digital Ledger for Campus Canteens
            </p>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
              activeTab === 'orders'
                ? 'bg-stone-900 text-white'
                : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
            }`}
          >
            <ShoppingCart className="h-4 w-4" />
            Orders &amp; Billing
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('inventory')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
              activeTab === 'inventory'
                ? 'bg-stone-900 text-white'
                : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
            }`}
          >
            <Package className="h-4 w-4" />
            Inventory
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('health')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
              activeTab === 'health'
                ? 'bg-stone-900 text-white'
                : 'border border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
            }`}
          >
            <Activity className="h-4 w-4" />
            System Health
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${
                healthLoading ? 'bg-stone-400' : backendHealthy ? 'bg-emerald-500' : 'bg-red-500'
              }`}
            />
          </button>
        </nav>
      </header>

      {activeTab === 'orders' ? (
        <OrdersPage />
      ) : activeTab === 'inventory' ? (
        <InventoryPage />
      ) : (
        <SystemStatusCard
          health={health}
          loading={healthLoading}
          error={healthError}
          onRefresh={loadHealth}
        />
      )}
    </main>
  );
}

export default App;
