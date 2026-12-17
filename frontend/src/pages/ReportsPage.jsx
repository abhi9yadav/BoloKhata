import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Play,
  Upload,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { UI_LABELS } from '../i18n/labels';
import {
  buildReportsExportUrl,
  fetchEvaluationMetrics,
  fetchImportBatches,
  fetchReportsSummary,
  importCustomCsv,
  importFieldworkDataCsv,
  replayHistoricalOrders,
} from '../services/reportsApi';
import { formatPaiseToRupees } from '../utils/currency';

export function ReportsPage({ lang = 'en' }) {
  const t = UI_LABELS[lang]?.reports || UI_LABELS.en.reports;

  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [source, setSource] = useState('all');

  const [summary, setSummary] = useState(null);
  const [batches, setBatches] = useState([]);
  const [evaluation, setEvaluation] = useState(null);
  const [replayResult, setReplayResult] = useState(null);
  const [importFeedback, setImportFeedback] = useState(null);

  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [error, setError] = useState('');

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [summaryRes, batchesRes, evalRes] = await Promise.all([
        fetchReportsSummary({ startDate, endDate, source }),
        fetchImportBatches(),
        fetchEvaluationMetrics(),
      ]);
      setSummary(summaryRes.data);
      setBatches(batchesRes.data || []);
      setEvaluation(evalRes.data);
    } catch (err) {
      setError(
        err?.response?.data?.error?.details?.[0]?.message ||
          err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to load sales reports.',
      );
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, source]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  async function handleImportWorkspaceCsv() {
    setImporting(true);
    setError('');
    setImportFeedback(null);
    try {
      const res = await importFieldworkDataCsv();
      setImportFeedback(res.data);
      await loadReports();
    } catch (err) {
      setError(
        err?.response?.data?.error?.message || err?.message || 'Failed to import data.csv.',
      );
    } finally {
      setImporting(false);
    }
  }

  async function handleUploadCsvFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setImporting(true);
    setError('');
    setImportFeedback(null);
    try {
      const csvText = await file.text();
      const res = await importCustomCsv({ csvText, sourceName: file.name });
      setImportFeedback(res.data);
      await loadReports();
    } catch (err) {
      setError(
        err?.response?.data?.error?.message || err?.message || 'Failed to import uploaded CSV.',
      );
    } finally {
      setImporting(false);
    }
  }

  async function handleReplayOrders() {
    setReplaying(true);
    setError('');
    try {
      const res = await replayHistoricalOrders();
      setReplayResult(res.data);
    } catch (err) {
      setError(
        err?.response?.data?.error?.message || err?.message || 'Failed to replay historical orders.',
      );
    } finally {
      setReplaying(false);
    }
  }

  const totals = summary?.totals || {
    totalSalesInPaise: 0,
    totalOrders: 0,
    totalQuantitySold: 0,
    liveOrdersCount: 0,
    historicalOrdersCount: 0,
  };

  const peakChartData = (summary?.peakOrderingHours || []).map((entry) => ({
    label: entry.label,
    orders: entry.orderCount,
    salesRupees: Number((entry.salesInPaise / 100).toFixed(2)),
  }));

  const topItemsChartData = (summary?.bestSellingProducts || []).map((item) => ({
    name: item.itemName,
    quantity: item.quantitySold,
    revenueRupees: Number((item.revenueInPaise / 100).toFixed(2)),
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-stone-900">{t.title}</h2>
          <p className="text-sm text-stone-600">{t.subtitle}</p>
        </div>

        <a
          href={buildReportsExportUrl({ startDate, endDate, source })}
          download="bolokhata-report.csv"
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-800 hover:bg-stone-50"
        >
          <Download className="h-4 w-4 text-emerald-700" />
          {t.exportCsv}
        </a>
      </div>

      {/* Filters & Fieldwork CSV Import */}
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div>
            <label htmlFor="report-start-date" className="block text-xs font-medium text-stone-600">
              {t.startDate}
            </label>
            <input
              id="report-start-date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="mt-1 min-h-10 w-full rounded-xl border border-stone-300 px-3 py-1.5 text-sm text-stone-900 focus:border-emerald-700 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="report-end-date" className="block text-xs font-medium text-stone-600">
              {t.endDate}
            </label>
            <input
              id="report-end-date"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="mt-1 min-h-10 w-full rounded-xl border border-stone-300 px-3 py-1.5 text-sm text-stone-900 focus:border-emerald-700 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="report-source" className="block text-xs font-medium text-stone-600">
              {t.sourceFilter}
            </label>
            <select
              id="report-source"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              className="mt-1 min-h-10 w-full rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-sm text-stone-900 focus:border-emerald-700 focus:outline-none"
            >
              <option value="all">{t.sourceAll}</option>
              <option value="live">{t.sourceLive}</option>
              <option value="historical">{t.sourceHistorical}</option>
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={() => {
                setStartDate('');
                setEndDate('');
                setSource('all');
              }}
              className="min-h-10 w-full rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              {t.resetFilters}
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-4">
          <div className="flex items-center gap-2 text-xs text-stone-600">
            <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
            <span>
              Fieldwork imports: <strong>{batches.length}</strong> batch(es) • Historical observations
              never deduct live inventory.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={handleImportWorkspaceCsv}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              <FileSpreadsheet className="h-4 w-4" />
              {importing ? 'Importing...' : t.importFieldwork}
            </button>

            <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50">
              <Upload className="h-4 w-4" />
              <span>{t.uploadCsv}</span>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleUploadCsvFile}
                className="sr-only"
              />
            </label>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {importFeedback && (
        <div
          role="status"
          className="space-y-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950"
        >
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
            <span>
              {importFeedback.alreadyImported
                ? `Already imported (${importFeedback.batch?.sourceName}) — skipped duplicate import.`
                : `Imported ${importFeedback.importedOrders} orders (${importFeedback.validRows} valid rows, ${importFeedback.invalidRows} invalid rows, ${importFeedback.skippedDuplicates} duplicates skipped).`}
            </span>
          </div>
          {Array.isArray(importFeedback.errors) && importFeedback.errors.length > 0 && (
            <ul className="list-disc pl-6 text-xs text-amber-900">
              {importFeedback.errors.slice(0, 5).map((errItem, idx) => (
                <li key={idx}>
                  Row {errItem.rowNumber} ({errItem.orderId || 'no order_id'}):{' '}
                  {errItem.errors.join('; ')}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Summary KPIs */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-5 sm:gap-3">
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-stone-500">{t.totalSales}</p>
          <p className="mt-1 text-2xl font-bold text-stone-900">
            {loading && !summary ? '—' : formatPaiseToRupees(totals.totalSalesInPaise)}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-stone-500">{t.totalOrders}</p>
          <p className="mt-1 text-2xl font-bold text-stone-900">
            {loading && !summary ? '—' : totals.totalOrders}
          </p>
          <p className="text-[11px] text-stone-500">
            Live: {totals.liveOrdersCount} • CSV: {totals.historicalOrdersCount}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-stone-500">{t.totalQuantitySold}</p>
          <p className="mt-1 text-2xl font-bold text-stone-900">
            {loading && !summary ? '—' : totals.totalQuantitySold ?? 0}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-stone-500">{t.outstandingPayments}</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">
            {summary
              ? formatPaiseToRupees(summary.outstandingPayments?.totalOutstandingInPaise || 0)
              : '—'}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-stone-500">{t.lowStockCount}</p>
          <p className="mt-1 text-2xl font-bold text-stone-900">
            {summary ? summary.lowStockProducts?.count ?? 0 : '—'}
          </p>
        </div>
      </section>

      {totals.totalOrders === 0 ? (
        <section className="rounded-2xl border border-stone-200 bg-white p-8 text-center shadow-xs">
          <BarChart3 className="mx-auto h-10 w-10 text-stone-300" />
          <h3 className="mt-3 text-base font-semibold text-stone-900">{t.noDataTitle}</h3>
          <p className="mt-1 text-sm text-stone-500">{t.noDataHint}</p>
        </section>
      ) : (
        <>
          {/* Charts Grid */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-base font-semibold text-stone-900">{t.peakHours}</h3>
                {summary?.peakHour && (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                    Peak: {summary.peakHour.label} ({summary.peakHour.orderCount} orders)
                  </span>
                )}
              </div>
              <div className="h-56 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%" minWidth={200} minHeight={200}>
                  <BarChart data={peakChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="orders" name="Orders" fill="#15803d" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <h3 className="mb-3 text-base font-semibold text-stone-900">{t.bestSellers}</h3>
              <div className="h-56 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%" minWidth={200} minHeight={200}>
                  <BarChart data={topItemsChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e7e5e4" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="quantity" name="Qty Sold" fill="#166534" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* Daily Sales & Item-wise Quantity Sold */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <h3 className="mb-3 text-base font-semibold text-stone-900">{t.dailySalesTitle}</h3>
              <div className="divide-y divide-stone-100 text-sm">
                {(summary?.dailySales || []).map((day) => (
                  <div key={day.date} className="flex items-center justify-between py-2.5">
                    <span className="font-medium text-stone-800">{day.date}</span>
                    <div className="text-right">
                      <span className="font-bold text-stone-900">
                        {formatPaiseToRupees(day.salesInPaise)}
                      </span>
                      <span className="ml-2 text-xs text-stone-500">({day.orderCount} orders)</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
              <h3 className="mb-3 text-base font-semibold text-stone-900">{t.itemSalesTitle}</h3>
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-stone-100 text-xs uppercase text-stone-500">
                      <th className="py-2 pr-3">Item</th>
                      <th className="py-2 pr-3 text-right">Qty</th>
                      <th className="py-2 text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {(summary?.itemSales || []).map((item) => (
                      <tr key={item.itemName}>
                        <td className="py-2 pr-3 font-medium text-stone-900">{item.itemName}</td>
                        <td className="py-2 pr-3 text-right text-stone-700">{item.quantitySold}</td>
                        <td className="py-2 text-right font-semibold text-stone-900">
                          {formatPaiseToRupees(item.revenueInPaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </>
      )}

      {/* Evaluation & Replay Module */}
      {evaluation && (
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-3">
            <div>
              <h3 className="text-base font-semibold text-stone-900">{t.evaluationTitle}</h3>
              <p className="text-xs text-stone-500">{evaluation.note}</p>
            </div>
            <button
              type="button"
              disabled={replaying}
              onClick={handleReplayOrders}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-emerald-700 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60"
            >
              <Play className="h-3.5 w-3.5" />
              {replaying ? 'Replaying...' : t.replayOrders}
            </button>
          </div>

          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            <div className="rounded-xl bg-stone-50 p-3">
              <dt className="text-xs text-stone-500">Manual Entry (Mean / Median)</dt>
              <dd className="mt-1 font-semibold text-stone-700">
                {evaluation.labels.manualEntryTimeMeanSeconds}
              </dd>
            </div>
            <div className="rounded-xl bg-stone-50 p-3">
              <dt className="text-xs text-stone-500">Voice Entry (Mean / Median)</dt>
              <dd className="mt-1 font-semibold text-stone-700">
                {evaluation.labels.voiceEntryTimeMeanSeconds}
              </dd>
            </div>
            <div className="rounded-xl bg-stone-50 p-3">
              <dt className="text-xs text-stone-500">Time Reduction / Correction Rate</dt>
              <dd className="mt-1 font-semibold text-stone-700">
                {evaluation.labels.timeReductionPercent} / {evaluation.labels.correctionRate}
              </dd>
            </div>
          </dl>

          {replayResult && (
            <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50 p-4 text-sm">
              <p className="font-semibold text-stone-900">
                Pipeline Replay Summary ({replayResult.replayedOrderCount} historical orders)
              </p>
              {replayResult.replayedOrderCount === 0 ? (
                <p className="mt-1 text-xs text-stone-600">{replayResult.note}</p>
              ) : (
                <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-stone-700 sm:grid-cols-4">
                  <div>
                    Parser valid:{' '}
                    <strong>
                      {replayResult.parseValidOrders}/{replayResult.replayedOrderCount}
                    </strong>{' '}
                    ({replayResult.parseValidationPassRatePercent}%)
                  </div>
                  <div>
                    Items replayed: <strong>{replayResult.totalItemsReplayed}</strong>
                  </div>
                  <div>
                    Catalogue matched: <strong>{replayResult.matchedItemsCount}</strong> (
                    {replayResult.catalogueMatchRatePercent}%)
                  </div>
                  <div>
                    Unmatched/Ambiguous:{' '}
                    <strong>
                      {replayResult.unmatchedItemsCount + replayResult.ambiguousItemsCount}
                    </strong>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
