import { apiClient } from './apiClient';

export async function transcribeAudio(audioBlob, durationSeconds) {
  const formData = new FormData();
  const ext = audioBlob.type?.includes('ogg')
    ? 'ogg'
    : audioBlob.type?.includes('mp4')
      ? 'mp4'
      : 'webm';
  formData.append('audio', audioBlob, `voice-command.${ext}`);
  if (durationSeconds !== undefined && durationSeconds !== null) {
    formData.append('durationSeconds', String(durationSeconds));
  }

  const response = await apiClient.post('/ai/transcribe', formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
    timeout: 25000,
  });
  return response.data;
}

export async function parseTranscript({ transcript, mode = 'auto' }) {
  const response = await apiClient.post(
    '/ai/parse',
    { transcript, mode },
    { timeout: 25000 },
  );
  return response.data;
}

export async function executeCommandPreview({ transcript, parsedCommand, mode = 'auto' }) {
  const response = await apiClient.post(
    '/ai/execute-preview',
    {
      ...(transcript ? { transcript } : {}),
      ...(parsedCommand ? { parsedCommand } : {}),
      mode,
    },
    { timeout: 25000 },
  );
  return response.data;
}
