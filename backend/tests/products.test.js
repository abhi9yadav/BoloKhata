import http from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { disconnectDatabase, prisma } from '../src/config/database.js';

describe('Phase 2 Products & Inventory API', () => {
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

  it('creates packaged and freshly prepared products with English, Hindi, and Hinglish aliases', async () => {
    const packaged = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Coca-Cola 250ml',
        category: 'Beverages',
        aliases: ['Coke', 'कोक', 'Coca Cola', 'coke'],
        priceInPaise: 2000,
        stockQuantity: 12,
        lowStockThreshold: 5,
        trackInventory: true,
      }),
    });

    expect(packaged.status).toBe(201);
    expect(packaged.body.success).toBe(true);
    expect(packaged.body.data.aliases).toEqual(['Coke', 'कोक', 'Coca Cola']);
    expect(packaged.body.data.priceInPaise).toBe(2000);
    expect(packaged.body.data.trackInventory).toBe(true);
    expect(packaged.body.data.isLowStock).toBe(false);

    const prepared = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Aloo Paratha',
        category: 'Meals',
        aliases: ['आलू पराठा', 'Alu Paratha', 'Paratha'],
        priceInPaise: 4000,
        trackInventory: false,
      }),
    });

    expect(prepared.status).toBe(201);
    expect(prepared.body.data.trackInventory).toBe(false);
    expect(prepared.body.data.stockQuantity).toBe(0);
    expect(prepared.body.data.isLowStock).toBe(false);

    // Opening stock on packaged item should create an INITIAL_STOCK movement
    const movements = await api('/api/inventory/movements');
    expect(movements.status).toBe(200);
    expect(movements.body.data).toHaveLength(1);
    expect(movements.body.data[0].movementType).toBe('INITIAL_STOCK');
    expect(movements.body.data[0].quantityChange).toBe(12);
    expect(movements.body.data[0].productId).toBe(packaged.body.data.id);
  });

  it('rejects invalid prices, negative or fractional quantities, and duplicate active names', async () => {
    const invalidPrices = [-100, 12.5, '2000', null];
    for (const badPrice of invalidPrices) {
      const res = await api('/api/products', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Test Item',
          category: 'Snacks',
          priceInPaise: badPrice,
        }),
      });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    const invalidQuantities = [-1, 2.5, '10'];
    for (const badQty of invalidQuantities) {
      const res = await api('/api/products', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Test Item',
          category: 'Snacks',
          priceInPaise: 1000,
          stockQuantity: badQty,
          trackInventory: true,
        }),
      });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    const created = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Masala Chai',
        category: 'Beverages',
        priceInPaise: 1500,
        trackInventory: false,
      }),
    });
    expect(created.status).toBe(201);

    const duplicate = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: '  masala chai ',
        category: 'Beverages',
        priceInPaise: 1500,
        trackInventory: false,
      }),
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('DUPLICATE_PRODUCT');
  });

  it('supports GET /api/products filtering by search (name/aliases) and category, and GET /api/products/:id', async () => {
    const coke = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Coca-Cola',
        category: 'Beverages',
        aliases: ['Coke', 'कोक', 'Coca Cola'],
        priceInPaise: 2000,
        stockQuantity: 3,
        lowStockThreshold: 5,
        trackInventory: true,
      }),
    });

    await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Samosa',
        category: 'Snacks',
        aliases: ['समोसा'],
        priceInPaise: 1500,
        trackInventory: false,
      }),
    });

    const byHindiAlias = await api('/api/products?search=%E0%A4%95%E0%A5%8B%E0%A4%95');
    expect(byHindiAlias.status).toBe(200);
    expect(byHindiAlias.body.data).toHaveLength(1);
    expect(byHindiAlias.body.data[0].name).toBe('Coca-Cola');

    const byCategory = await api('/api/products?category=Snacks');
    expect(byCategory.status).toBe(200);
    expect(byCategory.body.data).toHaveLength(1);
    expect(byCategory.body.data[0].name).toBe('Samosa');

    const single = await api(`/api/products/${coke.body.data.id}`);
    expect(single.status).toBe(200);
    expect(single.body.data.id).toBe(coke.body.data.id);

    const missing = await api('/api/products/99999');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('PRODUCT_NOT_FOUND');

    const invalidId = await api('/api/products/abc');
    expect(invalidId.status).toBe(400);
    expect(invalidId.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('updates products with PATCH, records stock adjustment movements, and validates PATCH constraints', async () => {
    const p1 = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Kurkure Masala Munch',
        category: 'Snacks',
        aliases: ['Kurkure', 'कुरकुरे'],
        priceInPaise: 2000,
        stockQuantity: 10,
        lowStockThreshold: 4,
        trackInventory: true,
      }),
    });
    await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Lays Classic',
        category: 'Snacks',
        priceInPaise: 2000,
        stockQuantity: 8,
        trackInventory: true,
      }),
    });

    const dupRename = await api(`/api/products/${p1.body.data.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'lays classic' }),
    });
    expect(dupRename.status).toBe(409);

    const badPrice = await api(`/api/products/${p1.body.data.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ priceInPaise: -50 }),
    });
    expect(badPrice.status).toBe(400);

    const badStock = await api(`/api/products/${p1.body.data.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ stockQuantity: -2 }),
    });
    expect(badStock.status).toBe(400);

    const updated = await api(`/api/products/${p1.body.data.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        priceInPaise: 2500,
        stockQuantity: 7,
        adjustmentReason: 'Damaged packets removed',
      }),
    });
    expect(updated.status).toBe(200);
    expect(updated.body.data.priceInPaise).toBe(2500);
    expect(updated.body.data.stockQuantity).toBe(7);

    const movements = await api(`/api/inventory/movements?productId=${p1.body.data.id}`);
    expect(movements.status).toBe(200);
    expect(movements.body.data[0].movementType).toBe('ADJUSTMENT');
    expect(movements.body.data[0].quantityChange).toBe(-3);
    expect(movements.body.data[0].reason).toBe('Damaged packets removed');
  });

  it('restocks packaged products transactionally, rejects invalid restocks, and lists low-stock items', async () => {
    const lowItem = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Frooti',
        category: 'Beverages',
        priceInPaise: 1000,
        stockQuantity: 2,
        lowStockThreshold: 5,
        trackInventory: true,
      }),
    });

    const healthyItem = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Sprite',
        category: 'Beverages',
        priceInPaise: 2000,
        stockQuantity: 15,
        lowStockThreshold: 5,
        trackInventory: true,
      }),
    });

    const freshItem = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Maggi',
        category: 'Meals',
        priceInPaise: 3000,
        trackInventory: false,
      }),
    });

    const lowStockBefore = await api('/api/inventory/low-stock');
    expect(lowStockBefore.status).toBe(200);
    expect(lowStockBefore.body.data.map((p) => p.id)).toEqual([lowItem.body.data.id]);

    // Invalid restock quantities
    for (const badQty of [0, -5, 1.5, '5']) {
      const badRes = await api(`/api/products/${lowItem.body.data.id}/restock`, {
        method: 'POST',
        body: JSON.stringify({ quantity: badQty }),
      });
      expect(badRes.status).toBe(400);
      expect(badRes.body.error.code).toBe('VALIDATION_ERROR');
    }

    // Cannot restock freshly prepared item
    const freshRestock = await api(`/api/products/${freshItem.body.data.id}/restock`, {
      method: 'POST',
      body: JSON.stringify({ quantity: 5 }),
    });
    expect(freshRestock.status).toBe(400);
    expect(freshRestock.body.error.code).toBe('INVENTORY_NOT_TRACKED');

    // Valid restock
    const restocked = await api(`/api/products/${lowItem.body.data.id}/restock`, {
      method: 'POST',
      body: JSON.stringify({ quantity: 10, reason: 'Morning distributor delivery' }),
    });
    expect(restocked.status).toBe(200);
    expect(restocked.body.data.product.stockQuantity).toBe(12);
    expect(restocked.body.data.product.isLowStock).toBe(false);
    expect(restocked.body.data.movement.movementType).toBe('RESTOCK');
    expect(restocked.body.data.movement.quantityChange).toBe(10);

    const lowStockAfter = await api('/api/inventory/low-stock');
    expect(lowStockAfter.status).toBe(200);
    expect(lowStockAfter.body.data).toEqual([]);
    expect(healthyItem.body.data.isLowStock).toBe(false);
  });

  it('soft deletes products and allows re-creating a product with the same name after deletion', async () => {
    const created = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Butter Pav Bhaji',
        category: 'Meals',
        priceInPaise: 5000,
        trackInventory: false,
      }),
    });

    const deleted = await api(`/api/products/${created.body.data.id}`, {
      method: 'DELETE',
    });
    expect(deleted.status).toBe(200);
    expect(deleted.body.data.isActive).toBe(false);

    const listActive = await api('/api/products');
    expect(listActive.body.data).toHaveLength(0);

    const deleteAgain = await api(`/api/products/${created.body.data.id}`, {
      method: 'DELETE',
    });
    expect(deleteAgain.status).toBe(404);

    const recreated = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Butter Pav Bhaji',
        category: 'Meals',
        priceInPaise: 5500,
        trackInventory: false,
      }),
    });
    expect(recreated.status).toBe(201);
    expect(recreated.body.data.id).not.toBe(created.body.data.id);
  });
});
