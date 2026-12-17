import http from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { disconnectDatabase, prisma } from '../src/config/database.js';
import { env } from '../src/config/env.js';
import { parseCommand, parseCommandOffline } from '../src/modules/ai/aiParser.service.js';
import { matchProductPhrase } from '../src/modules/ai/productMatcher.service.js';
import { transcribeAudio } from '../src/modules/ai/transcription.service.js';

describe('Phase 4 AI Voice, Parsing, Matching & Intent Routing', () => {
  let server;
  let baseUrl;

  async function api(path, options = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      headers: {
        ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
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

  describe('Offline deterministic Hindi/Hinglish/English parser', () => {
    it('parses the Hinglish example command accurately', () => {
      const parsed = parseCommandOffline('Abhinav ke liye do aloo parathe aur ek coke.');
      expect(parsed.intent).toBe('CREATE_ORDER');
      expect(parsed.customerName).toBe('Abhinav');
      expect(parsed.items).toEqual([
        { productName: 'aloo parathe', quantity: 2 },
        { productName: 'coke', quantity: 1 },
      ]);
    });

    it('parses Hindi Devanagari numbers, items, and trailing verbs', () => {
      const parsed = parseCommandOffline('राहुल के लिए तीन समोसे और दो कोक दो');
      expect(parsed.intent).toBe('CREATE_ORDER');
      expect(parsed.customerName).toBe('राहुल');
      expect(parsed.items).toEqual([
        { productName: 'समोसे', quantity: 3 },
        { productName: 'कोक', quantity: 2 },
      ]);
    });

    it('handles Hinglish self-corrections like "do nahi teen samosa"', () => {
      const parsed = parseCommandOffline('do nahi teen samosa aur ek coke');
      expect(parsed.intent).toBe('CREATE_ORDER');
      expect(parsed.items).toEqual([
        { productName: 'samosa', quantity: 3 },
        { productName: 'coke', quantity: 1 },
      ]);
    });

    it('parses restock, check stock, modify order, and cancel order intents', () => {
      expect(parseCommandOffline('Order #5 cancel karo')).toMatchObject({
        intent: 'CANCEL_ORDER',
        orderId: 5,
      });
      expect(parseCommandOffline('Restock 20 coke')).toMatchObject({
        intent: 'RESTOCK_PRODUCT',
        items: [{ productName: 'coke', quantity: 20 }],
      });
      expect(parseCommandOffline('Coke kitna bacha hai')).toMatchObject({
        intent: 'CHECK_STOCK',
        items: [{ productName: 'Coke', quantity: 1 }],
      });
      expect(parseCommandOffline('Order 4 me 2 coke add karo')).toMatchObject({
        intent: 'MODIFY_ORDER',
        orderId: 4,
        items: [{ productName: 'coke', quantity: 2, action: 'ADD' }],
      });
    });
  });

  describe('Catalogue product matching', () => {
    const catalogue = [
      {
        id: 1,
        name: 'Coca-Cola 250ml',
        category: 'Beverages',
        aliases: ['Coke', 'कोक', 'Coca Cola'],
        priceInPaise: 2000,
        stockQuantity: 10,
        trackInventory: true,
      },
      {
        id: 2,
        name: 'Aloo Paratha',
        category: 'Meals',
        aliases: ['आलू पराठा', 'Alu Paratha'],
        priceInPaise: 4000,
        stockQuantity: 0,
        trackInventory: false,
      },
    ];

    it('prefers exact name, then alias/inflection, then conservative fuzzy, and flags unknown/ambiguous items', () => {
      expect(matchProductPhrase('Coca-Cola 250ml', catalogue)).toMatchObject({
        status: 'MATCHED',
        matchType: 'EXACT_NAME',
        product: { id: 1 },
      });

      expect(matchProductPhrase('कोक', catalogue)).toMatchObject({
        status: 'MATCHED',
        matchType: 'EXACT_ALIAS',
        product: { id: 1 },
      });

      expect(matchProductPhrase('aloo parathe', catalogue)).toMatchObject({
        status: 'MATCHED',
        matchType: 'LONGEST_PHRASE',
        product: { id: 2 },
      });

      expect(matchProductPhrase('Alu Partha', catalogue)).toMatchObject({
        status: 'MATCHED',
        matchType: 'FUZZY',
        product: { id: 2 },
      });

      expect(matchProductPhrase('pizza', catalogue)).toMatchObject({
        status: 'UNMATCHED',
        product: null,
      });

      const ambiguousCatalog = [
        ...catalogue,
        {
          id: 3,
          name: 'Diet Coke',
          category: 'Beverages',
          aliases: ['Coke'],
          priceInPaise: 4000,
          stockQuantity: 5,
          trackInventory: true,
        },
      ];
      const ambig = matchProductPhrase('Coke', ambiguousCatalog);
      expect(ambig.status).toBe('AMBIGUOUS');
      expect(ambig.candidates.map((c) => c.id)).toEqual([1, 3]);
    });
  });

  describe('Groq API validation, malformed responses, rate limits, timeouts & offline fallback', () => {
    it('rejects malformed JSON and invalid Zod structures from Groq LLM', async () => {
      const malformedFetch = async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'not valid json {' } }],
          }),
          { status: 200 },
        );

      await expect(
        parseCommand({
          transcript: 'ek coke',
          mode: 'ai',
          apiKey: 'test-key',
          fetchImpl: malformedFetch,
        }),
      ).rejects.toMatchObject({ statusCode: 502, code: 'AI_MALFORMED_RESPONSE' });

      const unsupportedIntentFetch = async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    intent: 'DELETE_DATABASE',
                    items: [{ productName: 'Coke', quantity: 1 }],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        );

      await expect(
        parseCommand({
          transcript: 'ek coke',
          mode: 'ai',
          apiKey: 'test-key',
          fetchImpl: unsupportedIntentFetch,
        }),
      ).rejects.toMatchObject({ statusCode: 502, code: 'AI_MALFORMED_RESPONSE' });

      // Missing API key in auto mode must cleanly fall back to offline parser
      const offlineAuto = await parseCommand({
        transcript: 'ek coke',
        mode: 'auto',
        apiKey: '',
      });
      expect(offlineAuto.meta.parserMode).toBe('offline_fallback');
      expect(offlineAuto.meta.fallbackReason).toBe('NO_API_KEY');
    });

    it('surfaces rate limit (429) and timeout (504) errors clearly for both STT and LLM', async () => {
      const rateLimitFetch = async () => new Response('{}', { status: 429 });
      await expect(
        parseCommand({
          transcript: 'ek coke',
          mode: 'ai',
          apiKey: 'test-key',
          fetchImpl: rateLimitFetch,
        }),
      ).rejects.toMatchObject({ statusCode: 429, code: 'AI_RATE_LIMITED' });

      const timeoutFetch = async () => {
        const err = new Error('The operation timed out');
        err.name = 'TimeoutError';
        throw err;
      };
      await expect(
        parseCommand({
          transcript: 'ek coke',
          mode: 'ai',
          apiKey: 'test-key',
          fetchImpl: timeoutFetch,
        }),
      ).rejects.toMatchObject({ statusCode: 504, code: 'AI_TIMEOUT' });

      const fakeAudio = {
        buffer: Buffer.from('fake-webm-audio'),
        mimetype: 'audio/webm;codecs=opus',
        size: 15,
      };
      await expect(
        transcribeAudio({
          file: fakeAudio,
          durationSeconds: 4,
          apiKey: '',
          fetchImpl: rateLimitFetch,
        }),
      ).rejects.toMatchObject({ statusCode: 503, code: 'AI_UNAVAILABLE' });

      await expect(
        transcribeAudio({
          file: fakeAudio,
          durationSeconds: 4,
          apiKey: 'test-key',
          fetchImpl: rateLimitFetch,
        }),
      ).rejects.toMatchObject({ statusCode: 429, code: 'AI_RATE_LIMITED' });

      const networkErrorFetch = async () => {
        throw new TypeError('fetch failed');
      };
      await expect(
        parseCommand({
          transcript: 'ek coke',
          mode: 'ai',
          apiKey: 'test-key',
          fetchImpl: networkErrorFetch,
        }),
      ).rejects.toMatchObject({ statusCode: 502, code: 'AI_PROVIDER_ERROR' });

      await expect(
        transcribeAudio({
          file: fakeAudio,
          durationSeconds: 4,
          apiKey: 'test-key',
          fetchImpl: networkErrorFetch,
        }),
      ).rejects.toMatchObject({ statusCode: 502, code: 'AI_PROVIDER_ERROR' });
    });
  });

  describe('HTTP endpoints (/api/ai/transcribe, /api/ai/parse, /api/ai/execute-preview)', () => {
    it('validates multipart audio uploads (missing file, unsupported MIME, duration exceeded)', async () => {
      const missingRes = await api('/api/ai/transcribe', {
        method: 'POST',
        body: new FormData(),
      });
      expect(missingRes.status).toBe(400);
      expect(missingRes.body.error.code).toBe('AUDIO_FILE_REQUIRED');

      const badTypeForm = new FormData();
      badTypeForm.append('audio', new Blob(['hello'], { type: 'text/plain' }), 'notes.txt');
      const badTypeRes = await api('/api/ai/transcribe', {
        method: 'POST',
        body: badTypeForm,
      });
      expect(badTypeRes.status).toBe(400);
      expect(badTypeRes.body.error.code).toBe('UNSUPPORTED_AUDIO_TYPE');

      const longAudioForm = new FormData();
      longAudioForm.append('audio', new Blob(['audio'], { type: 'audio/webm' }), 'voice.webm');
      longAudioForm.append('durationSeconds', '120');
      const longRes = await api('/api/ai/transcribe', {
        method: 'POST',
        body: longAudioForm,
      });
      expect(longRes.status).toBe(400);
      expect(longRes.body.error.code).toBe('AUDIO_DURATION_EXCEEDED');
    });

    it('previews orders end-to-end in offline mode using DB prices without mutating stock', async () => {
      const paratha = await seedItem({
        name: 'Aloo Paratha',
        category: 'Meals',
        aliases: ['आलू पराठा', 'Aloo Parathe'],
        priceInPaise: 4000,
        trackInventory: false,
      });
      const coke = await seedItem({
        name: 'Coca-Cola',
        category: 'Beverages',
        aliases: ['Coke', 'कोक'],
        priceInPaise: 2000,
        stockQuantity: 10,
        trackInventory: true,
      });

      const parseRes = await api('/api/ai/parse', {
        method: 'POST',
        body: JSON.stringify({
          transcript: 'Abhinav ke liye do aloo parathe aur ek coke.',
          mode: 'offline',
        }),
      });
      expect(parseRes.status).toBe(200);
      expect(parseRes.body.meta.parserMode).toBe('offline_fallback');
      expect(parseRes.body.data.intent).toBe('CREATE_ORDER');
      expect(parseRes.body.data.customerName).toBe('Abhinav');

      const previewRes = await api('/api/ai/execute-preview', {
        method: 'POST',
        body: JSON.stringify({
          transcript: 'Abhinav ke liye do aloo parathe aur ek coke.',
          mode: 'offline',
        }),
      });

      expect(previewRes.status).toBe(200);
      const { preview } = previewRes.body.data;
      expect(preview.intent).toBe('CREATE_ORDER');
      expect(preview.requiresConfirmation).toBe(true);
      expect(preview.requiresClarification).toBe(false);
      expect(preview.billPreview.totalAmountInPaise).toBe(10000); // 2*4000 + 1*2000 from DB
      expect(preview.matchedItems.map((m) => m.product.id)).toEqual([paratha.id, coke.id]);

      // Stock and orders must remain untouched after execute-preview
      expect((await api(`/api/products/${coke.id}`)).body.data.stockQuantity).toBe(10);
      expect((await api('/api/orders')).body.data).toHaveLength(0);
    });

    it('flags unknown products and ambiguous commands without silently choosing', async () => {
      await seedItem({
        name: 'Coca-Cola 250ml',
        category: 'Beverages',
        aliases: ['Coke'],
        priceInPaise: 2000,
        stockQuantity: 8,
        trackInventory: true,
      });
      await seedItem({
        name: 'Diet Coke',
        category: 'Beverages',
        aliases: ['Coke'],
        priceInPaise: 4000,
        stockQuantity: 5,
        trackInventory: true,
      });

      const unknownRes = await api('/api/ai/execute-preview', {
        method: 'POST',
        body: JSON.stringify({
          transcript: 'ek pizza do',
          mode: 'offline',
        }),
      });
      expect(unknownRes.status).toBe(200);
      expect(unknownRes.body.data.preview.requiresClarification).toBe(true);
      expect(unknownRes.body.data.preview.requiresConfirmation).toBe(false);
      expect(unknownRes.body.data.preview.matchedItems[0].status).toBe('UNMATCHED');

      const ambigRes = await api('/api/ai/execute-preview', {
        method: 'POST',
        body: JSON.stringify({
          transcript: 'ek coke do',
          mode: 'offline',
        }),
      });
      expect(ambigRes.status).toBe(200);
      expect(ambigRes.body.data.preview.requiresClarification).toBe(true);
      expect(ambigRes.body.data.preview.requiresConfirmation).toBe(false);
      expect(ambigRes.body.data.preview.matchedItems[0].status).toBe('AMBIGUOUS');
      expect(ambigRes.body.data.preview.matchedItems[0].candidates).toHaveLength(2);
    });
  });
});
