import http from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { disconnectDatabase, prisma } from '../src/config/database.js';
import { env } from '../src/config/env.js';
import { parseCommand } from '../src/modules/ai/aiParser.service.js';

describe('Phase 10 AI Voice-Controlled Inventory Management', () => {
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

  async function seedItem(payload) {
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
    vi.restoreAllMocks();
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

  it('previews and atomically confirms multi-product restocking with idempotency', async () => {
    const coke = await seedItem({
      name: 'Coca-Cola',
      category: 'Beverages',
      aliases: ['Coke', 'कोक'],
      priceInPaise: 2000,
      trackInventory: true,
      stockQuantity: 10,
      lowStockThreshold: 5,
    });
    const kurkure = await seedItem({
      name: 'Kurkure',
      category: 'Packaged Snacks',
      aliases: ['कुरकुरे'],
      priceInPaise: 2000,
      trackInventory: true,
      stockQuantity: 5,
      lowStockThreshold: 5,
    });
    const laysBlue = await seedItem({
      name: "Lay's Blue",
      category: 'Packaged Snacks',
      aliases: ['blue lays', 'ब्लू लेज'],
      priceInPaise: 2000,
      trackInventory: true,
      stockQuantity: 4,
      lowStockThreshold: 5,
    });

    const previewRes = await api('/api/ai/execute-preview', {
      method: 'POST',
      body: JSON.stringify({
        transcript: 'Aaj 50 coke, 20 kurkure aur 30 blue lays aaye hain.',
        mode: 'offline',
      }),
    });

    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.preview.intent).toBe('RESTOCK_MULTIPLE_PRODUCTS');
    expect(previewRes.body.data.preview.requiresConfirmation).toBe(true);
    expect(previewRes.body.data.preview.restockItems).toHaveLength(3);
    expect(previewRes.body.data.preview.restockItems[0]).toMatchObject({
      previousStock: 10,
      incomingQuantity: 50,
      resultingStock: 60,
    });

    // Ensure preview does NOT mutate DB
    const beforeCheck = await api(`/api/products/${coke.id}`);
    expect(beforeCheck.body.data.stockQuantity).toBe(10);

    const payload = {
      idempotencyKey: 'bulk-restock-001',
      items: previewRes.body.data.preview.restockItems.map((item) => ({
        productId: item.product.id,
        quantity: item.incomingQuantity,
        reason: 'Voice bulk restock',
      })),
    };

    const firstConfirm = await api('/api/inventory/bulk-restock', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    expect(firstConfirm.status).toBe(201);
    expect(firstConfirm.body.data.idempotentReplay).toBe(false);

    // Repeat confirmation with same idempotencyKey must NOT double restock
    const duplicateConfirm = await api('/api/inventory/bulk-restock', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    expect(duplicateConfirm.status).toBe(200);
    expect(duplicateConfirm.body.data.idempotentReplay).toBe(true);

    const cokeAfter = await api(`/api/products/${coke.id}`);
    const kurkureAfter = await api(`/api/products/${kurkure.id}`);
    const laysAfter = await api(`/api/products/${laysBlue.id}`);
    expect(cokeAfter.body.data.stockQuantity).toBe(60);
    expect(kurkureAfter.body.data.stockQuantity).toBe(25);
    expect(laysAfter.body.data.stockQuantity).toBe(34);
  });

  it('handles voice product creation with Hindi aliases, duplicate blocking, and missing price checks', async () => {
    const createPreview = await api('/api/ai/execute-preview', {
      method: 'POST',
      body: JSON.stringify({
        transcript: 'Naya product add karo Amul Lassi, 20 rupaye ki, 30 piece.',
        mode: 'offline',
      }),
    });

    expect(createPreview.status).toBe(200);
    const pv = createPreview.body.data.preview;
    expect(pv.intent).toBe('CREATE_PRODUCT');
    expect(pv.requiresConfirmation).toBe(true);
    expect(pv.draftProduct.name).toBe('Amul Lassi');
    expect(pv.draftProduct.priceInPaise).toBe(2000);
    expect(pv.draftProduct.stockQuantity).toBe(30);
    expect(pv.draftProduct.unit).toBe('piece');
    expect(pv.draftProduct.aliases.length).toBeGreaterThan(0);

    // Missing price must ask for clarification rather than inventing 0
    const missingPricePreview = await api('/api/ai/execute-preview', {
      method: 'POST',
      body: JSON.stringify({
        transcript: 'Naya product add karo Frooti, 20 piece.',
        mode: 'offline',
      }),
    });
    expect(missingPricePreview.status).toBe(200);
    expect(missingPricePreview.body.data.preview.intent).toBe('CREATE_PRODUCT');
    expect(missingPricePreview.body.data.preview.requiresConfirmation).toBe(false);
    expect(missingPricePreview.body.data.preview.requiresClarification).toBe(true);
    expect(missingPricePreview.body.data.preview.missingFields).toContain('priceInPaise');

    // Confirm creation of Amul Lassi
    const created = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        ...pv.draftProduct,
        idempotencyKey: 'voice-create-amul-lassi',
      }),
    });
    expect(created.status).toBe(201);

    // Repeat command for same product must detect duplicate
    const duplicatePreview = await api('/api/ai/execute-preview', {
      method: 'POST',
      body: JSON.stringify({
        transcript: 'Naya product add karo Amul Lassi, 20 rupaye ki, 30 piece.',
        mode: 'offline',
      }),
    });
    expect(duplicatePreview.status).toBe(200);
    expect(duplicatePreview.body.data.preview.requiresConfirmation).toBe(false);
    expect(duplicatePreview.body.data.preview.duplicateProduct.id).toBe(created.body.data.id);
  });

  it('updates product selling price with PriceHistory while preserving historical order prices', async () => {
    const coke = await seedItem({
      name: 'Coca-Cola',
      category: 'Beverages',
      aliases: ['Coke', 'कोक'],
      priceInPaise: 2000,
      trackInventory: true,
      stockQuantity: 20,
      lowStockThreshold: 5,
    });

    const oldOrderRes = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerName: 'Abhinav',
        paymentStatus: 'PAID',
        idempotencyKey: 'order-before-price-change',
        items: [{ productId: coke.id, quantity: 2 }],
      }),
    });
    expect(oldOrderRes.status).toBe(201);
    expect(oldOrderRes.body.data.totalAmountInPaise).toBe(4000);

    const pricePreview = await api('/api/ai/execute-preview', {
      method: 'POST',
      body: JSON.stringify({
        transcript: 'कोक का प्राइस 40 रुपये कर दो।',
        mode: 'offline',
      }),
    });
    expect(pricePreview.status).toBe(200);
    expect(pricePreview.body.data.preview.intent).toBe('UPDATE_PRODUCT_PRICE');
    expect(pricePreview.body.data.preview.requiresConfirmation).toBe(true);
    expect(pricePreview.body.data.preview.priceUpdatePreview).toMatchObject({
      productId: coke.id,
      currentPriceInPaise: 2000,
      newPriceInPaise: 4000,
      historicalPricesPreserved: true,
    });

    const patchRes = await api(`/api/products/${coke.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        priceInPaise: 4000,
        priceChangeReason: 'Voice price update',
        idempotencyKey: 'voice-price-coke-40',
      }),
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.priceInPaise).toBe(4000);

    // Historical order remains ₹40 total (2 * ₹20)
    const oldOrderCheck = await api(`/api/orders/${oldOrderRes.body.data.id}`);
    expect(oldOrderCheck.body.data.totalAmountInPaise).toBe(4000);
    expect(oldOrderCheck.body.data.items[0].unitPriceInPaise).toBe(2000);

    const historyRes = await api(`/api/inventory/price-history?productId=${coke.id}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.data).toHaveLength(1);
    expect(historyRes.body.data[0]).toMatchObject({
      oldPriceInPaise: 2000,
      newPriceInPaise: 4000,
    });
  });

  it('distinguishes pack restocking, damaged stock deduction, and absolute stock adjustment', async () => {
    const cokeNoPack = await seedItem({
      name: 'Coca-Cola',
      category: 'Beverages',
      aliases: ['Coke'],
      priceInPaise: 2000,
      trackInventory: true,
      stockQuantity: 10,
      unit: 'bottle',
      unitsPerPack: null,
    });
    const sprite = await seedItem({
      name: 'Sprite',
      category: 'Beverages',
      aliases: ['स्प्राइट'],
      priceInPaise: 2000,
      trackInventory: true,
      stockQuantity: 12,
      unit: 'bottle',
    });
    const kurkure = await seedItem({
      name: 'Kurkure',
      category: 'Packaged Snacks',
      aliases: ['कुरकुरे'],
      priceInPaise: 2000,
      trackInventory: true,
      stockQuantity: 40,
    });

    // Missing pack size asks clarification
    const missingPackRes = await api('/api/ai/execute-preview', {
      method: 'POST',
      body: JSON.stringify({
        transcript: 'Do peti coke aayi hai.',
        mode: 'offline',
      }),
    });
    expect(missingPackRes.status).toBe(200);
    expect(missingPackRes.body.data.preview.intent).toBe('RESTOCK_PRODUCT');
    expect(missingPackRes.body.data.preview.requiresConfirmation).toBe(false);
    expect(missingPackRes.body.data.preview.requiresClarification).toBe(true);
    expect(missingPackRes.body.data.preview.restockItems[0].missingPackSize).toBe(true);

    // Configure unitsPerPack = 24 and re-preview
    await api(`/api/products/${cokeNoPack.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ unitsPerPack: 24 }),
    });
    const resolvedPackRes = await api('/api/ai/execute-preview', {
      method: 'POST',
      body: JSON.stringify({
        transcript: 'Do peti coke aayi hai.',
        mode: 'offline',
      }),
    });
    expect(resolvedPackRes.body.data.preview.requiresConfirmation).toBe(true);
    expect(resolvedPackRes.body.data.preview.restockItems[0]).toMatchObject({
      inputQuantity: 2,
      incomingQuantity: 48,
      resultingStock: 58,
    });

    // Damaged stock deduction (Hindi command)
    const damagedPreview = await api('/api/ai/execute-preview', {
      method: 'POST',
      body: JSON.stringify({
        transcript: 'पांच स्प्राइट खराब हो गई हैं।',
        mode: 'offline',
      }),
    });
    expect(damagedPreview.body.data.preview.intent).toBe('REMOVE_DAMAGED_STOCK');
    expect(damagedPreview.body.data.preview.requiresConfirmation).toBe(true);
    expect(damagedPreview.body.data.preview.stockAdjustmentPreview).toMatchObject({
      productId: sprite.id,
      previousStock: 12,
      damagedQuantity: 5,
      newStock: 7,
    });

    const damagedConfirm = await api('/api/inventory/adjust', {
      method: 'POST',
      body: JSON.stringify({
        productId: sprite.id,
        mode: 'REMOVE_DAMAGED',
        quantity: 5,
        reason: 'Broken bottles',
        idempotencyKey: 'damaged-sprite-01',
      }),
    });
    expect(damagedConfirm.status).toBe(201);
    expect(damagedConfirm.body.data.product.stockQuantity).toBe(7);

    // Over-deducting damaged stock fails cleanly without going negative
    const negativeAttempt = await api('/api/inventory/adjust', {
      method: 'POST',
      body: JSON.stringify({
        productId: sprite.id,
        mode: 'REMOVE_DAMAGED',
        quantity: 99,
        idempotencyKey: 'damaged-sprite-invalid',
      }),
    });
    expect(negativeAttempt.status).toBe(400);

    // Absolute stock adjustment
    const adjustPreview = await api('/api/ai/execute-preview', {
      method: 'POST',
      body: JSON.stringify({
        transcript: 'Kurkure ka stock 25 kar do.',
        mode: 'offline',
      }),
    });
    expect(adjustPreview.body.data.preview.intent).toBe('ADJUST_STOCK');
    expect(adjustPreview.body.data.preview.stockAdjustmentPreview).toMatchObject({
      productId: kurkure.id,
      previousStock: 40,
      newStock: 25,
      delta: -15,
    });

    const adjustConfirm = await api('/api/inventory/adjust', {
      method: 'POST',
      body: JSON.stringify({
        productId: kurkure.id,
        mode: 'SET_ABSOLUTE',
        quantity: 25,
        reason: 'Physical shelf count',
        idempotencyKey: 'adjust-kurkure-25',
      }),
    });
    expect(adjustConfirm.status).toBe(201);
    expect(adjustConfirm.body.data.product.stockQuantity).toBe(25);
  });

  it('answers read-only low-stock and daily sales voice queries from real DB without hallucination', async () => {
    const samosa = await seedItem({
      name: 'Samosa',
      category: 'Fresh Food',
      aliases: ['समोसा', 'समोसे', 'samose'],
      priceInPaise: 1000,
      trackInventory: false,
    });
    await seedItem({
      name: 'Sting',
      category: 'Beverages',
      aliases: ['स्टिंग'],
      priceInPaise: 2000,
      trackInventory: true,
      stockQuantity: 2,
      lowStockThreshold: 5,
    });

    await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerName: 'Riya',
        paymentStatus: 'PAID',
        idempotencyKey: 'sales-query-order-1',
        items: [{ productId: samosa.id, quantity: 4 }],
      }),
    });

    const lowStockRes = await api('/api/ai/execute-preview', {
      method: 'POST',
      body: JSON.stringify({
        transcript: 'Kaun sa saman khatam hone wala hai?',
        mode: 'offline',
      }),
    });
    expect(lowStockRes.status).toBe(200);
    expect(lowStockRes.body.data.preview.intent).toBe('CHECK_LOW_STOCK');
    expect(lowStockRes.body.data.preview.requiresConfirmation).toBe(false);
    expect(lowStockRes.body.data.preview.lowStockItems.map((p) => p.name)).toEqual(['Sting']);

    const samosaSalesRes = await api('/api/ai/execute-preview', {
      method: 'POST',
      body: JSON.stringify({
        transcript: 'Aaj kitne samose bike?',
        mode: 'offline',
      }),
    });
    expect(samosaSalesRes.status).toBe(200);
    expect(samosaSalesRes.body.data.preview.intent).toBe('GET_DAILY_SALES');
    expect(samosaSalesRes.body.data.preview.dailySalesSummary.totalOrders).toBe(1);
    expect(samosaSalesRes.body.data.preview.dailySalesSummary.totalRevenueInPaise).toBe(4000);
    expect(samosaSalesRes.body.data.preview.dailySalesSummary.requestedItems[0].quantitySold).toBe(4);

    const topSellingRes = await api('/api/ai/execute-preview', {
      method: 'POST',
      body: JSON.stringify({
        transcript: 'Sabse jyada kya bika?',
        mode: 'offline',
      }),
    });
    expect(topSellingRes.body.data.preview.intent).toBe('GET_DAILY_SALES');
    expect(topSellingRes.body.data.preview.dailySalesSummary.topProducts[0]).toMatchObject({
      productName: 'Samosa',
      quantitySold: 4,
    });
  });

  it('falls back cleanly when Groq AI fails and persists confirmed stock updates across fresh app restart', async () => {
    const product = await seedItem({
      name: 'Coca-Cola',
      category: 'Beverages',
      aliases: ['Coke'],
      priceInPaise: 2000,
      trackInventory: true,
      stockQuantity: 10,
    });

    const failingFetch = async () => ({
      ok: false,
      status: 503,
      json: async () => ({ error: { message: 'Groq temporary failure' } }),
    });

    await expect(
      parseCommand({
        transcript: 'Coke ka stock 30 kar do',
        catalogue: [product],
        mode: 'ai',
        apiKey: 'fake-key-for-failure-test',
        fetchImpl: failingFetch,
      }),
    ).rejects.toMatchObject({ statusCode: 502, code: 'AI_PROVIDER_ERROR' });

    const offlineFallback = await parseCommand({
      transcript: 'Coke ka stock 30 kar do',
      catalogue: [product],
      mode: 'offline',
    });
    expect(offlineFallback.meta.parserMode).toBe('offline_fallback');
    expect(offlineFallback.parsedCommand.intent).toBe('ADJUST_STOCK');
    expect(offlineFallback.parsedCommand.initialStock).toBe(30);

    const res = await api(`/api/products/${product.id}/restock`, {
      method: 'POST',
      body: JSON.stringify({
        quantity: 15,
        reason: 'Persistence check',
        idempotencyKey: 'persist-check-1',
      }),
    });
    expect(res.status).toBe(200);

    // Spin up fresh app instance reading from same SQLite database
    const restartedApp = createApp();
    const restartedServer = http.createServer(restartedApp);
    await new Promise((resolve) => restartedServer.listen(0, '127.0.0.1', resolve));
    const { port } = restartedServer.address();
    const fetchRestarted = await globalThis.fetch(`http://127.0.0.1:${port}/api/products/${product.id}`);
    const restartedBody = await fetchRestarted.json();
    await new Promise((resolve) => restartedServer.close(resolve));

    expect(restartedBody.data.stockQuantity).toBe(25);
  });
});
