import { useState } from 'react';
import { X } from 'lucide-react';
import { paiseToInputValue, parseRupeesToPaise } from '../utils/currency';

function parseIntegerField(rawValue) {
  const trimmed = String(rawValue ?? '').trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isSafeInteger(num) ? num : null;
}

export function ProductFormModal({ product, categories = [], onClose, onSubmit }) {
  const isEditing = Boolean(product);

  const [name, setName] = useState(product?.name ?? '');
  const [category, setCategory] = useState(product?.category ?? '');
  const [aliasesInput, setAliasesInput] = useState((product?.aliases ?? []).join(', '));
  const [priceRupees, setPriceRupees] = useState(
    product ? paiseToInputValue(product.priceInPaise) : '',
  );
  const [trackInventory, setTrackInventory] = useState(product?.trackInventory ?? true);
  const [stockQuantity, setStockQuantity] = useState(String(product?.stockQuantity ?? 0));
  const [lowStockThreshold, setLowStockThreshold] = useState(
    String(product?.lowStockThreshold ?? 5),
  );
  const [unit, setUnit] = useState(product?.unit ?? 'piece');
  const [unitsPerPack, setUnitsPerPack] = useState(
    product?.unitsPerPack ? String(product.unitsPerPack) : '',
  );
  const [adjustmentReason, setAdjustmentReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const parsedAliases = aliasesInput
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  const stockChanged =
    isEditing &&
    trackInventory &&
    parseIntegerField(stockQuantity) !== null &&
    parseIntegerField(stockQuantity) !== product.stockQuantity;

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    const trimmedName = name.trim();
    const trimmedCategory = category.trim();
    if (!trimmedName) {
      setError('Product name is required.');
      return;
    }
    if (!trimmedCategory) {
      setError('Category is required.');
      return;
    }

    const priceInPaise = parseRupeesToPaise(priceRupees);
    if (priceInPaise === null) {
      setError('Enter a valid non-negative price in rupees (up to 2 decimal places).');
      return;
    }

    let parsedStock = 0;
    let parsedThreshold = 0;
    if (trackInventory) {
      parsedStock = parseIntegerField(stockQuantity);
      if (parsedStock === null) {
        setError('Stock quantity must be a non-negative whole number.');
        return;
      }
      parsedThreshold = parseIntegerField(lowStockThreshold);
      if (parsedThreshold === null) {
        setError('Low-stock threshold must be a non-negative whole number.');
        return;
      }
    }

    let parsedPackSize = null;
    if (unitsPerPack.trim() !== '') {
      parsedPackSize = parseIntegerField(unitsPerPack);
      if (parsedPackSize === null || parsedPackSize <= 0) {
        setError('Units per pack/crate must be a positive whole number.');
        return;
      }
    }

    const trimmedUnit = unit.trim() || 'piece';
    const payload = {
      name: trimmedName,
      category: trimmedCategory,
      aliases: parsedAliases,
      priceInPaise,
      trackInventory,
      stockQuantity: parsedStock,
      lowStockThreshold: parsedThreshold,
      ...(isEditing || trimmedUnit !== 'piece' ? { unit: trimmedUnit } : {}),
      ...(isEditing || parsedPackSize !== null ? { unitsPerPack: parsedPackSize } : {}),
      ...(stockChanged && adjustmentReason.trim()
        ? { adjustmentReason: adjustmentReason.trim() }
        : {}),
    };

    setSubmitting(true);
    try {
      await onSubmit(payload);
    } catch (err) {
      const apiMessage =
        err?.response?.data?.error?.details?.[0]?.message ||
        err?.response?.data?.error?.message ||
        err?.message ||
        'Could not save product.';
      setError(apiMessage);
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-stone-200 bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b border-stone-100 pb-4">
          <h2 id="product-modal-title" className="text-lg font-semibold text-stone-900">
            {isEditing ? 'Edit Product' : 'Add Product'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-stone-500 transition hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          <div>
            <label htmlFor="product-name" className="block text-sm font-medium text-stone-700">
              Product Name
            </label>
            <input
              id="product-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Coca-Cola 250ml or Aloo Paratha"
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:ring-1 focus:ring-amber-600 focus:outline-none"
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="product-category"
                className="block text-sm font-medium text-stone-700"
              >
                Category
              </label>
              <input
                id="product-category"
                type="text"
                list="canteen-category-suggestions"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="e.g., Beverages, Snacks, Meals"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:ring-1 focus:ring-amber-600 focus:outline-none"
                required
              />
              <datalist id="canteen-category-suggestions">
                {[
                  ...new Set([
                    'Freshly Prepared',
                    'Packaged Snacks',
                    'Beverages',
                    'Other',
                    ...categories,
                  ]),
                ].map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>

            <div>
              <label htmlFor="product-price" className="block text-sm font-medium text-stone-700">
                Price (₹)
              </label>
              <input
                id="product-price"
                type="number"
                step="0.01"
                min="0"
                value={priceRupees}
                onChange={(e) => setPriceRupees(e.target.value)}
                placeholder="e.g., 20 or 25.50"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:ring-1 focus:ring-amber-600 focus:outline-none"
                required
              />
            </div>
          </div>

          <div>
            <label htmlFor="product-aliases" className="block text-sm font-medium text-stone-700">
              Spoken Aliases (English, Hindi, Hinglish — comma-separated)
            </label>
            <input
              id="product-aliases"
              type="text"
              value={aliasesInput}
              onChange={(e) => setAliasesInput(e.target.value)}
              placeholder="e.g., Coke, कोक, Coca Cola"
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:ring-1 focus:ring-amber-600 focus:outline-none"
            />
            {parsedAliases.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {parsedAliases.map((alias, index) => (
                  <span
                    key={`${alias}-${index}`}
                    className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2.5 py-0.5 text-xs text-stone-700"
                  >
                    <span>{alias}</span>
                    <button
                      type="button"
                      aria-label={`Remove alias ${alias}`}
                      onClick={() => {
                        const next = parsedAliases.filter((_, i) => i !== index);
                        setAliasesInput(next.join(', '));
                      }}
                      className="text-stone-400 hover:text-stone-700"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div>
            <span className="block text-sm font-medium text-stone-700">Product Type</span>
            <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label
                className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-sm transition ${
                  trackInventory
                    ? 'border-amber-600 bg-amber-50/70'
                    : 'border-stone-200 hover:bg-stone-50'
                }`}
              >
                <input
                  type="radio"
                  name="productType"
                  checked={trackInventory}
                  onChange={() => setTrackInventory(true)}
                  className="mt-0.5 accent-amber-600"
                />
                <span>
                  <span className="block font-medium text-stone-900">Packaged Item</span>
                  <span className="block text-xs text-stone-600">
                    Tracks and deducts actual stock
                  </span>
                </span>
              </label>

              <label
                className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-sm transition ${
                  !trackInventory
                    ? 'border-amber-600 bg-amber-50/70'
                    : 'border-stone-200 hover:bg-stone-50'
                }`}
              >
                <input
                  type="radio"
                  name="productType"
                  checked={!trackInventory}
                  onChange={() => setTrackInventory(false)}
                  className="mt-0.5 accent-amber-600"
                />
                <span>
                  <span className="block font-medium text-stone-900">Freshly Prepared</span>
                  <span className="block text-xs text-stone-600">
                    Tracks sales without finished stock
                  </span>
                </span>
              </label>
            </div>
          </div>

          {trackInventory && (
            <div className="grid grid-cols-1 gap-4 rounded-xl border border-stone-200 bg-stone-50 p-4 sm:grid-cols-2">
              <div>
                <label htmlFor="product-stock" className="block text-sm font-medium text-stone-700">
                  {isEditing ? 'Current Stock' : 'Opening Stock'}
                </label>
                <input
                  id="product-stock"
                  type="number"
                  min="0"
                  step="1"
                  value={stockQuantity}
                  onChange={(e) => setStockQuantity(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:ring-1 focus:ring-amber-600 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="product-threshold"
                  className="block text-sm font-medium text-stone-700"
                >
                  Low-Stock Threshold
                </label>
                <input
                  id="product-threshold"
                  type="number"
                  min="0"
                  step="1"
                  value={lowStockThreshold}
                  onChange={(e) => setLowStockThreshold(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:ring-1 focus:ring-amber-600 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label htmlFor="product-unit" className="block text-sm font-medium text-stone-700">
                  Unit Label
                </label>
                <input
                  id="product-unit"
                  type="text"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="piece, bottle, packet"
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:ring-1 focus:ring-amber-600 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="product-units-per-pack"
                  className="block text-sm font-medium text-stone-700"
                >
                  Units per Peti / Box
                </label>
                <input
                  id="product-units-per-pack"
                  type="number"
                  min="1"
                  step="1"
                  value={unitsPerPack}
                  onChange={(e) => setUnitsPerPack(e.target.value)}
                  placeholder="Optional (e.g. 24)"
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:ring-1 focus:ring-amber-600 focus:outline-none"
                />
              </div>

              {stockChanged && (
                <div className="sm:col-span-2">
                  <label
                    htmlFor="adjustment-reason"
                    className="block text-sm font-medium text-stone-700"
                  >
                    Stock Adjustment Reason (optional)
                  </label>
                  <input
                    id="adjustment-reason"
                    type="text"
                    value={adjustmentReason}
                    onChange={(e) => setAdjustmentReason(e.target.value)}
                    placeholder="e.g., Physical count correction"
                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-amber-600 focus:ring-1 focus:ring-amber-600 focus:outline-none"
                  />
                </div>
              )}
            </div>
          )}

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
              {submitting ? 'Saving...' : isEditing ? 'Save Changes' : 'Add Product'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
