import { apiClient } from './apiClient';

export async function fetchHealthStatus() {
  const response = await apiClient.get('/health');
  return response.data;
}
