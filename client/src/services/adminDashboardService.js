import apiClient from '../config/axiosConfig';

export const getAdminDashboardData = async () => {
  try {
    const response = await apiClient.get('/api/dashboard/admin');
    if (response.data) {
      return response.data;
    }
    throw new Error('No data received from server');
  } catch (error) {
    const errorMessage =
      error.response?.data?.message || error.message || 'Failed to load dashboard data';
    throw new Error(errorMessage);
  }
};