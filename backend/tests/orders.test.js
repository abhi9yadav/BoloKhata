import http from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { disconnectDatabase, prisma } from '../src/config/database.js';

describe('Phase 3 Orders & Billing Engine API', () => {
  let server;
  let baseUrl;

  async function api(path, options = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      ...options,
    });
    const body = await response.json();
    return { status: response.status, body };
  }

  async function seedCatalogItem(payload) {
    const res = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    expect(res.status).toBe(201);
    return res.body.data;
  }

  beforeAll(async () => {
    const app = createApp();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  beforeEach(async () => {
    await prisma.paymentAllocation.deleteMany();
    await prisma.payment.deleteMany();
    await prisma.priceHistory.deleteMany();
    await prisma.stockMovement.deleteMany();
    await prisma.inventoryOperation.deleteMany();
    await prisma.orderItem.deleteMany();
    await prisma.order.deleteMany();
    await prisma.customer.deleteMany();
    await prisma.product.deleteMany();
  });

  afterAll(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
  });

  it('previews orders accurately, combines duplicates, ignores client prices, and never mutates stock', async () => {
    const coke = await seedCatalogItem({
      name: 'Coca-Cola',
      category: 'Beverages',
      aliases: ['Coke', 'कोक'],
      priceInPaise: 2000,
      stockQuantity: 10,
      trackInventory: true,
    });
    const paratha = await seedCatalogItem({
      name: 'Aloo Paratha',
      category: 'Meals',
      priceInPaise: 4000,
      trackInventory: false,
    });

    const preview = await api('/api/orders/preview', {
      method: 'POST',
      body: JSON.stringify({
        totalAmountInPaise: 1, // untrusted client override must be ignored
        items: [
          { productId: coke.id, quantity: 2, unitPriceInPaise: 100 },
          { productId: paratha.id, quantity: 1 },
          { productId: coke.id, quantity: 1 }, // duplicate product entry
        ],
      }),
    });

    expect(preview.status).toBe(200);
    expect(preview.body.data.items).toHaveLength(2);
    expect(preview.body.data.items[0]).toMatchObject({
      productId: coke.id,
      quantity: 3,
      unitPriceInPaise: 2000,
      subtotalInPaise: 6000,
    });
    expect(preview.body.data.items[1]).toMatchObject({
      productId: paratha.id,
      quantity: 1,
      unitPriceInPaise: 4000,
      subtotalInPaise: 4000,
    });
    expect(preview.body.data.totalAmountInPaise).toBe(10000);
    expect(preview.body.data.itemCount).toBe(4);

    // Stock and order count must remain untouched
    const cokeAfter = await api(`/api/products/${coke.id}`);
    expect(cokeAfter.body.data.stockQuantity).toBe(10);
    const orders = await api('/api/orders');
    expect(orders.body.data).toHaveLength(0);
  });

  it('rejects invalid products, inactive products, and insufficient stock', async () => {
    const activeLow = await seedCatalogItem({
      name: 'Kurkure',
      category: 'Snacks',
      priceInPaise: 2000,
      stockQuantity: 2,
      trackInventory: true,
    });
    const toDelete = await seedCatalogItem({
      name: 'Old Soda',
      category: 'Beverages',
      priceInPaise: 1500,
      stockQuantity: 5,
      trackInventory: true,
    });
    await api(`/api/products/${toDelete.id}`, { method: 'DELETE' });

    const missingProduct = await api('/api/orders/preview', {
      method: 'POST',
      body: JSON.stringify({ items: [{ productId: 99999, quantity: 1 }] }),
    });
    expect(missingProduct.status).toBe(404);
    expect(missingProduct.body.error.code).toBe('PRODUCT_NOT_FOUND');

    const inactiveProduct = await api('/api/orders/preview', {
      method: 'POST',
      body: JSON.stringify({ items: [{ productId: toDelete.id, quantity: 1 }] }),
    });
    expect(inactiveProduct.status).toBe(400);
    expect(inactiveProduct.body.error.code).toBe('PRODUCT_INACTIVE');

    const insufficient = await api('/api/orders/preview', {
      method: 'POST',
      body: JSON.stringify({ items: [{ productId: activeLow.id, quantity: 3 }] }),
    });
    expect(insufficient.status).toBe(400);
    expect(insufficient.body.error.code).toBe('INSUFFICIENT_STOCK');
  });

  it('confirms orders atomically, links customer, deducts tracked stock, and enforces idempotency', async () => {
    const coke = await seedCatalogItem({
      name: 'Coca-Cola',
      category: 'Beverages',
      priceInPaise: 2000,
      stockQuantity: 10,
      trackInventory: true,
    });
    const chai = await seedCatalogItem({
      name: 'Masala Chai',
      category: 'Beverages',
      priceInPaise: 1500,
      trackInventory: false,
    });

    const payload = {
      customerName: 'Rahul Sharma',
      paymentStatus: 'PAID',
      idempotencyKey: 'order-req-001',
      totalAmountInPaise: 5, // untrusted total must be ignored
      items: [
        { productId: coke.id, quantity: 2, unitPriceInPaise: 1 },
        { productId: chai.id, quantity: 2 },
      ],
    };

    const first = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    expect(first.status).toBe(201);
    expect(first.body.meta.idempotentReplay).toBe(false);
    expect(first.body.data.customerDisplayName).toBe('Rahul Sharma');
    expect(first.body.data.customerId).toBeTypeOf('number');
    expect(first.body.data.paymentStatus).toBe('PAID');
    expect(first.body.data.orderStatus).toBe('CONFIRMED');
    expect(first.body.data.totalAmountInPaise).toBe(7000);
    expect(first.body.data.items).toHaveLength(2);

    // Duplicate retry with same idempotencyKey must replay original order without deducting stock twice
    const replay = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    expect(replay.status).toBe(200);
    expect(replay.body.meta.idempotentReplay).toBe(true);
    expect(replay.body.data.id).toBe(first.body.data.id);

    // Concurrent duplicate requests with fresh key must also create exactly 1 order
    const [r1, r2] = await Promise.all([
      api('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          customerName: 'Priya',
          idempotencyKey: 'concurrent-key-1',
          items: [{ productId: coke.id, quantity: 1 }],
        }),
      }),
      api('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          customerName: 'Priya',
          idempotencyKey: 'concurrent-key-1',
          items: [{ productId: coke.id, quantity: 1 }],
        }),
      }),
    ]);

    expect([r1.status, r2.status].sort()).toEqual([200, 201]);
    expect(r1.body.data.id).toBe(r2.body.data.id);

    const cokeAfter = await api(`/api/products/${coke.id}`);
    expect(cokeAfter.body.data.stockQuantity).toBe(7); // 10 - 2 - 1

    const chaiAfter = await api(`/api/products/${chai.id}`);
    expect(chaiAfter.body.data.stockQuantity).toBe(0); // freshly prepared unchanged

    const movements = await api(`/api/inventory/movements?productId=${coke.id}&movementType=SALE`);
    expect(movements.body.data).toHaveLength(2);
    expect(movements.body.data.map((m) => m.quantityChange)).toEqual([-1, -2]);
  });

  it('reconciles stock atomically on order edit and preserves historical unit prices', async () => {
    const coke = await seedCatalogItem({
      name: 'Coca-Cola',
      category: 'Beverages',
      priceInPaise: 2000,
      stockQuantity: 10,
      trackInventory: true,
    });
    const chips = await seedCatalogItem({
      name: 'Lays',
      category: 'Snacks',
      priceInPaise: 2000,
      stockQuantity: 8,
      trackInventory: true,
    });
    const samosa = await seedCatalogItem({
      name: 'Samosa',
      category: 'Snacks',
      priceInPaise: 1500,
      trackInventory: false,
    });

    const created = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerName: 'Amit',
        idempotencyKey: 'edit-test-1',
        items: [
          { productId: coke.id, quantity: 2 }, // 4000
          { productId: chips.id, quantity: 3 }, // 6000
        ],
      }),
    });
    expect(created.status).toBe(201);
    const orderId = created.body.data.id;

    // Catalogue price of Coca-Cola rises to 2500 after order confirmation
    await api(`/api/products/${coke.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ priceInPaise: 2500 }),
    });

    // Edit order: increase coke 2->3, remove chips 3->0, add samosa 2
    const edited = await api(`/api/orders/${orderId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        paymentStatus: 'PAID',
        items: [
          { productId: coke.id, quantity: 3 },
          { productId: samosa.id, quantity: 2 },
        ],
      }),
    });

    expect(edited.status).toBe(200);
    expect(edited.body.data.paymentStatus).toBe('PAID');
    const editedCoke = edited.body.data.items.find((i) => i.productId === coke.id);
    const editedSamosa = edited.body.data.items.find((i) => i.productId === samosa.id);
    expect(editedCoke.unitPriceInPaise).toBe(2000); // historical price preserved!
    expect(editedCoke.subtotalInPaise).toBe(6000);
    expect(editedSamosa.unitPriceInPaise).toBe(1500);
    expect(editedSamosa.subtotalInPaise).toBe(3000);
    expect(edited.body.data.totalAmountInPaise).toBe(9000);

    // Stock reconciled: coke 10 - 2 - 1 = 7, chips 8 - 3 + 3 = 8
    const cokeAfter = await api(`/api/products/${coke.id}`);
    const chipsAfter = await api(`/api/products/${chips.id}`);
    expect(cokeAfter.body.data.stockQuantity).toBe(7);
    expect(chipsAfter.body.data.stockQuantity).toBe(8);

    const editMovements = await api('/api/inventory/movements?movementType=ORDER_EDIT');
    expect(editMovements.body.data).toHaveLength(2);
  });

  it('cancels confirmed orders and restores deducted stock exactly once', async () => {
    const coke = await seedCatalogItem({
      name: 'Coca-Cola',
      category: 'Beverages',
      priceInPaise: 2000,
      stockQuantity: 10,
      trackInventory: true,
    });
    const paratha = await seedCatalogItem({
      name: 'Paratha',
      category: 'Meals',
      priceInPaise: 4000,
      trackInventory: false,
    });

    const created = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerName: 'Neha',
        idempotencyKey: 'cancel-test-1',
        items: [
          { productId: coke.id, quantity: 4 },
          { productId: paratha.id, quantity: 2 },
        ],
      }),
    });
    const orderId = created.body.data.id;

    expect((await api(`/api/products/${coke.id}`)).body.data.stockQuantity).toBe(6);

    const cancelled = await api(`/api/orders/${orderId}/cancel`, { method: 'POST' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.orderStatus).toBe('CANCELLED');
    expect((await api(`/api/products/${coke.id}`)).body.data.stockQuantity).toBe(10);

    // Second cancel attempt must fail and NOT restore stock again
    const secondCancel = await api(`/api/orders/${orderId}/cancel`, { method: 'POST' });
    expect(secondCancel.status).toBe(409);
    expect(secondCancel.body.error.code).toBe('ORDER_ALREADY_CANCELLED');
    expect((await api(`/api/products/${coke.id}`)).body.data.stockQuantity).toBe(10);

    // Editing a cancelled order must be rejected
    const editCancelled = await api(`/api/orders/${orderId}`, {
      method: 'PATCH',
      body: JSON.stringify({ paymentStatus: 'PAID' }),
    });
    expect(editCancelled.status).toBe(400);
    expect(editCancelled.body.error.code).toBe('ORDER_ALREADY_CANCELLED');

    const cancelMovements = await api('/api/inventory/movements?movementType=ORDER_CANCEL');
    expect(cancelMovements.body.data).toHaveLength(1);
    expect(cancelMovements.body.data[0].quantityChange).toBe(4);
  });

  it('rolls back entire transaction when a later item fails during create or edit', async () => {
    const coke = await seedCatalogItem({
      name: 'Coca-Cola',
      category: 'Beverages',
      priceInPaise: 2000,
      stockQuantity: 10,
      trackInventory: true,
    });
    const kurkure = await seedCatalogItem({
      name: 'Kurkure',
      category: 'Snacks',
      priceInPaise: 2000,
      stockQuantity: 1,
      trackInventory: true,
    });

    // Create fails on second item -> first item stock deduction MUST roll back
    const failedOrder = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerName: 'Rollback Check',
        idempotencyKey: 'rollback-create-1',
        items: [
          { productId: coke.id, quantity: 3 },
          { productId: kurkure.id, quantity: 5 },
        ],
      }),
    });
    expect(failedOrder.status).toBe(400);
    expect(failedOrder.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect((await api(`/api/products/${coke.id}`)).body.data.stockQuantity).toBe(10);
    expect((await api(`/api/products/${kurkure.id}`)).body.data.stockQuantity).toBe(1);
    expect((await api('/api/orders')).body.data).toHaveLength(0);
    expect((await api('/api/inventory/movements?movementType=SALE')).body.data).toHaveLength(0);

    // Valid order then failing edit -> first item restoration MUST roll back
    const validOrder = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerName: 'Rollback Edit',
        idempotencyKey: 'rollback-edit-1',
        items: [
          { productId: coke.id, quantity: 4 },
          { productId: kurkure.id, quantity: 1 },
        ],
      }),
    });
    expect(validOrder.status).toBe(201);
    expect((await api(`/api/products/${coke.id}`)).body.data.stockQuantity).toBe(6);
    expect((await api(`/api/products/${kurkure.id}`)).body.data.stockQuantity).toBe(0);

    const failedEdit = await api(`/api/orders/${validOrder.body.data.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        items: [
          { productId: coke.id, quantity: 1 }, // would restore +3 if not rolled back
          { productId: kurkure.id, quantity: 2 }, // fails (available 0)
        ],
      }),
    });
    expect(failedEdit.status).toBe(400);
    expect(failedEdit.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect((await api(`/api/products/${coke.id}`)).body.data.stockQuantity).toBe(6);
    expect((await api(`/api/products/${kurkure.id}`)).body.data.stockQuantity).toBe(0);
    expect((await api('/api/inventory/movements?movementType=ORDER_EDIT')).body.data).toHaveLength(0);
  });
});
