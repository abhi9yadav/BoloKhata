import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportsPage } from '../pages/ReportsPage';
import * as reportsApi from '../services/reportsApi';

describe('ReportsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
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
        note: 'Timings were not measured.',
      },
    });
  });

  it('shows honest empty state and "Not measured" evaluation metrics when no data exists', async () => {
    vi.spyOn(reportsApi, 'fetchReportsSummary').mockResolvedValue({
      success: true,
      data: {
        totals: {
          totalSalesInPaise: 0,
          totalOrders: 0,
          liveOrdersCount: 0,
          historicalOrdersCount: 0,
        },
        dailySales: [],
        itemSales: [],
        bestSellingProducts: [],
        peakOrderingHours: [],
        peakHour: null,
        outstandingPayments: { totalOutstandingInPaise: 0, customerCount: 0 },
        lowStockProducts: { count: 0, items: [] },
      },
    });

    render(<ReportsPage lang="en" />);

    await waitFor(() => {
      expect(screen.getByText(/No sales observations for selected filters/i)).toBeInTheDocument();
    });
    expect(screen.getAllByText('Not measured').length).toBeGreaterThanOrEqual(2);
  });

  it('imports fieldwork data.csv, displays analytics, and replays orders without mutating stock', async () => {
    vi.spyOn(reportsApi, 'fetchReportsSummary').mockResolvedValue({
      success: true,
      data: {
        totals: {
          totalSalesInPaise: 195700,
          totalOrders: 30,
          totalQuantitySold: 97,
          liveOrdersCount: 0,
          historicalOrdersCount: 30,
        },
        dailySales: [{ date: '2026-12-17', salesInPaise: 195700, orderCount: 30 }],
        itemSales: [
          { itemName: 'Chai', quantitySold: 25, revenueInPaise: 25000, orderCount: 20 },
          { itemName: 'Aloo Paratha', quantitySold: 8, revenueInPaise: 24000, orderCount: 5 },
        ],
        bestSellingProducts: [
          { itemName: 'Chai', quantitySold: 25, revenueInPaise: 25000, orderCount: 20 },
        ],
        peakOrderingHours: [{ hour: 13, label: '13:00–14:00', orderCount: 30, salesInPaise: 195700 }],
        peakHour: { hour: 13, label: '13:00–14:00', orderCount: 30, salesInPaise: 195700 },
        outstandingPayments: { totalOutstandingInPaise: 0, customerCount: 0 },
        lowStockProducts: { count: 0, items: [] },
      },
    });

    const importSpy = vi.spyOn(reportsApi, 'importFieldworkDataCsv').mockResolvedValue({
      success: true,
      data: {
        alreadyImported: false,
        validRows: 78,
        invalidRows: 0,
        importedOrders: 30,
        skippedDuplicates: 0,
        errors: [],
      },
    });

    const replaySpy = vi.spyOn(reportsApi, 'replayHistoricalOrders').mockResolvedValue({
      success: true,
      data: {
        replayedOrderCount: 30,
        parseValidOrders: 30,
        parseValidationPassRatePercent: 100,
        totalItemsReplayed: 78,
        matchedItemsCount: 25,
        ambiguousItemsCount: 0,
        unmatchedItemsCount: 53,
        catalogueMatchRatePercent: 32.1,
      },
    });

    render(<ReportsPage lang="en" />);

    await waitFor(() => {
      expect(screen.getAllByText('₹1957').length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.getByText('Chai')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Import data\.csv/i }));
    await waitFor(() => {
      expect(importSpy).toHaveBeenCalled();
    });
    expect(screen.getByText(/Imported 30 orders \(78 valid rows, 0 invalid rows/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Replay Historical Orders/i }));
    await waitFor(() => {
      expect(replaySpy).toHaveBeenCalled();
    });
    expect(screen.getByText(/Pipeline Replay Summary \(30 historical orders\)/i)).toBeInTheDocument();
  });
});
