import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Plus,
  Search,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import { RecordPaymentModal } from '../components/RecordPaymentModal';
import { UI_LABELS } from '../i18n/labels';
import {
  createCustomer,
  fetchCustomerLedger,
  fetchCustomers,
  fetchOutstandingKhata,
  recordCustomerPayment,
} from '../services/khataApi';
import { formatPaiseToRupees } from '../utils/currency';

export function KhataPage({ lang = 'en' }) {
  const t = UI_LABELS[lang]?.khata || UI_LABELS.en.khata;

  const [customers, setCustomers] = useState([]);
  const [outstandingSummary, setOutstandingSummary] = useState({
    totalOutstandingInPaise: 0,
    customerCount: 0,
  });
  const [search, setSearch] = useState('');
  const [withBalanceOnly, setWithBalanceOnly] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const [paymentCustomer, setPaymentCustomer] = useState(null);
  const [selectedLedger, setSelectedLedger] = useState(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerIdentifier, setNewCustomerIdentifier] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [customerFormError, setCustomerFormError] = useState('');

  const loadKhataData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [customersRes, outstandingRes] = await Promise.all([
        fetchCustomers({
          search: search.trim() || undefined,
          withBalanceOnly: withBalanceOnly ? 'true' : undefined,
        }),
        fetchOutstandingKhata(),
      ]);
      setCustomers(customersRes.data || []);
      setOutstandingSummary(
        outstandingRes.data || { totalOutstandingInPaise: 0, customerCount: 0 },
      );
    } catch (err) {
      setError(
        err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to load customer Khata ledger.',
      );
    } finally {
      setLoading(false);
    }
  }, [search, withBalanceOnly]);

  useEffect(() => {
    loadKhataData();
  }, [loadKhataData]);

  async function openLedger(customerId) {
    setLedgerLoading(true);
    setError('');
    try {
      const res = await fetchCustomerLedger(customerId);
      setSelectedLedger(res.data);
    } catch (err) {
      setError(
        err?.response?.data?.error?.message || err?.message || 'Failed to load customer ledger.',
      );
    } finally {
      setLedgerLoading(false);
    }
  }

  async function handlePaymentSubmit(customerId, payload) {
    const res = await recordCustomerPayment(customerId, payload);
    setPaymentCustomer(null);
    setSuccessMessage(
      `Recorded ${formatPaiseToRupees(res.data.payment.amountInPaise)} payment for ${res.data.balance.customerName}. Remaining due: ${formatPaiseToRupees(res.data.balance.outstandingBalanceInPaise)}.`,
    );
    await loadKhataData();
    if (selectedLedger?.customer?.id === customerId) {
      await openLedger(customerId);
    }
  }

  async function handleAddCustomer(event) {
    event.preventDefault();
    setCustomerFormError('');
    if (!newCustomerName.trim()) {
      setCustomerFormError('Customer name is required.');
      return;
    }

    setCreatingCustomer(true);
    try {
      const res = await createCustomer({
        name: newCustomerName.trim(),
        ...(newCustomerIdentifier.trim() ? { identifier: newCustomerIdentifier.trim() } : {}),
        ...(newCustomerPhone.trim() ? { phone: newCustomerPhone.trim() } : {}),
      });
      setShowAddCustomer(false);
      setNewCustomerName('');
      setNewCustomerIdentifier('');
      setNewCustomerPhone('');
      setSuccessMessage(`Added customer "${res.data.name}" to Khata.`);
      await loadKhataData();
    } catch (err) {
      setCustomerFormError(
        err?.response?.data?.error?.message || err?.message || 'Failed to create customer.',
      );
    } finally {
      setCreatingCustomer(false);
    }
  }

  if (selectedLedger) {
    const { customer, balance, ledgerEntries } = selectedLedger;
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedLedger(null)}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
          >
            <ArrowLeft className="h-4 w-4" />
            {t.backToCustomers}
          </button>

          {balance.outstandingBalanceInPaise > 0 && (
            <button
              type="button"
              onClick={() =>
                setPaymentCustomer({
                  id: customer.id,
                  name: customer.name,
                  identifier: customer.identifier,
                  phone: customer.phone,
                  outstandingBalanceInPaise: balance.outstandingBalanceInPaise,
                })
              }
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              <Wallet className="h-4 w-4" />
              {t.recordPayment}
            </button>
          )}
        </div>

        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-100 pb-4">
            <div>
              <h2 className="text-xl font-bold text-stone-900">{customer.name}</h2>
              <p className="text-xs text-stone-500">
                ID #{customer.id}
                {customer.identifier ? ` • ${customer.identifier}` : ''}
                {customer.phone ? ` • ${customer.phone}` : ''}
              </p>
            </div>

            <div className="text-right">
              <p className="text-xs font-medium text-stone-500">{t.outstandingBalance}</p>
              <p
                className={`text-2xl font-bold ${
                  balance.outstandingBalanceInPaise > 0 ? 'text-amber-700' : 'text-emerald-700'
                }`}
              >
                {formatPaiseToRupees(balance.outstandingBalanceInPaise)}
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl bg-stone-50 p-3">
              <p className="text-xs text-stone-500">{t.totalCredit}</p>
              <p className="mt-1 text-base font-bold text-stone-900">
                {formatPaiseToRupees(balance.totalCreditInPaise)}
              </p>
            </div>
            <div className="rounded-xl bg-stone-50 p-3">
              <p className="text-xs text-stone-500">{t.totalPaid}</p>
              <p className="mt-1 text-base font-bold text-emerald-700">
                {formatPaiseToRupees(balance.totalPaidInPaise)}
              </p>
            </div>
            <div className="rounded-xl bg-stone-50 p-3">
              <p className="text-xs text-stone-500">{t.unpaidOrders}</p>
              <p className="mt-1 text-base font-bold text-stone-900">
                {balance.unpaidOrderCount}
              </p>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
            <h3 className="text-base font-semibold text-stone-900">{t.transactionHistory}</h3>
            <span className="text-xs text-stone-500">
              Allocation rule: Oldest unpaid order first (FIFO)
            </span>
          </div>

          {ledgerEntries.length === 0 ? (
            <p className="py-8 text-center text-sm text-stone-500">No transactions yet.</p>
          ) : (
            <div className="mt-3 divide-y divide-stone-100">
              {ledgerEntries.map((entry) => (
                <div
                  key={entry.entryId}
                  className="flex flex-wrap items-start justify-between gap-3 py-3.5 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    {entry.type === 'PAYMENT' ? (
                      <>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                            PAYMENT ({entry.paymentMethod})
                          </span>
                          <span className="font-medium text-stone-900">
                            Payment #{entry.paymentId}
                          </span>
                        </div>
                        {entry.notes && (
                          <p className="mt-1 text-xs text-stone-600">{entry.notes}</p>
                        )}
                        {entry.allocations?.length > 0 && (
                          <p className="mt-1 text-xs text-stone-500">
                            Allocated:{' '}
                            {entry.allocations
                              .map(
                                (a) =>
                                  `Order #${a.orderId} (${formatPaiseToRupees(a.allocatedAmountInPaise)})`,
                              )
                              .join(', ')}
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              entry.type === 'CANCELLED_ORDER'
                                ? 'bg-stone-200 text-stone-600'
                                : entry.type === 'PAID_ORDER'
                                  ? 'bg-sky-100 text-sky-800'
                                  : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {entry.type === 'CANCELLED_ORDER'
                              ? 'CANCELLED'
                              : entry.type === 'PAID_ORDER'
                                ? 'PAID ORDER'
                                : 'CREDIT ORDER'}
                          </span>
                          <span className="font-medium text-stone-900">Order #{entry.orderId}</span>
                        </div>
                        <p className="mt-1 text-xs text-stone-600">
                          {entry.items
                            .map((i) => `${i.quantity} × ${i.productName}`)
                            .join(', ')}
                        </p>
                      </>
                    )}
                    <p className="mt-0.5 text-xs text-stone-400">
                      {new Date(entry.timestamp).toLocaleString()}
                    </p>
                  </div>

                  <div className="text-right">
                    <div
                      className={`font-bold ${
                        entry.balanceDeltaInPaise < 0
                          ? 'text-emerald-700'
                          : entry.balanceDeltaInPaise > 0
                            ? 'text-amber-800'
                            : 'text-stone-500'
                      }`}
                    >
                      {entry.balanceDeltaInPaise < 0
                        ? `-${formatPaiseToRupees(Math.abs(entry.balanceDeltaInPaise))}`
                        : entry.balanceDeltaInPaise > 0
                          ? `+${formatPaiseToRupees(entry.balanceDeltaInPaise)}`
                          : formatPaiseToRupees(entry.amountInPaise)}
                    </div>
                    <div className="text-xs text-stone-500">
                      Bal: {formatPaiseToRupees(entry.runningBalanceInPaise)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {paymentCustomer && (
          <RecordPaymentModal
            customer={paymentCustomer}
            onClose={() => setPaymentCustomer(null)}
            onSubmit={handlePaymentSubmit}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-stone-900">{t.title}</h2>
          <p className="text-sm text-stone-600">{t.subtitle}</p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddCustomer(true)}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
        >
          <UserPlus className="h-4 w-4" />
          {t.addCustomer}
        </button>
      </div>

      {/* Total Outstanding Summary Card */}
      <section className="grid grid-cols-2 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-stone-500">{t.totalOutstanding}</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">
            {formatPaiseToRupees(outstandingSummary.totalOutstandingInPaise)}
          </p>
        </div>
        <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-stone-500">{t.customersWithDue}</p>
          <p className="mt-1 text-2xl font-bold text-stone-900">
            {outstandingSummary.customerCount}
          </p>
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

      {successMessage && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
          <span>{successMessage}</span>
        </div>
      )}

      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="search"
              aria-label="Search customers"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="min-h-11 w-full rounded-xl border border-stone-300 py-2 pr-3 pl-9 text-sm text-stone-900 focus:border-emerald-700 focus:ring-1 focus:ring-emerald-700 focus:outline-none"
            />
          </div>

          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50">
            <input
              type="checkbox"
              checked={withBalanceOnly}
              onChange={(e) => setWithBalanceOnly(e.target.checked)}
              className="accent-emerald-700"
            />
            <span>{t.outstandingOnly}</span>
          </label>
        </div>

        {loading && customers.length === 0 ? (
          <p className="py-10 text-center text-sm text-stone-500">Loading customers...</p>
        ) : customers.length === 0 ? (
          <div className="py-10 text-center">
            <Wallet className="mx-auto h-10 w-10 text-stone-300" />
            <h3 className="mt-3 text-base font-semibold text-stone-900">{t.noCustomers}</h3>
            <p className="mt-1 text-sm text-stone-500">{t.noCustomersHint}</p>
          </div>
        ) : (
          <div className="mt-4 divide-y divide-stone-100">
            {customers.map((customer) => (
              <div
                key={customer.id}
                className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold text-stone-900">{customer.name}</span>
                    <span className="rounded-md bg-stone-100 px-2 py-0.5 text-xs text-stone-600">
                      #{customer.id}
                    </span>
                    {customer.identifier && (
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                        {customer.identifier}
                      </span>
                    )}
                    {customer.phone && (
                      <span className="text-xs text-stone-500">{customer.phone}</span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-stone-500">
                    Total credit: {formatPaiseToRupees(customer.totalCreditInPaise)} • Paid:{' '}
                    {formatPaiseToRupees(customer.totalPaidInPaise)} • Unpaid orders:{' '}
                    {customer.unpaidOrderCount}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  <span
                    className={`mr-1 text-base font-bold ${
                      customer.outstandingBalanceInPaise > 0
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {formatPaiseToRupees(customer.outstandingBalanceInPaise)}
                  </span>

                  <button
                    type="button"
                    disabled={ledgerLoading}
                    onClick={() => openLedger(customer.id)}
                    className="min-h-10 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    {t.viewLedger}
                  </button>

                  {customer.outstandingBalanceInPaise > 0 && (
                    <button
                      type="button"
                      onClick={() => setPaymentCustomer(customer)}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t.recordPayment}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {paymentCustomer && (
        <RecordPaymentModal
          customer={paymentCustomer}
          onClose={() => setPaymentCustomer(null)}
          onSubmit={handlePaymentSubmit}
        />
      )}

      {showAddCustomer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-customer-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-stone-100 pb-4">
              <h3 id="add-customer-title" className="text-lg font-semibold text-stone-900">
                {t.addCustomer}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddCustomer(false)}
                aria-label="Close add customer modal"
                className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleAddCustomer} className="mt-4 space-y-4">
              {customerFormError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                >
                  {customerFormError}
                </div>
              )}

              <div>
                <label htmlFor="new-customer-name" className="block text-sm font-medium text-stone-700">
                  Customer Name
                </label>
                <input
                  id="new-customer-name"
                  type="text"
                  value={newCustomerName}
                  onChange={(e) => setNewCustomerName(e.target.value)}
                  placeholder="e.g., Abhinav"
                  className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-emerald-700 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="new-customer-identifier"
                  className="block text-sm font-medium text-stone-700"
                >
                  Hostel / Batch / Note (distinguishes same-name customers)
                </label>
                <input
                  id="new-customer-identifier"
                  type="text"
                  value={newCustomerIdentifier}
                  onChange={(e) => setNewCustomerIdentifier(e.target.value)}
                  placeholder="e.g., Hostel 2, CSE 3rd Year"
                  className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-emerald-700 focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="new-customer-phone" className="block text-sm font-medium text-stone-700">
                  Phone (optional)
                </label>
                <input
                  id="new-customer-phone"
                  type="text"
                  value={newCustomerPhone}
                  onChange={(e) => setNewCustomerPhone(e.target.value)}
                  placeholder="e.g., 9876543210"
                  className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-emerald-700 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-stone-100 pt-4">
                <button
                  type="button"
                  onClick={() => setShowAddCustomer(false)}
                  className="min-h-11 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingCustomer}
                  className="min-h-11 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {creatingCustomer ? 'Saving...' : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
