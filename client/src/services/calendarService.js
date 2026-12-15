import apiClient from '../config/axiosConfig';

export const getLeaveEvents = async (start, end, status = 'Approved') => {
  try {
    const response = await apiClient.get('/api/calendar/events', {
      params: { start, end, status },
    });
    return response.data;
  } catch (error) {
    console.error('Error fetching calendar events:', error);
    throw error;
  }
};

export const getLeaveCalendarBundle = async (start, end, status = 'Approved') => {
  try {
    const response = await apiClient.get('/api/calendar/events', {
      params: { start, end, status, include_meta: 1 },
    });
    if (Array.isArray(response.data)) {
      return { events: response.data, meta: { weeklyOff: '', hasGlobalViewAccess: false } };
    }
    return {
      events: Array.isArray(response.data?.events) ? response.data.events : [],
      meta: response.data?.meta || { weeklyOff: '', hasGlobalViewAccess: false },
    };
  } catch (error) {
    console.error('Error fetching calendar bundle:', error);
    throw error;
  }
};
