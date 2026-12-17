import http from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { disconnectDatabase, prisma } from '../src/config/database.js';

describe('Phase 7 Fieldwork CSV Import, Analytics & Evaluation', () => {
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
    const text = await response.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
    return { status: response.status, body, headers: response.headers };
  }

  beforeAll(async () => {
    const app = createApp();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  beforeEach(async () => {
    await prisma.historicalOrderItem.deleteMany();
    await prisma.historicalOrder.deleteMany();
    await prisma.fieldworkImportBatch.deleteMany();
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

  it('handles empty datasets honestly without fabricating sales or timing measurements', async () => {
    const summary = await api('/api/reports/summary');
    expect(summary.status).toBe(200);
    expect(summary.body.data.totals).toEqual({
      totalSalesInPaise: 0,
      totalOrders: 0,
      totalQuantitySold: 0,
      liveOrdersCount: 0,
      historicalOrdersCount: 0,
    });
    expect(summary.body.data.dailySales).toEqual([]);
    expect(summary.body.data.itemSales).toEqual([]);
    expect(summary.body.data.peakOrderingHours).toEqual([]);

    const evaluation = await api('/api/reports/evaluation');
    expect(evaluation.status).toBe(200);
    expect(evaluation.body.data.timingsMeasured).toBe(false);
    expect(evaluation.body.data.labels.manualEntryTimeMeanSeconds).toBe('Not measured');
    expect(evaluation.body.data.labels.timeReductionPercent).toBe('Not measured');

    const replay = await api('/api/reports/replay', { method: 'POST' });
    expect(replay.status).toBe(200);
    expect(replay.body.data.replayedOrderCount).toBe(0);
  });

  it('reports malformed CSV rows with exact row numbers, handles missing optional aliases, and prevents duplicate orders', async () => {
    const badCsv = [
      'order_id,timestamp,customer_alias,item_name,quantity,unit_price_inr,order_total_inr',
      'ORD-OK-1,2026-12-17 13:00:00 IST,,Chai,2,10,20', // valid with blank optional customer_alias
      'ORD-BAD-QTY,2026-12-17 13:01:00 IST,ravi,Samosa,-2,12,24', // row 3: negative qty
      'ORD-BAD-TS,not-a-timestamp,neha,Kurkure,1,10,10', // row 4: invalid timestamp
      'ORD-MISSING-ITEM,2026-12-17 13:02:00 IST,amit,,1,10,10', // row 5: missing item_name
      'ORD-BAD-TOTAL,2026-12-17 13:03:00 IST,riya,Milk,2,25,99', // row 6: total mismatch (50 != 99)
    ].join('\n');

    const firstImport = await api('/api/reports/import-csv', {
      method: 'POST',
      body: JSON.stringify({ csvText: badCsv, sourceName: 'test-malformed.csv' }),
    });

    expect(firstImport.status).toBe(201);
    expect(firstImport.body.data.validRows).toBe(2); // row 2 (ORD-OK-1) and row 6 (row-level valid before order-total check)
    expect(firstImport.body.data.invalidRows).toBe(3); // rows 3, 4, 5
    expect(firstImport.body.data.importedOrders).toBe(1); // only ORD-OK-1
    expect(firstImport.body.data.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ rowNumber: 3, orderId: 'ORD-BAD-QTY' }),
        expect.objectContaining({ rowNumber: 4, orderId: 'ORD-BAD-TS' }),
        expect.objectContaining({ rowNumber: 5, orderId: 'ORD-MISSING-ITEM' }),
        expect.objectContaining({ rowNumber: 6, orderId: 'ORD-BAD-TOTAL' }),
      ]),
    );

    // Exact duplicate CSV import is prevented
    const duplicateBatch = await api('/api/reports/import-csv', {
      method: 'POST',
      body: JSON.stringify({ csvText: badCsv, sourceName: 'test-malformed.csv' }),
    });
    expect(duplicateBatch.status).toBe(200);
    expect(duplicateBatch.body.data.alreadyImported).toBe(true);
    expect(duplicateBatch.body.data.importedOrders).toBe(0);

    // Overlapping externalOrderId in a different CSV is skipped cleanly
    const overlapCsv = [
      'order_id,timestamp,customer_alias,item_name,quantity,unit_price_inr,order_total_inr',
      'ORD-OK-1,2026-12-17 13:00:00 IST,karan,Chai,2,10,20',
      'ORD-OK-2,2026-12-17 13:05:00 IST,rohit,Chai,1,10,10',
    ].join('\n');

    const overlapRes = await api('/api/reports/import-csv', {
      method: 'POST',
      body: JSON.stringify({ csvText: overlapCsv, sourceName: 'overlap.csv' }),
    });
    expect(overlapRes.status).toBe(201);
    expect(overlapRes.body.data.importedOrders).toBe(1);
    expect(overlapRes.body.data.skippedDuplicates).toBe(1);
  });

  it('imports actual repository data.csv cleanly without altering live stock, computes analytics, and replays orders', async () => {
    const productRes = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Chai',
        category: 'Beverages',
        aliases: ['Tea'],
        priceInPaise: 1000,
        stockQuantity: 50,
        trackInventory: true,
      }),
    });
    const chaiId = productRes.body.data.id;

    const importRes = await api('/api/reports/import-fieldwork', { method: 'POST' });
    expect(importRes.status).toBe(201);
    expect(importRes.body.data.alreadyImported).toBe(false);
    expect(importRes.body.data.validRows).toBe(78);
    expect(importRes.body.data.invalidRows).toBe(0);
    expect(importRes.body.data.importedOrders).toBe(30);

    // Live stock and live orders MUST remain completely untouched
    expect((await api(`/api/products/${chaiId}`)).body.data.stockQuantity).toBe(50);
    expect((await api('/api/orders')).body.data).toHaveLength(0);

    // Re-importing data.csv must be idempotent
    const secondImport = await api('/api/reports/import-fieldwork', { method: 'POST' });
    expect(secondImport.status).toBe(200);
    expect(secondImport.body.data.alreadyImported).toBe(true);
    expect(secondImport.body.data.importedOrders).toBe(0);

    // Analytics on historical data
    const summary = await api('/api/reports/summary?source=historical');
    expect(summary.status).toBe(200);
    expect(summary.body.data.totals.historicalOrdersCount).toBe(30);
    expect(summary.body.data.totals.totalQuantitySold).toBe(97);
    expect(summary.body.data.totals.totalSalesInPaise).toBe(195700); // exact sum of ORD-001..ORD-030
    expect(summary.body.data.bestSellingProducts).toHaveLength(5);
    expect(summary.body.data.dailySales).toEqual([
      { date: '2026-12-17', salesInPaise: 195700, orderCount: 30 },
    ]);
    expect(summary.body.data.bestSellingProducts[0].itemName).toBe('Chai');
    expect(summary.body.data.bestSellingProducts[0].quantitySold).toBe(28);
    expect(summary.body.data.peakHour.hour).toBe(13);

    // Date filter excluding 2026-12-17 returns zero orders
    const emptyRange = await api(
      '/api/reports/summary?startDate=2026-12-18&endDate=2026-12-19',
    );
    expect(emptyRange.body.data.totals.totalOrders).toBe(0);

    // Replay orders through parsing/matching pipeline without deducting stock
    const replay = await api('/api/reports/replay', { method: 'POST' });
    expect(replay.status).toBe(200);
    expect(replay.body.data.replayedOrderCount).toBe(30);
    expect(replay.body.data.parseValidOrders).toBe(30);
    expect(replay.body.data.matchedItemsCount).toBe(21); // Chai appears in 21 orders
    expect((await api(`/api/products/${chaiId}`)).body.data.stockQuantity).toBe(50);

    // CSV export
    const csvExport = await api('/api/reports/export?source=historical');
    expect(csvExport.status).toBe(200);
    expect(csvExport.headers.get('content-type')).toContain('text/csv');
    expect(csvExport.body).toContain('SUMMARY,Total Sales,30,1957.00');
    expect(csvExport.body).toContain('ITEM_SALES,Chai,28,280.00');
  });
});
