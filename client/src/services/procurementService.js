import apiClient from '../config/axiosConfig';

const API_URL = '/api/procurement';

export const listPurchaseOrders = async (params = {}, options = {}) => {
  const response = await apiClient.get(API_URL, { params, signal: options.signal });
  const data = response.data;
  if (Array.isArray(data)) {
    return { rows: data, total: data.length, summary: {} };
  }
  return {
    rows: data.rows || [],
    total: data.total || 0,
    page: data.page,
    limit: data.limit,
    summary: data.summary || {}
  };
};

export const listProcurementVendors = async () => {
  const response = await apiClient.get(`${API_URL}/vendors`);
  return Array.isArray(response.data) ? response.data : [];
};

export const getPurchaseOrderDetails = async (id) => {
  const response = await apiClient.get(`${API_URL}/${id}`);
  return response.data;
};

export const createPurchaseOrder = async (payload) => {
  const response = await apiClient.post(API_URL, payload);
  return response.data;
};

export const updatePurchaseOrder = async (id, payload) => {
  const response = await apiClient.put(`${API_URL}/${id}`, payload);
  return response.data;
};

export const deletePurchaseOrder = async (id) => {
  const response = await apiClient.delete(`${API_URL}/${id}`);
  return response.data;
};

export const updatePOStatus = async (id, statusOrPayload) => {
  const payload =
    typeof statusOrPayload === 'string' ? { status: statusOrPayload } : statusOrPayload;
  const response = await apiClient.patch(`${API_URL}/${id}/status`, payload);
  return response.data;
};

export const PO_STATUSES = ['pending', 'approved', 'rejected', 'ordered', 'received', 'cancelled'];

export const PO_STATUS_TRANSITIONS = {
  pending: ['approved', 'rejected', 'cancelled'],
  approved: ['ordered', 'cancelled'],
  rejected: ['pending'],
  ordered: ['received', 'cancelled'],
  received: [],
  cancelled: []
};

export const isTerminalPOStatus = (status) => status === 'received' || status === 'cancelled';
