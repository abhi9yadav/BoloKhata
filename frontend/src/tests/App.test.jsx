import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import * as healthApi from '../services/healthApi';
import * as ordersApi from '../services/ordersApi';
import * as productsApi from '../services/productsApi';

describe('BoloKhata App Navigation & System Health', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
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
    vi.spyOn(productsApi, 'fetchStockMovements').mockResolvedValue({
      success: true,
      data: [],
      meta: { total: 0 },
    });
    vi.spyOn(ordersApi, 'fetchOrders').mockResolvedValue({
      success: true,
      data: [],
      meta: { total: 0 },
    });
  });

  it('displays online backend and connected SQLite status on System Health tab', async () => {
    vi.spyOn(healthApi, 'fetchHealthStatus').mockResolvedValue({
      success: true,
      data: {
        status: 'ok',
        service: 'bolokhata-api',
        environment: 'development',
        uptimeSeconds: 12,
        timestamp: '2026-12-17T07:15:00.000Z',
        database: {
          provider: 'sqlite',
          status: 'connected',
        },
        ai: {
          llmModel: 'openai/gpt-oss-20b',
          sttModel: 'whisper-large-v3-turbo',
          groqConfigured: true,
        },
      },
    });

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /System Health/i }));

    await waitFor(() => {
      expect(screen.getByText('Online')).toBeInTheDocument();
    });

    expect(screen.getByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('openai/gpt-oss-20b')).toBeInTheDocument();
  });

  it('renders an alert when backend health check fails', async () => {
    vi.spyOn(healthApi, 'fetchHealthStatus').mockRejectedValue(new Error('Network Error'));

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /System Health/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });

    expect(screen.getByText(/Unable to reach backend service/i)).toBeInTheDocument();
  });
});
