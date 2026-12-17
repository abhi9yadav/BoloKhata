import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronRight, PlusCircle } from 'lucide-react';
import { VoiceCommandPanel } from '../components/VoiceCommandPanel';
import { UI_LABELS } from '../i18n/labels';
import { recordCustomerPayment } from '../services/khataApi';
import { cancelOrder, createOrder, fetchOrders, updateOrder } from '../services/ordersApi';
import {
  adjustProductStock,
  bulkRestockProducts,
  createProduct,
  fetchLowStockProducts,
  fetchProducts,
  restockProduct,
  updateProduct,
} from '../services/productsApi';
import { formatPaiseToRupees } from '../utils/currency';

function isSameLocalDay(isoDateString, now = new Date()) {
  const date = new Date(isoDateString);
  if (Number.isNaN(date.getTime())) return false;
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

export function HomePage({ lang = 'en', onNavigate, onOpenManualOrder }) {
  const t = UI_LABELS[lang]?.home || UI_LABELS.en.home;

  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [lowStockItems, setLowStockItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const loadHomeData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [productsRes, ordersRes, lowStockRes] = await Promise.all([
        fetchProducts(),
        fetchOrders({ limit: 50 }),
        fetchLowStockProducts(),
      ]);
      setProducts(productsRes.data || []);
      setOrders(ordersRes.data || []);
      setLowStockItems(lowStockRes.data || []);
    } catch (err) {
      setError(
        err?.response?.data?.error?.message ||
          err?.message ||
          'Unable to load dashboard data from backend.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHomeData();
  }, [loadHomeData]);

  const now = new Date();
  const todaysConfirmedOrders = orders.filter(
    (order) => order.orderStatus === 'CONFIRMED' && isSameLocalDay(order.createdAt, now),
  );
  const todaysRevenueInPaise = todaysConfirmedOrders.reduce(
    (sum, order) => sum + (order.totalAmountInPaise || 0),
    0,
  );
  const recentOrders = orders.slice(0, 5);

  async function handleConfirmCreateOrder({ customerName, paymentStatus, idempotencyKey, items }) {
    const result = await createOrder({
      customerName,
      paymentStatus: paymentStatus || 'UNPAID',
      idempotencyKey,
      items,
    });
    const created = result.data;
    setSuccessMessage(
      `Order #${created.id} saved for ${created.customerDisplayName} (${formatPaiseToRupees(created.totalAmountInPaise)}).`,
    );
    await loadHomeData();
  }

  async function handleConfirmModifyOrder(orderId, payload) {
    const result = await updateOrder(orderId, payload);
    setSuccessMessage(`Order #${result.data.id} updated.`);
    await loadHomeData();
  }

  async function handleConfirmCancelOrder(orderId) {
    const result = await cancelOrder(orderId);
    setSuccessMessage(`Order #${result.data.id} cancelled and stock restored.`);
    await loadHomeData();
  }

  async function handleConfirmRestock(productId, payload) {
    const result = await restockProduct(productId, payload);
    setSuccessMessage(
      `Restocked ${result.data.product.name} (${result.data.product.stockQuantity} in stock).`,
    );
    await loadHomeData();
  }

  async function handleConfirmBulkRestock(payload) {
    const result = await bulkRestockProducts(payload);
    const updatedNames = (result.data?.items || [])
      .map((item) => `${item.product.name} (${item.product.stockQuantity})`)
      .join(', ');
    setSuccessMessage(`Restocked: ${updatedNames}`);
    await loadHomeData();
  }

  async function handleConfirmCreateProduct(payload) {
    const result = await createProduct(payload);
    setSuccessMessage(
      `Added ${result.data.name} (${formatPaiseToRupees(result.data.priceInPaise)}) to inventory.`,
    );
    await loadHomeData();
  }

  async function handleConfirmUpdateProduct(id, payload) {
    const result = await updateProduct(id, payload);
    setSuccessMessage(
      `Updated ${result.data.name} (${formatPaiseToRupees(result.data.priceInPaise)}).`,
    );
    await loadHomeData();
  }

  async function handleConfirmAdjustStock(payload) {
    const result = await adjustProductStock(payload);
    setSuccessMessage(
      `Adjusted ${result.data.product.name} stock to ${result.data.product.stockQuantity}.`,
    );
    await loadHomeData();
  }

  async function handleConfirmRecordPayment(customerId, payload) {
    const result = await recordCustomerPayment(customerId, payload);
    setSuccessMessage(
      `Recorded ${formatPaiseToRupees(result.data.payment.amountInPaise)} payment for ${result.data.balance.customerName}.`,
    );
    await loadHomeData();
  }

  return (
    <div className="space-y-5">
      {/* Live KPI Cards */}
      <section aria-label="Today summary" className="grid grid-cols-3 gap-2.5 sm:gap-4">
        <div className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs sm:p-4">
          <p className="text-xs font-medium text-stone-500 sm:text-sm">{t.todaysSales}</p>
          <p className="mt-1 text-xl font-bold text-stone-900 sm:text-2xl">
            {loading && orders.length === 0 ? '—' : formatPaiseToRupees(todaysRevenueInPaise)}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('orders')}
          className="rounded-2xl border border-stone-200 bg-white p-3.5 text-left shadow-xs transition hover:border-emerald-600 sm:p-4"
        >
          <p className="text-xs font-medium text-stone-500 sm:text-sm">{t.ordersCount}</p>
          <p className="mt-1 text-xl font-bold text-stone-900 sm:text-2xl">
            {loading && orders.length === 0 ? '—' : todaysConfirmedOrders.length}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="rounded-2xl border border-stone-200 bg-white p-3.5 text-left shadow-xs transition hover:border-emerald-600 sm:p-4"
        >
          <p className="text-xs font-medium text-stone-500 sm:text-sm">{t.lowStock}</p>
          <p
            className={`mt-1 text-xl font-bold sm:text-2xl ${
              lowStockItems.length > 0 ? 'text-amber-700' : 'text-stone-900'
            }`}
          >
            {loading && lowStockItems.length === 0 ? '—' : lowStockItems.length}
          </p>
        </button>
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

      {/* Hero Voice-First Order Workflow */}
      <VoiceCommandPanel
        lang={lang}
        products={products}
        onLoadDraftOrder={(draft) => onOpenManualOrder(draft)}
        onConfirmCreateOrder={handleConfirmCreateOrder}
        onConfirmModifyOrder={handleConfirmModifyOrder}
        onConfirmCancelOrder={handleConfirmCancelOrder}
        onConfirmRestock={handleConfirmRestock}
        onConfirmBulkRestock={handleConfirmBulkRestock}
        onConfirmCreateProduct={handleConfirmCreateProduct}
        onConfirmUpdateProduct={handleConfirmUpdateProduct}
        onConfirmAdjustStock={handleConfirmAdjustStock}
        onConfirmRecordPayment={handleConfirmRecordPayment}
      />

      {/* Quick Manual Order Action */}
      <button
        type="button"
        onClick={() => onOpenManualOrder(null)}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-stone-300 bg-white px-4 py-3 text-base font-semibold text-stone-800 shadow-xs transition hover:border-emerald-700 hover:bg-stone-50"
      >
        <PlusCircle className="h-5 w-5 text-emerald-700" />
        {t.quickManualOrder}
      </button>

      {/* Recent Orders Card */}
      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex items-center justify-between border-b border-stone-100 pb-3">
          <h2 className="text-base font-semibold text-stone-900">{t.recentOrders}</h2>
          <button
            type="button"
            onClick={() => onNavigate('orders')}
            className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700 hover:text-emerald-800"
          >
            {t.viewAll}
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {recentOrders.length === 0 ? (
          <p className="py-6 text-center text-sm text-stone-500">{t.noRecentOrders}</p>
        ) : (
          <ul className="divide-y divide-stone-100">
            {recentOrders.map((order) => (
              <li key={order.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-stone-900">
                      #{order.id} {order.customerDisplayName}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        order.orderStatus === 'CANCELLED'
                          ? 'bg-stone-200 text-stone-600'
                          : order.paymentStatus === 'PAID'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {order.orderStatus === 'CANCELLED' ? 'CANCELLED' : order.paymentStatus}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-stone-500">
                    {order.items
                      .map((item) => `${item.quantity} × ${item.productNameSnapshot}`)
                      .join(', ')}
                  </p>
                </div>

                <span className="shrink-0 text-base font-bold text-stone-900">
                  {formatPaiseToRupees(order.totalAmountInPaise)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
