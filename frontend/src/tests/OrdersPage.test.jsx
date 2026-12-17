import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OrdersPage } from '../pages/OrdersPage';
import * as ordersApi from '../services/ordersApi';
import * as productsApi from '../services/productsApi';

const MENU_PRODUCTS = [
  {
    id: 1,
    name: 'Coca-Cola',
    category: 'Beverages',
    aliases: ['Coke', 'कोक'],
    priceInPaise: 2000,
    stockQuantity: 10,
    trackInventory: true,
  },
  {
    id: 2,
    name: 'Aloo Paratha',
    category: 'Meals',
    aliases: ['आलू पराठा'],
    priceInPaise: 4000,
    stockQuantity: 0,
    trackInventory: false,
  },
];

const EXISTING_ORDER = {
  id: 10,
  customerDisplayName: 'Rohan',
  paymentStatus: 'UNPAID',
  orderStatus: 'CONFIRMED',
  totalAmountInPaise: 4000,
  createdAt: '2026-12-17T09:00:00.000Z',
  items: [
    {
      id: 100,
      productId: 1,
      productNameSnapshot: 'Coca-Cola',
      quantity: 2,
      unitPriceInPaise: 2000,
      subtotalInPaise: 4000,
    },
  ],
};

describe('OrdersPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(productsApi, 'fetchProducts').mockResolvedValue({
      success: true,
      data: MENU_PRODUCTS,
      meta: { total: 2, categories: ['Beverages', 'Meals'] },
    });
  });

  it('builds a manual order with preview, quantity controls, and confirmation', async () => {
    vi.spyOn(ordersApi, 'fetchOrders').mockResolvedValue({
      success: true,
      data: [],
      meta: { total: 0 },
    });
    const previewSpy = vi.spyOn(ordersApi, 'previewOrder').mockImplementation(async (items) => {
      const total = items.reduce((sum, entry) => {
        const prod = MENU_PRODUCTS.find((p) => p.id === entry.productId);
        return sum + (prod?.priceInPaise || 0) * entry.quantity;
      }, 0);
      return {
        success: true,
        data: {
          items: items.map((entry) => {
            const prod = MENU_PRODUCTS.find((p) => p.id === entry.productId);
            return {
              productId: entry.productId,
              productName: prod.name,
              quantity: entry.quantity,
              unitPriceInPaise: prod.priceInPaise,
              subtotalInPaise: prod.priceInPaise * entry.quantity,
            };
          }),
          totalAmountInPaise: total,
        },
      };
    });

    const createSpy = vi.spyOn(ordersApi, 'createOrder').mockResolvedValue({
      success: true,
      data: {
        id: 1,
        customerDisplayName: 'Aarav',
        totalAmountInPaise: 4000,
        paymentStatus: 'PAID',
        orderStatus: 'CONFIRMED',
        items: [],
      },
    });

    render(<OrdersPage />);

    await waitFor(() => {
      expect(screen.getByText('Coca-Cola')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Customer Name/i), { target: { value: 'Aarav' } });
    fireEvent.change(screen.getByLabelText(/Payment Status/i), { target: { value: 'PAID' } });

    // Add Coca-Cola and increase quantity to 2
    fireEvent.click(screen.getByRole('button', { name: /Coca-Cola/i }));
    await waitFor(() => {
      expect(previewSpy).toHaveBeenCalledWith([{ productId: 1, quantity: 1 }]);
    });

    fireEvent.click(screen.getByRole('button', { name: /Increase Coca-Cola/i }));
    await waitFor(() => {
      expect(previewSpy).toHaveBeenCalledWith([{ productId: 1, quantity: 2 }]);
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirm Order/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          customerName: 'Aarav',
          paymentStatus: 'PAID',
          items: [{ productId: 1, quantity: 2 }],
          idempotencyKey: expect.any(String),
        }),
      );
    });
  });

  it('supports editing and cancelling an order in order history', async () => {
    vi.spyOn(ordersApi, 'fetchOrders').mockResolvedValue({
      success: true,
      data: [EXISTING_ORDER],
      meta: { total: 1 },
    });
    const updateSpy = vi.spyOn(ordersApi, 'updateOrder').mockResolvedValue({
      success: true,
      data: EXISTING_ORDER,
    });
    const cancelSpy = vi.spyOn(ordersApi, 'cancelOrder').mockResolvedValue({
      success: true,
      data: { ...EXISTING_ORDER, orderStatus: 'CANCELLED' },
    });

    render(<OrdersPage />);

    await waitFor(() => {
      expect(screen.getByText('Order #10')).toBeInTheDocument();
    });

    // Edit order
    fireEvent.click(screen.getByRole('button', { name: /Edit Order #10/i }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Increase Coca-Cola quantity/i }));
    fireEvent.click(within(dialog).getByRole('button', { name: /Save Order Changes/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        10,
        expect.objectContaining({
          customerName: 'Rohan',
          paymentStatus: 'UNPAID',
          items: [{ productId: 1, quantity: 3 }],
        }),
      );
    });

    // Cancel order with two-step confirmation
    fireEvent.click(screen.getByRole('button', { name: /Cancel Order #10/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm Cancel/i }));

    await waitFor(() => {
      expect(cancelSpy).toHaveBeenCalledWith(10);
    });
  });
});
