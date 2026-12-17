import { useRef, useState } from 'react';
import { Wallet, X } from 'lucide-react';
import { formatPaiseToRupees, paiseToInputValue, parseRupeesToPaise } from '../utils/currency';

function generatePaymentKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function RecordPaymentModal({ customer, onClose, onSubmit }) {
  const [amountRupees, setAmountRupees] = useState(
    paiseToInputValue(customer.outstandingBalanceInPaise),
  );
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const idempotencyKeyRef = useRef(generatePaymentKey());

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    setError('');

    const amountInPaise = parseRupeesToPaise(amountRupees);
    if (amountInPaise === null || amountInPaise <= 0) {
      setError('Enter a valid positive payment amount in rupees.');
      return;
    }

    if (amountInPaise > customer.outstandingBalanceInPaise) {
      setError(
        `Amount cannot exceed outstanding balance of ${formatPaiseToRupees(customer.outstandingBalanceInPaise)}.`,
      );
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit(customer.id, {
        amountInPaise,
        paymentMethod,
        idempotencyKey: idempotencyKeyRef.current,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
    } catch (err) {
      setError(
        err?.response?.data?.error?.details?.[0]?.message ||
          err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to record payment.',
      );
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="record-payment-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-stone-100 pb-4">
          <div className="flex items-center gap-2.5">
            <Wallet className="h-5 w-5 text-emerald-700" />
            <div>
              <h2 id="record-payment-title" className="text-lg font-semibold text-stone-900">
                Record Payment
              </h2>
              <p className="text-xs text-stone-500">
                {customer.name}
                {customer.identifier ? ` • ${customer.identifier}` : ''}
                {customer.phone ? ` • ${customer.phone}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment modal"
            className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="flex items-center justify-between rounded-xl bg-stone-50 px-4 py-3 text-sm">
            <span className="text-stone-600">Outstanding Balance</span>
            <span className="text-base font-bold text-amber-800">
              {formatPaiseToRupees(customer.outstandingBalanceInPaise)}
            </span>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="payment-amount" className="block text-sm font-medium text-stone-700">
                Payment Amount (₹)
              </label>
              <button
                type="button"
                onClick={() =>
                  setAmountRupees(paiseToInputValue(customer.outstandingBalanceInPaise))
                }
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                Full Balance
              </button>
            </div>
            <input
              id="payment-amount"
              type="number"
              step="0.01"
              min="0.01"
              value={amountRupees}
              onChange={(e) => setAmountRupees(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 py-2 text-base text-stone-900 focus:border-emerald-700 focus:ring-1 focus:ring-emerald-700 focus:outline-none"
              required
            />
          </div>

          <div>
            <label htmlFor="payment-method" className="block text-sm font-medium text-stone-700">
              Payment Method
            </label>
            <select
              id="payment-method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-700 focus:ring-1 focus:ring-emerald-700 focus:outline-none"
            >
              <option value="CASH">CASH</option>
              <option value="UPI">UPI</option>
              <option value="CARD">CARD</option>
              <option value="OTHER">OTHER</option>
            </select>
          </div>

          <div>
            <label htmlFor="payment-notes" className="block text-sm font-medium text-stone-700">
              Notes (optional)
            </label>
            <input
              id="payment-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Paid via GPay"
              className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-emerald-700 focus:ring-1 focus:ring-emerald-700 focus:outline-none"
            />
          </div>

          <p className="text-xs text-stone-500">
            Payments are allocated automatically to the oldest unpaid orders first (FIFO).
          </p>

          <div className="flex items-center justify-end gap-3 border-t border-stone-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-11 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Confirm Payment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
