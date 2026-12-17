import http from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { disconnectDatabase, prisma } from '../src/config/database.js';
import { parseCommandOffline } from '../src/modules/ai/aiParser.service.js';

describe('Phase 6 Customer Khata Ledger & Payment Management', () => {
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

  async function seedProduct(name, priceInPaise) {
    const res = await api('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        name,
        category: 'Meals',
        priceInPaise,
        trackInventory: false,
      }),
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

  it('tracks unpaid orders in balance while excluding paid and cancelled orders', async () => {
    const paratha = await seedProduct('Aloo Paratha', 4000);
    const chai = await seedProduct('Masala Chai', 2000);

    // Paid counter order should NOT increase outstanding balance
    const paidOrder = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerName: 'Abhinav',
        paymentStatus: 'PAID',
        idempotencyKey: 'khata-paid-1',
        items: [{ productId: paratha.id, quantity: 1 }],
      }),
    });
    const customerId = paidOrder.body.data.customerId;

    const balAfterPaid = await api(`/api/customers/${customerId}/balance`);
    expect(balAfterPaid.status).toBe(200);
    expect(balAfterPaid.body.data.outstandingBalanceInPaise).toBe(0);

    // Unpaid order increases outstanding balance
    const unpaidOrder = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerId,
        paymentStatus: 'UNPAID',
        idempotencyKey: 'khata-unpaid-1',
        items: [
          { productId: paratha.id, quantity: 2 },
          { productId: chai.id, quantity: 1 },
        ],
      }),
    });
    expect(unpaidOrder.body.data.totalAmountInPaise).toBe(10000);

    const balAfterUnpaid = await api(`/api/customers/${customerId}/balance`);
    expect(balAfterUnpaid.body.data.outstandingBalanceInPaise).toBe(10000);
    expect(balAfterUnpaid.body.data.unpaidOrderCount).toBe(1);

    // Cancelling an unpaid order with no payment allocations reduces balance back to 0
    const unpaidToCancel = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerId,
        paymentStatus: 'UNPAID',
        idempotencyKey: 'khata-unpaid-cancel',
        items: [{ productId: chai.id, quantity: 1 }],
      }),
    });
    expect((await api(`/api/customers/${customerId}/balance`)).body.data.outstandingBalanceInPaise).toBe(
      12000,
    );

    const cancelled = await api(`/api/orders/${unpaidToCancel.body.data.id}/cancel`, {
      method: 'POST',
    });
    expect(cancelled.status).toBe(200);
    expect((await api(`/api/customers/${customerId}/balance`)).body.data.outstandingBalanceInPaise).toBe(
      10000,
    );
  });

  it('supports partial payments with FIFO order allocation and settles orders when fully paid', async () => {
    const samosa = await seedProduct('Samosa', 2000);

    const o1 = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerName: 'Priya',
        paymentStatus: 'UNPAID',
        idempotencyKey: 'fifo-1',
        items: [{ productId: samosa.id, quantity: 3 }], // 6000
      }),
    });
    const customerId = o1.body.data.customerId;

    const o2 = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerId,
        paymentStatus: 'UNPAID',
        idempotencyKey: 'fifo-2',
        items: [{ productId: samosa.id, quantity: 5 }], // 10000
      }),
    });

    // Partial payment of 8000 -> 6000 settles o1 (PAID), 2000 partially settles o2 (remains UNPAID)
    const pay1 = await api(`/api/customers/${customerId}/payments`, {
      method: 'POST',
      body: JSON.stringify({
        amountInPaise: 8000,
        paymentMethod: 'UPI',
        idempotencyKey: 'pay-fifo-1',
        notes: 'Partial UPI payment',
      }),
    });
    expect(pay1.status).toBe(201);
    expect(pay1.body.data.payment.allocations).toEqual([
      expect.objectContaining({ orderId: o1.body.data.id, allocatedAmountInPaise: 6000 }),
      expect.objectContaining({ orderId: o2.body.data.id, allocatedAmountInPaise: 2000 }),
    ]);
    expect(pay1.body.data.balance.outstandingBalanceInPaise).toBe(8000);

    expect((await api(`/api/orders/${o1.body.data.id}`)).body.data.paymentStatus).toBe('PAID');
    expect((await api(`/api/orders/${o2.body.data.id}`)).body.data.paymentStatus).toBe('UNPAID');

    const outstandingMid = await api('/api/khata/outstanding');
    expect(outstandingMid.body.data.totalOutstandingInPaise).toBe(8000);
    expect(outstandingMid.body.data.customers).toHaveLength(1);

    // Remaining payment of 8000 settles o2
    const pay2 = await api(`/api/customers/${customerId}/payments`, {
      method: 'POST',
      body: JSON.stringify({
        amountInPaise: 8000,
        paymentMethod: 'CASH',
        idempotencyKey: 'pay-fifo-2',
      }),
    });
    expect(pay2.status).toBe(201);
    expect(pay2.body.data.balance.outstandingBalanceInPaise).toBe(0);
    expect((await api(`/api/orders/${o2.body.data.id}`)).body.data.paymentStatus).toBe('PAID');

    const outstandingAfter = await api('/api/khata/outstanding');
    expect(outstandingAfter.body.data.totalOutstandingInPaise).toBe(0);
    expect(outstandingAfter.body.data.customers).toEqual([]);

    const ledger = await api(`/api/customers/${customerId}/ledger`);
    expect(ledger.status).toBe(200);
    expect(ledger.body.data.ledgerEntries).toHaveLength(4);
    expect(ledger.body.data.ledgerEntries[0].runningBalanceInPaise).toBe(0);
  });

  it('prevents duplicate payments, invalid amounts, and overpayments', async () => {
    const item = await seedProduct('Coke', 2000);
    const order = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerName: 'Vikram',
        paymentStatus: 'UNPAID',
        idempotencyKey: 'dup-pay-order',
        items: [{ productId: item.id, quantity: 5 }], // 10000
      }),
    });
    const customerId = order.body.data.customerId;

    for (const badAmount of [0, -500, 12.5, '5000']) {
      const badRes = await api(`/api/customers/${customerId}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amountInPaise: badAmount,
          paymentMethod: 'CASH',
          idempotencyKey: `bad-${String(badAmount)}`,
        }),
      });
      expect(badRes.status).toBe(400);
      expect(badRes.body.error.code).toBe('VALIDATION_ERROR');
    }

    const overpay = await api(`/api/customers/${customerId}/payments`, {
      method: 'POST',
      body: JSON.stringify({
        amountInPaise: 12000,
        paymentMethod: 'CASH',
        idempotencyKey: 'overpay-1',
      }),
    });
    expect(overpay.status).toBe(400);
    expect(overpay.body.error.code).toBe('OVERPAYMENT_NOT_ALLOWED');

    const first = await api(`/api/customers/${customerId}/payments`, {
      method: 'POST',
      body: JSON.stringify({
        amountInPaise: 4000,
        paymentMethod: 'CASH',
        idempotencyKey: 'same-pay-key',
      }),
    });
    expect(first.status).toBe(201);

    // Duplicate payment replay with same idempotencyKey must NOT deduct twice
    const replay = await api(`/api/customers/${customerId}/payments`, {
      method: 'POST',
      body: JSON.stringify({
        amountInPaise: 4000,
        paymentMethod: 'CASH',
        idempotencyKey: 'same-pay-key',
      }),
    });
    expect(replay.status).toBe(200);
    expect(replay.body.meta.idempotentReplay).toBe(true);
    expect(replay.body.data.balance.outstandingBalanceInPaise).toBe(6000);
  });

  it('requires manual resolution when order edits or cancellations would invalidate existing payments', async () => {
    const paratha = await seedProduct('Paratha', 4000);
    const chai = await seedProduct('Chai', 2000);

    const order = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerName: 'Neha',
        paymentStatus: 'UNPAID',
        idempotencyKey: 'reconcile-order-1',
        items: [{ productId: paratha.id, quantity: 2 }], // 8000
      }),
    });
    const orderId = order.body.data.id;
    const customerId = order.body.data.customerId;

    // Record 5000 partial payment allocated to this order
    await api(`/api/customers/${customerId}/payments`, {
      method: 'POST',
      body: JSON.stringify({
        amountInPaise: 5000,
        paymentMethod: 'CASH',
        idempotencyKey: 'reconcile-pay-1',
      }),
    });

    // Increasing order total above 5000 (8000 -> 10000) is allowed and updates due to 5000
    const increased = await api(`/api/orders/${orderId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        items: [
          { productId: paratha.id, quantity: 2 },
          { productId: chai.id, quantity: 1 },
        ],
      }),
    });
    expect(increased.status).toBe(200);
    expect((await api(`/api/customers/${customerId}/balance`)).body.data.outstandingBalanceInPaise).toBe(
      5000,
    );

    // Reducing order total below already-allocated 5000 (to 4000) must require manual resolution
    const invalidReduction = await api(`/api/orders/${orderId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        items: [{ productId: paratha.id, quantity: 1 }],
      }),
    });
    expect(invalidReduction.status).toBe(409);
    expect(invalidReduction.body.error.code).toBe('PAYMENT_RECONCILIATION_REQUIRED');

    // Cancelling an order with existing allocated payments must require manual resolution
    const invalidCancel = await api(`/api/orders/${orderId}/cancel`, { method: 'POST' });
    expect(invalidCancel.status).toBe(409);
    expect(invalidCancel.body.error.code).toBe('PAYMENT_RECONCILIATION_REQUIRED');
  });

  it('distinguishes customers with identical names and flags ambiguous voice/order references', async () => {
    const tea = await seedProduct('Tea', 1500);

    const abhinav1 = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Abhinav', identifier: 'Hostel 1', phone: '9000000001' }),
    });
    const abhinav2 = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Abhinav', identifier: 'Hostel 3', phone: '9000000002' }),
    });
    expect(abhinav1.status).toBe(201);
    expect(abhinav2.status).toBe(201);
    expect(abhinav1.body.data.id).not.toBe(abhinav2.body.data.id);

    // Creating an order with only customerName="Abhinav" must reject as ambiguous
    const ambigOrder = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerName: 'Abhinav',
        paymentStatus: 'UNPAID',
        idempotencyKey: 'ambig-cust-order',
        items: [{ productId: tea.id, quantity: 2 }],
      }),
    });
    expect(ambigOrder.status).toBe(409);
    expect(ambigOrder.body.error.code).toBe('AMBIGUOUS_CUSTOMER');

    // Using explicit customerId keeps each Abhinav's balance separate
    await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerId: abhinav1.body.data.id,
        paymentStatus: 'UNPAID',
        idempotencyKey: 'abhinav1-order',
        items: [{ productId: tea.id, quantity: 2 }], // 3000
      }),
    });
    await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerId: abhinav2.body.data.id,
        paymentStatus: 'UNPAID',
        idempotencyKey: 'abhinav2-order',
        items: [{ productId: tea.id, quantity: 4 }], // 6000
      }),
    });

    expect(
      (await api(`/api/customers/${abhinav1.body.data.id}/balance`)).body.data
        .outstandingBalanceInPaise,
    ).toBe(3000);
    expect(
      (await api(`/api/customers/${abhinav2.body.data.id}/balance`)).body.data
        .outstandingBalanceInPaise,
    ).toBe(6000);

    // AI intent routing for same-name customer must ask clarification
    const voicePayPreview = await api('/api/ai/execute-preview', {
      method: 'POST',
      body: JSON.stringify({
        transcript: 'Abhinav ne 30 rupaye de diye.',
        mode: 'offline',
      }),
    });
    expect(voicePayPreview.status).toBe(200);
    expect(voicePayPreview.body.data.preview.intent).toBe('RECORD_PAYMENT');
    expect(voicePayPreview.body.data.preview.requiresClarification).toBe(true);
    expect(voicePayPreview.body.data.preview.customerCandidates).toHaveLength(2);
  });

  it('parses and previews Phase 6 Khata voice commands cleanly', async () => {
    const paratha = await seedProduct('Paratha', 5000);
    const orderRes = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        customerName: 'Abhinav',
        paymentStatus: 'UNPAID',
        idempotencyKey: 'ai-khata-1',
        items: [{ productId: paratha.id, quantity: 3 }], // 15000
      }),
    });
    const customerId = orderRes.body.data.customerId;

    expect(parseCommandOffline('Abhinav ne 100 rupaye de diye.')).toMatchObject({
      intent: 'RECORD_PAYMENT',
      customerName: 'Abhinav',
      amountInPaise: 10000,
    });
    expect(parseCommandOffline('Abhinav ka kitna paisa baki hai?')).toMatchObject({
      intent: 'CHECK_CUSTOMER_BALANCE',
      customerName: 'Abhinav',
    });
    expect(parseCommandOffline('Kis kis ka paisa baki hai?')).toMatchObject({
      intent: 'LIST_OUTSTANDING_CUSTOMERS',
    });

    const payPreview = await api('/api/ai/execute-preview', {
      method: 'POST',
      body: JSON.stringify({
        transcript: 'Abhinav ne 100 rupaye de diye.',
        mode: 'offline',
      }),
    });
    expect(payPreview.status).toBe(200);
    expect(payPreview.body.data.preview).toMatchObject({
      intent: 'RECORD_PAYMENT',
      requiresConfirmation: true,
      amountInPaise: 10000,
      projectedBalanceInPaise: 5000,
    });
    // Payment must NOT be saved before confirmation
    expect((await api(`/api/customers/${customerId}/balance`)).body.data.outstandingBalanceInPaise).toBe(
      15000,
    );

    const balPreview = await api('/api/ai/execute-preview', {
      method: 'POST',
      body: JSON.stringify({
        transcript: 'Abhinav ka kitna paisa baki hai?',
        mode: 'offline',
      }),
    });
    expect(balPreview.body.data.preview.balance.outstandingBalanceInPaise).toBe(15000);

    const listPreview = await api('/api/ai/execute-preview', {
      method: 'POST',
      body: JSON.stringify({
        transcript: 'Kis kis ka paisa baki hai?',
        mode: 'offline',
      }),
    });
    expect(listPreview.body.data.preview.outstanding.totalOutstandingInPaise).toBe(15000);
    expect(listPreview.body.data.preview.outstanding.customers).toHaveLength(1);
  });
});
