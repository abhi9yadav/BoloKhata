import { apiClient } from './apiClient';

export async function fetchProducts(params = {}) {
  const cleanParams = Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== '' && value !== undefined && value !== null),
  );
  const response = await apiClient.get('/products', { params: cleanParams });
  return response.data;
}

export async function createProduct(payload) {
  const response = await apiClient.post('/products', payload);
  return response.data;
}

export async function updateProduct(id, payload) {
  const response = await apiClient.patch(`/products/${id}`, payload);
  return response.data;
}

export async function deleteProduct(id) {
  const response = await apiClient.delete(`/products/${id}`);
  return response.data;
}

export async function restockProduct(id, payload) {
  const response = await apiClient.post(`/products/${id}/restock`, payload);
  return response.data;
}

export async function fetchLowStockProducts() {
  const response = await apiClient.get('/inventory/low-stock');
  return response.data;
}

export async function fetchStockMovements(params = {}) {
  const response = await apiClient.get('/inventory/movements', { params });
  return response.data;
}

export async function fetchPriceHistory(params = {}) {
  const response = await apiClient.get('/inventory/price-history', { params });
  return response.data;
}

export async function bulkRestockProducts(payload) {
  const response = await apiClient.post('/inventory/bulk-restock', payload);
  return response.data;
}

export async function adjustProductStock(payload) {
  const response = await apiClient.post('/inventory/adjust', payload);
  return response.data;
}
