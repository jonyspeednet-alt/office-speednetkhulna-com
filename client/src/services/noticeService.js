import apiClient from '../config/axiosConfig';

export const getNotice = async () => {
  const response = await apiClient.get('/api/notices');
  return response.data || { notices: [] };
};

export const getManagedNotices = async () => {
  const response = await apiClient.get('/api/notices/manage');
  return Array.isArray(response.data?.notices) ? response.data.notices : [];
};

export const getNoticeManagementOptions = async () => {
  const response = await apiClient.get('/api/notices/manage/options');
  return response.data || { roles: [], departments: [], users: [] };
};

export const createNotice = async (payload) => {
  const response = await apiClient.post('/api/notices', payload);
  return response.data?.notice;
};

export const updateNotice = async ({ id, payload }) => {
  const response = await apiClient.put(`/api/notices/${id}`, payload);
  return response.data?.notice;
};

export const updateNoticeStatus = async ({ id, status }) => {
  const response = await apiClient.patch(`/api/notices/${id}/status`, { status });
  return response.data?.notice;
};

export const toggleNoticePin = async ({ id, is_pinned }) => {
  const response = await apiClient.patch(`/api/notices/${id}/pin`, { is_pinned });
  return response.data?.notice;
};

export const deleteNotice = async (id) => {
  const response = await apiClient.delete(`/api/notices/${id}`);
  return response.data;
};

export const acknowledgeNotice = async (id) => {
  const response = await apiClient.post(`/api/notices/${id}/acknowledge`);
  return response.data;
};
