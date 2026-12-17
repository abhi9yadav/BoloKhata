import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Mic,
  Minus,
  Plus,
  Receipt,
  Search,
  ShoppingBag,
  Trash2,
  XCircle,
} from 'lucide-react';
import { OrderEditModal } from '../components/OrderEditModal';
import {
  cancelOrder,
  createOrder,
  fetchOrders,
  previewOrder,
  updateOrder,
} from '../services/ordersApi';
import { fetchProducts } from '../services/productsApi';
import { formatPaiseToRupees } from '../utils/currency';

function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `order-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function OrdersPage({ lang = 'en', initialDraft = null, onConsumeDraft, onGoToVoice }) {
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loadingData, setLoadingData] = useState(true);
  const [pageError, setPageError] = useState('');

  // Draft order builder state
  const [customerName, setCustomerName] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState(null);
  const [ambiguousCustomers, setAmbiguousCustomers] = useState([]);
  const [paymentStatus, setPaymentStatus] = useState('UNPAID');
  const [productSearch, setProductSearch] = useState('');
  const [draftItems, setDraftItems] = useState([]);
  const idempotencyKeyRef = useRef(generateIdempotencyKey());

  // Backend bill preview state
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');

  // Order history filters & modals
  const [historySearch, setHistorySearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [editingOrder, setEditingOrder] = useState(null);
  const [confirmCancelId, setConfirmCancelId] = useState(null);

  useEffect(() => {
    if (initialDraft) {
      setCustomerName(initialDraft.customerName || '');
      setPaymentStatus(initialDraft.paymentStatus || 'UNPAID');
      setDraftItems(initialDraft.items || []);
      idempotencyKeyRef.current = generateIdempotencyKey();
      onConsumeDraft?.();
    }
  }, [initialDraft, onConsumeDraft]);

  const loadData = useCallback(async () => {
    setLoadingData(true);
    setPageError('');
    try {
      const [productsRes, ordersRes] = await Promise.all([
        fetchProducts(),
        fetchOrders({
          search: historySearch.trim() || undefined,
          orderStatus: statusFilter || undefined,
        }),
      ]);
      setProducts(productsRes.data || []);
      setOrders(ordersRes.data || []);
    } catch (err) {
      setPageError(
        err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to load products or order history.',
      );
    } finally {
      setLoadingData(false);
    }
  }, [historySearch, statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Trigger backend bill preview whenever draftItems changes
  useEffect(() => {
    if (draftItems.length === 0) {
      setPreview(null);
      setPreviewError('');
      setPreviewLoading(false);
      return undefined;
    }

    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError('');

    previewOrder(draftItems.map((item) => ({ productId: item.productId, quantity: item.quantity })))
      .then((res) => {
        if (!cancelled) {
          setPreview(res.data);
          setPreviewError('');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPreview(null);
          setPreviewError(
            err?.response?.data?.error?.message ||
              err?.message ||
              'Unable to calculate bill preview.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setPreviewLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [draftItems]);

  const filteredProducts = products.filter((product) => {
    const query = productSearch.trim().toLocaleLowerCase();
    if (!query) return true;
    if (product.name.toLocaleLowerCase().includes(query)) return true;
    if (product.category.toLocaleLowerCase().includes(query)) return true;
    return product.aliases?.some((alias) => alias.toLocaleLowerCase().includes(query));
  });

  function resetIdempotencyKey() {
    idempotencyKeyRef.current = generateIdempotencyKey();
  }

  function addDraftItem(product) {
    setSuccessMessage('');
    resetIdempotencyKey();
    setDraftItems((prev) => {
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
          name: product.name,
          quantity: 1,
        },
      ];
    });
  }

  function updateDraftQuantity(productId, delta) {
    setSuccessMessage('');
    resetIdempotencyKey();
    setDraftItems((prev) =>
      prev
        .map((item) =>
          item.productId === productId ? { ...item, quantity: item.quantity + delta } : item,
        )
        .filter((item) => item.quantity > 0),
    );
  }

  function removeDraftItem(productId) {
    setSuccessMessage('');
    resetIdempotencyKey();
    setDraftItems((prev) => prev.filter((item) => item.productId !== productId));
  }

  async function handleConfirmOrder(overrideCustomerId = selectedCustomerId) {
    if (draftItems.length === 0 || previewError || confirming) return;
    setConfirming(true);
    setPageError('');
    setSuccessMessage('');
    setAmbiguousCustomers([]);

    try {
      const result = await createOrder({
        ...(overrideCustomerId ? { customerId: overrideCustomerId } : {}),
        customerName: customerName.trim() || undefined,
        paymentStatus,
        idempotencyKey: idempotencyKeyRef.current,
        items: draftItems.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
        })),
      });

      const createdOrder = result.data;
      setDraftItems([]);
      setCustomerName('');
      setSelectedCustomerId(null);
      setAmbiguousCustomers([]);
      setPaymentStatus('UNPAID');
      setPreview(null);
      resetIdempotencyKey();
      setSuccessMessage(
        `Order #${createdOrder.id} confirmed for ${createdOrder.customerDisplayName} (${formatPaiseToRupees(createdOrder.totalAmountInPaise)}).`,
      );
      await loadData();
    } catch (err) {
      const apiErr = err?.response?.data?.error;
      if (apiErr?.code === 'AMBIGUOUS_CUSTOMER' && Array.isArray(apiErr?.details?.candidates)) {
        setAmbiguousCustomers(apiErr.details.candidates);
      }
      setPageError(
        apiErr?.details?.[0]?.message ||
          apiErr?.message ||
          err?.message ||
          'Failed to confirm order.',
      );
    } finally {
      setConfirming(false);
    }
  }

  async function handleEditOrderSubmit(orderId, payload) {
    await updateOrder(orderId, payload);
    setEditingOrder(null);
    await loadData();
  }

  async function handleTogglePayment(order) {
    setPageError('');
    try {
      const nextStatus = order.paymentStatus === 'PAID' ? 'UNPAID' : 'PAID';
      await updateOrder(order.id, { paymentStatus: nextStatus });
      await loadData();
    } catch (err) {
      setPageError(
        err?.response?.data?.error?.message || err?.message || 'Failed to update payment status.',
      );
    }
  }

  async function handleCancelOrder(orderId) {
    setPageError('');
    try {
      await cancelOrder(orderId);
      setConfirmCancelId(null);
      await loadData();
    } catch (err) {
      setPageError(
        err?.response?.data?.error?.message || err?.message || 'Failed to cancel order.',
      );
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-stone-900">
            {lang === 'hi' ? 'ऑर्डर और बिलिंग' : 'Orders & Manual Billing'}
          </h2>
          <p className="text-sm text-stone-600">
            {lang === 'hi'
              ? 'मैनुअल ऑर्डर जोड़ें, बदलें या रद्द करें'
              : 'Create manual orders, edit bills, or cancel orders'}
          </p>
        </div>

        {onGoToVoice && (
          <button
            type="button"
            onClick={onGoToVoice}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-emerald-700 bg-white px-3.5 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
          >
            <Mic className="h-4 w-4" />
            {lang === 'hi' ? 'वॉइस ऑर्डर' : 'Voice Order'}
          </button>
        )}
      </div>

      {pageError && (
        <div
          role="alert"
          className="space-y-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{pageError}</span>
          </div>
          {ambiguousCustomers.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {ambiguousCustomers.map((cand) => (
                <button
                  key={cand.id}
                  type="button"
                  onClick={() => {
                    setSelectedCustomerId(cand.id);
                    handleConfirmOrder(cand.id);
                  }}
                  className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-900 hover:bg-red-100"
                >
                  Select {cand.name} (#{cand.id}
                  {cand.identifier ? ` • ${cand.identifier}` : ''}
                  {cand.phone ? ` • ${cand.phone}` : ''})
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
          <span>{successMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Product Selection & Customer Input */}
        <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5 lg:col-span-7">
          <div>
            <h3 className="text-base font-semibold text-stone-900">
              {lang === 'hi' ? 'नया मैनुअल ऑर्डर' : 'New Manual Order'}
            </h3>
            <p className="text-xs text-stone-500">
              Tap items to add. Prices and stock are verified by the backend.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="order-customer-name" className="block text-sm font-medium text-stone-700">
                Customer Name
              </label>
              <input
                id="order-customer-name"
                type="text"
                value={customerName}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                  setSelectedCustomerId(null);
                  setAmbiguousCustomers([]);
                }}
                placeholder="Walk-in Customer"
                className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-emerald-700 focus:ring-1 focus:ring-emerald-700 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="order-payment-status" className="block text-sm font-medium text-stone-700">
                Payment Status
              </label>
              <select
                id="order-payment-status"
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-emerald-700 focus:ring-1 focus:ring-emerald-700 focus:outline-none"
              >
                <option value="UNPAID">UNPAID</option>
                <option value="PAID">PAID</option>
              </select>
            </div>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="search"
              aria-label="Search menu products for order"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder="Search products or Hindi/Hinglish aliases..."
              className="min-h-11 w-full rounded-xl border border-stone-300 py-2 pr-3 pl-9 text-sm text-stone-900 focus:border-emerald-700 focus:ring-1 focus:ring-emerald-700 focus:outline-none"
            />
          </div>

          {loadingData && products.length === 0 ? (
            <p className="py-8 text-center text-sm text-stone-500">Loading menu items...</p>
          ) : products.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-300 py-8 text-center text-sm text-stone-500">
              No active products found. Add items in Inventory first.
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-300 py-8 text-center text-sm text-stone-500">
              No products match &ldquo;{productSearch}&rdquo;.
            </div>
          ) : (
            <div className="grid max-h-80 grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2">
              {filteredProducts.map((product) => {
                const outOfStock = product.trackInventory && product.stockQuantity <= 0;
                return (
                  <button
                    key={product.id}
                    type="button"
                    disabled={outOfStock}
                    onClick={() => addDraftItem(product)}
                    className="flex min-h-14 items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50/70 p-3 text-left transition hover:border-emerald-600 hover:bg-emerald-50/50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-stone-900">
                        {product.name}
                      </div>
                      <div className="text-xs text-stone-500">
                        {product.category}
                        {product.trackInventory
                          ? ` • ${product.stockQuantity} left`
                          : ' • Freshly prepared'}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="text-sm font-bold text-stone-900">
                        {formatPaiseToRupees(product.priceInPaise)}
                      </span>
                      <Plus className="h-4 w-4 text-emerald-700" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Draft Cart & Backend Bill Preview */}
        <section className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2">
                <Receipt className="h-5 w-5 text-emerald-700" />
                <h3 className="text-base font-semibold text-stone-900">Bill Preview</h3>
              </div>
              {draftItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftItems([]);
                    resetIdempotencyKey();
                  }}
                  className="text-xs font-medium text-stone-500 hover:text-stone-800"
                >
                  Clear Bill
                </button>
              )}
            </div>

            {draftItems.length === 0 ? (
              <div className="py-12 text-center">
                <ShoppingBag className="mx-auto h-9 w-9 text-stone-300" />
                <p className="mt-2 text-sm text-stone-500">
                  Tap items on the menu to preview the bill.
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                {previewError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
                  >
                    {previewError}
                  </div>
                )}

                <div className="divide-y divide-stone-100">
                  {draftItems.map((draftItem) => {
                    const previewLine = preview?.items?.find(
                      (p) => p.productId === draftItem.productId,
                    );
                    return (
                      <div
                        key={draftItem.productId}
                        className="flex items-center justify-between gap-2 py-2.5 text-sm"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-stone-900">
                            {previewLine?.productName || draftItem.name}
                          </div>
                          <div className="text-xs text-stone-500">
                            {previewLine
                              ? `${formatPaiseToRupees(previewLine.unitPriceInPaise)} × ${draftItem.quantity}`
                              : `Qty: ${draftItem.quantity}`}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={`Decrease ${draftItem.name}`}
                            onClick={() => updateDraftQuantity(draftItem.productId, -1)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-300 text-stone-700 hover:bg-stone-50"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-6 text-center font-semibold text-stone-900">
                            {draftItem.quantity}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase ${draftItem.name}`}
                            onClick={() => updateDraftQuantity(draftItem.productId, 1)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-stone-300 text-stone-700 hover:bg-stone-50"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-14 text-right font-semibold text-stone-900">
                            {previewLine ? formatPaiseToRupees(previewLine.subtotalInPaise) : '—'}
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove ${draftItem.name}`}
                            onClick={() => removeDraftItem(draftItem.productId)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="mt-4 border-t border-stone-200 pt-4">
            <div className="flex items-center justify-between text-base">
              <span className="font-medium text-stone-700">Total Bill</span>
              <span className="text-2xl font-bold text-emerald-700">
                {previewLoading
                  ? 'Calculating...'
                  : preview
                    ? formatPaiseToRupees(preview.totalAmountInPaise)
                    : '₹0'}
              </span>
            </div>

            <button
              type="button"
              onClick={() => handleConfirmOrder()}
              disabled={
                draftItems.length === 0 || previewLoading || Boolean(previewError) || confirming
              }
              className="mt-4 min-h-12 w-full rounded-xl bg-emerald-700 px-4 py-3 text-base font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {confirming ? 'Confirming Order...' : 'Confirm Order'}
            </button>
          </div>
        </section>
      </div>

      {/* Order History */}
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-4">
          <div>
            <h3 className="text-base font-semibold text-stone-900">Order History</h3>
            <p className="text-xs text-stone-500">
              Confirmed orders deduct packaged stock automatically; cancellations restore it once.
            </p>
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <div className="relative flex-1 sm:w-56">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                type="search"
                aria-label="Search order history"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search customer, item, #id..."
                className="min-h-10 w-full rounded-xl border border-stone-300 py-1.5 pr-3 pl-9 text-sm text-stone-900 focus:border-emerald-700 focus:ring-1 focus:ring-emerald-700 focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter orders by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="min-h-10 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-sm text-stone-800 focus:border-emerald-700 focus:ring-1 focus:ring-emerald-700 focus:outline-none"
            >
              <option value="">All Statuses</option>
              <option value="CONFIRMED">Confirmed</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>
        </div>

        {orders.length === 0 ? (
          <p className="py-10 text-center text-sm text-stone-500">
            No orders recorded yet. Confirm a bill above to create your first order.
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            {orders.map((order) => {
              const isCancelled = order.orderStatus === 'CANCELLED';
              return (
                <article
                  key={order.id}
                  className={`rounded-xl border p-4 ${
                    isCancelled
                      ? 'border-stone-200 bg-stone-50/70 opacity-80'
                      : 'border-stone-200 bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-stone-900">Order #{order.id}</span>
                        <span className="text-sm text-stone-700">
                          — {order.customerDisplayName}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            isCancelled
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {order.orderStatus}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            order.paymentStatus === 'PAID'
                              ? 'bg-emerald-50 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {order.paymentStatus}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-stone-500">
                        {new Date(order.createdAt).toLocaleString()}
                      </p>
                    </div>

                    <div className="text-base font-bold text-stone-900">
                      {formatPaiseToRupees(order.totalAmountInPaise)}
                    </div>
                  </div>

                  <ul className="mt-3 space-y-1 border-t border-stone-100 pt-2.5 text-xs text-stone-700">
                    {order.items.map((item) => (
                      <li key={item.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          {item.productNameSnapshot} × {item.quantity} (
                          {formatPaiseToRupees(item.unitPriceInPaise)} each)
                        </span>
                        <span className="shrink-0 font-medium text-stone-900">
                          {formatPaiseToRupees(item.subtotalInPaise)}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {!isCancelled && (
                    <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-stone-100 pt-3">
                      <button
                        type="button"
                        onClick={() => handleTogglePayment(order)}
                        className="min-h-10 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                      >
                        {order.paymentStatus === 'PAID' ? 'Mark Unpaid' : 'Mark Paid'}
                      </button>

                      <button
                        type="button"
                        aria-label={`Edit Order #${order.id}`}
                        onClick={() => setEditingOrder(order)}
                        className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit
                      </button>

                      {confirmCancelId === order.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCancelOrder(order.id)}
                            className="min-h-10 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                          >
                            Confirm Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmCancelId(null)}
                            className="min-h-10 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-600 hover:bg-stone-50"
                          >
                            Keep
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label={`Cancel Order #${order.id}`}
                          onClick={() => setConfirmCancelId(order.id)}
                          className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:border-red-200 hover:bg-red-50"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Cancel Order
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {editingOrder && (
        <OrderEditModal
          order={editingOrder}
          products={products}
          onClose={() => setEditingOrder(null)}
          onSubmit={handleEditOrderSubmit}
        />
      )}
    </div>
  );
}
