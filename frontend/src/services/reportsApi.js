import { apiClient } from './apiClient';

export async function fetchReportsSummary(params = {}) {
  const cleanParams = Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== '' && value !== undefined && value !== null),
  );
  const response = await apiClient.get('/reports/summary', { params: cleanParams });
  return response.data;
}

export async function fetchImportBatches() {
  const response = await apiClient.get('/reports/imports');
  return response.data;
}

export async function importFieldworkDataCsv() {
  const response = await apiClient.post('/reports/import-fieldwork');
  return response.data;
}

export async function importCustomCsv({ csvText, sourceName }) {
  const response = await apiClient.post('/reports/import-csv', { csvText, sourceName });
  return response.data;
}

export async function fetchEvaluationMetrics() {
  const response = await apiClient.get('/reports/evaluation');
  return response.data;
}

export async function replayHistoricalOrders() {
  const response = await apiClient.post('/reports/replay');
  return response.data;
}

export function buildReportsExportUrl(params = {}) {
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== '' && value !== undefined && value !== null) {
      searchParams.set(key, String(value));
    }
  }
  const base = apiClient.defaults.baseURL || '/api';
  const query = searchParams.toString();
  return `${base}/reports/export${query ? `?${query}` : ''}`;
}
