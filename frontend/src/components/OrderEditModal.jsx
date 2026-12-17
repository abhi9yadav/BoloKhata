import { useState } from 'react';
import { Minus, Plus, Search, Trash2, X } from 'lucide-react';
import { formatPaiseToRupees } from '../utils/currency';

export function OrderEditModal({ order, products, onClose, onSubmit }) {
  const [customerName, setCustomerName] = useState(order.customerDisplayName || '');
  const [paymentStatus, setPaymentStatus] = useState(order.paymentStatus || 'UNPAID');
  const [items, setItems] = useState(
    order.items.map((item) => ({
      productId: item.productId,
      productName: item.productNameSnapshot,
      unitPriceInPaise: item.unitPriceInPaise,
      quantity: item.quantity,
      isHistorical: true,
    })),
  );
  const [productSearch, setProductSearch] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const availableProducts = products.filter((product) => {
    const query = productSearch.trim().toLocaleLowerCase();
    if (!query) return true;
    if (product.name.toLocaleLowerCase().includes(query)) return true;
    if (product.category.toLocaleLowerCase().includes(query)) return true;
    return product.aliases?.some((alias) => alias.toLocaleLowerCase().includes(query));
  });

  function updateItemQuantity(productId, delta) {
    setItems((prev) =>
      prev
        .map((item) =>
          item.productId === productId ? { ...item, quantity: item.quantity + delta } : item,
        )
        .filter((item) => item.quantity > 0),
    );
  }

  function removeItem(productId) {
    setItems((prev) => prev.filter((item) => item.productId !== productId));
  }

  function addProductToOrder(product) {
    setItems((prev) => {
      const existing = prev.find((item) => item.productId === product.id);
      if (existing) {
        return prev.map((item) =>
          item.productId === product.id ? { ...item, quantity: item.quantity + 1 } : item,
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          productName: product.name,
          unitPriceInPaise: product.priceInPaise,
          quantity: 1,
          isHistorical: false,
        },
      ];
    });
  }

  const estimatedTotal = items.reduce(
    (sum, item) => sum + item.unitPriceInPaise * item.quantity,
    0,
  );

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (items.length === 0) {
      setError('Order must contain at least one item. Cancel the order instead if removing all items.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit(order.id, {
        customerName: customerName.trim() || 'Walk-in Customer',
        paymentStatus,
        items: items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
        })),
      });
    } catch (err) {
      setError(
        err?.response?.data?.error?.details?.[0]?.message ||
          err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to update order.',
      );
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-order-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-stone-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-stone-100 pb-4">
          <div>
            <h2 id="edit-order-title" className="text-lg font-semibold text-stone-900">
              Edit Order #{order.id}
            </h2>
            <p className="text-xs text-stone-500">
              Existing items keep their original order unit price; stock adjusts atomically on save.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit order modal"
            className="rounded-lg p-1.5 text-stone-500 transition hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-5">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="edit-customer-name" className="block text-sm font-medium text-stone-700">
                Customer Name
              </label>
              <input
                id="edit-customer-name"
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:ring-1 focus:ring-amber-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="edit-payment-status" className="block text-sm font-medium text-stone-700">
                Payment Status
              </label>
              <select
                id="edit-payment-status"
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:ring-1 focus:ring-amber-600 focus:outline-none"
              >
                <option value="UNPAID">UNPAID</option>
                <option value="PAID">PAID</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-medium text-stone-700">Order Items</h3>
            {items.length === 0 ? (
              <p className="rounded-xl border border-dashed border-stone-300 py-4 text-center text-sm text-stone-500">
                No items left in this order. Add an item below or cancel the order.
              </p>
            ) : (
              <div className="divide-y divide-stone-100 rounded-xl border border-stone-200">
                {items.map((item) => (
                  <div
                    key={item.productId}
                    className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                  >
                    <div>
                      <div className="font-medium text-stone-900">{item.productName}</div>
                      <div className="text-xs text-stone-500">
                        {formatPaiseToRupees(item.unitPriceInPaise)} each
                        {item.isHistorical ? ' (historical price)' : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label={`Decrease ${item.productName} quantity`}
                        onClick={() => updateItemQuantity(item.productId, -1)}
                        className="rounded-md border border-stone-300 p-1 text-stone-700 hover:bg-stone-50"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-7 text-center font-medium text-stone-900">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase ${item.productName} quantity`}
                        onClick={() => updateItemQuantity(item.productId, 1)}
                        className="rounded-md border border-stone-300 p-1 text-stone-700 hover:bg-stone-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-16 text-right font-semibold text-stone-900">
                        {formatPaiseToRupees(item.unitPriceInPaise * item.quantity)}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${item.productName} from edit`}
                        onClick={() => removeItem(item.productId)}
                        className="rounded-md p-1 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-3.5">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                type="search"
                aria-label="Search products to add to order"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Search catalogue to add items..."
                className="w-full rounded-lg border border-stone-300 bg-white py-1.5 pr-3 pl-9 text-sm text-stone-900 focus:border-amber-600 focus:ring-1 focus:ring-amber-600 focus:outline-none"
              />
            </div>
            <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto pt-1">
              {availableProducts.slice(0, 12).map((product) => (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => addProductToOrder(product)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium text-stone-800 transition hover:border-amber-500 hover:bg-amber-50"
                >
                  <Plus className="h-3 w-3 text-amber-600" />
                  {product.name} ({formatPaiseToRupees(product.priceInPaise)})
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-stone-100 pt-4">
            <div className="text-sm">
              <span className="text-stone-600">Updated Total: </span>
              <span className="text-base font-bold text-stone-900">
                {formatPaiseToRupees(estimatedTotal)}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-11 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? 'Saving...' : 'Save Order Changes'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
