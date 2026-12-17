import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import * as healthApi from '../services/healthApi';

describe('BoloKhata Phase 1 Frontend', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('displays online backend and connected SQLite status when health check succeeds', async () => {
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

    await waitFor(() => {
      expect(screen.getByText('Online')).toBeInTheDocument();
    });

    expect(screen.getByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('openai/gpt-oss-20b')).toBeInTheDocument();
    expect(screen.getByText('whisper-large-v3-turbo')).toBeInTheDocument();
  });

  it('renders an alert when backend health check fails', async () => {
    vi.spyOn(healthApi, 'fetchHealthStatus').mockRejectedValue(new Error('Network Error'));

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });

    expect(screen.getByText(/Unable to reach backend service/i)).toBeInTheDocument();
    expect(screen.getByText(/Network Error/i)).toBeInTheDocument();
  });
});
