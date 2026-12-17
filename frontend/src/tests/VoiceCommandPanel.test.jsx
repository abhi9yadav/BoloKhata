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

describe('VoiceCommandPanel (Phase 5 Voice Workflow)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('opens editable transcript, previews bill, lets operator select Paid, and confirms with idempotencyKey', async () => {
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
        lang="en"
        products={SAMPLE_PRODUCTS}
        onLoadDraftOrder={vi.fn()}
        onConfirmCreateOrder={confirmSpy}
        onConfirmModifyOrder={vi.fn()}
        onConfirmCancelOrder={vi.fn()}
        onConfirmRestock={vi.fn()}
      />,
    );

    // Reveal editable transcript box as manual fallback
    fireEvent.click(screen.getByRole('button', { name: /Editable transcript/i }));
    fireEvent.change(screen.getByLabelText(/Editable transcript/i), {
      target: { value: 'Abhinav ke liye do aloo parathe aur ek coke' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Preview Order$/i }));

    await waitFor(() => {
      expect(previewSpy).toHaveBeenCalled();
    });

    expect(screen.getByText('Order preview')).toBeInTheDocument();
    expect(screen.getByText('₹100')).toBeInTheDocument();
    expect(confirmSpy).not.toHaveBeenCalled();

    // Select Paid and confirm
    fireEvent.click(screen.getByRole('button', { name: /^Paid$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm Order/i }));

    await waitFor(() => {
      expect(confirmSpy).toHaveBeenCalledWith({
        customerName: 'Abhinav',
        paymentStatus: 'PAID',
        idempotencyKey: expect.any(String),
        items: [
          { productId: 1, quantity: 2 },
          { productId: 2, quantity: 1 },
        ],
      });
    });
  });

  it('shows error recovery with Offline Parse fallback when AI fails', async () => {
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
        lang="en"
        products={SAMPLE_PRODUCTS}
        onLoadDraftOrder={vi.fn()}
        onConfirmCreateOrder={vi.fn()}
        onConfirmModifyOrder={vi.fn()}
        onConfirmCancelOrder={vi.fn()}
        onConfirmRestock={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Editable transcript/i }));
    fireEvent.change(screen.getByLabelText(/Editable transcript/i), {
      target: { value: 'coke kitna bacha hai' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Preview Order$/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Groq AI rate limit reached');
    });

    const offlineButtons = screen.getAllByRole('button', { name: /Offline Parse/i });
    fireEvent.click(offlineButtons[offlineButtons.length - 1]);
    await waitFor(() => {
      expect(screen.getByText(/10 in stock/i)).toBeInTheDocument();
    });
  });

  it('requires clarification for ambiguous items and blocks Confirm Order', async () => {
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
        lang="en"
        products={SAMPLE_PRODUCTS}
        onLoadDraftOrder={vi.fn()}
        onConfirmCreateOrder={vi.fn()}
        onConfirmModifyOrder={vi.fn()}
        onConfirmCancelOrder={vi.fn()}
        onConfirmRestock={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Editable transcript/i }));
    fireEvent.change(screen.getByLabelText(/Editable transcript/i), {
      target: { value: 'ek coke' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Preview Order$/i }));

    await waitFor(() => {
      expect(screen.getByLabelText('Resolve Coke')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Confirm Order/i })).not.toBeInTheDocument();
  });

  it('handles microphone permission denial gracefully and reveals manual transcript fallback', async () => {
    const originalMediaDevices = navigator.mediaDevices;
    const originalMediaRecorder = window.MediaRecorder;

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(
          Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }),
        ),
      },
    });
    window.MediaRecorder = vi.fn();

    try {
      render(
        <VoiceCommandPanel
          lang="en"
          products={SAMPLE_PRODUCTS}
          onLoadDraftOrder={vi.fn()}
          onConfirmCreateOrder={vi.fn()}
          onConfirmModifyOrder={vi.fn()}
          onConfirmCancelOrder={vi.fn()}
          onConfirmRestock={vi.fn()}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: /Tap microphone to speak order/i }));

      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(/Microphone permission denied/i);
      });
      expect(screen.getByLabelText(/Editable transcript/i)).toBeInTheDocument();
    } finally {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: originalMediaDevices,
      });
      window.MediaRecorder = originalMediaRecorder;
    }
  });

  it('supports Phase 10 multi-product restock, voice product creation, and price updates with explicit confirmation', async () => {
    const bulkSpy = vi.fn().mockResolvedValue({});
    const createProdSpy = vi.fn().mockResolvedValue({});
    const updateProdSpy = vi.fn().mockResolvedValue({});

    const previewSpy = vi.spyOn(aiApi, 'executeCommandPreview').mockResolvedValueOnce({
      success: true,
      meta: { parserMode: 'offline_fallback' },
      data: {
        parsedCommand: {
          intent: 'RESTOCK_MULTIPLE_PRODUCTS',
          items: [{ productName: 'Coca-Cola', quantity: 50 }],
        },
        preview: {
          intent: 'RESTOCK_MULTIPLE_PRODUCTS',
          requiresConfirmation: true,
          requiresClarification: false,
          matchedItems: [
            {
              rawProductName: 'coke',
              quantity: 50,
              unitType: 'UNIT',
              status: 'MATCHED',
              product: SAMPLE_PRODUCTS[1],
              candidates: [],
            },
          ],
          restockItems: [
            {
              rawProductName: 'coke',
              status: 'MATCHED',
              product: SAMPLE_PRODUCTS[1],
              previousStock: 10,
              incomingQuantity: 50,
              resultingStock: 60,
              missingPackSize: false,
              nonTracked: false,
            },
          ],
          reason: 'Voice bulk restock',
        },
      },
    });

    render(
      <VoiceCommandPanel
        lang="en"
        context="inventory"
        products={SAMPLE_PRODUCTS}
        onConfirmRestock={vi.fn()}
        onConfirmBulkRestock={bulkSpy}
        onConfirmCreateProduct={createProdSpy}
        onConfirmUpdateProduct={updateProdSpy}
        onConfirmAdjustStock={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Editable transcript/i }));
    fireEvent.change(screen.getByLabelText(/Editable transcript/i), {
      target: { value: 'Aaj 50 coke aaye hain' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Preview Order$/i }));

    await waitFor(() => {
      expect(screen.getByText(/Previous: 10 \+ Incoming: 50 → Resulting: 60/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirm Restock/i }));
    await waitFor(() => {
      expect(bulkSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          items: [{ productId: 2, quantity: 50, reason: 'Voice bulk restock' }],
          idempotencyKey: expect.any(String),
        }),
      );
    });

    // Test editable voice price update preview
    previewSpy.mockResolvedValueOnce({
      success: true,
      meta: { parserMode: 'offline_fallback' },
      data: {
        parsedCommand: {
          intent: 'UPDATE_PRODUCT_PRICE',
          priceInPaise: 3500,
          items: [{ productName: 'Coca-Cola', quantity: 1 }],
        },
        preview: {
          intent: 'UPDATE_PRODUCT_PRICE',
          requiresConfirmation: true,
          requiresClarification: false,
          matchedItems: [],
          priceUpdatePreview: {
            productId: 2,
            productName: 'Coca-Cola',
            unit: 'piece',
            currentPriceInPaise: 2000,
            newPriceInPaise: 3500,
            historicalPricesPreserved: true,
          },
          reason: 'Voice price update',
        },
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Editable transcript/i }));
    fireEvent.change(screen.getByLabelText(/Editable transcript/i), {
      target: { value: 'Coke ka price 35 rupaye kar do' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Preview Order$/i }));

    await waitFor(() => {
      expect(screen.getByLabelText(/New Price/i)).toHaveValue(35);
    });

    fireEvent.change(screen.getByLabelText(/New Price/i), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Price Update/i }));

    await waitFor(() => {
      expect(updateProdSpy).toHaveBeenCalledWith(
        2,
        expect.objectContaining({
          priceInPaise: 4000,
          idempotencyKey: expect.any(String),
        }),
      );
    });
  });
});
