import { useCallback, useEffect, useState } from 'react';
import { Mic } from 'lucide-react';
import { SystemStatusCard } from './components/SystemStatusCard';
import { fetchHealthStatus } from './services/healthApi';

export function App() {
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadHealth = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const payload = await fetchHealthStatus();
      setHealth(payload);
    } catch (err) {
      const message =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Could not connect to backend health endpoint.';
      setError(message);
      setHealth(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHealth();
  }, [loadHealth]);

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-4 py-10 sm:px-6">
      <header className="mb-8 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-600 text-white shadow-sm">
          <Mic className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">BoloKhata</h1>
          <p className="text-sm text-stone-600">
            Voice-First Digital Ledger for Campus Canteens — Phase 1 Foundation
          </p>
        </div>
      </header>

      <SystemStatusCard
        health={health}
        loading={loading}
        error={error}
        onRefresh={loadHealth}
      />
    </main>
  );
}

export default App;
