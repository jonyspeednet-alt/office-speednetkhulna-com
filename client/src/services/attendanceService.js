import apiClient from '../config/axiosConfig';

const API_URL = '/api/attendance';

export const getDailyAttendanceSummary = async (params = {}) => {
  const response = await apiClient.get(`${API_URL}/daily-summary`, { params });
  return response.data;
};

export const getMonthlyAttendanceMatrix = async (params = {}) => {
  const response = await apiClient.get(`${API_URL}/monthly-matrix`, { params });
  return response.data;
};

export const getRawPunchLogs = async (params = {}) => {
  const response = await apiClient.get(`${API_URL}/raw-logs`, { params });
  return response.data;
};

export const triggerRemoteDoorUnlock = async (deviceSn) => {
  const response = await apiClient.post(`${API_URL}/remote-unlock`, { deviceSn });
  return response.data;
};

export const getBiometricDevices = async () => {
  const response = await apiClient.get(`${API_URL}/devices`);
  return response.data;
};

export const addBiometricDevice = async (data) => {
  const response = await apiClient.post(`${API_URL}/devices`, data);
  return response.data;
};

export const getPendingBiometricDevices = async () => {
  const response = await apiClient.get(`${API_URL}/pending-devices`);
  return response.data;
};

export const approvePendingBiometricDevice = async (id, data = {}) => {
  const response = await apiClient.post(`${API_URL}/pending-devices/${id}/approve`, data);
  return response.data;
};

export const dismissPendingBiometricDevice = async (id) => {
  const response = await apiClient.delete(`${API_URL}/pending-devices/${id}`);
  return response.data;
};

export const updateBiometricDevice = async (id, data) => {
  const response = await apiClient.patch(`${API_URL}/devices/${id}`, data);
  return response.data;
};

export const deleteBiometricDevice = async (id) => {
  const response = await apiClient.delete(`${API_URL}/devices/${id}`);
  return response.data;
};

export const sendDeviceCommand = async (deviceSn, commandType) => {
  const response = await apiClient.post(`${API_URL}/device-command`, { deviceSn, commandType });
  return response.data;
};

export const adjustAttendance = async (data) => {
  const response = await apiClient.post(`${API_URL}/adjust`, data);
  return response.data;
};

export const getLateApprovals = async (params = {}) => {
  const response = await apiClient.get(`${API_URL}/late-approvals`, { params });
  return response.data;
};

export const approveLateArrival = async (id, remark) => {
  const response = await apiClient.post(`${API_URL}/late-approvals/${id}/approve`, { remark });
  return response.data;
};

export const getMyAttendance = async (params = {}) => {
  const response = await apiClient.get(`${API_URL}/my-attendance`, { params });
  return response.data;
};

export const submitLateReason = async (id, reason) => {
  const response = await apiClient.post(`${API_URL}/my-attendance/${id}/reason`, { reason });
  return response.data;
};

export const getWeekendDutyRoster = async (params = {}) => {
  const response = await apiClient.get(`${API_URL}/weekend-duty-roster`, { params });
  return response.data;
};

export const getWeekendDutyRosterHistory = async () => {
  const response = await apiClient.get(`${API_URL}/weekend-duty-roster/history`);
  return response.data;
};

export const saveWeekendDutyRoster = async (payload) => {
  const response = await apiClient.put(`${API_URL}/weekend-duty-roster`, payload);
  return response.data;
};

export const saveMonthlyWeekendDutyRoster = async (payload) => {
  const response = await apiClient.put(`${API_URL}/weekend-duty-roster/month`, payload);
  return response.data;
};

export const saveWeekendDutyNoticeMeta = async (payload) => {
  const response = await apiClient.put(`${API_URL}/weekend-duty-roster/notice-meta`, payload);
  return response.data;
};

export const copyWeekendDutyRoster = async (sourceDate, targetDate) => {
  const response = await apiClient.post(`${API_URL}/weekend-duty-roster/copy`, {
    sourceDate,
    targetDate,
  });
  return response.data;
};

export const getMyMissingOut = async () => {
  const response = await apiClient.get(`${API_URL}/my-missing-out`);
  return response.data;
};

export const submitMissingOutRequest = async (summaryId, payload) => {
  const response = await apiClient.post(`${API_URL}/my-missing-out/${summaryId}/request`, payload);
  return response.data;
};

export const getMissingOutRequests = async (params = {}) => {
  const response = await apiClient.get(`${API_URL}/missing-out-requests`, { params });
  return response.data;
};

export const reviewMissingOutRequest = async (id, payload) => {
  const response = await apiClient.post(`${API_URL}/missing-out-requests/${id}/review`, payload);
  return response.data;
};
