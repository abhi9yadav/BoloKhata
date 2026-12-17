import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceCommandPanel } from '../components/VoiceCommandPanel';
import * as aiApi from '../services/aiApi';

const SAMPLE_PRODUCTS = [
  {
    id: 1,
    name: 'Aloo Paratha',
    category: 'Meals',
    aliases: ['आलू पराठा'],
    priceInPaise: 4000,
    stockQuantity: 0,
    trackInventory: false,
  },
  {
    id: 2,
    name: 'Coca-Cola',
    category: 'Beverages',
    aliases: ['Coke', 'कोक'],
    priceInPaise: 2000,
    stockQuantity: 10,
    trackInventory: true,
  },
];

describe('VoiceCommandPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('parses editable Hinglish transcript, previews bill, and confirms order only after user click', async () => {
    const previewSpy = vi.spyOn(aiApi, 'executeCommandPreview').mockResolvedValue({
      success: true,
      meta: { parserMode: 'offline_fallback' },
      data: {
        parsedCommand: {
          intent: 'CREATE_ORDER',
          customerName: 'Abhinav',
          items: [
            { productName: 'Aloo Paratha', quantity: 2 },
            { productName: 'Coke', quantity: 1 },
          ],
        },
        preview: {
          intent: 'CREATE_ORDER',
          requiresConfirmation: true,
          requiresClarification: false,
          customerName: 'Abhinav',
          paymentStatus: 'UNPAID',
          matchedItems: [
            {
              rawProductName: 'Aloo Paratha',
              quantity: 2,
              status: 'MATCHED',
              product: SAMPLE_PRODUCTS[0],
              candidates: [],
            },
            {
              rawProductName: 'Coke',
              quantity: 1,
              status: 'MATCHED',
              product: SAMPLE_PRODUCTS[1],
              candidates: [],
            },
          ],
          billPreview: {
            items: [
              { productId: 1, productName: 'Aloo Paratha', quantity: 2, subtotalInPaise: 8000 },
              { productId: 2, productName: 'Coca-Cola', quantity: 1, subtotalInPaise: 2000 },
            ],
            totalAmountInPaise: 10000,
          },
        },
      },
    });

    const confirmSpy = vi.fn().mockResolvedValue({});
    render(
      <VoiceCommandPanel
        products={SAMPLE_PRODUCTS}
        onLoadDraftOrder={vi.fn()}
        onConfirmCreateOrder={confirmSpy}
        onConfirmModifyOrder={vi.fn()}
        onConfirmCancelOrder={vi.fn()}
        onConfirmRestock={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Editable Transcript/i), {
      target: { value: 'Abhinav ke liye do aloo parathe aur ek coke' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Parse Command$/i }));

    await waitFor(() => {
      expect(previewSpy).toHaveBeenCalledWith({
        transcript: 'Abhinav ke liye do aloo parathe aur ek coke',
        parsedCommand: undefined,
        mode: 'auto',
      });
    });

    expect(screen.getByText('CREATE_ORDER')).toBeInTheDocument();
    expect(screen.getByText('₹100')).toBeInTheDocument();
    expect(confirmSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Confirm & Place Order/i }));
    await waitFor(() => {
      expect(confirmSpy).toHaveBeenCalledWith({
        customerName: 'Abhinav',
        paymentStatus: 'UNPAID',
        items: [
          { productId: 1, quantity: 2 },
          { productId: 2, quantity: 1 },
        ],
      });
    });
  });

  it('shows error recovery with Retry AI and Use Offline Parser when API fails', async () => {
    vi.spyOn(aiApi, 'executeCommandPreview')
      .mockRejectedValueOnce(new Error('Groq AI rate limit reached'))
      .mockResolvedValueOnce({
        success: true,
        meta: { parserMode: 'offline_fallback' },
        data: {
          parsedCommand: {
            intent: 'CHECK_STOCK',
            items: [{ productName: 'Coke', quantity: 1 }],
          },
          preview: {
            intent: 'CHECK_STOCK',
            requiresConfirmation: false,
            requiresClarification: false,
            matchedItems: [
              {
                rawProductName: 'Coke',
                quantity: 1,
                status: 'MATCHED',
                product: SAMPLE_PRODUCTS[1],
                candidates: [],
              },
            ],
          },
        },
      });

    render(
      <VoiceCommandPanel
        products={SAMPLE_PRODUCTS}
        onLoadDraftOrder={vi.fn()}
        onConfirmCreateOrder={vi.fn()}
        onConfirmModifyOrder={vi.fn()}
        onConfirmCancelOrder={vi.fn()}
        onConfirmRestock={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Editable Transcript/i), {
      target: { value: 'coke kitna bacha hai' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Parse Command$/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Groq AI rate limit reached');
    });

    fireEvent.click(screen.getByRole('button', { name: /Use Offline Parser/i }));
    await waitFor(() => {
      expect(screen.getByText('10 in stock')).toBeInTheDocument();
    });
  });

  it('prompts operator to clarify ambiguous items rather than confirming automatically', async () => {
    vi.spyOn(aiApi, 'executeCommandPreview').mockResolvedValue({
      success: true,
      meta: { parserMode: 'offline_fallback' },
      data: {
        parsedCommand: {
          intent: 'CREATE_ORDER',
          items: [{ productName: 'Coke', quantity: 1 }],
        },
        preview: {
          intent: 'CREATE_ORDER',
          requiresConfirmation: false,
          requiresClarification: true,
          clarificationReason: 'Some items are unknown or ambiguous and need operator selection.',
          matchedItems: [
            {
              rawProductName: 'Coke',
              quantity: 1,
              status: 'AMBIGUOUS',
              product: null,
              candidates: [SAMPLE_PRODUCTS[1]],
            },
          ],
          billPreview: null,
        },
      },
    });

    render(
      <VoiceCommandPanel
        products={SAMPLE_PRODUCTS}
        onLoadDraftOrder={vi.fn()}
        onConfirmCreateOrder={vi.fn()}
        onConfirmModifyOrder={vi.fn()}
        onConfirmCancelOrder={vi.fn()}
        onConfirmRestock={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Editable Transcript/i), {
      target: { value: 'ek coke' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Parse Command$/i }));

    await waitFor(() => {
      expect(screen.getByLabelText('Resolve Coke')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Confirm & Place Order/i })).not.toBeInTheDocument();
  });
});
