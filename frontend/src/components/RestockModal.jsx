import { useState } from 'react';
import { PackagePlus, X } from 'lucide-react';

export function RestockModal({ product, onClose, onSubmit }) {
  const [quantity, setQuantity] = useState('10');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    const trimmed = String(quantity).trim();
    if (!/^\d+$/.test(trimmed) || Number(trimmed) < 1) {
      setError('Restock quantity must be a positive whole number (at least 1).');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit(product.id, {
        quantity: Number(trimmed),
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
    } catch (err) {
      const apiMessage =
        err?.response?.data?.error?.details?.[0]?.message ||
        err?.response?.data?.error?.message ||
        err?.message ||
        'Could not restock product.';
      setError(apiMessage);
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="restock-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-stone-100 pb-4">
          <div className="flex items-center gap-2.5">
            <PackagePlus className="h-5 w-5 text-amber-600" />
            <h2 id="restock-modal-title" className="text-lg font-semibold text-stone-900">
              Restock {product.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close restock modal"
            className="rounded-lg p-1.5 text-stone-500 transition hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="flex items-center justify-between rounded-xl bg-stone-50 px-4 py-3 text-sm">
            <span className="text-stone-600">Current Stock</span>
            <span className="font-semibold text-stone-900">{product.stockQuantity} units</span>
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
            <label htmlFor="restock-quantity" className="block text-sm font-medium text-stone-700">
              Quantity to Add
            </label>
            <input
              id="restock-quantity"
              type="number"
              min="1"
              step="1"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:ring-1 focus:ring-amber-600 focus:outline-none"
              required
            />
          </div>

          <div>
            <label htmlFor="restock-reason" className="block text-sm font-medium text-stone-700">
              Reason / Note (optional)
            </label>
            <input
              id="restock-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Morning supplier delivery"
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:ring-1 focus:ring-amber-600 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-stone-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition hover:bg-stone-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-11 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? 'Updating...' : 'Confirm Restock'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
