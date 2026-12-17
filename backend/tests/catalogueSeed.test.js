import http from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedProductCatalogue } from '../prisma/seed.js';
import { createApp } from '../src/app.js';
import { disconnectDatabase, prisma } from '../src/config/database.js';
import { parseCommandOffline } from '../src/modules/ai/aiParser.service.js';
import { matchProductPhrase } from '../src/modules/ai/productMatcher.service.js';
import { listProducts } from '../src/modules/products/products.service.js';

describe('Catalogue Seeding, Longest-Phrase Matching & Voice Command Suite', () => {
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

  it('seeds all 25 products idempotently with CSV prices while preserving existing edits and stock', async () => {
    // Pre-existing product with custom price, stock, and custom alias
    await prisma.product.create({
      data: {
        name: 'Coca-Cola',
        category: 'Beverages',
        aliases: JSON.stringify(['My Custom Coke']),
        priceInPaise: 2000,
        stockQuantity: 18,
        lowStockThreshold: 5,
        trackInventory: true,
        isActive: true,
      },
    });

    const first = await seedProductCatalogue();
    expect(first.productsCreated).toBe(24);
    expect(first.productsUpdated).toBe(1); // Coca-Cola merged new aliases
    expect(first.totalActiveProducts).toBe(25);

    const coke = await prisma.product.findFirst({ where: { name: 'Coca-Cola' } });
    expect(coke.priceInPaise).toBe(2000); // preserved
    expect(coke.stockQuantity).toBe(18); // preserved
    expect(JSON.parse(coke.aliases)).toContain('My Custom Coke');
    expect(JSON.parse(coke.aliases)).toContain('कोक');

    const breadOmelette = await prisma.product.findFirst({ where: { name: 'Bread Omelette' } });
    expect(breadOmelette.priceInPaise).toBe(4000); // imported from data.csv
    expect(breadOmelette.trackInventory).toBe(false);

    const laysBlue = await prisma.product.findFirst({ where: { name: "Lay's Blue" } });
    expect(laysBlue.priceInPaise).toBe(2000); // matched Lays Blue in data.csv
    expect(laysBlue.trackInventory).toBe(true);

    const sting = await prisma.product.findFirst({ where: { name: 'Sting' } });
    expect(sting.priceInPaise).toBe(0); // not in data.csv -> never invented

    // Second run is strictly idempotent
    const second = await seedProductCatalogue();
    expect(second.productsCreated).toBe(0);
    expect(second.productsUpdated).toBe(0);
    expect(second.aliasesAdded).toBe(0);
    expect(second.totalActiveProducts).toBe(25);
  });

  it('enforces longest phrase matching, generic-term ambiguity, and Hindi/English number words', async () => {
    await seedProductCatalogue();
    const { products } = await listProducts();

    // Longest phrase: Egg Maggi must not map to Simple Maggi; Chola Samosa must not map to Samosa
    expect(matchProductPhrase('special egg maggi', products).product.name).toBe('Egg Maggi');
    expect(matchProductPhrase('plate chola samosa', products).product.name).toBe('Chola Samosa');

    // Generic ambiguous terms must ask clarification when multiple candidates exist
    for (const genericTerm of ['cold drink', 'chips', 'paratha', 'anda']) {
      const result = matchProductPhrase(genericTerm, products);
      expect(result.status).toBe('AMBIGUOUS');
      expect(result.candidates.length).toBeGreaterThan(1);
    }

    // English and Hindi number words
    expect(parseCommandOffline('one samosa and two chai').items).toEqual([
      { productName: 'samosa', quantity: 1 },
      { productName: 'chai', quantity: 2 },
    ]);
    expect(parseCommandOffline('three samosa and four chai and five kurkure').items).toEqual([
      { productName: 'samosa', quantity: 3 },
      { productName: 'chai', quantity: 4 },
      { productName: 'kurkure', quantity: 5 },
    ]);
    expect(parseCommandOffline('char samosa aur paanch chai').items).toEqual([
      { productName: 'samosa', quantity: 4 },
      { productName: 'chai', quantity: 5 },
    ]);
  });

  it('recognizes all 8 test voice commands against actual database product IDs and catalogue prices', async () => {
    await seedProductCatalogue();

    const commands = [
      {
        transcript: 'Abhinav ke liye do aloo parathe aur ek coke.',
        expectedCustomer: 'Abhinav',
        expectedItems: [
          { name: 'Aloo Paratha', quantity: 2 },
          { name: 'Coca-Cola', quantity: 1 },
        ],
      },
      {
        transcript: 'Ek blue lays aur do sting.',
        expectedCustomer: null,
        expectedItems: [
          { name: "Lay's Blue", quantity: 1 },
          { name: 'Sting', quantity: 2 },
        ],
      },
      {
        transcript: 'Teen samose aur do chai.',
        expectedCustomer: null,
        expectedItems: [
          { name: 'Samosa', quantity: 3 },
          { name: 'Chai', quantity: 2 },
        ],
        expectedTotalInPaise: 5600,
      },
      {
        transcript: 'Ek anda maggi aur ek jim jam biscuit.',
        expectedCustomer: null,
        expectedItems: [
          { name: 'Egg Maggi', quantity: 1 },
          { name: 'Jim Jam Biscuit', quantity: 1 },
        ],
      },
      {
        transcript: 'Do pyaz parathe aur ek sprite.',
        expectedCustomer: null,
        expectedItems: [
          { name: 'Pyaz Paratha', quantity: 2 },
          { name: 'Sprite', quantity: 1 },
        ],
      },
      {
        transcript: 'चार उबले अंडे और एक कॉफी।',
        expectedCustomer: null,
        expectedItems: [
          { name: 'Boiled Eggs', quantity: 4 },
          { name: 'Coffee', quantity: 1 },
        ],
      },
      {
        transcript: 'एक छोला समोसा और एक थम्स अप।',
        expectedCustomer: null,
        expectedItems: [
          { name: 'Chola Samosa', quantity: 1 },
          { name: 'Thums Up', quantity: 1 },
        ],
      },
    ];

    for (const testCase of commands) {
      const res = await api('/api/ai/execute-preview', {
        method: 'POST',
        body: JSON.stringify({ transcript: testCase.transcript, mode: 'offline' }),
      });
      expect(res.status).toBe(200);
      const { parsedCommand, preview } = res.body.data;
      expect(preview.intent).toBe('CREATE_ORDER');
      expect(parsedCommand.customerName).toBe(testCase.expectedCustomer);
      expect(preview.matchedItems).toHaveLength(testCase.expectedItems.length);

      testCase.expectedItems.forEach((expected, idx) => {
        const matched = preview.matchedItems[idx];
        expect(matched.status).toBe('MATCHED');
        expect(matched.product.id).toBeTypeOf('number');
        expect(matched.product.name).toBe(expected.name);
        expect(matched.quantity).toBe(expected.quantity);
      });

      if (testCase.expectedTotalInPaise !== undefined) {
        expect(preview.billPreview.totalAmountInPaise).toBe(testCase.expectedTotalInPaise);
      }
    }

    // Ambiguous cold drink command must request clarification
    const coldDrinkRes = await api('/api/ai/execute-preview', {
      method: 'POST',
      body: JSON.stringify({ transcript: 'Ek cold drink.', mode: 'offline' }),
    });
    expect(coldDrinkRes.status).toBe(200);
    expect(coldDrinkRes.body.data.preview.requiresClarification).toBe(true);
    expect(coldDrinkRes.body.data.preview.requiresConfirmation).toBe(false);
    expect(coldDrinkRes.body.data.preview.matchedItems[0].status).toBe('AMBIGUOUS');
    expect(
      coldDrinkRes.body.data.preview.matchedItems[0].candidates.map((c) => c.name),
    ).toEqual(expect.arrayContaining(['Coca-Cola', 'Thums Up', 'Sprite', 'Sting', 'Appy Fizz']));
  });
});
