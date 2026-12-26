import apiClient from '../config/axiosConfig';

export const getSystemLogs = async (params = {}) => {
  const response = await apiClient.get('/api/system-logs', { params });
  return response.data;
};

export const getAuditLogDetail = async (id) => {
  const response = await apiClient.get(`/api/system-logs/audit/${id}`);
  return response.data;
};

export const updateErrorStatus = async (id, payload) => {
  const response = await apiClient.patch(`/api/system-logs/errors/${id}/status`, payload);
  return response.data;
};

export const getSystemAnalytics = async (hours = 24) => {
  const response = await apiClient.get('/api/system-logs/analytics', { params: { hours } });
  return response.data;
};

export const exportSystemLogsData = async (params = {}) => {
  const response = await apiClient.get('/api/system-logs/export', { params });
  return response.data;
};

export const reportClientError = async (payload) => {
  const response = await apiClient.post('/api/system-logs/client-error', payload, {
    _skipAuthRedirect: true,
  });
  return response.data;
};

export const getActiveSessions = async (params = {}) => {
  const response = await apiClient.get('/api/system-logs/active-sessions', { params });
  return response.data;
};

export const revokeUserSession = async (sessionId, reason = '') => {
  const response = await apiClient.post(`/api/system-logs/active-sessions/${encodeURIComponent(sessionId)}/revoke`, {
    reason,
  });
  return response.data;
};

export const revokeAllUserSessions = async (userId, reason = '') => {
  const response = await apiClient.post(`/api/system-logs/active-sessions/user/${encodeURIComponent(userId)}/revoke-all`, {
    reason,
  });
  return response.data;
};
