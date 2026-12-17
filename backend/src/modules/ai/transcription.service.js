import { env } from '../../config/env.js';
import { AppError } from '../../middleware/errorHandler.js';

const ALLOWED_AUDIO_MIME_EXTENSIONS = Object.freeze({
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'mp4',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/flac': 'flac',
});

export function normalizeAudioMimeType(rawMime) {
  return String(rawMime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
}

export function validateAudioUpload({ file, durationSeconds }) {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw new AppError('Non-empty audio file is required', 400, 'AUDIO_FILE_REQUIRED');
  }

  if (file.buffer.length > env.MAX_AUDIO_FILE_BYTES) {
    throw new AppError(
      `Audio file exceeds maximum size of ${Math.round(env.MAX_AUDIO_FILE_BYTES / (1024 * 1024))} MB`,
      413,
      'AUDIO_TOO_LARGE',
    );
  }

  const baseMime = normalizeAudioMimeType(file.mimetype);
  const extension = ALLOWED_AUDIO_MIME_EXTENSIONS[baseMime];
  if (!extension) {
    throw new AppError(
      `Unsupported audio format "${baseMime || 'unknown'}". Allowed formats: webm, ogg, mp4, mp3, wav, m4a, flac`,
      400,
      'UNSUPPORTED_AUDIO_TYPE',
    );
  }

  let parsedDuration = null;
  if (durationSeconds !== undefined && durationSeconds !== null && String(durationSeconds).trim() !== '') {
    const num = Number(durationSeconds);
    if (!Number.isFinite(num) || num <= 0) {
      throw new AppError('Audio durationSeconds must be a positive number', 400, 'INVALID_AUDIO_DURATION');
    }
    if (num > env.MAX_AUDIO_DURATION_SECONDS) {
      throw new AppError(
        `Audio recording exceeds maximum duration of ${env.MAX_AUDIO_DURATION_SECONDS} seconds`,
        400,
        'AUDIO_DURATION_EXCEEDED',
      );
    }
    parsedDuration = num;
  }

  return {
    baseMime,
    extension,
    parsedDuration,
  };
}

export async function transcribeAudio({
  file,
  durationSeconds,
  apiKey = env.GROQ_API_KEY,
  fetchImpl = fetch,
}) {
  const { baseMime, extension, parsedDuration } = validateAudioUpload({ file, durationSeconds });

  if (!String(apiKey || '').trim()) {
    throw new AppError(
      'Groq API key is not configured. Use the editable command box or offline parser instead.',
      503,
      'AI_UNAVAILABLE',
    );
  }

  const formData = new FormData();
  const audioBlob = new Blob([file.buffer], { type: baseMime });
  formData.append('file', audioBlob, `voice-command.${extension}`);
  formData.append('model', env.GROQ_STT_MODEL);
  formData.append('response_format', 'verbose_json');
  formData.append(
    'prompt',
    'Campus canteen order in Hindi, Hinglish, or English. Examples: ek coke, do aloo paratha, samosa, kurkure, order cancel karo, restock.',
  );

  let response;
  try {
    response = await fetchImpl('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${String(apiKey).trim()}`,
      },
      body: formData,
      signal: AbortSignal.timeout(env.GROQ_TIMEOUT_MS),
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new AppError(
        'Speech transcription timed out. Please try a shorter recording or type the order.',
        504,
        'AI_TIMEOUT',
      );
    }
    throw new AppError(
      'Unable to reach speech transcription service. Check network or use offline fallback.',
      502,
      'AI_PROVIDER_ERROR',
    );
  }

  if (response.status === 429) {
    throw new AppError(
      'Groq speech-to-text rate limit exceeded. Please wait a moment or type the command manually.',
      429,
      'AI_RATE_LIMITED',
    );
  }

  if (!response.ok) {
    throw new AppError(
      `Speech transcription failed with provider status ${response.status}.`,
      502,
      'AI_PROVIDER_ERROR',
    );
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new AppError('Invalid response received from transcription service.', 502, 'AI_MALFORMED_RESPONSE');
  }

  if (
    typeof data?.duration === 'number' &&
    data.duration > env.MAX_AUDIO_DURATION_SECONDS
  ) {
    throw new AppError(
      `Audio recording exceeds maximum duration of ${env.MAX_AUDIO_DURATION_SECONDS} seconds`,
      400,
      'AUDIO_DURATION_EXCEEDED',
    );
  }

  const transcript = typeof data?.text === 'string' ? data.text.trim() : '';
  if (!transcript) {
    throw new AppError(
      'Could not detect clear speech in the recording. Please retry or type manually.',
      422,
      'EMPTY_TRANSCRIPT',
    );
  }

  return {
    transcript,
    language: typeof data?.language === 'string' ? data.language : null,
    durationSeconds:
      typeof data?.duration === 'number' ? data.duration : parsedDuration,
    model: env.GROQ_STT_MODEL,
  };
}
