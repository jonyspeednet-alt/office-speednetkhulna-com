import apiClient from '../config/axiosConfig';

export const getMyLeaves = async () => {
  try {
    const response = await apiClient.get('/api/my-leaves');
    return response.data;
  } catch (error) {
    console.error('Error fetching leaves:', error);
    throw error;
  }
};

export const getMyLeavesSummary = async (year) => {
  try {
    const params = year ? { year } : undefined;
    const response = await apiClient.get('/api/my-leaves/summary', { params });
    return response.data;
  } catch (error) {
    console.error('Error fetching leave summary:', error);
    throw error;
  }
};

export const updateMyLeave = async (id, payload) => {
  try {
    const response = await apiClient.put(`/api/my-leaves/${id}`, payload);
    return response.data;
  } catch (error) {
    console.error('Error updating leave request:', error);
    throw error;
  }
};

export const cancelMyLeave = async (id) => {
  try {
    const response = await apiClient.delete(`/api/my-leaves/${id}`);
    return response.data;
  } catch (error) {
    console.error('Error cancelling leave request:', error);
    throw error;
  }
};