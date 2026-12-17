import { apiClient } from './apiClient';

export async function previewOrder(items) {
  const response = await apiClient.post('/orders/preview', { items });
  return response.data;
}

export async function createOrder(payload) {
  const response = await apiClient.post('/orders', payload);
  return response.data;
}

export async function fetchOrders(params = {}) {
  const cleanParams = Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== '' && value !== undefined && value !== null),
  );
  const response = await apiClient.get('/orders', { params: cleanParams });
  return response.data;
}

export async function fetchOrderById(id) {
  const response = await apiClient.get(`/orders/${id}`);
  return response.data;
}

export async function updateOrder(id, payload) {
  const response = await apiClient.patch(`/orders/${id}`, payload);
  return response.data;
}

export async function cancelOrder(id) {
  const response = await apiClient.post(`/orders/${id}/cancel`);
  return response.data;
}
