import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import * as healthApi from '../services/healthApi';
import * as khataApi from '../services/khataApi';
import * as ordersApi from '../services/ordersApi';
import * as productsApi from '../services/productsApi';
import * as reportsApi from '../services/reportsApi';

describe('BoloKhata Phase 5 Navigation, Home KPIs & System Health', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(reportsApi, 'fetchReportsSummary').mockResolvedValue({
      success: true,
      data: {
        totals: { totalSalesInPaise: 0, totalOrders: 0, liveOrdersCount: 0, historicalOrdersCount: 0 },
        dailySales: [],
        itemSales: [],
        bestSellingProducts: [],
        peakOrderingHours: [],
        peakHour: null,
        outstandingPayments: { totalOutstandingInPaise: 0, customerCount: 0 },
        lowStockProducts: { count: 0, items: [] },
      },
    });
    vi.spyOn(reportsApi, 'fetchImportBatches').mockResolvedValue({ success: true, data: [] });
    vi.spyOn(reportsApi, 'fetchEvaluationMetrics').mockResolvedValue({
      success: true,
      data: {
        historicalOrdersAvailable: 0,
        timingsMeasured: false,
        labels: {
          manualEntryTimeMeanSeconds: 'Not measured',
          manualEntryTimeMedianSeconds: 'Not measured',
          voiceEntryTimeMeanSeconds: 'Not measured',
          voiceEntryTimeMedianSeconds: 'Not measured',
          timeReductionPercent: 'Not measured',
          correctionRate: 'Not measured',
        },
        note: 'No timing data.',
      },
    });
    vi.spyOn(khataApi, 'fetchCustomers').mockResolvedValue({
      success: true,
      data: [],
      meta: { total: 0 },
    });
    vi.spyOn(khataApi, 'fetchOutstandingKhata').mockResolvedValue({
      success: true,
      data: { totalOutstandingInPaise: 0, customerCount: 0, customers: [] },
    });
    vi.spyOn(productsApi, 'fetchProducts').mockResolvedValue({
      success: true,
      data: [],
      meta: { total: 0, categories: [] },
    });
    vi.spyOn(productsApi, 'fetchLowStockProducts').mockResolvedValue({
      success: true,
      data: [{ id: 1, name: 'Coca-Cola', stockQuantity: 2 }],
      meta: { total: 1 },
    });
    vi.spyOn(productsApi, 'fetchStockMovements').mockResolvedValue({
      success: true,
      data: [],
      meta: { total: 0 },
    });
    vi.spyOn(ordersApi, 'fetchOrders').mockResolvedValue({
      success: true,
      data: [
        {
          id: 5,
          customerDisplayName: 'Abhinav',
          totalAmountInPaise: 10000,
          paymentStatus: 'PAID',
          orderStatus: 'CONFIRMED',
          createdAt: new Date().toISOString(),
          items: [
            {
              id: 1,
              productNameSnapshot: 'Aloo Paratha',
              quantity: 2,
              unitPriceInPaise: 4000,
              subtotalInPaise: 8000,
            },
          ],
        },
      ],
      meta: { total: 1 },
    });
  });

  it('renders 5-section navigation, live Home KPIs, EN/HI toggle, and honest Khata/Reports states', async () => {
    vi.spyOn(healthApi, 'fetchHealthStatus').mockResolvedValue({
      success: true,
      data: {
        status: 'ok',
        service: 'bolokhata-api',
        environment: 'development',
        uptimeSeconds: 12,
        timestamp: '2026-12-17T10:00:00.000Z',
        database: { provider: 'sqlite', status: 'connected' },
        ai: {
          llmModel: 'openai/gpt-oss-20b',
          sttModel: 'whisper-large-v3-turbo',
          groqConfigured: true,
        },
      },
    });

    render(<App />);

    // Desktop nav has all 5 sections
    const desktopNav = screen.getByRole('navigation', { name: /Desktop navigation/i });
    expect(within(desktopNav).getByRole('button', { name: 'Home' })).toBeInTheDocument();
    expect(within(desktopNav).getByRole('button', { name: 'Orders' })).toBeInTheDocument();
    expect(within(desktopNav).getByRole('button', { name: 'Inventory' })).toBeInTheDocument();
    expect(within(desktopNav).getByRole('button', { name: 'Khata' })).toBeInTheDocument();
    expect(within(desktopNav).getByRole('button', { name: 'Reports' })).toBeInTheDocument();

    // Mobile bottom nav also has all 5 sections
    const mobileNav = screen.getByRole('navigation', { name: /Mobile bottom navigation/i });
    expect(within(mobileNav).getAllByRole('button')).toHaveLength(5);

    // Home KPIs show real backend figures
    const summarySection = screen.getByRole('region', { name: /Today summary/i });
    await waitFor(() => {
      expect(within(summarySection).getByText('₹100')).toBeInTheDocument();
    });
    expect(screen.getByText('#5 Abhinav')).toBeInTheDocument();

    // Language toggle switches to Hindi UI labels
    fireEvent.click(screen.getByRole('button', { name: 'हिंदी' }));
    expect(screen.getByText('आज की बिक्री')).toBeInTheDocument();
    expect(screen.getByText('ऑर्डर बोलने के लिए दबाएँ')).toBeInTheDocument();

    // Khata and Reports render live sections in Hindi
    fireEvent.click(within(desktopNav).getByRole('button', { name: 'खाता' }));
    await waitFor(() => {
      expect(screen.getByText('ग्राहक उधार खाता')).toBeInTheDocument();
    });

    fireEvent.click(within(desktopNav).getByRole('button', { name: 'रिपोर्ट' }));
    await waitFor(() => {
      expect(screen.getByText(/बिक्री रिपोर्ट और मूल्यांकन/i)).toBeInTheDocument();
    });
  });

  it('opens System Health modal and shows online status or error alert', async () => {
    vi.spyOn(healthApi, 'fetchHealthStatus').mockRejectedValue(new Error('Network Error'));

    render(<App />);
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /System Health/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
    expect(screen.getByText(/Unable to reach backend service/i)).toBeInTheDocument();
  });
});
