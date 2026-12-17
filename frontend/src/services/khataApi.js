import { apiClient } from './apiClient';

export async function fetchCustomers(params = {}) {
  const cleanParams = Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== '' && value !== undefined && value !== null),
  );
  const response = await apiClient.get('/customers', { params: cleanParams });
  return response.data;
}

export async function createCustomer(payload) {
  const response = await apiClient.post('/customers', payload);
  return response.data;
}

export async function fetchCustomerBalance(customerId) {
  const response = await apiClient.get(`/customers/${customerId}/balance`);
  return response.data;
}

export async function fetchCustomerLedger(customerId) {
  const response = await apiClient.get(`/customers/${customerId}/ledger`);
  return response.data;
}

export async function recordCustomerPayment(customerId, payload) {
  const response = await apiClient.post(`/customers/${customerId}/payments`, payload);
  return response.data;
}

export async function fetchOutstandingKhata() {
  const response = await apiClient.get('/khata/outstanding');
  return response.data;
}
