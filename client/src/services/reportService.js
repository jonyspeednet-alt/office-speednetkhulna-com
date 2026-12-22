import apiClient from '../config/axiosConfig';

/**
 * Fetches the leave summary report data.
 *
 * @param {Object} params - Filter parameters.
 * @param {string} [params.employee_id]
 * @param {string} [params.department]
 * @param {string} [params.status]
 * @param {string} [params.start_date]
 * @param {string} [params.end_date]
 * @returns {Promise<Object>}
 */
export const getLeaveSummaryReport = async (params = {}) => {
  try {
    const cleanParams = {};
    Object.entries(params || {}).forEach(([key, val]) => {
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        cleanParams[key] = val;
      }
    });
    const response = await apiClient.get('/api/reports/leave-summary', { params: cleanParams });
    return response.data;
  } catch (error) {
    console.error('Error fetching report:', error);
    throw error;
  }
};