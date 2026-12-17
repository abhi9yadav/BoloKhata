import { AlertTriangle, CheckCircle2, Cpu, Database, RefreshCw, Server } from 'lucide-react';

function StatusRow({ icon: Icon, label, value, ok }) {
  return (
    <div className="flex items-center justify-between rounded-lg border border-stone-200 bg-stone-50 px-4 py-3">
      <div className="flex items-center gap-3">
        <Icon className="h-4 w-4 text-stone-600" />
        <span className="text-sm font-medium text-stone-700">{label}</span>
      </div>
      <span
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
          ok ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
        }`}
      >
        {ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
        {value}
      </span>
    </div>
  );
}

export function SystemStatusCard({ health, loading, error, onRefresh }) {
  const data = health?.data;
  const apiHealthy = Boolean(health?.success && data?.status === 'ok');
  const dbConnected = data?.database?.status === 'connected';

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-100 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-stone-900">System Health &amp; Connectivity</h2>
          <p className="text-sm text-stone-500">
            Live verification against <code className="rounded bg-stone-100 px-1.5 py-0.5 text-xs">GET /api/health</code>
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Checking...' : 'Recheck'}
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="mt-4 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">Unable to reach backend service</p>
            <p className="mt-1 text-red-700">{error}</p>
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <StatusRow
            icon={Server}
            label="Backend API"
            value={loading && !data ? 'Checking...' : apiHealthy ? 'Online' : 'Degraded'}
            ok={apiHealthy}
          />
          <StatusRow
            icon={Database}
            label="SQLite (Prisma)"
            value={
              loading && !data
                ? 'Checking...'
                : dbConnected
                  ? 'Connected'
                  : data?.database?.status || 'Disconnected'
            }
            ok={dbConnected}
          />
          <StatusRow
            icon={Cpu}
            label="Groq AI Configuration"
            value={
              loading && !data
                ? 'Checking...'
                : data?.ai?.groqConfigured
                  ? 'API Key Present'
                  : 'API Key Missing'
            }
            ok={Boolean(data?.ai?.groqConfigured)}
          />

          {data && (
            <dl className="mt-4 grid grid-cols-1 gap-3 rounded-xl bg-stone-50 p-4 text-xs text-stone-600 sm:grid-cols-2">
              <div>
                <dt className="font-medium text-stone-500">STT Model</dt>
                <dd className="mt-0.5 font-mono text-stone-800">{data.ai?.sttModel}</dd>
              </div>
              <div>
                <dt className="font-medium text-stone-500">LLM Model</dt>
                <dd className="mt-0.5 font-mono text-stone-800">{data.ai?.llmModel}</dd>
              </div>
              <div>
                <dt className="font-medium text-stone-500">Environment</dt>
                <dd className="mt-0.5 font-mono text-stone-800">{data.environment}</dd>
              </div>
              <div>
                <dt className="font-medium text-stone-500">Last Checked</dt>
                <dd className="mt-0.5 font-mono text-stone-800">{data.timestamp}</dd>
              </div>
            </dl>
          )}
        </div>
      )}
    </section>
  );
}
