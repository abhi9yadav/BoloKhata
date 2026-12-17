import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Coffee,
  Edit3,
  Package,
  PackagePlus,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { ProductFormModal } from '../components/ProductFormModal';
import { RestockModal } from '../components/RestockModal';
import { StockMovementsPanel } from '../components/StockMovementsPanel';
import { VoiceCommandPanel } from '../components/VoiceCommandPanel';
import {
  adjustProductStock,
  bulkRestockProducts,
  createProduct,
  deleteProduct,
  fetchLowStockProducts,
  fetchProducts,
  fetchStockMovements,
  restockProduct,
  updateProduct,
} from '../services/productsApi';
import { formatPaiseToRupees } from '../utils/currency';

export function InventoryPage({ lang = 'en' }) {
  const [products, setProducts] = useState([]);
  const [allProducts, setAllProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [lowStockItems, setLowStockItems] = useState([]);
  const [movements, setMovements] = useState([]);
  const [successMessage, setSuccessMessage] = useState('');

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [restockingProduct, setRestockingProduct] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [showMovements, setShowMovements] = useState(false);

  const hasFilters = Boolean(search.trim() || selectedCategory || lowStockOnly);

  const loadInventoryData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [productsRes, lowStockRes, movementsRes] = await Promise.all([
        fetchProducts({
          search: search.trim() || undefined,
          category: selectedCategory || undefined,
          lowStockOnly: lowStockOnly ? 'true' : undefined,
        }),
        fetchLowStockProducts(),
        fetchStockMovements({ limit: 20 }),
      ]);

      setProducts(productsRes.data || []);
      if (!hasFilters) {
        setAllProducts(productsRes.data || []);
      }
      setCategories(productsRes.meta?.categories || []);
      setLowStockItems(lowStockRes.data || []);
      setMovements(movementsRes.data || []);
    } catch (err) {
      setError(
        err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to load inventory data from backend.',
      );
    } finally {
      setLoading(false);
    }
  }, [hasFilters, search, selectedCategory, lowStockOnly]);

  useEffect(() => {
    loadInventoryData();
  }, [loadInventoryData]);

  async function handleSaveProduct(payload) {
    if (editingProduct) {
      await updateProduct(editingProduct.id, payload);
    } else {
      await createProduct(payload);
    }
    setShowProductModal(false);
    setEditingProduct(null);
    await loadInventoryData();
  }

  async function handleRestockSubmit(id, payload) {
    const res = await restockProduct(id, payload);
    setRestockingProduct(null);
    setSuccessMessage(
      `${res.data.product.name} का स्टॉक अपडेट हो गया (${res.data.product.stockQuantity} ${res.data.product.unit || 'piece'})।`,
    );
    await loadInventoryData();
  }

  async function handleVoiceCreateProduct(payload) {
    const res = await createProduct(payload);
    setSuccessMessage(
      `नया प्रोडक्ट "${res.data.name}" (${formatPaiseToRupees(res.data.priceInPaise)}) जोड़ दिया गया।`,
    );
    await loadInventoryData();
  }

  async function handleVoiceUpdateProduct(id, payload) {
    const res = await updateProduct(id, payload);
    setSuccessMessage(
      `${res.data.name} अपडेट हो गया (${formatPaiseToRupees(res.data.priceInPaise)})।`,
    );
    await loadInventoryData();
  }

  async function handleVoiceBulkRestock(payload) {
    const res = await bulkRestockProducts(payload);
    const updatedNames = (res.data?.items || [])
      .map((item) => `${item.product.name} (+${item.addedQuantity} → ${item.product.stockQuantity})`)
      .join(', ');
    setSuccessMessage(`स्टॉक अपडेट हो गया: ${updatedNames}`);
    await loadInventoryData();
  }

  async function handleVoiceAdjustStock(payload) {
    const res = await adjustProductStock(payload);
    setSuccessMessage(
      `${res.data.product.name} का स्टॉक अपडेट हो गया (${res.data.product.stockQuantity} ${res.data.product.unit || 'piece'})।`,
    );
    await loadInventoryData();
  }

  async function handleDeleteProduct(id) {
    setError('');
    try {
      await deleteProduct(id);
      setConfirmDeleteId(null);
      await loadInventoryData();
    } catch (err) {
      setError(err?.response?.data?.error?.message || err?.message || 'Failed to delete product.');
    }
  }

  function clearFilters() {
    setSearch('');
    setSelectedCategory('');
    setLowStockOnly(false);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-stone-900">
            {lang === 'hi' ? 'प्रोडक्ट और स्टॉक' : 'Product Catalogue & Inventory'}
          </h2>
          <p className="text-sm text-stone-600">
            Manage packaged items (stock tracked) and freshly prepared items (sales tracked).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowMovements((prev) => !prev)}
            className="min-h-11 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 transition hover:bg-stone-50"
          >
            {showMovements ? 'Hide Stock Log' : `Stock Log (${movements.length})`}
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingProduct(null);
              setShowProductModal(true);
            }}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-800"
          >
            <Plus className="h-4 w-4" />
            Add Product
          </button>
        </div>
      </div>

      {successMessage && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
          <span>{successMessage}</span>
        </div>
      )}

      <VoiceCommandPanel
        lang={lang}
        context="inventory"
        products={allProducts}
        onConfirmCreateProduct={handleVoiceCreateProduct}
        onConfirmUpdateProduct={handleVoiceUpdateProduct}
        onConfirmRestock={handleRestockSubmit}
        onConfirmBulkRestock={handleVoiceBulkRestock}
        onConfirmAdjustStock={handleVoiceAdjustStock}
      />

      {lowStockItems.length > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <span className="font-semibold">
                {lowStockItems.length}{' '}
                {lowStockItems.length === 1 ? 'packaged item is' : 'packaged items are'} running low:
              </span>{' '}
              <span className="text-amber-900">
                {lowStockItems
                  .map((item) => `${item.name} (${item.stockQuantity} left)`)
                  .join(', ')}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setLowStockOnly((prev) => !prev)}
            className="min-h-10 rounded-xl border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
          >
            {lowStockOnly ? 'Show All Items' : 'Filter Low Stock'}
          </button>
        </div>
      )}

      <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="search"
              aria-label="Search products"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, category, or Hindi/Hinglish alias..."
              className="min-h-11 w-full rounded-xl border border-stone-300 py-2 pr-3 pl-9 text-sm text-stone-900 focus:border-emerald-700 focus:ring-1 focus:ring-emerald-700 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by category"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="min-h-11 flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800 focus:border-emerald-700 focus:ring-1 focus:ring-emerald-700 focus:outline-none sm:flex-none"
            >
              <option value="">All Categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50">
              <input
                type="checkbox"
                checked={lowStockOnly}
                onChange={(e) => setLowStockOnly(e.target.checked)}
                className="accent-emerald-700"
              />
              <span>Low stock only</span>
            </label>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        {loading && products.length === 0 ? (
          <p className="py-12 text-center text-sm text-stone-500">Loading products...</p>
        ) : products.length === 0 ? (
          <div className="py-12 text-center">
            <Package className="mx-auto h-10 w-10 text-stone-300" />
            {hasFilters ? (
              <>
                <h3 className="mt-3 text-base font-semibold text-stone-900">
                  No matching products
                </h3>
                <p className="mt-1 text-sm text-stone-500">
                  Try adjusting your search text, category, or low-stock filter.
                </p>
                <button
                  type="button"
                  onClick={clearFilters}
                  className="mt-4 min-h-11 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
                >
                  Clear Filters
                </button>
              </>
            ) : (
              <>
                <h3 className="mt-3 text-base font-semibold text-stone-900">
                  No products in catalogue yet
                </h3>
                <p className="mt-1 text-sm text-stone-500">
                  Add your canteen&apos;s packaged snacks, drinks, and freshly prepared items with
                  their prices and Hindi/Hinglish aliases.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingProduct(null);
                    setShowProductModal(true);
                  }}
                  className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                >
                  <Plus className="h-4 w-4" />
                  Add First Product
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="mt-4 divide-y divide-stone-100">
            {products.map((product) => (
              <div
                key={product.id}
                className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold text-stone-900">{product.name}</span>
                    <span className="text-base font-bold text-emerald-700">
                      {formatPaiseToRupees(product.priceInPaise)}
                    </span>
                    <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700">
                      {product.category}
                    </span>
                    {product.trackInventory ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-medium text-sky-800">
                        <Package className="h-3 w-3" />
                        Packaged
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-700">
                        <Coffee className="h-3 w-3" />
                        Freshly Prepared
                      </span>
                    )}
                  </div>

                  {product.aliases?.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {product.aliases.map((alias, idx) => (
                        <span
                          key={`${product.id}-alias-${idx}`}
                          className="rounded-md bg-stone-100 px-2 py-0.5 text-xs text-stone-600"
                        >
                          {alias}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="mt-2">
                    {!product.trackInventory ? (
                      <span className="text-xs text-stone-500">Sales tracked (no stock)</span>
                    ) : product.isLowStock ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                        <AlertTriangle className="h-3 w-3" />
                        {product.stockQuantity === 0
                          ? 'Out of stock (0)'
                          : `Low stock: ${product.stockQuantity} (≤ ${product.lowStockThreshold})`}
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                        {product.stockQuantity} in stock
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  {product.trackInventory && (
                    <button
                      type="button"
                      onClick={() => setRestockingProduct(product)}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 transition hover:bg-stone-50"
                    >
                      <PackagePlus className="h-3.5 w-3.5 text-emerald-700" />
                      Restock
                    </button>
                  )}

                  <button
                    type="button"
                    aria-label={`Edit ${product.name}`}
                    onClick={() => {
                      setEditingProduct(product);
                      setShowProductModal(true);
                    }}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 transition hover:bg-stone-50"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>

                  {confirmDeleteId === product.id ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDeleteProduct(product.id)}
                        className="min-h-10 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-10 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-600 hover:bg-stone-50"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Delete ${product.name}`}
                      onClick={() => setConfirmDeleteId(product.id)}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:border-red-200 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {showMovements && <StockMovementsPanel movements={movements} />}

      {showProductModal && (
        <ProductFormModal
          product={editingProduct}
          categories={categories}
          onClose={() => {
            setShowProductModal(false);
            setEditingProduct(null);
          }}
          onSubmit={handleSaveProduct}
        />
      )}

      {restockingProduct && (
        <RestockModal
          product={restockingProduct}
          onClose={() => setRestockingProduct(null)}
          onSubmit={handleRestockSubmit}
        />
      )}
    </div>
  );
}
