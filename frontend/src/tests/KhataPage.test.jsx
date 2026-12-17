import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KhataPage } from '../pages/KhataPage';
import * as khataApi from '../services/khataApi';

const SAMPLE_CUSTOMERS = [
  {
    id: 1,
    name: 'Abhinav',
    identifier: 'Hostel 1',
    phone: '9000000001',
    totalCreditInPaise: 10000,
    totalPaidInPaise: 0,
    outstandingBalanceInPaise: 10000,
    unpaidOrderCount: 2,
  },
  {
    id: 2,
    name: 'Abhinav',
    identifier: 'Hostel 3',
    phone: '9000000002',
    totalCreditInPaise: 4000,
    totalPaidInPaise: 4000,
    outstandingBalanceInPaise: 0,
    unpaidOrderCount: 0,
  },
];

describe('KhataPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(khataApi, 'fetchOutstandingKhata').mockResolvedValue({
      success: true,
      data: { totalOutstandingInPaise: 10000, customerCount: 1, customers: [SAMPLE_CUSTOMERS[0]] },
    });
    vi.spyOn(khataApi, 'fetchCustomers').mockResolvedValue({
      success: true,
      data: SAMPLE_CUSTOMERS,
      meta: { total: 2 },
    });
  });

  it('displays same-name customers distinctly, validates overpayment, and records partial payment', async () => {
    const paySpy = vi.spyOn(khataApi, 'recordCustomerPayment').mockResolvedValue({
      success: true,
      data: {
        payment: { id: 9, amountInPaise: 5000, paymentMethod: 'UPI' },
        balance: { customerName: 'Abhinav', outstandingBalanceInPaise: 5000 },
      },
    });

    render(<KhataPage lang="en" />);

    await waitFor(() => {
      expect(screen.getByText('Hostel 1')).toBeInTheDocument();
    });
    expect(screen.getByText('Hostel 3')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Record Payment/i }));
    const dialog = screen.getByRole('dialog');

    // Attempt overpayment -> blocked on client before hitting backend
    fireEvent.change(within(dialog).getByLabelText(/Payment Amount/i), {
      target: { value: '150' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Confirm Payment/i }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/cannot exceed outstanding/i);
    expect(paySpy).not.toHaveBeenCalled();

    // Valid partial payment of ₹50 via UPI
    fireEvent.change(within(dialog).getByLabelText(/Payment Amount/i), {
      target: { value: '50' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Payment Method/i), {
      target: { value: 'UPI' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Confirm Payment/i }));

    await waitFor(() => {
      expect(paySpy).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          amountInPaise: 5000,
          paymentMethod: 'UPI',
          idempotencyKey: expect.any(String),
        }),
      );
    });
  });

  it('opens customer ledger transaction history with FIFO allocations', async () => {
    vi.spyOn(khataApi, 'fetchCustomerLedger').mockResolvedValue({
      success: true,
      data: {
        customer: SAMPLE_CUSTOMERS[0],
        balance: {
          customerId: 1,
          customerName: 'Abhinav',
          totalCreditInPaise: 10000,
          totalPaidInPaise: 4000,
          outstandingBalanceInPaise: 6000,
          unpaidOrderCount: 1,
        },
        ledgerEntries: [
          {
            entryId: 'payment-1',
            type: 'PAYMENT',
            paymentId: 1,
            paymentMethod: 'CASH',
            amountInPaise: 4000,
            balanceDeltaInPaise: -4000,
            runningBalanceInPaise: 6000,
            timestamp: '2026-12-17T10:00:00.000Z',
            allocations: [{ orderId: 11, allocatedAmountInPaise: 4000 }],
          },
          {
            entryId: 'order-11',
            type: 'CREDIT_ORDER',
            orderId: 11,
            amountInPaise: 10000,
            balanceDeltaInPaise: 10000,
            runningBalanceInPaise: 10000,
            timestamp: '2026-12-17T09:00:00.000Z',
            items: [{ productName: 'Aloo Paratha', quantity: 2, subtotalInPaise: 8000 }],
          },
        ],
      },
    });

    render(<KhataPage lang="en" />);

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /View Ledger/i })).toHaveLength(2);
    });

    fireEvent.click(screen.getAllByRole('button', { name: /View Ledger/i })[0]);

    await waitFor(() => {
      expect(screen.getByText('Transaction History')).toBeInTheDocument();
    });
    expect(screen.getByText(/Allocated: Order #11 \(₹40\)/i)).toBeInTheDocument();
    expect(screen.getByText('Bal: ₹60')).toBeInTheDocument();
  });
});
