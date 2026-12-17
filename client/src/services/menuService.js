import apiClient from '../config/axiosConfig';

export const getMenus = async () => {
  const res = await apiClient.get('/api/admin/menus');
  return res.data;
};

export const getMenuCatalog = async () => {
  const res = await apiClient.get('/api/admin/menus/catalog');
  return res.data;
};

export const saveMenu = async (payload) => {
  const res = await apiClient.post('/api/admin/menus', payload);
  return res.data;
};

export const deleteMenu = async (id, mode = 'promote') => {
  const res = await apiClient.delete(`/api/admin/menus/${id}`, {
    params: { mode },
  });
  return res.data;
};

export const updateMenuOrder = async (items) => {
  const res = await apiClient.post('/api/admin/menus/order', items);
  return res.data;
};

export const updateMenuVisibilityBulk = async (ids, is_visible) => {
  const res = await apiClient.patch('/api/admin/menus/visibility', { ids, is_visible });
  return res.data;
};
