import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InventoryPage } from '../pages/InventoryPage';
import * as aiApi from '../services/aiApi';
import * as productsApi from '../services/productsApi';

const SAMPLE_PRODUCTS = [
  {
    id: 1,
    name: 'Coca-Cola',
    category: 'Beverages',
    aliases: ['Coke', 'कोक', 'Coca Cola'],
    priceInPaise: 2000,
    stockQuantity: 3,
    lowStockThreshold: 5,
    trackInventory: true,
    isActive: true,
    isLowStock: true,
  },
  {
    id: 2,
    name: 'Aloo Paratha',
    category: 'Meals',
    aliases: ['आलू पराठा', 'Paratha'],
    priceInPaise: 4000,
    stockQuantity: 0,
    lowStockThreshold: 0,
    trackInventory: false,
    isActive: true,
    isLowStock: false,
  },
];

describe('InventoryPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(productsApi, 'fetchStockMovements').mockResolvedValue({
      success: true,
      data: [],
      meta: { total: 0 },
    });
  });

  it('shows empty state when no products exist', async () => {
    vi.spyOn(productsApi, 'fetchProducts').mockResolvedValue({
      success: true,
      data: [],
      meta: { total: 0, categories: [] },
    });
    vi.spyOn(productsApi, 'fetchLowStockProducts').mockResolvedValue({
      success: true,
      data: [],
      meta: { total: 0 },
    });

    render(<InventoryPage />);

    await waitFor(() => {
      expect(screen.getByText(/No products in catalogue yet/i)).toBeInTheDocument();
    });
  });

  it('renders product list, low-stock indicator, and triggers add and restock flows', async () => {
    vi.spyOn(productsApi, 'fetchProducts').mockResolvedValue({
      success: true,
      data: SAMPLE_PRODUCTS,
      meta: { total: 2, categories: ['Beverages', 'Meals'] },
    });
    vi.spyOn(productsApi, 'fetchLowStockProducts').mockResolvedValue({
      success: true,
      data: [SAMPLE_PRODUCTS[0]],
      meta: { total: 1 },
    });
    const createSpy = vi.spyOn(productsApi, 'createProduct').mockResolvedValue({
      success: true,
      data: SAMPLE_PRODUCTS[0],
    });
    const restockSpy = vi.spyOn(productsApi, 'restockProduct').mockResolvedValue({
      success: true,
      data: { product: SAMPLE_PRODUCTS[0], movement: { id: 1 } },
    });

    render(<InventoryPage />);

    await waitFor(() => {
      expect(screen.getByText('Coca-Cola')).toBeInTheDocument();
    });

    expect(screen.getByText('कोक')).toBeInTheDocument();
    expect(screen.getByText('Aloo Paratha')).toBeInTheDocument();
    expect(screen.getByText(/1 packaged item is running low/i)).toBeInTheDocument();
    expect(screen.getByText(/Low stock: 3 \(≤ 5\)/i)).toBeInTheDocument();

    // Test Add Product modal
    fireEvent.click(screen.getByRole('button', { name: /Add Product/i }));
    fireEvent.change(screen.getByLabelText(/Product Name/i), { target: { value: 'Kurkure' } });
    fireEvent.change(screen.getByLabelText(/^Category$/i), { target: { value: 'Snacks' } });
    fireEvent.change(screen.getByLabelText(/Price/i), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText(/Spoken Aliases/i), {
      target: { value: 'Kurkure, कुरकुरे' },
    });
    fireEvent.change(screen.getByLabelText(/Opening Stock/i), { target: { value: '15' } });
    const addDialog = screen.getByRole('dialog');
    fireEvent.click(within(addDialog).getByRole('button', { name: /^Add Product$/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        name: 'Kurkure',
        category: 'Snacks',
        aliases: ['Kurkure', 'कुरकुरे'],
        priceInPaise: 2000,
        trackInventory: true,
        stockQuantity: 15,
        lowStockThreshold: 5,
      });
    });

    // Test Restock modal
    fireEvent.click(screen.getByRole('button', { name: /^Restock$/i }));
    fireEvent.change(screen.getByLabelText(/Quantity to Add/i), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText(/Reason/i), { target: { value: 'Evening batch' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Restock/i }));

    await waitFor(() => {
      expect(restockSpy).toHaveBeenCalledWith(1, {
        quantity: 12,
        reason: 'Evening batch',
      });
    });
  });

  it('allows editing product aliases from the inventory page', async () => {
    vi.spyOn(productsApi, 'fetchProducts').mockResolvedValue({
      success: true,
      data: SAMPLE_PRODUCTS,
      meta: { total: 2, categories: ['Beverages', 'Meals'] },
    });
    vi.spyOn(productsApi, 'fetchLowStockProducts').mockResolvedValue({
      success: true,
      data: [SAMPLE_PRODUCTS[0]],
      meta: { total: 1 },
    });
    const updateSpy = vi.spyOn(productsApi, 'updateProduct').mockResolvedValue({
      success: true,
      data: SAMPLE_PRODUCTS[0],
    });

    render(<InventoryPage />);

    await waitFor(() => {
      expect(screen.getByText('Coca-Cola')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Edit Coca-Cola' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/Spoken Aliases/i), {
      target: { value: 'Coke, कोक, Thanda' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          aliases: ['Coke', 'कोक', 'Thanda'],
        }),
      );
    });
  });

  it('executes voice damaged-stock adjustment from the Inventory page after confirmation', async () => {
    vi.spyOn(productsApi, 'fetchProducts').mockResolvedValue({
      success: true,
      data: SAMPLE_PRODUCTS,
      meta: { total: 2, categories: ['Beverages', 'Meals'] },
    });
    vi.spyOn(productsApi, 'fetchLowStockProducts').mockResolvedValue({
      success: true,
      data: [SAMPLE_PRODUCTS[0]],
      meta: { total: 1 },
    });
    vi.spyOn(aiApi, 'executeCommandPreview').mockResolvedValue({
      success: true,
      meta: { parserMode: 'offline_fallback' },
      data: {
        parsedCommand: {
          intent: 'REMOVE_DAMAGED_STOCK',
          items: [{ productName: 'Coca-Cola', quantity: 2 }],
        },
        preview: {
          intent: 'REMOVE_DAMAGED_STOCK',
          requiresConfirmation: true,
          requiresClarification: false,
          matchedItems: [],
          stockAdjustmentPreview: {
            productId: 1,
            productName: 'Coca-Cola',
            mode: 'REMOVE_DAMAGED',
            unit: 'bottle',
            previousStock: 3,
            damagedQuantity: 2,
            newStock: 1,
          },
          reason: 'Damaged bottles',
        },
      },
    });
    const adjustSpy = vi.spyOn(productsApi, 'adjustProductStock').mockResolvedValue({
      success: true,
      data: { product: { ...SAMPLE_PRODUCTS[0], stockQuantity: 1 } },
    });

    render(<InventoryPage />);

    await waitFor(() => {
      expect(screen.getByText('Coca-Cola')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Editable transcript/i }));
    fireEvent.change(screen.getByLabelText(/Editable transcript/i), {
      target: { value: '2 coke kharab ho gayi' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Preview Order$/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Confirm Damaged Stock Removal/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirm Damaged Stock Removal/i }));
    await waitFor(() => {
      expect(adjustSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: 1,
          mode: 'REMOVE_DAMAGED',
          quantity: 2,
          idempotencyKey: expect.any(String),
        }),
      );
    });
  });
});
