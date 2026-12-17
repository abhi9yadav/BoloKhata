import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Mic,
  RefreshCw,
  Send,
  Square,
  Wand2,
} from 'lucide-react';
import { executeCommandPreview, transcribeAudio } from '../services/aiApi';
import { formatPaiseToRupees } from '../utils/currency';

const MAX_RECORDING_SECONDS = 60;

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
  products = [],
  onLoadDraftOrder,
  onConfirmCreateOrder,
  onConfirmModifyOrder,
  onConfirmCancelOrder,
  onConfirmRestock,
}) {
  const [recording, setRecording] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [executing, setExecuting] = useState(false);

  const [transcript, setTranscript] = useState('');
  const [lastAudioBlob, setLastAudioBlob] = useState(null);
  const [lastAudioDuration, setLastAudioDuration] = useState(null);
  const [error, setError] = useState('');
  const [resultData, setResultData] = useState(null);
  const [parserMeta, setParserMeta] = useState(null);

  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const startTimeRef = useRef(0);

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

  async function runPreview({ nextTranscript, parsedCommand, mode = 'auto' }) {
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
    } catch (err) {
      const message =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Could not parse command. Try offline parser or manual entry.';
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
      if (text) {
        await runPreview({ nextTranscript: text, mode: 'auto' });
      }
    } catch (err) {
      const message =
        err?.response?.data?.error?.message ||
        err?.message ||
        'Speech transcription failed. Please retry or type manually.';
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
      setError('Microphone recording is not supported in this browser. Type your command below.');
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
          setError('No audio was captured. Please check your microphone or type manually.');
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
      setError(
        err?.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow mic access or type your command below.'
          : err?.message || 'Unable to start microphone recording.',
      );
    }
  }

  function handleStopRecording() {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
  }

  async function handleResolveProduct(itemIndex, selectedProductId) {
    if (!resultData?.parsedCommand) return;
    const selectedProduct = products.find((p) => p.id === Number(selectedProductId));
    if (!selectedProduct) return;

    const updatedCommand = {
      ...resultData.parsedCommand,
      items: resultData.parsedCommand.items.map((item, idx) =>
        idx === itemIndex ? { ...item, productName: selectedProduct.name } : item,
      ),
    };
    await runPreview({ parsedCommand: updatedCommand });
  }

  async function handleRemoveUnresolvedItem(itemIndex) {
    if (!resultData?.parsedCommand) return;
    const updatedCommand = {
      ...resultData.parsedCommand,
      items: resultData.parsedCommand.items.filter((_, idx) => idx !== itemIndex),
    };
    await runPreview({ parsedCommand: updatedCommand });
  }

  async function handleConfirmExecution() {
    if (!resultData?.preview) return;
    const { preview } = resultData;
    setExecuting(true);
    setError('');

    try {
      if (preview.intent === 'CREATE_ORDER') {
        await onConfirmCreateOrder({
          customerName: preview.customerName || undefined,
          paymentStatus: preview.paymentStatus || 'UNPAID',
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
      } else if (preview.intent === 'RESTOCK_PRODUCT') {
        for (const matched of preview.matchedItems) {
          if (matched.status === 'MATCHED') {
            await onConfirmRestock(matched.product.id, {
              quantity: matched.quantity,
              reason: preview.reason || 'Voice restock',
            });
          }
        }
      }

      setTranscript('');
      setResultData(null);
      setLastAudioBlob(null);
    } catch (err) {
      setError(
        err?.response?.data?.error?.message || err?.message || 'Failed to apply confirmed action.',
      );
    } finally {
      setExecuting(false);
    }
  }

  const preview = resultData?.preview;
  const parsedCommand = resultData?.parsedCommand;
  const busy = recording || transcribing || parsing || executing;

  return (
    <section className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50/70 to-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-stone-900">
            <Mic className="h-5 w-5 text-amber-600" />
            Voice &amp; Hinglish Command Bar
          </h2>
          <p className="text-sm text-stone-600">
            Speak or type in Hindi, Hinglish, or English. All actions preview before saving.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {recording ? (
            <>
              <span
                role="status"
                className="inline-flex items-center gap-2 rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-800"
              >
                <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-600" />
                Recording {formatTimer(elapsedSeconds)} / 01:00
              </span>
              <button
                type="button"
                onClick={handleStopRecording}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:bg-red-700"
              >
                <Square className="h-4 w-4" />
                Stop Recording
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={transcribing || parsing || executing}
              onClick={handleStartRecording}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Mic className="h-4 w-4" />
              Start Voice Command
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 space-y-3">
        <div>
          <label htmlFor="voice-transcript-input" className="block text-xs font-medium text-stone-600">
            Editable Transcript / Offline Command Input
          </label>
          <textarea
            id="voice-transcript-input"
            rows={2}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="Example: Abhinav ke liye do aloo parathe aur ek coke"
            className="mt-1 w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 focus:border-amber-600 focus:ring-1 focus:ring-amber-600 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || !transcript.trim()}
            onClick={() => runPreview({ nextTranscript: transcript, mode: 'auto' })}
            className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Wand2 className="h-3.5 w-3.5" />
            Parse Command
          </button>

          <button
            type="button"
            disabled={busy || !transcript.trim()}
            onClick={() => runPreview({ nextTranscript: transcript, mode: 'offline' })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Parse Offline (No AI)
          </button>

          {lastAudioBlob && !recording && (
            <button
              type="button"
              disabled={busy}
              onClick={() => runTranscription(lastAudioBlob, lastAudioDuration)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-700 transition hover:bg-stone-50 disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry Transcription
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
              className="ml-auto text-xs font-medium text-stone-500 hover:text-stone-800"
            >
              Clear
            </button>
          )}
        </div>

        {(transcribing || parsing) && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm text-stone-700"
          >
            <Loader2 className="h-4 w-4 animate-spin text-amber-600" />
            <span>
              {transcribing
                ? 'Transcribing voice recording via Groq Whisper...'
                : 'Extracting intent and matching against menu catalogue...'}
            </span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
            {transcript.trim() && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => runPreview({ nextTranscript: transcript, mode: 'auto' })}
                  className="rounded-lg border border-red-300 bg-white px-2.5 py-1 text-xs font-medium text-red-800 hover:bg-red-100"
                >
                  Retry AI
                </button>
                <button
                  type="button"
                  onClick={() => runPreview({ nextTranscript: transcript, mode: 'offline' })}
                  className="rounded-lg bg-red-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-800"
                >
                  Use Offline Parser
                </button>
              </div>
            )}
          </div>
        )}

        {preview && parsedCommand && (
          <div className="rounded-xl border border-stone-200 bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-stone-900 px-2.5 py-0.5 text-xs font-semibold text-white">
                  {preview.intent}
                </span>
                {parserMeta?.parserMode && (
                  <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs text-stone-600">
                    {parserMeta.parserMode === 'groq_llm'
                      ? 'Groq AI'
                      : parserMeta.parserMode === 'offline_fallback'
                        ? 'Offline Parser'
                        : 'Edited'}
                  </span>
                )}
                {parsedCommand.customerName && (
                  <span className="text-sm font-medium text-stone-800">
                    Customer: {parsedCommand.customerName}
                  </span>
                )}
              </div>
            </div>

            {preview.clarificationReason && (
              <div
                role="status"
                className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>{preview.clarificationReason}</span>
              </div>
            )}

            {Array.isArray(preview.matchedItems) && preview.matchedItems.length > 0 && (
              <div className="mt-3 space-y-2">
                {preview.matchedItems.map((item, idx) => (
                  <div
                    key={`${item.rawProductName}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-100 bg-stone-50 px-3 py-2 text-sm"
                  >
                    <div>
                      <span className="font-medium text-stone-900">
                        {item.product ? item.product.name : item.rawProductName}
                      </span>{' '}
                      <span className="text-stone-600">× {item.quantity}</span>
                      {item.status === 'MATCHED' && preview.intent === 'CHECK_STOCK' && (
                        <span className="ml-2 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800">
                          {item.product.trackInventory
                            ? `${item.product.stockQuantity} in stock`
                            : 'Freshly prepared (no stock limit)'}
                        </span>
                      )}
                      {item.status === 'MATCHED' && preview.intent === 'RESTOCK_PRODUCT' && (
                        <span className="ml-2 text-xs text-stone-500">
                          ({item.product.stockQuantity} → {item.product.stockQuantity + item.quantity})
                        </span>
                      )}
                    </div>

                    {item.status !== 'MATCHED' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`Resolve ${item.rawProductName}`}
                          defaultValue=""
                          onChange={(e) => handleResolveProduct(idx, e.target.value)}
                          className="rounded-md border border-amber-400 bg-white px-2 py-1 text-xs text-stone-800"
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
                          onClick={() => handleRemoveUnresolvedItem(idx)}
                          className="text-xs font-medium text-red-700 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {preview.intent === 'CREATE_ORDER' && preview.billPreview && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-3">
                <div className="text-sm">
                  <span className="text-stone-600">Calculated Total: </span>
                  <span className="text-base font-bold text-stone-900">
                    {formatPaiseToRupees(preview.billPreview.totalAmountInPaise)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onLoadDraftOrder({
                        customerName: preview.customerName || '',
                        paymentStatus: preview.paymentStatus || 'UNPAID',
                        items: preview.billPreview.items.map((item) => ({
                          productId: item.productId,
                          name: item.productName,
                          quantity: item.quantity,
                        })),
                      });
                      setResultData(null);
                      setTranscript('');
                    }}
                    className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                  >
                    Load into Order Builder
                  </button>

                  <button
                    type="button"
                    disabled={executing}
                    onClick={handleConfirmExecution}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Confirm &amp; Place Order
                  </button>
                </div>
              </div>
            )}

            {preview.intent === 'MODIFY_ORDER' && preview.requiresConfirmation && preview.targetOrder && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-3">
                <div className="text-sm text-stone-700">
                  Update <strong>Order #{preview.targetOrder.id}</strong> (
                  {preview.targetOrder.customerDisplayName}) — New Total:{' '}
                  <strong>{formatPaiseToRupees(preview.proposedTotalInPaise)}</strong>
                </div>
                <button
                  type="button"
                  disabled={executing}
                  onClick={handleConfirmExecution}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <Send className="h-3.5 w-3.5" />
                  Confirm Order Edit
                </button>
              </div>
            )}

            {preview.intent === 'CANCEL_ORDER' && preview.requiresConfirmation && preview.targetOrder && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-3">
                <div className="text-sm text-stone-700">
                  Cancel <strong>Order #{preview.targetOrder.id}</strong> (
                  {preview.targetOrder.customerDisplayName},{' '}
                  {formatPaiseToRupees(preview.targetOrder.totalAmountInPaise)}) and restore stock
                </div>
                <button
                  type="button"
                  disabled={executing}
                  onClick={handleConfirmExecution}
                  className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                >
                  Confirm Cancellation
                </button>
              </div>
            )}

            {preview.intent === 'RESTOCK_PRODUCT' && preview.requiresConfirmation && (
              <div className="mt-3 flex items-center justify-end border-t border-stone-100 pt-3">
                <button
                  type="button"
                  disabled={executing}
                  onClick={handleConfirmExecution}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Confirm Restock
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
