import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { disconnectDatabase } from '../src/config/database.js';

describe('Phase 1 Backend Foundation', () => {
  let server;
  let baseUrl;

  beforeAll(async () => {
    const app = createApp();
    server = http.createServer(app);
    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await disconnectDatabase();
  });

  it('GET /api/health returns 200 and confirms SQLite connectivity', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.success).toBe(true);
    expect(payload.data.status).toBe('ok');
    expect(payload.data.service).toBe('bolokhata-api');
    expect(payload.data.database).toEqual({
      provider: 'sqlite',
      status: 'connected',
    });
    expect(payload.data.ai.llmModel).toBe('openai/gpt-oss-20b');
    expect(payload.data.ai.sttModel).toBe('whisper-large-v3-turbo');
  });

  it('returns standardized 404 error for unknown routes', async () => {
    const response = await fetch(`${baseUrl}/api/does-not-exist`);
    const payload = await response.json();

    expect(response.status).toBe(404);
    expect(payload.success).toBe(false);
    expect(payload.error.code).toBe('NOT_FOUND');
  });

  it('returns standardized 400 error for malformed JSON payloads', async () => {
    const response = await fetch(`${baseUrl}/api/health`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"broken":',
    });
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.success).toBe(false);
    expect(payload.error.code).toBe('INVALID_JSON');
  });
});
