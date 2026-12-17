import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Mic,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { UI_LABELS } from '../i18n/labels';
import { executeCommandPreview, transcribeAudio } from '../services/aiApi';
import { formatPaiseToRupees } from '../utils/currency';

const MAX_RECORDING_SECONDS = 60;

function generateDraftKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `voice-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function pickSupportedAudioMimeType() {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  return candidates.find((type) => window.MediaRecorder.isTypeSupported?.(type)) || '';
}

function formatTimer(seconds) {
  const mins = String(Math.floor(seconds / 60)).padStart(2, '0');
  const secs = String(seconds % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export function VoiceCommandPanel({
  lang = 'en',
  context = 'home',
  products = [],
  onLoadDraftOrder,
  onConfirmCreateOrder,
  onConfirmModifyOrder,
  onConfirmCancelOrder,
  onConfirmRestock,
  onConfirmBulkRestock,
  onConfirmCreateProduct,
  onConfirmUpdateProduct,
  onConfirmAdjustStock,
  onConfirmRecordPayment,
}) {
  const t = UI_LABELS[lang]?.voice || UI_LABELS.en.voice;

  const [recording, setRecording] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [executing, setExecuting] = useState(false);

  const [transcript, setTranscript] = useState('');
  const [showTranscriptEditor, setShowTranscriptEditor] = useState(false);
  const [lastAudioBlob, setLastAudioBlob] = useState(null);
  const [lastAudioDuration, setLastAudioDuration] = useState(null);
  const [error, setError] = useState('');
  const [resultData, setResultData] = useState(null);
  const [parserMeta, setParserMeta] = useState(null);
  const [paymentStatus, setPaymentStatus] = useState('UNPAID');
  const [editingCustomer, setEditingCustomer] = useState(false);
  const [customerDraft, setCustomerDraft] = useState('');
  const [createDraft, setCreateDraft] = useState(null);
  const [priceDraftRupees, setPriceDraftRupees] = useState('');
  const [stockTargetDraft, setStockTargetDraft] = useState('');
  const [packSizeDrafts, setPackSizeDrafts] = useState({});

  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const startTimeRef = useRef(0);
  const idempotencyKeyRef = useRef(generateDraftKey());

  const cleanupMedia = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => () => cleanupMedia(), []);

  useEffect(() => {
    const pv = resultData?.preview;
    if (!pv) {
      setCreateDraft(null);
      setPriceDraftRupees('');
      setStockTargetDraft('');
      setPackSizeDrafts({});
      return;
    }
    if (pv.intent === 'CREATE_PRODUCT' && pv.draftProduct) {
      setCreateDraft({
        name: pv.draftProduct.name || '',
        category: pv.draftProduct.category || 'Packaged Snacks',
        priceRupees:
          pv.draftProduct.priceInPaise !== null && pv.draftProduct.priceInPaise !== undefined
            ? String(pv.draftProduct.priceInPaise / 100)
            : '',
        stockQuantity: String(pv.draftProduct.stockQuantity ?? 0),
        lowStockThreshold: String(pv.draftProduct.lowStockThreshold ?? 5),
        trackInventory: pv.draftProduct.trackInventory ?? true,
        unit: pv.draftProduct.unit || 'piece',
        unitsPerPack: pv.draftProduct.unitsPerPack ? String(pv.draftProduct.unitsPerPack) : '',
        aliasesText: (pv.draftProduct.aliases || []).join(', '),
      });
    } else {
      setCreateDraft(null);
    }

    if (pv.intent === 'UPDATE_PRODUCT_PRICE' && pv.priceUpdatePreview) {
      setPriceDraftRupees(
        pv.priceUpdatePreview.newPriceInPaise !== null &&
          pv.priceUpdatePreview.newPriceInPaise !== undefined
          ? String(pv.priceUpdatePreview.newPriceInPaise / 100)
          : '',
      );
    } else {
      setPriceDraftRupees('');
    }

    if (pv.intent === 'ADJUST_STOCK' && pv.stockAdjustmentPreview) {
      setStockTargetDraft(String(pv.stockAdjustmentPreview.newStock ?? 0));
    } else if (pv.intent === 'REMOVE_DAMAGED_STOCK' && pv.stockAdjustmentPreview) {
      setStockTargetDraft(String(pv.stockAdjustmentPreview.damagedQuantity ?? 1));
    } else {
      setStockTargetDraft('');
    }
    setPackSizeDrafts({});
  }, [resultData]);

  function handleSpeakHindi(text) {
    if (!text || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'hi-IN';
      window.speechSynthesis.speak(utterance);
    } catch {
      // Optional TTS fallback when speechSynthesis is restricted
    }
  }

  function handleClearPreview() {
    setResultData(null);
    setError('');
    idempotencyKeyRef.current = generateDraftKey();
  }

  async function runPreview({ nextTranscript, parsedCommand, mode = 'auto', resetKey = false }) {
    if (resetKey) {
      idempotencyKeyRef.current = generateDraftKey();
    }
    setParsing(true);
    setError('');
    try {
      const response = await executeCommandPreview({
        transcript: parsedCommand ? undefined : nextTranscript,
        parsedCommand,
        mode,
      });
      setResultData(response.data);
      setParserMeta(response.meta || null);
      setPaymentStatus(
        response.data?.preview?.paymentStatus ||
          response.data?.parsedCommand?.paymentStatus ||
          'UNPAID',
      );
      setCustomerDraft(response.data?.parsedCommand?.customerName || '');
      setEditingCustomer(false);
    } catch (err) {
      const message =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Could not understand command. Try offline parse or manual order.';
      setError(message);
    } finally {
      setParsing(false);
    }
  }

  async function runTranscription(blob, duration) {
    setTranscribing(true);
    setError('');
    try {
      const sttRes = await transcribeAudio(blob, duration);
      const text = sttRes.data?.transcript || '';
      setTranscript(text);
      setShowTranscriptEditor(true);
      if (text) {
        await runPreview({ nextTranscript: text, mode: 'auto', resetKey: true });
      }
    } catch (err) {
      setShowTranscriptEditor(true);
      const message =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Voice transcription failed. You can type the order below.';
      setError(message);
    } finally {
      setTranscribing(false);
    }
  }

  async function handleStartRecording() {
    setError('');
    setResultData(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof window.MediaRecorder === 'undefined'
    ) {
      setShowTranscriptEditor(true);
      setError('Microphone recording is not supported on this device. Type your order below.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const mimeType = pickSupportedAudioMimeType();
      const recorder = mimeType
        ? new window.MediaRecorder(stream, { mimeType })
        : new window.MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      startTimeRef.current = Date.now();
      setElapsedSeconds(0);
      setRecording(true);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const duration = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
        const blobType = recorder.mimeType || mimeType || 'audio/webm';
        const audioBlob = new Blob(chunksRef.current, { type: blobType });
        cleanupMedia();
        setRecording(false);
        setLastAudioBlob(audioBlob);
        setLastAudioDuration(duration);

        if (audioBlob.size === 0) {
          setShowTranscriptEditor(true);
          setError('No audio was captured. Please retry or type your order below.');
          return;
        }
        await runTranscription(audioBlob, duration);
      };

      recorder.start();

      timerRef.current = setInterval(() => {
        const secs = Math.floor((Date.now() - startTimeRef.current) / 1000);
        setElapsedSeconds(secs);
        if (secs >= MAX_RECORDING_SECONDS) {
          handleStopRecording();
        }
      }, 500);
    } catch (err) {
      cleanupMedia();
      setRecording(false);
      setShowTranscriptEditor(true);
      setError(
        err?.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow mic access or type the order below.'
          : err?.message || 'Could not access microphone.',
      );
    }
  }

  function handleStopRecording() {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
  }

  async function handleUpdateParsedCommand(updatedCommand) {
    idempotencyKeyRef.current = generateDraftKey();
    await runPreview({ parsedCommand: updatedCommand });
  }

  async function handleResolveProduct(itemIndex, selectedProductId) {
    if (!resultData?.parsedCommand) return;
    const selectedProduct = products.find((p) => p.id === Number(selectedProductId));
    if (!selectedProduct) return;

    await handleUpdateParsedCommand({
      ...resultData.parsedCommand,
      items: resultData.parsedCommand.items.map((item, idx) =>
        idx === itemIndex ? { ...item, productName: selectedProduct.name } : item,
      ),
    });
  }

  async function handleAdjustItemQuantity(itemIndex, delta) {
    if (!resultData?.parsedCommand) return;
    const nextItems = resultData.parsedCommand.items
      .map((item, idx) =>
        idx === itemIndex ? { ...item, quantity: item.quantity + delta } : item,
      )
      .filter((item) => item.quantity > 0);

    await handleUpdateParsedCommand({
      ...resultData.parsedCommand,
      items: nextItems,
    });
  }

  async function handleRemoveItem(itemIndex) {
    if (!resultData?.parsedCommand) return;
    await handleUpdateParsedCommand({
      ...resultData.parsedCommand,
      items: resultData.parsedCommand.items.filter((_, idx) => idx !== itemIndex),
    });
  }

  function handleSaveCustomerName() {
    if (!resultData?.parsedCommand) return;
    const trimmed = customerDraft.trim() || null;
    setResultData((prev) =>
      prev
        ? {
            ...prev,
            parsedCommand: { ...prev.parsedCommand, customerName: trimmed },
            preview: { ...prev.preview, customerName: trimmed },
          }
        : prev,
    );
    setEditingCustomer(false);
  }

  async function handleConfirmExecution() {
    if (!resultData?.preview || executing) return;
    const { preview } = resultData;
    setExecuting(true);
    setError('');

    try {
      if (preview.intent === 'CREATE_ORDER') {
        await onConfirmCreateOrder({
          customerName: preview.customerName || undefined,
          paymentStatus,
          idempotencyKey: idempotencyKeyRef.current,
          items: preview.billPreview.items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
          })),
        });
      } else if (preview.intent === 'MODIFY_ORDER' && preview.targetOrder) {
        await onConfirmModifyOrder(preview.targetOrder.id, {
          items: preview.proposedItems.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
          })),
        });
      } else if (preview.intent === 'CANCEL_ORDER' && preview.targetOrder) {
        await onConfirmCancelOrder(preview.targetOrder.id);
      } else if (
        (preview.intent === 'RESTOCK_PRODUCT' || preview.intent === 'RESTOCK_MULTIPLE_PRODUCTS') &&
        Array.isArray(preview.restockItems)
      ) {
        const preparedItems = [];
        for (let i = 0; i < preview.restockItems.length; i += 1) {
          const rItem = preview.restockItems[i];
          if (rItem.status !== 'MATCHED' || !rItem.product) continue;

          let incomingQty = rItem.incomingQuantity;
          if (rItem.missingPackSize) {
            const customPackSize = Number(packSizeDrafts[i]);
            if (!Number.isInteger(customPackSize) || customPackSize <= 0) {
              throw new Error(
                `Enter valid units per ${rItem.packUnitLabel || 'pack'} for ${rItem.product.name}.`,
              );
            }
            if (onConfirmUpdateProduct) {
              await onConfirmUpdateProduct(rItem.product.id, {
                unitsPerPack: customPackSize,
              });
            }
            incomingQty = rItem.inputQuantity * customPackSize;
          }

          if (!Number.isInteger(incomingQty) || incomingQty <= 0) {
            throw new Error(`Invalid restock quantity for ${rItem.product.name}.`);
          }

          preparedItems.push({
            productId: rItem.product.id,
            quantity: incomingQty,
            reason: preview.reason || 'Voice restock',
          });
        }

        if (preparedItems.length === 0) {
          throw new Error('No valid tracked products selected for restocking.');
        }

        if (onConfirmBulkRestock && (preview.intent === 'RESTOCK_MULTIPLE_PRODUCTS' || preparedItems.length > 1)) {
          await onConfirmBulkRestock({
            items: preparedItems,
            idempotencyKey: idempotencyKeyRef.current,
          });
        } else if (preparedItems.length === 1 && onConfirmRestock) {
          await onConfirmRestock(preparedItems[0].productId, {
            quantity: preparedItems[0].quantity,
            reason: preparedItems[0].reason,
            idempotencyKey: idempotencyKeyRef.current,
          });
        } else if (onConfirmBulkRestock) {
          await onConfirmBulkRestock({
            items: preparedItems,
            idempotencyKey: idempotencyKeyRef.current,
          });
        }
      } else if (preview.intent === 'CREATE_PRODUCT' && createDraft && onConfirmCreateProduct) {
        const parsedRupees = Number(createDraft.priceRupees);
        if (!createDraft.name.trim()) {
          throw new Error('Product name is required.');
        }
        if (createDraft.priceRupees === '' || Number.isNaN(parsedRupees) || parsedRupees < 0) {
          throw new Error('Enter a valid non-negative selling price in rupees.');
        }
        const parsedStock = Number(createDraft.stockQuantity || 0);
        if (!Number.isInteger(parsedStock) || parsedStock < 0) {
          throw new Error('Initial stock must be a non-negative integer.');
        }
        const parsedPack = createDraft.unitsPerPack ? Number(createDraft.unitsPerPack) : null;
        await onConfirmCreateProduct({
          name: createDraft.name.trim(),
          category: createDraft.category.trim() || 'Other',
          priceInPaise: Math.round(parsedRupees * 100),
          stockQuantity: createDraft.trackInventory ? parsedStock : 0,
          lowStockThreshold: Number(createDraft.lowStockThreshold || 5),
          trackInventory: Boolean(createDraft.trackInventory),
          unit: createDraft.unit.trim() || 'piece',
          unitsPerPack: parsedPack,
          aliases: createDraft.aliasesText
            .split(',')
            .map((a) => a.trim())
            .filter(Boolean),
          idempotencyKey: idempotencyKeyRef.current,
        });
      } else if (
        preview.intent === 'UPDATE_PRODUCT_PRICE' &&
        preview.priceUpdatePreview &&
        onConfirmUpdateProduct
      ) {
        const parsedRupees = Number(priceDraftRupees);
        if (priceDraftRupees === '' || Number.isNaN(parsedRupees) || parsedRupees < 0) {
          throw new Error('Enter a valid non-negative selling price.');
        }
        await onConfirmUpdateProduct(preview.priceUpdatePreview.productId, {
          priceInPaise: Math.round(parsedRupees * 100),
          priceChangeReason: preview.reason || 'Voice price update',
          idempotencyKey: idempotencyKeyRef.current,
        });
      } else if (
        preview.intent === 'ADJUST_STOCK' &&
        preview.stockAdjustmentPreview &&
        onConfirmAdjustStock
      ) {
        const targetQty = Number(stockTargetDraft);
        if (!Number.isInteger(targetQty) || targetQty < 0) {
          throw new Error('Stock quantity must be a non-negative whole number.');
        }
        await onConfirmAdjustStock({
          productId: preview.stockAdjustmentPreview.productId,
          mode: 'SET_ABSOLUTE',
          quantity: targetQty,
          reason: preview.reason || 'Voice stock adjustment',
          idempotencyKey: idempotencyKeyRef.current,
        });
      } else if (
        preview.intent === 'REMOVE_DAMAGED_STOCK' &&
        preview.stockAdjustmentPreview &&
        onConfirmAdjustStock
      ) {
        const damagedQty = Number(stockTargetDraft);
        if (!Number.isInteger(damagedQty) || damagedQty <= 0) {
          throw new Error('Damaged stock quantity must be a positive whole number.');
        }
        await onConfirmAdjustStock({
          productId: preview.stockAdjustmentPreview.productId,
          mode: 'REMOVE_DAMAGED',
          quantity: damagedQty,
          reason: preview.reason || 'Damaged stock deduction',
          idempotencyKey: idempotencyKeyRef.current,
        });
      } else if (preview.intent === 'RECORD_PAYMENT' && preview.customer) {
        await onConfirmRecordPayment(preview.customer.id, {
          amountInPaise: preview.amountInPaise,
          paymentMethod: preview.paymentMethod || 'CASH',
          idempotencyKey: idempotencyKeyRef.current,
          notes: 'Recorded via voice command',
        });
      }

      setTranscript('');
      setResultData(null);
      setLastAudioBlob(null);
      setShowTranscriptEditor(false);
      idempotencyKeyRef.current = generateDraftKey();
    } catch (err) {
      setError(
        err?.response?.data?.error?.message || err?.message || 'Failed to save confirmed action.',
      );
    } finally {
      setExecuting(false);
    }
  }

  const preview = resultData?.preview;
  const parsedCommand = resultData?.parsedCommand;
  const busy = recording || transcribing || parsing || executing;

  return (
    <section className="space-y-4">
      {/* Central Microphone Card */}
      <div className="rounded-2xl border border-stone-200 bg-white px-5 py-7 text-center shadow-xs">
        <div className="flex flex-col items-center">
          {recording ? (
            <button
              type="button"
              onClick={handleStopRecording}
              aria-label={t.stopRecording}
              className="flex h-22 w-22 items-center justify-center rounded-full bg-red-600 text-white ring-8 ring-red-100 transition hover:bg-red-700"
            >
              <Square className="h-8 w-8 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              disabled={transcribing || parsing || executing}
              onClick={handleStartRecording}
              aria-label={t.tapToSpeak}
              className="flex h-22 w-22 items-center justify-center rounded-full bg-emerald-700 text-white ring-8 ring-emerald-50 transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Mic className="h-9 w-9" />
            </button>
          )}

          {recording ? (
            <div role="status" className="mt-4 space-y-1">
              <p className="text-base font-semibold text-red-700">
                {t.recording} — {formatTimer(elapsedSeconds)} / 01:00
              </p>
              <button
                type="button"
                onClick={handleStopRecording}
                className="mt-1 inline-flex min-h-10 items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
              >
                <Square className="h-4 w-4 fill-current" />
                {t.stopRecording}
              </button>
            </div>
          ) : (
            <div className="mt-4 space-y-1">
              <p className="text-lg font-semibold text-stone-900">
                {context === 'inventory'
                  ? lang === 'hi'
                    ? 'स्टॉक या नया प्रोडक्ट बोलें'
                    : 'Tap to speak inventory command'
                  : t.tapToSpeak}
              </p>
              <p className="text-sm text-stone-500">
                {context === 'inventory'
                  ? 'e.g. "50 coke aur 20 kurkure aaye hain" • "Coke ka price 40 kar do" • "Naya product Amul Lassi 20 rupaye 30 piece"'
                  : t.examplePrompt}
              </p>
            </div>
          )}

          {!recording && (
            <button
              type="button"
              onClick={() => setShowTranscriptEditor((prev) => !prev)}
              className="mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-3.5 py-2 text-xs font-medium text-stone-700 hover:bg-stone-100"
            >
              <Pencil className="h-3.5 w-3.5" />
              {showTranscriptEditor ? t.clear : t.editableTranscript}
            </button>
          )}
        </div>

        {(showTranscriptEditor || transcript) && (
          <div className="mt-5 border-t border-stone-100 pt-4 text-left">
            <label
              htmlFor="voice-transcript-input"
              className="block text-xs font-medium text-stone-600"
            >
              {t.editableTranscript}
            </label>
            <textarea
              id="voice-transcript-input"
              rows={2}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder={t.transcriptPlaceholder}
              className="mt-1.5 w-full rounded-xl border border-stone-300 bg-[#FAF8F4] px-3.5 py-2.5 text-base text-stone-900 focus:border-emerald-700 focus:bg-white focus:ring-1 focus:ring-emerald-700 focus:outline-none"
            />

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy || !transcript.trim()}
                onClick={() => runPreview({ nextTranscript: transcript, mode: 'auto', resetKey: true })}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t.parseButton}
              </button>

              <button
                type="button"
                disabled={busy || !transcript.trim()}
                onClick={() =>
                  runPreview({ nextTranscript: transcript, mode: 'offline', resetKey: true })
                }
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t.offlineButton}
              </button>

              {lastAudioBlob && !recording && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runTranscription(lastAudioBlob, lastAudioDuration)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                >
                  <RefreshCw className="h-4 w-4" />
                  {t.retryAudio}
                </button>
              )}

              {(transcript || resultData || error) && (
                <button
                  type="button"
                  disabled={recording}
                  onClick={() => {
                    setTranscript('');
                    setResultData(null);
                    setError('');
                    setLastAudioBlob(null);
                  }}
                  className="ml-auto px-2 py-2 text-sm font-medium text-stone-500 hover:text-stone-800"
                >
                  {t.clear}
                </button>
              )}
            </div>
          </div>
        )}

        {(transcribing || parsing) && (
          <div
            role="status"
            className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900"
          >
            <Loader2 className="h-4 w-4 animate-spin text-emerald-700" />
            <span>{transcribing ? t.transcribing : t.extracting}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-left text-sm text-red-800"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
            {transcript.trim() && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => runPreview({ nextTranscript: transcript, mode: 'auto', resetKey: true })}
                  className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100"
                >
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() =>
                    runPreview({ nextTranscript: transcript, mode: 'offline', resetKey: true })
                  }
                  className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
                >
                  {t.offlineButton}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Extracted Order / Command Preview Card */}
      {preview && parsedCommand && (
        <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between gap-3 border-b border-stone-100 pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-semibold text-stone-900">{t.orderPreview}</h3>
                <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-semibold text-stone-700">
                  {preview.intent}
                </span>
                {parserMeta?.parserMode && (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                    {parserMeta.parserMode === 'groq_llm' ? 'Groq AI' : 'Offline'}
                  </span>
                )}
                {preview.spokenResponseHi &&
                  typeof window !== 'undefined' &&
                  'speechSynthesis' in window && (
                    <button
                      type="button"
                      onClick={() => handleSpeakHindi(preview.spokenResponseHi)}
                      aria-label="Speak response in Hindi"
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      बोलकर सुनें
                    </button>
                  )}
              </div>

              {preview.spokenResponseHi && (
                <p className="mt-1.5 text-sm font-medium text-emerald-800">
                  {preview.spokenResponseHi}
                </p>
              )}

              {editingCustomer ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    aria-label={t.customer}
                    value={customerDraft}
                    onChange={(e) => setCustomerDraft(e.target.value)}
                    placeholder={t.walkIn}
                    className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm text-stone-900 focus:border-emerald-700 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveCustomerName}
                    className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Save
                  </button>
                </div>
              ) : (
                <p className="mt-1 text-sm text-stone-600">
                  {t.customer}:{' '}
                  <span className="font-medium text-stone-900">
                    {parsedCommand.customerName || t.walkIn}
                  </span>
                </p>
              )}
            </div>

            {(preview.intent === 'CREATE_ORDER' ||
              preview.intent === 'CREATE_PRODUCT' ||
              preview.intent === 'RESTOCK_PRODUCT' ||
              preview.intent === 'RESTOCK_MULTIPLE_PRODUCTS' ||
              preview.intent === 'UPDATE_PRODUCT_PRICE' ||
              preview.intent === 'ADJUST_STOCK' ||
              preview.intent === 'REMOVE_DAMAGED_STOCK') && (
              <div className="flex items-center gap-1">
                {preview.intent === 'CREATE_ORDER' && (
                  <button
                    type="button"
                    aria-label="Edit customer name"
                    onClick={() => setEditingCustomer((prev) => !prev)}
                    className="rounded-lg p-2 text-stone-500 hover:bg-stone-100 hover:text-stone-800"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Cancel preview"
                  onClick={handleClearPreview}
                  className="rounded-lg p-2 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>

          {preview.clarificationReason && (
            <div
              role="status"
              className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-950"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>{preview.clarificationReason}</span>
            </div>
          )}

          {Array.isArray(preview.matchedItems) && preview.matchedItems.length > 0 && (
            <div className="mt-3 divide-y divide-stone-100">
              {preview.matchedItems.map((item, idx) => {
                const billLine = preview.billPreview?.items?.find(
                  (line) => line.productId === item.product?.id,
                );
                return (
                  <div
                    key={`${item.rawProductName}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-base"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-stone-900">
                        {item.quantity} {item.unitType === 'PACK' ? item.packUnitLabel || 'pack' : '×'}{' '}
                        {item.product ? item.product.name : item.rawProductName}
                      </div>
                      {item.product && (
                        <div className="text-xs text-stone-500">
                          {formatPaiseToRupees(item.product.priceInPaise)} / {item.product.unit || 'piece'}
                          {preview.intent === 'CHECK_STOCK' &&
                            (item.product.trackInventory
                              ? ` • ${item.product.stockQuantity} in stock`
                              : ' • Freshly prepared')}
                          {(preview.intent === 'RESTOCK_PRODUCT' ||
                            preview.intent === 'RESTOCK_MULTIPLE_PRODUCTS') &&
                            (() => {
                              const rItem = preview.restockItems?.[idx];
                              if (!rItem || rItem.missingPackSize || rItem.nonTracked) return null;
                              return ` • Previous: ${rItem.previousStock} + Incoming: ${rItem.incomingQuantity} → Resulting: ${rItem.resultingStock}`;
                            })()}
                        </div>
                      )}
                      {(() => {
                        const rItem = preview.restockItems?.[idx];
                        if (!rItem?.missingPackSize) return null;
                        const customPack = Number(packSizeDrafts[idx] || 0);
                        return (
                          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-950">
                            <label htmlFor={`pack-size-${idx}`} className="font-medium">
                              Units per {rItem.packUnitLabel || 'pack'}:
                            </label>
                            <input
                              id={`pack-size-${idx}`}
                              type="number"
                              min="1"
                              step="1"
                              value={packSizeDrafts[idx] || ''}
                              onChange={(e) =>
                                setPackSizeDrafts((prev) => ({ ...prev, [idx]: e.target.value }))
                              }
                              placeholder="e.g. 24"
                              className="w-24 rounded-md border border-amber-400 bg-white px-2 py-1 text-xs text-stone-900"
                            />
                            {customPack > 0 && (
                              <span className="font-semibold text-emerald-800">
                                {rItem.inputQuantity} × {customPack} = +{rItem.inputQuantity * customPack} →{' '}
                                {rItem.previousStock + rItem.inputQuantity * customPack}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    {item.status === 'MATCHED' ? (
                      <div className="flex items-center gap-2">
                        {(preview.intent === 'CREATE_ORDER' ||
                          preview.intent === 'RESTOCK_PRODUCT' ||
                          preview.intent === 'RESTOCK_MULTIPLE_PRODUCTS') && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Decrease ${item.product.name}`}
                              onClick={() => handleAdjustItemQuantity(idx, -1)}
                              className="flex h-9 w-9 items-center justify-center rounded-lg border border-stone-300 text-stone-700 hover:bg-stone-50"
                            >
                              <Minus className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Increase ${item.product.name}`}
                              onClick={() => handleAdjustItemQuantity(idx, 1)}
                              className="flex h-9 w-9 items-center justify-center rounded-lg border border-stone-300 text-stone-700 hover:bg-stone-50"
                            >
                              <Plus className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${item.product.name}`}
                              onClick={() => handleRemoveItem(idx)}
                              className="flex h-9 w-9 items-center justify-center rounded-lg text-red-600 hover:bg-red-50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                        {billLine && (
                          <span className="min-w-16 text-right font-semibold text-stone-900">
                            {formatPaiseToRupees(billLine.subtotalInPaise)}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`Resolve ${item.rawProductName}`}
                          defaultValue=""
                          onChange={(e) => handleResolveProduct(idx, e.target.value)}
                          className="min-h-10 rounded-lg border border-amber-400 bg-white px-2.5 py-1.5 text-sm text-stone-800"
                        >
                          <option value="" disabled>
                            {item.status === 'AMBIGUOUS'
                              ? 'Choose matching item...'
                              : 'Select from menu...'}
                          </option>
                          {(item.status === 'AMBIGUOUS' ? item.candidates : products).map((cand) => (
                            <option key={cand.id} value={cand.id}>
                              {cand.name} ({formatPaiseToRupees(cand.priceInPaise)})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(idx)}
                          className="min-h-10 px-2 text-xs font-semibold text-red-700 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {preview.intent === 'CREATE_ORDER' && preview.billPreview && (
            <div className="mt-4 space-y-4 border-t border-stone-200 pt-4">
              <div className="flex items-center justify-between">
                <span className="text-base font-medium text-stone-700">{t.totalBill}</span>
                <span className="text-2xl font-bold text-emerald-700">
                  {formatPaiseToRupees(preview.billPreview.totalAmountInPaise)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setPaymentStatus('PAID')}
                  aria-pressed={paymentStatus === 'PAID'}
                  className={`min-h-12 rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
                    paymentStatus === 'PAID'
                      ? 'border-emerald-700 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-700'
                      : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  {t.paid}
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentStatus('UNPAID')}
                  aria-pressed={paymentStatus === 'UNPAID'}
                  className={`min-h-12 rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
                    paymentStatus === 'UNPAID'
                      ? 'border-emerald-700 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-700'
                      : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                  }`}
                >
                  {t.unpaid}
                </button>
              </div>

              <button
                type="button"
                disabled={executing || parsing}
                onClick={handleConfirmExecution}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-base font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <CheckCircle2 className="h-5 w-5" />
                {executing ? t.confirmingOrder : t.confirmOrder}
              </button>

              {onLoadDraftOrder && (
                <button
                  type="button"
                  onClick={() => {
                    onLoadDraftOrder({
                      customerName: preview.customerName || '',
                      paymentStatus,
                      items: preview.billPreview.items.map((item) => ({
                        productId: item.productId,
                        name: item.productName,
                        quantity: item.quantity,
                      })),
                    });
                    setResultData(null);
                    setTranscript('');
                  }}
                  className="w-full py-1.5 text-center text-xs font-medium text-stone-500 hover:text-stone-800"
                >
                  {t.loadInManual}
                </button>
              )}
            </div>
          )}

          {preview.intent === 'MODIFY_ORDER' && preview.requiresConfirmation && preview.targetOrder && (
            <div className="mt-4 space-y-3 border-t border-stone-200 pt-4">
              <div className="flex items-center justify-between text-sm text-stone-700">
                <span>
                  Order #{preview.targetOrder.id} ({preview.targetOrder.customerDisplayName})
                </span>
                <strong className="text-lg text-emerald-700">
                  {formatPaiseToRupees(preview.proposedTotalInPaise)}
                </strong>
              </div>
              <button
                type="button"
                disabled={executing}
                onClick={handleConfirmExecution}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-base font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                <Send className="h-4 w-4" />
                Confirm Order Edit
              </button>
            </div>
          )}

          {preview.intent === 'CANCEL_ORDER' && preview.requiresConfirmation && preview.targetOrder && (
            <div className="mt-4 space-y-3 border-t border-stone-200 pt-4">
              <p className="text-sm text-stone-700">
                Cancel <strong>Order #{preview.targetOrder.id}</strong> (
                {preview.targetOrder.customerDisplayName},{' '}
                {formatPaiseToRupees(preview.targetOrder.totalAmountInPaise)}) and restore stock
              </p>
              <button
                type="button"
                disabled={executing}
                onClick={handleConfirmExecution}
                className="min-h-12 w-full rounded-xl bg-red-600 px-4 py-3 text-base font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                Confirm Cancellation
              </button>
            </div>
          )}

          {(preview.intent === 'RESTOCK_PRODUCT' || preview.intent === 'RESTOCK_MULTIPLE_PRODUCTS') &&
            Array.isArray(preview.restockItems) &&
            preview.restockItems.some((r) => r.status === 'MATCHED' && !r.nonTracked) &&
            !preview.restockItems.some((r) => r.status !== 'MATCHED') &&
            (preview.requiresConfirmation ||
              preview.restockItems.every(
                (r, idx) => !r.missingPackSize || Number(packSizeDrafts[idx]) > 0,
              )) && (
              <div className="mt-4 flex flex-wrap gap-2 border-t border-stone-200 pt-4">
                <button
                  type="button"
                  disabled={executing}
                  onClick={handleConfirmExecution}
                  className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-base font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-5 w-5" />
                  {executing ? 'Saving...' : 'Confirm Restock'}
                </button>
                <button
                  type="button"
                  onClick={handleClearPreview}
                  className="min-h-12 rounded-xl border border-stone-300 px-4 py-3 text-sm font-semibold text-stone-700 hover:bg-stone-50"
                >
                  Cancel
                </button>
              </div>
            )}

          {preview.intent === 'CREATE_PRODUCT' && createDraft && !preview.duplicateProduct && (
            <div className="mt-4 space-y-3 border-t border-stone-200 pt-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-stone-600" htmlFor="voice-create-name">
                    Product Name *
                  </label>
                  <input
                    id="voice-create-name"
                    type="text"
                    value={createDraft.name}
                    onChange={(e) => setCreateDraft((d) => ({ ...d, name: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600" htmlFor="voice-create-category">
                    Category
                  </label>
                  <input
                    id="voice-create-category"
                    type="text"
                    value={createDraft.category}
                    onChange={(e) => setCreateDraft((d) => ({ ...d, category: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600" htmlFor="voice-create-price">
                    Selling Price (₹) *
                  </label>
                  <input
                    id="voice-create-price"
                    type="number"
                    min="0"
                    step="0.5"
                    value={createDraft.priceRupees}
                    onChange={(e) => setCreateDraft((d) => ({ ...d, priceRupees: e.target.value }))}
                    placeholder="Enter ₹ price"
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600" htmlFor="voice-create-stock">
                    Initial Stock
                  </label>
                  <input
                    id="voice-create-stock"
                    type="number"
                    min="0"
                    step="1"
                    disabled={!createDraft.trackInventory}
                    value={createDraft.stockQuantity}
                    onChange={(e) => setCreateDraft((d) => ({ ...d, stockQuantity: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 disabled:bg-stone-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600" htmlFor="voice-create-unit">
                    Unit
                  </label>
                  <input
                    id="voice-create-unit"
                    type="text"
                    value={createDraft.unit}
                    onChange={(e) => setCreateDraft((d) => ({ ...d, unit: e.target.value }))}
                    className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-sm font-medium text-stone-700">
                    <input
                      type="checkbox"
                      checked={createDraft.trackInventory}
                      onChange={(e) =>
                        setCreateDraft((d) => ({ ...d, trackInventory: e.target.checked }))
                      }
                      className="h-4 w-4 rounded border-stone-300 text-emerald-700"
                    />
                    Track packaged inventory
                  </label>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600" htmlFor="voice-create-aliases">
                  Suggested Aliases (Hindi / Hinglish / English)
                </label>
                <input
                  id="voice-create-aliases"
                  type="text"
                  value={createDraft.aliasesText}
                  onChange={(e) => setCreateDraft((d) => ({ ...d, aliasesText: e.target.value }))}
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={executing || !createDraft.name.trim() || createDraft.priceRupees === ''}
                  onClick={handleConfirmExecution}
                  className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-base font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-5 w-5" />
                  {executing ? 'Creating...' : 'Confirm & Add Product'}
                </button>
                <button
                  type="button"
                  onClick={handleClearPreview}
                  className="min-h-12 rounded-xl border border-stone-300 px-4 py-3 text-sm font-semibold text-stone-700 hover:bg-stone-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {preview.intent === 'UPDATE_PRODUCT_PRICE' && preview.priceUpdatePreview && (
            <div className="mt-4 space-y-3 border-t border-stone-200 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-stone-50 p-3.5 text-sm">
                <div>
                  <div className="font-semibold text-stone-900">
                    {preview.priceUpdatePreview.productName}
                  </div>
                  <div className="text-xs text-stone-500">
                    Current price:{' '}
                    {formatPaiseToRupees(preview.priceUpdatePreview.currentPriceInPaise)} •
                    Past order prices stay unchanged
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="voice-update-price" className="text-xs font-medium text-stone-600">
                    New Price (₹):
                  </label>
                  <input
                    id="voice-update-price"
                    type="number"
                    min="0"
                    step="0.5"
                    value={priceDraftRupees}
                    onChange={(e) => setPriceDraftRupees(e.target.value)}
                    className="w-28 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-stone-900"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={executing || priceDraftRupees === ''}
                  onClick={handleConfirmExecution}
                  className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-base font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-5 w-5" />
                  {executing ? 'Updating...' : 'Confirm Price Update'}
                </button>
                <button
                  type="button"
                  onClick={handleClearPreview}
                  className="min-h-12 rounded-xl border border-stone-300 px-4 py-3 text-sm font-semibold text-stone-700 hover:bg-stone-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {(preview.intent === 'ADJUST_STOCK' || preview.intent === 'REMOVE_DAMAGED_STOCK') &&
            preview.stockAdjustmentPreview &&
            preview.requiresConfirmation && (
              <div className="mt-4 space-y-3 border-t border-stone-200 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-stone-50 p-3.5 text-sm">
                  <div>
                    <div className="font-semibold text-stone-900">
                      {preview.stockAdjustmentPreview.productName}
                    </div>
                    <div className="text-xs text-stone-500">
                      Current stock: {preview.stockAdjustmentPreview.previousStock}{' '}
                      {preview.stockAdjustmentPreview.unit}
                      {preview.intent === 'REMOVE_DAMAGED_STOCK' &&
                        ` → After deduction: ${Math.max(
                          0,
                          preview.stockAdjustmentPreview.previousStock -
                            (Number(stockTargetDraft) || 0),
                        )}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor="voice-stock-target" className="text-xs font-medium text-stone-600">
                      {preview.intent === 'REMOVE_DAMAGED_STOCK' ? 'Damaged Qty:' : 'New Stock:'}
                    </label>
                    <input
                      id="voice-stock-target"
                      type="number"
                      min={preview.intent === 'REMOVE_DAMAGED_STOCK' ? '1' : '0'}
                      step="1"
                      value={stockTargetDraft}
                      onChange={(e) => setStockTargetDraft(e.target.value)}
                      className="w-24 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-stone-900"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={executing}
                    onClick={handleConfirmExecution}
                    className={`flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl px-4 py-3 text-base font-semibold text-white disabled:opacity-60 ${
                      preview.intent === 'REMOVE_DAMAGED_STOCK'
                        ? 'bg-red-600 hover:bg-red-700'
                        : 'bg-emerald-700 hover:bg-emerald-800'
                    }`}
                  >
                    <CheckCircle2 className="h-5 w-5" />
                    {executing
                      ? 'Saving...'
                      : preview.intent === 'REMOVE_DAMAGED_STOCK'
                        ? 'Confirm Damaged Stock Removal'
                        : 'Confirm Stock Adjustment'}
                  </button>
                  <button
                    type="button"
                    onClick={handleClearPreview}
                    className="min-h-12 rounded-xl border border-stone-300 px-4 py-3 text-sm font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

          {preview.intent === 'CHECK_LOW_STOCK' && Array.isArray(preview.lowStockItems) && (
            <div className="mt-4 space-y-2 border-t border-stone-100 pt-3 text-sm">
              <div className="font-semibold text-stone-800">
                Low Stock Items ({preview.lowStockItems.length})
              </div>
              {preview.lowStockItems.length === 0 ? (
                <p className="text-xs text-stone-500">All tracked items are well stocked.</p>
              ) : (
                <ul className="divide-y divide-stone-100">
                  {preview.lowStockItems.map((item) => (
                    <li key={item.id} className="flex items-center justify-between py-1.5">
                      <span className="text-stone-800">{item.name}</span>
                      <span className="font-semibold text-amber-800">
                        {item.stockQuantity} {item.unit || 'piece'} (min {item.lowStockThreshold})
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {preview.intent === 'GET_DAILY_SALES' && preview.dailySalesSummary && (
            <div className="mt-4 space-y-3 border-t border-stone-100 pt-3 text-sm">
              <div className="grid grid-cols-3 gap-2 rounded-xl bg-stone-50 p-3 text-center">
                <div>
                  <div className="text-xs text-stone-500">Today&apos;s Orders</div>
                  <div className="text-lg font-bold text-stone-900">
                    {preview.dailySalesSummary.totalOrders}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-stone-500">Sales</div>
                  <div className="text-lg font-bold text-emerald-700">
                    {formatPaiseToRupees(preview.dailySalesSummary.totalRevenueInPaise)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-stone-500">Items Sold</div>
                  <div className="text-lg font-bold text-stone-900">
                    {preview.dailySalesSummary.totalUnitsSold}
                  </div>
                </div>
              </div>
              {Array.isArray(preview.dailySalesSummary.requestedItems) &&
                preview.dailySalesSummary.requestedItems.some((r) => r.status === 'MATCHED') && (
                  <ul className="divide-y divide-stone-100">
                    {preview.dailySalesSummary.requestedItems
                      .filter((r) => r.status === 'MATCHED')
                      .map((r) => (
                        <li key={r.product.id} className="flex items-center justify-between py-1.5">
                          <span className="font-medium text-stone-800">{r.product.name}</span>
                          <span className="font-semibold text-emerald-800">
                            {r.quantitySold} sold ({formatPaiseToRupees(r.revenueInPaise)})
                          </span>
                        </li>
                      ))}
                  </ul>
                )}
              {Array.isArray(preview.dailySalesSummary.topProducts) &&
                preview.dailySalesSummary.topProducts.length > 0 && (
                  <div>
                    <div className="mb-1 text-xs font-semibold text-stone-500">Top Selling Today</div>
                    <ul className="divide-y divide-stone-100">
                      {preview.dailySalesSummary.topProducts.map((tp) => (
                        <li key={tp.productId} className="flex items-center justify-between py-1">
                          <span className="text-stone-800">{tp.productName}</span>
                          <span className="font-medium text-stone-700">
                            {tp.quantitySold} sold • {formatPaiseToRupees(tp.revenueInPaise)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
            </div>
          )}

          {Array.isArray(preview.customerCandidates) && preview.customerCandidates.length > 0 && (
            <div className="mt-3 space-y-2 border-t border-stone-100 pt-3">
              <label
                htmlFor="voice-customer-disambiguate"
                className="block text-xs font-semibold text-stone-700"
              >
                Select matching customer
              </label>
              <select
                id="voice-customer-disambiguate"
                defaultValue=""
                onChange={(e) => {
                  const chosenId = Number(e.target.value);
                  if (!chosenId || !parsedCommand) return;
                  handleUpdateParsedCommand({
                    ...parsedCommand,
                    customerId: chosenId,
                  });
                }}
                className="min-h-10 w-full rounded-xl border border-amber-400 bg-white px-3 py-2 text-sm text-stone-900"
              >
                <option value="" disabled>
                  Choose customer...
                </option>
                {preview.customerCandidates.map((cand) => (
                  <option key={cand.id} value={cand.id}>
                    {cand.name} (#{cand.id}
                    {cand.identifier ? ` • ${cand.identifier}` : ''}
                    {cand.phone ? ` • ${cand.phone}` : ''}) — Due{' '}
                    {formatPaiseToRupees(cand.outstandingBalanceInPaise)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {preview.intent === 'RECORD_PAYMENT' &&
            preview.requiresConfirmation &&
            preview.customer && (
              <div className="mt-4 space-y-3 border-t border-stone-200 pt-4">
                <div className="space-y-1.5 rounded-xl bg-stone-50 p-3.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-stone-600">Customer</span>
                    <span className="font-semibold text-stone-900">
                      {preview.customer.name} (#{preview.customer.id})
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-600">Payment ({preview.paymentMethod})</span>
                    <span className="font-bold text-emerald-700">
                      {formatPaiseToRupees(preview.amountInPaise)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-stone-600">Balance After Payment</span>
                    <span className="font-semibold text-stone-900">
                      {formatPaiseToRupees(preview.projectedBalanceInPaise)}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={executing}
                  onClick={handleConfirmExecution}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-base font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-5 w-5" />
                  Confirm Payment
                </button>
              </div>
            )}

          {preview.intent === 'CHECK_CUSTOMER_BALANCE' && preview.balance && (
            <div className="mt-4 rounded-xl bg-stone-50 p-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-medium text-stone-700">
                  {preview.customer?.name} — Outstanding Balance
                </span>
                <span className="text-xl font-bold text-amber-700">
                  {formatPaiseToRupees(preview.balance.outstandingBalanceInPaise)}
                </span>
              </div>
              <p className="mt-1 text-xs text-stone-500">
                Unpaid orders: {preview.balance.unpaidOrderCount} • Total Credit:{' '}
                {formatPaiseToRupees(preview.balance.totalCreditInPaise)} • Paid:{' '}
                {formatPaiseToRupees(preview.balance.totalPaidInPaise)}
              </p>
            </div>
          )}

          {preview.intent === 'LIST_OUTSTANDING_CUSTOMERS' && preview.outstanding && (
            <div className="mt-4 space-y-2 border-t border-stone-100 pt-3 text-sm">
              <div className="flex items-center justify-between font-semibold">
                <span className="text-stone-700">
                  Total Outstanding ({preview.outstanding.customerCount} customers)
                </span>
                <span className="text-amber-700">
                  {formatPaiseToRupees(preview.outstanding.totalOutstandingInPaise)}
                </span>
              </div>
              {preview.outstanding.customers.length === 0 ? (
                <p className="text-xs text-stone-500">No customers have outstanding dues.</p>
              ) : (
                <ul className="divide-y divide-stone-100">
                  {preview.outstanding.customers.map((cust) => (
                    <li key={cust.id} className="flex items-center justify-between py-1.5">
                      <span className="text-stone-800">
                        {cust.name}
                        {cust.identifier ? ` (${cust.identifier})` : ''}
                      </span>
                      <span className="font-semibold text-amber-800">
                        {formatPaiseToRupees(cust.outstandingBalanceInPaise)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
